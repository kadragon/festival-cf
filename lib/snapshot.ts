import { getCloudflareContext } from '@opennextjs/cloudflare'
import { NotConfiguredError, type CollectResult, type SourceId, type SourceItem } from './sources/types'

const MINUTE = 60_000
const RETRY_AFTER = 10 * MINUTE
/** How long one page view may wait for a source that has no usable snapshot. */
const WAIT_LIMIT = 4_000
const MEMORY_TTL = MINUTE
const MISS_TTL = 1000

interface Snapshot {
  items: SourceItem[]
  truncated: boolean
  collectedAt: number
}

interface Held {
  /** The last successful collection. */
  snapshot: Snapshot | null
  /** When the last failed attempt started, or 0. A later success outdates it. */
  failedAt: number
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

const memory = new Map<SourceId, Held & { readAt: number; checkedId?: string }>()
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

// The KV namespace also holds the Next.js cache under its own prefix. Failures
// have their own key, so that a failed Worker never rewrites collected items.
const kvKey = (id: SourceId) => `event-snapshot/v1/${id}`
const failureKey = (id: SourceId) => `${kvKey(id)}/failed`

async function getStored<T>(key: string, kv?: KVNamespace): Promise<T | null> {
  try {
    return await kv?.get<T>(key, 'json') ?? null
  } catch (err) {
    console.warn(`[snapshot] ${key} read failed:`, err instanceof Error ? err.name : 'unknown')
    return null
  }
}

async function putStored(key: string, value: Snapshot | number, kv?: KVNamespace): Promise<void> {
  try {
    await kv?.put(key, JSON.stringify(value))
  } catch (err) {
    console.warn(`[snapshot] ${key} write failed:`, err instanceof Error ? err.name : 'unknown')
  }
}

/** Keep the newest success and the newest failure known to this isolate. */
function remember(id: SourceId, snapshot: Snapshot | null, failedAt: number, checkedId?: string): Held {
  const held = memory.get(id)
  const newer = (snapshot?.collectedAt ?? 0) > (held?.snapshot?.collectedAt ?? 0) ? snapshot : held?.snapshot
  const next = { snapshot: newer ?? null, failedAt: Math.max(failedAt, held?.failedAt ?? 0) }
  memory.set(id, { ...next, readAt: Date.now(), checkedId })
  return next
}

async function readStored(id: SourceId, kv?: KVNamespace, contentid?: string): Promise<Held> {
  const [snapshot, failedAt] = await Promise.all([
    getStored<Snapshot>(kvKey(id), kv), getStored<number>(failureKey(id), kv),
  ])
  return remember(id, snapshot, failedAt ?? 0, snapshot ? contentid : undefined)
}

async function read(id: SourceId, kv?: KVNamespace, contentid?: string): Promise<Held> {
  const held = memory.get(id)
  // A link from another Worker may already be in KV but absent from local memory.
  if (held?.snapshot) {
    const age = Date.now() - held.readAt
    // Remember only the last link checked against KV, never a list-wide miss.
    if (contentid && contentid === held.checkedId && age < MISS_TTL) return held
    if (age < MEMORY_TTL && (!contentid || held.snapshot.items.some(it => it.contentid === contentid))) return held
  }
  return readStored(id, kv, contentid)
}

/** Collect and store. A failure leaves the last good items in place. */
async function refresh(id: SourceId, collect: () => Promise<CollectResult>, kv?: KVNamespace): Promise<Held> {
  const startedAt = Date.now()
  try {
    const { items, truncated } = await collect()
    if (truncated) console.warn(`[snapshot] ${id} stopped at the page limit`)
    const snapshot = { items, truncated, collectedAt: Date.now() }
    const held = remember(id, snapshot, 0)
    await putStored(kvKey(id), snapshot, kv)
    return held
  } catch (err) {
    if (err instanceof NotConfiguredError) {
      refreshStarted.delete(id)
      throw err
    }
    // Adapter messages hold only the source and the status, never a URL.
    console.warn(`[snapshot] ${id} refresh failed:`, err instanceof Error ? err.message : 'unknown')
    remember(id, null, startedAt)
    await putStored(failureKey(id), startedAt, kv)
    // Another Worker may have succeeded meanwhile.
    return readStored(id, kv)
  }
}

// A collection can be in memory before its KV write finishes.
function refreshResult(id: SourceId, startedAt: number): Held | null {
  const held = memory.get(id)
  return held && Math.max(held.snapshot?.collectedAt ?? 0, held.failedAt) >= startedAt ? held : null
}

/** Wait for the first collection that another request of this isolate runs. */
async function watchMemory(id: SourceId): Promise<Held | null> {
  const startedAt = refreshStarted.get(id)!
  const until = Date.now() + WAIT_LIMIT
  while (refreshStarted.has(id)) {
    const held = refreshResult(id, startedAt)
    if (held || Date.now() >= until) return held
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return null
}

const isFailing = ({ snapshot, failedAt }: Held) => failedAt > (snapshot?.collectedAt ?? 0)

function describe(id: SourceId, held: Held, expired: boolean): SourceResult {
  if (!held.snapshot) return { id, state: 'error', collectedAt: null, truncated: false, items: [] }
  const { items, truncated, collectedAt } = held.snapshot
  const state = isFailing(held) || expired ? 'stale' : items.length ? 'ok' : 'empty'
  return { id, state, collectedAt: new Date(collectedAt).toISOString(), truncated, items }
}

interface LoadOptions {
  contentid?: string
  ttl: number
  collect: () => Promise<CollectResult>
}

/**
 * Serve a source from its last good snapshot. A snapshot older than `ttl` is
 * refreshed in the background. One older than three times `ttl` is refreshed
 * first, for at most WAIT_LIMIT, and served as stale when that does not succeed.
 */
export async function loadSource(id: SourceId, { ttl, collect, contentid }: LoadOptions): Promise<SourceResult> {
  const { kv, ctx } = await platform()
  const held = await read(id, kv, contentid)
  const age = Date.now() - (held.snapshot?.collectedAt ?? 0)
  const expired = age >= ttl * 3
  const backingOff = isFailing(held) && Date.now() - held.failedAt < RETRY_AFTER
  const usable = held.snapshot !== null
  const refreshed = Date.now() - (refreshStarted.get(id) ?? 0) < REFRESH_WINDOW
  if (age < ttl || backingOff || (usable && refreshed)) return describe(id, held, expired)

  if (refreshed) {
    // The first collection is running for another request. Watch for its result
    // instead of collecting twice.
    const found = await watchMemory(id)
    if (found) return describe(id, found, false)
    if (refreshStarted.has(id)) return { id, state: 'pending', collectedAt: null, truncated: false, items: [] }
  }

  const startedAt = Date.now()
  refreshStarted.set(id, startedAt)

  const task = refresh(id, collect, kv)
  // Keep the collection alive when the page stops waiting for it.
  ctx?.waitUntil(task.catch(() => {}))
  if (!expired) {
    task.catch(() => {})
    return describe(id, held, false)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), WAIT_LIMIT) })
  try {
    const fresh = await Promise.race([task, waited]) ?? refreshResult(id, startedAt)
    if (fresh) return describe(id, fresh, false)
    return usable
      ? describe(id, held, true)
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
  const { snapshot } = await read(id, kv, contentid)
  const found = snapshot?.items.find(it => it.contentid === contentid)
  return found && snapshot ? { item: found, collectedAt: snapshot.collectedAt } : null
}
