import { NextRequest, NextResponse } from 'next/server'
import { fetchFestivalDetail } from '@/lib/tourApi'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ contentId: string }> }
) {
  const { contentId } = await params
  try {
    const common = await fetchFestivalDetail(contentId)
    return NextResponse.json({ common }, { status: common ? 200 : 404 })
  } catch (err) {
    console.warn('[festival]', err instanceof Error ? err.name : 'Request failed')
    return NextResponse.json({ error: '행사 정보를 불러오지 못했습니다.' }, { status: 502 })
  }
}
