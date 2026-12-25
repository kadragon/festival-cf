// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { todayStr } from '@/lib/date'
import { createFestivalClassifier } from '@/lib/festivals'
import { item, type FestivalItem } from '@/lib/sources/types'
import FestivalGrid from './FestivalGrid'
import HeaderDate from './HeaderDate'

const fest = (title: string): FestivalItem => item({
  contentid: title, title, sources: ['tour'], eventstartdate: '20261128', eventenddate: '20261129',
})

const fetchMock = vi.fn<typeof fetch>()
let reachEnd: () => void
let host: HTMLElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-28T12:00:00+09:00') })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private onChange: (entries: { isIntersecting: boolean }[]) => void) {}
    // next/link observes the cards with its own observer.
    observe(target: Element) {
      if (target.tagName === 'DIV') reachEnd = () => this.onChange([{ isIntersecting: true }])
    }
    unobserve() {}
    disconnect() {}
  })
  host = document.createElement('div')
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

/** The first page as the server sends it, also when the chosen region is pressed again. */
const open = (version: string, titles: string[], hasMore: boolean) => act(async () => root.render(
  <FestivalGrid
    sections={{
      today: '20261128',
      ongoing: titles.map(fest), thisWeekend: [], upcoming: [],
      weekend: { saturday: '20261128', sunday: '20261129' },
      weekendVisitItems: titles.map(fest), weekendVisitCount: titles.length, sundayVisitCount: titles.length,
    }}
    initialHasMore={hasMore}
    initialVersion={version}
    sources={[]}
    area=""
  />))

async function scroll(version: string, titles: string[], hasMore = false) {
  fetchMock.mockResolvedValueOnce(Response.json({ items: titles.map(fest), sources: [], version, hasMore }))
  await act(async () => reachEnd())
}

const cards = () => [...host.querySelectorAll('h3')].map(it => it.textContent)
const weekendButton = () => host.querySelector<HTMLButtonElement>('button[aria-pressed]')!

it('starts again from the new first page when the list changed', async () => {
  await open('v1', ['a', 'b'], true)
  await scroll('v1', ['c', 'd'])
  expect(cards()).toEqual(['a', 'b', 'c', 'd'])

  await open('v2', ['c', 'a'], true)
  await scroll('v2', ['b', 'd'])
  expect(cards()).toEqual(['c', 'a', 'b', 'd'])
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(Array(2).fill('/api/festivals?page=2'))
})

it('reads on when a list that fitted on one page has grown', async () => {
  await open('v1', ['a'], false)
  await open('v2', ['a', 'b'], true)
  await scroll('v2', ['c'])
  expect(cards()).toEqual(['a', 'b', 'c'])
})

it('reads on when the first list returns after a shorter one', async () => {
  await open('v1', ['a'], true)
  await scroll('v2', [])
  await scroll('v2', ['a'])
  await open('v1', ['a'], true)
  await scroll('v1', ['b'])
  expect(cards()).toEqual(['a', 'b'])
})

it('keeps the scrolled events when the list is the same', async () => {
  await open('v1', ['a'], true)
  await scroll('v1', ['b'])
  await open('v1', ['a'], true)
  expect(cards()).toEqual(['a', 'b'])
})

it('shows an event once when the new first page holds one that was loaded by scrolling', async () => {
  await open('v1', ['a', 'b'], true)
  await scroll('v2', ['c'])
  await open('v2', ['c', 'a'], true)
  await scroll('v2', ['b'])
  expect(cards()).toEqual(['c', 'a', 'b'])
})

it('drops an event of a list that came and went while scrolling', async () => {
  await open('v1', ['a'], true)
  await scroll('v2', ['x'], true)
  await scroll('v1', ['a'], true)
  await scroll('v1', ['b'])
  await open('v1', ['a'], true)
  await scroll('v1', ['b'])
  expect(cards()).toEqual(['a', 'b'])
})

it('ignores a late answer to the grid that was replaced', async () => {
  let answer!: (res: Response) => void
  fetchMock.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
  await open('v1', ['a'], true)
  await act(async () => reachEnd())
  await open('v2', ['b'], true)
  await scroll('v2', ['c'])
  await act(async () => answer(Response.json({ items: [], sources: [], version: 'v3', hasMore: false })))
  await open('v2', ['b'], true)
  expect(cards()).toEqual(['b', 'c'])
})

it('keeps the weekend filter when the list changed', async () => {
  await open('v1', ['a'], false)
  await act(async () => weekendButton().click())
  await open('v2', ['a', 'b'], false)
  expect(weekendButton().getAttribute('aria-pressed')).toBe('true')
  expect(cards()).toEqual(['a', 'b'])
})

