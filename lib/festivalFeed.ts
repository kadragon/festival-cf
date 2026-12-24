import type { SourceStatus } from './snapshot'
import type { FestivalItem, SourceId } from './sources/types'

// Servers can briefly disagree on the list, so ask the reader before restarting again.
const MAX_RESTARTS = 3

interface FirstPage {
  area: string
  items: FestivalItem[]
  /** Identifies the list that the first page was cut from. */
  version: string
}

interface FeedStep {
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

/** The sources with collected events, each once. */
export const creditedSources = (statuses: SourceStatus[]) => shownSources(statuses).filter(it => it.collectedAt)

const eventIds = (it: FestivalItem) => [it.contentid, ...(it.mergedIds ?? [])]

/**
 * Read the list on from its first page. `next` must not run twice at once. When
 * it throws, the next call asks for the same page again.
 */
export function createFestivalFeed({ area, items: first, version: firstVersion }: FirstPage) {
  let page = 2
  let version = firstVersion
  let restarts = 0
  /** IDs of every event received so far, including the duplicates not shown. */
  const shown = new Set(first.flatMap(eventIds))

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
    async next(): Promise<FeedStep> {
      const params = new URLSearchParams({ page: String(page) })
      if (area) params.set('area', area)
      const res = await fetch(`/api/festivals?${params}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as {
        items?: FestivalItem[]; sources?: SourceStatus[]; hasMore?: boolean; version?: string
      }
      const items = (data.items ?? []).filter(isNew)
      const sources = data.sources ?? []
      if (data.version === version) {
        page++
        return { items, sources, hasMore: data.hasMore ?? false, paused: false }
      }
      // A source came or went, so earlier pages may hold events not shown yet.
      // Read them again. The ID check above drops the ones already here.
      version = data.version ?? ''
      page = 1
      const paused = ++restarts > MAX_RESTARTS
      if (paused) restarts = 0
      return { items, sources, hasMore: true, paused }
    },
  }
}
