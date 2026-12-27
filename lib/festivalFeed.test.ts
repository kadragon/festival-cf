import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFestivalFeeds, shownSources } from './festivalFeed'
import { mergeEvents } from './merge'
import type { SourceStatus } from './snapshot'
import { item, type FestivalItem } from './sources/types'

const fetchMock = vi.fn<typeof fetch>()

const fest = (contentid: string, fields: Partial<FestivalItem> = {}) =>
  item({ contentid, title: contentid, sources: ['tour'], ...fields })

const answer = (items: FestivalItem[], version = 'v1', hasMore = true, sources: SourceStatus[] = []) =>
  fetchMock.mockResolvedValueOnce(Response.json({ items, sources, version, hasMore }))

const feedOf = (items: FestivalItem[], area = '') => createFestivalFeeds({ query: area ? new URLSearchParams({ area }).toString() : '', items, version: 'v1' })[0]

const requested = () => fetchMock.mock.calls.map(([url]) => String(url))

beforeEach(() => { vi.stubGlobal('fetch', fetchMock) })

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

it('reads on from the second page of the chosen region', async () => {
  const feed = feedOf([fest('tour-1')], '부산')
  answer([fest('tour-2')])
  answer([fest('tour-3')], 'v1', false)
  expect(await feed.next()).toEqual({ items: [fest('tour-2')], sources: [], hasMore: true, paused: false })
  expect(await feed.next()).toEqual({ items: [fest('tour-3')], sources: [], hasMore: false, paused: false })
  const area = encodeURIComponent('부산')
  expect(requested()).toEqual([`/api/festivals?page=2&group=0&area=${area}`, `/api/festivals?page=3&group=0&area=${area}`])
})

it('asks for the same page again after a failure', async () => {
  const feed = feedOf([])
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  fetchMock.mockResolvedValueOnce(new Response('', { status: 502 }))
  answer([fest('tour-2')])
  await expect(feed.next()).rejects.toThrow('offline')
  await expect(feed.next()).rejects.toThrow('HTTP 502')
  expect((await feed.next()).items).toEqual([fest('tour-2')])
  expect(requested()).toEqual(Array(3).fill('/api/festivals?page=2&group=0'))
})

it('reads the earlier pages again when the list changes, without repeating events', async () => {
  const feed = feedOf([fest('tour-1')])
  answer([fest('tour-4')], 'v2', false)
  answer([fest('tour-1'), fest('tour-2')], 'v2')
  answer([fest('tour-3'), fest('tour-4')], 'v2', false)
  expect(await feed.next()).toEqual({ items: [fest('tour-4')], sources: [], hasMore: true, paused: false })
  expect(await feed.next()).toEqual({ items: [fest('tour-2')], sources: [], hasMore: true, paused: false })
  expect(await feed.next()).toEqual({ items: [fest('tour-3')], sources: [], hasMore: false, paused: false })
  expect(requested()).toEqual([2, 1, 2].map(page => `/api/festivals?page=${page}&group=0`))
})

it('pauses at every fourth restart and can go on', async () => {
  const feed = feedOf([])
  const paused: boolean[] = []
  for (let i = 0; i < 8; i++) {
    answer([], `new-${i}`)
    paused.push((await feed.next()).paused)
  }
  expect(paused).toEqual([false, false, false, true, false, false, false, true])
})

it('recognizes a shown event that returns under the ID of another source', async () => {
  const same = { title: '등불축제', areacode: '6', sigungucode: '해운대구', eventstartdate: '20261224', eventenddate: '20261231' }
  const local = fest('fstvl-a', { ...same, sources: ['fstvl'] })
  const merged = mergeEvents([local, fest('tour-1', same)])
  const other = fest('tour-2')
  expect(merged.map(it => it.contentid)).toEqual(['tour-1'])
  answer([...merged, other])
  expect((await feedOf([local]).next()).items).toEqual([other])
  answer([local, other])
  expect((await feedOf(merged).next()).items).toEqual([other])
})

it('recognizes a shown event over three successive lists', async () => {
  const feed = feedOf([fest('fstvl-a', { sources: ['fstvl'] })])
  answer([fest('tour-1', { mergedIds: ['fstvl-a'] })], 'v2')
  answer([fest('tour-1')], 'v3')
  expect((await feed.next()).items).toEqual([])
  expect((await feed.next()).items).toEqual([])
})

