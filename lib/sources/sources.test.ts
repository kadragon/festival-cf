import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { item } from './types'
import {
  eventRow, festivalRow, fetchMock, kcisaRow, kcisaXml, kopisRow, kopisXml,
  requested, resetServer, standardJson, stubServer, tourJson, tourRow,
} from './testing'

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env: {} }) }))

const freeze = () => vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00+09:00'), toFake: ['Date'] })
afterEach(resetServer)

// Model both cache boundaries. A cached raw 200 survives a provider error,
// while a rejected operation must never reach the Data Cache.
const results = new Map<string, { value: unknown; expires: number }>()
const background: Promise<unknown>[] = []
vi.mock('next/cache', () => ({
  unstable_cache: (load: (id: string) => Promise<unknown>, parts: string[], options: { revalidate: number }) =>
    async (id: string) => {
      const key = JSON.stringify([parts, id])
      const hit = results.get(key)
      if (hit && hit.expires > Date.now()) return hit.value
      const refresh = load(id).then(value => {
        results.set(key, { value, expires: Date.now() + 1000 * options.revalidate })
        return value
      })
      if (!hit) return refresh
      // Next serves a stale hit while revalidating. Failure retains the old entry.
      background.push(refresh.catch(() => hit.value))
      return hit.value
    },
}))
afterEach(async () => {
  await Promise.all(background.splice(0))
  results.clear()
})

