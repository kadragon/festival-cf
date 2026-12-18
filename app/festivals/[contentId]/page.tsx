import { fetchFestivalDetail } from '@/lib/tourApi'
import DetailHero from '@/components/DetailHero'
import InfoTable from '@/components/InfoTable'
import { notFound } from 'next/navigation'

interface Props {
  params: Promise<{ contentId: string }>
}

export default async function FestivalDetail({ params }: Props) {
  const { contentId } = await params
  const common = await fetchFestivalDetail(contentId)
  if (!common) notFound()

  const overview = common.overview.replace(/<[^>]+>/g, '').trim()

  return (
    <main>
      <DetailHero common={common} />
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-8">
        {overview && (
          <section>
            <h2 className="mb-3 border-b-2 border-ink pb-2 font-display text-lg text-ink">행사 소개</h2>
            <p className="whitespace-pre-line font-serif text-[15px] leading-[1.85] text-ink/80">
              {overview}
            </p>
          </section>
        )}
        <InfoTable common={common} />
      </div>
    </main>
  )
}
