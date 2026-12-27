import { regionFromAddress } from '../areaCodes'
import { daysFromNowStr } from '../date'
import { text, webUrl, type Fields } from './fields'
import { eventId } from './ids'
import { cacheDetail, collectPages, getTextWithRetry, parseXml, readEnv, type RequestMode } from './transport'
import { item, NotConfiguredError, type SourceAdapter, type SourceItem } from './types'

// The documented www host answers HTTPS with a redirect to this one.
const BASE = 'https://kopis.or.kr/openApi/restful'

const PAGE_SIZE = 100
const MAX_PAGES = 20
// A request may span at most 31 days, counting both ends.
const LAST_DAY = 30

async function request(path: string, params: Record<string, string>, mode: RequestMode): Promise<Fields[]> {
  const { KOPIS_API_KEY: key } = await readEnv()
  if (!key) throw new NotConfiguredError('KOPIS_API_KEY not configured')
  const xml = await getTextWithRetry('KOPIS', `${BASE}/${path}?${new URLSearchParams({ service: key, ...params })}`, mode)
  // Repair bare ampersands in booking links only outside literal CDATA.
  const escaped = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>|&(?!#?\w+;)/g, match => match === '&' ? '&amp;' : match)
  const { dbs } = parseXml('KOPIS', escaped)
  if (dbs === undefined) throw new Error('Missing KOPIS result')
  const rows: Fields[] = dbs?.db ?? []
  // KOPIS reports errors as a row of an HTTP 200 response.
  const code = rows[0]?.returncode
  if (code === '04') return []
  if (code !== undefined && code !== '00') throw new Error(`KOPIS result ${code}`)
  return rows.filter(row => row.returncode === undefined)
}

const ymd = (value: unknown) => text(value).replace(/\./g, '')
const image = (value: unknown) =>
  webUrl(text(value)).replace(/^https?:\/\/(www\.)?kopis\.or\.kr/i, 'https://kopis.or.kr')

function performance(row: Fields): SourceItem | null {
  const id = text(row.mt20id)
  const title = text(row.prfnm)
  if (!/^PF\d+$/.test(id) || !title) return null
  return item({
    contentid: eventId('kopis', id),
    sources: ['kopis'],
    title,
    eventstartdate: ymd(row.prfpdfrom),
    eventenddate: ymd(row.prfpdto),
    addr1: text(row.area),
    addr2: text(row.fcltynm),
    areacode: regionFromAddress(text(row.area)),
    firstimage: image(row.poster),
    // KOPIS publishes no reuse terms for posters, so show them unchanged.
    imageWhole: true,
  })
}

const showDetail = cacheDetail('kopis:pblprfr', async id => {
  const [row] = await request(`pblprfr/${id}`, {}, 'detail')
  if (!row) return null
  const base = performance(row)
  if (!base || text(row.mt20id) !== id) throw new Error('Invalid KOPIS record')
  return { row, base }
})

const venueDetail = cacheDetail('kopis:prfplc', async id => {
  const [row] = await request(`prfplc/${id}`, {}, 'detail')
  const venueId = text(row?.mt10id)
  if (venueId && venueId !== id) throw new Error('Unexpected KOPIS venue ID')
  return row ?? null
})

// Only the venue operation has the address and the coordinates.
async function venue(id: string): Promise<Partial<SourceItem>> {
  if (!/^FC\d+$/.test(id)) return {}
  try {
    const row = await venueDetail(id)
    if (!row) return {}
    return {
      ...(text(row.adres) && { addr1: text(row.adres) }),
      mapx: text(row.lo), mapy: text(row.la), tel: text(row.telno),
    }
  } catch (err) {
    console.warn('[kopis] venue unavailable:', err instanceof Error ? err.message : 'unknown')
    return {}
  }
}

export const kopis: SourceAdapter = {
  async collect() {
    const params = { stdate: daysFromNowStr(0), eddate: daysFromNowStr(LAST_DAY), rows: String(PAGE_SIZE) }
    // The list has no total, so a short page marks the end.
    const { rows, truncated } = await collectPages(async page => {
      const found = await request('pblprfr', { ...params, cpage: String(page) }, 'collect')
      return { rows: found, hasMore: found.length === PAGE_SIZE }
    }, MAX_PAGES)
    const items = rows.map(performance).filter(it => it !== null)
    if (rows.length && !items.length) throw new Error('Invalid KOPIS records')
    return { items, truncated }
  },
  async detail(id) {
    if (!/^PF\d+$/.test(id)) return null
    const show = await showDetail(id)
    if (!show) return null
    const { row, base } = show
    const relates = ((row.relates as Fields | undefined)?.relate ?? []) as Fields[]
    const booking = relates
      .map(it => ({ name: text(it.relatenm) || '예매처', url: webUrl(text(it.relateurl)) }))
      .filter(it => it.url)
    return {
      ...base,
      ...await venue(text(row.mt10id)),
      overview: text(row.sty),
      price: text(row.pcseguidance),
      playtime: [text(row.dtguidance), text(row.prfruntime)].filter(Boolean).join(' · '),
      age: text(row.prfage),
      organizer: text(row.entrpsnmH) || text(row.entrpsnmS) || text(row.entrpsnm),
      booking,
    }
  },
}
