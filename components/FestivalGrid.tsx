'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { type FestivalItem, type SourceStatus } from '@/lib/tourApi'
import { shortDate, weekendRange } from '@/lib/date'
import { createFestivalFeeds, shownSources } from '@/lib/festivalFeed'
import {
  calendar, DATES, filterParams, GROUPS, groupEvents, groupPage, KINDS, overlaps, type Filters, type schedule,
} from '@/lib/festivals'
import { useToday } from '@/lib/useToday'
import AreaFilter from './AreaFilter'
import FestivalCard from './FestivalCard'
import SourceCredits from './SourceCredits'
import SourceNotice from './SourceNotice'

interface Props {
  filters: Filters
  sections: Pick<ReturnType<typeof schedule>, 'leads' | 'periods'> & {
    pages: ReturnType<typeof groupPage>[]
    today: string
  }
  initialVersion: string
  sources: SourceStatus[]
}

interface Snapshot {
  run: number
  request: number
  changedAt: number
  version: string
  summary?: ReturnType<typeof calendar>
}

interface ListProps extends Props {
  query: string
  today: string
  summary: ReturnType<typeof calendar>
  mixed?: Snapshot
  staleCalendar: boolean
  run: number
  onListChange: (snapshot: Snapshot) => void
}

/**
 * Pressing the chosen region again brings a new first page. The loaded events
 * stay only when every page so far came from that same list. Otherwise they no
 * longer fit, so the list starts again.
 */
export default function FestivalGrid(props: Props) {
  const { sections, initialVersion: version, filters } = props
  const today = useToday(sections.today)
  const query = filterParams(filters).toString()
  const router = useRouter()
  const initialSummary = useMemo(() => calendar(sections.periods, filters, today), [sections, filters, today])
  const sameWeek = weekendRange(today).sunday === weekendRange(sections.today).sunday
  const leads = sameWeek ? sections.leads.filter(it => it.eventenddate >= today) : []
  const [first, setFirst] = useState({ sections, version, query, run: 0 })
  const [latest, setLatest] = useState<Snapshot>()
  const mixed = latest?.run === first.run ? latest : undefined
  const summary = mixed?.summary?.days[0].day === today ? mixed.summary : initialSummary
  // Only the initial snapshot has full periods for regrouping at midnight.
  // A later calendar still knows individual dates inside its original strip.
  const priorDays = mixed?.summary?.days
  const staleCalendar = !!priorDays && priorDays[0].day < today
  const days = staleCalendar
    ? initialSummary.days.map(({ day }) => priorDays.find(entry => entry.day === day) ?? { day })
    : summary.days
  // A late response must not overwrite a newer run or a sibling's newer counts.
  const onListChange = useCallback((snapshot: Snapshot) => {
    setLatest(prev => {
      if (prev?.run === snapshot.run) {
        if (prev.request > snapshot.request) return prev
        // A confirmation advances request order, but does not make the
        // active calendar newer than a change awaiting replay in another group.
        if (prev.version === snapshot.version) return { ...snapshot, changedAt: prev.changedAt }
        if (snapshot.changedAt < prev.changedAt) return prev
      } else if (!snapshot.changedAt || (prev && prev.run > snapshot.run)) return prev
      return snapshot
    })
  }, [])
  if (first.sections !== sections) {
    const same = first.version === version && first.query === query && !mixed
    setFirst({ sections, version, query, run: same ? first.run : first.run + 1 })
  }
  useEffect(() => {
    if (today === sections.today) return
    // Keep the local rollover visible until a sleeping device reconnects.
    function refreshWhenReady() {
      if (!navigator.onLine || document.hidden) return
      cleanup()
      router.refresh()
    }
    function cleanup() {
      window.removeEventListener('online', refreshWhenReady)
      document.removeEventListener('visibilitychange', refreshWhenReady)
    }
    window.addEventListener('online', refreshWhenReady)
    document.addEventListener('visibilitychange', refreshWhenReady)
    refreshWhenReady()
    return cleanup
  }, [today, sections.today, router])

  return (
    <>
      {leads.length > 0 && (
        <div className="wrap">
          <div className="leads">
            {leads.map(item => <FestivalCard key={item.contentid} item={item} today={today} lead />)}
          </div>
        </div>
      )}
      <AreaFilter filters={filters} today={today} days={days} />
      {/* The visible summary remounts with the list. Keep its filter announcement live across runs. */}
      <div role="status" className="sr-only">
        {first.run > 0 && !mixed && today === sections.today && (
          <span key={query}>조건에 맞는 행사 {summary.total}건</span>
        )}
      </div>
      <FestivalList key={`${sections.today}:${first.run}`} {...props} mixed={mixed} staleCalendar={staleCalendar}
        today={today} summary={summary} query={query} run={first.run} onListChange={onListChange} />
    </>
  )
}

