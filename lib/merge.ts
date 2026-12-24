import { SOURCE_IDS, type FestivalItem, type SourceId } from './sources/types'

function compact(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

// Sources disagree on the year, the edition and a trailing [region] tag. Dropping
// them is safe because a match also needs the same dates and place.
function titleKey(title: string): string {
  return compact(title.normalize('NFKC')
    .replace(/\[[^\]]*\]\s*$/, '')
    .replace(/제?\s*\d+\s*회/g, '')
    .replace(/(?<!\d)20\d{2}(?!\d)\s*년?/g, ''))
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
  if (venuesAgree(a.addr2, b.addr2)) return true
  const festivals = a.kind === 'festival' && b.kind === 'festival'
  return festivals && Boolean(a.sigungucode) && a.sigungucode === b.sigungucode
}

// Standard data has no IDs of its own, and institutions submit one event twice.
const WITHOUT_IDS: SourceId[] = ['fstvl', 'event']

interface Group {
  event: FestivalItem
  /** Every merged title, because the kept one may lack the edition. */
  titles: string[]
}

function mayMerge({ event: a, titles }: Group, b: FestivalItem): boolean {
  const source = b.sources[0]
  if (a.sources.includes(source) && !WITHOUT_IDS.includes(source)) return false
  return !titles.some(title => editionsConflict(title, b.title)) && samePlace(a, b)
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
