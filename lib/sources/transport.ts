import { getCloudflareContext } from '@opennextjs/cloudflare'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { NotConfiguredError } from './types'

// Single source of truth for the server-side keys the sources use.
const CF_ENV_KEYS = [
  'DATA_GO_KR_APIKEY', 'OPEN_DATA_API_PROXY_URL', 'OPEN_DATA_X_API_KEY', 'KOPIS_API_KEY',
] as const

type SourceEnv = Partial<Record<(typeof CF_ENV_KEYS)[number], string>>

// .dev.vars values are exposed via getCloudflareContext().env during `next dev`,
// and via process.env on the deployed Worker. Read both so the same code works
// in dev and prod. async: true is required from RSC/SSG paths in dev.
// CF env wins over process.env, allowing .dev.vars to override host env in dev.
let cachedEnv: SourceEnv | null = null
export async function readEnv(): Promise<SourceEnv> {
  if (cachedEnv) return cachedEnv
  let cf: Record<string, unknown> = {}
  try {
    const { env } = await getCloudflareContext({ async: true })
    cf = (env || {}) as unknown as Record<string, unknown>
  } catch (err) {
    // Expected when not in Workers runtime (e.g. pure Node dev or unit tests).
    // Only log genuinely unexpected errors so SDK bugs don't disappear silently.
    if (!(err instanceof Error) || !err.message.toLowerCase().includes('cloudflare')) {
      console.warn('[sources] getCloudflareContext failed, falling back to process.env:', err)
    }
  }
  const env: SourceEnv = {}
  for (const key of CF_ENV_KEYS) {
    const value = typeof cf[key] === 'string' ? cf[key] : process.env[key]
    if (value) env[key] = value
  }
  cachedEnv = env
  return env
}

/**
 * `detail` responses go through the Next.js data cache, which persists in KV.
 * `collect` has its own snapshot, and `live` is for a source that forbids storage.
 */
export type RequestMode = 'collect' | 'detail' | 'live'

// A 1,000-row page takes longer than a single record.
const TIMEOUTS = { collect: 10_000, detail: 5000, live: 5000 }

function cachePolicy(mode: RequestMode): RequestInit {
  return mode === 'detail' ? { next: { revalidate: 300 } } : { cache: 'no-store' }
}

/** A failure that another route or attempt may avoid: a timeout, a network error or HTTP 5xx. */
class RetryableError extends Error {}

/**
 * Fetch text after checking the HTTP status. Request URLs carry service keys,
 * so errors name only the source, the status and the exception type.
 */
async function getText(
  source: string, url: string, mode: RequestMode, headers?: HeadersInit
): Promise<string> {
  let res: Response
  let body: string
  try {
    res = await fetch(url, { ...cachePolicy(mode), headers, signal: AbortSignal.timeout(TIMEOUTS[mode]) })
    body = await res.text()
  } catch (err) {
    throw new RetryableError(`${source} ${err instanceof Error ? err.name : 'request failed'}`)
  }
  if (res.status >= 500) throw new RetryableError(`${source} HTTP ${res.status}`)
  if (!res.ok) {
    // data.go.kr explains a refusal with a number: 20 denied, 22 daily limit, 30 unregistered key.
    const reason = body.match(/returnReasonCode\W+(\d{1,3})\b/)?.[1]
    throw new Error(`${source} HTTP ${res.status}${reason ? ` reason ${reason}` : ''}`)
  }
  return body
}

/** Run once more after a retryable failure. */
export async function getTextWithRetry(source: string, url: string, mode: RequestMode): Promise<string> {
  try {
    return await getText(source, url, mode)
  } catch (err) {
    if (!(err instanceof RetryableError)) throw err
    console.warn('[sources] retrying:', err.message)
    return getText(source, url, mode)
  }
}

/** Direct URL of a data.go.kr operation. The service key is stored URL-encoded. */
function directUrl(base: string, params: Record<string, string>, key: string) {
  return `${base}?${new URLSearchParams(params)}&serviceKey=${key}`
}

/**
 * Call an apis.data.go.kr operation through the configured proxy, then directly
 * when the proxy cannot serve it: a timeout, HTTP 5xx, or HTTP 404 for a
 * dataset missing from the proxy's allowlist.
 */
export async function requestGateway(
  source: string, path: string, params: Record<string, string>, mode: RequestMode
): Promise<string> {
  const env = await readEnv()
  const { OPEN_DATA_API_PROXY_URL: proxy, OPEN_DATA_X_API_KEY: proxyKey, DATA_GO_KR_APIKEY: key } = env
  if (Boolean(proxy) !== Boolean(proxyKey)) {
    throw new Error('Both OPEN_DATA_API_PROXY_URL and OPEN_DATA_X_API_KEY must be set together')
  }
  const direct = key && directUrl(`https://apis.data.go.kr${path}`, params, key)
  if (!proxy || !proxyKey) {
    if (!direct) throw new NotConfiguredError('DATA_GO_KR_APIKEY not configured')
    return getTextWithRetry(source, direct, mode)
  }
  try {
    return await getText(source, `${proxy.replace(/\/$/, '')}${path}?${new URLSearchParams(params)}`, mode, {
      'x-api-key': proxyKey,
    })
  } catch (err) {
    const unavailable = err instanceof RetryableError || (err instanceof Error && err.message.endsWith('HTTP 404'))
    if (!direct || !unavailable) throw err
    console.warn('[sources] proxy unavailable, using direct access:', err.message)
    return getText(source, direct, mode)
  }
}

/** Call an api.data.go.kr standard dataset. The proxy does not cover this host. */
export async function requestStandard(
  source: string, dataset: string, params: Record<string, string>
): Promise<string> {
  const { DATA_GO_KR_APIKEY: key } = await readEnv()
  if (!key) throw new NotConfiguredError('DATA_GO_KR_APIKEY not configured')
  return getTextWithRetry(source, directUrl(`https://api.data.go.kr/openapi/${dataset}`, params, key), 'collect')
}

export function parseJson(source: string, text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // The parser message would quote the body, and a gateway error can echo the request.
    throw new Error(`${source} returned invalid JSON`)
  }
}

const parser = new XMLParser({
  parseTagValue: false, isArray: name => ['item', 'db', 'relate'].includes(name),
})

export function parseXml(source: string, xml: string) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error(`${source} returned invalid XML`)
  }
  return parser.parse(xml)
}

export interface Page<T> {
  rows: T[]
  hasMore: boolean
  /** Set when the source reports a total, so no request goes past the end. */
  lastPage?: number
}

/** Read pages in small parallel batches until the source runs out or `maxPages` is reached. */
export async function collectPages<T>(
  fetchPage: (page: number) => Promise<Page<T>>, maxPages: number, batch = 4
): Promise<{ rows: T[]; truncated: boolean }> {
  const first = await fetchPage(1)
  const rows = [...first.rows]
  const limit = Math.min(maxPages, first.lastPage ?? maxPages)
  let hasMore = first.hasMore
  for (let next = 2; hasMore && next <= limit; next += batch) {
    const size = Math.min(batch, limit - next + 1)
    const pages = await Promise.all(Array.from({ length: size }, (_, i) => fetchPage(next + i)))
    for (const page of pages) rows.push(...page.rows)
    hasMore = pages.every(page => page.hasMore)
  }
  return { rows, truncated: hasMore }
}
