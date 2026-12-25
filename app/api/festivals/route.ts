import { NextRequest, NextResponse } from 'next/server'
import { fetchFestivals, festivalPage, type FestivalListPage } from '@/lib/tourApi'

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const page = Number(searchParams.get('page') ?? 1)
  if (!Number.isSafeInteger(page) || page < 1) {
    return NextResponse.json({ error: '잘못된 페이지입니다.' }, { status: 400 })
  }
  try {
    const { items, sources, version } = await fetchFestivals(searchParams.get('area') ?? '')
    return NextResponse.json<FestivalListPage>({ ...festivalPage(items, page), sources, version })
  } catch (err) {
    console.warn('[festivals]', err instanceof Error ? err.message : 'Request failed')
    return NextResponse.json({ error: '행사 목록을 불러오지 못했습니다.' }, { status: 502 })
  }
}
