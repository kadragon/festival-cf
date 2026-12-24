import { ALL_ENTITIES, EntityDecoder } from '@nodable/entities'

export type Fields = Record<string, unknown>

const decoder = new EntityDecoder({ namedEntities: ALL_ENTITIES })

export const decodeEntities = (value: string): string => decoder.decode(value)

/** A trimmed string. Empty fields arrive as null, '' or a single space. */
export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
}

export function webUrl(value?: string): string {
  return value && /^https?:\/\//i.test(value) && URL.canParse(value) ? value : ''
}

export const imageUrl = (value: unknown) => webUrl(text(value)).replace(/^http:/i, 'https:')

/** The first web address in free text, an HTML anchor or a bare domain. */
export function linkFrom(value: unknown): string {
  const raw = decodeEntities(text(value))
  const found = raw.match(/https?:\/\/[^\s"'<>]+/i)?.[0]
  if (found) return webUrl(found)
  const bare = raw.match(/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s"'<>]*)?$/i)?.[0]
  return bare ? webUrl(`http://${bare}`) : ''
}
