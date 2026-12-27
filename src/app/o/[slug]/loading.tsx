/**
 * Shown the moment a link is tapped, in place of the page, until the real page arrives. The menu and top bar stay put,
 * so the screen reacts at once instead of waiting on the server. The shape follows the pages: a title, a row of numbers,
 * then a list.
 */
function Block({ className }: { className: string }) {
  return <div className={`rounded-lg bg-zinc-200/70 motion-safe:animate-pulse ${className}`} />;
}

export default function Loading() {
  return (
    <div data-loading="true" role="status" aria-busy="true">
      <span className="sr-only">Loading</span>
      <div className="mb-8">
        <Block className="h-9 w-56 sm:h-10" />
        <Block className="mt-3 h-4 w-72 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
            <Block className="h-3.5 w-20" />
            <Block className="mt-3 h-7 w-28 max-w-full" />
          </div>
        ))}
      </div>
      <div className="mt-6 divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-4">
            <Block className="h-9 w-9 shrink-0" />
            <div className="min-w-0 flex-1">
              <Block className="h-4 w-1/2 max-w-xs" />
              <Block className="mt-2 h-3.5 w-1/3 max-w-[12rem]" />
            </div>
            <Block className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
