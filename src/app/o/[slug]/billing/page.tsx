import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader } from "@/components/kit";
import { Disclosure } from "@/components/disclosure";
import { Badge } from "@/components/kit";
import { todayIn } from "@/lib/format";
import { BillingRuleForm } from "@/features/billing/rule-form";
import { describeRule, SYSTEM_DEFAULT_RULE, type RuleTerms } from "@/features/billing/cycle";

export const metadata = { title: "Billing rules" };

type RuleRow = RuleTerms & { building_id: string | null };

export default async function BillingRulesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("fees.view"))) redirect(`/o/${slug}`);
  const [canEditBuildings, canEditOrg] = await Promise.all([can("fees.manage"), can("org.manage")]);
  const supabase = await createClient();

  const [rulesRes, buildingsRes] = await Promise.all([
    supabase.from("billing_rules")
      .select("building_id, cycle_unit, cycle_every, period_anchor, first_period, due_basis, due_offset_days, due_day_of_month, due_month_shift, checkout_rule, auto_extend_days, initial_terms")
      .eq("organization_id", org.id),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
  ]);
  if (rulesRes.error || buildingsRes.error) {
    console.error("billing rules page: could not load", rulesRes.error ?? buildingsRes.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load billing rules. Please refresh.</p>;
  }
  const rules = (rulesRes.data ?? []) as RuleRow[];
  const orgRuleRow = rules.find((r) => r.building_id === null);
  const orgRule: RuleTerms = orgRuleRow ?? SYSTEM_DEFAULT_RULE;
  const today = todayIn(org.timezone);

  return (
    <>
      <PageHeader
        title="Billing rules"
        subtitle="How rent and fees are charged: how often, when each period starts, and the deadline to pay."
        back={{ href: `/o/${slug}/fees`, label: "Fees" }}
      />
      <p className="mb-6 max-w-3xl text-sm text-zinc-700">
        Set one rule for the whole organization, and give any building its own rule if it charges differently. A rule applies to fees added
        after you save it; fees already assigned keep the terms they were given. You can still change the terms of a single fee when you add it.
      </p>

      <Card className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-xl font-medium text-zinc-900">Whole organization</h2>
          <Badge tone="neutral">{orgRuleRow ? "Set by you" : "Not set yet, using the standard rule"}</Badge>
        </div>
        <p className="mb-4 mt-1 text-sm text-zinc-600">{describeRule(orgRule)}</p>
        <BillingRuleForm slug={slug} buildingId={null} rule={orgRule} source={orgRuleRow ? "organization" : "default"} today={today} currency={org.currency} canEdit={canEditOrg} />
      </Card>

      <h2 className="mb-3 font-display text-xl font-medium text-zinc-900">By building</h2>
      {(buildingsRes.data ?? []).length === 0 ? <p className="text-sm text-zinc-600">No buildings yet.</p> : null}
      <div className="space-y-3">
        {(buildingsRes.data ?? []).map((b) => {
          const own = rules.find((r) => r.building_id === b.id);
          const effective: RuleTerms = own ?? orgRule;
          return (
            <Disclosure key={b.id} title={b.name} hint={own ? "Own rule" : "Follows the organization"}>
              <p className="mb-4 text-sm text-zinc-600">
                {own ? "This building has its own rule. " : orgRuleRow ? "This building follows the organization rule. " : "This building uses the standard rule until one is set. "}
                {describeRule(effective)}
              </p>
              <BillingRuleForm slug={slug} buildingId={b.id} rule={effective} source={own ? "building" : orgRuleRow ? "organization" : "default"} today={today} currency={org.currency} canEdit={canEditBuildings} />
            </Disclosure>
          );
        })}
      </div>
    </>
  );
}
