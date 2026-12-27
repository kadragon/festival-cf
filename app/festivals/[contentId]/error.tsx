'use client'

import { startTransition, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

interface Props {
  error: Error & { digest?: string }
  reset: () => void
}

export default function FestivalDetailError({ error, reset }: Props) {
  const router = useRouter()

  useEffect(() => {
    console.error('[FestivalDetail]', error)
  }, [error])

  function handleReset() {
    startTransition(() => {
      router.refresh()
      reset()
    })
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-4">
      <div role="alert" className="text-center">
        <h1 className="mb-2 font-bold text-xl text-ink">행사 정보를 불러오지 못했습니다</h1>
        <p className="text-sm text-ink-soft">
          잠시 후 다시 시도해 주세요
        </p>
      </div>
      <div className="flex gap-3">
        <button
          autoFocus
          onClick={handleReset}
          className="action primary"
        >
          다시 시도
        </button>
        <Link
          href="/"
          className="action"
        >
          목록으로
        </Link>
      </div>
    </main>
  )
}
