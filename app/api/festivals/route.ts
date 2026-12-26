import { NextRequest, NextResponse } from 'next/server'
import { fetchFestivals, festivalPage, type FestivalListPage } from '@/lib/tourApi'
import { calendar, GROUPS, groupPage, readFilters, schedule } from '@/lib/festivals'

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const page = Number(searchParams.get('page') ?? 1)
  if (!Number.isSafeInteger(page) || page < 1) {
    return NextResponse.json({ error: '잘못된 페이지입니다.' }, { status: 400 })
  }
  const group = searchParams.get('group')
  const index = GROUPS.findIndex((_, i) => String(i) === group)
  if (group !== null && index < 0) {
    return NextResponse.json({ error: '잘못된 행사 그룹입니다.' }, { status: 400 })
  }
  try {
    const { items: regional, sources, today, version } = await fetchFestivals(searchParams.get('area') ?? '')
    // API callers without a date still get the full schedule in its original order.
    if (group === null && !searchParams.has('date') && !searchParams.has('day') && !searchParams.has('kind')) {
      return NextResponse.json<FestivalListPage>({ ...festivalPage(regional, page), sources, version })
    }
    const filters = readFilters(searchParams, today)
    if (!searchParams.has('date')) filters.date = 'all'
    const { groups, periods } = schedule(regional, filters, today)
    const result = group === null ? festivalPage(groups.flat(), page) : groupPage(groups[index], page)
    const summary = group === null ? undefined : calendar(periods, filters, today)
    return NextResponse.json<FestivalListPage>({ ...result, sources, version, summary })
  } catch (err) {
    console.warn('[festivals]', err instanceof Error ? err.message : 'Request failed')
    return NextResponse.json({ error: '행사 목록을 불러오지 못했습니다.' }, { status: 502 })
  }
}
