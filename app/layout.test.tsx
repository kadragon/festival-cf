import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import RootLayout from './layout'

const [BUILD, REQUEST] = ['2026-12-24T03:00:00.000Z', '2026-12-31T15:00:00.000Z']

vi.mock('next/font/google', () => {
  const font = () => ({ variable: '' })
  return { Black_Han_Sans: font, Noto_Serif_KR: font, Space_Mono: font }
})
// Prerendering stops here until a visitor asks for the page.
vi.mock('next/server', () => ({ connection: async () => { vi.setSystemTime(REQUEST) } }))

afterEach(() => { vi.useRealTimers() })

it('shows the KST date of the request, not of the build', async () => {
  vi.useFakeTimers({ now: new Date(BUILD) })
  const html = renderToStaticMarkup(await RootLayout({ children: null }))
  expect(html).toContain('>2027.01.01<')
})
