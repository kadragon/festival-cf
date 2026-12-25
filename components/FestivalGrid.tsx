'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { type FestivalItem, type SourceStatus } from '@/lib/tourApi'
import { formatMonthDay } from '@/lib/date'
import { createFestivalFeed, shownSources } from '@/lib/festivalFeed'
import { sectionsOn, stillOpen, type FestivalSections } from '@/lib/festivals'
import { useToday } from '@/lib/useToday'
import { cn } from '@/lib/cn'
import FestivalCard from './FestivalCard'
import CardSkeleton from './CardSkeleton'
import SourceCredits from './SourceCredits'
import SourceNotice from './SourceNotice'

interface Props {
  sections: FestivalSections
  initialHasMore: boolean
  /** Identifies the list that the first page was cut from. */
  initialVersion: string
  /** The state of every source on the first page. */
  sources: SourceStatus[]
  area: string
}

const GRID = 'grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'

const TONES = {
  ongoing: { rule: 'border-b-2 border-ink', dot: 'animate-pulse rounded-full bg-vermilion', text: 'text-vermilion' },
  weekend: { rule: 'border-b-2 border-ink', dot: 'rounded-full bg-ink', text: 'text-ink' },
  upcoming: { rule: 'border-b-2 border-ink', dot: 'rounded-full bg-cheong', text: 'text-cheong' },
  more: { rule: 'border-b border-line', dot: null, text: 'text-ink-soft' },
}

interface CardSectionProps {
  tone: keyof typeof TONES
  title: string
  /** English label at the end of the heading. */
  label?: string
  items: FestivalItem[]
  today: string
  /** Shown instead of the number of cards. */
  count?: number
  intro?: ReactNode
  /** Shown instead of the cards. Without it, a section that has no cards is left out. */
  empty?: ReactNode
}

function CardSection({ tone, title, label, items, today, count = items.length, intro, empty }: CardSectionProps) {
  if (!items.length && !empty) return null
  const { rule, dot, text } = TONES[tone]
  return (
    <section>
      <div className={cn('mb-6 flex items-baseline gap-3', rule, 'pb-2')}>
        {dot && <span className={cn('h-2 w-2', dot)} />}
        <h2 className={cn('font-mono text-xs font-bold uppercase tracking-[0.18em]', text)}>{title}</h2>
        <span className="font-mono text-xs text-ink-soft">{count}건</span>
        {label && (
          <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.2em] text-ink-soft">{label}</span>
        )}
      </div>
      {intro}
      {items.length > 0 ? (
        <div className={GRID}>
          {items.map((item) => (
            <FestivalCard key={item.contentid} item={item} today={today} />
          ))}
        </div>
      ) : empty}
    </section>
  )
}

interface ListProps extends Props {
  weekendOnly: boolean
  onWeekendToggle: () => void
  /** Counts the grids shown for this region. */
  run: number
  /** Called when a page of this run came from another list than the first page. */
  onListChange: (run: number) => void
}

/**
 * Pressing the chosen region again brings a new first page. The loaded events
 * stay only when every page so far came from that same list. Otherwise they no
 * longer fit, so the list starts again.
 */
export default function FestivalGrid(props: Props) {
  const [weekendOnly, setWeekendOnly] = useState(false)
  const { sections, initialVersion: version } = props
  const [first, setFirst] = useState({ sections, version, run: 0 })
  // The latest run that read pages of more than one list.
  const [mixedRun, setMixedRun] = useState(-1)
  // An answer to an earlier run can arrive late and must not replace a later one.
  const onListChange = useCallback((run: number) => setMixedRun((latest) => Math.max(latest, run)), [])
  if (first.sections !== sections) {
    const same = first.version === version && mixedRun !== first.run
    setFirst({ sections, version, run: same ? first.run : first.run + 1 })
  }
  return (
    <FestivalList
      key={first.run}
      {...props}
      weekendOnly={weekendOnly}
      onWeekendToggle={() => setWeekendOnly((v) => !v)}
      run={first.run}
      onListChange={onListChange}
    />
  )
}

