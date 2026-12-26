import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { todayStr } from '@/lib/date'
import type { FestivalDetail } from '@/lib/tourApi'
import EventStatusBadge from './EventStatusBadge'
import { EventImage } from './FestivalCard'

export default function DetailHero({ common }: { common: FestivalDetail }) {
  const { eventstartdate: start, eventenddate: end } = common
  return (
    <>
      <Link href="/" className="mb-3 inline-flex items-center gap-1 py-2 text-ink-soft hover:text-vermilion">
        <ArrowLeft size={18} /> 목록
      </Link>
      <EventImage item={common} sizes="(max-width: 760px) 100vw, 640px" />
      {start && end && <EventStatusBadge start={start} end={end} requestDate={todayStr()} />}
      <h1 className="mt-1 mb-5 text-[26px] leading-tight font-bold tracking-tight">{common.title}</h1>
    </>
  )
}
