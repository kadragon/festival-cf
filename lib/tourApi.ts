import { createHash } from 'node:crypto'
import { AREA_CODES } from './areaCodes'
import { todayStr } from './date'
import { filterEligibleFestivals, orderFestivals } from './festivals'
import { mergeEvents } from './merge'
import { findStored, loadSource, type SourceStatus } from './snapshot'
import { kcisa, KCISA_END } from './sources/kcisa'
import { kopis } from './sources/kopis'
import { event, fstvl } from './sources/standard'
import { tour } from './sources/tour'
import { 
  SOURCE_IDS, toDetail, type FestivalDetail, type FestivalItem, type SourceAdapter, type SourceId, type SourceItem,
} from './sources/types'

export type { SourceStatus } from './snapshot'
export { SOURCES, type FestivalDetail, type FestivalItem, type SourceId } from './sources/types'

const HOUR = 3_600_000

// KTO's ordinary usage type does not allow storing responses on a server, so
// TourAPI rows stay in Worker memory. See docs/design/multi-source-events.md.
const REGISTRY: Record<SourceId, { adapter: SourceAdapter; ttl: number; persist: boolean }> = {
  tour: { adapter: tour, ttl: HOUR / 2, persist: false },
  fstvl: { adapter: fstvl, ttl: 12 * HOUR, persist: true },
  kcisa: { adapter: kcisa, ttl: HOUR / 2, persist: true },
  kopis: { adapter: kopis, ttl: 6 * HOUR, persist: true },
  event: { adapter: event, ttl: 12 * HOUR, persist: true },
}

const PAGE_SIZE = 50

const kcisaClosed = () => todayStr() >= KCISA_END

const load = (id: SourceId) => {
  const { adapter, ttl, persist } = REGISTRY[id]
  return loadSource(id, { ttl, persist, collect: adapter.collect })
}

/** Changes when an event moves, so the client knows that its page offsets no longer fit. */
function listVersion(items: FestivalItem[]): string {
  return createHash('sha256').update(items.map(it => it.contentid).join()).digest('hex').slice(0, 12)
}

// Standard data rows carry their detail, which the list does not need.
function listFields(source: SourceItem): FestivalItem {
  const { overview: _o, homepage: _h, price: _p, playtime: _t, age: _a, organizer: _r, booking: _b, ...fields } = source
  return fields
}

/** Every current and upcoming event of a region, merged across the sources. */
export async function fetchFestivals(area: string) {
  const active = SOURCE_IDS.filter(id => id !== 'kcisa' || !kcisaClosed())
  const results = await Promise.all(active.map(load))
  if (!results.some(it => it.collectedAt)) throw new Error('No event source is available')
  const region = AREA_CODES.some(({ code }) => code === area) ? area : ''
  const items = filterEligibleFestivals(mergeEvents(results.flatMap(it => it.items.map(listFields))), todayStr())
    .filter(it => !region || it.areacode === region)
  const sources: SourceStatus[] = results.map(({ items: _, ...status }) => status)
  const ordered = orderFestivals(items, todayStr(), PAGE_SIZE)
  return { items: ordered, sources, version: listVersion(ordered) }
}

export function festivalPage<T>(items: T[], page: number) {
  return { items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), hasMore: items.length > page * PAGE_SIZE }
}

export type FestivalLookup =
  | { state: 'found'; detail: FestivalDetail; storedAt: string | null }
  | { state: 'missing' }
  /** A KCISA link opened after the culture portal closed. */
  | { state: 'retired' }

/** The prefix names the source. Bare digits are KCISA links from before the other sources. */
function parseId(contentid: string): { source: SourceId; nativeId: string } | null {
  if (/^\d+$/.test(contentid)) return { source: 'kcisa', nativeId: contentid }
  const [, source, nativeId] = contentid.match(/^(tour|fstvl|kopis|event)-(\w+)$/) ?? []
  return source ? { source: source as SourceId, nativeId } : null
}

export async function fetchFestivalDetail(contentid: string): Promise<FestivalLookup> {
  const id = parseId(contentid)
  if (!id) return { state: 'missing' }
  if (id.source === 'kcisa' && kcisaClosed()) return { state: 'retired' }

  const { adapter } = REGISTRY[id.source]
  if (!adapter.detail) {
    const { items, state, collectedAt } = await load(id.source)
    const found = items.find(it => it.contentid === contentid)
    if (found) return { state: 'found', detail: toDetail(found), storedAt: state === 'stale' ? collectedAt : null }
    // Without a complete collection a missing row proves nothing.
    if (state !== 'ok' && state !== 'empty') throw new Error(`${id.source} is unavailable`)
    return { state: 'missing' }
  }
  try {
    const detail = await adapter.detail(id.nativeId)
    return detail ? { state: 'found', detail, storedAt: null } : { state: 'missing' }
  } catch (err) {
    const stored = await findStored(id.source, contentid)
    if (!stored) throw err
    console.warn('[tourApi] detail unavailable, using the stored row:', err instanceof Error ? err.message : 'unknown')
    return { state: 'found', detail: toDetail(stored.item), storedAt: new Date(stored.collectedAt).toISOString() }
  }
}
