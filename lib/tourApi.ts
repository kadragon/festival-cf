import { createHash } from 'node:crypto'
import { regionFromQuery } from './areaCodes'
import { todayStr } from './date'
import { type calendar, filterEligibleFestivals, isValidYmd, orderFestivals } from './festivals'
import { mergeEvents } from './merge'
import { findStored, loadSource, type SourceStatus } from './snapshot'
import { parseEventId } from './sources/ids'
import { kcisa, KCISA_END } from './sources/kcisa'
import { kopis } from './sources/kopis'
import { event, fstvl, isYearRound } from './sources/standard'
import { tour, tourLocation } from './sources/tour'
import { 
  SOURCE_IDS, type FestivalDetail, type FestivalItem, type SourceAdapter, type SourceId, type SourceItem,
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

const kcisaClosed = (today = todayStr()) => today >= KCISA_END

const load = (id: SourceId, contentid?: string) => {
  const { adapter, ttl } = REGISTRY[id]
  return loadSource(id, { ttl, collect: adapter.collect, contentid })
}

/**
 * Group offsets can shift at KST midnight even if the regional order and
 * card fields are unchanged. Use the same day that determined membership.
 * Replay earlier pages when an event gains another ID the feed must remember.
 */
function listVersion(items: FestivalItem[], today: string): string {
  const cards = items.map(it =>
    [it.contentid, it.mergedIds?.toSorted(), it.title, it.addr1 || it.addr2, it.eventstartdate, it.eventenddate,
      it.firstimage, it.imageWhole, it.kind, it.areacode, it.sigungucode])
  return createHash('sha256').update(JSON.stringify([today, cards])).digest('hex').slice(0, 12)
}

// TourAPI snapshots keep the two address lines as the source sent them.
function fromSnapshot(row: SourceItem): SourceItem {
  return row.sources[0] === 'tour' ? { ...row, ...tourLocation(row) } : row
}

// Standard data rows carry their detail, which the list does not need.
function listFields(source: SourceItem): FestivalItem {
  const { overview: _o, homepage: _h, price: _p, playtime: _t, age: _a, organizer: _r, booking: _b, ...fields } = fromSnapshot(source)
  return fields
}

/** Every current and upcoming event of a region, merged across the sources. */
export async function fetchFestivals(area: string) {
  const active = SOURCE_IDS.filter(id => id !== 'kcisa' || !kcisaClosed())
  const loaded = await Promise.all(active.map(id => load(id)))
  // Loading can cross the midnight when numeric links start returning 410.
  const today = todayStr()
  const results = loaded.filter(({ id }) => id !== 'kcisa' || !kcisaClosed(today))
  const region = regionFromQuery(area)
  const listed = results.flatMap(({ id, items }) => items.filter(it => !REGISTRY[id].excludes?.(it)).map(listFields))
  const current = filterEligibleFestivals(mergeEvents(listed), today)
  // An empty source next to a failed one does not prove that there are no events.
  const failed = results.some(it => it.state === 'error' || it.state === 'stale')
  if (!current.length && (failed || !results.some(it => it.collectedAt))) {
    throw new Error('No event source is available')
  }
  const items = current.filter(it => !region || it.areacode === region)
  const sources: SourceStatus[] = results.map(({ items: _, ...status }) => status)
  const ordered = orderFestivals(items, today, PAGE_SIZE)
  return { items: ordered, sources, today, version: listVersion(ordered, today) }
}

/** The answer of GET /api/festivals, which the festival feed reads in the browser. */
export interface FestivalListPage {
  /** Complete filtered counts, only for grouped pages. */
  summary?: ReturnType<typeof calendar>
  items: FestivalItem[]
  hasMore: boolean
  sources: SourceStatus[]
  /** Identifies the list that the page was cut from. */
  version: string
}

export function festivalPage<T>(items: T[], page: number) {
  return { items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), hasMore: items.length > page * PAGE_SIZE }
}

export type FestivalLookup =
  | { state: 'found'; detail: FestivalDetail; storedAt: string | null }
  | { state: 'missing' }
  /** A KCISA link opened after the culture portal closed. */
  | { state: 'retired' }

/** Fill the detail fields that the source left out. */
function toDetail(source: SourceItem): FestivalDetail {
  return {
    overview: '', homepage: '', price: '', playtime: '', age: '', organizer: '', booking: [], ...source,
    eventstartdate: isValidYmd(source.eventstartdate) ? source.eventstartdate : '',
    eventenddate: isValidYmd(source.eventenddate) ? source.eventenddate : '',
  }
}

export async function fetchFestivalDetail(contentid: string): Promise<FestivalLookup> {
  const id = parseEventId(contentid)
  if (!id) return { state: 'missing' }
  const retired = () => id.source === 'kcisa' && kcisaClosed()
  if (retired()) return { state: 'retired' }

  const { adapter, excludes } = REGISTRY[id.source]
  if (!adapter.detail) {
    const { items, state, collectedAt, truncated } = await load(id.source, contentid)
    const found = items.find(it => it.contentid === contentid)
    if (found && excludes?.(found)) return { state: 'missing' }
    if (found) return { state: 'found', detail: toDetail(found), storedAt: state === 'stale' ? collectedAt : null }
    // Without a complete collection a missing row proves nothing.
    if (truncated || (state !== 'ok' && state !== 'empty')) throw new Error(`${id.source} is unavailable`)
    return { state: 'missing' }
  }
  try {
    const detail = await adapter.detail(id.nativeId)
    if (retired()) return { state: 'retired' }
    if (detail && detail.contentid !== contentid) throw new Error('Unexpected event ID')
    return detail ? { state: 'found', detail: toDetail(detail), storedAt: null } : { state: 'missing' }
  } catch (err) {
    const stored = retired() ? null : await findStored(id.source, contentid)
    if (retired()) return { state: 'retired' }
    if (!stored) throw err
    console.warn('[tourApi] detail unavailable, using the stored row:', err instanceof Error ? err.message : 'unknown')
    return { state: 'found', detail: toDetail(fromSnapshot(stored.item)), storedAt: new Date(stored.collectedAt).toISOString() }
  }
}
