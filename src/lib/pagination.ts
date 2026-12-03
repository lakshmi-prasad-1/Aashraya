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
