import { getCloudflareContext } from '@opennextjs/cloudflare'
import { NotConfiguredError, type CollectResult, type SourceId, type SourceItem } from './sources/types'

const MINUTE = 60_000
const RETRY_AFTER = 10 * MINUTE
/** How long one page view may wait for a source that has no usable snapshot. */
const WAIT_LIMIT = 4_000
const MEMORY_TTL = MINUTE

interface Snapshot {
  items: SourceItem[]
  truncated: boolean
  /** When the items were collected. Null until the first success. */
  collectedAt: number | null
  /** When the last refresh failed. Cleared by a success. */
  failedAt: number | null
}

/** `pending` means the first collection is still running. */
export type SourceState = 'ok' | 'empty' | 'stale' | 'pending' | 'error' | 'disabled'

export interface SourceStatus {
  id: SourceId
  state: SourceState
  collectedAt: string | null
  truncated: boolean
}

export interface SourceResult extends SourceStatus {
  items: SourceItem[]
}

const memory = new Map<SourceId, { snapshot: Snapshot; readAt: number }>()
// Start times only. Workers cannot safely share one request's I/O promise with another.
const refreshStarted = new Map<SourceId, number>()
const REFRESH_WINDOW = 30_000

async function platform() {
  try {
    const { env, ctx } = await getCloudflareContext({ async: true })
    return { kv: env.NEXT_INC_CACHE_KV as KVNamespace | undefined, ctx }
  } catch (err) {
    // Plain Node has no Cloudflare context. Snapshots then live in memory only.
    console.warn('[snapshot] no Cloudflare context:', err instanceof Error ? err.name : 'unknown')
    return { kv: undefined, ctx: undefined }
  }
}

// The KV namespace also holds the Next.js cache under its own prefix.
const kvKey = (id: SourceId) => `event-snapshot/v1/${id}`

async function read(id: SourceId, kv?: KVNamespace): Promise<Snapshot | null> {
  const held = memory.get(id)
  if (held && Date.now() - held.readAt < MEMORY_TTL) return held.snapshot
  const stored = await readStored(id, kv)
  if (!stored) return held?.snapshot ?? null
  memory.set(id, { snapshot: stored, readAt: Date.now() })
  return stored
}

async function readStored(id: SourceId, kv?: KVNamespace): Promise<Snapshot | null> {
  try {
    return await kv?.get<Snapshot>(kvKey(id), 'json') ?? null
  } catch (err) {
    console.warn(`[snapshot] ${id} read failed:`, err instanceof Error ? err.name : 'unknown')
    return null
  }
}

/** The most recent successful collection known here, which another request may have stored. */
async function lastGood(id: SourceId, previous: Snapshot | null, kv?: KVNamespace): Promise<Snapshot | null> {
  return [previous, memory.get(id)?.snapshot ?? null, await readStored(id, kv)]
    .reduce((best, it) => ((it?.collectedAt ?? 0) > (best?.collectedAt ?? 0) ? it : best))
}

async function write(id: SourceId, snapshot: Snapshot, kv?: KVNamespace): Promise<void> {
  memory.set(id, { snapshot, readAt: Date.now() })
  try {
    await kv?.put(kvKey(id), JSON.stringify(snapshot))
  } catch (err) {
    console.warn(`[snapshot] ${id} write failed:`, err instanceof Error ? err.name : 'unknown')
  }
}

/** Collect and store. A failure keeps the last good items. */
async function refresh(
  id: SourceId, previous: Snapshot | null, collect: () => Promise<CollectResult>, kv?: KVNamespace
): Promise<Snapshot> {
  const startedAt = Date.now()
  let next: Snapshot
  try {
    const { items, truncated } = await collect()
    if (truncated) console.warn(`[snapshot] ${id} stopped at the page limit`)
    next = { items, truncated, collectedAt: Date.now(), failedAt: null }
  } catch (err) {
    if (err instanceof NotConfiguredError) {
      refreshStarted.delete(id)
      throw err
    }
    // Adapter messages hold only the source and the status, never a URL.
    console.warn(`[snapshot] ${id} refresh failed:`, err instanceof Error ? err.message : 'unknown')
    const good = await lastGood(id, previous, kv)
    // Another request succeeded meanwhile, so this failure says nothing new.
    if (good?.collectedAt && good.collectedAt >= startedAt) return good
    next = {
      items: good?.items ?? [],
      truncated: good?.truncated ?? false,
      collectedAt: good?.collectedAt ?? null,
      failedAt: Date.now(),
    }
  }
  await write(id, next, kv)
  return next
}

