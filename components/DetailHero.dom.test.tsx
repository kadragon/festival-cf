// @vitest-environment happy-dom
import { act } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { item } from '@/lib/sources/types'
import DetailHero from './DetailHero'

const onRecoverableError = vi.fn()
let root: Root
let host: HTMLElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.useFakeTimers({ now: new Date('2026-11-28T23:59:00+09:00') })
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  onRecoverableError.mockReset()
})

/** Serves the page at 23:59 KST and starts it in the browser at `openedAt`. */
async function open(start: string, end: string, openedAt = Date.now()) {
  // A server component runs once, so the browser gets its output.
  const hero = DetailHero({
    common: {
      ...item({ contentid: '1', title: '축제', sources: ['tour'], eventstartdate: start, eventenddate: end }),
      overview: '', homepage: '', price: '', playtime: '', age: '', organizer: '', booking: [],
    },
  })
  host = document.createElement('div')
  host.innerHTML = renderToString(hero)
  vi.setSystemTime(openedAt)
  await act(async () => { root = hydrateRoot(host, hero, { onRecoverableError }) })
}

const status = () => host.querySelector('strong')?.textContent

it.each([
  ['ends', '20261128', '오늘 하루', '종료'],
  ['starts', '20261129', '내일 시작', '오늘 하루'],
])('moves the badge on when the event %s at midnight KST', async (_, day, before, after) => {
  await open(day, day)
  expect(status()).toBe(before)

  await act(async () => vi.advanceTimersByTime(61_000))
  expect(status()).toBe(after)
})

it('shows the new status without a hydration error when midnight passes during loading', async () => {
  await open('20261128', '20261128', Date.parse('2026-11-29T00:00:00+09:00'))
  expect(status()).toBe('종료')
  expect(onRecoverableError).not.toHaveBeenCalled()
})
