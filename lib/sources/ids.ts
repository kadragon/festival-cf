import { SOURCE_IDS, type SourceId } from './types'

/** The prefix names the source. KCISA links are older than the other sources and stay bare digits. */
export const eventId = (source: SourceId, nativeId: string) =>
  source === 'kcisa' ? nativeId : `${source}-${nativeId}`

export function parseEventId(contentid: string): { source: SourceId; nativeId: string } | null {
  if (/^\d+$/.test(contentid)) return { source: 'kcisa', nativeId: contentid }
  const [, prefix, nativeId] = contentid.match(/^(\w+)-(\w+)$/) ?? []
  const source = SOURCE_IDS.find(id => id === prefix && id !== 'kcisa')
  return source ? { source, nativeId } : null
}
