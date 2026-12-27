import { describe, expect, it } from 'vitest'
import { mergeEvents } from './merge'
import { item, type SourceId, type SourceItem } from './sources/types'

function row(source: SourceId, contentid: string, fields: Partial<SourceItem> = {}) {
  return item({
    contentid, sources: [source], title: '해운대 빛축제', areacode: '부산', sigungucode: '해운대구',
    addr2: '해운대해수욕장', eventstartdate: '20261128', eventenddate: '20270110', ...fields,
  })
}
const ids = (items: { contentid: string }[]) => items.map(it => it.contentid)

describe('mergeEvents', () => {
  it('merges one festival from three sources, keeping the first ID and filling gaps', () => {
    const merged = mergeEvents([
      row('kcisa', '409616', { title: '제13회 해운대 빛축제', firstimage: 'https://img/k.jpg', addr2: '구남로' }),
      row('fstvl', 'fstvl-a', { title: '2026 해운대빛축제', tel: '051', mapx: '129', mapy: '35' }),
      row('tour', 'tour-1'),
    ])
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({
      contentid: 'tour-1', sources: ['tour', 'fstvl', 'kcisa'], addr2: '해운대해수욕장',
      tel: '051', mapx: '129', mapy: '35', firstimage: 'https://img/k.jpg',
    })
  })

  it('takes the image licence together with the image', () => {
    const [merged] = mergeEvents([
      row('tour', 'tour-1'), row('kopis', 'kopis-PF1', { firstimage: 'https://img/p.gif', imageWhole: true }),
    ])
    expect(merged).toMatchObject({ firstimage: 'https://img/p.gif', imageWhole: true })
  })

  it.each([
    ['another region', { areacode: '울산' }],
    ['another start date', { eventstartdate: '20261129' }],
    ['another end date', { eventenddate: '20270111' }],
    ['another title', { title: '해운대 모래축제' }],
    ['another district and venue', { sigungucode: '수영구', addr2: '광안리' }],
    ['an unknown region', { areacode: '' }],
  ])('keeps events with %s apart', (_, fields) => {
    expect(ids(mergeEvents([row('tour', 'tour-1'), row('fstvl', 'fstvl-a', fields)]))).toEqual(['tour-1', 'fstvl-a'])
  })

  it('keeps events at a matching venue apart when neither source identifies the region', () => {
    const place = { areacode: '', sigungucode: '', addr2: '시민회관' }
    expect(mergeEvents([row('kopis', 'kopis-PF1', place), row('event', 'event-a', place)])).toHaveLength(2)
  })

  it('needs the same venue for performances even in one district', () => {
    const show = { title: '호두까기인형', sigungucode: '강남구', areacode: '서울' }
    const items = [
      row('kopis', 'kopis-PF1', { ...show, title: '호두까기인형 [서울]', addr2: '예술의전당 오페라극장' }),
      row('event', 'event-a', { ...show, addr2: '예술의전당' }),
      row('event', 'event-b', { ...show, addr2: '강남문화회관' }),
    ]
    const merged = mergeEvents(items)
    expect(ids(merged)).toEqual(['kopis-PF1', 'event-b'])
    expect(merged[0].sources).toEqual(['kopis', 'event'])
  })

  it('requires a shared venue when only one source calls the event a festival', () => {
    const merged = mergeEvents([
      row('tour', 'tour-1', { addr2: '' }),
      row('event', 'event-a', { addr2: '문화회관' }),
    ])
    expect(ids(merged)).toEqual(['tour-1', 'event-a'])
  })

  it('allows district differences for a shared festival site or an exact venue match', () => {
    const site = { title: '빛 축제', areacode: '서울' }
    expect(mergeEvents([
      row('fstvl', 'fstvl-a', { ...site, sigungucode: '종로구', addr2: '청계천 일원' }),
      row('kcisa', '12', { ...site, sigungucode: '중구', addr2: '청계천' }),
    ])).toHaveLength(1)
    expect(mergeEvents([
      row('event', 'event-a', { sigungucode: '중구', addr2: '해운대문화회관' }),
      row('event', 'event-b', { sigungucode: '해운대구', addr2: '해운대 문화회관' }),
    ])).toHaveLength(1)
  })

  it('keeps performances in different cities apart despite a shared venue name', () => {
    const show = { title: '가족 음악회', areacode: '경기', addr2: '시민회관' }
    const merged = mergeEvents([
      row('event', 'event-a', { ...show, sigungucode: '수원시' }),
      row('event', 'event-b', { ...show, sigungucode: '안양시', addr2: '안양시민회관' }),
      row('event', 'event-c', { ...show, sigungucode: '수원시', addr2: '수원시민회관' }),
    ])
    expect(ids(merged)).toEqual(['event-a', 'event-b'])
  })

  it('merges a repeated standard data row, which has no ID of its own', () => {
    const merged = mergeEvents([row('fstvl', 'fstvl-a'), row('fstvl', 'fstvl-b', { addr2: '해운대해수욕장 일원' })])
    expect(merged).toHaveLength(1)
    expect(merged[0].sources).toEqual(['fstvl'])
  })

  it('keeps different editions apart but accepts a missing one', () => {
    const titled = (title: string) => mergeEvents([
      row('tour', 'tour-1', { title: '제12회 정기연주회' }), row('fstvl', 'fstvl-a', { title })])
    expect(titled('제3회 정기연주회')).toHaveLength(2)
    expect(titled('정기연주회')).toHaveLength(1)
  })

  const tagged = (...tags: string[]) => ids(mergeEvents(tags.map((tag, i) =>
    row('event', `event-${i}`, { title: `제10회 송년음악회 ${tag}`.trim() }))))

  it.each([['[오전]', '[오후]'], ['[서울 오전]', '[서울 오후]'], ['[1부]', '［2부］'], ['[1회]', '[2회]'], ['[서울14시]', '[서울18시]']])(
    'keeps shows apart when only the bracket suffix differs: %s and %s', (a, b) => {
      expect(tagged(a, b)).toEqual(['event-0', 'event-1'])
      expect(tagged('[서울]', a, b, a)).toEqual(['event-0', 'event-2'])
    })

  it.each([
    ['[대학로]', ''], ['[대학로]', '[서울]'], ['[서울]', '[오전]'], ['[오전]', '[ 오전 ]'], ['[2026]', '[제10회]'],
    ['[서울특별시]', '[오전]'], ['[충청북도]', '[오전]'], ['[제주도]', '[오전]'], ['[서울/오전]', '[오전]'],
  ])('merges titles with the suffixes "%s" and "%s"', (a, b) => {
    expect(tagged(a, b)).toEqual(['event-0'])
    expect(tagged(b, a)).toEqual(['event-0'])
  })

  it.each(['[수원]', '[경기 수원]', '[수원시]'])('reads %s as the district of the event', tag => {
    const suwon = { areacode: '경기', addr2: '경기아트센터' }
    expect(mergeEvents([
      row('kopis', 'kopis-PF1', { ...suwon, title: `송년음악회 ${tag}`, sigungucode: '' }),
      row('event', 'event-a', { ...suwon, title: '송년음악회 [오후]', sigungucode: '수원시' }),
    ])).toHaveLength(1)
  })

  it('does not read a single letter as a district', () => {
    const cast = (tag: string) => row('event', `event-${tag}`, { title: `송년음악회 [${tag}]`, sigungucode: '남구' })
    expect(mergeEvents([cast('남'), cast('여')])).toHaveLength(2)
  })

  it('remembers an edition that the kept title lacks', () => {
    const merged = mergeEvents([
      row('tour', 'tour-1', { title: '정기연주회' }), row('fstvl', 'fstvl-a', { title: '제3회 정기연주회' }),
      row('kcisa', '12', { title: '제12회 정기연주회' })])
    expect(ids(merged)).toEqual(['tour-1', '12'])
  })

  it('never merges two IDs of one source but drops a repeated ID', () => {
    expect(ids(mergeEvents([row('tour', 'tour-1'), row('tour', 'tour-2'), row('tour', 'tour-1')])))
      .toEqual(['tour-1', 'tour-2'])
  })

  it('does not treat a title made only of a year and an edition as a match', () => {
    const items = [row('tour', 'tour-1', { title: '제3회 2026' }), row('fstvl', 'fstvl-a', { title: '제3회 2026' })]
    expect(mergeEvents(items)).toHaveLength(2)
  })
})
