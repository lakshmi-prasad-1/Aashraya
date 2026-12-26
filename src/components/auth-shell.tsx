import type { ReactNode } from "react";

/**
 * The crest is a square picture with its own cream paper background (the same colour as the page),
 * so on cream it sits flat, and inside a round frame on the green panel it reads as a medallion.
 */
function Crest({ className = "" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/aashraya-crest.svg" alt="Aashraya, a place of shelter" width={512} height={512} fetchPriority="high" className={className} />;
}

/** A thin rule with a small diamond in the middle, like the marks on the crest. */
function Rule({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`flex items-center gap-3 ${className}`}>
      <span className="h-px flex-1 bg-current opacity-30" />
      <span className="h-1.5 w-1.5 rotate-45 bg-current opacity-70" />
      <span className="h-px flex-1 bg-current opacity-30" />
    </div>
  );
}

/** Frame for sign-in style pages: the crest on a quiet green panel (desktop only), the form on paper. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-zinc-50 lg:grid-cols-[5fr_6fr]">
      <aside className="hidden bg-[#1d382b] p-5 text-[#e1eadb] lg:block">
        {/* A double rule inside the edge, like the rings round the crest. */}
        <div className="relative flex h-full flex-col items-center justify-center rounded-sm border border-[#e1eadb]/30 px-10 py-12">
          <div aria-hidden="true" className="pointer-events-none absolute inset-1.5 rounded-sm border border-[#e1eadb]/15" />

          <div className="auth-rise flex w-full max-w-sm flex-col items-center text-center">
            <Crest className="aspect-square w-full max-w-[22rem] rounded-full shadow-[0_0_0_6px_rgb(225_234_219_/_0.14),0_24px_60px_-20px_rgb(0_0_0_/_0.55)] xl:max-w-[25rem]" />
            <Rule className="mt-10 w-40 text-[#e1eadb]" />
            <p className="mt-6 text-balance font-display text-2xl leading-snug">Rooms, rent and residents, kept in order.</p>
            <p className="mt-3 text-balance text-sm leading-6 text-[#e1eadb]/70">For PG and hostel owners and the people who run the day-to-day.</p>
          </div>
        </div>
      </aside>

      <main className="flex items-center justify-center px-6 py-10 sm:px-10">
        <div className="auth-rise w-full max-w-sm">
          <Crest className="mx-auto -mt-2 mb-2 aspect-square w-40 lg:hidden" />

          <div className="text-center lg:text-left">
            <h1 className="font-display text-3xl font-medium tracking-tight text-zinc-900 sm:text-4xl">{title}</h1>
            {subtitle ? <p className="mt-2 text-balance text-sm leading-6 text-zinc-600">{subtitle}</p> : null}
          </div>

          <Rule className="my-7 text-[#34563f]" />

          {children}
        </div>
      </main>
    </div>
  );
}
