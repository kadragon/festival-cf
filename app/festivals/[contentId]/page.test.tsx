import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { item, type FestivalDetail } from '@/lib/sources/types'
import FestivalDetailPage from './page'

const { fetchFestivalDetail } = vi.hoisted(() => ({ fetchFestivalDetail: vi.fn() }))
vi.mock('@/lib/tourApi', async () => ({
  SOURCES: (await import('@/lib/sources/types')).SOURCES, fetchFestivalDetail,
}))

async function description(overview: string) {
  const detail: FestivalDetail = {
    ...item({ contentid: '1', title: '송년 공연', sources: ['kcisa'], eventstartdate: '20261224', eventenddate: '20261231' }),
    overview, homepage: '', price: '', playtime: '', age: '', organizer: '', booking: [],
  }
  fetchFestivalDetail.mockResolvedValue({ state: 'found', detail, storedAt: null })
  const html = renderToStaticMarkup(await FestivalDetailPage({ params: Promise.resolve({ contentId: '1' }) }))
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
