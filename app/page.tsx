import { Suspense } from 'react'
import { fetchFestivals, festivalPage } from '@/lib/tourApi'
import { createFestivalClassifier } from '@/lib/festivals'
import FestivalGrid from '@/components/FestivalGrid'
import SourceNotice from '@/components/SourceNotice'
import AreaFilter from '@/components/AreaFilter'
import CardSkeleton from '@/components/CardSkeleton'

interface Props {
  searchParams: Promise<{ area?: string | string[] }>
}

async function FestivalSection({ area }: { area: string }) {
  const classify = createFestivalClassifier()

  let result
  try {
    result = await fetchFestivals(area)
  } catch (err) {
    console.warn('[FestivalSection]', err instanceof Error ? err.message : 'Request failed')
    return (
      <div role="alert" className="py-16 text-center">
        <p className="mb-4 font-serif text-lg">행사 목록을 불러오지 못했습니다.</p>
        <a className="text-vermilion underline" href={area ? `/?area=${encodeURIComponent(area)}` : '/'}>
          다시 시도하기
        </a>
      </div>
    )
  }

  const { items, hasMore } = festivalPage(result.items, 1)
  const {
    ongoing, thisWeekend, upcoming, weekendVisitItems, weekendVisitCount, weekend,
  } = classify(items, result.items)

  return (
    <div>
      <SourceNotice sources={result.sources} />
      <FestivalGrid
        key={area}
        ongoingItems={ongoing}
        thisWeekendItems={thisWeekend}
        upcomingItems={upcoming}
        initialHasMore={hasMore}
        initialVersion={result.version}
        sources={result.sources}
        area={area}
        weekendVisitItems={weekendVisitItems}
        weekendVisitCount={weekendVisitCount}
        weekend={weekend}
      />
    </div>
  )
}

export default async function Home({ searchParams }: Props) {
  const query = await searchParams
  // A repeated query value arrives as an array. AreaFilter highlights the first one.
  const area = [query.area].flat()[0] ?? ''

  return (
    <main>
      {/* Masthead */}
      <div className="mx-auto max-w-7xl px-4 pb-10 pt-10 md:pt-14">
        <div className="reveal flex items-center justify-between gap-4 font-mono text-[10px] uppercase tracking-[0.28em] text-ink-soft">
          <span>전국 축제 · 행사 속보</span>
          <span className="hidden sm:inline">제 1 호 · 매일 발행</span>
        </div>
        <div className="rule-double reveal mt-2.5 pt-6" style={{ animationDelay: '60ms' }}>
          <h1 className="font-display text-6xl leading-[0.92] tracking-tight text-ink sm:text-7xl lg:text-[8.5rem]">
            지금, 어디서
            <br />
            <span className="text-vermilion">무슨</span> 축제?
          </h1>
        </div>
        <div
          className="reveal mt-6 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-end sm:justify-between"
          style={{ animationDelay: '140ms' }}
        >
          <p className="max-w-md font-serif text-base leading-relaxed text-ink-soft">
            오늘 기준 전국에서 열리고 있거나 곧 막을 올리는 행사를
            <br className="hidden sm:block" /> 한 면에 펼쳐 모았습니다.
          </p>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-soft">
            관광 · 축제 · 공연 공공데이터
          </p>
        </div>
      </div>

      {/* Filter bar */}
      <div className="sticky top-[var(--header-h)] z-30 border-y-[1.5px] border-ink bg-paper/95 px-4 py-3 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl">
          <Suspense>
            <AreaFilter />
          </Suspense>
        </div>
      </div>

      {/* Content */}
      <div className="mx-auto max-w-7xl px-4 py-12">
        <Suspense
          fallback={
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 12 }).map((_, i) => (
                <CardSkeleton key={i} />
              ))}
            </div>
          }
        >
          <FestivalSection area={area} />
        </Suspense>
      </div>
    </main>
  )
}
