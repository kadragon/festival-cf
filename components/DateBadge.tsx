import { eventStatus } from '@/lib/date'

export default function DateBadge({ start, end, today }: { start: string; end: string; today: string }) {
  const label = eventStatus(start, end, today)
  const urgent = label === '오늘 하루' || label === '오늘 종료' || label === '내일 종료'
  return <strong className={urgent ? 'text-vermilion' : 'text-teal'}>{label}</strong>
}
