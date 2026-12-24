import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { item, type FestivalItem } from './sources/types'
import { createFestivalClassifier, filterEligibleFestivals, orderFestivals, shownIds, withoutShown } from './festivals'
import { mergeEvents } from './merge'

const SAT = '20261128'
const SUN = '20261129'

function fest(contentid: string, start: string, end: string): FestivalItem {
  return item({
    contentid, title: contentid, sources: ['tour'], areacode: '서울', eventstartdate: start, eventenddate: end,
  })
}

const ids = (items: FestivalItem[]) => items.map((it) => it.contentid)

afterEach(() => {
  vi.useRealTimers()
})

describe('weekend visits (Nov 28-29, 2026)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-11-28T00:00:00+09:00') })
  })

  function visits(items: FestivalItem[]) {
    return createFestivalClassifier()(items).weekendVisitItems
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
      'sun-only',
      'starts-sun',
      'long',
    ])
  })

  it('excludes festivals starting after Sunday', () => {
    expect(visits([fest('a', '20261130', '20261205')])).toEqual([])
  })

  it('dedupes by contentid, keeping the first occurrence', () => {
    const items = [fest('a', '20261128', '20261129'), fest('a', '20261128', '20261129'), fest('b', '20261129', '20261129')]
    expect(ids(visits(items))).toEqual(['a', 'b'])
  })

  it('excludes missing and invalid dates', () => {
    const items = [
      fest('empty-start', '', '20261129'),
      fest('empty-end', '20261128', ''),
      fest('short', '2026112', '20261129'),
      fest('letters', 'abcdefgh', '20261129'),
      fest('no-such-day', '20261128', '20261131'),
      fest('bad-month', '20261328', '20261329'),
      fest('reversed', '20261129', '20261128'),
      fest('ok', '20261128', '20261128'),
    ]
    expect(ids(visits(items))).toEqual(['ok'])
  })

  it('on Sunday the window starts today, so a festival that ended Saturday is excluded', () => {
    const items = [fest('ended-sat', '20261127', '20261128'), fest('ends-sun', '20261127', '20261129')]
    vi.setSystemTime(new Date('2026-11-29T00:00:00+09:00'))
    const sections = createFestivalClassifier()(items)
    expect(ids(sections.weekendVisitItems)).toEqual(['ends-sun'])
    expect(sections.weekend).toEqual({ saturday: SAT, sunday: SUN })
  })

  it('does not mutate the input', () => {
    const items = [fest('a', '20261128', '20261128'), fest('a', '20261128', '20261128')]
    visits(items)
    expect(items).toHaveLength(2)
  })
})

it('excludes incomplete, invalid and expired dates from festival tiers', () => {
  const items = [
    fest('missing', '', ''),
    fest('no-start', '', SUN),
    fest('no-end', SUN, ''),
    fest('expired', '20261120', '20261127'),
    fest('reversed', SUN, SAT),
    fest('invalid', SAT, '20261131'),
    fest('today', SAT, SAT),
    fest('tomorrow', SUN, SUN),
    fest('later', '20261201', '20261202'),
  ]
  expect(ids(filterEligibleFestivals(items, SAT))).toEqual(['today', 'tomorrow', 'later'])
  vi.useFakeTimers({ now: new Date('2026-11-28T00:00:00+09:00') })
  const tiers = createFestivalClassifier()(items)
  expect(ids(tiers.ongoing)).toEqual(['today'])
  expect(ids(tiers.thisWeekend)).toEqual(['tomorrow'])
  expect(ids(tiers.upcoming)).toEqual(['later'])
})

describe('first-page festival sections', () => {
  it('keeps source order and the first matching visit independently of tier order', () => {
    vi.useFakeTimers({ now: new Date('2026-11-27T12:00:00+09:00') })
    const friday = fest('a', '20261127', '20261127')
    const saturday = fest('a', SAT, SUN)
    const ongoing = fest('b', '20261127', SAT)
    const items = [friday, saturday, ongoing, fest('a', SUN, SUN)]
    const classify = createFestivalClassifier()
    const sections = classify(items)
    expect(sections.ongoing).toEqual([friday, ongoing])
    expect(ids(sections.thisWeekend)).toEqual(['a', 'a'])
    expect(sections.weekendVisitItems).toEqual([saturday, ongoing])
  })

  it('uses the new visit weekend but the original tiers when a fetch crosses into Monday', () => {
    vi.useFakeTimers({ now: new Date('2026-11-29T23:59:59+09:00') })
    const classify = createFestivalClassifier()
    vi.setSystemTime(new Date('2026-11-30T00:00:00+09:00'))
    const sections = classify([fest('sun', SUN, SUN), fest('next', '20261205', '20261206')])
    expect(ids(sections.ongoing)).toEqual(['sun'])
    expect(ids(sections.upcoming)).toEqual(['next'])
    expect(ids(sections.weekendVisitItems)).toEqual(['next'])
    expect(sections.weekend).toEqual({ saturday: '20261205', sunday: '20261206' })
  })
})

