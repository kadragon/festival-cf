import { vi } from 'vitest'

export const fetchMock = vi.fn<typeof fetch>()

const EMPTY_ENV = {
  DATA_GO_KR_APIKEY: '', OPEN_DATA_API_PROXY_URL: '', OPEN_DATA_X_API_KEY: '', KOPIS_API_KEY: '',
}

/** Replace the server env and fetch. Import the module under test after this. */
export function stubServer(env: Partial<typeof EMPTY_ENV>) {
  vi.resetModules()
  for (const [key, value] of Object.entries({ ...EMPTY_ENV, ...env })) vi.stubEnv(key, value)
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
}

export function resetServer() {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  fetchMock.mockReset()
}

export const requested = (call: number) => new URL(String(fetchMock.mock.calls[call][0]))

export const tourRow = {
  contentid: '2612918', contenttypeid: '15', title: '해운대 빛축제', addr1: '부산광역시 해운대구 구남로 1', addr2: '(우동)',
  eventstartdate: '20261128', eventenddate: '20270110', firstimage: 'http://tong.visitkorea.or.kr/a.jpg',
  cpyrhtDivCd: 'Type3', mapx: '129.1', mapy: '35.1', tel: '051-000-0000',
  lDongRegnCd: '26', lDongSignguCd: '350', lclsSystm1: 'EV', lclsSystm2: 'EV01', areacode: '', cat1: '',
}

export const tourJson = (items: unknown, totalCount: number, resultCode = '0000') =>
  Response.json({ response: { header: { resultCode, resultMsg: 'OK' }, body: { items, totalCount } } })

export const standardJson = (items: unknown[], totalCount = items.length) =>
  Response.json({ header: { resultCode: '00' }, body: { items: { item: items }, totalCount } })

export const festivalRow = {
  fstvlNm: '제8회 수성빛예술제', opar: '수성못 일원', fstvlStartDate: '2026-12-24', fstvlEndDate: '2027-01-03',
  fstvlCo: '빛예술학교+드론 아트쇼', mnnstNm: '(재)수성문화재단', phoneNumber: '053-668-1504',
  homepageUrl: 'www.sslaf.kr', rdnmadr: '', lnmadr: '대구광역시 수성구 두산동 512', latitude: '35.8', longitude: '128.6',
  referenceDate: '2026-11-23', instt_code: '3460000', instt_nm: '대구광역시 수성구',
}

export const eventRow = {
  eventNm: '송년음악회', opar: '연지홀', eventCo: '클래식', eventStartDate: '2026-12-26', eventEndDate: '2026-12-26',
  eventStartTime: '15:00', eventEndTime: '17:00', chrgeInfo: '유료', admfee: '20000', entncAge: '8세이상관람가',
  advantkInfo: 'https://www.sori21.co.kr/reservation', mnnstNm: '호남오페라단', homepageUrl: 'https://www.sori21.co.kr',
  rdnmadr: '전북특별자치도 전주시 덕진구 소리로 31', referenceDate: '2026-10-29', insttCode: '6540000', insttNm: '전북특별자치도',
}

export const kopisRow = (id: string, extra = '') =>
  `<db><mt20id>${id}</mt20id><prfnm>리턴 [대학로]</prfnm><prfpdfrom>2026.04.02</prfpdfrom>` +
  '<prfpdto>2026.12.31</prfpdto><fcltynm>시윤아트홀</fcltynm>' +
  '<poster>http://www.kopis.or.kr/upload/pfmPoster/a.gif</poster><area>서울특별시</area>' +
  `<genrenm>연극</genrenm><openrun>N</openrun><prfstate>공연중</prfstate>${extra}</db>`

export const kopisXml = (rows: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?><dbs>${rows}</dbs>`)

export const kcisaXml = (items: string, count = 1) => new Response(
  `<response><header><resultCode>00</resultCode></header><body><totalCount>${count}</totalCount><items>${items}</items></body></response>`)

export const kcisaRow = '<item><seq>384565</seq><title>서울 행사</title><area>서울</area><sigungu>중구</sigungu>' +
  '<startDate>20260601</startDate><endDate>20261231</endDate></item>'
