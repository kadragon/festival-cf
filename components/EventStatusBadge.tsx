'use client'

import { useToday } from '@/lib/useToday'
import DateBadge from './DateBadge'

interface Props {
  start: string
  end: string
  requestDate: string
}

export default function EventStatusBadge({ start, end, requestDate }: Props) {
  return <DateBadge start={start} end={end} today={useToday(requestDate)} />
}
