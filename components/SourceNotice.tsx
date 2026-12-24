import { SOURCES, type SourceStatus } from '@/lib/tourApi'
import { formatKstTime } from '@/lib/date'

interface Props {
  sources: SourceStatus[]
}

export default function SourceNotice({ sources }: Props) {
  const stale = sources.filter(it => it.state === 'stale')
  const missing = sources.filter(it => it.state === 'error' || it.state === 'pending')
  const credited = sources.filter(it => it.collectedAt)

  return (
    <>
      {(stale.length > 0 || missing.length > 0) && (
        <div role="status" className="mb-8 border-l-4 border-marigold bg-card px-4 py-3 font-serif text-sm leading-relaxed text-ink-soft">
          {stale.map(it => (
            <p key={it.id}>
              {SOURCES[it.id].name}: 새 정보를 받지 못해 {formatKstTime(it.collectedAt!)}에 받은 오래된 정보를 보여 드립니다.
            </p>
          ))}
          {missing.map(it => (
            <p key={it.id}>
              {SOURCES[it.id].name}: {it.state === 'pending'
                ? '정보를 받는 중입니다. 잠시 후 새로고침해 주세요.'
                : '정보를 불러오지 못해 일부 행사가 빠졌을 수 있습니다.'}
            </p>
          ))}
        </div>
      )}
      <footer className="order-last mt-14 border-t border-line pt-4 font-mono text-[11px] leading-relaxed text-ink-soft">
        {credited.map(it => (
          <p key={it.id}>출처: {SOURCES[it.id].name} · {formatKstTime(it.collectedAt!)} 기준</p>
        ))}
      </footer>
    </>
  )
}
