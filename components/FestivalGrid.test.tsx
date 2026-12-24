import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { item, type FestivalItem } from '@/lib/sources/types'
import FestivalGrid from './FestivalGrid'

const fest = (title: string): FestivalItem => item({
  contentid: title, title, sources: ['tour'], eventstartdate: '20261128', eventenddate: '20261129',
})

function render(tiers: { ongoing?: string[]; thisWeekend?: string[]; upcoming?: string[] }) {
  const html = renderToStaticMarkup(
    <FestivalGrid
      ongoingItems={(tiers.ongoing ?? []).map(fest)}
      thisWeekendItems={(tiers.thisWeekend ?? []).map(fest)}
      upcomingItems={(tiers.upcoming ?? []).map(fest)}
      weekendVisitItems={[]}
      weekendVisitCount={0}
      initialHasMore={false}
      initialVersion="v1"
      area=""
      weekend={{ saturday: '20261128', sunday: '20261129' }}
    />)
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
