/**
 * A logo in a square tile. The picture keeps its own shape (a wide logo is not cropped) on a white tile, so a logo with a
 * transparent background reads the same on the dark sidebar as on a page. Without a logo it shows the Aashraya crest.
 */
export const CREST_SRC = "/icons/icon-192.png";

export function LogoMark({ src, className = "h-10 w-10" }: { src?: string | null; className?: string }) {
  const custom = Boolean(src);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src ?? CREST_SRC} alt="" width={96} height={96} className={`shrink-0 rounded-lg bg-white object-contain ${custom ? "border border-zinc-200 p-1" : ""} ${className}`} />;
}
