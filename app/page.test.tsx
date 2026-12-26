import { renderToReadableStream } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { fetchFestivals } from '@/lib/tourApi'
import Home from './page'

vi.mock('@/lib/tourApi', () => ({
  fetchFestivals: vi.fn(async () => ({ items: [], sources: [], version: 'v1', today: '20261226' })),
  festivalPage: () => ({ items: [], hasMore: true }),
}))
vi.mock('@/components/AreaFilter', () => ({ default: () => null }))
vi.mock('@/components/FestivalGrid', () => ({
  default: ({ filters }: { filters: { area: string } }) => <output>{`more:${filters.area}`}</output>,
}))

it.each([
  ['the first of repeated values', ['서울', '부산'], '서울'],
  ['a single value', '부산', '부산'],
  ['no value', undefined, ''],
])('lists and pages the region given by %s', async (_, area, expected) => {
  const page = await Home({ searchParams: Promise.resolve({ area }) })
  const stream = await renderToReadableStream(page)
  await stream.allReady
  const html = await new Response(stream).text()

  expect(fetchFestivals).toHaveBeenLastCalledWith(expected)
  expect(html).toContain(`<output>more:${expected}</output>`)
})
