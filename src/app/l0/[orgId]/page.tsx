import { notFound } from "next/navigation";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { setOrganizationStatus } from "../actions";
import { AddMemberForm, ResetPasswordForm } from "./member-forms";
import { Badge, Card, PageHeader, SectionTitle } from "@/components/kit";

export default async function OrganizationPage({ params }: { params: Promise<{ orgId: string }> }) {
  await requirePlatformAdmin();
  const { orgId } = await params;
  if (!z.string().uuid().safeParse(orgId).success) notFound();

  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("*").eq("id", orgId).maybeSingle();
  if (!org) notFound();

  const { data: members } = await supabase
    .from("org_members")
    .select("id, status, profiles(id, login_id, full_name), roles(name)")
    .eq("organization_id", orgId)
    .order("created_at");

  const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v);

  return (
    <>
      <PageHeader
        back={{ href: "/l0", label: "All organizations" }}
        title={org.name}
        subtitle={`${[org.address, org.city, org.state, org.pincode].filter(Boolean).join(", ") || "No address"} · about ${org.expected_building_count ?? "?"} buildings · about ${org.avg_strength ?? "?"} people`}
        actions={
          <>
            {org.status === "active" ? <Badge tone="good">Active</Badge> : <Badge tone="bad">Suspended</Badge>}
            <form action={setOrganizationStatus}>
              <input type="hidden" name="orgId" value={org.id} />
              <input type="hidden" name="status" value={org.status === "active" ? "suspended" : "active"} />
              <button className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-zinc-50">
                {org.status === "active" ? "Suspend" : "Reactivate"}
              </button>
            </form>
          </>
        }
      />

      <SectionTitle hint="Everyone who can sign in to this organization.">People with a login ({members?.length ?? 0})</SectionTitle>
      <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
        {(members ?? []).map((m) => {
          const p = one(m.profiles);
          const r = one(m.roles);
          return (
            <li key={m.id} className="space-y-3 px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><b className="font-medium">{p?.full_name}</b> <span className="text-sm text-zinc-500">({p?.login_id})</span></span>
                <Badge tone="brand">{r?.name}</Badge>
              </div>
              {p ? <ResetPasswordForm profileId={p.id} /> : null}
            </li>
          );
        })}
      </ul>

      <div className="mt-8">
        <Card>
          <h2 className="mb-4 text-base font-semibold">Add owner / manager / staff login</h2>
          <AddMemberForm orgId={org.id} />
        </Card>
      </div>
    </>
  );
}
