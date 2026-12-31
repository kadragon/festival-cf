// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ServerClock } from '@/lib/useToday'
import { todayStr } from '@/lib/date'
import { calendar, groupPage, readFilters, schedule } from '@/lib/festivals'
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
const open = (version: string, titles: string[], hasMore: boolean, query = '') => act(async () => root.render(
  <FestivalGrid
    filters={readFilters(new URLSearchParams(query), '20261128')}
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

it('announces the new count in an existing live region when filters replace the list', async () => {
  await open('v1', ['a'], false)
  const statuses = [...host.querySelectorAll('[role=status]')]
  const filter = weekendButton()
  filter.focus()
  await open('v2', [], false, 'area=제주')
  const announcement = statuses.find(node => node.isConnected && node.textContent === '조건에 맞는 행사 0건')
  expect(announcement).toBeDefined()
  expect(document.activeElement === filter).toBe(true)

  await open('v3', ['b', 'c'], false, 'area=서울')
  expect(announcement?.isConnected).toBe(true)
  expect(announcement?.textContent).toBe('조건에 맞는 행사 2건')
  expect(host.querySelector('.summary')?.textContent).toContain('2건')
})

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

it.each([1, -1])('pages with a persistent %i hour clock offset and refreshes at server midnight', async hours => {
  const serverTime = Date.parse('2026-11-28T23:30:00+09:00')
  vi.setSystemTime(serverTime + hours * 3_600_000)
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const { groups, leads, periods } = schedule(['a', 'b', 'c', 'd', 'e'].map(fest), filters, today)
  await act(async () => root.render(
    <ServerClock now={serverTime}>
      <FestivalGrid filters={filters} initialVersion="v1" sources={[]}
        sections={{ today, pages: groups.map(group => groupPage(group, 1)), leads, periods }} />
    </ServerClock>
  ))
  expect(loadButton()).toBeTruthy()
  await expand('v1', ['e'])
  expect(cards()).toEqual(['a', 'b', 'c', 'd', 'e'])
  expect(refresh).not.toHaveBeenCalled()
  await act(async () => {
    vi.setSystemTime(serverTime + hours * 3_600_000 + 1_799_000)
    vi.advanceTimersByTime(1000)
  })
  expect(refresh).toHaveBeenCalledTimes(1)
})

async function openTwoGroups() {
  const dates: Record<string, [string, string]> = {}
  for (let i = 0; i < 5; i++) {
    dates[`end-${i}`] = ['20261128', '20261129']
    dates[`now-${i}`] = ['20261128', '20261210']
  }
  await stayOpen('2026-11-28T12:00:00+09:00', '2026-11-29T12:00:00+09:00', dates, 'date=all')
  return dates
}

it('reopens exhausted and empty siblings after a snapshot change without losing expanded rows', async () => {
  const dates = await openTwoGroups()
  await expand('v1', ['end-4'])
  expect(loadButton()).toBeNull()

  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const items = Object.entries(dates).map(([title, [eventstartdate, eventenddate]]) =>
    ({ ...fest(title), eventstartdate, eventenddate }))
  items.unshift(fest('new'), { ...fest('soon'), eventstartdate: '20261129' })
  const { groups, periods } = schedule(items, filters, today)
  const summary = calendar(periods, filters, today)
  const answer = (index: number, page: number) => fetchMock.mockResolvedValueOnce(Response.json({
    ...groupPage(groups[index], page), version: 'v2', sources: [], summary,
  }))
  answer(1, 2)
  await act(async () => loadButton(1).click())
  expect(sections()).toHaveLength(3)
  expect([...host.querySelectorAll('h2 + span')].map(el => el.textContent)).toEqual(['6건', '5건', '1건'])
  expect(host.querySelector('.summary')?.textContent).toContain('12건')
  expect(host.querySelector('.days button')?.textContent).toContain('11건')
  answer(0, 1)
  await act(async () => loadButton().click())
  fetchMock.mockResolvedValueOnce(new Response('', { status: 502 }))
  await act(async () => loadButton(2).click())
  const retry = loadButton(2)
  expect(retry.textContent).toBe('다시 시도하기')
  retry.focus()
  answer(2, 1)
  await act(async () => retry.click())
  expect(document.activeElement?.querySelector('h3')?.textContent).toBe('soon')
  expect(cards().sort()).toEqual(items.map(it => it.title).sort())
  expect(fetchMock.mock.calls.slice(-3).map(([url]) => String(url))).toEqual(
    [0, 2, 2].map(index => `/api/festivals?page=1&group=${index}&date=all`))
})

it('keeps the newer group counts when an earlier request finishes late', async () => {
  const dates = await openTwoGroups()
  let resolve!: (res: Response) => void
  fetchMock.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await act(async () => loadButton(0).click())
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const periods = Object.values(dates)
  const summary = calendar([...periods, ['20261129', '20261130']], filters, today)
  fetchMock.mockResolvedValueOnce(Response.json({
    items: [{ ...fest('now-4'), eventenddate: '20261210' }], version: 'v3', summary, hasMore: false,
  }))
  await act(async () => loadButton(1).click())
  await act(async () => resolve(Response.json({
    items: [fest('end-4')], version: 'v2', summary: calendar(periods, filters, today), hasMore: false,
  })))
  expect(host.querySelector('.summary')?.textContent).toContain('11건')
  expect(loadButton(2)).toBeTruthy()
  expect(cards()).toHaveLength(10)

  // All of this group's rows are already visible in the newer snapshot.
  const button = loadButton(0)
  button.focus()
  queuePage('v3', ['end-0', 'end-1', 'end-2', 'end-3'], true)
  queuePage('v3', ['end-4'])
  await act(async () => button.click())
  expect(loadButton(0)).toBeNull()
  expect(document.activeElement?.querySelector('h3')?.textContent).toBe('end-4')
})

it('keeps a new sibling reachable when another server still has the earlier empty group', async () => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const periods = Object.values(dates)
  const summary = calendar([...periods, ['20261129', '20261130']], filters, today)
  const soon = { ...fest('soon'), eventstartdate: '20261129', eventenddate: '20261130' }
  fetchMock.mockResolvedValueOnce(Response.json({
    items: [{ ...fest('now-4'), eventenddate: '20261210' }], version: 'v2', summary, hasMore: false,
  }))
  await act(async () => loadButton(1).click())
  const stale = { items: [], version: 'v1', summary: calendar(periods, filters, today), hasMore: false }
  for (let i = 0; i < 4; i++) fetchMock.mockResolvedValueOnce(Response.json(stale))
  await act(async () => loadButton(2).click())
  expect(host.querySelector('.summary')?.textContent).toContain('11건')
  expect(loadButton(2).textContent).toBe('다시 시도하기')
  fetchMock.mockResolvedValueOnce(Response.json(stale))
  fetchMock.mockResolvedValueOnce(Response.json({ items: [soon], version: 'v2', summary, hasMore: false }))
  await act(async () => loadButton(2).click())
  expect(cards().filter(title => title === 'soon')).toHaveLength(1)
  expect(loadButton(2)).toBeNull()
})

it('removes the retry option when a newer list has no upcoming events', async () => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  dates.soon = ['20261129', '20261201']
  fetchMock.mockResolvedValueOnce(Response.json({
    items: [{ ...fest('now-4'), eventenddate: '20261210' }], version: 'v2', hasMore: false,
    summary: calendar(Object.values(dates), filters, today),
  }))
  await act(async () => loadButton(1).click())
  fetchMock.mockResolvedValueOnce(new Response('', { status: 502 }))
  await act(async () => loadButton(2).click())
  expect(loadButton(2).textContent).toBe('다시 시도하기')

  fetchMock.mockResolvedValueOnce(Response.json({
    items: [fest('new')], version: 'v3', hasMore: false, summary: calendar([[today, '20261129']], filters, today),
  }))
  await act(async () => loadButton(0).click())
  expect(sections().map(group => group[0])).not.toContain('곧 시작')
})

