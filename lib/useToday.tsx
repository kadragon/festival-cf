'use client'

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react'
import { todayStr } from './date'

const ClockOffset = createContext(0)

// One calibration for the whole layout, including pages opened by client navigation.
export function ServerClock({ now, children }: { now: number; children: ReactNode }) {
  const [clock, setClock] = useState(() => {
    // Hydration can cross midnight. Only the initial document has a navigation timing.
    const navigation = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
    const elapsed = performance.now() - (navigation?.responseStart ?? 0)
    return { now, offset: now + elapsed - Date.now() }
  })
  if (clock.now !== now) setClock({ now, offset: now - Date.now() })
  return <ClockOffset.Provider value={clock.offset}>{children}</ClockOffset.Provider>
}

// Every subscriber shares one timer. A timeout set for midnight would run late
// after the device slept.
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

function subscribe(check: () => void) {
  if (!listeners.size) timer = setInterval(() => listeners.forEach(it => it()), 1000)
  listeners.add(check)
  return () => {
    listeners.delete(check)
    if (!listeners.size) clearInterval(timer)
  }
}

/**
 * The current KST day, which moves on while the page stays open. `requestDate`
 * is the day the server rendered with. Hydration starts from it, and a device
 * clock that runs behind does not go back before it.
 */
export function useToday(requestDate: string): string {
  const offset = useContext(ClockOffset)
  return useSyncExternalStore(
    subscribe,
    () => {
      const today = todayStr(Date.now() + offset)
      return today > requestDate ? today : requestDate
    },
    () => requestDate,
  )
}
