import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/login/actions";
import { formatDate, formatMoney, formatTimestamp } from "@/lib/format";
import { Badge, Card, EmptyState, SectionTitle, StatCard } from "@/components/kit";
import { Icon } from "@/components/icons";
import { STATUS_LABEL, STATUS_TONE } from "@/features/complaints/constants";
import { MyComplaintForm } from "./complaint-form";

type Portal = {
  today: string;
  resident: { name: string; code: string; phone: string | null; status: string; join_date: string; organization: string; currency: string; building: string; bed: string | null };
  balance: { outstanding: number; overdue: number; upcoming: number; credit: number; deposit: number };
  dues: { label: string; due_date: string; amount: number; adjustment: number; paid: number; outstanding: number }[];
  payments: { receipt_no: string; paid_on: string; amount: number; method: string; reversed: boolean }[];
  complaints: { no: string; title: string; status: string; category: string; created_at: string }[];
};
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", card: "Card", cheque: "Cheque", other: "Other" };

export default async function MePage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_portal");
  if (error || !data) {
    // not a resident account (staff/owner/admin) or the account is switched off
    if (user.isPlatformAdmin) redirect("/l0");
    redirect("/");
  }
  const p = data as unknown as Portal;
  const cur = p.resident.currency;
  // "today" comes from the database in the organization's time zone (the server clock is UTC, which is the wrong day for the first 5½ hours after midnight in India)
  const today = p.today;

  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200/80 bg-white/90 shadow-sm shadow-zinc-900/[0.025] backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-700 text-white shadow-sm"><Icon name="building" className="h-5 w-5" /></span>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold">{p.resident.organization}</div>
              <div className="truncate text-xs text-zinc-500">{p.resident.building}</div>
            </div>
          </div>
          <form action={logout}><button className="flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100"><Icon name="logout" className="h-4 w-4" />Sign out</button></form>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-700">{p.resident.organization}</p>
        <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">Hello, {p.resident.name.split(" ")[0]}</h1>
        <p className="mt-1 text-sm text-zinc-500">{p.resident.code} · {p.resident.bed ?? "No bed assigned"} · joined {formatDate(p.resident.join_date)}</p>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard label="Overdue" value={formatMoney(p.balance.overdue, cur)} tone={Number(p.balance.overdue) > 0 ? "bad" : "default"} note={Number(p.balance.overdue) > 0 ? "Please pay soon" : "Nothing overdue"} />
          <StatCard label="Coming up" value={formatMoney(p.balance.upcoming, cur)} note={Number(p.balance.credit) > 0 ? `Advance paid ${formatMoney(p.balance.credit, cur)}` : "Not yet due"} />
          <StatCard label="Deposit" value={formatMoney(p.balance.deposit, cur)} />
        </div>

        <SectionTitle hint="What has been charged to you.">Your fees</SectionTitle>
        {p.dues.length === 0 ? <EmptyState icon="receipt" title="No fees yet">Fees will appear here once the management adds them.</EmptyState> : (
          <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
            {p.dues.map((d, i) => {
              const owed = Number(d.outstanding);
              const overdue = owed > 0 && d.due_date < today;
              return (
                <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{d.label}</div>
                    <div className="text-xs text-zinc-500">Due {formatDate(d.due_date)} · {formatMoney(d.amount, cur)}{Number(d.adjustment) ? ` (adjusted ${formatMoney(d.adjustment, cur)})` : ""}</div>
                  </div>
                  {owed <= 0 ? <Badge tone="good">Paid</Badge> : <Badge tone={overdue ? "bad" : "warn"}>{overdue ? "Overdue " : "Pay "}{formatMoney(owed, cur)}</Badge>}
                </li>
              );
            })}
          </ul>
        )}

        <SectionTitle hint="Every payment the management has recorded for you.">Your payments</SectionTitle>
        {p.payments.length === 0 ? <p className="text-sm text-zinc-500">No payments recorded yet.</p> : (
          <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
            {p.payments.map((x) => (
              <li key={x.receipt_no} className="flex items-center justify-between gap-3 px-4 py-3">
                <div><div className="text-sm font-medium">Receipt {x.receipt_no}</div><div className="text-xs text-zinc-500">{formatDate(x.paid_on)} · {METHOD[x.method] ?? x.method}</div></div>
                <div className="text-right">{x.reversed ? <Badge tone="bad">Reversed</Badge> : null}<div className={`text-sm font-semibold ${x.reversed ? "text-zinc-400 line-through" : ""}`}>{formatMoney(x.amount, cur)}</div></div>
              </li>
            ))}
          </ul>
        )}

        <SectionTitle hint="Something broken or not right? Tell the management.">Your complaints</SectionTitle>
        <Card><MyComplaintForm /></Card>
        {p.complaints.length > 0 ? (
          <ul className="mt-4 divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
            {p.complaints.map((c) => (
              <li key={c.no} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><div className="truncate text-sm font-medium">{c.title}</div><div className="text-xs text-zinc-500">{c.no} · {formatTimestamp(c.created_at)}</div></div>
                <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-8 text-center text-xs text-zinc-400">You can only see your own information here.</p>
      </main>
    </div>
  );
}