// Credits stay with the first collected rows, but any retained page can be incomplete.
function retainedSources(statuses: SourceStatus[]) {
  const cut = new Set(statuses.filter(it => it.truncated).map(it => it.id))
  return shownSources(statuses).map(it => cut.has(it.id) ? { ...it, truncated: true } : it)
}

function FestivalList({
  sections, initialVersion, sources, query, filters, today, summary, mixed, staleCalendar, run, onListChange,
}: ListProps) {
  const [loadedItems, setLoadedItems] = useState<FestivalItem[]>([])
  // The states of the sources on the later pages, in the order they arrived.
  const [laterSources, setLaterSources] = useState<SourceStatus[]>([])
  const firstItems = sections.pages.flatMap(page => page.items)
  const [feeds] = useState(() => createFestivalFeeds({
    query, items: firstItems, version: initialVersion,
  }))

  const groups = groupEvents([...firstItems, ...loadedItems].filter(it => overlaps(it, summary.range)), today)
  const changedDay = sections.today !== today
  const changedWeek = weekendRange(today).sunday !== weekendRange(sections.today).sunday
  const outdated = changedDay && (
    (!filters.day && (filters.date === 'today' || (filters.date !== 'all' && changedWeek))) ||
    (filters.day && filters.day < today) ||
    ((staleCalendar || summary.total > 0) && groups.every(group => !group.length))
  )
  const allSources = retainedSources([...sources, ...laterSources])

  const results = useRef<HTMLDivElement>(null)
  const reloadLink = useRef<HTMLAnchorElement>(null)
  const sequence = useRef(0)
  const changedAt = useRef<number[]>([])
  const version = mixed?.version ?? initialVersion
  async function nextPage(index: number, expected?: string) {
    const feed = feeds[index]
    const request = ++sequence.current
    const previous = expected ?? feed.version
    const step = await feed.next(previous)
    if (!step.retryVersion && (step.summary || feed.version !== previous)) {
      if (feed.version !== previous) changedAt.current[index] = ++sequence.current
      onListChange({ run, request, changedAt: changedAt.current[index] ?? 0, version: feed.version, summary: step.summary })
    }
    if (step.items.length) setLoadedItems(prev => [...prev, ...step.items])
    setLaterSources(prev => retainedSources([...prev, ...step.sources]))
    return step
  }

  return (
    <div ref={results} className="wrap results">
      <SourceNotice sources={allSources} />
      {outdated ? (
        <div role="status" className="py-16 text-center">
          <p className="mb-4">날짜가 바뀌었습니다. 목록을 새로 받아 주세요.</p>
          <a className="text-vermilion underline" href={`/?${query}`}>새 목록 받기</a>
        </div>
      ) : (
        <>
          {mixed && !staleCalendar && (
            <p role="status" className="mb-4 text-sm text-ink-soft">
              목록이 바뀌었습니다. 기존 행사는 유지하고 행사 수는 새 목록 기준으로 표시합니다.{' '}
              <a ref={reloadLink} className="text-vermilion underline" href={`/?${query}`}>새 목록 받기</a>
            </p>
          )}
          <p className="summary" role="status">
            <b>{filters.day ? shortDate(filters.day) : DATES[filters.date]}</b> · {filters.area || '전국'} · {' '}
            {filters.kind === 'all' ? '축제와 공연' : KINDS[filters.kind]} {!staleCalendar && <b>{summary.total}건</b>}
          </p>
          {groups.map((items, index) => {
            const count = summary.counts[index]
            const restart = count > 0 && feeds[index].version !== version ? version : undefined
            if (!items.length && (!count || changedDay)) return null
            return (
              <EventGroup key={GROUPS[index]} title={GROUPS[index]} items={items} today={today}
                count={staleCalendar ? undefined : count} initialHasMore={sections.pages[index].hasMore}
                changedDay={changedDay} restart={restart}
                results={results} reloadLink={reloadLink} next={expected => nextPage(index, expected)} />
            )
          })}
          {changedDay && (staleCalendar || summary.counts.some((count, index) => count > groups[index].length)) && (
            <p role="status" className="mb-4 text-center">
              날짜가 바뀌었습니다. <a className="text-vermilion underline" href={`/?${query}`}>새 목록 받기</a>
            </p>
          )}
          {!summary.total && groups.every(group => !group.length) && (
            <div className="py-16 text-center">
              <h2>조건에 맞는 행사가 없습니다</h2>
              <p className="my-4">날짜나 지역을 넓혀 보세요.</p>
              <a className="chip" href="/?date=all">전국 전체 일정 보기</a>
            </div>
          )}
        </>
      )}
      <SourceCredits sources={allSources} />
    </div>
  )
}