describe('detail caching', () => {
  const failure = () => kopisXml('<db><returncode>02</returncode></db>')
  const show = () => kopisXml(kopisRow('PF1', '<mt10id>FC1</mt10id>'))
  const venue = () => kopisXml('<db><adres>공연장 주소</adres></db>')
  const common = () => tourJson({ item: tourRow }, 1)
  const intro = () => tourJson({ item: { eventplace: '행사장' } }, 1)
  const tourError = () => tourJson('', 0, '0022')
  const kcisaError = () => new Response('<response><header><resultCode>04</resultCode></header></response>')
  const cases = [
    ['384565', 'detail2', kcisaError],
    ['tour-2612918', 'detailCommon2', tourError],
    ['tour-2612918', 'detailIntro2', tourError],
    ['kopis-PF1', 'pblprfr', failure],
    ['kopis-PF1', 'prfplc', failure],
  ] as const

  it('falls back to a dated snapshot when a stale detail fails revalidation', async () => {
    freeze()
    stubServer({ DATA_GO_KR_APIKEY: 'test' })
    const { fetchFestivalDetail } = await import('../tourApi')
    const snapshot = await import('../snapshot')
    const collectedAt = Date.now() - 60_000
    vi.spyOn(snapshot, 'findStored').mockResolvedValue({
      item: item({ contentid: '384565', title: '저장된 행사', sources: ['kcisa'] }), collectedAt,
    })
    fetchMock.mockResolvedValueOnce(kcisaXml(kcisaRow))
      .mockResolvedValueOnce(kcisaError()).mockResolvedValueOnce(kcisaError())
      .mockResolvedValueOnce(kcisaXml(kcisaRow.replace('서울 행사', '새 행사')))
    expect(await fetchFestivalDetail('384565')).toMatchObject({ storedAt: null })
    vi.setSystemTime(Date.now() + 301_000)
    for (let i = 0; i < 2; i++) {
      expect(await fetchFestivalDetail('384565')).toMatchObject({
        storedAt: new Date(collectedAt).toISOString(), detail: { title: '저장된 행사' },
      })
    }
    const recovered = await fetchFestivalDetail('384565')
    expect(recovered).toMatchObject({ storedAt: null, detail: { title: '새 행사' } })
    expect(await fetchFestivalDetail('384565')).toEqual(recovered)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it.each(cases)('recovers %s after an HTTP 200 error in %s and reuses independent successes', async (id, failed, error) => {
    freeze()
    stubServer({ DATA_GO_KR_APIKEY: 'test', KOPIS_API_KEY: 'test' })
    const { fetchFestivalDetail } = await import('../tourApi')
    const operations = {
      detail2: () => kcisaXml(kcisaRow), detailCommon2: common, detailIntro2: intro, pblprfr: show, prfplc: venue,
    }
    const raw = new Map<string, Response>()
    const calls: string[] = []
    let healthy = false
    fetchMock.mockImplementation(async (url, init) => {
      const path = new URL(String(url)).pathname.split('/')
      const operation = (Object.keys(operations) as (keyof typeof operations)[]).find(key => path.includes(key))!
      if (raw.has(operation)) return raw.get(operation)!.clone()
      calls.push(operation)
      const response = !healthy && operation === failed ? error() : operations[operation]()
      if (init?.next?.revalidate) raw.set(operation, response.clone())
      return response
    })
    if (failed === 'prfplc') {
      expect(await fetchFestivalDetail(id)).toMatchObject({ state: 'found', detail: { addr1: '서울특별시' } })
    } else {
      await expect(fetchFestivalDetail(id)).rejects.toThrow()
    }
    expect(calls.filter(name => name === failed)).toHaveLength(1)
    healthy = true
    const recovered = await fetchFestivalDetail(id)
    expect(recovered).toMatchObject({ state: 'found', storedAt: null, detail: { contentid: id } })
    if (id === 'kopis-PF1') expect(recovered).toMatchObject({ detail: { addr1: '공연장 주소' } })
    vi.setSystemTime(Date.now() + 299_000)
    expect(await fetchFestivalDetail(id)).toEqual(recovered)
    expect(calls.filter(name => name === failed)).toHaveLength(2)
    expect(calls).toHaveLength(id === '384565' ? 2 : 3)
    vi.setSystemTime(Date.now() + 1000)
    await fetchFestivalDetail(id)
    expect(calls.filter(name => name === failed)).toHaveLength(3)
  })
})

const UNREGISTERED = JSON.stringify({
  OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR', returnReasonCode: '30' } },
})

describe('TourAPI', () => {
  beforeEach(() => {
    freeze()
    stubServer({ DATA_GO_KR_APIKEY: 'encoded%2Bkey' })
  })
  const load = async () => (await import('./tour')).tour

  it('normalizes a festival with the legal-dong and classification codes', async () => {
    fetchMock.mockResolvedValue(tourJson({ item: [tourRow, { ...tourRow, contentid: '2', lDongRegnCd: '12', lclsSystm2: 'EV02' }] }, 2))
    const { items } = await (await load()).collect()
    expect(items[0]).toMatchObject({
      contentid: 'tour-2612918', sources: ['tour'], kind: 'festival', areacode: '부산', sigungucode: '해운대구',
      eventstartdate: '20261128', eventenddate: '20270110', firstimage: 'https://tong.visitkorea.or.kr/a.jpg', imageWhole: true,
    })
    expect(items[1]).toMatchObject({ areacode: '전남광주통합', kind: 'performance' })
    const url = requested(0)
    expect(url.pathname).toBe('/B551011/KorService2/searchFestival2')
    expect(url.search).toContain('serviceKey=encoded%2Bkey')
    expect(url.searchParams.get('eventStartDate')).toBe('20251224')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-store' })
  })

  it('drops ended events and accepts a single object or no items', async () => {
    const tour = await load()
    fetchMock.mockResolvedValueOnce(tourJson({ item: { ...tourRow, eventenddate: '20261223' } }, 1))
    expect(await tour.collect()).toEqual({ items: [], truncated: false })
    fetchMock.mockResolvedValueOnce(tourJson('', 0))
    expect(await tour.collect()).toEqual({ items: [], truncated: false })
  })

  it('keeps page offsets stable across KST midnight', async () => {
    vi.setSystemTime(new Date('2026-12-24T23:59:59+09:00'))
    fetchMock.mockImplementation(async url => {
      const params = new URL(String(url)).searchParams
      const page = Number(params.get('pageNo'))
      // The older window includes an ended row before the two current ones.
      const current = ['1', '2'].map(contentid => ({ ...tourRow, contentid }))
      const rows = params.get('eventStartDate') === '20251224'
        ? [{ ...tourRow, eventstartdate: '20251224', eventenddate: '20251224' }, ...current]
        : current
      vi.setSystemTime(new Date('2026-12-25T00:00:00+09:00'))
      return tourJson({ item: rows.slice(page - 1, page) }, rows.length)
    })
    const { items } = await (await load()).collect()
    expect(items.map(it => it.contentid)).toEqual(['tour-1', 'tour-2'])
  })

  it('pages on by the number of rows the service allows', async () => {
    fetchMock.mockImplementation(async url => {
      const page = Number(new URL(String(url)).searchParams.get('pageNo'))
      const count = page === 3 ? 50 : 100
      return tourJson({ item: Array.from({ length: count }, (_, i) => ({ ...tourRow, contentid: `${page}${i}` })) }, 250)
    })
    const { items, truncated } = await (await load()).collect()
    expect(items).toHaveLength(250)
    expect(truncated).toBe(false)
    expect(requested(1).searchParams.get('numOfRows')).toBe('100')
  })

  it('rejects a short second page after adapting to a smaller TourAPI page size', async () => {
    fetchMock.mockResolvedValueOnce(tourJson({ item: [tourRow, { ...tourRow, contentid: '2' }] }, 4))
      .mockResolvedValueOnce(tourJson({ item: { ...tourRow, contentid: '3' } }, 4))
    await expect((await load()).collect()).rejects.toThrow('short page')
  })

  it.each([
    ['a result code', tourJson('', 0, '0022')], ['a gateway envelope', new Response(UNREGISTERED)],
    ['HTML', new Response('<html/>')], ['HTTP 403', new Response(UNREGISTERED, { status: 403 })],
  ])('rejects %s without quoting the response', async (_, response) => {
    fetchMock.mockResolvedValue(response)
    const error = await (await load()).collect().catch(err => err)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toMatch(/^TourAPI/)
    expect(error.message).not.toContain('SERVICE_KEY')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('combines the common and intro operations and caches them briefly', async () => {
    fetchMock.mockImplementation(async url => tourJson({ item: [String(url).includes('detailCommon2')
      ? { ...tourRow, eventstartdate: undefined, eventenddate: undefined, overview: '첫 줄<br>둘째 &amp; <b><호두까기인형></b>',
          homepage: '<a href="https://festival.example/?a=1" target="_blank">홈</a>' }
      : { contentid: '2612918', eventstartdate: '20261128', eventenddate: '20270110', eventplace: '해운대해수욕장',
          usetimefestival: '무료', playtime: '18:00~22:00', agelimit: '전 연령', sponsor1: '해운대구' }] }, 1))
    expect(await (await load()).detail!('2612918')).toMatchObject({
      contentid: 'tour-2612918', title: '해운대 빛축제', addr1: '부산광역시 해운대구 구남로 1 (우동)',
      addr2: '해운대해수욕장', overview: '첫 줄\n둘째 & <호두까기인형>',
      homepage: 'https://festival.example/?a=1', price: '무료', playtime: '18:00~22:00', age: '전 연령', organizer: '해운대구',
      eventstartdate: '20261128', eventenddate: '20270110',
    })
    for (const [, init] of fetchMock.mock.calls) expect(init).toMatchObject({ cache: 'no-store' })
    expect([...results.values()].map(hit => hit.expires - Date.now())).toEqual([300_000, 300_000])
  })

  it('keeps a TourAPI booking link when only an image labels it', async () => {
    const bookingplace = '<a href="https://ticket.example/show?id=42&amp;day=1"><img src="ticket.png"></a>'
    fetchMock.mockImplementation(async url => {
      const request = new URL(String(url))
      if (request.pathname.endsWith('/detailCommon2')) return tourJson({ item: tourRow }, 1)
      return request.searchParams.get('contentId') === tourRow.contentid
        ? tourJson({ item: { contentid: tourRow.contentid, bookingplace } }, 1)
        : tourJson('', 0)
    })
    expect((await (await load()).detail!('2612918'))?.booking).toEqual([
      { name: '예매 안내', url: 'https://ticket.example/show?id=42&day=1' },
    ])
  })

  it('ignores image sources when looking for a booking destination', async () => {
    const image = '<img src="https://cdn.example/button.png">'
    const tour = await load()
    let bookingplace = image
    fetchMock.mockImplementation(async () => tourJson({ item: { ...tourRow, bookingplace } }, 1))
    expect((await tour.detail!('2612918'))?.booking).toEqual([])
    vi.setSystemTime(Date.now() + 300_000)
    bookingplace = `<a href="ticket.example">${image}</a>`
    expect((await tour.detail!('2612918'))?.booking).toEqual([{ name: '예매 안내', url: 'http://ticket.example' }])
  })

  it('keeps the booking destination separate from instructions after a line break', async () => {
    const bookingplace = 'https://ticket.example/show/42<br>전화예매'
    fetchMock.mockImplementation(async () => tourJson({ item: { ...tourRow, bookingplace } }, 1))
    expect((await (await load()).detail!('2612918'))?.booking?.[0].url).toBe('https://ticket.example/show/42')
  })

  it('does not show a place that is not a festival', async () => {
    fetchMock.mockImplementation(async () => tourJson({ item: [{ ...tourRow, contentid: '126508', contenttypeid: '12' }] }, 1))
    expect(await (await load()).detail!('126508')).toBeNull()
  })
})

describe('transport', () => {
  beforeEach(freeze)
  const key = 'secret-key-value'

  it('retries a server error once and never leaks the key', async () => {
    stubServer({ DATA_GO_KR_APIKEY: key })
    fetchMock.mockRejectedValue(new TypeError(`fetch failed: https://apis.data.go.kr/?serviceKey=${key}`))
    const error = await (await import('./tour')).tour.collect().catch(err => err)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.stringify([error.message, vi.mocked(console.warn).mock.calls])).not.toContain(key)
  })

  it('does not retry a refusal when its body stream breaks', async () => {
    stubServer({ DATA_GO_KR_APIKEY: key })
    fetchMock.mockImplementation(async () => new Response(new ReadableStream({
      start(controller) { controller.error(new TypeError('disconnected')) },
    }), { status: 403 }))
    await expect((await import('./tour')).tour.collect()).rejects.toThrow('TourAPI HTTP 403')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('names the refusal code of data.go.kr', async () => {
    stubServer({ DATA_GO_KR_APIKEY: key })
    fetchMock.mockResolvedValue(new Response(UNREGISTERED, { status: 403 }))
    await expect((await import('./tour')).tour.collect()).rejects.toThrow(/^TourAPI HTTP 403 reason 30$/)
  })

  it('calls TourAPI directly even when the proxy is configured', async () => {
    stubServer({ DATA_GO_KR_APIKEY: key, OPEN_DATA_API_PROXY_URL: 'https://proxy.example', OPEN_DATA_X_API_KEY: 'px' })
    fetchMock.mockImplementation(async () => tourJson('', 0))
    const { tour } = await import('./tour')
    await tour.collect()
    await tour.detail!('2612918')
    expect(fetchMock.mock.calls.map(([url]) => new URL(String(url)).host)).toEqual(Array(3).fill('apis.data.go.kr'))
    for (const [, init] of fetchMock.mock.calls) expect(init?.headers).toBeUndefined()
  })

  it.each(['timeout', '504'])('repeats a direct TourAPI call once after %s', async failure => {
    stubServer({ DATA_GO_KR_APIKEY: key, OPEN_DATA_API_PROXY_URL: 'https://proxy.example', OPEN_DATA_X_API_KEY: 'px' })
    if (failure === 'timeout') fetchMock.mockRejectedValueOnce(new DOMException('slow', 'TimeoutError'))
    else fetchMock.mockResolvedValueOnce(new Response('failed', { status: Number(failure) }))
    fetchMock.mockResolvedValueOnce(tourJson({ item: [tourRow] }, 1))
    expect((await (await import('./tour')).tour.collect()).items).toHaveLength(1)
    expect([requested(0).host, requested(1).host]).toEqual(['apis.data.go.kr', 'apis.data.go.kr'])
  })

  it.each(['tour', 'kcisa'] as const)('reports %s as not configured without any key', async source => {
    stubServer({})
    const { NotConfiguredError } = await import('./types')
    const adapter = source === 'tour' ? (await import('./tour')).tour : (await import('./kcisa')).kcisa
    await expect(adapter.collect()).rejects.toBeInstanceOf(NotConfiguredError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('standard datasets', () => {
  beforeEach(() => {
    freeze()
    stubServer({ DATA_GO_KR_APIKEY: 'k' })
  })
  const load = () => import('./standard')

  it('normalizes a festival row', async () => {
    fetchMock.mockResolvedValue(standardJson([festivalRow]))
    const { items } = await (await load()).fstvl.collect()
    expect(requested(0).href).toMatch(/^https:\/\/api\.data\.go\.kr\/openapi\/tn_pubr_public_cltur_fstvl_api\?type=json&pageNo=1/)
    expect(items[0]).toMatchObject({
      sources: ['fstvl'], kind: 'festival', title: '제8회 수성빛예술제', eventstartdate: '20261224', eventenddate: '20270103',
      areacode: '대구', sigungucode: '수성구', addr1: '대구광역시 수성구 두산동 512', homepage: 'http://www.sslaf.kr',
      overview: '빛예술학교, 드론 아트쇼', mapx: '128.6', mapy: '35.8',
    })
    expect(items[0].contentid).toMatch(/^fstvl-[0-9a-f]{16}$/)
  })

  it('normalizes a performance row with fee and booking', async () => {
    fetchMock.mockResolvedValue(standardJson([eventRow, { ...eventRow, eventNm: '난타', advantkInfo: '인터파크 티켓' }]))
    const { items } = await (await load()).event.collect()
    expect(items[0]).toMatchObject({
      kind: 'performance', areacode: '전북', sigungucode: '전주시', price: '유료 · 20000', playtime: '15:00 ~ 17:00',
      age: '8세이상관람가', booking: [{ name: '예매 안내', url: 'https://www.sori21.co.kr/reservation' }],
    })
    expect(items[1].booking).toEqual([{ name: '인터파크 티켓', url: '' }])
  })

  it('keeps an ID when other fields change and lets the latest duplicate win', async () => {
    const { fstvl } = await load()
    fetchMock.mockResolvedValueOnce(standardJson([festivalRow]))
    const [before] = (await fstvl.collect()).items
    fetchMock.mockResolvedValueOnce(standardJson([
      { ...festivalRow, phoneNumber: 'new', referenceDate: '2026-12-01', instt_code: undefined, insttCode: '3460000' }, festivalRow]))
    const after = (await fstvl.collect()).items
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ contentid: before.contentid, tel: 'new' })
  })

  it('believes the latest submission when it moves the end date into the past', async () => {
    fetchMock.mockResolvedValue(standardJson([
      { ...festivalRow, fstvlStartDate: '2026-10-01', fstvlEndDate: '2026-10-02', referenceDate: '2026-12-01' },
      { ...festivalRow, fstvlStartDate: '2026-10-01', fstvlEndDate: '2027-01-03', referenceDate: '2026-09-01' }]))
    expect((await (await load()).fstvl.collect()).items).toEqual([])
  })

  it('drops events that ended more than 30 days ago and uses the institution when the address is missing', async () => {
    fetchMock.mockResolvedValue(standardJson([
      { ...festivalRow, fstvlEndDate: '2026-11-23' }, { ...festivalRow, fstvlNm: 'b', fstvlEndDate: '2026-11-24', lnmadr: null }]))
    const { items } = await (await load()).fstvl.collect()
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: 'b', areacode: '대구', sigungucode: '수성구' })
  })

  it('reads every page, accepts the wrapped shape and reports no data as empty', async () => {
    const { fstvl } = await load()
    const row = (i: number) => ({ ...festivalRow, fstvlNm: `행사 ${i}` })
    fetchMock.mockImplementation(async url => {
      const page = Number(new URL(String(url)).searchParams.get('pageNo'))
      const items = Array.from({ length: page === 1 ? 1000 : 5 }, (_, i) => row(page * 10_000 + i))
      return Response.json({ response: { header: { resultCode: '00' }, body: { items, totalCount: '1005' } } })
    })
    expect((await fstvl.collect()).items).toHaveLength(1005)
    fetchMock.mockImplementation(async () => Response.json({ header: { resultCode: '03' }, body: null }))
    expect(await fstvl.collect()).toEqual({ items: [], truncated: false })
  })

  it('rejects an incomplete final page of standard data', async () => {
    fetchMock.mockResolvedValueOnce(standardJson(Array(1000).fill(festivalRow), 1002))
      .mockResolvedValueOnce(standardJson([festivalRow], 1002))
    await expect((await load()).fstvl.collect()).rejects.toThrow('short page')
  })

  it('rejects a no-data answer on a later page that the total implies', async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({ ...festivalRow, fstvlNm: `행사 ${i}` }))
    fetchMock.mockImplementation(async url => new URL(String(url)).searchParams.get('pageNo') === '1'
      ? standardJson(rows, 2500)
      : Response.json({ header: { resultCode: '03' }, body: null }))
    await expect((await load()).fstvl.collect()).rejects.toThrow('festival standard data result 03')
  })

  it.each([
    ['the daily limit', { header: { resultCode: '22' }, body: null }], ['a gateway envelope', JSON.parse(UNREGISTERED)],
    ['a short page', { header: { resultCode: '00' }, body: { items: { item: [festivalRow] }, totalCount: 7 } }],
    ['a missing total', { header: { resultCode: '00' }, body: { items: { item: [festivalRow] } } }],
  ])('rejects %s', async (_, body) => {
    fetchMock.mockResolvedValue(Response.json(body))
    await expect((await load()).fstvl.collect()).rejects.toThrow('festival standard data')
  })
})

describe('KOPIS', () => {
  beforeEach(() => {
    freeze()
    stubServer({ KOPIS_API_KEY: 'kopis-secret' })
  })
  const load = async () => (await import('./kopis')).kopis

  it('asks for 31 days across the year end and normalizes a performance', async () => {
    fetchMock.mockResolvedValue(kopisXml(kopisRow('PF285965')))
    const { items } = await (await load()).collect()
    const url = requested(0)
    expect(url.origin + url.pathname).toBe('https://kopis.or.kr/openApi/restful/pblprfr')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ stdate: '20261224', eddate: '20270123', rows: '100', cpage: '1' })
    expect(items[0]).toMatchObject({
      contentid: 'kopis-PF285965', kind: 'performance', eventstartdate: '20260402', eventenddate: '20261231',
      areacode: '서울', addr2: '시윤아트홀', firstimage: 'https://kopis.or.kr/upload/pfmPoster/a.gif', imageWhole: true,
    })
  })

  it('stops at the first page that is not full', async () => {
    fetchMock.mockImplementation(async url => {
      const page = Number(new URL(String(url)).searchParams.get('cpage'))
      const count = page <= 2 ? 100 : page === 3 ? 7 : 0
      return kopisXml(Array.from({ length: count }, (_, i) => kopisRow(`PF${page}${String(i).padStart(3, '0')}`)).join(''))
    })
    const { items, truncated } = await (await load()).collect()
    expect(items).toHaveLength(207)
    expect(truncated).toBe(false)
  })

  it('ignores failures beyond the first short page but rejects a missing required page', async () => {
    const kopis = await load()
    const full = Array.from({ length: 100 }, (_, i) => kopisRow(`PF${i}`)).join('')
    let second = kopisRow('PF100')
    fetchMock.mockImplementation(async url => {
      const page = new URL(String(url)).searchParams.get('cpage')
      if (page === '1') return kopisXml(full)
      if (page === '2') return kopisXml(second)
      return new Response(null, { status: 503 })
    })
    const result = await kopis.collect()
    expect(result.items).toHaveLength(101)
    expect(result.truncated).toBe(false)

    second = full
    await expect(kopis.collect()).rejects.toThrow('KOPIS HTTP 503')
  })

  it('reports truncation at the page limit', async () => {
    fetchMock.mockImplementation(async () => kopisXml(kopisRow('PF1').repeat(100)))
    expect((await (await load()).collect()).truncated).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(20)
  })

  it.each(['', '<db><returncode>04</returncode><errmsg>NODATA ERROR</errmsg></db>'])('reads "%s" as empty', async rows => {
    fetchMock.mockResolvedValue(kopisXml(rows))
    expect(await (await load()).collect()).toEqual({ items: [], truncated: false })
  })

  it('rejects an error delivered as HTTP 200 without leaking the key', async () => {
    fetchMock.mockResolvedValue(kopisXml('<db><returncode>02</returncode><errmsg>SERVICE KEY IS NOT REGISTERED ERROR</errmsg></db>'))
    await expect((await load()).collect()).rejects.toThrow(/^KOPIS result 02$/)
  })

  const extra = '<sty> </sty><pcseguidance>전석 30,000원</pcseguidance><prfage>만 12세 이상</prfage><mt10id>FC001431</mt10id>' +
    '<dtguidance>화요일(20:00)</dtguidance><prfruntime>1시간 30분</prfruntime><relates><relate><relatenm>티켓링크</relatenm>' +
    '<relateurl>http://ticket.example/p?a=27&contentsCode=1</relateurl></relate></relates>'

  it('adds the venue and booking links to the detail', async () => {
    fetchMock.mockResolvedValueOnce(kopisXml(kopisRow('PF285965', extra)))
      .mockResolvedValueOnce(kopisXml('<db><adres>서울특별시 종로구 대학로 1</adres><la>37.5</la><lo>127.0</lo><telno>02-1</telno></db>'))
    expect(await (await load()).detail!('PF285965')).toMatchObject({
      contentid: 'kopis-PF285965', overview: '', price: '전석 30,000원', playtime: '화요일(20:00) · 1시간 30분', age: '만 12세 이상',
      addr1: '서울특별시 종로구 대학로 1', mapx: '127.0', mapy: '37.5', tel: '02-1',
      booking: [{ name: '티켓링크', url: 'http://ticket.example/p?a=27&contentsCode=1' }],
    })
  })

  it('preserves booking query parameters inside CDATA', async () => {
    const url = 'https://ticket.example/p?show=27&contentsCode=1'
    const booking = `<relates><relate><relateurl><![CDATA[${url}]]></relateurl></relate>
      <relate><relatenm>극장</relatenm><relateurl>https://venue.example/27</relateurl></relate></relates>`
    fetchMock.mockImplementation(async url => new URL(String(url)).pathname.endsWith('/pblprfr/PF123')
      ? kopisXml(kopisRow('PF123', booking))
      : kopisXml(''))
    expect((await (await load()).detail!('PF123'))?.booking).toEqual([
      { name: '예매처', url }, { name: '극장', url: 'https://venue.example/27' },
    ])
  })

  it('shows the performance when the venue lookup fails', async () => {
    fetchMock.mockResolvedValueOnce(kopisXml(kopisRow('PF285965', extra))).mockResolvedValue(new Response('', { status: 400 }))
    expect(await (await load()).detail!('PF285965')).toMatchObject({ addr1: '서울특별시', price: '전석 30,000원' })
  })
})

it('retries a mismatched KOPIS venue without replacing the show location', async () => {
  freeze()
  stubServer({ KOPIS_API_KEY: 'test' })
  const { fetchFestivalDetail } = await import('../tourApi')
  let venueCalls = 0
  fetchMock.mockImplementation(async url => {
    if (new URL(String(url)).pathname.endsWith('/pblprfr/PF1')) return kopisXml(kopisRow('PF1', '<mt10id>FC1</mt10id>'))
    return kopisXml(++venueCalls === 1
      ? '<db><mt10id>FC2</mt10id><adres>다른 공연장</adres><lo>128</lo><la>36</la></db>'
      : '<db><mt10id>FC1</mt10id><adres>공연장 주소</adres></db>')
  })
  expect.soft(await fetchFestivalDetail('kopis-PF1')).toMatchObject({
    state: 'found', detail: { addr1: '서울특별시', mapx: '', mapy: '' },
  })
  expect(await fetchFestivalDetail('kopis-PF1')).toMatchObject({ detail: { addr1: '공연장 주소' } })
  expect(venueCalls).toBe(2)
})
