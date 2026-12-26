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

// A correction can move an event between groups. Share IDs but not page offsets.
export function createFestivalFeeds({ query, items, version }: FirstPage) {
  const shown = new Set(items.flatMap(eventIds))
  return GROUPS.map((_, index) => createFestivalFeed(query, index, version, shown))
}

/** Each group retries the same page after a failed request. */
function createFestivalFeed(query: string, index: number, version: string, shown: Set<string>) {
  let page = 2
  let restarts = 0

  // When a source comes or goes, one event can return under another source's ID,
  // so the merged IDs count as well. Every ID is added to `shown`, because a
  // dropped event can be the only link to its next ID.
  const isNew = (it: FestivalItem) => {
    const ids = eventIds(it)
    const unseen = !ids.some(id => shown.has(id))
    ids.forEach(id => shown.add(id))
    return unseen
  }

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
      const items = (data.items ?? []).filter(isNew)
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
