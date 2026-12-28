'use client'

import { useLayoutEffect, useOptimistic, useRef, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AREA_CODES } from '@/lib/areaCodes'
import { cn } from '@/lib/cn'
import { weekday } from '@/lib/date'
import { DATES, KINDS, dateRange, filterParams, type Filters } from '@/lib/festivals'

interface Props {
  filters: Filters
  today: string
  days: { day: string; count?: number }[]
}

// Tab can leave a partly visible button clipped at the edge of a scrollable row.
function revealFilter({ currentTarget }: React.FocusEvent<HTMLButtonElement>) {
  if (currentTarget.matches(':focus-visible')) {
    currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}

export default function AreaFilter({ filters, today, days }: Props) {
  const router = useRouter()
  const anchor = useRef<HTMLDivElement>(null)
  const returnToResults = useRef(false)
  const [pending, startTransition] = useTransition()
  const [selected, setSelected] = useOptimistic(filters)
  const { from, to } = dateRange(selected, today)

  // A sticky element's own position no longer tells us where the results begin.
  useLayoutEffect(() => {
    if (pending || !returnToResults.current) return
    returnToResults.current = false
    anchor.current?.scrollIntoView({ block: 'start' })
  }, [pending, filters])

  function select(change: Partial<Filters>) {
    const next = { ...selected, ...change }
    returnToResults.current = (anchor.current?.getBoundingClientRect().top ?? 0) < 0
    startTransition(() => {
      setSelected(next)
      router.push(`/?${filterParams(next)}`, { scroll: false })
    })
  }

  return (
    <>
      <div ref={anchor} />
      <div className="filters" aria-busy={pending}>
        <div className="wrap filter-layout">
          <div className="presets" role="group" aria-label="기간">
            {(Object.keys(DATES) as Filters['date'][]).map(date => (
              <button key={date} onFocus={revealFilter} className="chip" aria-pressed={!selected.day && selected.date === date}
                onClick={() => select({ date, day: '' })}>{DATES[date]}</button>
            ))}
          </div>
          <div className="days" role="group" aria-label="날짜별 행사 수">
            {days.map(({ day, count }) => (
              <button key={day} onFocus={revealFilter} aria-pressed={selected.day === day}
                aria-label={`${Number(day.slice(4, 6))}월 ${Number(day.slice(6))}일 ${weekday(day)}요일${count === undefined ? '' : ` ${count}건`}`}
                className={cn(weekday(day) === '일' && 'sunday', to && day >= from && day <= to && 'in-range')}
                onClick={() => select({ day: selected.day === day ? '' : day })}>
                {weekday(day)}<b>{Number(day.slice(6))}</b>{count === undefined ? '—' : `${count}건`}
              </button>
            ))}
          </div>
          <div className="regions" role="group" aria-label="지역">
            {AREA_CODES.map(({ code, name }) => (
              <button key={code} aria-pressed={selected.area === code} onClick={() => select({ area: code })}>
                {name}
              </button>
            ))}
          </div>
          <select aria-label="지역" value={selected.area} onChange={e => select({ area: e.target.value })}>
            {AREA_CODES.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </select>
          <div className="kinds" role="group" aria-label="행사 종류">
            {(Object.keys(KINDS) as Filters['kind'][]).map(kind => (
              <button key={kind} aria-pressed={selected.kind === kind} onClick={() => select({ kind })}>
                {KINDS[kind]}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