interface GroupProps {
  title: string
  items: FestivalItem[]
  today: string
  count?: number
  initialHasMore: boolean
  changedDay: boolean
  restart?: string
  results: React.RefObject<HTMLDivElement | null>
  reloadLink: React.RefObject<HTMLAnchorElement | null>
  next: ReturnType<typeof createFestivalFeeds>[number]['next']
}

function EventGroup({
  title, items, today, count, initialHasMore, changedDay, restart, results, reloadLink, next,
}: GroupProps) {
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const focusId = useRef<string | null>(null)

  // A split performance can add its first new row to a different group.
  useLayoutEffect(() => {
    if (!focusId.current || !results.current) return
    const href = `/festivals/${focusId.current}`
    const added = [...results.current.querySelectorAll('a')].find(link => link.getAttribute('href') === href)
    added?.focus()
    focusId.current = null
  }, [items, results])

  async function loadMore(button: HTMLButtonElement) {
    if (loading) return
    setLoading(true)
    try {
      let step = await next(restart)
      // A version restart may replay pages the reader has already seen.
      while (!step.items.length && step.hasMore && !step.paused && button.isConnected) {
        step = await next(step.retryVersion)
      }
      if (document.activeElement === button) {
        if (step.items.length) focusId.current = step.items[0].contentid
        else if (!step.hasMore) {
          const last = list.current?.querySelector<HTMLAnchorElement>('a:last-child')
          const target = last ?? reloadLink.current
          target?.focus()
        }
      }
      setHasMore(step.hasMore)
      setFailed(step.paused)
    } catch (err) {
      setFailed(true)
      console.warn('[FestivalGrid] loadMore failed:', err)
    } finally {
      setLoading(false)
    }
  }

  const canLoad = !changedDay && (hasMore || !!restart || loading || failed)
  if (!items.length && !canLoad) return null
  return (
    <section>
      <div className="group-title">
        <h2>{title}</h2>{count !== undefined && <span>{count}건</span>}
      </div>
      <div ref={list} className="event-list">
        {items.map(item => <FestivalCard key={item.contentid} item={item} today={today} />)}
      </div>
      {canLoad && (
        <div className="mt-4 text-center" role={failed ? 'alert' : undefined}>
          {failed && <p className="mb-2">행사 목록을 더 불러오지 못했습니다.</p>}
          <button className="chip" onClick={event => loadMore(event.currentTarget)}
            aria-disabled={loading} aria-label={`${title} ${failed ? '다시 시도하기' : '더 보기'}`}>
            {loading ? '불러오는 중…' : failed ? '다시 시도하기' : '더 보기'}
          </button>
        </div>
      )}
    </section>
  )
}