it('can read beyond the preview when a provider restores a previous snapshot', async () => {
  await openTwoGroups()
  await expand('v2', ['end-4'])
  const ongoing = (title: string) => ({ ...fest(title), eventenddate: '20261210' })
  for (const [page, hasMore] of [[0, true], [1, false]] as const) {
    const titles = page ? ['now-4'] : ['now-0', 'now-1', 'now-2', 'now-3']
    fetchMock.mockResolvedValueOnce(Response.json({ items: titles.map(ongoing), version: 'v1', hasMore }))
  }
  await act(async () => loadButton(1).click())
  expect(cards()).toContain('now-4')
  expect(loadButton(1)).toBeNull()
})

it('hides the empty notice at zero total when earlier cards remain', async () => {
  await open('v1', ['a'], true)
  const today = '20261128'
  const summary = calendar([], readFilters(new URLSearchParams(), today), today)
  fetchMock.mockResolvedValueOnce(Response.json({ items: [], version: 'v2', summary, hasMore: false }))
  await expand('v2', [])
  expect(host.querySelector('.summary')?.textContent).toContain('0건')
  expect(cards()).toEqual(['a'])
  expect(host.textContent).not.toContain('조건에 맞는 행사가 없습니다')
})

it('shows the empty notice at zero total without cards', async () => {
  await open('v1', [], false)
  expect(host.textContent).toContain('조건에 맞는 행사가 없습니다')
})

