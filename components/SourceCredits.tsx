import { formatKstTime } from '@/lib/date'
import { creditedSources } from '@/lib/festivalFeed'
import type { SourceStatus } from '@/lib/snapshot'
import { SOURCES } from '@/lib/sources/types'

interface Props {
  /** May name a source more than once. */
  sources: SourceStatus[]
}

export default function SourceCredits({ sources }: Props) {
  return (
    <footer className="mt-14 border-t border-line pt-4 font-mono text-[11px] leading-relaxed text-ink-soft">
      {creditedSources(sources).map(it => (
        <p key={it.id}>출처: {SOURCES[it.id].name} · {formatKstTime(it.collectedAt!)} 기준</p>
      ))}
    </footer>
  )
}
