import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/kit";
import { ActionForm, SmallButton } from "@/components/ui";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { setSharedMethods } from "@/features/payments/actions";
import { proofRuleSchema, questionsSchema } from "@/features/payments/data";
import type { AccountKind } from "@/features/payments/kinds";
import { MethodList, type MethodRow } from "./method-list";

export const metadata = { title: "Payment methods" };

const h2 = "font-display text-xl font-medium text-zinc-900";

export default async function PaymentMethodsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  const [canManage, isOwner] = await Promise.all([can("payment_methods.manage"), can("org.manage")]);
  if (!canManage) redirect(`/o/${slug}`);
  const supabase = await createClient();
  const [accounts, settings, buildings] = await Promise.all([
    supabase.from("payment_accounts").select("id, building_id, kind, label, holder_name, upi_id, phone, bank_name, account_number, ifsc, instructions, qr_version, proof_rule, questions, enabled")
      .eq("organization_id", org.id).is("archived_at", null).order("sort_order").order("created_at"),
    supabase.from("payment_settings").select("building_id, use_shared").eq("organization_id", org.id),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
  ]);
  if (accounts.error || settings.error || buildings.error) throw new Error("Could not load the payment methods.");
  const all = accounts.data.map((a) => ({ ...a, kind: a.kind as AccountKind, proof_rule: proofRuleSchema.parse(a.proof_rule), questions: questionsSchema.parse(a.questions) }));
  const of = (id: string | null): MethodRow[] => all.filter((a) => a.building_id === id);
  const shared = of(null);
  const usesShared = new Map(settings.data.map((s) => [s.building_id, s.use_shared]));

  return (
    <>
      <PageHeader title="Payment methods" subtitle="Where residents pay. They see these on their Pay page." />
      <div className="space-y-6">
        <Card>
          <h2 className={h2}>All buildings</h2>
          {isOwner ? null : <p className="mt-1 text-sm text-zinc-600">Only the owner can change these.</p>}
          <div className="mt-3"><MethodList slug={slug} buildingId={null} place="All buildings" methods={shared} canEdit={isOwner} /></div>
        </Card>
        {buildings.data.map((b) => {
          const own = of(b.id), withShared = usesShared.get(b.id) ?? true;
          const seen = [...own, ...(withShared ? shared : [])].filter((m) => m.enabled);
          return (
            <Card key={b.id}>
              <h2 className={h2}>{b.name}</h2>
              <p className={`mt-1 text-sm ${seen.length ? "text-zinc-600" : "font-medium text-amber-800"}`}>
                {seen.length ? `Residents here see: ${seen.map((m) => m.label).join(", ")}` : "Residents here have nowhere to pay yet"}
              </p>
              <div className="mt-3"><MethodList slug={slug} buildingId={b.id} place={b.name} methods={own} canEdit /></div>
              <ActionForm action={setSharedMethods} hidden={{ slug, buildingId: b.id, on: withShared ? "0" : "1" }} className="mt-4 space-y-2 border-t border-zinc-100 pt-4">
                <p className="text-sm text-zinc-700">{withShared ? "The ones for all buildings are shown here too." : "The ones for all buildings are not shown here."}</p>
                <SmallButton>{withShared ? "Show only this building's own" : "Show the ones for all buildings too"}</SmallButton>
              </ActionForm>
            </Card>
          );
        })}
      </div>
    </>
  );
}
