import { regionFromLegalDong } from '../areaCodes'
import { daysFromNowStr, todayStr } from '../date'
import { decodeEntities, imageUrl, linkFrom, stripTags, text, type Fields } from './fields'
import { eventId } from './ids'
import { cacheDetail, collectPages, countedPage, parseJson, requestDirect, type RequestMode } from './transport'
import { districtOf, item, type SourceAdapter, type SourceItem } from './types'

const PAGE_SIZE = 1000
const MAX_PAGES = 15
const FESTIVAL_TYPE = '15'
// The manual does not say whether eventStartDate also returns events already
// running, so ask from a year back and filter by end date here.
const LOOK_BACK_DAYS = 365

interface Envelope {
  response?: {
    header?: { resultCode?: string }
    body?: { totalCount?: number | string; items?: '' | { item?: Fields | Fields[] } }
  }
}

async function request(operation: string, params: Record<string, string>, mode: RequestMode) {
  const body = await requestDirect('TourAPI', `https://apis.data.go.kr/B551011/KorService2/${operation}`, {
    MobileOS: 'WEB', MobileApp: 'festival', _type: 'json', ...params,
  }, mode)
  const { response } = parseJson('TourAPI', body) as Envelope
  if (response?.header?.resultCode !== '0000') throw new Error('TourAPI request failed')
  const items = response.body?.items
  if (items === undefined) throw new Error('Missing TourAPI items')
  const rows = items ? items.item ?? [] : []
  return { rows: Array.isArray(rows) ? rows : [rows], total: Number(response.body?.totalCount) }
}

function festival(row: Fields): SourceItem | null {
  const id = text(row.contentid)
  const title = decodeEntities(text(row.title))
  if (!/^\d+$/.test(id) || !title) return null
  return item({
    contentid: eventId('tour', id),
    sources: ['tour'],
    kind: text(row.lclsSystm2) === 'EV02' ? 'performance' : 'festival',
    title,
    eventstartdate: text(row.eventstartdate),
    eventenddate: text(row.eventenddate),
    addr1: text(row.addr1),
    addr2: text(row.addr2),
    areacode: regionFromLegalDong(text(row.lDongRegnCd)),
    sigungucode: districtOf(text(row.addr1)),
    firstimage: imageUrl(row.firstimage),
    // Only Type1 permits changes such as cropping.
    imageWhole: text(row.cpyrhtDivCd) !== 'Type1',
    mapx: text(row.mapx),
    mapy: text(row.mapy),
    tel: text(row.tel),
  })
}

const plain = (value: unknown) =>
  decodeEntities(stripTags(text(value).replace(/<br\s*\/?>/gi, '\n'))).trim()

// TourAPI uses addr2 for the second address line. Only detailIntro2 supplies a venue.
export function tourLocation(row: SourceItem, venue = '') {
  return { addr1: [row.addr1, row.addr2].filter(Boolean).join(' '), addr2: venue }
}

const commonDetail = cacheDetail('tour:detailCommon2', async contentId => {
  const { rows: [row] } = await request('detailCommon2', { contentId }, 'detail')
  // TourAPI also has places and restaurants under other content types.
  if (!row || text(row.contenttypeid) !== FESTIVAL_TYPE) return null
  const base = festival(row)
  if (!base || text(row.contentid) !== contentId) throw new Error('Invalid TourAPI record')
  return { base, overview: plain(row.overview), homepage: linkFrom(row.homepage) }
})

const introDetail = cacheDetail('tour:detailIntro2', async contentId => {
  const { rows: [info = {}] } = await request('detailIntro2', { contentId, contentTypeId: FESTIVAL_TYPE }, 'detail')
  const introId = text(info.contentid)
  if (introId && introId !== contentId) throw new Error('Unexpected TourAPI introduction ID')
  return info
})

export const tour: SourceAdapter = {
  async collect() {
    const eventStartDate = daysFromNowStr(-LOOK_BACK_DAYS)
    let size = PAGE_SIZE
    const { rows, truncated } = await collectPages(async page => {
      const { rows, total } = await request('searchFestival2', {
        eventStartDate, arrange: 'A',
        numOfRows: String(size), pageNo: String(page),
      }, 'collect')
      if (!Number.isInteger(total)) throw new Error('Invalid TourAPI totalCount')
      if (rows.length < Math.min(size, total - (page - 1) * size)) {
        // The row limit is undocumented. Page on by what the first page allowed.
        if (page > 1 || !rows.length) throw new Error('TourAPI returned a short page')
        size = rows.length
      }
      return countedPage(rows, total, page, size)
    }, MAX_PAGES)
    const items = rows.map(festival).filter(it => it !== null)
    if (rows.length && !items.length) throw new Error('Invalid TourAPI records')
    const today = todayStr()
    return { items: items.filter(it => it.eventenddate >= today), truncated }
  },
  async detail(contentId) {
    if (!/^\d+$/.test(contentId)) return null
    const [common, info] = await Promise.all([commonDetail(contentId), introDetail(contentId)])
    if (!common) return null
    const { base, overview, homepage } = common
    const bookingName = plain(info.bookingplace)
    // Exclude button images but keep tag boundaries around plain-text URLs.
    const booking = text(info.bookingplace).replace(/<img\b[^>]*>/gi, ' ')
    const bookingUrl = linkFrom(booking) || linkFrom(booking.match(/<a\b[^>]*?\shref\s*=\s*["']?([^\s"'<>]+)/i)?.[1])
    return {
      ...base,
      ...tourLocation(base, plain(info.eventplace)),
      tel: base.tel || plain(info.sponsor1tel),
      eventstartdate: text(info.eventstartdate),
      eventenddate: text(info.eventenddate),
      overview,
      homepage: homepage || linkFrom(info.eventhomepage),
      price: plain(info.usetimefestival),
      playtime: plain(info.playtime),
      age: plain(info.agelimit),
      organizer: plain(info.sponsor1),
      booking: bookingName || bookingUrl ? [{ name: bookingName || '예매 안내', url: bookingUrl }] : [],
    }
  },
}