async function watchMemory(id: SourceId): Promise<Snapshot | null> {
  const startedAt = refreshStarted.get(id)!
  const until = Date.now() + WAIT_LIMIT
  while (Date.now() < until && refreshStarted.has(id)) {
    const held = memory.get(id)
    if (held && held.readAt >= startedAt) return held.snapshot
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return null
}

function describe(id: SourceId, snapshot: Snapshot | null, expired: boolean): SourceResult {
  if (!snapshot || snapshot.collectedAt === null) {
    return { id, state: 'error', collectedAt: null, truncated: false, items: [] }
  }
  const { items, truncated, collectedAt, failedAt } = snapshot
  const state = failedAt !== null || expired ? 'stale' : items.length ? 'ok' : 'empty'
  return { id, state, collectedAt: new Date(collectedAt).toISOString(), truncated, items }
}

interface LoadOptions {
  ttl: number
  /** Whether the source's terms allow keeping its rows in KV. */
  persist: boolean
  collect: () => Promise<CollectResult>
}

/**
 * Serve a source from its last good snapshot. A snapshot older than `ttl` is
 * refreshed in the background. One older than three times `ttl` is refreshed
 * first, for at most WAIT_LIMIT, and served as stale when that does not succeed.
 */
export async function loadSource(id: SourceId, { ttl, persist, collect }: LoadOptions): Promise<SourceResult> {
  const { kv: namespace, ctx } = await platform()
  const kv = persist ? namespace : undefined
  const snapshot = await read(id, kv)
  const age = Date.now() - (snapshot?.collectedAt ?? 0)
  const expired = age >= ttl * 3
  const backingOff = snapshot?.failedAt != null && Date.now() - snapshot.failedAt < RETRY_AFTER
  const usable = snapshot !== null && snapshot.collectedAt !== null
  const refreshed = Date.now() - (refreshStarted.get(id) ?? 0) < REFRESH_WINDOW
  if (age < ttl || backingOff || (usable && refreshed)) return describe(id, snapshot, expired)

  if (refreshed) {
    // The first collection is running for another request. Watch for its result
    // instead of collecting twice.
    const found = await watchMemory(id)
    if (found) return describe(id, found, false)
    if (refreshStarted.has(id)) return { id, state: 'pending', collectedAt: null, truncated: false, items: [] }
  }

  refreshStarted.set(id, Date.now())

  const task = refresh(id, snapshot, collect, kv)
  // Keep the collection alive when the page stops waiting for it.
  ctx?.waitUntil(task.catch(() => {}))
  if (!expired) {
    task.catch(() => {})
    return describe(id, snapshot, false)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), WAIT_LIMIT) })
  try {
    const fresh = await Promise.race([task, waited])
    if (fresh) return describe(id, fresh, false)
    return usable
      ? describe(id, snapshot, true)
      : { id, state: 'pending', collectedAt: null, truncated: false, items: [] }
  } catch (err) {
    if (!(err instanceof NotConfiguredError)) throw err
    return { id, state: 'disabled', collectedAt: null, truncated: false, items: [] }
  } finally {
    clearTimeout(timer)
  }
}

/** Find one stored event without contacting its source. */
export async function findStored(id: SourceId, contentid: string) {
  const { kv } = await platform()
  const snapshot = await read(id, kv)
  const found = snapshot?.items.find(it => it.contentid === contentid)
  return found && snapshot?.collectedAt ? { item: found, collectedAt: snapshot.collectedAt } : null
}
