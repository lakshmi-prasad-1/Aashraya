import { initials } from "@/lib/photos/photo-url";

/** A round photo, or the person's initials when there is none. Decorative: the name is always written beside it. */
export function Avatar({ name, src, className = "h-9 w-9 text-xs" }: { name: string; src: string | null; className?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- private picture, already small; the image optimizer has no access to it
    return <img src={src} alt="" loading="lazy" decoding="async" className={`shrink-0 rounded-full bg-zinc-100 object-cover ${className}`} />;
  }
  return <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full bg-blue-50 font-semibold text-blue-700 ${className}`}>{initials(name)}</span>;
}
