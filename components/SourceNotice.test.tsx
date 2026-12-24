import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { SourceStatus } from '@/lib/snapshot'
import SourceNotice from './SourceNotice'

const status = (state: SourceStatus['state'], collectedAt: string | null = null): SourceStatus =>
  ({ id: 'kopis', state, collectedAt, truncated: false })

const notice = (...sources: SourceStatus[]) => renderToStaticMarkup(<SourceNotice sources={sources} />)

const NOON = '2026-12-24T03:00:00.000Z'

it('says that a source is loading until a later page delivers it', () => {
  expect(notice(status('pending'))).toContain('정보를 받는 중입니다')
  expect(notice(status('pending'), status('pending'))).toContain('정보를 받는 중입니다')
  expect(notice(status('pending'), status('ok', NOON))).toBe('')
})

it('says that a source failed when its first collection fails while scrolling', () => {
  const html = notice(status('pending'), status('error'))
  expect(html).toContain('정보를 불러오지 못해')
  expect(html).not.toContain('정보를 받는 중입니다')
})

it('keeps the notice about old rows, which stay on the page', () => {
  expect(notice(status('stale', NOON), status('ok', '2026-12-24T09:00:00.000Z'))).toContain('12:00에 받은 오래된 정보')
})
