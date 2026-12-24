import { ALL_ENTITIES, EntityDecoder } from '@nodable/entities'

export type Fields = Record<string, unknown>

const decoder = new EntityDecoder({ namedEntities: ALL_ENTITIES })

export const decodeEntities = (value: string): string => decoder.decode(value)

/** A trimmed string. Empty fields arrive as null, '' or a single space. */
export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
}

// Descriptions also hold titles in angle brackets, such as <호두까기인형> or
// <A Midsummer Night's Dream>. So a tag needs a known name, and any text after
// the name must hold an attribute value.
const HTML_NAMES = [
  'a', 'abbr', 'article', 'b', 'big', 'blockquote', 'br', 'caption', 'center', 'col', 'colgroup', 'dd', 'del', 'div',
  'dl', 'dt', 'em', 'embed', 'figcaption', 'figure', 'font', 'h[1-6]', 'hr', 'i', 'iframe', 'img', 'ins', 'li', 'o:p',
  'ol', 'p', 'pre', 's', 'script', 'section', 'small', 'span', 'strike', 'strong', 'style', 'sub', 'sup', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'tt', 'u', 'ul',
].join('|')
const HTML_TAG = new RegExp(`<!--[\\s\\S]*?-->|</?(?:${HTML_NAMES})(?:\\s[^>=]*=[^>]*)?\\s*/?>`, 'gi')

/** Remove HTML tags and comments, and keep other text in angle brackets. */
export const stripTags = (value: string): string => value.replace(HTML_TAG, '')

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
