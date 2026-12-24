'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { type FestivalItem } from '@/lib/tourApi'
import { formatMonthDay } from '@/lib/date'
import FestivalCard from './FestivalCard'
import CardSkeleton from './CardSkeleton'

interface Props {
  ongoingItems: FestivalItem[]
  thisWeekendItems: FestivalItem[]
  weekendVisitItems: FestivalItem[]
  /** Every event open this weekend, including those beyond weekendVisitItems. */
  weekendVisitCount: number
  upcomingItems: FestivalItem[]
  initialHasMore: boolean
  /** Identifies the list that the first page was cut from. */
  initialVersion: string
  area: string
  weekend: { saturday: string; sunday: string }
}

// Servers can briefly disagree on the list, so do not restart forever.
const MAX_RESTARTS = 3

const GRID = 'grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'

export default function FestivalGrid({
  ongoingItems,
  thisWeekendItems,
  weekendVisitItems,
  weekendVisitCount,
  upcomingItems,
  initialHasMore,
  initialVersion,
  area,
  weekend,
}: Props) {
  const [extraItems, setExtraItems] = useState<FestivalItem[]>([])
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [weekendOnly, setWeekendOnly] = useState(false)
  const pageRef = useRef(2)
  const versionRef = useRef(initialVersion)
  const restartsRef = useRef(0)
  const sentinelRef = useRef<HTMLDivElement>(null)

  const initialIds = useRef(
    new Set(
      [...ongoingItems, ...thisWeekendItems, ...upcomingItems].map((it) => it.contentid)
    )
  )

  const loadMore = useCallback(async () => {
    if (loading || !hasMore) return
    setLoadFailed(false)
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(pageRef.current) })
      if (area) params.set('area', area)
      const res = await fetch(`/api/festivals?${params}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as { items?: FestivalItem[]; hasMore?: boolean; version?: string }
      const newItems = data.items ?? []
      if (newItems.length) {
        setExtraItems((prev) => {
          const seen = new Set([
            ...prev.map((it) => it.contentid),
            ...initialIds.current,
          ])
          return [...prev, ...newItems.filter((it) => !seen.has(it.contentid))]
        })
      }
      if (data.version !== versionRef.current && restartsRef.current < MAX_RESTARTS) {
        // A source came or went, so earlier pages may hold events not shown yet.
        // Read them again. The ID check above drops the ones already here.
        versionRef.current = data.version ?? ''
        restartsRef.current++
        pageRef.current = 1
        setHasMore(true)
        return
      }
      pageRef.current++
      setHasMore(data.hasMore ?? false)
    } catch (err) {
      setLoadFailed(true)
      console.warn('[FestivalGrid] loadMore failed:', err)
    } finally {
      setLoading(false)
    }
  }, [loading, hasMore, area])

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

  if (
    ongoingItems.length === 0 &&
    thisWeekendItems.length === 0 &&
    upcomingItems.length === 0 &&
    weekendVisitItems.length === 0 &&
    extraItems.length === 0 &&
    !hasMore &&
    !loading
  ) {
    return (
      <div className="rule-double border-x-0 border-b-0 py-24 text-center">
        <p className="mb-3 font-display text-4xl text-ink/15">휴간</p>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
          해당 지역 행사 소식이 없습니다
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-14">
      <div>
        <button
          type="button"
          aria-pressed={weekendOnly}
          onClick={() => setWeekendOnly((v) => !v)}
          className={`border-2 px-3.5 py-1 font-mono text-[12px] font-bold tracking-wide transition-all duration-200 ${
            weekendOnly
              ? 'border-ink bg-ink text-paper shadow-[2px_2px_0_var(--color-vermilion)]'
              : 'border-ink/20 bg-card text-ink-soft hover:border-ink hover:text-ink'
          }`}
        >
          이번 주말 방문 {formatMonthDay(weekend.saturday)}(토)–{formatMonthDay(weekend.sunday)}(일)
        </button>
      </div>

      {weekendOnly ? (
        <section>
          <div className="mb-6 flex items-baseline gap-3 border-b-2 border-ink pb-2">
            <span className="h-2 w-2 rounded-full bg-ink" />
            <h2 className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-ink">
              이번 주말 방문 가능
            </h2>
            <span className="font-mono text-xs text-ink-soft">{weekendVisitCount}건</span>
          </div>
          <p className="mb-6 font-serif text-sm leading-relaxed text-ink-soft">
            {weekendVisitCount > weekendVisitItems.length &&
              `전체 ${weekendVisitCount}건 가운데 ${weekendVisitItems.length}건을 보여 드립니다. 지역을 고르면 더 자세히 볼 수 있습니다. `}
            운영 여부와 시간은 주최 측 공지를 꼭 확인하세요.
          </p>
          {weekendVisitItems.length > 0 ? (
            <div className={GRID}>
              {weekendVisitItems.map((item) => (
                <FestivalCard key={item.contentid} item={item} />
              ))}
            </div>
          ) : (
            <p className="py-12 text-center font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
              이번 주말에 열리는 축제를 찾지 못했습니다
            </p>
          )}
        </section>
      ) : (
        <>
          {ongoingItems.length > 0 && (
            <section>
              <div className="mb-6 flex items-baseline gap-3 border-b-2 border-ink pb-2">
                <span className="h-2 w-2 animate-pulse rounded-full bg-vermilion" />
                <h2 className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-vermilion">
                  지금 진행중
                </h2>
                <span className="font-mono text-xs text-ink-soft">{ongoingItems.length}건</span>
                <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.2em] text-ink-soft">
                  Now Open
                </span>
              </div>
              <div className={GRID}>
                {ongoingItems.map((item) => (
                  <FestivalCard key={item.contentid} item={item} />
                ))}
              </div>
            </section>
          )}

          {thisWeekendItems.length > 0 && (
            <section>
              <div className="mb-6 flex items-baseline gap-3 border-b-2 border-ink pb-2">
                <span className="h-2 w-2 rounded-full bg-ink" />
                <h2 className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-ink">
                  이번 주말 시작
                </h2>
                <span className="font-mono text-xs text-ink-soft">{thisWeekendItems.length}건</span>
                <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.2em] text-ink-soft">
                  This Weekend
                </span>
              </div>
              <div className={GRID}>
                {thisWeekendItems.map((item) => (
                  <FestivalCard key={item.contentid} item={item} />
                ))}
              </div>
            </section>
          )}

          {upcomingItems.length > 0 && (
            <section>
              <div className="mb-6 flex items-baseline gap-3 border-b-2 border-ink pb-2">
                <span className="h-2 w-2 rounded-full bg-cheong" />
                <h2 className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-cheong">
                  다가오는 축제
                </h2>
                <span className="font-mono text-xs text-ink-soft">{upcomingItems.length}건</span>
                <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.2em] text-ink-soft">
                  Coming Soon
                </span>
              </div>
              <div className={GRID}>
                {upcomingItems.map((item) => (
                  <FestivalCard key={item.contentid} item={item} />
                ))}
              </div>
            </section>
          )}

          {extraItems.length > 0 && (
            <section>
              <div className="mb-6 flex items-baseline gap-3 border-b border-line pb-2">
                <h2 className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-ink-soft">
                  더 많은 소식
                </h2>
                <span className="font-mono text-xs text-ink-soft">{extraItems.length}건</span>
                <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.2em] text-ink-soft">
                  More
                </span>
              </div>
              <div className={GRID}>
                {extraItems.map((item) => (
                  <FestivalCard key={item.contentid} item={item} />
                ))}
              </div>
            </section>
          )}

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
    </div>
  )
}
