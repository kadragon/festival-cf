// All "today" logic is pinned to Korea Standard Time (UTC+9, no DST). The
// Workers runtime runs in UTC, so using UTC getters directly would make the
// date lag KST by a day between 00:00 and 09:00 KST.
const KST_OFFSET_MS = 9 * 60 * 60 * 1000

function kstWallClockAsUtc(now = Date.now()): Date {
  return new Date(now + KST_OFFSET_MS)
}

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '')
}

function addDays(d: Date, days: number): Date {
  const next = new Date(d)
  next.setUTCDate(next.getUTCDate() + days)
  return next
}

export function todayStr(now = Date.now()): string {
  return toYmd(kstWallClockAsUtc(now))
}

/** The KST date `days` from today. Negative values go back. */
export function daysFromNowStr(days: number): string {
  return toYmd(addDays(kstWallClockAsUtc(), days))
}

/** Saturday and Sunday of the Mon-Sun week that holds `today`, as YYYYMMDD. */
export function weekendRange(today = todayStr()): { saturday: string; sunday: string } {
  const d = calendarDate(today)
  const sunday = addDays(d, (7 - d.getUTCDay()) % 7)
  return { saturday: toYmd(addDays(sunday, -1)), sunday: toYmd(sunday) }
}

/** YYYYMMDD → "MM.DD" */
export function formatMonthDay(yyyymmdd: string): string {
  if (!yyyymmdd || yyyymmdd.length < 8) return ''
  return `${yyyymmdd.slice(4, 6)}.${yyyymmdd.slice(6, 8)}`
}

export function formatDate(yyyymmdd: string): string {
  if (!yyyymmdd || yyyymmdd.length < 8) return ''
  return `${yyyymmdd.slice(0, 4)}.${yyyymmdd.slice(4, 6)}.${yyyymmdd.slice(6, 8)}`
}

/** ISO timestamp → "YYYY.MM.DD HH:mm" in KST */
export function formatKstTime(iso: string): string {
  const kst = new Date(Date.parse(iso) + KST_OFFSET_MS).toISOString()
  return `${kst.slice(0, 10).replace(/-/g, '.')} ${kst.slice(11, 16)}`
}

export function festivalStatus(start: string, end: string, today: string): 'ongoing' | 'upcoming' | 'ended' {
  if (end < today) return 'ended'
  if (start <= today) return 'ongoing'
  return 'upcoming'
}

function calendarDate(day: string) {
  return new Date(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`)
}

export function offsetDay(day: string, days: number) {
  return toYmd(addDays(calendarDate(day), days))
}

export function weekday(day: string) {
  return '일월화수목금토'[calendarDate(day).getUTCDay()]
}

export function shortDate(day: string) {
  return `${Number(day.slice(4, 6))}.${Number(day.slice(6))}(${weekday(day)})`
}

export function eventStatus(start: string, end: string, today: string) {
  const status = festivalStatus(start, end, today)
  if (status === 'ended') return '종료'
  const target = status === 'upcoming' ? start : end
  const days = (calendarDate(target).getTime() - calendarDate(today).getTime()) / 86400000
  if (status === 'upcoming') return days === 1 ? '내일 시작' : `${days}일 뒤 시작`
  if (days === 0) return start === end ? '오늘 하루' : '오늘 종료'
  if (days === 1) return '내일 종료'
  return days <= 15 ? `${days}일 남음` : '진행 중'
}
