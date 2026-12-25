import { useSyncExternalStore } from 'react'
import { todayStr } from './date'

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
  return useSyncExternalStore(
    subscribe,
    () => {
      const today = todayStr()
      return today > requestDate ? today : requestDate
    },
    () => requestDate,
  )
}
