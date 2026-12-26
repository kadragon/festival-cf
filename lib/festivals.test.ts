import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { item, type FestivalItem } from './sources/types'
import { todayStr } from './date'
import { calendar, filterEligibleFestivals, filterParams, orderFestivals, readFilters, schedule } from './festivals'

const SAT = '20261128'
const SUN = '20261129'

function fest(contentid: string, start: string, end: string): FestivalItem {
  return item({
    contentid, title: contentid, sources: ['tour'], areacode: '서울', eventstartdate: start, eventenddate: end,
  })
}

const ids = (items: FestivalItem[]) => items.map((it) => it.contentid)

/** Classify a list that fits on the first page, after the date check that fetchFestivals applies. */
function classifyAll(items: FestivalItem[]) {
  const listed = filterEligibleFestivals(items, todayStr())
  return schedule(listed, readFilters(new URLSearchParams(), todayStr()), todayStr())
}

afterEach(() => {
  vi.useRealTimers()
})

describe('weekend visits (Nov 28-29, 2026)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-11-28T00:00:00+09:00') })
  })

  function visits(items: FestivalItem[]) {
    return classifyAll(items).groups.flat()
  }

  it('includes a Thursday-to-Saturday festival', () => {
    expect(ids(visits([fest('a', '20261126', '20261128')]))).toEqual(['a'])
  })

  it('excludes a festival that ended Thursday', () => {
    expect(visits([fest('a', '20261120', '20261126')])).toEqual([])
  })

  it('excludes a festival that ended Friday', () => {
    expect(visits([fest('a', '20261120', '20261127')])).toEqual([])
  })

  it('includes festivals that only touch Saturday or only Sunday', () => {
    const items = [
      fest('sat-only', '20261128', '20261128'),
      fest('sun-only', '20261129', '20261129'),
      fest('starts-sun', '20261129', '20261205'),
      fest('long', '20260901', '20261231'),
    ]
    expect(ids(visits(items))).toEqual([
      'sat-only',
      'long',
      'sun-only',
      'starts-sun',
    ])
  })

  it('excludes festivals starting after Sunday', () => {
    expect(visits([fest('a', '20261130', '20261205')])).toEqual([])
  })

  it('on Sunday the window starts today, so a festival that ended Saturday is excluded', () => {
    const items = [fest('ended-sat', '20261127', '20261128'), fest('ends-sun', '20261127', '20261129')]
    vi.setSystemTime(new Date('2026-11-29T00:00:00+09:00'))
    const sections = classifyAll(items)
    expect(ids(sections.groups.flat())).toEqual(['ends-sun'])

  })
})

it('leaves out incomplete, invalid and expired dates', () => {
  const items = [
    fest('missing', '', ''),
    fest('no-start', '', SUN),
    fest('no-end', SUN, ''),
    fest('expired', '20261120', '20261127'),
    fest('reversed', SUN, SAT),
    fest('short', '2026112', SUN),
    fest('letters', 'abcdefgh', SUN),
    fest('no-such-day', SAT, '20261131'),
    fest('bad-month', '20261328', '20261329'),
    fest('today', SAT, SAT),
    fest('tomorrow', SUN, SUN),
    fest('later', '20261201', '20261202'),
  ]
  expect(ids(filterEligibleFestivals(items, SAT))).toEqual(['today', 'tomorrow', 'later'])
})

it('counts weekday starts and keeps the next week separate across New Year', () => {
  const today = '20261231'
  const items = [
    fest('countdown', today, '20270101'),
    fest('sunrise', '20270101', '20270101'),
    fest('saturday', '20270102', '20270102'),
    fest('new-year', '20270103', '20270110'),
    fest('later', '20270104', '20270110'),
    fest('after', '20270111', '20270112'),
  ]
  const filters = readFilters(new URLSearchParams(), today)
  const { groups, periods } = schedule(items, filters, today)
  expect(ids(groups.flat())).toEqual(['saturday', 'new-year'])
  expect(ids(schedule(items, { ...filters, date: 'next' }, today).groups.flat())).toEqual(['new-year', 'later'])
  expect(ids(schedule(items, { ...filters, date: 'today' }, today).groups.flat())).toEqual(['countdown'])
  expect(calendar(periods, filters, today).days.map(d => d.count)).toEqual([1, 2, 1, 1, 2, 2, 2, 2, 2, 2, 2, 1, 1, 0])
})

