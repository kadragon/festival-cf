import { createHash } from 'node:crypto'
import { regionFromAddress } from '../areaCodes'
import { daysFromNowStr } from '../date'
import { isValidYmd } from '../festivals'
import { linkFrom, text, type Fields } from './fields'
import { eventId } from './ids'
import { collectPages, countedPage, parseJson, requestDirect } from './transport'
import { districtOf, item, type SourceAdapter, type SourceItem } from './types'

const PAGE_SIZE = 1000
// Keep ended events for a while so that shared links do not break the next day.
const KEEP_ENDED_DAYS = 30
const MAX_PERIOD_DAYS = 180

interface Envelope {
  header?: { resultCode?: string }
  body?: { totalCount?: number | string; items?: '' | Fields[] | { item?: Fields | Fields[] } } | null
}

async function request(source: string, dataset: string, page: number) {
  const json = parseJson(source, await requestDirect(source, `https://api.data.go.kr/openapi/${dataset}`, {
    type: 'json', pageNo: String(page), numOfRows: String(PAGE_SIZE),
  }, 'collect')) as Envelope & { response?: Envelope }
  // Responses have been seen with and without the outer wrapper.
  const { header, body } = json.response ?? json
  // Later pages are requested only when the total implies them, so "no data" is a failure there.
  if (header?.resultCode === '03' && page === 1) return { rows: [], hasMore: false }
  if (header?.resultCode !== '00') throw new Error(`${source} result ${text(header?.resultCode) || 'missing'}`)
  const found = Array.isArray(body?.items) ? body.items : body?.items ? body.items.item : undefined
  const rows = found === undefined ? [] : [found].flat()
  const total = Number(body?.totalCount)
  if (!Number.isInteger(total) || (total > 0 && page === 1 && !rows.length)) {
    throw new Error(`Invalid ${source} body`)
  }
  if (rows.length < Math.min(PAGE_SIZE, total - (page - 1) * PAGE_SIZE)) {
    throw new Error(`${source} returned a short page`)
  }
  return countedPage(rows, total, page, PAGE_SIZE)
}

const ymd = (value: unknown) => text(value).replace(/-/g, '')
// Institutions separate list entries with a plus sign.
const list = (value: unknown) => text(value).split('+').map(part => part.trim()).filter(Boolean).join(', ')

type Source = 'fstvl' | 'event'

/** The datasets have no ID, so build one from the fields that identify a row. */
function rowId(source: Source, parts: string[]): string {
  return eventId(source, createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16))
}

function common(source: Source, row: Fields, title: string, start: string, end: string): SourceItem {
  const address = text(row.rdnmadr) || text(row.lnmadr)
  // The portal and live responses name the institution fields differently.
  const institution = text(row.insttNm) || text(row.instt_nm)
  const where = regionFromAddress(address) ? address : institution
  return item({
    contentid: rowId(source, [title, start, text(row.opar), text(row.insttCode) || text(row.instt_code)]),
    sources: [source],
    title,
    eventstartdate: start,
    eventenddate: end,
    addr1: address || institution,
    addr2: list(row.opar),
    areacode: regionFromAddress(where),
    sigungucode: districtOf(where),
    mapx: text(row.longitude),
    mapy: text(row.latitude),
    tel: text(row.phoneNumber),
    homepage: linkFrom(row.homepageUrl),
    organizer: text(row.mnnstNm) || text(row.auspcInsttNm),
  })
}

const festivalRow = (row: Fields): SourceItem => ({
  ...common('fstvl', row, text(row.fstvlNm), ymd(row.fstvlStartDate), ymd(row.fstvlEndDate)),
  overview: list(row.fstvlCo),
})

function eventRow(row: Fields): SourceItem {
  const booking = text(row.advantkInfo)
  return {
    ...common('event', row, text(row.eventNm), ymd(row.eventStartDate), ymd(row.eventEndDate)),
    overview: list(row.eventCo),
    price: [...new Set([text(row.chrgeInfo), text(row.admfee)])].filter(Boolean).join(' · '),
    playtime: [text(row.eventStartTime), text(row.eventEndTime)].filter(Boolean).join(' ~ '),
    age: text(row.entncAge),
    booking: booking ? [{ name: linkFrom(booking) ? '예매 안내' : booking, url: linkFrom(booking) }] : [],
  }
}

function standard(
  source: string, dataset: string, maxPages: number, normalize: (row: Fields) => SourceItem
): SourceAdapter {
  return {
    async collect() {
      const { rows, truncated } = await collectPages(page => request(source, dataset, page), maxPages)
      const oldest = daysFromNowStr(-KEEP_ENDED_DAYS)
      const byId = new Map<string, SourceItem>()
      // Institutions resubmit rows. The latest reference date wins.
      const ordered = [...rows].sort((a, b) => text(a.referenceDate).localeCompare(text(b.referenceDate)))
      let valid = 0
      for (const row of ordered) {
        const it = normalize(row)
        if (!it.title || !/^\d{8}$/.test(it.eventenddate)) continue
        valid++
        byId.set(it.contentid, it)
      }
      if (rows.length && !valid) throw new Error(`Invalid ${source} records`)
      return { items: [...byId.values()].filter(it => it.eventenddate >= oldest), truncated }
    },
  }
}

const dayNumber = (ymd: string) =>
  Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))) / 86_400_000

/**
 * Institutions register year-round programs without their actual dates. Applied
 * when stored rows are read, so that a link to one is known to be excluded.
 */
export function isYearRound({ eventstartdate, eventenddate }: SourceItem): boolean {
  // An incomplete period cannot establish a year-round program.
  if (!isValidYmd(eventstartdate) || !isValidYmd(eventenddate)) return false
  return dayNumber(eventenddate) - dayNumber(eventstartdate) + 1 > MAX_PERIOD_DAYS
}

export const fstvl = standard('festival standard data', 'tn_pubr_public_cltur_fstvl_api', 5, festivalRow)
export const event = standard('performance standard data', 'tn_pubr_public_pblprfr_event_info_api', 15, eventRow)
