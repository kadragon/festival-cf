import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SourceStatus } from '@/lib/snapshot'
import { item, type FestivalItem } from '@/lib/sources/types'
import { groupPage, readFilters, schedule } from '@/lib/festivals'
import FestivalGrid from './FestivalGrid'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-11-28T12:00:00+09:00') }) })
afterEach(() => { vi.useRealTimers() })

const fest = (title: string): FestivalItem => item({
  contentid: title, title, sources: ['tour'], eventstartdate: '20261128', eventenddate: '20261129',
})

interface Tiers { ongoing?: string[]; thisWeekend?: string[]; upcoming?: string[] }

const TOUR: SourceStatus = { id: 'tour', state: 'ok', collectedAt: '2026-11-28T03:00:00.000Z', truncated: false }

const markup = (tiers: Tiers, sources = [TOUR]) => {
  const today = '20261128'
  const filters = readFilters(new URLSearchParams('date=all'), today)
  const { groups, leads, periods } = schedule([
    ...(tiers.thisWeekend ?? []).map(fest),
    ...(tiers.ongoing ?? []).map(name => ({ ...fest(name), eventenddate: '20261201' })),
    ...(tiers.upcoming ?? []).map(name => ({ ...fest(name), eventstartdate: '20261129' })),
  ], filters, today)
  return renderToStaticMarkup(
    <FestivalGrid sections={{ today, pages: groups.map(group => groupPage(group, 1)), leads, periods }}
      filters={filters} initialVersion="v1" sources={sources} />)
}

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
    { heading: '이번 주말이 마지막', count: '1', cards: ['c'] },
    { heading: '지금 열리는 중', count: '2', cards: ['a', 'b'] },
    { heading: '곧 시작', count: '1', cards: ['d'] },
  ])
})

it('leaves out the heading of an empty tier', () => {
  expect(render({ upcoming: ['d'] })).toEqual([{ heading: '곧 시작', count: '1', cards: ['d'] }])
})

const LISTS: [string, Tiers][] = [['with events', { upcoming: ['d'] }], ['without events', {}]]

it.each(LISTS)('credits the sources of a list %s', (_, tiers) => {
  expect(markup(tiers)).toContain('출처: 한국관광공사 한국관광콘텐츠랩 · 2026.11.28 12:00 기준')
})

it.each(LISTS)('says above a list %s that a source is loading', (_, tiers) => {
  const pending: SourceStatus = { id: 'kopis', state: 'pending', collectedAt: null, truncated: false }
  expect(markup(tiers, [TOUR, pending])).toContain('정보를 받는 중입니다')
  expect(markup(tiers)).not.toContain('정보를 받는 중입니다')
})

it('keeps whole images clear of cropping and skips the image when absent', () => {
  const today = '20261128'
  const filters = readFilters(new URLSearchParams(), today)
  const items = [
    { ...fest('poster'), firstimage: 'https://tong.visitkorea.or.kr/poster.jpg', imageWhole: true },
    fest('text'),
  ]
  const { groups, leads, periods } = schedule(items, filters, today)
  const html = renderToStaticMarkup(
    <FestivalGrid sections={{ today, pages: groups.map(group => groupPage(group, 1)), leads, periods }}
      filters={filters} initialVersion="v1" sources={[]} />)
  expect(html.match(/class="poster whole"/g)).toHaveLength(2)
  expect(html.match(/<img /g)).toHaveLength(2)
  expect(html.match(/object-contain/g)).toHaveLength(2)
  expect(html).not.toContain('object-cover')
})
