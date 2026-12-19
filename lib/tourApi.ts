import { ALL_ENTITIES, EntityDecoder } from '@nodable/entities'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { AREA_CODES } from './areaCodes'

const API_PATH = '/B553457/cultureinfo'

// Single source of truth for CF env keys used by this module.
const CF_ENV_KEYS = ['DATA_GO_KR_APIKEY', 'OPEN_DATA_API_PROXY_URL', 'OPEN_DATA_X_API_KEY'] as const

// .dev.vars values are exposed via getCloudflareContext().env during `next dev`,
// and via process.env on the deployed Worker. Read both so the same code works
// in dev and prod. async: true is required from RSC/SSG paths in dev.
// CF env wins over process.env, allowing .dev.vars to override host env in dev.
let cachedEnv: Record<string, string | undefined> | null = null
async function readEnv(): Promise<Record<string, string | undefined>> {
  if (cachedEnv) return cachedEnv
  const fromProcess = process.env as Record<string, string | undefined>
  try {
    const { env } = await getCloudflareContext({ async: true })
    const envObj = (env || {}) as unknown as Record<string, unknown>
    const cfVars: Record<string, string | undefined> = {}
    for (const key of CF_ENV_KEYS) {
      const val = envObj[key]
      if (typeof val === 'string') cfVars[key] = val
    }
    cachedEnv = { ...fromProcess, ...cfVars }
  } catch (err) {
    // Expected when not in Workers runtime (e.g. pure Node dev or unit tests).
    // Only log genuinely unexpected errors so SDK bugs don't disappear silently.
    if (!(err instanceof Error) || !err.message.toLowerCase().includes('cloudflare')) {
      console.warn('[tourApi] getCloudflareContext failed, falling back to process.env:', err)
    }
    cachedEnv = fromProcess
  }
  return cachedEnv
}

const parser = new XMLParser({ parseTagValue: false, isArray: (name) => name === 'item' })

const decoder = new EntityDecoder({ namedEntities: ALL_ENTITIES })

type RecordFields = Record<string, string>

type Operation = 'area2' | 'detail2'

function parseResponse(xml: string, operation: Operation) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('Invalid KCISA XML')
  }
  const { response } = parser.parse(xml)
  if (response?.header?.resultCode !== '00') throw new Error('KCISA request failed')
  const items = response.body?.items
  if (items === '') return { records: [], count: response.body.totalCount }
  if (!Array.isArray(items?.item)) throw new Error('Missing KCISA items')
  const records: RecordFields[] = []
  for (const row of items.item) {
    if (!row || !/^\d+$/.test(row.seq) || !row.title ||
        Object.values(row).some(value => typeof value !== 'string')) {
      if (operation === 'area2') continue
      throw new Error('Invalid KCISA record')
    }
    // KCISA can embed HTML entities inside XML-escaped text.
    for (const key of Object.keys(row)) row[key] = decoder.decode(row[key])
    records.push(row)
  }
  if (!records.length) throw new Error('Invalid KCISA record')
  return { records, count: response.body.totalCount }
}

async function request(operation: Operation, params: Record<string, string>) {
  const env = await readEnv()
  const proxy = env.OPEN_DATA_API_PROXY_URL
  const proxyKey = env.OPEN_DATA_X_API_KEY
  const key = env.DATA_GO_KR_APIKEY
  if (Boolean(proxy) !== Boolean(proxyKey)) {
    throw new Error('Both OPEN_DATA_API_PROXY_URL and OPEN_DATA_X_API_KEY must be set together')
  }
  const path = `${API_PATH}/${operation}?${new URLSearchParams(params)}`
  const next = { revalidate: operation === 'area2' ? 60 : 300 }
  if (proxy && proxyKey) {
    const signal = AbortSignal.timeout(5000)
    try {
      const res = await fetch(proxy.replace(/\/$/, '') + path, {
        headers: { 'x-api-key': proxyKey }, next, signal,
      })
      if (res.ok) return parseResponse(await res.text(), operation)
      if (!key || res.status < 500) throw new Error(`KCISA proxy HTTP ${res.status}`)
      console.warn('[tourApi] proxy HTTP', res.status, 'using direct access')
    } catch (error) {
      if (!key || !signal.aborted) throw error
      console.warn('[tourApi] proxy timed out, using direct access')
    }
  }
  if (!key) throw new Error('DATA_GO_KR_APIKEY not configured')
  // The direct service key is already URL-encoded.
  const res = await fetch(`https://apis.data.go.kr${path}&serviceKey=${key}`, {
    next, signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) throw new Error(`KCISA HTTP ${res.status}`)
  return parseResponse(await res.text(), operation)
}

export interface FestivalItem {
  addr1: string
  addr2: string
  areacode: string
  contentid: string
  contenttypeid: string
  eventstartdate: string
  eventenddate: string
  firstimage: string
  firstimage2: string
  mapx: string
  mapy: string
  sigungucode: string
  tel: string
  title: string
}

function webUrl(value?: string) {
  return value && /^https?:\/\//i.test(value) && URL.canParse(value) ? value : ''
}

function festival(row: RecordFields): FestivalItem {
  return {
    contentid: row.seq,
    contenttypeid: 'B',
    title: row.title,
    eventstartdate: row.startDate ?? '',
    eventenddate: row.endDate ?? '',
    addr1: row.placeAddr || [row.area, row.sigungu].filter(Boolean).join(' '),
    addr2: row.place ?? '',
    areacode: row.area ?? '',
    sigungucode: row.sigungu ?? '',
    firstimage: webUrl(row.imgUrl || row.thumbnail).replace(/^http:/, 'https:'),
    firstimage2: '',
    mapx: row.gpsX ?? '',
    mapy: row.gpsY ?? '',
    tel: row.phone ?? '',
  }
}

export async function fetchFestivalList(area: string, page = 1) {
  const size = 50
  const params: Record<string, string> = {
    PageNo: String(page), numOfrows: String(size), serviceTp: 'B', sortStdr: '1',
  }
  if (area && AREA_CODES.some(({ code }) => code === area)) params.sido = area
  const { records, count } = await request('area2', params)
  if (!/^\d+$/.test(count)) throw new Error('Invalid KCISA totalCount')
  return { items: records.map(festival), hasMore: Number(count) > page * size }
}

export async function fetchFestivalDetail(seq: string) {
  if (!/^\d+$/.test(seq)) return null
  const { records } = await request('detail2', { seq })
  const row = records[0]
  if (!row) return null
  return {
    ...festival(row),
    overview: row.contents1 ?? '',
    homepage: webUrl(row.url) || webUrl(row.placeUrl),
    price: row.price ?? '',
  }
}

export type FestivalDetail = NonNullable<Awaited<ReturnType<typeof fetchFestivalDetail>>>
