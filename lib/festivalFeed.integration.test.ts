import { NextRequest } from 'next/server'
import { afterEach, expect, it, vi } from 'vitest'
import { createFestivalFeeds } from './festivalFeed'
import { resetServer, stubServer } from './sources/testing'
import { item, type SourceItem } from './sources/types'

let events: SourceItem[]
const kv = {
  get: async (key: string) => key.endsWith('/failed') ? null : {
    items: key === 'event-snapshot/v1/event' ? events : [], collectedAt: Date.now(), truncated: false,
  },
}
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({ env: { NEXT_INC_CACHE_KV: kv } }),
}))

afterEach(resetServer)

it('replays a split performance after learning an earlier alias', async () => {
  stubServer({})
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00+09:00'), toFake: ['Date'] })
  const rows = Array.from({ length: 25 }, (_, i) => item({
    contentid: 'event-' + String(i).padStart(16, '0'), sources: ['event'], title: i ? String(i) : '공연',
    addr2: '시민회관', areacode: '경기', sigungucode: '수원시', eventstartdate: '20261224', eventenddate: '20261231',
  }))
  events = rows
  const { fetchFestivals } = await import('./tourApi')
  const { GET } = await import('@/app/api/festivals/route')
  const before = await fetchFestivals('')
  const shown = before.items.slice(0, 4)
  const feed = createFestivalFeeds({ query: 'date=all', items: shown, version: before.version })[1]
  const alias = { ...rows[0], contentid: 'event-1111111111111111', addr2: '안양시민회관', sigungucode: '' }
  vi.setSystemTime(Date.now() + 60_000)
  // Only the merged IDs on page one change, triggering a replay.
  events = [...rows, alias]
  vi.stubGlobal('fetch', async (url: string) => {
    const request = new NextRequest(new URL(url, 'https://example.org'))
    if (request.nextUrl.searchParams.get('page') === '3') {
      vi.setSystemTime(Date.now() + 60_000)
      // The corrected performance now appears separately on the last page.
      events = [...rows, { ...alias, sigungucode: '안양시', eventenddate: '20270101' }]
    }
    return GET(request)
  })
  for (let i = 0; i < 10; i++) {
    const step = await feed.next()
    shown.push(...step.items)
    if (!step.hasMore) break
  }
  expect(shown.map(it => it.contentid)).toEqual([...rows, alias].map(it => it.contentid))
})
