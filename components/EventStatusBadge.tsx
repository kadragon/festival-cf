'use client'

import { festivalStatus } from '@/lib/date'
import { useToday } from '@/lib/useToday'
import DateBadge from './DateBadge'

interface Props {
  start: string
  end: string
  requestDate: string
  className?: string
}

/** The status badge of a server-rendered page, which follows the clock. */
export default function EventStatusBadge({ start, end, requestDate, className }: Props) {
  return <DateBadge status={festivalStatus(start, end, useToday(requestDate))} className={className} />
}
