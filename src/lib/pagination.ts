export const ROW_PAGE_SIZES = [20, 50, 100] as const;
export type RowPageSize = (typeof ROW_PAGE_SIZES)[number];

export function parsePageSize(value: string | undefined): RowPageSize {
  const parsed = Number(value);
  return ROW_PAGE_SIZES.find((size) => size === parsed) ?? 20;
}

export function parsePageNumber(value: string | undefined): number {
  if (!/^\d{1,5}$/.test(value ?? "")) return 1;
  const parsed = Number(value);
  return parsed > 0 ? Math.min(parsed, 10_000) : 1;
}

/** The page links are built on the server but the wheel strip needs a link for any page, so it gets one link with this
 *  number in it and swaps in the page it wants. Chosen so it cannot be mistaken for a real page. */
export const PAGE_PLACEHOLDER = 987654321;

export function pageHrefFromTemplate(template: string, page: number): string {
  return template.replace(`page=${PAGE_PLACEHOLDER}`, `page=${page}`);
}

/** The page numbers (1-based) shown in the wheel strip: `size` of them, the active page in the middle where it can be. */
export function pageWindow(active: number, total: number, size = 5): number[] {
  const count = Math.min(size, Math.max(total, 0));
  if (count === 0) return [];
  const start = Math.min(Math.max(active - Math.floor(size / 2), 1), total - count + 1);
  return Array.from({ length: count }, (_, i) => start + i);
}
