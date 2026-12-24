export const SOURCES = {
  tour: { name: '한국관광공사 한국관광콘텐츠랩', kind: 'festival' },
  fstvl: { name: '전국문화축제표준데이터', kind: 'festival' },
  kcisa: { name: '한국문화정보원 문화포털', kind: 'festival' },
  kopis: { name: '(재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)', kind: 'performance' },
  event: { name: '전국공연행사정보표준데이터', kind: 'performance' },
} as const

export type SourceId = keyof typeof SOURCES
export type EventKind = 'festival' | 'performance'

/** Merge priority: the first source listing an event supplies its ID and fields. */
export const SOURCE_IDS = Object.keys(SOURCES) as SourceId[]

export interface FestivalItem {
  addr1: string
  addr2: string
  /** Region label from AREA_CODES, or '' when the source gives no usable address. */
  areacode: string
  contentid: string
  eventstartdate: string
  eventenddate: string
  firstimage: string
  mapx: string
  mapy: string
  /** District name (시·군·구), used to confirm duplicates. */
  sigungucode: string
  tel: string
  title: string
  /** Every source that lists this event. The first one owns contentid. */
  sources: SourceId[]
  /** IDs of the duplicates merged into this event. */
  mergedIds?: string[]
  kind: EventKind
  /** The image licence does not allow cropping or an overlay. */
  imageWhole: boolean
}

export interface FestivalDetail extends FestivalItem {
  overview: string
  homepage: string
  price: string
  playtime: string
  age: string
  organizer: string
  booking: { name: string; url: string }[]
}

/** Standard data has no detail operation, so its list rows already carry the detail. */
export type SourceItem = FestivalItem & Partial<FestivalDetail>

/** Marks a source that has no credential, as opposed to one that failed. */
export class NotConfiguredError extends Error {}

export interface CollectResult {
  items: SourceItem[]
  /** True when the page limit stopped the collection before the last page. */
  truncated: boolean
}

export interface SourceAdapter {
  /** Collect every current and upcoming event. Throws on any upstream failure. */
  collect(): Promise<CollectResult>
  /** Live detail by the source's own ID. Omitted when list rows are complete. */
  detail?(nativeId: string): Promise<FestivalDetail | null>
}

export function item(fields: Partial<SourceItem> & Pick<SourceItem, 'contentid' | 'title' | 'sources'>): SourceItem {
  return {
    addr1: '', addr2: '', areacode: '', eventstartdate: '', eventenddate: '', firstimage: '',
    mapx: '', mapy: '', sigungucode: '', tel: '',
    kind: SOURCES[fields.sources[0]].kind, imageWhole: false, ...fields,
  }
}

export function toDetail(source: SourceItem): FestivalDetail {
  return {
    overview: '', homepage: '', price: '', playtime: '', age: '', organizer: '', booking: [], ...source,
  }
}

/** The first 시·군·구 name in an address that starts with its region. */
export function districtOf(address: string): string {
  return address.split(/\s+/).slice(1).find(part => /[시군구]$/.test(part)) ?? ''
}