it.each([true, false])('keeps focus when a split adds a row to another group (button still focused: %s)', async focused => {
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const ending = Array.from({ length: 5 }, (_, i) => fest(`end-${i}`))
  const ongoing = { ...fest('A'), eventenddate: '20261210' }
  const upcoming = { ...fest('B'), eventstartdate: '20261129', eventenddate: '20261210' }
  const { groups, periods } = schedule([...ending, { ...ongoing, mergedIds: ['B'] }], filters, today)
  await act(async () => root.render(
    <FestivalGrid filters={filters} initialVersion="v1" sources={[]}
      sections={{ today, pages: groups.map(group => groupPage(group, 1)), leads: [], periods }} />
  ))

  const updated = schedule([...ending, ongoing, upcoming], filters, today)
  const summary = calendar(updated.periods, filters, today)
  const reply = (row: FestivalItem) => fetchMock.mockResolvedValueOnce(Response.json({
    items: [row], version: 'v2', hasMore: false, summary,
  }))
  reply(ending[4])
  await act(async () => loadButton(0).click())
  // B stays hidden as an alias until the ongoing group confirms A is separate.
  reply(upcoming)
  await act(async () => loadButton(2).click())
  expect(cards()).not.toContain('B')

  const button = loadButton(1)
  const original = host.querySelector<HTMLAnchorElement>('a[href="/festivals/A"]')!
  button.focus()
  reply(ongoing)
  await act(async () => {
    button.click()
    if (!focused) original.focus()
  })
  expect(loadButton(1)).toBeNull()
  expect(cards()).toEqual([...ending.map(row => row.title), 'A', 'B'])
  expect(document.activeElement?.getAttribute('href')).toBe(focused ? '/festivals/B' : '/festivals/A')
})

it.each([true, false])('preserves focus on cross-group replay (button still focused: %s)', async focused => {
  const dates: Record<string, [string, string]> = { moved: ['20261128', '20261210'] }
  for (let i = 0; i < 5; i++) dates[`end-${i}`] = ['20261128', '20261129']
  await stayOpen('2026-11-28T12:00:00+09:00', '2026-11-29T12:00:00+09:00', dates)
  const original = host.querySelector<HTMLAnchorElement>('a[href="/festivals/moved"]')!
  const today = '20261128'
  dates.moved[0] = '20261129'
  const summary = calendar(Object.values(dates), readFilters(new URLSearchParams(), today), today)
  fetchMock.mockResolvedValueOnce(Response.json({
    items: [fest('end-4')], version: 'v2', summary, hasMore: false,
  }))
  await act(async () => loadButton().click())
  const button = loadButton(2)
  button.focus()
  fetchMock.mockResolvedValueOnce(Response.json({
    items: [{ ...fest('moved'), eventstartdate: '20261129', eventenddate: '20261210' }],
    version: 'v2', summary, hasMore: false,
  }))
  await act(async () => {
    button.click()
    if (!focused) original.focus()
  })
  expect(sections()).toHaveLength(2)
  expect([...host.querySelectorAll('a[href="/festivals/moved"]')]).toEqual([original])
  const reload = host.querySelector('[role=status] a')
  expect(reload?.textContent).toBe('새 목록 받기')
  expect(document.activeElement === (focused ? reload : original)).toBe(true)
})

