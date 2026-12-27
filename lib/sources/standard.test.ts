import { afterEach, expect, it, vi } from 'vitest'
import { resetServer, stubServer } from './testing'
import { item } from './types'

const get = vi.fn()
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({ env: { NEXT_INC_CACHE_KV: { get } } }),
}))

afterEach(resetServer)

it.each([
  ['event', '', '20261231', '', '20261231'],
  ['fstvl', '20260229', '20261231', '', '20261231'],
  ['event', '20260401', '20261301', '20260401', ''],
] as const)('keeps a stored %s detail with a partial period %s–%s', async (source, start, end, validStart, validEnd) => {
  stubServer({})
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00+09:00'), toFake: ['Date'] })
  const contentid = `${source}-0123456789abcdef`
  const row = item({ sources: [source], contentid, title: '행사', eventstartdate: start, eventenddate: end })
  get.mockImplementation(async (key: string) => key === `event-snapshot/v1/${source}`
    ? { items: [row], collectedAt: Date.now(), truncated: false }
    : null)
  const { fetchFestivalDetail, fetchFestivals } = await import('../tourApi')
  expect(await fetchFestivalDetail(contentid)).toMatchObject({
    state: 'found', detail: { eventstartdate: validStart, eventenddate: validEnd },
  })
  expect((await fetchFestivals('')).items).toEqual([])
})
