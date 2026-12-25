'use client'

import { useSyncExternalStore } from 'react'
import { formatDate, todayStr } from '@/lib/date'

function everySecond(check: () => void) {
  const timer = setInterval(check, 1000)
  return () => clearInterval(timer)
}

/** Next.js keeps the root layout when a region is picked, so the date follows the clock here. */
export default function HeaderDate({ requestDate }: { requestDate: string }) {
  return formatDate(useSyncExternalStore(everySecond, todayStr, () => requestDate))
}
