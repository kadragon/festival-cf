// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import FestivalDetailError from './error'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

it('announces a failed retry and returns keyboard focus to the retry button', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  try {
    const show = (attempt: number) => act(async () => root.render(
      <FestivalDetailError key={attempt} error={new Error('unavailable')} reset={vi.fn()} />
    ))
    await show(1)
    const retry = host.querySelector('button')!
    retry.focus()
    await act(async () => retry.click())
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
