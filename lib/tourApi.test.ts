import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFestivalFeeds } from './festivalFeed'
import {
  eventRow, festivalRow, fetchMock, kcisaRow, kcisaXml, kopisRow, kopisXml, resetServer, standardJson, stubServer, tourJson, tourRow,
} from './sources/testing'
import { item, type SourceId, type SourceItem } from './sources/types'

const store = new Map<string, string>()
const readKv = vi.fn(async (key: string) => JSON.parse(store.get(key) ?? 'null'))
vi.mock('next/cache', () => ({ unstable_cache: (load: unknown) => load }))
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: { NEXT_INC_CACHE_KV: {
      get: readKv,
      put: async (key: string, value: string) => { store.set(key, value) },
    } },
    ctx: { waitUntil: () => {} },
  }),
}))

const ALL_KEYS = { DATA_GO_KR_APIKEY: 'data-key', KOPIS_API_KEY: 'kopis-key' }
// What production has on 2026-12-24.
const CURRENT_KEYS = { DATA_GO_KR_APIKEY: 'data-key', OPEN_DATA_API_PROXY_URL: 'https://proxy.example', OPEN_DATA_X_API_KEY: 'px' }

function storeSnapshot(id: SourceId, items: SourceItem[], truncated = false) {
  store.set(`event-snapshot/v1/${id}`, JSON.stringify({ items, truncated, collectedAt: Date.now() }))
}

type Route = () => Response
const down: Route = () => new Response('down', { status: 503 })
const kopisDetail: Route = () => kopisXml(kopisRow('PF285965'))
const routes: Record<string, Route> = {}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00+09:00'), toFake: ['Date'] })
  store.clear()
  Object.assign(routes, {
    KorService2: () => tourJson({ item: [tourRow] }, 1),
    cltur_fstvl: () => standardJson([festivalRow]),
    pblprfr_event: () => standardJson([eventRow]),
    'kopis.or.kr': kopisDetail,
    cultureinfo: () => kcisaXml(kcisaRow),
  })
  fetchMock.mockImplementation(async url => {
    const key = Object.keys(routes).find(part => String(url).includes(part))
    return key ? routes[key]() : down()
  })
})
afterEach(resetServer)

async function api(env: Parameters<typeof stubServer>[0] = ALL_KEYS) {
  stubServer(env)
  return import('./tourApi')
}
const states = (sources: { id: string; state: string }[]) => Object.fromEntries(sources.map(it => [it.id, it.state]))

