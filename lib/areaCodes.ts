// Region labels shared by every source. The code doubles as the `area` query value.
export const AREA_CODES = [
  { code: '', name: '전국' },
  ...['서울', '인천', '대전', '대구', '부산', '울산', '세종', '경기', '강원', '충북', '충남',
    '경북', '경남', '전북', '전남광주통합', '제주'].map(name => ({ code: name, name })),
]

/** The region an `area` query value selects. An unsupported value selects every region (''). */
export function regionFromQuery(area: string): string {
  return AREA_CODES.some(({ code }) => code === area) ? area : ''
}

const ADDRESS_PREFIXES: [RegExp, string][] = [
  [/^서울/, '서울'], [/^인천/, '인천'], [/^대전/, '대전'], [/^대구/, '대구'], [/^부산/, '부산'],
  [/^울산/, '울산'], [/^세종/, '세종'], [/^경기/, '경기'], [/^강원/, '강원'],
  [/^(충북|충청북도)/, '충북'], [/^(충남|충청남도)/, '충남'],
  [/^(경북|경상북도)/, '경북'], [/^(경남|경상남도)/, '경남'],
  [/^(전북|전라북도)/, '전북'], [/^제주/, '제주'],
  // Bare "광주시" is the city in Gyeonggi, so only the metropolitan forms match.
  [/^(전남|전라남도|광주광역시|광주(?=\s|$))/, '전남광주통합'],
]

export function regionFromAddress(address: string): string {
  const text = address.trim()
  return ADDRESS_PREFIXES.find(([prefix]) => prefix.test(text))?.[1] ?? ''
}

// 광주(29), 전남(46), 강원(42) and 전북(45) were renumbered. Old rows can still carry the old code.
const LEGAL_DONG_REGIONS: Record<string, string> = {
  '11': '서울', '12': '전남광주통합', '26': '부산', '27': '대구', '28': '인천', '29': '전남광주통합',
  '30': '대전', '31': '울산', '36': '세종', '41': '경기', '42': '강원', '43': '충북', '44': '충남',
  '45': '전북', '46': '전남광주통합', '47': '경북', '48': '경남', '50': '제주', '51': '강원', '52': '전북',
}

export function regionFromLegalDong(code: string): string {
  return LEGAL_DONG_REGIONS[code.slice(0, 2)] ?? ''
}
