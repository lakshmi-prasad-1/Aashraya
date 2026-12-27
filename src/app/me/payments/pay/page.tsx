import { redirect } from "next/navigation";
import { EmptyState, PageHeader } from "@/components/kit";
import { getMyPayments } from "@/features/payments/data";
import { PayForm } from "./pay-form";

export const metadata = { title: "Pay" };

export default async function PayPage() {
  const p = await getMyPayments();
  if (!p) redirect("/me/payments");
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Pay" back={{ href: "/me/payments", label: "Payments" }} />
      {p.methods.length === 0
        ? <EmptyState icon="wallet" title="No payment methods yet">Your manager has not added where to pay. Please ask them.</EmptyState>
        : <PayForm id={crypto.randomUUID()} today={p.today} currency={p.currency} orgName={p.org_name} code={p.resident_code} dues={p.dues} waiting={p.waiting} methods={p.methods} />}
    </div>
  );
}
