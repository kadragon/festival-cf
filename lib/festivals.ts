import { todayStr, weekendRange } from './date'
import type { FestivalItem } from './sources/types'

/** Cards sent with the page for the weekend filter. */
const WEEKEND_LIMIT = 100

interface FestivalTiers {
  ongoing: FestivalItem[]
  thisWeekend: FestivalItem[]
  upcoming: FestivalItem[]
}

/** What the home page shows before any scrolling. */
export interface FestivalSections extends FestivalTiers {
  /** The KST day that the tiers were cut for. */
  today: string
  weekend: { saturday: string; sunday: string }
  weekendVisitItems: FestivalItem[]
  /** Every event open this weekend, including those beyond weekendVisitItems. */
  weekendVisitCount: number
  /** How many of those are still open on Sunday. */
  sundayVisitCount: number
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

function splitFestivalTiers(
  items: FestivalItem[],
  today: string,
  weekend: { saturday: string; sunday: string }
): FestivalTiers {
  const future = items.filter(it => it.eventstartdate > today)
  const startsOnWeekend = (it: FestivalItem) =>
    it.eventstartdate >= weekend.saturday && it.eventstartdate <= weekend.sunday
  return {
    ongoing: items.filter(it => it.eventstartdate <= today),
    thisWeekend: future.filter(startsOnWeekend),
    upcoming: future.filter(it => !startsOnWeekend(it)),
  }
}

// Capture the tier cutoffs before fetching. The visit window uses the week
// when the list arrives, which can differ across Sunday midnight in KST.
export function createFestivalClassifier() {
  const today = todayStr()
  const tierWeekend = weekendRange()

  // The visit list draws on `all` of the region's events. Both lists come from
  // fetchFestivals, which has already left out invalid dates, ended events and
  // repeated IDs.
  return (firstPage: FestivalItem[], all: FestivalItem[]): FestivalSections => {
    const tiers = splitFestivalTiers(firstPage, today, tierWeekend)
    const weekend = weekendRange()
    // Once Saturday has passed, an event must still be open today.
    const from = weekend.saturday > today ? weekend.saturday : today
    const visits = all.filter(it => it.eventstartdate <= weekend.sunday && it.eventenddate >= from)
    return {
      ...tiers,
      today,
      weekend,
      weekendVisitItems: visits.slice(0, WEEKEND_LIMIT),
      weekendVisitCount: visits.length,
      sundayVisitCount: visits.filter(it => it.eventenddate >= weekend.sunday).length,
    }
  }
}

export const stillOpen = (items: FestivalItem[], today: string) => items.filter(it => it.eventenddate >= today)

/**
 * The sections of a page that stayed open until `today`. Returns no visits once
 * the week has changed, because the page holds only those of its own weekend.
 */
export function sectionsOn(sections: FestivalSections, today: string): FestivalSections {
  if (today === sections.today) return sections
  const { ongoing, thisWeekend, upcoming, weekendVisitItems, weekendVisitCount, sundayVisitCount } = sections
  const weekend = weekendRange(today)
  const sameWeekend = weekend.sunday === sections.weekend.sunday
  return {
    ...splitFestivalTiers(stillOpen([...ongoing, ...thisWeekend, ...upcoming], today), today, weekend),
    today,
    weekend,
    weekendVisitItems: sameWeekend ? stillOpen(weekendVisitItems, today) : [],
    weekendVisitCount: !sameWeekend ? 0 : today === weekend.sunday ? sundayVisitCount : weekendVisitCount,
    sundayVisitCount: sameWeekend ? sundayVisitCount : 0,
  }
}