function FestivalList({
  sections,
  initialHasMore,
  initialVersion,
  sources,
  area,
  weekendOnly,
  onWeekendToggle,
  run,
  onListChange,
}: ListProps) {
  const today = useToday(sections.today)
  const {
    ongoing, thisWeekend, upcoming, weekend, weekendVisitItems, weekendVisitCount,
  } = useMemo(() => sectionsOn(sections, today), [sections, today])
  const [loadedItems, setLoadedItems] = useState<FestivalItem[]>([])
  // The states of the sources on the later pages, in the order they arrived.
  const [laterSources, setLaterSources] = useState<SourceStatus[]>([])
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [feed] = useState(() => createFestivalFeed({
    area, items: [...sections.ongoing, ...sections.thisWeekend, ...sections.upcoming], version: initialVersion,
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
  }, [loadMore, weekendOnly])

  const extraItems = stillOpen(loadedItems, today)
  // The page holds no events of a later weekend, and on Sunday those it holds may all have ended.
  const visitsOutdated = weekend.sunday !== sections.weekend.sunday ||
    (weekendVisitCount > 0 && weekendVisitItems.length === 0)
  const allSources = shownSources([...sources, ...laterSources])
  // The weekend list holds only the first page load, so a source that arrived later still needs a reload there.
  const notice = <SourceNotice sources={weekendOnly ? sources : allSources} />
  const credits = <SourceCredits sources={allSources} />

  if (
    !(weekendOnly && visitsOutdated) &&
    ongoing.length === 0 &&
    thisWeekend.length === 0 &&
    upcoming.length === 0 &&
    weekendVisitItems.length === 0 &&
    extraItems.length === 0 &&
    !hasMore &&
    !loading
  ) {
    return (
      <div>
        {notice}
        <div className="rule-double border-x-0 border-b-0 py-24 text-center">
          <p className="mb-3 font-display text-4xl text-ink/15">휴간</p>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
            해당 지역 행사 소식이 없습니다
          </p>
        </div>
        {credits}
      </div>
    )
  }

  return (
    <>
      {notice}
      <div className="space-y-14">
        <div>
          <button
            type="button"
            aria-pressed={weekendOnly}
            onClick={onWeekendToggle}
            className={`border-2 px-3.5 py-1 font-mono text-[12px] font-bold tracking-wide transition-all duration-200 ${
              weekendOnly
                ? 'border-ink bg-ink text-paper shadow-[2px_2px_0_var(--color-vermilion)]'
                : 'border-ink/20 bg-card text-ink-soft hover:border-ink hover:text-ink'
            }`}
          >
            이번 주말 방문 {formatMonthDay(weekend.saturday)}(토)–{formatMonthDay(weekend.sunday)}(일)
          </button>
        </div>

        {weekendOnly && visitsOutdated ? (
          <div role="status" className="py-16 text-center">
            <p className="mb-4 font-serif text-lg">날짜가 바뀌었습니다. 이번 주말 행사를 보려면 목록을 새로 받아 주세요.</p>
            <a className="text-vermilion underline" href={area ? `/?area=${encodeURIComponent(area)}` : '/'}>
              새 목록 받기
            </a>
          </div>
        ) : weekendOnly ? (
          <CardSection
            today={today}
            tone="weekend"
            title="이번 주말 방문 가능"
            items={weekendVisitItems}
            count={weekendVisitCount}
            intro={
              <p className="mb-6 font-serif text-sm leading-relaxed text-ink-soft">
                {weekendVisitCount > weekendVisitItems.length &&
                  `전체 ${weekendVisitCount}건 가운데 ${weekendVisitItems.length}건을 보여 드립니다. 지역을 고르면 더 자세히 볼 수 있습니다. `}
                운영 여부와 시간은 주최 측 공지를 꼭 확인하세요.
              </p>
            }
            empty={
              <p className="py-12 text-center font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
                이번 주말에 열리는 축제를 찾지 못했습니다
              </p>
            }
          />
        ) : (
          <>
            <CardSection tone="ongoing" title="지금 진행중" label="Now Open" items={ongoing} today={today} />
            <CardSection tone="weekend" title="이번 주말 시작" label="This Weekend" items={thisWeekend} today={today} />
            <CardSection tone="upcoming" title="다가오는 축제" label="Coming Soon" items={upcoming} today={today} />
            <CardSection tone="more" title="더 많은 소식" label="More" items={extraItems} today={today} />

            {loading && (
              <div className={GRID}>
                {Array.from({ length: 4 }).map((_, i) => (
                  <CardSkeleton key={i} />
                ))}
              </div>
            )}
            {loadFailed ? (
              <div role="alert" className="py-16 text-center">
                <p className="mb-4 font-serif text-lg">행사 목록을 더 불러오지 못했습니다.</p>
                <button type="button" className="text-vermilion underline" onClick={loadMore}>
                  다시 시도하기
                </button>
              </div>
            ) : (
              <div ref={sentinelRef} className="h-4" />
            )}
          </>
        )}
        {credits}
      </div>
    </>
  )
}
