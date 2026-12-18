import type { FestivalItem } from './tourApi'

export interface FestivalTiers {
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

/**
 * Festivals whose [eventstartdate, eventenddate] overlaps the visit window
 * [from, to] (YYYYMMDD) — this weekend's Saturday and Sunday, with `from`
 * raised to today once Saturday has passed. Items with a missing/invalid date
 * or start > end are skipped; duplicates are dropped by contentid (first
 * wins). Pure filter over already-fetched items — makes no API calls.
 */
export function filterWeekendVisit(
  items: FestivalItem[],
  from: string,
  to: string
): FestivalItem[] {
  const seen = new Set<string>()
  const result: FestivalItem[] = []
  for (const it of items) {
    const { eventstartdate: start, eventenddate: end } = it
    if (!isValidYmd(start) || !isValidYmd(end) || start > end) continue
    if (start > to || end < from) continue
    if (seen.has(it.contentid)) continue
    seen.add(it.contentid)
    result.push(it)
  }
  return result
}

// KCISA returns current and future events together in start-date order.
export function splitFestivalTiers(items: FestivalItem[], today: string, weekend: string): FestivalTiers {
  const ongoing = items.filter(it => it.eventstartdate <= today && it.eventenddate >= today)
  const future = items.filter(it => it.eventstartdate > today)
  return {
    ongoing,
    thisWeekend: future.filter(it => it.eventstartdate <= weekend),
    upcoming: future.filter(it => it.eventstartdate > weekend),
  }
}
