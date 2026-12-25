// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { item, type FestivalItem } from '@/lib/sources/types'
import FestivalGrid from './FestivalGrid'

const fest = (title: string): FestivalItem => item({
  contentid: title, title, sources: ['tour'], eventstartdate: '20261128', eventenddate: '20261129',
})

const fetchMock = vi.fn<typeof fetch>()
let reachEnd: () => void
let host: HTMLElement
let root: Root

beforeEach(() => {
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
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

/** The first page as the server sends it, also when the chosen region is pressed again. */
const open = (version: string, titles: string[], hasMore: boolean) => act(async () => root.render(
  <FestivalGrid
    sections={{
      ongoing: titles.map(fest), thisWeekend: [], upcoming: [],
      weekend: { saturday: '20261128', sunday: '20261129' },
      weekendVisitItems: titles.map(fest), weekendVisitCount: titles.length,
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
