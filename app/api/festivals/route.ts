import { NextRequest, NextResponse } from 'next/server'
import { todayStr } from '@/lib/date'
import { filterEligibleFestivals } from '@/lib/festivals'
import { fetchFestivalList } from '@/lib/tourApi'

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const page = Number(searchParams.get('page') ?? 1)
  if (!Number.isSafeInteger(page) || page < 1) {
    return NextResponse.json({ error: '잘못된 페이지입니다.' }, { status: 400 })
  }
  try {
    const { items, hasMore } = await fetchFestivalList(searchParams.get('area') ?? '', page)
    return NextResponse.json({ items: filterEligibleFestivals(items, todayStr()), hasMore })
  } catch (err) {
    console.warn('[festivals]', err instanceof Error ? err.name : 'Request failed')
    return NextResponse.json({ error: '행사 목록을 불러오지 못했습니다.' }, { status: 502 })
  }
}
