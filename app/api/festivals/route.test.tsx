import { NextRequest } from 'next/server'
import { expect, it, vi } from 'vitest'
import { item } from '@/lib/sources/types'
import type { FestivalListPage } from '@/lib/tourApi'
import { GET } from './route'

vi.mock('@/lib/tourApi', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/tourApi')>(),
  fetchFestivals: async () => ({
    sources: [], version: 'v1', today: '20261226',
    items: Array.from({ length: 102 }, (_, i) => item({
      contentid: String(i), title: String(i), sources: ['tour'],
      eventstartdate: '20261220', eventenddate: i < 57 ? '20261227' : '20270105',
    })),
  }),
}))

const request = (query: string) => GET(new NextRequest(`https://example.org/api/festivals?${query}`))

async function readPage(query: string) {
  const response = await request(query)
  expect(response.status).toBe(200)
  return await response.json() as FestivalListPage
}

it('cuts the requested group after filtering and preserves the existing API page size', async () => {
  const results = await Promise.all([1, 2, 3, 4].map(page =>
    readPage(`date=weekend&group=1&page=${page}`)))
  expect(results[3].summary).toMatchObject({ total: 102, counts: [57, 45, 0] })
  expect(results.map(p => p.items.length)).toEqual([4, 20, 20, 1])
  expect(results.map(p => p.hasMore)).toEqual([true, true, true, false])
  expect(results.flatMap(p => p.items.map(it => it.contentid)))
    .toEqual(Array.from({ length: 45 }, (_, i) => String(i + 57)))
  expect((await readPage('date=weekend&group=1&kind=performance')).items).toEqual([])
  expect((await readPage('date=weekend')).items).toHaveLength(50)
  expect((await readPage('')).items).toHaveLength(50)
  expect((await request('group=3')).status).toBe(400)
})
