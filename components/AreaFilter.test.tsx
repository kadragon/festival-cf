import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import AreaFilter from './AreaFilter'

import { readFilters } from '@/lib/festivals'
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

it.each([
  ['an unsupported region', 'area=광주', '전국'],
  ['a supported region', 'area=부산', '부산'],
  ['no region', '', '전국'],
])('highlights only the listed region for %s', (_, search, expected) => {
  const today = '20261226'
  const filters = readFilters(new URLSearchParams(search), today)
  const html = renderToStaticMarkup(<AreaFilter filters={filters} today={today} days={[]} />)
  const regions = html.split('class="regions"')[1].split('</div>')[0]
  const highlighted = [...regions.matchAll(/<button aria-pressed="true">([^<]*)</g)]

  expect(highlighted.map(([, name]) => name)).toEqual([expected])
  expect(html.match(/<option /g)).toHaveLength(17)
})
