import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { item, type CollectResult } from './sources/types'

const store = new Map<string, string>()
const pending: Promise<unknown>[] = []
const kv = {
  get: vi.fn(async (key: string) => JSON.parse(store.get(key) ?? 'null')),
  put: vi.fn(async (key: string, value: string) => { store.set(key, value) }),
}
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({ env: { NEXT_INC_CACHE_KV: kv }, ctx: { waitUntil: (p: Promise<unknown>) => pending.push(p) } }),
}))

const HOUR = 3_600_000
const START = new Date('2026-12-24T00:00:00Z')
const rows = (id: string): CollectResult => ({
  items: [item({ contentid: id, title: id, sources: ['fstvl'] })], truncated: false,
})
const collect = vi.fn<() => Promise<CollectResult>>()

// A fresh module has empty memory, like a new Worker isolate.
async function load() {
  vi.resetModules()
  const { loadSource } = await import('./snapshot')
  return loadSource('fstvl', { ttl: HOUR, collect })
}

beforeEach(() => {
  vi.useFakeTimers({ now: START })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  store.clear()
  pending.length = 0
  collect.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('collects once, records the time and serves the snapshot until it expires', async () => {
  collect.mockResolvedValue(rows('a'))
  expect(await load()).toMatchObject({ state: 'ok', collectedAt: START.toISOString(), items: [{ contentid: 'a' }] })
  vi.setSystemTime(START.getTime() + HOUR - 1)
  expect(await load()).toMatchObject({ state: 'ok', collectedAt: START.toISOString() })
  expect(collect).toHaveBeenCalledTimes(1)
})

it('tells an empty result from a failure', async () => {
  collect.mockResolvedValueOnce({ items: [], truncated: false })
  expect(await load()).toMatchObject({ state: 'empty', collectedAt: START.toISOString() })
  store.clear()
  collect.mockRejectedValueOnce(new Error('down'))
  expect(await load()).toMatchObject({ state: 'error', collectedAt: null, items: [] })
})

it('serves an aging snapshot at once and refreshes it in the background', async () => {
  collect.mockResolvedValueOnce(rows('a')).mockResolvedValueOnce(rows('b'))
  await load()
  vi.setSystemTime(START.getTime() + HOUR)
  expect(await load()).toMatchObject({ state: 'ok', items: [{ contentid: 'a' }] })
  await Promise.all(pending)
  expect(await load()).toMatchObject({ state: 'ok', items: [{ contentid: 'b' }] })
})

it('keeps the last good items as stale after a failure and backs off before retrying', async () => {
  collect.mockResolvedValueOnce(rows('a')).mockRejectedValue(new Error('down'))
  await load()
  vi.setSystemTime(START.getTime() + 5 * HOUR)
  const stale = { state: 'stale', collectedAt: START.toISOString(), items: [{ contentid: 'a' }] }
  expect(await load()).toMatchObject(stale)
  expect(await load()).toMatchObject(stale)
  expect(collect).toHaveBeenCalledTimes(2)
  vi.setSystemTime(START.getTime() + 5 * HOUR + 10 * 60_000)
  collect.mockResolvedValue(rows('b'))
  expect(await load()).toMatchObject({ state: 'ok', items: [{ contentid: 'b' }] })
})

it('stops waiting for a slow source without losing the collection', async () => {
  let finish = (_: CollectResult) => {}
  collect.mockReturnValue(new Promise(resolve => { finish = resolve }))
  const first = load()
  await vi.advanceTimersByTimeAsync(4_000)
  expect(await first).toMatchObject({ state: 'pending', items: [] })
  finish(rows('a'))
  await Promise.all(pending)
  expect(await load()).toMatchObject({ state: 'ok', items: [{ contentid: 'a' }] })
})

it('marks expired rows stale at the wait limit and keeps the refresh running', async () => {
  const refresh = Promise.withResolvers<CollectResult>()
  collect.mockResolvedValueOnce(rows('old')).mockReturnValueOnce(refresh.promise)
  await load()
  vi.setSystemTime(START.getTime() + 3 * HOUR)
  const waiting = load()
  await vi.advanceTimersByTimeAsync(4_000)
  expect(await waiting).toMatchObject({ state: 'stale', collectedAt: START.toISOString(), items: [{ contentid: 'old' }] })
  refresh.resolve(rows('new'))
  await Promise.all(pending)
  expect(await load()).toMatchObject({ state: 'ok', items: [{ contentid: 'new' }] })
})

it('serves a completed collection at the deadline while KV is still writing it', async () => {
  let finish = () => {}
  kv.put.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  collect.mockResolvedValue(rows('ready'))
  const first = load()
  await vi.advanceTimersByTimeAsync(4_000)
  const result = await first
  finish()
  await Promise.all(pending)
  expect(result).toMatchObject({ state: 'ok', items: [{ contentid: 'ready' }] })
})

it('checks for a first collection completed during the last polling interval', async () => {
  vi.resetModules()
  const { loadSource } = await import('./snapshot')
  let finish = (_: CollectResult) => {}
  collect.mockReturnValue(new Promise(resolve => { finish = resolve }))
  const options = { ttl: HOUR, collect }
  const first = loadSource('fstvl', options)
  await vi.advanceTimersByTimeAsync(100)
  const second = loadSource('fstvl', options)
  await vi.advanceTimersByTimeAsync(3_950)
  expect(await first).toMatchObject({ state: 'pending' })
  finish(rows('ready'))
  await vi.advanceTimersByTimeAsync(50)
  expect(await second).toMatchObject({ state: 'ok', items: [{ contentid: 'ready' }] })
})

it('collects once for requests that arrive during the first collection', async () => {
  let finish = (_: CollectResult) => {}
  collect.mockReturnValue(new Promise(resolve => { finish = resolve }))
  vi.resetModules()
  const { loadSource } = await import('./snapshot')
  const options = { ttl: HOUR, collect }
  const first = loadSource('fstvl', options)
  await vi.advanceTimersByTimeAsync(500)
  const second = loadSource('fstvl', options)
  await vi.advanceTimersByTimeAsync(500)
  finish(rows('a'))
  await vi.advanceTimersByTimeAsync(200)
  expect(await first).toMatchObject({ state: 'ok' })
  expect(await second).toMatchObject({ state: 'ok', items: [{ contentid: 'a' }] })
  expect(collect).toHaveBeenCalledTimes(1)
})

it('does not let a late failure overwrite a newer success from another isolate', async () => {
  let fail = (_: Error) => {}
  collect.mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
  const slow = load()
  await vi.advanceTimersByTimeAsync(1000)
  collect.mockResolvedValueOnce(rows('a'))
  await load()
  fail(new Error('down'))
  expect(await slow).toMatchObject({ state: 'ok', items: [{ contentid: 'a' }] })
  expect(await load()).toMatchObject({ state: 'ok', items: [{ contentid: 'a' }] })
})

it('leaves the stored items alone when a failure cannot see a newer success yet', async () => {
  let fail = (_: Error) => {}
  collect.mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
  const slow = load()
  await vi.advanceTimersByTimeAsync(1000)
  collect.mockResolvedValueOnce(rows('a'))
  await load()
  // KV is eventually consistent, so the failing Worker still reads nothing.
  kv.get.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
  fail(new Error('down'))
  expect(await slow).toMatchObject({ state: 'error' })
  expect(await load()).toMatchObject({ state: 'ok', items: [{ contentid: 'a' }] })
})

it('reports a source without a key as disabled and stores nothing', async () => {
  collect.mockImplementation(async () => {
    const { NotConfiguredError } = await import('./sources/types')
    throw new NotConfiguredError('no key')
  })
  expect(await load()).toMatchObject({ state: 'disabled', items: [] })
  expect(store.size).toBe(0)
})

it('still serves events when KV fails', async () => {
  kv.get.mockRejectedValueOnce(new Error('kv'))
  kv.put.mockRejectedValueOnce(new Error('kv'))
  collect.mockResolvedValue(rows('a'))
  expect(await load()).toMatchObject({ state: 'ok', items: [{ contentid: 'a' }] })
})