/** Opens the list at `now` and leaves it open until `later`. */
async function stayOpen(now: string, later: string, dates: Record<string, [string, string]>) {
  const items = Object.entries(dates).map(([title, [eventstartdate, eventenddate]]) =>
    ({ ...fest(title), eventstartdate, eventenddate }))
  vi.setSystemTime(new Date(now))
  await act(async () => root.render(
    <>
      <HeaderDate requestDate={todayStr()} />
      <FestivalGrid
        sections={createFestivalClassifier()(items, items)}
        initialHasMore={false}
        initialVersion="v1"
        sources={[]}
        area="서울"
      />
    </>))
  return () => act(async () => {
    vi.setSystemTime(new Date(later))
    vi.advanceTimersByTime(1000)
  })
}

const sections = () => [...host.querySelectorAll('section')].map(it => [
  it.querySelector('h2')?.textContent,
  ...[...it.querySelectorAll('a')].map(card =>
    `${card.querySelector('h3')?.textContent} ${card.textContent?.match(/진행중|예정|종료/)?.[0]}`),
])
const reloadLink = () => host.querySelector('[role=status] a')?.getAttribute('href')
const count = () => host.querySelector('h2 + span')?.textContent

it('moves every event on to the tier and the badge of the new day', async () => {
  const wait = await stayOpen('2026-11-27T23:59:00+09:00', '2026-11-28T00:00:00+09:00', {
    ends: ['20261127', '20261127'], stays: ['20261127', '20261129'],
    sat: ['20261128', '20261128'], sun: ['20261129', '20261129'], later: ['20261205', '20261206'],
  })
  expect(sections()).toEqual([
    ['지금 진행중', 'ends 진행중', 'stays 진행중'],
    ['이번 주말 시작', 'sat 예정', 'sun 예정'],
    ['다가오는 축제', 'later 예정'],
  ])
  // The header and the list share one timer.
  expect(vi.getTimerCount()).toBe(1)

  await wait()
  expect(sections()).toEqual([
    ['지금 진행중', 'stays 진행중', 'sat 진행중'],
    ['이번 주말 시작', 'sun 예정'],
    ['다가오는 축제', 'later 예정'],
  ])
})

it('drops an event loaded by scrolling when it has ended', async () => {
  await open('v1', ['a'], true)
  await scroll('v1', ['b'])
  expect(cards()).toEqual(['a', 'b'])
  await act(async () => {
    vi.setSystemTime(new Date('2026-11-30T00:00:00+09:00'))
    vi.advanceTimersByTime(1000)
  })
  expect(cards()).toEqual([])
})

it('leaves events that ended on Saturday out of the weekend filter and its count on Sunday', async () => {
  // More events than the page holds, so the count cannot come from the cards.
  const dates = Object.fromEntries(Array.from({ length: 120 }, (_, i): [string, [string, string]] =>
    [`e${i}`, ['20261127', i % 2 ? '20261128' : '20261129']]))
  const wait = await stayOpen('2026-11-28T23:59:00+09:00', '2026-11-29T00:00:00+09:00', dates)
  await act(async () => weekendButton().click())
  expect([cards().length, count()]).toEqual([100, '120건'])

  await wait()
  expect([cards().length, count()]).toEqual([50, '60건'])
})

it('asks for a new list instead of showing the past weekend when a new week starts', async () => {
  const wait = await stayOpen('2026-11-29T23:59:00+09:00', '2026-11-30T00:00:00+09:00', {
    ended: ['20261128', '20261129'], long: ['20261101', '20261231'],
  })
  await act(async () => weekendButton().click())
  expect(cards()).toEqual(['ended', 'long'])

  await wait()
  expect(weekendButton().textContent).toContain('12.05(토)–12.06(일)')
  expect(cards()).toEqual([])
  expect(reloadLink()).toBe('/?area=%EC%84%9C%EC%9A%B8')
})

it('asks for a new list when a new week starts and every event has ended', async () => {
  const wait = await stayOpen('2026-11-29T23:59:00+09:00', '2026-11-30T00:00:00+09:00', {
    ended: ['20261128', '20261129'],
  })
  await act(async () => weekendButton().click())
  await wait()
  expect(reloadLink()).toBeTruthy()
})

it('asks for a new list when the events open on Sunday are not on the page', async () => {
  const dates = Object.fromEntries(Array.from({ length: 120 }, (_, i): [string, [string, string]] =>
    [`e${i}`, ['20261127', i < 100 ? '20261128' : '20261129']]))
  const wait = await stayOpen('2026-11-28T23:59:00+09:00', '2026-11-29T00:00:00+09:00', dates)
  await act(async () => weekendButton().click())
  expect(reloadLink()).toBeUndefined()
  await wait()
  expect(reloadLink()).toBeTruthy()
})