it('uses the current visit weekend after a fetch crosses into Monday', () => {
  vi.useFakeTimers({ now: new Date('2026-11-29T23:59:59+09:00') })
  const items = [fest('sun', SUN, SUN), fest('next', '20261205', '20261206')]
  expect(ids(classifyAll(items).groups.flat())).toEqual(['sun'])
  vi.setSystemTime(new Date('2026-11-30T00:00:00+09:00'))
  expect(ids(classifyAll(items).groups.flat())).toEqual(['next'])
})

it('keeps presets and explicit days in shared URLs and discards invalid selections', () => {
  const query = new URLSearchParams('area=서울&date=next&day=20261205&kind=festival')
  expect(filterParams(readFilters(query, SAT)).toString()).toBe(query.toString())
  for (const day of ['20261131', '20261127', '20261212', 'other']) {
    expect(readFilters(new URLSearchParams(`date=bad&area=bad&kind=bad&day=${day}`), SAT))
      .toEqual({ date: 'weekend', day: '', area: '', kind: 'all' })
  }
})

it('prioritizes Sunday visits, then fills remaining poster slots in end-date order', () => {
  const poster = (id: string, end: string) => ({ ...fest(id, SAT, end), firstimage: 'image' })
  const items = [
    poster('long', '20261231'), poster('third', '20261201'), poster('second', SUN), poster('first', SAT),
    { ...poster('show', SAT), kind: 'performance' as const }, fest('no-image', SAT, SAT),
    { ...poster('later', '20261205'), eventstartdate: '20261205' },
  ]
  const filters = readFilters(new URLSearchParams('kind=performance'), SAT)
  const result = schedule(items, filters, SAT)
  expect(ids(result.leads)).toEqual(['second', 'third', 'long'])
  expect(ids(schedule(items.slice(1), filters, SAT).leads)).toEqual(['second', 'third', 'first'])
  expect(ids(schedule(items, filters, SUN).leads)).toEqual(['second', 'third', 'long'])
  expect(ids(result.groups.flat())).toEqual(['show'])
  expect(schedule(items.slice(3), filters, SAT).leads).toHaveLength(1)
  expect(schedule(items.slice(4), filters, SAT).leads).toEqual([])
})

describe('order and weekend visits over the whole list', () => {
  const many = (prefix: string, count: number, start: string) =>
    Array.from({ length: count }, (_, i) => fest(`${prefix}${String(i).padStart(3, '0')}`, start, '20261231'))

  it('reserves first-page places for upcoming events and loses none', () => {
    const items = [...many('on', 80, '20261101'), ...many('up', 30, '20261205')]
    const ordered = orderFestivals(items, SAT, 50)
    const first = ordered.slice(0, 50)
    expect(first.filter(it => it.eventstartdate <= SAT)).toHaveLength(30)
    expect(first.filter(it => it.eventstartdate > SAT)).toHaveLength(20)
    expect(new Set(ids(ordered)).size).toBe(110)
  })

  it('fills the first page with upcoming events when few are ongoing', () => {
    const ordered = orderFestivals([...many('on', 5, '20261101'), ...many('up', 60, '20261205')], SAT, 50)
    expect(ordered.slice(0, 50).filter(it => it.eventstartdate > SAT)).toHaveLength(45)
  })

  it('puts festivals before performances', () => {
    const show = { ...fest('show', '20260101', '20261231'), kind: 'performance' as const }
    expect(ids(orderFestivals([show, fest('fair', '20261120', '20261231')], SAT, 50))).toEqual(['fair', 'show'])
  })

  it('counts the entire region before filtering and paging, including matches beyond row 100', () => {
    const all = [...many('v', 130, '20261101'), ...many('later', 10, '20261201')]
    const filters = readFilters(new URLSearchParams('day=20261201'), SAT)
    const { groups, periods } = schedule(all, filters, SAT)
    const summary = calendar(periods, filters, SAT)
    expect(groups.flat()).toHaveLength(140)
    expect(summary.days.slice(0, 4).map(d => d.count)).toEqual([130, 130, 130, 140])
    expect(summary.counts).toEqual([0, 130, 10])
    const shows = all.slice(100).map(it => ({ ...it, kind: 'performance' as const }))
    const kind = { ...filters, kind: 'performance' as const }
    const filtered = schedule([...all.slice(0, 100), ...shows], kind, SAT)
    expect(filtered.groups.flat()).toHaveLength(40)
    expect(calendar(filtered.periods, kind, SAT).days[0].count).toBe(30)
  })
})
