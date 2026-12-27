import { afterEach, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ unstable_cache: (load: unknown) => load }))
vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env: {} }) }))

const fetchMock = vi.fn<typeof fetch>()
const item = '<item><seq>384565</seq><title>서울 &amp; 부산</title><area>서울</area>' +
  '<startDate>20260601</startDate><endDate>20261231</endDate><phone>02123</phone>' +
  '<imgUrl>http://www.culture.go.kr/example.png</imgUrl><url>javascript:void(0)</url></item>'

function xml(items: string, count = 1) {
  return new Response('<response><header><resultCode>00</resultCode></header>' +
    `<body><totalCount>${count}</totalCount><items>${items}</items></body></response>`)
}

/** `size` valid rows with the consecutive IDs from `first`. */
const itemsFrom = (first: number, size: number) =>
  Array.from({ length: size }, (_, i) => item.replace('384565', String(first + i))).join('')

async function setup(proxy = false) {
  vi.stubEnv('OPEN_DATA_API_PROXY_URL', proxy ? 'https://proxy.example/' : '')
  vi.stubEnv('OPEN_DATA_X_API_KEY', proxy ? 'test' : '')
  vi.stubEnv('DATA_GO_KR_APIKEY', 'encoded%2Bkey')
  vi.stubGlobal('fetch', fetchMock)
  return (await import('./kcisa')).kcisa
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
  vi.restoreAllMocks()
  fetchMock.mockReset()
})

it('reads every page through the proxy with the proxy header only', async () => {
  const kcisa = await setup(true)
  fetchMock.mockImplementation(async url =>
    xml(String(url).includes('PageNo=2') ? itemsFrom(51, 1) : itemsFrom(1, 50), 51))
  const { items, truncated } = await kcisa.collect()
  const [url, init] = fetchMock.mock.calls[1]
  expect(String(url)).toBe(
    'https://proxy.example/B553457/cultureinfo/area2?PageNo=2&numOfrows=50&serviceTp=B&sortStdr=1'
  )
  expect(init?.headers).toEqual({ 'x-api-key': 'test' })
  expect(init?.signal).toBeInstanceOf(AbortSignal)
  expect(items.map(row => row.contentid)).toEqual(Array.from({ length: 51 }, (_, i) => String(i + 1)))
  expect(items[0]).toMatchObject({ areacode: '서울', sources: ['kcisa'] })
  expect(truncated).toBe(false)
})

it('keeps a regional event that sits far down the national list', async () => {
  const kcisa = await setup()
  fetchMock.mockImplementation(async url => {
    const page = Number(new URL(String(url)).searchParams.get('PageNo'))
    const rows = itemsFrom((page - 1) * 50 + 1, 50)
    return xml(page === 7 ? rows.replace('<area>서울', '<area>제주') : rows, 350)
  })
  const { items, truncated } = await kcisa.collect()
  expect(items.filter(row => row.areacode === '제주').map(row => row.contentid)).toEqual(['301'])
  expect(truncated).toBe(false)
})

it('maps a singleton detail without coercing phone numbers or exposing unsafe URLs', async () => {
  const kcisa = await setup()
  fetchMock.mockResolvedValue(xml(item))
  expect(await kcisa.detail!('384565')).toMatchObject({
    title: '서울 & 부산', tel: '02123', homepage: '', eventstartdate: '20260601',
    firstimage: 'https://www.culture.go.kr/example.png',
  })
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0][0]).toBe(
    'https://apis.data.go.kr/B553457/cultureinfo/detail2?seq=384565&serviceKey=encoded%2Bkey'
  )
})

it('recognizes empty list and detail results', async () => {
  const kcisa = await setup()
  fetchMock.mockResolvedValueOnce(xml('', 0)).mockResolvedValueOnce(xml('', 0))
  expect(await kcisa.collect()).toEqual({ items: [], truncated: false })
  expect(await kcisa.detail!('999999999')).toBeNull()
})

