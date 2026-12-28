import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { item, type FestivalDetail } from '@/lib/sources/types'
import FestivalDetailPage, { generateMetadata } from './page'

const { fetchFestivalDetail } = vi.hoisted(() => ({ fetchFestivalDetail: vi.fn() }))
vi.mock('@/lib/tourApi', async () => ({
  SOURCES: (await import('@/lib/sources/types')).SOURCES, fetchFestivalDetail,
}))

async function renderDetail(overview: string, start = '20261224', end = '20261231') {
  const detail: FestivalDetail = {
    ...item({ contentid: '1', title: '송년 공연', sources: ['kcisa'], eventstartdate: start, eventenddate: end }),
    overview, homepage: '', price: '', playtime: '', age: '', organizer: '', booking: [],
  }
  fetchFestivalDetail.mockResolvedValue({ state: 'found', detail, storedAt: null })
  return renderToStaticMarkup(await FestivalDetailPage({ params: Promise.resolve({ contentId: '1' }) }))
}

async function description(overview: string) {
  const html = await renderDetail(overview)
  return html.match(/<p class="whitespace-pre-line[^>]*>([\s\S]*?)<\/p>/)?.[1]
}

it.each([
  ['공연 <호두까기인형>을 소개합니다', '공연 &lt;호두까기인형&gt;을 소개합니다'],
  ['발레 <Swan Lake>와 <A Midsummer Night\'s Dream>', '발레 &lt;Swan Lake&gt;와 &lt;A Midsummer Night&#x27;s Dream&gt;'],
  ['<p style="color:red">연극 <b><햄릿></b></p>', '연극 &lt;햄릿&gt;'],
  ['<!--[if !mso]>--><SPAN lang=EN-US>전시<o:p></o:p></SPAN><br/><a href="https://a.example/" target=_blank>안내</a>', '전시안내'],
])('shows the description %s without its HTML tags', async (overview, shown) => {
  expect(await description(overview)).toBe(shown)
})

it('leaves out a description that holds only tags', async () => {
  expect(await description('<p><br></p>')).toBeUndefined()
})

it.each([
  ['20261224', '', '시작일', '2026.12.24'],
  ['', '20261231', '종료일', '2026.12.31'],
  ['20261224', '20261231', '기간', '2026.12.24 — 2026.12.31'],
])('shows the supplied detail dates for %s to %s', async (start, end, label, value) => {
  const html = await renderDetail('', start, end)
  expect(html.match(/<dt[^>]*>([^<]+)<\/dt><dd[^>]*>([^<]+)<\/dd>/)?.slice(1)).toEqual([label, value])
})

it('identifies the event in the page title used for route announcements', async () => {
  await renderDetail('')
  const metadata = await generateMetadata({ params: Promise.resolve({ contentId: '1' }) })
  expect(metadata.title).toContain('송년 공연')
})
