"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Icon } from "./icons";
import { pageHrefFromTemplate, pageWindow } from "@/lib/pagination";

const arrowClass =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-300 bg-white text-zinc-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800";
const arrowOffClass =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-400";

/**
 * Page numbers as a wheel: the active page is larger and the numbers slide as you move. Scroll the mouse wheel (or use two
 * fingers on a trackpad) over the numbers to flip pages. Every number is still a normal link, so clicking, tapping,
 * the keyboard and "open in new tab" work as before. The wheel waits a moment before loading so a quick spin through
 * several pages loads only the page you stop on.
 */
export function WheelPager({
  currentPage,
  totalPages,
  firstHref,
  template,
  label,
}: {
  currentPage: number;
  totalPages: number;
  /** Link to page 1 (it carries no page number). */
  firstHref: string;
  /** A link to some page, written with PAGE_PLACEHOLDER as the page number. */
  template: string;
  label: string;
}) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  // The page the wheel has moved to but that has not loaded yet. Ignored once the page being shown is a different one.
  const [moved, setMoved] = useState<{ from: number; page: number } | null>(null);
  const stripRef = useRef<HTMLOListElement>(null);

  const displayed = moved && moved.from === currentPage ? moved.page : currentPage;
  const hrefFor = (page: number) => (page <= 1 ? firstHref : pageHrefFromTemplate(template, page));

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    let target = currentPage;
    let spin = 0;
    let lastStep = 0;
    let timer: number | undefined;

    const load = () => {
      if (target === currentPage) return;
      const href = target <= 1 ? firstHref : pageHrefFromTemplate(template, target);
      startTransition(() => router.push(href, { scroll: false }));
    };

    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return; // sideways scrolling is not ours
      const direction = Math.sign(event.deltaY);
      if (direction === 0) return;
      const next = target + direction;
      if (next < 1 || next > totalPages) return; // at either end: let the page scroll normally
      event.preventDefault();

      spin += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      if (Math.abs(spin) < 30) return; // a light touch on a trackpad is not a step
      const now = performance.now();
      if (now - lastStep < 120) { // one step per notch; ignore the tail of a fast spin
        spin = 0;
        return;
      }
      spin = 0;
      lastStep = now;
      target = next;
      setMoved({ from: currentPage, page: target });
      window.clearTimeout(timer);
      timer = window.setTimeout(load, 350);
    };

    strip.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      strip.removeEventListener("wheel", onWheel);
      window.clearTimeout(timer);
    };
  }, [currentPage, totalPages, firstHref, template, router]);

  const pages = pageWindow(displayed, totalPages, 5);

  return (
    <nav aria-label={`${label} pages`} aria-busy={loading} className="flex flex-col items-center gap-1.5 sm:items-end">
      <div className={`flex items-center gap-2 transition-opacity ${loading ? "opacity-60" : ""}`}>
        {displayed > 1 ? (
          <Link href={hrefFor(displayed - 1)} prefetch={false} aria-label="Previous page" className={arrowClass}>
            <Icon name="chevron" className="h-5 w-5 rotate-180" />
          </Link>
        ) : (
          <span aria-hidden="true" className={arrowOffClass}><Icon name="chevron" className="h-5 w-5 rotate-180" /></span>
        )}

        <ol ref={stripRef} className="flex touch-pan-y select-none items-center gap-1.5 px-1" title="Scroll the mouse wheel here to change page">
          {pages.map((page) => {
            const active = page === displayed;
            return (
              <li key={page}>
                <Link
                  href={hrefFor(page)}
                  prefetch={false}
                  aria-label={`Page ${page}`}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex h-10 min-w-10 items-center justify-center rounded-full px-2 text-sm font-semibold transition-all duration-200 ${
                    active
                      ? "scale-110 bg-blue-700 text-white shadow-md"
                      : "bg-zinc-100 text-zinc-700 hover:bg-blue-50 hover:text-blue-800"
                  }`}
                >
                  {page}
                </Link>
              </li>
            );
          })}
        </ol>

        {displayed < totalPages ? (
          <Link href={hrefFor(displayed + 1)} prefetch={false} aria-label="Next page" className={arrowClass}>
            <Icon name="chevron" className="h-5 w-5" />
          </Link>
        ) : (
          <span aria-hidden="true" className={arrowOffClass}><Icon name="chevron" className="h-5 w-5" /></span>
        )}
      </div>
      <p className="hidden text-xs text-zinc-500 [@media(hover:hover)]:block">Page {displayed} of {totalPages} · scroll over the numbers to flip pages</p>
      <p className="text-xs text-zinc-500 [@media(hover:hover)]:hidden">Page {displayed} of {totalPages}</p>
    </nav>
  );
}
