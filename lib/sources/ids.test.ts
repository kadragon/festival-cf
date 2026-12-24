import { expect, it } from 'vitest'
import { eventId, parseEventId } from './ids'
import { SOURCE_IDS } from './types'

it.each(SOURCE_IDS)('reads back the IDs it makes for %s', source => {
  expect(parseEventId(eventId(source, '123'))).toEqual({ source, nativeId: '123' })
})

it('keeps the published link formats', () => {
  expect(SOURCE_IDS.map(source => eventId(source, '1'))).toEqual(['tour-1', 'fstvl-1', '1', 'kopis-1', 'event-1'])
})

it.each(['', 'tour', 'tour-', '-1', 'kcisa-1', 'constructor-1', 'tour-1-2', 'tour-1/../2', 'TOUR-1', 'tour-1\n'])(
  'rejects %j', id => { expect(parseEventId(id)).toBeNull() })
