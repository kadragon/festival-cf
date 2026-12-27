import { AREA_CODES } from './areaCodes'
import { SOURCE_IDS, type FestivalItem, type SourceId } from './sources/types'

function compact(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

const TRAILING_TAG = /\[([^\]]*)\]\s*$/
const trailingTag = (title: string) => title.normalize('NFKC').match(TRAILING_TAG)?.[1] ?? ''

/** Drop the year and the edition, on which sources disagree. */
const withoutNumbers = (text: string) => text
  .replace(/제?\s*\d+\s*회/g, '')
  .replace(/(?<!\d)20\d{2}(?!\d)\s*년?/g, '')

// Sources also disagree on a trailing [tag]. Dropping all of these is safe because a
// match also needs the same dates and place, and no conflicting edition or tag.
const titleKey = (title: string) => compact(withoutNumbers(title.normalize('NFKC').replace(TRAILING_TAG, '')))

// KOPIS also tags the theatre district. 광주 and 전남 share one region label.
const REGION_TAGS = new Set([
  ...AREA_CODES.map(({ name }) => name), '광주', '전남', '대학로',
  '충청북', '충청남', '전라북', '전라남', '경상북', '경상남',
])
// Only whole names such as 서울특별시 or 충청북도. 서울14시 is a show time.
const isRegion = (word: string) => REGION_TAGS.has(word.replace(/(특별시|광역시|특별자치시|특별자치도|시|도)$/, ''))
// 수원 for 수원시, but not 남 for 남구, which can mean something else.
const isDistrict = (word: string, district: string) =>
  word === district || (word.length > 1 && word === district.slice(0, -1))

/** The trailing tag without the words that name a region or one of the districts. */
function showTag(title: string, districts: string[]): string {
  return withoutNumbers(trailingTag(title)).split(/[^\p{L}\p{N}]+/u).map(compact)
    .filter(word => !isRegion(word) && !districts.some(it => isDistrict(word, it)))
    .join('')
}

/** Two different tags, as in the [오전] and the [오후] show or in [1회] and [2회]. */
function tagsConflict(a: string, b: string, districts: string[]): boolean {
  // The title can hold the edition of the event as well, so compare the tags alone.
  if (editionsConflict(trailingTag(a), trailingTag(b))) return true
  const [x, y] = [showTag(a, districts), showTag(b, districts)]
  return x !== '' && y !== '' && x !== y
}

const edition = (title: string) => title.normalize('NFKC').match(/(\d+)\s*회/)?.[1]

/** Two different edition numbers, as in the third and the twelfth concert. */
function editionsConflict(a: string, b: string): boolean {
  const [x, y] = [edition(a), edition(b)]
  return x !== undefined && y !== undefined && x !== y
}

function venuesAgree(a: string, b: string): boolean {
  const [x, y] = [compact(a), compact(b)]
  return x.length >= 2 && y.length >= 2 && (x.includes(y) || y.includes(x))
}

// The same show often plays several halls of one city on the same dates, so a
// performance needs a matching venue. A festival is confirmed by its district.
function samePlace(a: FestivalItem, b: FestivalItem): boolean {
  // A generic hall name can match venues in two different cities.
  if (a.sigungucode && b.sigungucode && a.sigungucode !== b.sigungucode) return false
  if (venuesAgree(a.addr2, b.addr2)) return true
  const festivals = a.kind === 'festival' && b.kind === 'festival'
  return festivals && Boolean(a.sigungucode) && a.sigungucode === b.sigungucode
}

// Standard data has no IDs of its own, and institutions submit one event twice.
const WITHOUT_IDS: SourceId[] = ['fstvl', 'event']

interface Group {
  event: FestivalItem
  /** Every merged title, because the kept one may lack the edition or the tag. */
  titles: string[]
}

function mayMerge({ event: a, titles }: Group, b: FestivalItem): boolean {
  const source = b.sources[0]
  if (a.sources.includes(source) && !WITHOUT_IDS.includes(source)) return false
  const districts = [a.sigungucode, b.sigungucode]
  return samePlace(a, b) &&
    !titles.some(title => editionsConflict(title, b.title) || tagsConflict(title, b.title, districts))
}

const FILLABLE = ['addr1', 'addr2', 'sigungucode', 'tel'] as const

function absorb(into: FestivalItem, from: FestivalItem): FestivalItem {
  const merged = {
    ...into,
    sources: [...new Set([...into.sources, ...from.sources])],
    mergedIds: [...(into.mergedIds ?? []), from.contentid],
  }
  for (const field of FILLABLE) merged[field] = into[field] || from[field]
  if (!into.firstimage) Object.assign(merged, { firstimage: from.firstimage, imageWhole: from.imageWhole })
  if (!into.mapx || !into.mapy) Object.assign(merged, { mapx: from.mapx, mapy: from.mapy })
  return merged
}

/**
 * Merge events listed more than once. A pair must share the title, region, both
 * dates and the place. Rows of a source with its own IDs are never merged with
 * each other, because that source already told them apart.
 */
export function mergeEvents(items: FestivalItem[]): FestivalItem[] {
  const rank = (it: FestivalItem) => SOURCE_IDS.indexOf(it.sources[0])
  const groups = new Map<string, Group[]>()
  const seen = new Set<string>()
  for (const it of [...items].sort((a, b) => rank(a) - rank(b))) {
    if (seen.has(it.contentid)) continue
    seen.add(it.contentid)
    const title = titleKey(it.title)
    const key = title && it.areacode
      ? [title, it.areacode, it.eventstartdate, it.eventenddate].join('|')
      : it.contentid
    const group = groups.get(key) ?? []
    const at = group.findIndex(other => mayMerge(other, it))
    if (at < 0) group.push({ event: it, titles: [it.title] })
    else group[at] = { event: absorb(group[at].event, it), titles: [...group[at].titles, it.title] }
    groups.set(key, group)
  }
  return [...groups.values()].flat().map(group => group.event)
}
