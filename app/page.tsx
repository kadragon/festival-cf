import { Suspense } from 'react'
import { fetchFestivals } from '@/lib/tourApi'
import { filterParams, groupPage, readFilters, schedule } from '@/lib/festivals'
import { todayStr } from '@/lib/date'
import FestivalGrid from '@/components/FestivalGrid'
import CardSkeleton from '@/components/CardSkeleton'

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

async function FestivalSection({ query }: { query: URLSearchParams }) {
  let result
  try {
    result = await fetchFestivals(query.get('area') ?? '')
  } catch (err) {
    console.warn('[FestivalSection]', err instanceof Error ? err.message : 'Request failed')
    return (
      <div role="alert" className="py-16 text-center">
        <p className="mb-4 text-lg">행사 목록을 불러오지 못했습니다.</p>
        <a className="text-vermilion underline" href={`/?${filterParams(readFilters(query, todayStr()))}`}>
          다시 시도하기
        </a>
      </div>
    )
  }

  const { items, today, sources, version } = result
  const filters = readFilters(query, today)
  const { groups, leads, periods } = schedule(items, filters, today)
  return (
    <FestivalGrid
      filters={filters}
      sections={{ pages: groups.map(group => groupPage(group, 1)), today, leads, periods }}
      initialVersion={version}
      sources={sources}
    />
  )
}

export default async function Home({ searchParams }: Props) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) {
    const first = Array.isArray(value) ? value[0] : value
    if (first) query.set(key, first)
  }

  return (
    <main>
      <div className="wrap"><h1 className="headline">이번 주말, 어디 갈까요?</h1></div>
      <Suspense fallback={<CardSkeleton />}>
        <FestivalSection query={query} />
      </Suspense>
    </main>
  )
}
