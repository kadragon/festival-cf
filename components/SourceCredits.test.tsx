import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { SourceStatus } from '@/lib/snapshot'
import SourceCredits from './SourceCredits'

const status = (id: SourceStatus['id'], state: SourceStatus['state'], collectedAt: string | null): SourceStatus =>
  ({ id, state, collectedAt, truncated: false })

it('credits a source that arrives after the first page, and each source once', () => {
  const html = renderToStaticMarkup(<SourceCredits sources={[
    status('tour', 'ok', '2026-12-24T03:00:00.000Z'), status('kopis', 'pending', null), status('event', 'error', null),
    status('tour', 'ok', '2026-12-24T09:00:00.000Z'), status('kopis', 'ok', '2026-12-24T03:01:00.000Z'),
  ]} />)
  expect([...html.matchAll(/<p>(.*?)<\/p>/g)].map(([, line]) => line)).toEqual([
    '출처: 한국관광공사 한국관광콘텐츠랩 · 2026.12.24 12:00 기준',
    '출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr) · 2026.12.24 12:01 기준',
  ])
})
