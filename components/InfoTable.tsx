import { ExternalLink, Phone, MapPin, Clock, Star, Ticket, User } from 'lucide-react'
import { type FestivalDetail } from '@/lib/tourApi'
import { formatDate } from '@/lib/date'

interface Props {
  common: FestivalDetail
}

function Row({ label, value, icon: Icon }: { label: string; value: string; icon?: React.ElementType }) {
  if (!value) return null
  return (
    <div className="flex gap-3 border-b border-line py-3 last:border-0">
      {Icon ? (
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-vermilion/70" />
      ) : (
        <span className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <div className="min-w-0">
        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-soft">{label}</p>
        <p className="mt-0.5 break-words font-serif text-sm text-ink">{value}</p>
      </div>
    </div>
  )
}

export default function InfoTable({ common }: Props) {
  const mapUrl =
    common.mapx && common.mapy
      ? `https://map.kakao.com/link/map/${encodeURIComponent(common.title)},${common.mapy},${common.mapx}`
      : null

  return (
    <div className="rounded-md border-2 border-ink/20 bg-card p-4 shadow-[4px_5px_0_rgba(33,26,16,0.14)] lg:sticky lg:top-24">
      <h2 className="mb-2 border-b-2 border-ink pb-2 font-display text-lg text-ink">행사 정보</h2>
      <div>
        {common.eventstartdate && (
          <Row
            label="기간"
            value={`${formatDate(common.eventstartdate)} — ${formatDate(common.eventenddate)}`}
            icon={Clock}
          />
        )}
        <Row label="행사장" value={common.addr2} icon={MapPin} />
        <Row label="주소" value={common.addr1} icon={MapPin} />
        <Row label="시간" value={common.playtime} icon={Clock} />
        <Row label="관람 연령" value={common.age} icon={User} />
        <Row label="이용 요금" value={common.price} icon={Star} />
        <Row label="예매" value={common.booking.filter(it => !it.url).map(it => it.name).join(', ')} icon={Ticket} />
        <Row label="주최" value={common.organizer} icon={User} />
        <Row label="문의" value={common.tel} icon={Phone} />
      </div>

      <div className="mt-3 space-y-2">
        {mapUrl && (
          <a
            href={mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-md border-2 border-ink/20 py-2.5 font-mono text-xs font-bold uppercase tracking-wide text-ink-soft transition hover:border-ink hover:text-ink"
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
            className="flex w-full items-center justify-center gap-2 rounded-md border-2 border-ink/20 py-2.5 font-mono text-xs font-bold uppercase tracking-wide text-ink-soft transition hover:border-ink hover:text-ink"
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
            className="flex w-full items-center justify-center gap-2 rounded-md border-2 border-ink bg-vermilion py-2.5 font-mono text-xs font-bold uppercase tracking-wide text-paper shadow-[3px_3px_0_var(--color-ink)] transition hover:bg-vermilion-deep"
          >
            <ExternalLink className="h-4 w-4" />
            공식 홈페이지
          </a>
        )}
      </div>
    </div>
  )
}
