import { todayStr, weekendRange } from './date'
import type { FestivalItem } from './sources/types'

/** Cards sent with the page for the weekend filter. */
const WEEKEND_LIMIT = 100

interface FestivalTiers {
  ongoing: FestivalItem[]
  thisWeekend: FestivalItem[]
  upcoming: FestivalItem[]
}

function isValidYmd(s: string): boolean {
  if (!/^\d{8}$/.test(s)) return false
  const y = Number(s.slice(0, 4))
  const m = Number(s.slice(4, 6))
  const d = Number(s.slice(6, 8))
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function hasValidDates({ eventstartdate: start, eventenddate: end }: FestivalItem) {
  return isValidYmd(start) && isValidYmd(end) && start <= end
}

export function filterEligibleFestivals(items: FestivalItem[], today: string) {
  return items.filter(it => hasValidDates(it) && it.eventenddate >= today)
}

/**
 * Festivals before performances, each by start date. The first page keeps up to
 * two fifths of its places for upcoming events, because the ongoing ones alone
 * can fill it.
 */
export function orderFestivals(items: FestivalItem[], today: string, pageSize: number): FestivalItem[] {
  const sorted = [...items].sort((a, b) =>
    Number(a.kind === 'performance') - Number(b.kind === 'performance') ||
    a.eventstartdate.localeCompare(b.eventstartdate) || a.contentid.localeCompare(b.contentid))
  const ongoing = sorted.filter(it => it.eventstartdate <= today)
  const upcoming = sorted.filter(it => it.eventstartdate > today)
  const reserved = Math.min(upcoming.length, Math.floor(pageSize * 0.4))
  const lead = [...ongoing.slice(0, pageSize - reserved), ...upcoming.slice(0, pageSize)].slice(0, pageSize)
  const first = new Set(lead)
  return [...lead, ...sorted.filter(it => !first.has(it))]
}

const eventIds = (it: FestivalItem) => [it.contentid, ...(it.mergedIds ?? [])]

export const shownIds = (items: FestivalItem[]) => new Set(items.flatMap(eventIds))

/**
 * Drop incoming events already shown. When a source comes or goes, one event can
 * return under another source's ID, so the merged IDs count as well. Every ID is
 * added to `shown`, because a dropped event can be the only link to its next ID.
 */
export function withoutShown(shown: Set<string>, incoming: FestivalItem[]): FestivalItem[] {
  return incoming.filter(it => {
    const ids = eventIds(it)
    const isNew = !ids.some(id => shown.has(id))
    ids.forEach(id => shown.add(id))
    return isNew
  })
}

/**
 * Festivals whose [eventstartdate, eventenddate] overlaps the visit window
 * [from, to] (YYYYMMDD) — this weekend's Saturday and Sunday, with `from`
 * raised to today once Saturday has passed. Items with a missing/invalid date
 * or start > end are skipped; duplicates are dropped by contentid (first
 * wins).
 */
function filterWeekendVisit(
  items: FestivalItem[],
  from: string,
  to: string
): FestivalItem[] {
  const seen = new Set<string>()
  const result: FestivalItem[] = []
  for (const it of items) {
    const { eventstartdate: start, eventenddate: end } = it
    if (!hasValidDates(it)) continue
    if (start > to || end < from) continue
    if (seen.has(it.contentid)) continue
    seen.add(it.contentid)
    result.push(it)
  }
  return result
}

function splitFestivalTiers(
  items: FestivalItem[],
  today: string,
  weekend: { saturday: string; sunday: string }
): FestivalTiers {
  const eligible = filterEligibleFestivals(items, today)
  const ongoing = eligible.filter(it => it.eventstartdate <= today)
  const future = eligible.filter(it => it.eventstartdate > today)
  const startsOnWeekend = (it: FestivalItem) =>
    it.eventstartdate >= weekend.saturday && it.eventstartdate <= weekend.sunday
  return {
    ongoing,
    thisWeekend: future.filter(startsOnWeekend),
    upcoming: future.filter(it => !startsOnWeekend(it)),
  }
}

// Capture the tier cutoffs before fetching. The visit window uses the week
// when the list arrives, which can differ across Sunday midnight in KST.
export function createFestivalClassifier() {
  const today = todayStr()
  const tierWeekend = weekendRange()

  // `items` is the first page. The visit list draws on `all` of the region's events.
  return (items: FestivalItem[], all: FestivalItem[] = items) => {
    const tiers = splitFestivalTiers(items, today, tierWeekend)
    const weekend = weekendRange()
    const from = weekend.saturday > today ? weekend.saturday : today
    const visits = filterWeekendVisit(all, from, weekend.sunday)
    return {
      ...tiers,
      weekend,
      weekendVisitItems: visits.slice(0, WEEKEND_LIMIT),
      weekendVisitCount: visits.length,
    }
  }
}
