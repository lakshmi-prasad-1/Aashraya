import Link from "next/link";
import { calcRate } from "@/lib/charts";

export type BreakdownBarItem = {
  key: string;
  label: string;
  value: number;
  valueLabel: string;
  secondaryLabel?: string;
  color?: string;
  href?: string;
};

/** Clean ranked horizontal bar list for comparing buildings, categories, or statuses. */
export function BarBreakdown({
  items,
  maxValue,
  emptyText = "Nothing recorded yet.",
}: {
  items: BreakdownBarItem[];
  maxValue?: number;
  emptyText?: string;
}) {
  if (items.length === 0) {
    return <p className="py-6 text-center text-sm text-zinc-500">{emptyText}</p>;
  }

  const peak = maxValue ?? Math.max(...items.map((i) => i.value), 1);

  return (
    <ul className="space-y-3">
      {items.map((item) => {
        const pct = Math.min(100, calcRate(item.value, peak));
        const content = (
          <>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-medium text-zinc-800">{item.label}</span>
              <span className="shrink-0 tabular-nums font-semibold text-zinc-900">
                {item.valueLabel}
                {item.secondaryLabel ? (
                  <span className="ml-1.5 text-xs font-normal text-zinc-500">{item.secondaryLabel}</span>
                ) : null}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-100">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${pct}%`,
                  backgroundColor: item.color ?? "#41694d",
                }}
              />
            </div>
          </>
        );

        return (
          <li key={item.key}>
            {item.href ? (
              <Link href={item.href} className="block rounded-lg p-1.5 -m-1.5 transition-colors hover:bg-zinc-50">
                {content}
              </Link>
            ) : (
              <div>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
