import { endOfWeekStr, todayStr, weekendRange } from './date'
import type { FestivalItem } from './tourApi'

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
 * Festivals whose [eventstartdate, eventenddate] overlaps the visit window
 * [from, to] (YYYYMMDD) — this weekend's Saturday and Sunday, with `from`
 * raised to today once Saturday has passed. Items with a missing/invalid date
 * or start > end are skipped; duplicates are dropped by contentid (first
 * wins). Pure filter over already-fetched items — makes no API calls.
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

// KCISA returns current and future events together in start-date order.
function splitFestivalTiers(items: FestivalItem[], today: string, weekend: string): FestivalTiers {
  const eligible = filterEligibleFestivals(items, today)
  const ongoing = eligible.filter(it => it.eventstartdate <= today)
  const future = eligible.filter(it => it.eventstartdate > today)
  return {
    ongoing,
    thisWeekend: future.filter(it => it.eventstartdate <= weekend),
    upcoming: future.filter(it => it.eventstartdate > weekend),
  }
}

// Capture the tier cutoffs before fetching. The visit window uses the week
// when the list arrives, which can differ across Sunday midnight in KST.
export function createFestivalClassifier() {
  const today = todayStr()
  const weekEnd = endOfWeekStr()

  return (items: FestivalItem[]) => {
    const tiers = splitFestivalTiers(items, today, weekEnd)
    const weekend = weekendRange()
    const from = weekend.saturday > today ? weekend.saturday : today
    return {
      ...tiers,
      weekend,
      weekendVisitItems: filterWeekendVisit(items, from, weekend.sunday),
    }
  }
}