describe('fetchFestivals', () => {
  it('combines the five sources and sends no detail fields', async () => {
    const { items, sources } = await (await api()).fetchFestivals('')
    expect(items.map(it => it.sources[0]).sort()).toEqual(['event', 'fstvl', 'kcisa', 'kopis', 'tour'])
    expect(new Set(sources.map(it => it.state))).toEqual(new Set(['ok']))
    expect(items.find(it => it.sources[0] === 'fstvl')).not.toHaveProperty('overview')
  })

  it.each(['KorService2', 'cltur_fstvl', 'pblprfr_event', 'kopis.or.kr', 'cultureinfo'])(
    'keeps the other sources when %s fails', async broken => {
      routes[broken] = down
      const { items, sources } = await (await api()).fetchFestivals('')
      expect(items).toHaveLength(4)
      expect(sources.filter(it => it.state === 'error')).toHaveLength(1)
    })

  it('separates an empty source from a failed one and from one without a key', async () => {
    routes.KorService2 = () => tourJson('', 0)
    routes.cltur_fstvl = down
    const { sources } = await (await api({ DATA_GO_KR_APIKEY: 'data-key' })).fetchFestivals('')
    expect(states(sources)).toEqual({ tour: 'empty', fstvl: 'error', kcisa: 'ok', kopis: 'disabled', event: 'ok' })
  })

  it('keeps the KCISA list with only the current production settings', async () => {
    routes.KorService2 = routes.cltur_fstvl = routes.pblprfr_event = () => new Response('denied', { status: 403 })
    const { items, sources } = await (await api(CURRENT_KEYS)).fetchFestivals('')
    expect(items.map(it => it.contentid)).toEqual(['384565'])
    expect(states(sources)).toEqual({ tour: 'error', fstvl: 'error', kcisa: 'ok', kopis: 'disabled', event: 'error' })
  })

  it('keeps the last good KCISA events as stale when a refresh gets a short page', async () => {
    storeSnapshot('kcisa', [item({
      contentid: '7', title: '저장된 행사', sources: ['kcisa'], eventstartdate: '20261224', eventenddate: '20261231',
    })])
    vi.setSystemTime(new Date('2026-12-24T14:00:00+09:00'))
    routes.cultureinfo = () => kcisaXml(kcisaRow, 50)
    const { items, sources } = await (await api()).fetchFestivals('')
    expect(items.filter(it => it.sources[0] === 'kcisa').map(it => it.contentid)).toEqual(['7'])
    expect(states(sources)).toMatchObject({ kcisa: 'stale' })
  })

  it('fails when no source has data', async () => {
    for (const key of Object.keys(routes)) routes[key] = down
    await expect((await api()).fetchFestivals('')).rejects.toThrow('No event source')
  })

  const ended = item({
    contentid: 'event-1', title: '지난 음악회', sources: ['event'], eventstartdate: '20261220', eventenddate: '20261220',
  })
  it.each([
    ['is empty', () => { routes.KorService2 = () => tourJson('', 0) }],
    ['is empty and its refresh fails', () => { storeSnapshot('tour', []); store.set('event-snapshot/v1/tour/failed', `${Date.now() + 1}`) }],
    ['holds only ended events', () => { storeSnapshot('event', [ended]) }],
  ])('fails when the only source with an answer %s', async (_, arrange) => {
    for (const key of Object.keys(routes)) routes[key] = down
    arrange()
    await expect((await api()).fetchFestivals('')).rejects.toThrow('No event source')
  })

  it('fails when the only failure is a stale source with no current events', async () => {
    storeSnapshot('event', [ended])
    vi.setSystemTime(Date.now() + 36 * 3_600_000)
    routes.pblprfr_event = down
    for (const id of ['tour', 'fstvl', 'kcisa', 'kopis'] as const) storeSnapshot(id, [])
    await expect((await api()).fetchFestivals('')).rejects.toThrow('No event source')
  })

  it('stays an empty list when every source is empty and none failed', async () => {
    for (const id of ['tour', 'fstvl', 'kcisa', 'kopis', 'event'] as const) storeSnapshot(id, [])
    const { items, sources } = await (await api()).fetchFestivals('')
    expect(items).toEqual([])
    expect(new Set(sources.map(it => it.state))).toEqual(new Set(['empty']))
  })

  it('stays an empty list for a region without events while another source is down', async () => {
    routes.cltur_fstvl = down
    expect((await (await api()).fetchFestivals('제주')).items).toEqual([])
  })

  it('does not present missing settings as a list without events', async () => {
    await expect((await api({})).fetchFestivals('')).rejects.toThrow('No event source')
  })

  it('recovers shifted group rows once when a request crosses KST midnight', async () => {
    vi.setSystemTime(new Date('2026-12-26T23:59:59+09:00'))
    const rows = Array.from({ length: 10 }, (_, i) => item({
      contentid: `tour-${i}`, title: String(i), sources: ['tour'],
      eventstartdate: i < 2 ? '20261227' : '20261228', eventenddate: '20270101',
    }))
    storeSnapshot('tour', rows)
    for (const id of ['fstvl', 'kcisa', 'kopis', 'event'] as const) storeSnapshot(id, [])
    const { fetchFestivals } = await api()
    const { GET } = await import('@/app/api/festivals/route')
    const before = await fetchFestivals('')
    const preview = before.items.slice(0, 4)
    const feed = createFestivalFeeds({ query: 'date=all', items: preview, version: before.version })[2]
    vi.stubGlobal('fetch', (url: string) => {
      vi.setSystemTime(new Date('2026-12-27T00:00:00+09:00'))
      return GET(new NextRequest(new URL(url, 'https://example.org')))
    })

    const shown = [...preview]
    for (let i = 0; i < 3; i++) {
      const step = await feed.next()
      shown.push(...step.items)
      if (!step.hasMore) break
    }
    expect((await fetchFestivals('')).items).toEqual(before.items)
    expect(shown.map(it => it.contentid).sort()).toEqual(rows.map(it => it.contentid))
  })

  it('learns new merged IDs on earlier pages before the primary source drops out', async () => {
    const rows = Array.from({ length: 25 }, (_, i) => item({
      contentid: `tour-${i}`, title: String(i), sources: ['tour'],
      areacode: '서울', sigungucode: '중구', eventstartdate: '20261224', eventenddate: '20261231',
    }))
    storeSnapshot('tour', rows)
    for (const id of ['fstvl', 'kcisa', 'kopis', 'event'] as const) storeSnapshot(id, [])
    const { fetchFestivals } = await api()
    const { GET } = await import('@/app/api/festivals/route')
    const before = await fetchFestivals('')
    const feed = createFestivalFeeds({ query: 'date=all', items: before.items.slice(0, 4), version: before.version })[1]
    vi.stubGlobal('fetch', (url: string) => {
      const request = new NextRequest(new URL(url, 'https://example.org'))
      if (request.nextUrl.searchParams.get('page') === '3') {
        vi.setSystemTime(Date.now() + 60_000)
        storeSnapshot('tour', rows.slice(1))
      }
      return GET(request)
    })

    // A second source joins the first event without changing any card text.
    vi.setSystemTime(Date.now() + 60_000)
    storeSnapshot('fstvl', [{ ...rows[0], sources: ['fstvl'], contentid: 'fstvl-a' }])
    const shown = before.items.slice(0, 4)
    for (let i = 0; i < 8; i++) {
      const step = await feed.next()
      shown.push(...step.items)
      if (!step.hasMore) break
    }
    expect(shown.map(it => it.title).sort()).toEqual(rows.map(it => it.title).sort())
  })

  it('changes the list version within a day when the events change', async () => {
    const { fetchFestivals } = await api()
    const { version } = await fetchFestivals('')
    expect((await fetchFestivals('')).version).toBe(version)
    routes.cltur_fstvl = down
    store.clear()
    expect((await (await api()).fetchFestivals('')).version).not.toBe(version)
  })

  it.each<[string, Partial<SourceItem>, boolean]>([
    ['the title', { title: '고친 제목' }, true],
    ['the address', { addr1: '부산 해운대구' }, true],
    ['the start date', { eventstartdate: '20261223' }, true],
    ['the end date', { eventenddate: '20261230' }, true],
    ['the image', { firstimage: 'https://example.com/new.jpg' }, true],
    ['the image licence', { imageWhole: true }, true],
    ['the phone number, which no card shows', { tel: '051-000-0000' }, false],
  ])('judges by what a card shows when a source corrects %s', async (_, correction, changes) => {
    for (const key of Object.keys(routes)) routes[key] = down
    const row = item({
      contentid: 'tour-1', title: '제목', sources: ['tour'], addr1: '부산 남구', areacode: '부산',
      eventstartdate: '20261224', eventenddate: '20261231', firstimage: 'https://example.com/old.jpg',
    })
    storeSnapshot('tour', [row])
    const before = await (await api()).fetchFestivals('')
    storeSnapshot('tour', [{ ...row, ...correction }])
    const after = await (await api()).fetchFestivals('')
    expect(after.items).toEqual([{ ...row, ...correction }])
    expect(after.version !== before.version).toBe(changes)
  })

  it('invalidates a card when the venue is its only location and changes', async () => {
    const version = async (addr2: string) => {
      storeSnapshot('kcisa', [item({
        contentid: '1', title: '음악회', sources: ['kcisa'], addr2,
        eventstartdate: '20261224', eventenddate: '20261231',
      })])
      return (await (await api()).fetchFestivals('')).version
    }
    expect(await version('대극장')).not.toBe(await version('소극장'))
  })

  it('filters by region and ignores an unknown one', async () => {
    const { fetchFestivals } = await api()
    expect((await fetchFestivals('부산')).items.map(it => it.contentid)).toEqual(['tour-2612918'])
    expect((await fetchFestivals('제주')).items).toEqual([])
    expect((await fetchFestivals('없는곳')).items).toHaveLength(5)
  })

  it('lists each ID once and only with valid dates that have not passed', async () => {
    const row = (contentid: string, eventstartdate: string, eventenddate: string) =>
      item({ contentid, title: contentid, sources: ['tour'], areacode: '서울', eventstartdate, eventenddate })
    storeSnapshot('tour', [
      row('tour-1', '20261224', '20261224'), row('tour-1', '20261225', '20261226'), row('tour-2', '20261201', '20261223'),
      row('tour-3', '', '20261231'), row('tour-4', '20261224', '20261131'), row('tour-5', '20261231', '20261224'),
    ])
    const { items } = await (await api()).fetchFestivals('')
    expect(items.map(it => it.contentid).filter(id => id.startsWith('tour-'))).toEqual(['tour-1'])
  })

  it('does not match a TourAPI address suffix to a performance venue', async () => {
    routes.KorService2 = () => tourJson({ item: [{ ...tourRow, title: '송년음악회', lclsSystm2: 'EV02' }] }, 1)
    storeSnapshot('event', [item({
      contentid: 'event-1', sources: ['event'], title: '송년음악회', areacode: '부산', addr2: '우동문화회관',
      eventstartdate: tourRow.eventstartdate, eventenddate: tourRow.eventenddate,
    })])
    const { items } = await (await api()).fetchFestivals('부산')
    expect(items.map(it => it.contentid).sort()).toEqual(['event-1', 'tour-2612918'])
  })

  it('pages through every merged event exactly once', async () => {
    routes.KorService2 = () => tourJson({ item: Array.from({ length: 120 }, (_, i) => ({ ...tourRow, contentid: `${i}` })) }, 120)
    const { fetchFestivals, festivalPage } = await api()
    const { items } = await fetchFestivals('')
    const pages = [1, 2, 3, 4].map(page => festivalPage(items, page))
    expect(pages.map(it => it.items.length)).toEqual([50, 50, 24, 0])
    expect(pages.map(it => it.hasMore)).toEqual([true, true, false, false])
    expect(new Set(pages.flatMap(it => it.items.map(row => row.contentid))).size).toBe(124)
  })

  it('drops retired links when loading the list crosses the KCISA cutoff', async () => {
    vi.setSystemTime(new Date('2027-02-11T23:59:59+09:00'))
    storeSnapshot('kcisa', [item({
      contentid: '7', title: '행사', sources: ['kcisa'], eventstartdate: '20270211', eventenddate: '20270213',
    })])
    routes.KorService2 = () => {
      vi.setSystemTime(new Date('2027-02-12T00:00:00+09:00'))
      return tourJson({ item: [{ ...tourRow, eventenddate: '20270213' }] }, 1)
    }
    const { items, sources, today } = await (await api()).fetchFestivals('')
    expect(today).toBe('20270212')
    expect(items.map(it => it.contentid)).toEqual(['tour-2612918'])
    expect(states(sources)).not.toHaveProperty('kcisa')
  })

  it('stops asking KCISA on the day the portal closes', async () => {
    vi.setSystemTime(new Date('2027-02-11T23:59:00+09:00'))
    expect(states((await (await api()).fetchFestivals('')).sources)).toHaveProperty('kcisa')
    vi.setSystemTime(new Date('2027-02-12T00:00:00+09:00'))
    fetchMock.mockClear()
    expect(states((await (await api()).fetchFestivals('')).sources)).not.toHaveProperty('kcisa')
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('cultureinfo'))).toBe(false)
  })
})

