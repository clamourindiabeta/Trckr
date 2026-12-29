export default function YearGardenLoading() {
  return (
    <div
      role="status"
      aria-label="Loading Year Garden"
      className="fixed inset-0 z-0 flex flex-col items-center justify-center gap-3 bg-[#1b2a40] text-white/85"
    >
      <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/25 border-t-white" />
      <p className="text-xs font-medium tracking-wide text-white/75">
        Preparing your 3D garden…
      </p>
    </div>
  );
}
