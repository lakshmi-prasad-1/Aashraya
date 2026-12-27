import { SectionTitle } from "@/components/kit";
import { formatMoney } from "@/lib/format";
import { getMyFeePlan } from "@/features/portal/fee-plan";
import { cycleLabel } from "@/features/portal/fee-summary";
import { listClass } from "./parts";

/** What the resident is charged and how often, exactly as it was set. */
export async function FeePlanCard({ currency }: { currency: string }) {
  const fees = await getMyFeePlan();
  if (fees.length === 0) return null;

  return (
    <div>
      <SectionTitle>Fee Plan</SectionTitle>
      <ul className={listClass}>
        {fees.map((fee) => (
          <li key={fee.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0 truncate text-sm font-medium">{fee.label}</span>
            <span className="shrink-0 text-sm"><b className="font-semibold">{formatMoney(fee.amount, currency)}</b> <span className="text-zinc-600">{cycleLabel(fee)}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
