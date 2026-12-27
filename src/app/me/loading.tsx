/** Shown while the next portal screen is on its way. */
export default function Loading() {
  return (
    <div data-loading="true" role="status" aria-label="Loading" className="animate-pulse space-y-4">
      <div className="h-9 w-48 rounded-lg bg-zinc-200" />
      <div className="h-28 rounded-xl bg-zinc-200/70" />
      <div className="h-16 rounded-xl bg-zinc-200/70" />
      <div className="h-16 rounded-xl bg-zinc-200/70" />
    </div>
  );
}
