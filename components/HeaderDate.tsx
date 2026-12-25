'use client'

import { formatDate } from '@/lib/date'
import { useToday } from '@/lib/useToday'

/** Next.js keeps the root layout when a region is picked, so the date follows the clock here. */
export default function HeaderDate({ requestDate }: { requestDate: string }) {
  return formatDate(useToday(requestDate))
}
