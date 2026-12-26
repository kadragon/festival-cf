import Image from 'next/image'
import Link from 'next/link'
import type { FestivalItem } from '@/lib/tourApi'
import { shortDate, weekday } from '@/lib/date'
import { KINDS } from '@/lib/festivals'
import DateBadge from './DateBadge'

interface Props {
  item: FestivalItem
  today: string
  lead?: boolean
}

export function EventImage({ item, sizes }: { item: FestivalItem; sizes: string }) {
  if (!item.firstimage) return null
  // A whole-image licence also rules out clipping the corners and zooming on hover.
  return (
    <span className={item.imageWhole ? 'poster whole' : 'poster'}>
      <Image src={item.firstimage} alt={item.title} fill sizes={sizes}
        className={item.imageWhole ? 'object-contain' : 'object-cover'} />
    </span>
  )
}

export default function FestivalCard({ item, today, lead }: Props) {
  const { eventstartdate: start, eventenddate: end } = item
  const future = start > today
  const day = future ? start : end
  const period = start === end ? shortDate(start) : `${shortDate(start)}–${shortDate(end)}`
  const place = [item.areacode, item.sigungucode].filter(Boolean).join(' ') || item.addr1 || item.addr2
  const status = <DateBadge start={start} end={end} today={today} />
  const href = `/festivals/${item.contentid}`
  if (lead) {
    return (
      <Link href={href} className="lead">
        <EventImage item={item} sizes="(max-width: 760px) min(54vw, 196px), 210px" />
        <div>
          {status}
          <h2>{item.title}</h2>
          {place && <p className="lead-place">{place}</p>}
          <p>{period}</p>
        </div>
      </Link>
    )
  }

  return (
    <Link href={href} className="event-row">
      <span className="date-block">
        {Number(day.slice(4, 6))}월<b>{Number(day.slice(6))}</b>{weekday(day)} {future ? '시작' : '까지'}
      </span>
      <div>
        {status}<span className="ml-1.5 text-sm text-ink-soft">{KINDS[item.kind]}</span>
        <h3>{item.title}</h3>
        {place && <p>{place}</p>}
        <p>{period}</p>
      </div>
      <EventImage item={item} sizes="(max-width: 760px) 84px, 120px" />
    </Link>
  )
}
