export function PageSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div
      role="status"
      aria-label="Loading page"
      className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2">
          <div className="h-7 w-44 animate-pulse rounded-xl bg-divider/55" />
          <div className="h-3.5 w-64 max-w-full animate-pulse rounded-full bg-divider/40" />
        </div>
        <div className="h-10 w-32 animate-pulse rounded-full bg-divider/45" />
      </div>

      <div className="h-28 w-full animate-pulse rounded-[24px] border border-white/60 bg-white/60" />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }).map((_, idx) => (
          <div
            key={idx}
            className="h-44 animate-pulse rounded-[24px] border border-white/60 bg-white/65"
          />
        ))}
      </div>
    </div>
  );
}