it.each(['<response><header><resultCode>04</resultCode></header></response>',
  '<OpenAPI_ServiceResponse><cmmMsgHeader/></OpenAPI_ServiceResponse>', 'upstream timeout',
  '<response><header><resultCode>00</resultCode></header><body/></response>'])(
  'rejects errors and invalid envelopes: %s', async body => {
    const kcisa = await setup()
    fetchMock.mockResolvedValue(new Response(body))
    await expect(kcisa.collect()).rejects.toThrow()
  }
)

it.each(['timeout', '504'])('falls back once on proxy %s without forwarding headers', async failure => {
  const kcisa = await setup(true)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  if (failure === 'timeout') {
    fetchMock.mockRejectedValueOnce(new DOMException('slow', 'TimeoutError'))
  } else {
    fetchMock.mockResolvedValueOnce(new Response('failed', { status: Number(failure) }))
  }
  fetchMock.mockResolvedValueOnce(xml(item))
  expect((await kcisa.collect()).items).toHaveLength(1)
  expect(fetchMock.mock.calls[1][1]?.headers).toBeUndefined()
  expect(fetchMock.mock.calls[1][0]).toMatch(/^https:\/\/apis\.data\.go\.kr\//)
})

it('checks HTTP status before parsing and never retries a denied request', async () => {
  const kcisa = await setup(true)
  fetchMock.mockResolvedValue(new Response('denied', { status: 403 }))
  await expect(kcisa.collect()).rejects.toThrow('HTTP 403')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('decodes KCISA entities once after XML parsing in list and detail for 412794', async () => {
  const kcisa = await setup()
  const record = '<item><seq>412794</seq>' +
    '<title>2026 디지털아트 컬처랩 쇼케이스 《오픈 랩》 연계 프로그램 &amp;lt;오픈 랩 크리틱&amp;gt;</title>' +
    '<place>서울 &amp;amp; 부산</place>' +
    '<contents1>&amp;quot;A&amp;#39;&amp;nbsp;&#8211; &#x27; &amp;amp;lt;</contents1></item>'
  fetchMock.mockResolvedValueOnce(xml(record)).mockResolvedValueOnce(xml(record))
  const expected = {
    title: '2026 디지털아트 컬처랩 쇼케이스 《오픈 랩》 연계 프로그램 <오픈 랩 크리틱>',
    addr2: '서울 & 부산',
  }
  expect((await kcisa.collect()).items[0]).toMatchObject(expected)
  expect(await kcisa.detail!('412794')).toMatchObject({
    ...expected, overview: `"A'\u00a0– ' &lt;`,
  })
})

it('keeps valid rows on a mixed page', async () => {
  const kcisa = await setup(true)
  const emptyTitle = '<item><seq>1</seq><title/></item>'
  const repeated = item.replace('</item>', '<phone>02</phone></item>')
  fetchMock.mockResolvedValue(xml(item + emptyTitle + repeated + item.replace('384565', '42'), 4))
  const page = await kcisa.collect()
  expect(page.items.map(row => row.contentid)).toEqual(['384565', '42'])
})

it.each([
  ['an empty page', [''], 50],
  ['a page with one row', [item], 50],
  ['a short second page', [itemsFrom(1, 50), item], 60],
])('rejects %s that holds fewer rows than the total implies', async (_, pages, total) => {
  const kcisa = await setup()
  for (const rows of pages) fetchMock.mockResolvedValueOnce(xml(rows, total))
  await expect(kcisa.collect()).rejects.toThrow('KCISA returned a short page')
})

it('rejects a wholly malformed page and malformed details', async () => {
  const kcisa = await setup()
  const bad = '<item><seq>1</seq><title/></item>'
  fetchMock.mockResolvedValueOnce(xml(bad)).mockResolvedValueOnce(xml(bad + item))
  await expect(kcisa.collect()).rejects.toThrow('Invalid KCISA record')
  await expect(kcisa.detail!('1')).rejects.toThrow('Invalid KCISA record')
})
