import { LogoMark } from "@/components/logo-mark";

/** The first thing on a person's home screen: which organization they are in, who they are and what they are there. */
export function IdentityBanner({ organization, person, role, logoSrc }: { organization: string; person: string; role: string; logoSrc?: string | null }) {
  return (
    <section aria-label="Your account" className="mb-6 flex items-center gap-4 rounded-2xl bg-[#1d382b] p-4 text-[#e1eadb] sm:p-5">
      <LogoMark src={logoSrc} className="h-14 w-14" />
      <div className="min-w-0">
        <p className="break-words font-display text-2xl font-medium leading-tight text-white sm:text-3xl">{organization}</p>
        <p className="mt-1 text-sm">{person} · <span className="font-semibold">{role}</span></p>
      </div>
    </section>
  );
}
