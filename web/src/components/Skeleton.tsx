export function ActivityCardSkeleton() {
  return (
    <div className="bg-white rounded-2xl overflow-hidden" style={{ boxShadow: 'var(--shadow-card)' }}>
      {/* Header band */}
      <div className="skeleton h-[88px]" style={{ borderRadius: '16px 16px 0 0' }} />
      <div className="p-4 space-y-3">
        <div className="skeleton h-5 rounded-xl w-3/4" />
        <div className="skeleton h-4 rounded-xl w-1/2" />
        <div className="skeleton h-4 rounded-xl w-2/3" />
        <div className="skeleton h-4 rounded-xl w-1/3" />
        {/* Action button placeholder */}
        <div className="skeleton h-12 rounded-xl w-full mt-1" />
      </div>
    </div>
  );
}

export function SkeletonList({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-4">
      {Array.from({ length: count }).map((_, i) => (
        <ActivityCardSkeleton key={i} />
      ))}
    </div>
  );
}
