import { todayStr } from '../date'
import { regionFromAddress } from '../areaCodes'
import { decodeEntities, imageUrl, webUrl } from './fields'
import { eventId } from './ids'
import { cacheDetail, collectPages, countedPage, parseXml, requestGateway, type RequestMode } from './transport'
import { item, type SourceAdapter, type SourceItem } from './types'

// The portal closes on this day, so the list stops using it from then on.
export const KCISA_END = '20270212'

const PAGE_SIZE = 50
const MAX_PAGES = 20

type RecordFields = Record<string, string>

type Operation = 'area2' | 'detail2'

function parseResponse(xml: string, operation: Operation) {
  const { response } = parseXml('KCISA', xml)
  if (response?.header?.resultCode !== '00') throw new Error('KCISA request failed')
  const items = response.body?.items
  if (items === '') return { records: [], rowCount: 0, count: response.body.totalCount }
  if (!Array.isArray(items?.item)) throw new Error('Missing KCISA items')
  const records: RecordFields[] = []
  for (const row of items.item) {
    if (!row || !/^\d+$/.test(row.seq) || !row.title ||
        Object.values(row).some(value => typeof value !== 'string')) {
      if (operation === 'area2') continue
      throw new Error('Invalid KCISA record')
    }
    // KCISA can embed HTML entities inside XML-escaped text.
    for (const key of Object.keys(row)) row[key] = decodeEntities(row[key])
    records.push(row)
  }
  if (!records.length) throw new Error('Invalid KCISA record')
  return { records, rowCount: items.item.length, count: response.body.totalCount }
}

async function request(operation: Operation, params: Record<string, string>, mode: RequestMode) {
  const canRetry = mode === 'detail' ? () => todayStr() < KCISA_END : undefined
  return parseResponse(await requestGateway('KCISA', `/B553457/cultureinfo/${operation}`, params, mode, canRetry), operation)
}

function festival(row: RecordFields): SourceItem {
  return item({
    contentid: eventId('kcisa', row.seq),
    sources: ['kcisa'],
    title: row.title,
    eventstartdate: row.startDate ?? '',
    eventenddate: row.endDate ?? '',
    addr1: row.placeAddr || [row.area, row.sigungu].filter(Boolean).join(' '),
    addr2: row.place ?? '',
    areacode: regionFromAddress(row.area || row.placeAddr || ''),
    sigungucode: (row.sigungu ?? '').split(' ')[0],
    firstimage: imageUrl(row.imgUrl || row.thumbnail),
    mapx: row.gpsX ?? '',
    mapy: row.gpsY ?? '',
    tel: row.phone ?? '',
  })
}

export const kcisa: SourceAdapter = {
  async collect() {
    const { rows, truncated } = await collectPages(async page => {
      const { records, rowCount, count } = await request('area2', {
        PageNo: String(page), numOfrows: String(PAGE_SIZE), serviceTp: 'B', sortStdr: '1',
      }, 'collect')
      if (!/^\d+$/.test(count)) throw new Error('Invalid KCISA totalCount')
      const total = Number(count)
      // Count the dropped malformed rows too. Only rows that KCISA left out make a page short.
      if (rowCount < Math.min(PAGE_SIZE, total - (page - 1) * PAGE_SIZE)) {
        throw new Error('KCISA returned a short page')
      }
      return countedPage(records.map(festival), total, page, PAGE_SIZE)
    }, MAX_PAGES)
    return { items: rows, truncated }
  },
  detail: cacheDetail('kcisa:detail2', async seq => {
    const { records } = await request('detail2', { seq }, 'detail')
    const row = records[0]
    if (!row) return null
    if (row.seq !== seq) throw new Error('Unexpected KCISA event ID')
    return {
      ...festival(row),
      overview: row.contents1 ?? '',
      homepage: webUrl(row.url) || webUrl(row.placeUrl),
      price: row.price ?? '',
    }
  }),
}
