import { notFound } from "next/navigation";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { setOrganizationStatus, updateOrganizationPlan } from "../actions";
import { PLANS } from "@/lib/plans";
import { AddMemberForm, ResetPasswordForm } from "./member-forms";
import { Badge, Card, PageHeader, SectionTitle } from "@/components/kit";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { ACTIVE_STATUS_TONE, toneOf } from "@/lib/status";

export const metadata = { title: "Organization" };

export default async function OrganizationPage({ params }: { params: Promise<{ orgId: string }> }) {
  await requirePlatformAdmin();
  const { orgId } = await params;
  if (!z.string().uuid().safeParse(orgId).success) notFound();

  const supabase = await createClient();
  const [orgRes, bedsRes, membersRes] = await Promise.all([
    supabase.from("organizations").select("id, name, address, city, state, pincode, expected_building_count, avg_strength, status, plan, plan_until, bed_limit").eq("id", orgId).maybeSingle(),
    supabase.from("beds").select("id", { count: "exact", head: true }).eq("organization_id", orgId).is("archived_at", null),
    supabase
      .from("org_members")
      .select("id, status, profiles(id, login_id, full_name), roles(name)")
      .eq("organization_id", orgId)
      .order("created_at"),
  ]);
  const org = orgRes.data;
  if (!org) notFound();
  if (membersRes.error) console.error("l0 organization: could not load logins", membersRes.error);
  const members = membersRes.data;

  const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v);

  return (
    <>
      <PageHeader
        back={{ href: "/l0", label: "All organizations" }}
        title={org.name}
        subtitle={`${[org.address, org.city, org.state, org.pincode].filter(Boolean).join(", ") || "No address"} · about ${org.expected_building_count ?? "?"} buildings · about ${org.avg_strength ?? "?"} residents`}
        actions={
          <>
            <Badge tone={toneOf(ACTIVE_STATUS_TONE, org.status)}>{org.status === "active" ? "Active" : "Suspended"}</Badge>
            <form action={setOrganizationStatus}>
              <input type="hidden" name="orgId" value={org.id} />
              <input type="hidden" name="status" value={org.status === "active" ? "suspended" : "active"} />
              {org.status === "active" ? (
                <SmallButton danger dialog confirm={`Suspend ${org.name}? Nobody in it can sign in.`} dialogTitle="Suspend organization" dialogConfirmLabel="Suspend">Suspend</SmallButton>
              ) : (
                <SmallButton>Reactivate</SmallButton>
              )}
            </form>
          </>
        }
      />

      <SectionTitle hint="What this owner has agreed to. Nothing is charged here; the notice and the bed limit are what the owner sees.">Plan</SectionTitle>
      <Card>
        <ActionForm action={updateOrganizationPlan} hidden={{ orgId: org.id }} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Select label="Plan" name="plan" defaultValue={org.plan}>
              {PLANS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
            <Field label="Plan ends on" name="planUntil" type="date" optional defaultValue={org.plan_until ?? ""} hint="The owner sees a notice in the last 7 days and after it ends. Empty means no end date." />
            <Field label="Bed limit" name="bedLimit" inputMode="numeric" optional defaultValue={org.bed_limit != null ? String(org.bed_limit) : ""}
              hint={`Empty means no limit. This organization has ${bedsRes.count ?? 0} beds now.`} />
          </div>
          <SubmitButton pendingText="Saving…">Save plan</SubmitButton>
        </ActionForm>
      </Card>

      <SectionTitle hint="Everyone who can sign in to this organization.">Logins ({members?.length ?? 0})</SectionTitle>
      <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
        {(members ?? []).map((m) => {
          const p = one(m.profiles);
          const r = one(m.roles);
          return (
            <li key={m.id} className="space-y-3 px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><b className="font-medium">{p?.full_name}</b> <span className="text-sm text-zinc-600">Login ID {p?.login_id}</span></span>
                <span className="text-sm font-medium text-zinc-700">{r?.name === "Staff" ? "Staff login" : r?.name}</span>
              </div>
              {p ? <ResetPasswordForm profileId={p.id} name={p.full_name} /> : null}
            </li>
          );
        })}
      </ul>

      <div className="mt-8">
        <Card>
          <h2 className="mb-4 font-display text-xl font-medium text-zinc-900">Add a login</h2>
          <AddMemberForm orgId={org.id} />
        </Card>
      </div>
    </>
  );
}
