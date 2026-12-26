'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { type FestivalItem, type SourceStatus } from '@/lib/tourApi'
import { shortDate, weekendRange } from '@/lib/date'
import { createFestivalFeed, shownSources } from '@/lib/festivalFeed'
import {
  calendar, DATES, filterParams, GROUPS, groupEvents, KINDS, overlaps, type Filters, type schedule,
} from '@/lib/festivals'
import { useToday } from '@/lib/useToday'
import AreaFilter from './AreaFilter'
import FestivalCard from './FestivalCard'
import CardSkeleton from './CardSkeleton'
import SourceCredits from './SourceCredits'
import SourceNotice from './SourceNotice'

interface Props {
  filters: Filters
  sections: Pick<ReturnType<typeof schedule>, 'leads' | 'periods'> & {
    items: FestivalItem[]
    today: string
    hasMore: boolean
  }
  initialVersion: string
  sources: SourceStatus[]
}

interface ListProps extends Props {
  query: string
  today: string
  summary: ReturnType<typeof calendar>
  mixed: boolean
  run: number
  onListChange: (run: number) => void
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
  const summary = useMemo(() => calendar(sections.periods, filters, today), [sections, filters, today])
  const sameWeek = weekendRange(today).sunday === weekendRange(sections.today).sunday
  const leads = sameWeek ? sections.leads.filter(it => it.eventenddate >= today) : []
  const [first, setFirst] = useState({ sections, version, query, run: 0 })
  // The latest run that read pages of more than one list.
  const [mixedRun, setMixedRun] = useState(-1)
  // An answer to an earlier run can arrive late and must not replace a later one.
  const onListChange = useCallback((run: number) => setMixedRun((latest) => Math.max(latest, run)), [])
  if (first.sections !== sections) {
    const same = first.version === version && first.query === query && mixedRun !== first.run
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
      <AreaFilter filters={filters} today={today} days={summary.days} />
      <FestivalList key={`${sections.today}:${first.run}`} {...props} mixed={mixedRun === first.run}
        today={today} summary={summary} query={query} run={first.run} onListChange={onListChange} />
    </>
  )
}

function FestivalList({
  sections, initialVersion, sources, query, filters, today, summary, mixed, run, onListChange,
}: ListProps) {
  const [loadedItems, setLoadedItems] = useState<FestivalItem[]>([])
  // The states of the sources on the later pages, in the order they arrived.
  const [laterSources, setLaterSources] = useState<SourceStatus[]>([])
  const [hasMore, setHasMore] = useState(sections.hasMore)
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [feed] = useState(() => createFestivalFeed({
    query, items: sections.items, version: initialVersion,
  }))
  const sentinelRef = useRef<HTMLDivElement>(null)

  const loadMore = useCallback(async () => {
    if (loading || !hasMore) return
    setLoadFailed(false)
    setLoading(true)
    try {
      const step = await feed.next()
      if (feed.version !== initialVersion) onListChange(run)
      if (step.items.length) setLoadedItems((prev) => [...prev, ...step.items])
      setLaterSources((prev) => [...prev, ...step.sources])
      setHasMore(step.hasMore)
      setLoadFailed(step.paused)
    } catch (err) {
      setLoadFailed(true)
      console.warn('[FestivalGrid] loadMore failed:', err)
    } finally {
      setLoading(false)
    }
  }, [loading, hasMore, feed, initialVersion, run, onListChange])

  const groups = groupEvents([...sections.items, ...loadedItems].filter(it => overlaps(it, summary.range)), today)
  const changedDay = sections.today !== today
  const changedWeek = weekendRange(today).sunday !== weekendRange(sections.today).sunday
  const outdated = changedDay && (
    (!filters.day && (filters.date === 'today' || (filters.date !== 'all' && changedWeek))) ||
    (filters.day && filters.day < today) ||
    (summary.total > 0 && groups.every(group => !group.length))
  )
  const allSources = shownSources([...sources, ...laterSources])

  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore()
      },
      { rootMargin: '200px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [loadMore, loadFailed, outdated])

  return (
    <div className="wrap results">
      <SourceNotice sources={allSources} />
      {outdated ? (
        <div role="status" className="py-16 text-center">
          <p className="mb-4">날짜가 바뀌었습니다. 목록을 새로 받아 주세요.</p>
          <a className="text-vermilion underline" href={`/?${query}`}>새 목록 받기</a>
        </div>
      ) : (
        <>
          {mixed && (
            <p role="status" className="mb-4 text-sm text-ink-soft">
              목록이 바뀌었습니다. 행사 수는 처음 불러온 시점 기준입니다.{' '}
              <a className="text-vermilion underline" href={`/?${query}`}>새 목록 받기</a>
            </p>
          )}
          <p className="summary" role="status">
            <b>{filters.day ? shortDate(filters.day) : DATES[filters.date]}</b> · {filters.area || '전국'} · {' '}
            {filters.kind === 'all' ? '축제와 공연' : KINDS[filters.kind]} <b>{summary.total}건</b>
          </p>
          {groups.map((items, index) => items.length > 0 && (
            <section key={GROUPS[index]}>
              <div className="group-title">
                <h2>{GROUPS[index]}</h2><span>{summary.counts[index]}건</span>
              </div>
              <div className="event-list">
                {items.map(item => <FestivalCard key={item.contentid} item={item} today={today} />)}
              </div>
            </section>
          ))}
          {!summary.total && (
            <div className="py-16 text-center">
              <h2>조건에 맞는 행사가 없습니다</h2>
              <p className="my-4">날짜나 지역을 넓혀 보세요.</p>
              <a className="chip" href="/?date=all">전국 전체 일정 보기</a>
            </div>
          )}
          {loading && <CardSkeleton />}
          {loadFailed ? (
            <div role="alert" className="py-16 text-center">
              <p className="mb-4">행사 목록을 더 불러오지 못했습니다.</p>
              <button type="button" className="text-vermilion underline" onClick={loadMore}>
                다시 시도하기
              </button>
            </div>
          ) : hasMore && (
            <div ref={sentinelRef} className="text-center">
              <button className="chip" onClick={loadMore} disabled={loading}>더 보기</button>
            </div>
          )}
        </>
      )}
      <SourceCredits sources={allSources} />
    </div>
  )
}
