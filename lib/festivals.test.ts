import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FestivalItem } from './tourApi'
import { createFestivalClassifier, filterEligibleFestivals } from './festivals'

const SAT = '20261128'
const SUN = '20261129'

function fest(contentid: string, start: string, end: string): FestivalItem {
  return {
    addr1: '',
    addr2: '',
    areacode: '1',
    contentid,
    contenttypeid: '15',
    eventstartdate: start,
    eventenddate: end,
    firstimage: '',
    firstimage2: '',
    mapx: '',
    mapy: '',
    sigungucode: '',
    tel: '',
    title: contentid,
  }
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
