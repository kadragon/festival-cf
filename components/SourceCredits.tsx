import { formatKstTime } from '@/lib/date'
import type { SourceStatus } from '@/lib/snapshot'
import { SOURCES } from '@/lib/sources/types'

interface Props {
  /** One status per source. */
  sources: SourceStatus[]
}

export default function SourceCredits({ sources }: Props) {
  return (
    <footer className="mt-14 border-t border-line pt-4 font-mono text-[11px] leading-relaxed text-ink-soft">
      {sources.filter(it => it.collectedAt).map(it => (
        <p key={it.id}>출처: {SOURCES[it.id].name} · {formatKstTime(it.collectedAt!)} 기준</p>
      ))}
    </footer>
  )
}
