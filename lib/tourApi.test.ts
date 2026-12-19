import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env: {} }) }))

const fetchMock = vi.fn<typeof fetch>()
const item = '<item><seq>384565</seq><title>서울 &amp; 부산</title><area>서울</area>' +
  '<startDate>20260601</startDate><endDate>20261231</endDate><phone>02123</phone>' +
  '<imgUrl>http://www.culture.go.kr/example.png</imgUrl><url>javascript:void(0)</url></item>'

function xml(items: string, count = 1) {
  return new Response('<response><header><resultCode>00</resultCode></header>' +
    `<body><totalCount>${count}</totalCount><items>${items}</items></body></response>`)
}

async function setup(proxy = false) {
  vi.stubEnv('OPEN_DATA_API_PROXY_URL', proxy ? 'https://proxy.example/' : '')
  vi.stubEnv('OPEN_DATA_X_API_KEY', proxy ? 'test' : '')
  vi.stubEnv('DATA_GO_KR_APIKEY', 'encoded%2Bkey')
  vi.stubGlobal('fetch', fetchMock)
  return import('./tourApi')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
  vi.restoreAllMocks()
  fetchMock.mockReset()
})

it('requests a regional festival page with the proxy header only', async () => {
  const api = await setup(true)
  fetchMock.mockResolvedValue(xml(item + item.replace('384565', '42'), 102))
  const page = await api.fetchFestivalList('서울', 2)
  const [url, init] = fetchMock.mock.calls[0]
  expect(decodeURIComponent(String(url))).toBe(
    'https://proxy.example/B553457/cultureinfo/area2?PageNo=2&numOfrows=50&serviceTp=B&sortStdr=1&sido=서울'
  )
  expect(init?.headers).toEqual({ 'x-api-key': 'test' })
  expect(init?.signal).toBeInstanceOf(AbortSignal)
  expect(page.items.map(row => row.contentid)).toEqual(['384565', '42'])
  expect(page.hasMore).toBe(true)
})

it('maps a singleton detail without coercing phone numbers or exposing unsafe URLs', async () => {
  const api = await setup()
  fetchMock.mockResolvedValue(xml(item))
  expect(await api.fetchFestivalDetail('384565')).toMatchObject({
    title: '서울 & 부산', tel: '02123', homepage: '', eventstartdate: '20260601',
    firstimage: 'https://www.culture.go.kr/example.png',
  })
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0][0]).toBe(
    'https://apis.data.go.kr/B553457/cultureinfo/detail2?seq=384565&serviceKey=encoded%2Bkey'
  )
})

it('recognizes empty list and detail results', async () => {
  const api = await setup()
  fetchMock.mockResolvedValueOnce(xml('', 0)).mockResolvedValueOnce(xml('', 0))
  expect(await api.fetchFestivalList('')).toEqual({ items: [], hasMore: false })
  expect(await api.fetchFestivalDetail('999999999')).toBeNull()
})

it.each(['<response><header><resultCode>04</resultCode></header></response>',
  '<OpenAPI_ServiceResponse><cmmMsgHeader/></OpenAPI_ServiceResponse>', 'upstream timeout',
  '<response><header><resultCode>00</resultCode></header><body/></response>'])(
  'rejects errors and invalid envelopes: %s', async body => {
    const api = await setup()
    fetchMock.mockResolvedValue(new Response(body))
    await expect(api.fetchFestivalList('')).rejects.toThrow()
  }
)

it.each(['timeout', '504'])('falls back once on proxy %s without forwarding headers', async failure => {
  const api = await setup(true)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  if (failure === 'timeout') {
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort())
    fetchMock.mockRejectedValueOnce(new Error('timeout'))
  } else {
    fetchMock.mockResolvedValueOnce(new Response('timeout', { status: 504 }))
  }
  fetchMock.mockResolvedValueOnce(xml(item))
  expect((await api.fetchFestivalList('')).items).toHaveLength(1)
  expect(fetchMock.mock.calls[1][1]?.headers).toBeUndefined()
  expect(fetchMock.mock.calls[1][0]).toMatch(/^https:\/\/apis\.data\.go\.kr\//)
})

it('checks HTTP status before parsing and never retries a denied request', async () => {
  const api = await setup(true)
  fetchMock.mockResolvedValue(new Response('denied', { status: 403 }))
  await expect(api.fetchFestivalList('')).rejects.toThrow('HTTP 403')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('decodes KCISA entities once after XML parsing in list and detail for 412794', async () => {
  const api = await setup()
  const record = '<item><seq>412794</seq>' +
    '<title>2026 디지털아트 컬처랩 쇼케이스 《오픈 랩》 연계 프로그램 &amp;lt;오픈 랩 크리틱&amp;gt;</title>' +
    '<place>서울 &amp;amp; 부산</place>' +
    '<contents1>&amp;quot;A&amp;#39;&amp;nbsp;&#8211; &#x27; &amp;amp;lt;</contents1></item>'
  fetchMock.mockResolvedValueOnce(xml(record)).mockResolvedValueOnce(xml(record))
  const expected = {
    title: '2026 디지털아트 컬처랩 쇼케이스 《오픈 랩》 연계 프로그램 <오픈 랩 크리틱>',
    addr2: '서울 & 부산',
  }
  expect((await api.fetchFestivalList('')).items[0]).toMatchObject(expected)
  expect(await api.fetchFestivalDetail('412794')).toMatchObject({
    ...expected, overview: `"A'\u00a0– ' &lt;`,
  })
})

it('keeps valid rows and pagination on a mixed page', async () => {
  const api = await setup(true)
  const emptyTitle = '<item><seq>1</seq><title/></item>'
  const repeated = item.replace('</item>', '<phone>02</phone></item>')
  fetchMock.mockResolvedValue(xml(item + emptyTitle + repeated + item.replace('384565', '42'), 51))
  const page = await api.fetchFestivalList('')
  expect(page.items.map(row => row.contentid)).toEqual(['384565', '42'])
  expect(page.hasMore).toBe(true)
})

it('rejects a wholly malformed page and malformed details', async () => {
  const api = await setup()
  const bad = '<item><seq>1</seq><title/></item>'
  fetchMock.mockResolvedValueOnce(xml(bad)).mockResolvedValueOnce(xml(bad + item))
  await expect(api.fetchFestivalList('')).rejects.toThrow('Invalid KCISA record')
  await expect(api.fetchFestivalDetail('1')).rejects.toThrow('Invalid KCISA record')
})