it('names a source that arrives with a later page', async () => {
  const kopis: SourceStatus = { id: 'kopis', state: 'ok', collectedAt: '2026-12-24T03:00:00.000Z', truncated: false }
  const feed = feedOf([fest('tour-1')])
  answer([fest('kopis-PF1', { sources: ['kopis'] })], 'v2', true, [kopis])
  expect((await feed.next()).sources).toEqual([kopis])
})

describe('shownSources', () => {
  const status = (id: SourceStatus['id'], state: SourceStatus['state'], collectedAt: string | null = null): SourceStatus =>
    ({ id, state, collectedAt, truncated: false })
  const [NOON, SIX] = ['2026-12-24T03:00:00.000Z', '2026-12-24T09:00:00.000Z']

  it('names each source once, in the order of the first page', () => {
    expect(shownSources([
      status('tour', 'ok', NOON), status('kopis', 'pending'), status('event', 'error'),
      status('tour', 'ok', SIX), status('kopis', 'ok', SIX),
    ])).toEqual([status('tour', 'ok', NOON), status('kopis', 'ok', SIX), status('event', 'error')])
  })

  it('follows a source until its events arrive', () => {
    const [pending, error] = [status('kopis', 'pending'), status('kopis', 'error')]
    expect(shownSources([pending, pending])).toEqual([pending])
    expect(shownSources([pending, error])).toEqual([error])
    expect(shownSources([pending, status('kopis', 'ok', NOON), status('kopis', 'ok', SIX)])).toEqual([status('kopis', 'ok', NOON)])
  })

  it('keeps the state of old rows, which stay on the page', () => {
    const stale = status('kopis', 'stale', NOON)
    expect(shownSources([stale, status('kopis', 'ok', SIX)])).toEqual([stale])
  })
})

it('keeps every selection through a failed page and a version restart', async () => {
  const query = 'area=%EC%84%9C%EC%9A%B8&date=next&day=20261231&kind=performance'
  const feed = createFestivalFeeds({ query, items: [], version: 'v1' })[0]
  fetchMock.mockResolvedValueOnce(new Response('', { status: 502 }))
  await expect(feed.next()).rejects.toThrow('HTTP 502')
  answer([fest('tour-2')], 'v2')
  answer([fest('tour-1')], 'v2')
  await feed.next()
  await feed.next()
  expect(requested()).toEqual([2, 2, 1].map(page => `/api/festivals?page=${page}&group=0&${query}`))
})

it('tracks independent offsets and shares merged IDs when events change groups', async () => {
  const [ending, ongoing] = createFestivalFeeds({ query: 'date=all', items: [], version: 'v1' })
  answer([fest('tour-1', { mergedIds: ['fstvl-a'] })])
  answer([fest('fstvl-a'), fest('tour-2')], 'v2')
  answer([fest('tour-3')])
  answer([fest('tour-2')], 'v2')
  expect((await ending.next()).items).toHaveLength(1)
  expect((await ongoing.next()).items).toEqual([fest('tour-2')])
  await ending.next()
  expect((await ongoing.next()).items).toEqual([])
  expect(requested().map(url => url.split('?')[1])).toEqual([
    'page=2&group=0&date=all', 'page=2&group=1&date=all',
    'page=3&group=0&date=all', 'page=1&group=1&date=all',
  ])
})

it.each([true, false])('shows a former alias when the same list now holds two shows (alias first: %s)', async aliasFirst => {
  const concert = (id: string, venue: string, district: string) => fest(id, {
    sources: ['event'], title: '가족 음악회', addr2: venue, areacode: '경기', sigungucode: district,
    eventstartdate: '20261224', eventenddate: '20261225',
  })
  const first = concert('event-a', '시민회관', '수원시')
  const second = concert('event-b', '안양시민회관', '안양시')
  const feed = feedOf([first])
  // An earlier page gains an alias before the source supplies its district.
  answer(mergeEvents([first, { ...second, sigungucode: '' }]), 'v2')
  expect((await feed.next()).items).toEqual([])
  // The updated list now reports both IDs independently, on separate pages.
  const split = mergeEvents([first, second])
  if (aliasFirst) split.reverse()
  answer(split.slice(0, 1), 'v3')
  answer(split.slice(1), 'v3')
  answer(split, 'v3', false)
  const shown = []
  for (let i = 0; i < 3; i++) shown.push(...(await feed.next()).items)
  expect(shown).toEqual([second])
})
