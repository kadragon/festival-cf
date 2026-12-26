import type { Metadata } from 'next'
import { Black_Han_Sans } from 'next/font/google'
import { connection } from 'next/server'
import HeaderDate from '@/components/HeaderDate'
import { todayStr } from '@/lib/date'
import { ServerClock } from '@/lib/useToday'
import './globals.css'

const blackHanSans = Black_Han_Sans({
  weight: '400',
  variable: '--font-black-han',
  display: 'swap',
  preload: false,
})

export const metadata: Metadata = {
  title: '축제소식 — 전국 축제와 공연',
  description: '오늘부터 이번 주말, 다음 주까지 전국의 축제와 공연을 날짜와 지역별로 찾아보세요.',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection()
  return (
    <html lang="ko">
      <body className={blackHanSans.variable}>
        <ServerClock now={Date.now()}>
          <header className="wrap flex items-center justify-between text-[15px] text-ink-soft">
            <a href="/" className="wordmark">축제소식</a>
            <HeaderDate requestDate={todayStr()} />
          </header>
          {children}
        </ServerClock>
      </body>
    </html>
  )
}
