export default function CardSkeleton() {
  return (
    <div className="wrap py-6 text-ink-soft" role="status">
      행사 목록을 불러오는 중입니다.
      <div className="mt-4 h-28 rounded-xl bg-mist motion-safe:animate-pulse" />
    </div>
  )
}
