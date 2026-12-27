import { ExternalLink, MapPin, Ticket } from 'lucide-react'
import { type FestivalDetail } from '@/lib/tourApi'
import { formatDate } from '@/lib/date'

interface Props {
  common: FestivalDetail
}

function Row({ label, value }: { label: string; value: string }) {
  if (!value) return null
  return (
    <>
      <dt className="text-ink-soft">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </>
  )
}

export default function InfoTable({ common }: Props) {
  const start = formatDate(common.eventstartdate)
  const end = formatDate(common.eventenddate)
  const mapUrl =
    common.mapx && common.mapy
      ? `https://map.kakao.com/link/map/${encodeURIComponent(common.title)},${common.mapy},${common.mapx}`
      : null

  return (
    <div>
      <h2 className="sr-only">행사 정보</h2>
      <dl className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-2">
        {start && end
          ? <Row label="기간" value={`${start} — ${end}`} />
          : <Row label={start ? '시작일' : '종료일'} value={start || end} />}
        <Row label="시간" value={common.playtime} />
        <Row label="행사장" value={common.addr2} />
        <Row label="주소" value={common.addr1} />
        <Row label="이용 요금" value={common.price} />
        <Row label="관람 연령" value={common.age} />
        <Row label="예매" value={common.booking.filter(it => !it.url).map(it => it.name).join(', ')} />
        <Row label="주최" value={common.organizer} />
        <Row label="문의" value={common.tel} />
      </dl>

      <div className="mt-5 flex flex-wrap gap-2">
        {mapUrl && (
          <a
            href={mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="action"
          >
            <MapPin className="h-4 w-4" />
            지도에서 보기
          </a>
        )}
        {common.booking.filter(it => it.url).map(it => (
          <a
            key={it.url}
            href={it.url}
            target="_blank"
            rel="noopener noreferrer"
            className="action"
          >
            <Ticket className="h-4 w-4" />
            {it.name}
          </a>
        ))}
        {common.homepage && (
          <a
            href={common.homepage}
            target="_blank"
            rel="noopener noreferrer"
            className="action primary"
          >
            <ExternalLink className="h-4 w-4" />
            공식 홈페이지
          </a>
        )}
      </div>
    </div>
  )
}
