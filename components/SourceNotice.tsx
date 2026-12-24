import { formatKstTime } from '@/lib/date'
import { shownSources } from '@/lib/festivalFeed'
import type { SourceStatus } from '@/lib/snapshot'
import { SOURCES } from '@/lib/sources/types'

interface Props {
  /** May name a source more than once, in the order the statuses arrived. */
  sources: SourceStatus[]
}

export default function SourceNotice({ sources }: Props) {
  const shown = shownSources(sources)
  const stale = shown.filter(it => it.state === 'stale')
  const missing = shown.filter(it => it.state === 'error' || it.state === 'pending')
  if (!stale.length && !missing.length) return null

  return (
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
  )
}
