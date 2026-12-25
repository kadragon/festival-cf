import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { SourceStatus } from '@/lib/snapshot'
import SourceNotice from './SourceNotice'

const NOON = '2026-12-24T03:00:00.000Z'

const notice = (state: SourceStatus['state'], collectedAt: string | null, truncated = false) =>
  renderToStaticMarkup(<SourceNotice sources={[{ id: 'kopis', state, collectedAt, truncated }]} />)

it.each([
  ['is loading', 'pending', null, '정보를 받는 중입니다'],
  ['failed', 'error', null, '정보를 불러오지 못해'],
  ['shows old rows', 'stale', NOON, '12:00에 받은 오래된 정보'],
] as const)('says that a source %s', (_, state, collectedAt, expected) => {
  expect(notice(state, collectedAt)).toContain(expected)
})

it('says nothing about a source that is up to date', () => {
  expect(notice('ok', NOON)).toBe('')
})

it('says that a source may have more events than the page lists', () => {
  expect(notice('ok', NOON, true)).toContain('행사가 많아 일부가 빠졌을 수 있습니다')
})
