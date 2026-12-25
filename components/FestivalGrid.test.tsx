import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SourceStatus } from '@/lib/snapshot'
import { item, type FestivalItem } from '@/lib/sources/types'
import FestivalGrid from './FestivalGrid'

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-11-28T12:00:00+09:00') }) })
afterEach(() => { vi.useRealTimers() })

const fest = (title: string): FestivalItem => item({
  contentid: title, title, sources: ['tour'], eventstartdate: '20261128', eventenddate: '20261129',
})

interface Tiers { ongoing?: string[]; thisWeekend?: string[]; upcoming?: string[] }

const TOUR: SourceStatus = { id: 'tour', state: 'ok', collectedAt: '2026-11-28T03:00:00.000Z', truncated: false }

const markup = (tiers: Tiers, sources = [TOUR]) => renderToStaticMarkup(
  <FestivalGrid
    sections={{
      today: '20261128',
      ongoing: (tiers.ongoing ?? []).map(fest),
      thisWeekend: (tiers.thisWeekend ?? []).map(fest),
      upcoming: (tiers.upcoming ?? []).map(fest),
      weekend: { saturday: '20261128', sunday: '20261129' },
      weekendVisitItems: [],
      weekendVisitCount: 0,
      sundayVisitCount: 0,
    }}
    initialHasMore={false}
    initialVersion="v1"
    sources={sources}
    area=""
  />)

function render(tiers: Tiers) {
  const html = markup(tiers)
  return [...html.matchAll(/<section>(.*?)<\/section>/g)].map(([, section]) => ({
    heading: section.match(/<h2[^>]*>(.*?)<\/h2>/)?.[1],
    count: section.match(/>(\d+)건</)?.[1],
    cards: [...section.matchAll(/<h3[^>]*>(.*?)<\/h3>/g)].map(([, title]) => title),
  }))
}

it('shows each tier under its heading with its count, in order', () => {
  expect(render({ ongoing: ['a', 'b'], thisWeekend: ['c'], upcoming: ['d'] })).toEqual([
    { heading: '지금 진행중', count: '2', cards: ['a', 'b'] },
    { heading: '이번 주말 시작', count: '1', cards: ['c'] },
    { heading: '다가오는 축제', count: '1', cards: ['d'] },
  ])
})

it('leaves out the heading of an empty tier', () => {
  expect(render({ upcoming: ['d'] })).toEqual([{ heading: '다가오는 축제', count: '1', cards: ['d'] }])
})

const LISTS: [string, Tiers][] = [['with events', { upcoming: ['d'] }], ['without events', {}]]

it.each(LISTS)('credits the sources of a list %s', (_, tiers) => {
  expect(markup(tiers)).toContain('출처: 한국관광공사 한국관광콘텐츠랩 · 2026.11.28 12:00 기준')
})

it.each(LISTS)('says above a list %s that a source is loading', (_, tiers) => {
  const pending: SourceStatus = { id: 'kopis', state: 'pending', collectedAt: null, truncated: false }
  expect(markup(tiers, [TOUR, pending])).toContain('정보를 받는 중입니다')
  expect(markup(tiers)).not.toContain('role="status"')
})