it('keeps a new group reachable when a later page confirms the current version before a slow replay', async () => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const periods = Object.values(dates)
  const ongoing = (title: string) => ({ ...fest(title), eventenddate: '20261210' })
  const summary = calendar([...periods, ['20261128', '20261210'], ['20261129', '20261130']], filters, today)
  const current = { version: 'v3', summary, hasMore: false }
  fetchMock.mockResolvedValueOnce(Response.json({ ...current, items: ['now-3', 'now-4'].map(ongoing) }))
  await act(async () => loadButton(1).click())

  let answer!: (response: Response) => void
  fetchMock.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
  await act(async () => loadButton(0).click())
  fetchMock.mockResolvedValueOnce(Response.json({
    ...current, items: ['new', 'now-0', 'now-1', 'now-2'].map(ongoing), hasMore: true,
  }))
  await act(async () => loadButton(1).click())
  await act(async () => answer(Response.json({
    version: 'v2', summary: calendar([...periods, ['20261128', '20261129']], filters, today),
    items: ['extra', 'end-0', 'end-1', 'end-2'].map(fest), hasMore: true,
  })))
  expect(host.querySelector('.summary')?.textContent).toContain('12건')
  expect(loadButton(2)).toBeTruthy()
  expect(cards()).toContain('extra')
})

it.each([true, false])('keeps the later Sunday calendar at midnight (row loaded: %s)', async loaded => {
  const dates = Object.fromEntries(Array.from({ length: 5 }, (_, i): [string, [string, string]] =>
    [String(i), ['20261128', '20261128']]))
  const wait = await stayOpen('2026-11-28T23:59:00+09:00', '2026-11-29T00:00:00+09:00', dates)
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('area=서울'), today)
  const summary = calendar([...Object.values(dates), [loaded ? today : '20261129', '20261129']], filters, today)
  const items = [{ ...fest('4'), eventenddate: today }]
  if (loaded) items.push(fest('new'))
  fetchMock.mockResolvedValueOnce(Response.json({ items, version: 'v2', summary, hasMore: false }))
  await act(async () => loadButton().click())
  await wait()
  expect(host.querySelector('.days button')?.getAttribute('aria-label')).toContain('11월 29일 일요일 1건')
  expect(cards()).toEqual(loaded ? ['new'] : [])
  expect(host.textContent).not.toContain('조건에 맞는 행사가 없습니다')
  expect(host.textContent).toContain('날짜가 바뀌었습니다')
  expect(count()).toBeUndefined()
  expect(reloadLink()).toBe('/?area=%EC%84%9C%EC%9A%B8&date=weekend')
})

it('warns when a later collection is truncated while retaining the first collection credit', async () => {
  const today = '20261128'
  const filters = readFilters(new URLSearchParams(), today)
  const items = ['a', 'b', 'c', 'd', 'e'].map(fest)
  const { groups, leads, periods } = schedule(items, filters, today)
  const source = { id: 'tour', state: 'ok', collectedAt: '2026-11-28T00:00:00.000Z', truncated: false } as const
  await act(async () => root.render(
    <FestivalGrid filters={filters} initialVersion="v1" sources={[source]}
      sections={{ today, pages: groups.map(group => groupPage(group, 1)), leads, periods }} />
  ))
  expect(host.textContent).not.toContain('행사가 많아 일부가 빠졌을 수 있습니다')
  fetchMock.mockResolvedValueOnce(Response.json({
    items: [fest('e'), fest('f')], version: 'v2', hasMore: false,
    summary: calendar([...periods, [today, '20261129']], filters, today),
    sources: [{ ...source, collectedAt: '2026-11-28T06:00:00.000Z', truncated: true }],
  }))
  await act(async () => loadButton().click())
  expect(host.textContent).toContain('행사가 많아 일부가 빠졌을 수 있습니다')
  expect(host.querySelector('footer')?.textContent).toContain('09:00 기준')
})

