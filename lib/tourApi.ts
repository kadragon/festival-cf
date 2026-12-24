import { createHash } from 'node:crypto'
import { AREA_CODES } from './areaCodes'
import { todayStr } from './date'
import { filterEligibleFestivals, orderFestivals } from './festivals'
import { mergeEvents } from './merge'
import { findStored, loadSource, type SourceStatus } from './snapshot'
import { kcisa, KCISA_END } from './sources/kcisa'
import { kopis } from './sources/kopis'
import { event, fstvl, isYearRound } from './sources/standard'
import { tour } from './sources/tour'
import { 
  SOURCE_IDS, toDetail, type FestivalDetail, type FestivalItem, type SourceAdapter, type SourceId, type SourceItem,
} from './sources/types'

export type { SourceStatus } from './snapshot'
export { SOURCES, type FestivalDetail, type FestivalItem, type SourceId } from './sources/types'

const HOUR = 3_600_000

// TourAPI may be stored because its application has the system type "서버구축".
// See docs/design/multi-source-events.md.
const REGISTRY: Record<SourceId, {
  adapter: SourceAdapter
  ttl: number
  /** Stored rows of this source that are never shown. */
  excludes?: (it: SourceItem) => boolean
}> = {
  tour: { adapter: tour, ttl: 6 * HOUR },
  fstvl: { adapter: fstvl, ttl: 12 * HOUR, excludes: isYearRound },
  kcisa: { adapter: kcisa, ttl: HOUR / 2 },
  kopis: { adapter: kopis, ttl: 6 * HOUR },
  event: { adapter: event, ttl: 12 * HOUR, excludes: isYearRound },
}

const PAGE_SIZE = 50

const kcisaClosed = () => todayStr() >= KCISA_END

const load = (id: SourceId) => {
  const { adapter, ttl } = REGISTRY[id]
  return loadSource(id, { ttl, collect: adapter.collect })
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
  const listed = results.flatMap(({ id, items }) => items.filter(it => !REGISTRY[id].excludes?.(it)).map(listFields))
  const items = filterEligibleFestivals(mergeEvents(listed), todayStr())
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

  const { adapter, excludes } = REGISTRY[id.source]
  if (!adapter.detail) {
    const { items, state, collectedAt, truncated } = await load(id.source)
    const found = items.find(it => it.contentid === contentid)
    if (found && excludes?.(found)) return { state: 'missing' }
    if (found) return { state: 'found', detail: toDetail(found), storedAt: state === 'stale' ? collectedAt : null }
    // Without a complete collection a missing row proves nothing.
    if (truncated || (state !== 'ok' && state !== 'empty')) throw new Error(`${id.source} is unavailable`)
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
