import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import DetailHero from '@/components/DetailHero'
import InfoTable from '@/components/InfoTable'
import { formatKstTime } from '@/lib/date'
import { stripTags } from '@/lib/sources/fields'
import { fetchFestivalDetail, SOURCES } from '@/lib/tourApi'

interface Props {
  params: Promise<{ contentId: string }>
}

export default async function FestivalDetail({ params }: Props) {
  const { contentId } = await params
  const result = await fetchFestivalDetail(contentId)
  if (result.state === 'missing') notFound()
  if (result.state === 'retired') {
    return (
      <main className="mx-auto max-w-3xl px-4 py-24 text-center">
        <h1 className="mb-3 font-display text-2xl text-ink">더 이상 볼 수 없는 행사입니다</h1>
        <p className="mb-6 font-serif text-sm leading-relaxed text-ink-soft">
          이 행사 정보를 제공하던 문화포털이 2027년 2월 12일 문을 닫았습니다.
        </p>
        <Link href="/" className="text-vermilion underline">지금 열리는 행사 보기</Link>
      </main>
    )
  }

  const { detail: common, storedAt } = result
  const overview = stripTags(common.overview).trim()

  return (
    <main>
      <DetailHero common={common} />
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-8">
        {storedAt && (
          <p role="status" className="border-l-4 border-marigold bg-card px-4 py-3 font-serif text-sm text-ink-soft">
            최신 정보를 받지 못해 {formatKstTime(storedAt)}에 받은 오래된 정보를 보여 드립니다.
          </p>
        )}
        {common.firstimage && common.imageWhole && (
          <div className="relative h-[28rem] w-full">
            <Image src={common.firstimage} alt={common.title} fill sizes="(max-width: 768px) 100vw, 768px" className="object-contain" />
          </div>
        )}
        {overview && (
          <section>
            <h2 className="mb-3 border-b-2 border-ink pb-2 font-display text-lg text-ink">행사 소개</h2>
            <p className="whitespace-pre-line font-serif text-[15px] leading-[1.85] text-ink/80">
              {overview}
            </p>
          </section>
        )}
        <InfoTable common={common} />
        <p className="font-mono text-[11px] text-ink-soft">
          출처: {common.sources.map(id => SOURCES[id].name).join(', ')}
        </p>
      </div>
    </main>
  )
}