it.each([true, false])('keeps a changed calendar across a concurrent unchanged page (old reply first: %s)', async oldFirst => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const periods = Object.values(dates)
  const changed = Response.json({
    items: [{ ...fest('now-4'), eventenddate: '20261210' }], version: 'v2', hasMore: false,
    summary: calendar([...periods, ['20261129', '20261130']], filters, today),
  })
  const unchanged = Response.json({
    items: [fest('end-4')], version: 'v1', hasMore: false, summary: calendar(periods, filters, today),
  })
  const first = Promise.withResolvers<Response>()
  const second = Promise.withResolvers<Response>()
  fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  await act(async () => loadButton(1).click())
  await act(async () => loadButton(0).click())
  const showChange = () => first.resolve(changed)
  const showOriginal = () => second.resolve(unchanged)
  await act(async () => oldFirst ? showOriginal() : showChange())
  await act(async () => oldFirst ? showChange() : showOriginal())
  expect(host.querySelector('.summary')?.textContent).toContain('11건')
  expect(loadButton(2)).toBeTruthy()
  expect(cards()).toHaveLength(10)
})

it('opens a new group when an automatic replay confirms a third calendar after a sibling finishes', async () => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const slow = Promise.withResolvers<Response>()
  fetchMock.mockReturnValueOnce(slow.promise)
  await act(async () => loadButton(0).click())

  dates['now-5'] = [today, '20261210']
  const v2 = { version: 'v2', summary: calendar(Object.values(dates), filters, today) }
  const ongoing = (i: number) => ({ ...fest(`now-${i}`), eventenddate: '20261210' })
  const last = { ...v2, items: [4, 5].map(ongoing), hasMore: false }
  fetchMock.mockResolvedValueOnce(Response.json(last))
  await act(async () => loadButton(1).click())
  fetchMock.mockResolvedValueOnce(Response.json({ ...v2, items: [0, 1, 2, 3].map(ongoing), hasMore: true }))
  fetchMock.mockResolvedValueOnce(Response.json(last))
  await act(async () => loadButton(1).click())
  expect(loadButton(1)).toBeNull()

  delete dates['end-4']
  dates.soon = ['20261129', '20261201']
  const v3 = { version: 'v3', summary: calendar(Object.values(dates), filters, today), hasMore: false }
  fetchMock.mockResolvedValueOnce(Response.json({ ...v3, items: [0, 1, 2, 3].map(i => fest(`end-${i}`)) }))
  await act(async () => slow.resolve(Response.json({ ...v3, items: [] })))
  expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('page=1&group=0')
  expect(sections().map(group => group[0])).toContain('곧 시작')

  const [eventstartdate, eventenddate] = dates.soon
  fetchMock.mockResolvedValueOnce(Response.json({ ...v3, items: [{ ...fest('soon'), eventstartdate, eventenddate }] }))
  await act(async () => loadButton(2).click())
  expect(cards()).toContain('soon')
})

it('keeps a new group when a retained group with zero current rows loads an unchanged page', async () => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const periods = Object.values(dates)
  const ongoing = periods.filter(([, end]) => end === '20261210')
  fetchMock.mockResolvedValueOnce(Response.json({
    items: [{ ...fest('now-4'), eventenddate: '20261210' }], version: 'v2', hasMore: false,
    summary: calendar([...ongoing, ['20261129', '20261201']], filters, today),
  }))
  await act(async () => loadButton(1).click())
  expect(loadButton(2)).toBeTruthy()

  fetchMock.mockResolvedValueOnce(Response.json({
    items: [fest('end-4')], version: 'v1', hasMore: false, summary: calendar(periods, filters, today),
  }))
  await act(async () => loadButton(0).click())
  expect(sections().map(group => group[0])).toContain('곧 시작')
})

