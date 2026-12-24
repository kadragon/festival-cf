import { NextRequest, NextResponse } from 'next/server'
import { fetchFestivalDetail } from '@/lib/tourApi'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ contentId: string }> }
) {
  const { contentId } = await params
  try {
    const result = await fetchFestivalDetail(contentId)
    if (result.state === 'retired') {
      return NextResponse.json({ error: '문화포털 종료로 더 이상 볼 수 없는 행사입니다.' }, { status: 410 })
    }
    if (result.state === 'missing') return NextResponse.json({ common: null }, { status: 404 })
    return NextResponse.json({ common: result.detail, storedAt: result.storedAt })
  } catch (err) {
    console.warn('[festival]', err instanceof Error ? err.message : 'Request failed')
    return NextResponse.json({ error: '행사 정보를 불러오지 못했습니다.' }, { status: 502 })
  }
}