describe('weekend-start tier (week of Nov 23-29, 2026)', () => {
  const items = [
    fest('tue', '20261124', '20261125'),
    fest('fri', '20261127', SUN),
    fest('sat', SAT, SAT),
    fest('sun', SUN, SUN),
    fest('next-mon', '20261130', '20261201'),
  ]

  function tiersAt(now: string) {
    vi.useFakeTimers({ now: new Date(now) })
    const { ongoing, thisWeekend, upcoming } = createFestivalClassifier()(items)
    return { ongoing: ids(ongoing), thisWeekend: ids(thisWeekend), upcoming: ids(upcoming) }
  }

  it('on Monday lists weekday starts as upcoming, not as weekend starts', () => {
    expect(tiersAt('2026-11-23T00:00:00+09:00')).toEqual({
      ongoing: [], thisWeekend: ['sat', 'sun'], upcoming: ['tue', 'fri', 'next-mon'],
    })
  })

  it('on Friday 23:59 KST still lists Saturday as a weekend start', () => {
    expect(tiersAt('2026-11-27T23:59:59+09:00')).toEqual({
      ongoing: ['fri'], thisWeekend: ['sat', 'sun'], upcoming: ['next-mon'],
    })
  })

  it('on Saturday lists only Sunday as a weekend start', () => {
    expect(tiersAt('2026-11-28T00:00:00+09:00')).toEqual({
      ongoing: ['fri', 'sat'], thisWeekend: ['sun'], upcoming: ['next-mon'],
    })
  })

  it('on Sunday has no weekend starts left', () => {
    expect(tiersAt('2026-11-29T23:59:59+09:00')).toEqual({
      ongoing: ['fri', 'sun'], thisWeekend: [], upcoming: ['next-mon'],
    })
  })
})

describe('year-end boundary (Thu Dec 31, 2026)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-31T23:30:00+09:00') })
  })

  const countdown = fest('countdown', '20261231', '20270101')
  const sunrise = fest('sunrise', '20270101', '20270101')
  const saturday = fest('saturday', '20270102', '20270102')
  const newYear = fest('new-year', '20270103', '20270110')
  const later = fest('later', '20270104', '20270110')

  it('classifies events and the weekend across the year change', () => {
    const sections = createFestivalClassifier()([countdown, sunrise, saturday, newYear, later])
    expect(ids(sections.ongoing)).toEqual(['countdown'])
    expect(ids(sections.thisWeekend)).toEqual(['saturday', 'new-year'])
    expect(ids(sections.upcoming)).toEqual(['sunrise', 'later'])
    expect(sections.weekend).toEqual({ saturday: '20270102', sunday: '20270103' })
    expect(ids(sections.weekendVisitItems)).toEqual(['saturday', 'new-year'])
  })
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

  it('counts every visit beyond the first page but sends at most 100', () => {
    vi.useFakeTimers({ now: new Date('2026-11-28T00:00:00+09:00') })
    const all = many('v', 130, '20261101')
    const sections = createFestivalClassifier()(all.slice(0, 50), all)
    expect(sections.weekendVisitItems).toHaveLength(100)
    expect(sections.weekendVisitCount).toBe(130)
  })
})

it('recognizes a shown event that returns under the ID of another source', () => {
  const same = { title: '등불축제', areacode: '6', sigungucode: '해운대구', eventstartdate: '20261224', eventenddate: '20261231' }
  const local = item({ ...same, contentid: 'fstvl-a', sources: ['fstvl'] })
  const merged = mergeEvents([local, item({ ...same, contentid: 'tour-1', sources: ['tour'] })])
  const other = item({ contentid: 'tour-2', title: '다른 축제', sources: ['tour'] })
  expect(merged.map(it => it.contentid)).toEqual(['tour-1'])
  expect(withoutShown(shownIds([local]), [...merged, other])).toEqual([other])
  expect(withoutShown(shownIds(merged), [local, other])).toEqual([other])
})

it('recognizes a shown event over three successive lists', () => {
  const local = item({ contentid: 'fstvl-a', title: '등불축제', sources: ['fstvl'] })
  const tour = item({ contentid: 'tour-1', title: '등불축제', sources: ['tour'] })
  const shown = shownIds([local])
  expect(withoutShown(shown, [{ ...tour, mergedIds: ['fstvl-a'] }])).toEqual([])
  expect(withoutShown(shown, [tour])).toEqual([])
})
