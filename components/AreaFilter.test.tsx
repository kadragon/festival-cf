import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import AreaFilter from './AreaFilter'

let query = ''
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query),
}))

it.each([
  ['an unsupported region', 'area=광주', '전국'],
  ['a supported region', 'area=부산', '부산'],
  ['no region', '', '전국'],
])('highlights only the listed region for %s', (_, search, expected) => {
  query = search
  const buttons = renderToStaticMarkup(<AreaFilter />).matchAll(/<button class="([^"]*)">([^<]*)</g)
  const highlighted = [...buttons].filter(([, classes]) => classes.split(' ').includes('bg-ink'))

  expect(highlighted.map(([, , name]) => name)).toEqual([expected])
})
