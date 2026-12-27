import { Badge } from "@/components/kit";
import { COMPLAINT_STATUS_LABEL, COMPLAINT_STATUS_TONE, toneOf } from "@/lib/status";
import { formatDate, formatMoney, formatTimestamp } from "@/lib/format";
import type { Portal } from "@/features/portal/data";

export const listClass = "divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card";

export function DueList({ dues, today, currency }: { dues: NonNullable<Portal["dues"]>; today: string; currency: string }) {
  return (
    <ul className={listClass}>
      {dues.map((d, i) => {
        const owed = Number(d.outstanding);
        const overdue = owed > 0 && d.due_date < today;
        return (
          <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{d.label}</div>
              <div className="text-sm text-zinc-600">Due {formatDate(d.due_date)} · {formatMoney(d.amount, currency)}{Number(d.adjustment) ? ` (adjusted ${formatMoney(d.adjustment, currency)})` : ""}</div>
            </div>
            {owed <= 0 ? <span className="shrink-0 text-sm text-zinc-600">{Number(d.paid) === 0 ? "Cancelled" : "Paid"}</span> : (
              <div className="shrink-0 text-right">
                <div className="text-sm font-semibold text-zinc-900">{formatMoney(owed, currency)}</div>
                {overdue ? <div className="text-xs font-medium text-red-700">Overdue</div> : null}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ComplaintList({ complaints }: { complaints: NonNullable<Portal["complaints"]> }) {
  return (
    <ul className={listClass}>
      {complaints.map((c) => (
        <li key={c.no} className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0"><div className="truncate text-sm font-medium">{c.title}</div><div className="text-sm text-zinc-600">{c.no} · {formatTimestamp(c.created_at)}</div></div>
          <Badge tone={toneOf(COMPLAINT_STATUS_TONE, c.status)}>{COMPLAINT_STATUS_LABEL[c.status] ?? c.status}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function Notice({ notice }: { notice: NonNullable<Portal["announcements"]>[number] }) {
  return (
    <article className="rounded-xl border border-zinc-200 bg-white p-4 shadow-card">
      <h3 className="text-sm font-semibold text-zinc-900">{notice.title}</h3>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-zinc-700">{notice.body}</p>
      <p className="mt-3 text-sm text-zinc-600">{formatTimestamp(notice.created_at)}</p>
    </article>
  );
}
