import { regionFromQuery } from './areaCodes'
import { offsetDay, weekendRange } from './date'
import type { FestivalItem } from './sources/types'

export function isValidYmd(s: string): boolean {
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

export const DATES = { today: '오늘', weekend: '이번 주말', next: '다음 주', all: '전체 일정' }
export const KINDS = { all: '전체', festival: '축제', performance: '공연' }
export const GROUPS = ['이번 주말이 마지막', '지금 열리는 중', '곧 시작'] as const

export interface Filters {
  area: string
  date: keyof typeof DATES
  day: string
  kind: keyof typeof KINDS
}

export function readFilters(query: URLSearchParams, today: string): Filters {
  const date = query.get('date')
  const day = query.get('day') ?? ''
  const kind = query.get('kind')
  return {
    area: regionFromQuery(query.get('area') ?? ''),
    date: date === 'today' || date === 'next' || date === 'all' ? date : 'weekend',
    day: isValidYmd(day) && day >= today && day <= offsetDay(today, 13) ? day : '',
    kind: kind === 'festival' || kind === 'performance' ? kind : 'all',
  }
}

export function filterParams({ area, date, day, kind }: Filters) {
  const params = new URLSearchParams()
  if (area) params.set('area', area)
  params.set('date', date)
  if (day) params.set('day', day)
  if (kind !== 'all') params.set('kind', kind)
  return params
}

export function dateRange({ date, day }: Filters, today: string) {
  if (day) return { from: day, to: day }
  const { saturday, sunday } = weekendRange(today)
  switch (date) {
    case 'today': return { from: today, to: today }
    case 'weekend': return { from: saturday > today ? saturday : today, to: sunday }
    case 'next': return { from: offsetDay(sunday, 1), to: offsetDay(sunday, 7) }
    case 'all': return { from: today, to: '' }
  }
}

type Period = Pick<FestivalItem, 'eventstartdate' | 'eventenddate'>

export function overlaps(it: Period, { from, to }: ReturnType<typeof dateRange>) {
  return it.eventenddate >= from && (!to || it.eventstartdate <= to)
}

function groupOf(it: Period, today: string, weekend: ReturnType<typeof weekendRange>) {
  if (it.eventstartdate > today) return 2
  return it.eventenddate >= weekend.saturday && it.eventenddate <= weekend.sunday ? 0 : 1
}

function byEnd(a: FestivalItem, b: FestivalItem) {
  return a.eventenddate.localeCompare(b.eventenddate)
}

export function groupEvents(items: FestivalItem[], today: string) {
  const weekend = weekendRange(today)
  const groups: FestivalItem[][] = [[], [], []]
  for (const it of items) groups[groupOf(it, today, weekend)].push(it)
  groups[0].sort(byEnd)
  groups[1].sort(byEnd)
  groups[2].sort((a, b) => a.eventstartdate.localeCompare(b.eventstartdate) || byEnd(a, b))
  return groups
}

const PREVIEW_SIZE = 4
const MORE_SIZE = 20

export function groupPage(group: FestivalItem[], page: number) {
  const start = page === 1 ? 0 : PREVIEW_SIZE + (page - 2) * MORE_SIZE
  const end = start + (page === 1 ? PREVIEW_SIZE : MORE_SIZE)
  return { items: group.slice(start, end), hasMore: group.length > end }
}

/** Called before paging, with every eligible event in the chosen region. */
export function schedule(items: FestivalItem[], filters: Filters, today: string) {
  const weekend = dateRange({ ...filters, date: 'weekend', day: '' }, today)
  const leads = items.filter(it => it.kind === 'festival' && it.firstimage && overlaps(it, weekend))
    .sort((a, b) => Number(a.eventenddate < weekend.to) - Number(b.eventenddate < weekend.to) || byEnd(a, b))
    .slice(0, 3)
  const regional = items.filter(it => filters.kind === 'all' || it.kind === filters.kind)
  const range = dateRange(filters, today)
  const groups = groupEvents(regional.filter(it => overlaps(it, range)), today)
  // Only dates travel beyond page one, so counts can roll over while a tab stays open.
  const periods = regional.map(it => [it.eventstartdate, it.eventenddate] as const)
  return { groups, leads, periods }
}

export function calendar(periods: ReturnType<typeof schedule>['periods'], filters: Filters, today: string) {
  const range = dateRange(filters, today)
  const weekend = weekendRange(today)
  const counts = [0, 0, 0]
  const days = Array.from({ length: 14 }, (_, i) => ({ day: offsetDay(today, i), count: 0 }))
  for (const [eventstartdate, eventenddate] of periods) {
    const it = { eventstartdate, eventenddate }
    if (overlaps(it, range)) counts[groupOf(it, today, weekend)]++
    for (const entry of days) {
      if (eventstartdate <= entry.day && eventenddate >= entry.day) entry.count++
    }
  }
  return { days, counts, total: counts.reduce((a, b) => a + b), range }
}
