import { GROUPS } from './festivals'
import type { SourceStatus } from './snapshot'
import type { FestivalItem, SourceId } from './sources/types'
import type { FestivalListPage } from './tourApi'

// Servers can briefly disagree on the list, so ask the reader before restarting again.
const MAX_RESTARTS = 3

interface FirstPage {
  query: string
  items: FestivalItem[]
  /** Identifies the list that the first page was cut from. */
  version: string
}

interface FeedStep {
  summary?: FestivalListPage['summary']
  retryVersion?: string
  /** Events not shown before. */
  items: FestivalItem[]
  /** The state of every source when this page was read. */
  sources: SourceStatus[]
  hasMore: boolean
  /** The list keeps changing, so the reader decides whether to go on. */
  paused: boolean
}

/**
 * One status per source, from statuses in the order they arrived. The first one
 * with collected events wins, because those events stay on the page. Until then
 * the latest one counts.
 */
export function shownSources(statuses: SourceStatus[]): SourceStatus[] {
  const shown = new Map<SourceId, SourceStatus>()
  for (const it of statuses) if (!shown.get(it.id)?.collectedAt) shown.set(it.id, it)
  return [...shown.values()]
}

const eventIds = (it: FestivalItem) => [it.contentid, ...(it.mergedIds ?? [])]

interface ShownEvent {
  contentid: string
  version?: string
  match: FestivalItem
}

// A correction can move an event between groups. Share IDs but not page offsets.
export function createFestivalFeeds({ query, items, version }: FirstPage) {
  const shown = new Map<string, ShownEvent>()
  function remember(item: FestivalItem, version?: string) {
    const entry = { contentid: item.contentid, version, match: item }
    for (const id of eventIds(item)) shown.set(id, entry)
    return item
  }
  for (const item of items) remember(item)

  function additions(rows: FestivalItem[], version?: string) {
    const added: FestivalItem[] = []
    for (const row of rows) {
      const ids = eventIds(row)
      const matches = ids.map(id => shown.get(id))
      const seen = matches.find((entry, index) => entry?.contentid === ids[index]) ?? matches.find(Boolean)
      if (!seen) {
        added.push(remember(row, version))
        continue
      }
      // Two separate rows in one snapshot prove a former match has split.
      // Keep the displayed ID and release the other row in either arrival order.
      if (version && seen.version === version && seen.match.contentid !== row.contentid) {
        if (!ids.includes(seen.contentid)) {
          added.push(remember(row, version))
          continue
        }
        added.push(remember(seen.match, version))
      }
      // Learn aliases even from skipped rows, without replacing a displayed ID.
      for (const id of ids) if (shown.get(id)?.contentid !== id) shown.set(id, seen)
      seen.version = version
      seen.match = row
    }
    return added
  }

  return GROUPS.map((_, index) => createFestivalFeed(query, index, version, additions))
}

/** Each group retries the same page after a failed request. */
function createFestivalFeed(
  query: string, index: number, version: string, additions: (rows: FestivalItem[], version?: string) => FestivalItem[],
) {
  let page = 2
  let restarts = 0

  return {
    /** Identifies the list that the latest page was cut from. */
    get version() { return version },
    async next(expected = version): Promise<FeedStep> {
      // A sibling saw another snapshot. Start at its first page, but only
      // advance this group's cursor after a successful response.
      const restarting = expected !== version
      const requested = restarting ? 1 : page
      const params = new URLSearchParams({ page: String(requested), group: String(index) })
      new URLSearchParams(query).forEach((value, key) => params.set(key, value))
      const res = await fetch(`/api/festivals?${params}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as Partial<FestivalListPage>
      const items = additions(data.items ?? [], data.version)
      const result = { items, sources: data.sources ?? [], summary: data.summary }
      // A sibling restart already read page one. Follow a different snapshot
      // when it offers more rows, but don't withdraw a group on a stale reply.
      if (data.version === expected || (restarting && (items.length || data.hasMore))) {
        version = data.version ?? ''
        page = requested + 1
        return { ...result, hasMore: data.hasMore ?? false, paused: false }
      }
      // A source came or went, so earlier pages may hold events not shown yet.
      // Read them again. The ID check above drops the ones already here.
      const paused = ++restarts > MAX_RESTARTS
      if (paused) restarts = 0
      if (restarting) return { ...result, hasMore: true, paused, retryVersion: expected }
      version = data.version ?? ''
      page = 1
      return { ...result, hasMore: true, paused }
    },
  }
}
