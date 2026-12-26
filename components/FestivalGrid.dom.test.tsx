// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { todayStr } from '@/lib/date'
import { groupPage, readFilters, schedule } from '@/lib/festivals'
import { item, type FestivalItem } from '@/lib/sources/types'
import FestivalGrid from './FestivalGrid'
import HeaderDate from './HeaderDate'

const fest = (title: string): FestivalItem => item({
  contentid: title, title, sources: ['tour'], eventstartdate: '20261128', eventenddate: '20261129',
})

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

const fetchMock = vi.fn<typeof fetch>()
let host: HTMLElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-28T12:00:00+09:00') })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  refresh.mockReset()
})

/** The first page as the server sends it, also when the chosen region is pressed again. */
const open = (version: string, titles: string[], hasMore: boolean) => act(async () => root.render(
  <FestivalGrid
    filters={readFilters(new URLSearchParams(), '20261128')}
    sections={{
      today: '20261128', leads: [],
      pages: [{ items: titles.map(fest), hasMore }, groupPage([], 1), groupPage([], 1)],
      periods: titles.map(() => ['20261128', '20261129']),
    }}
    initialVersion={version}
    sources={[]}
  />))

const loadButton = (index = 0) => host.querySelectorAll('section')[index].querySelector('button')!
function queuePage(version: string, titles: string[], hasMore = false) {
  fetchMock.mockResolvedValueOnce(Response.json({ items: titles.map(fest), sources: [], version, hasMore }))
}

async function expand(version: string, titles: string[], hasMore = false) {
  queuePage(version, titles, hasMore)
  await act(async () => loadButton().click())
}

const cards = () => [...host.querySelectorAll('h3')].map(it => it.textContent)
const weekendButton = () => host.querySelectorAll<HTMLButtonElement>('.presets button')[1]

it('starts again from the new first page when the list changed', async () => {
  await open('v1', ['a', 'b'], true)
  await expand('v1', ['c', 'd'])
  expect(cards()).toEqual(['a', 'b', 'c', 'd'])

  await open('v2', ['c', 'a'], true)
  await expand('v2', ['b', 'd'])
  expect(cards()).toEqual(['c', 'a', 'b', 'd'])
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(Array(2).fill('/api/festivals?page=2&group=0&date=weekend'))
})

it('reads on when a list that fitted on one page has grown', async () => {
  await open('v1', ['a'], false)
  await open('v2', ['a', 'b'], true)
  await expand('v2', ['c'])
  expect(cards()).toEqual(['a', 'b', 'c'])
})

it('reads on when the first list returns after a shorter one', async () => {
  await open('v1', ['a'], true)
  queuePage('v2', [])
  await expand('v2', ['a'])
  await open('v1', ['a'], true)
  await expand('v1', ['b'])
  expect(cards()).toEqual(['a', 'b'])
})

it('keeps the expanded events when the list is the same', async () => {
  await open('v1', ['a'], true)
  await expand('v1', ['b'])
  await open('v1', ['a'], true)
  expect(cards()).toEqual(['a', 'b'])
})

it('shows an event once when the new first page holds one that was loaded by expanding', async () => {
  await open('v1', ['a', 'b'], true)
  await expand('v2', ['c'])
  await open('v2', ['c', 'a'], true)
  await expand('v2', ['b'])
  expect(cards()).toEqual(['c', 'a', 'b'])
})

it('drops an event of a list that came and went while expanding', async () => {
  await open('v1', ['a'], true)
  await expand('v2', ['x'], true)
  queuePage('v1', ['a'], true)
  await expand('v1', ['b'])
  await open('v1', ['a'], true)
  await expand('v1', ['b'])
  expect(cards()).toEqual(['a', 'b'])
})

it('ignores a late answer to the grid that was replaced', async () => {
  let answer!: (res: Response) => void
  fetchMock.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
  await open('v1', ['a'], true)
  await act(async () => loadButton().click())
  await open('v2', ['b'], true)
  await expand('v2', ['c'])
  await act(async () => answer(Response.json({ items: [], sources: [], version: 'v3', hasMore: false })))
  await open('v2', ['b'], true)
  expect(cards()).toEqual(['b', 'c'])
})