it.each([true, false])('keeps a sibling change during an unchanged replay (sibling requested first: %s)', async siblingFirst => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const periods = Object.values(dates)
  const v2 = { version: 'v2', summary: calendar(periods, filters, today) }
  const first = Promise.withResolvers<Response>()
  const replay = Promise.withResolvers<Response>()
  const sibling = Promise.withResolvers<Response>()
  fetchMock.mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(siblingFirst ? sibling.promise : replay.promise)
    .mockReturnValueOnce(siblingFirst ? replay.promise : sibling.promise)
  await act(async () => loadButton(0).click())
  if (siblingFirst) await act(async () => loadButton(1).click())
  await act(async () => first.resolve(Response.json({ ...v2, items: [fest('end-0')], hasMore: false })))
  expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('page=1&group=0')
  if (!siblingFirst) await act(async () => loadButton(1).click())
  await act(async () => sibling.resolve(Response.json({
    version: 'v3', summary: calendar([...periods, ['20261129', '20261201']], filters, today),
    items: [{ ...fest('now-4'), eventenddate: '20261210' }], hasMore: false,
  })))
  expect(loadButton(2)).toBeTruthy()
  fetchMock.mockResolvedValueOnce(Response.json({ ...v2, items: [fest('end-4')], hasMore: false }))
  await act(async () => replay.resolve(Response.json({
    ...v2, items: [0, 1, 2, 3].map(i => fest(`end-${i}`)), hasMore: true,
  })))
  expect(host.querySelector('.summary')?.textContent).toContain('11건')
  expect(loadButton(2)).toBeTruthy()
})

it('adopts a return to the original calendar on an automatic replay', async () => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const periods = Object.values(dates)
  fetchMock.mockResolvedValueOnce(Response.json({
    version: 'v2', summary: calendar([...periods, ['20261129', '20261201']], filters, today),
    items: [fest('end-0')], hasMore: false,
  }))
  const original = { version: 'v1', summary: calendar(periods, filters, today) }
  const first = { ...original, items: [0, 1, 2, 3].map(i => fest(`end-${i}`)), hasMore: true }
  fetchMock.mockResolvedValueOnce(Response.json(first)).mockResolvedValueOnce(Response.json(first))
    .mockResolvedValueOnce(Response.json({ ...original, items: [fest('end-4')], hasMore: false }))
  await act(async () => loadButton(0).click())
  expect(fetchMock.mock.calls[1][0]).toContain('page=1&group=0')
  expect(host.querySelector('.summary')?.textContent).toContain('10건')
  expect(sections()).toHaveLength(2)
})

it('accepts a newer replay when a sibling reconfirms the active calendar between its two replies', async () => {
  const dates = await openTwoGroups()
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  delete dates['now-4']
  const v2 = { version: 'v2', summary: calendar(Object.values(dates), filters, today), hasMore: false }
  delete dates['end-4']
  dates.soon = ['20261129', '20261201']
  dates.later = ['20261202', '20261204']
  const v3 = { version: 'v3', summary: calendar(Object.values(dates), filters, today), hasMore: false }

  const endings = Promise.withResolvers<Response>()
  const replayOngoing = Promise.withResolvers<Response>()
  const replayEndings = Promise.withResolvers<Response>()
  fetchMock.mockReturnValueOnce(endings.promise)
    .mockResolvedValueOnce(Response.json({ ...v2, items: [] }))
    .mockReturnValueOnce(replayOngoing.promise)
    .mockReturnValueOnce(replayEndings.promise)
  await act(async () => loadButton(0).click())
  await act(async () => loadButton(1).click())
  await act(async () => endings.resolve(Response.json({ ...v3, items: [] })))
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    '/api/festivals?page=2&group=0&date=all', '/api/festivals?page=2&group=1&date=all',
    '/api/festivals?page=1&group=1&date=all', '/api/festivals?page=1&group=0&date=all',
  ])

  await act(async () => replayOngoing.resolve(Response.json({
    ...v2, items: [0, 1, 2, 3].map(i => ({ ...fest(`now-${i}`), eventenddate: '20261210' })),
  })))
  expect(host.querySelector('.summary')?.textContent).toContain('9건')
  await act(async () => replayEndings.resolve(Response.json({
    ...v3, items: [0, 1, 2, 3].map(i => fest(`end-${i}`)),
  })))
  expect(host.querySelector('.summary')?.textContent).toContain('10건')
  expect(host.querySelector('.days button')?.textContent).toContain('8건')
  expect(loadButton(0)).toBeNull()
  expect(loadButton(2)).toBeTruthy()
})
