'use client'

import { weekday } from '@/lib/date'
import { useToday } from '@/lib/useToday'

export default function HeaderDate({ requestDate }: { requestDate: string }) {
  const day = useToday(requestDate)
  return `${Number(day.slice(4, 6))}월 ${Number(day.slice(6))}일 ${weekday(day)}요일`
}
