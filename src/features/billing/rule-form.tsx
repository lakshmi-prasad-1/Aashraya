"use client";

import { ActionForm, Field, SmallButton, SubmitButton } from "@/components/ui";
import { removeBuildingBillingRule, saveBillingRule } from "./actions";
import { BillingPreview, CycleFields, TermsFields } from "./billing-fields";
import type { RuleTerms } from "./cycle";

/**
 * One billing rule (the organization's, or a single building's). With `source` "organization" or "default" on a building, the
 * form starts from the rule that applies today, and saving gives the building a rule of its own.
 */
export function BillingRuleForm({
  slug, buildingId, rule, source, today, currency, canEdit,
}: {
  slug: string; buildingId: string | null; rule: RuleTerms; source: "building" | "organization" | "default"; today: string; currency: string; canEdit: boolean;
}) {
  const ownRule = buildingId === null ? source !== "default" : source === "building";
  return (
    <div className="space-y-3">
      <ActionForm action={saveBillingRule} hidden={{ slug, buildingId: buildingId ?? "" }} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <CycleFields allowRule={false} defaultUnit={rule.cycle_unit ?? "month"} defaultEvery={rule.cycle_every ?? 1} label="Rent repeats" />
        </div>
        <TermsFields defaults={rule} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Try it with a joining date" name="sampleStart" type="date" defaultValue={today} />
          <Field label="and an amount" name="sampleAmount" inputMode="decimal" defaultValue="5000" hint="Only used for the preview below." />
        </div>
        <BillingPreview slug={slug} buildingId={buildingId} mode="rule" defaultStart={today} currency={currency} />
        {canEdit ? <SubmitButton pendingText="Saving…">{buildingId && !ownRule ? "Give this building its own rule" : "Save rule"}</SubmitButton> : <p className="text-sm text-zinc-600">You can view this rule but not change it.</p>}
      </ActionForm>
      {canEdit && buildingId ? (
        // always mounted, so its confirmation stays on screen after the rule is removed (the button is only shown while there is a rule)
        <ActionForm action={removeBuildingBillingRule} hidden={{ slug, buildingId }} className="space-y-2">
          {ownRule ? (
            <SmallButton dialog confirm="This building will follow the organization rule from now on. Fees already assigned keep their terms." dialogTitle="Use the organization rule" dialogConfirmLabel="Use organization rule">Use the organization rule instead</SmallButton>
          ) : null}
        </ActionForm>
      ) : null}
    </div>
  );
}
