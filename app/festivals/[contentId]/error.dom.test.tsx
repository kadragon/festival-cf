// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import FestivalDetailError from './error'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

it('refreshes and resets on retry, then announces another failure and restores focus', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const reset = vi.fn()
  try {
    const show = (attempt: number) => act(async () => root.render(
      <FestivalDetailError key={attempt} error={new Error('unavailable')} reset={reset} />
    ))
    await show(1)
    const retry = host.querySelector('button')!
    retry.focus()
    expect(reset).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
    await act(async () => retry.click())
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(reset).toHaveBeenCalledTimes(1)
    await show(2)
    expect(host.querySelector('[role=alert]')?.textContent).toContain('행사 정보를 불러오지 못했습니다')
    expect(document.activeElement === host.querySelector('button')).toBe(true)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    log.mockRestore()
    vi.unstubAllGlobals()
  }
})