describe('fetchFestivalDetail', () => {
  it('opens the same event as the list for every source', async () => {
    const { fetchFestivals, fetchFestivalDetail } = await api()
    const { items } = await fetchFestivals('')
    expect(items).toHaveLength(5)
    for (const { contentid, title, eventstartdate, eventenddate, sources } of items) {
      expect(await fetchFestivalDetail(contentid)).toMatchObject({
        state: 'found', storedAt: null, detail: { contentid, title, eventstartdate, eventenddate, sources },
      })
    }
  })

  it('answers every detail field, live and stored', async () => {
    const { fetchFestivals, fetchFestivalDetail } = await api()
    const { items } = await fetchFestivals('')
    const empty = { overview: '', homepage: '', price: '', playtime: '', age: '', organizer: '' }
    const texts = Object.fromEntries(Object.keys(empty).map(key => [key, expect.any(String)]))
    const complete = { detail: { ...texts, booking: expect.any(Array) } }
    for (const { contentid } of items) expect(await fetchFestivalDetail(contentid)).toMatchObject(complete)
    for (const key of Object.keys(routes)) routes[key] = down
    expect(await fetchFestivalDetail('kopis-PF285965')).toMatchObject({ detail: { ...empty, booking: [] } })
  })

  it.each([
    ['20261301', '20270103', '', '20270103'],
    ['20261230', '20270229', '20261230', ''],
  ])('omits impossible dates in detail output for %s to %s', async (start, end, eventstartdate, eventenddate) => {
    routes.KorService2 = () => tourJson({ item: [{ ...tourRow, eventstartdate: start, eventenddate: end }] }, 1)
    const { fetchFestivalDetail } = await api()
    expect(await fetchFestivalDetail('tour-2612918')).toMatchObject({
      state: 'found', detail: { eventstartdate, eventenddate },
    })
  })

  it('sends a bare number to KCISA only', async () => {
    const { fetchFestivalDetail } = await api()
    expect(await fetchFestivalDetail('384565')).toMatchObject({ state: 'found', detail: { sources: ['kcisa'] } })
    expect(fetchMock.mock.calls.map(([url]) => String(url)).every(url => url.includes('cultureinfo/detail2'))).toBe(true)
  })

  it.each([
    ['live detail', ALL_KEYS, () => kcisaXml(kcisaRow)],
    ['no record', ALL_KEYS, () => kcisaXml('', 0)],
    ['direct failure', ALL_KEYS, down],
    ['proxy failure', CURRENT_KEYS, down],
  ] as const)('returns 410 when KCISA closes during a lookup with %s', async (_, env, respond) => {
    vi.setSystemTime(new Date('2027-02-11T23:59:59+09:00'))
    routes.cultureinfo = () => {
      vi.setSystemTime(new Date('2027-02-12T00:00:00+09:00'))
      return respond()
    }
    await api(env)
    const { GET } = await import('@/app/api/festivals/[contentId]/route')
    const response = await GET(new NextRequest('https://example.org/api/festivals/384565'), {
      params: Promise.resolve({ contentId: '384565' }),
    })
    expect.soft(response.status).toBe(410)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('retires KCISA links without any request once the portal is closed', async () => {
    vi.setSystemTime(new Date('2027-02-12T00:00:00+09:00'))
    expect(await (await api()).fetchFestivalDetail('384565')).toEqual({ state: 'retired' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['kcisa-1', 'tour-', 'tour-1/../2', 'tour-abc', 'kopis-1', 'constructor', ''])(
    'treats "%s" as missing without a request', async id => {
      expect(await (await api()).fetchFestivalDetail(id)).toEqual({ state: 'missing' })
      expect(fetchMock).not.toHaveBeenCalled()
    })

  it.each(['tour-42', 'kopis-PF42', '42'])('never serves another event for %s', async contentid => {
    // All three live providers return valid rows, but for different IDs.
    await api()
    const { GET } = await import('@/app/api/festivals/[contentId]/route')
    const response = await GET(new NextRequest(`https://example.org/api/festivals/${contentid}`), {
      params: Promise.resolve({ contentId: contentid }),
    })
    expect(response.status).toBe(502)
  })

  it('uses the stored event when TourAPI sends the introduction for another festival', async () => {
    storeSnapshot('tour', [item({ contentid: 'tour-42', sources: ['tour'], title: '빛 축제' })])
    const { fetchFestivalDetail } = await api()
    fetchMock.mockImplementation(async url => String(url).includes('detailCommon2')
      ? tourJson({ item: { ...tourRow, contentid: '42' } }, 1)
      : tourJson({ item: { ...tourRow, eventplace: '다른 행사장' } }, 1))
    expect(await fetchFestivalDetail('tour-42')).toMatchObject({
      state: 'found', storedAt: new Date().toISOString(), detail: { title: '빛 축제', addr2: '' },
    })
  })

  it('keeps a confirmed TourAPI festival when the introduction has no rows', async () => {
    const { fetchFestivalDetail } = await api()
    fetchMock.mockImplementation(async url => String(url).includes('detailCommon2')
      ? tourJson({ item: [{ contentid: '42', contenttypeid: '15', title: '빛 축제', overview: '빛의 거리' }] }, 1)
      : tourJson('', 0))
    expect(await fetchFestivalDetail('tour-42')).toMatchObject({
      state: 'found', storedAt: null,
      detail: { title: '빛 축제', overview: '빛의 거리', eventstartdate: '', eventenddate: '' },
    })
  })

  it('keeps the second TourAPI address line in the address when live detail fails', async () => {
    const { fetchFestivals, fetchFestivalDetail } = await api()
    await fetchFestivals('')
    routes.KorService2 = down
    expect(await fetchFestivalDetail('tour-2612918')).toMatchObject({
      state: 'found', storedAt: '2026-12-24T03:00:00.000Z',
      detail: { addr1: '부산광역시 해운대구 구남로 1 (우동)', addr2: '' },
    })
  })

  it('shows the stored row as older data when the live detail fails', async () => {
    const { fetchFestivals, fetchFestivalDetail } = await api()
    await fetchFestivals('')
    routes['kopis.or.kr'] = down
    expect(await fetchFestivalDetail('kopis-PF285965')).toMatchObject({
      state: 'found', storedAt: '2026-12-24T03:00:00.000Z', detail: { title: '리턴 [대학로]' },
    })
    await expect(fetchFestivalDetail('kopis-PF999')).rejects.toThrow('KOPIS')
  })

  it.each([
    ['event', 'event-0123456789abcdef'],
    ['kopis', 'kopis-PF123'],
  ] as const)('opens a new %s link when the local snapshot predates the shared one', async (source, contentid) => {
    storeSnapshot(source, [])
    const { fetchFestivals, fetchFestivalDetail } = await api()
    await fetchFestivals('')

    // Another Worker published the linked event within the minute of local caching.
    vi.setSystemTime(Date.now() + 1000)
    storeSnapshot(source, [item({
      contentid, title: '새 공연', sources: [source], eventstartdate: '20261225', eventenddate: '20261226',
    })])
    routes['kopis.or.kr'] = down
    expect(await fetchFestivalDetail(contentid)).toMatchObject({
      state: 'found', detail: { contentid, title: '새 공연' },
      storedAt: source === 'kopis' ? new Date().toISOString() : null,
    })
  })

  it('bounds repeated misses without delaying other links or extending the miss on every read', async () => {
    const current = item({ contentid: 'event-1', title: '공연', sources: ['event'] })
    const missing = 'event-1111111111111111'
    storeSnapshot('event', [current])
    const { fetchFestivalDetail } = await api()
    expect(await fetchFestivalDetail(current.contentid)).toMatchObject({ state: 'found' })
    readKv.mockClear()
    for (let i = 0; i < 5; i++) {
      expect(await fetchFestivalDetail(missing)).toEqual({ state: 'missing' })
      vi.setSystemTime(Date.now() + 200)
    }
    expect(readKv).toHaveBeenCalledTimes(2)

    storeSnapshot('event', [{ ...current, contentid: missing }])
    expect(await fetchFestivalDetail(missing)).toMatchObject({ state: 'found', detail: { contentid: missing } })
    expect(await fetchFestivalDetail('event-2')).toEqual({ state: 'missing' })
    vi.setSystemTime(Date.now() + 1)
    storeSnapshot('event', [{ ...current, contentid: 'event-3' }])
    expect(await fetchFestivalDetail('event-3')).toMatchObject({ state: 'found' })
  })

  it('dates a stale standard detail and leaves missing links unconfirmed', async () => {
    const contentid = 'event-0123456789abcdef'
    const storedAt = new Date().toISOString()
    storeSnapshot('event', [item({
      contentid, title: '음악회', sources: ['event'], eventstartdate: '20261226', eventenddate: '20261226',
    })])
    vi.setSystemTime(Date.now() + 36 * 3_600_000)
    routes.pblprfr_event = down
    const { fetchFestivalDetail } = await api()
    expect(await fetchFestivalDetail(contentid)).toMatchObject({ state: 'found', storedAt, detail: { contentid } })
    await expect(fetchFestivalDetail('event-1111111111111111')).rejects.toThrow('unavailable')
  })

  it('does not call a standard data link missing while the source is down', async () => {
    routes.cltur_fstvl = down
    const { fetchFestivalDetail } = await api()
    await expect(fetchFestivalDetail('fstvl-0123456789abcdef')).rejects.toThrow('unavailable')
    expect(await fetchFestivalDetail('event-0123456789abcdef')).toEqual({ state: 'missing' })
  })

  it('does not call a standard data link missing when the collection stopped at the page limit', async () => {
    const stored = item({ contentid: 'event-1', title: '음악회', sources: ['event'], eventstartdate: '20261226', eventenddate: '20261226' })
    storeSnapshot('event', [stored], true)
    const { fetchFestivalDetail } = await api()
    expect(await fetchFestivalDetail('event-1')).toMatchObject({ state: 'found' })
    await expect(fetchFestivalDetail('event-2')).rejects.toThrow('unavailable')
  })
})

describe('year-round standard data', () => {
  // 180 days from July 5 to December 31, both counted.
  const row = (contentid: string, source: SourceId, eventstartdate: string, eventenddate = '20261231') =>
    item({ contentid, title: contentid, sources: [source], areacode: '서울', addr2: '문화회관', eventstartdate, eventenddate })

  it('leaves out stored rows longer than 180 days', async () => {
    storeSnapshot('fstvl', [row('fstvl-180', 'fstvl', '20260705'), row('fstvl-181', 'fstvl', '20260704')])
    storeSnapshot('event', [row('event-180', 'event', '20260705'), row('event-181', 'event', '20260704')])
    const { items, sources } = await (await api()).fetchFestivals('')
    const ids = items.map(it => it.contentid)
    expect(ids).toEqual(expect.arrayContaining(['fstvl-180', 'event-180']))
    expect(ids).not.toContain('fstvl-181')
    expect(ids).not.toContain('event-181')
    expect(states(sources)).toMatchObject({ fstvl: 'ok', event: 'ok' })
  })

  it('keeps long runs of the other sources, also when a standard row lists the same event', async () => {
    const long = (id: string, source: SourceId) => ({ ...row(id, source, '20260101'), title: `상설 ${source}` })
    storeSnapshot('tour', [long('tour-1', 'tour')])
    storeSnapshot('kopis', [long('kopis-PF1', 'kopis')])
    storeSnapshot('kcisa', [long('1', 'kcisa')])
    storeSnapshot('fstvl', [{ ...long('fstvl-1', 'fstvl'), title: '상설 tour' }])
    storeSnapshot('event', [{ ...long('event-1', 'event'), title: '상설 kopis' }])
    const { items } = await (await api()).fetchFestivals('')
    expect(items.map(it => [it.contentid, it.sources]).sort()).toEqual([
      ['1', ['kcisa']], ['kopis-PF1', ['kopis']], ['tour-1', ['tour']],
    ])
  })

  it.each([false, true])('answers their links as missing (truncated: %s)', async truncated => {
    storeSnapshot('fstvl', [row('fstvl-180', 'fstvl', '20260705'), row('fstvl-181', 'fstvl', '20260704')], truncated)
    const { fetchFestivalDetail } = await api()
    expect(await fetchFestivalDetail('fstvl-181')).toEqual({ state: 'missing' })
    expect(await fetchFestivalDetail('fstvl-180')).toMatchObject({ state: 'found' })
  })
})

it('shares one TourAPI collection between isolates for six hours', async () => {
  const listCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('searchFestival2')).length
  const collectedAt = async () =>
    (await (await api()).fetchFestivals('')).sources.find(it => it.id === 'tour')?.collectedAt
  const start = Date.now()
  const first = await collectedAt()
  vi.setSystemTime(start + 6 * 3_600_000 - 1)
  expect(await collectedAt()).toBe(first)
  expect(listCalls()).toBe(1)
  vi.setSystemTime(start + 6 * 3_600_000)
  await collectedAt()
  expect(listCalls()).toBe(2)
})