it('keeps the weekend filter when the list changed', async () => {
  await open('v1', ['a'], false)
  expect(weekendButton().getAttribute('aria-pressed')).toBe('true')
  await open('v2', ['a', 'b'], false)
  expect(weekendButton().getAttribute('aria-pressed')).toBe('true')
  expect(cards()).toEqual(['a', 'b'])
})

/** Opens the list at `now` and leaves it open until `later`. */
async function stayOpen(now: string, later: string, dates: Record<string, [string, string]>, query = 'area=서울') {
  const items = Object.entries(dates).map(([title, [eventstartdate, eventenddate]]) =>
    ({ ...fest(title), eventstartdate, eventenddate }))
  vi.setSystemTime(new Date(now))
  const filters = readFilters(new URLSearchParams(query), todayStr())
  const { groups, leads, periods } = schedule(items, filters, todayStr())
  await act(async () => root.render(
    <>
      <HeaderDate requestDate={todayStr()} />
      <FestivalGrid
        filters={filters}
        sections={{ today: todayStr(), pages: groups.map(group => groupPage(group, 1)), leads, periods }}
        initialVersion="v1"
        sources={[]}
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
    `${card.querySelector('h3')?.textContent} ${card.querySelector('strong')?.textContent}`),
])
const reloadLink = () => host.querySelector('[role=status] a')?.getAttribute('href')
const count = () => host.querySelector('h2 + span')?.textContent

it('moves every event on to the tier and the badge of the new day', async () => {
  const wait = await stayOpen('2026-11-27T23:59:00+09:00', '2026-11-28T00:00:00+09:00', {
    ends: ['20261127', '20261127'], stays: ['20261127', '20261129'],
    sat: ['20261128', '20261128'], sun: ['20261129', '20261129'], later: ['20261205', '20261206'],
  }, 'date=all')
  expect(sections()).toEqual([
    ['이번 주말이 마지막', 'stays 2일 남음'],
    ['지금 열리는 중', 'ends 오늘 하루'],
    ['곧 시작', 'sat 내일 시작', 'sun 2일 뒤 시작', 'later 8일 뒤 시작'],
  ])
  expect(vi.getTimerCount()).toBe(1)

  await wait()
  expect(sections()).toEqual([
    ['이번 주말이 마지막', 'sat 오늘 하루', 'stays 내일 종료'],
    ['곧 시작', 'sun 내일 시작', 'later 7일 뒤 시작'],
  ])
  expect(refresh).toHaveBeenCalled()
})

it('drops an event loaded by expanding when it has ended', async () => {
  await open('v1', ['a'], true)
  await expand('v1', ['b'])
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
    [`e${i}`, ['20261127', i < 2 ? '20261128' : '20261129']]))
  const wait = await stayOpen('2026-11-28T23:59:00+09:00', '2026-11-29T00:00:00+09:00', dates)
  expect(weekendButton().getAttribute('aria-pressed')).toBe('true')
  expect([cards().length, count()]).toEqual([4, '120건'])

  await wait()
  expect([cards().length, count()]).toEqual([2, '118건'])
})

it('asks for a new list instead of showing the past weekend when a new week starts', async () => {
  const wait = await stayOpen('2026-11-29T23:59:00+09:00', '2026-11-30T00:00:00+09:00', {
    ended: ['20261128', '20261129'], long: ['20261101', '20261231'],
  })
  expect(weekendButton().getAttribute('aria-pressed')).toBe('true')
  expect(cards()).toEqual(['ended', 'long'])

  await wait()
  expect(host.querySelector('.in-range')?.getAttribute('aria-label')).toContain('12월 5일')
  expect(cards()).toEqual([])
  expect(reloadLink()).toBe('/?area=%EC%84%9C%EC%9A%B8&date=weekend')
})

it('asks for a new list when a new week starts and every event has ended', async () => {
  const wait = await stayOpen('2026-11-29T23:59:00+09:00', '2026-11-30T00:00:00+09:00', {
    ended: ['20261128', '20261129'],
  })
  expect(weekendButton().getAttribute('aria-pressed')).toBe('true')
  await wait()
  expect(reloadLink()).toBeTruthy()
})

