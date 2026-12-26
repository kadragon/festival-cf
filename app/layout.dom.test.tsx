// @vitest-environment happy-dom
import { act } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import RootLayout from './layout'

const [BEFORE_MIDNIGHT, AFTER_MIDNIGHT] = ['2026-12-31T14:59:00.000Z', '2026-12-31T15:00:00.000Z']

vi.mock('next/font/google', () => {
  const font = () => ({ variable: '' })
  return { Black_Han_Sans: font }
})
vi.mock('next/server', () => ({ connection: async () => {} }))

const onRecoverableError = vi.fn()
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers({ now: new Date(BEFORE_MIDNIGHT) })
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  onRecoverableError.mockReset()
})

const headerText = () => document.querySelector('header')?.textContent

/** Serves the page before midnight KST and starts it in the browser at `openedAt`. */
async function open(openedAt: string) {
  const layout = await RootLayout({ children: null })
  document.documentElement.innerHTML = renderToString(layout).replace(/^<html[^>]*>|<\/html>$/g, '')
  document.documentElement.lang = 'ko'
  expect(headerText()).toContain('12월 31일 목요일')
  // Loading advances both the wall clock and the monotonic navigation clock.
  vi.advanceTimersByTime(Date.parse(openedAt) - Date.parse(BEFORE_MIDNIGHT))
  await act(async () => { root = hydrateRoot(document, layout, { onRecoverableError }) })
}

it('moves the header date on when a tab stays open past midnight KST', async () => {
  await open(BEFORE_MIDNIGHT)
  expect(headerText()).toContain('12월 31일 목요일')

  await act(async () => vi.advanceTimersByTime(61_000))
  expect(headerText()).toContain('1월 1일 금요일')
})

it('takes the browser date without a hydration error when midnight passes during loading', async () => {
  await open(AFTER_MIDNIGHT)
  expect(headerText()).toContain('1월 1일 금요일')
  expect(onRecoverableError).not.toHaveBeenCalled()
})