it('asks for a new list when the events open on Sunday are not on the page', async () => {
  const dates = Object.fromEntries(Array.from({ length: 120 }, (_, i): [string, [string, string]] =>
    [`e${i}`, ['20261127', i < 100 ? '20261128' : '20261129']]))
  const wait = await stayOpen('2026-11-28T23:59:00+09:00', '2026-11-29T00:00:00+09:00', dates)
  expect(weekendButton().getAttribute('aria-pressed')).toBe('true')
  expect(reloadLink()).toBeUndefined()
  await wait()
  expect(reloadLink()).toBeTruthy()
})

it('retains expanded rows and pauses instead of refreshing when servers disagree', async () => {
  await open('v1', ['a'], true)
  await expand('v1', ['b'], true)
  await expand('v2', ['c'], true)
  queuePage('v1', ['c'], true)
  queuePage('v2', ['c'], true)
  await expand('v1', ['c'], true)
  expect(cards()).toEqual(['a', 'b', 'c'])
  expect(refresh).not.toHaveBeenCalled()
  expect(reloadLink()).toBe('/?date=weekend')
  expect(host.querySelector('[role=alert] button')?.textContent).toBe('다시 시도하기')
})

it('rolls over locally offline and refreshes once on reconnection', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    const wait = await stayOpen('2026-11-28T23:59:00+09:00', '2026-11-29T00:00:00+09:00', {
      sat: ['20261128', '20261128'], sun: ['20261129', '20261129'],
    })
    await wait()
    expect(cards()).toEqual(['sun'])
    expect(refresh).not.toHaveBeenCalled()
    online.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(refresh).toHaveBeenCalledTimes(1)
  } finally {
    online.mockRestore()
  }
})

it('previews each group and retries only the selected group, with focus on its new row', async () => {
  const dates: Record<string, [string, string]> = {}
  for (let i = 0; i < 340; i++) dates[`end-${i}`] = ['20261127', '20261129']
  for (let i = 0; i < 5; i++) dates[`now-${i}`] = ['20261127', '20261210']
  for (let i = 0; i < 6; i++) dates[`soon-${i}`] = ['20261129', '20261210']
  await stayOpen('2026-11-28T12:00:00+09:00', '2026-11-29T12:00:00+09:00', dates)
  const counts = () => [...host.querySelectorAll('h2 + span')].map(el => el.textContent)
  const lengths = () => sections().map(group => group.length - 1)
  expect(counts()).toEqual(['340건', '5건', '6건'])
  expect(lengths()).toEqual([4, 4, 4])
  expect(fetchMock).not.toHaveBeenCalled()

  fetchMock.mockResolvedValueOnce(new Response('', { status: 502 }))
  await act(async () => loadButton(1).click())
  expect(loadButton(1).textContent).toBe('다시 시도하기')
  expect(loadButton(0).textContent).toBe('더 보기')
  const retry = loadButton(1)
  retry.focus()
  fetchMock.mockResolvedValueOnce(Response.json({
    items: [{ ...fest('now-4'), eventenddate: '20261210' }], version: 'v1', hasMore: false,
    sources: [{ id: 'kopis', state: 'pending', collectedAt: null, truncated: false }],
  }))
  await act(async () => retry.click())
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(
    Array(2).fill('/api/festivals?page=2&group=1&area=%EC%84%9C%EC%9A%B8&date=weekend'))
  expect(host.textContent).toContain('정보를 받는 중입니다')
  expect(document.activeElement?.querySelector('h3')?.textContent).toBe('now-4')
  expect(lengths()).toEqual([4, 5, 4])
  expect(counts()).toEqual(['340건', '5건', '6건'])
  expect(loadButton(1)).toBeNull()
})

it('skips already visible pages on a version restart in the same button press', async () => {
  await open('v1', ['a'], true)
  await expand('v1', ['b'], true)
  queuePage('v2', [], false)
  queuePage('v2', ['a'], true)
  queuePage('v2', ['b'], true)
  await expand('v2', ['c'])
  expect(cards()).toEqual(['a', 'b', 'c'])
  expect(loadButton()).toBeNull()
  expect(fetchMock.mock.calls.map(([url]) => new URL(String(url), 'https://example.org').searchParams.get('page')))
    .toEqual(['2', '3', '1', '2', '3'])
})
