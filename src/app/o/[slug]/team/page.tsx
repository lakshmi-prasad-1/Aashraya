import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, Select, SmallButton, SubmitButton } from "@/components/ui";
import { addTeamMember, resetTeamPassword, setMemberActive, updateMemberBuildings } from "@/features/team/actions";

function BuildingChecks({ buildings, selected = [] }: { buildings: { id: string; name: string }[]; selected?: string[] }) {
  if (buildings.length === 0) return <p className="text-xs text-zinc-500">No buildings yet. Create one first to give access.</p>;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {buildings.map((b) => (
        <label key={b.id} className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" name="buildingIds" value={b.id} defaultChecked={selected.includes(b.id)} />
          {b.name}
        </label>
      ))}
    </div>
  );
}

export default async function TeamPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, user, can } = await getOrgContext(slug);
  if (!(await can("members.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();

  const [membersRes, buildingsRes, accessRes, rolesRes] = await Promise.all([
    supabase
      .from("org_members")
      .select("id, status, profile_id, profiles(login_id, full_name, phone), roles(name, is_owner)")
      .eq("organization_id", org.id)
      .order("created_at"),
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("building_access").select("member_id, building_id").eq("organization_id", org.id),
    supabase.from("roles").select("id, name, is_owner").eq("organization_id", org.id).order("is_owner", { ascending: false }).order("name"),
  ]);
  const members = membersRes.data ?? [];
  const buildings = buildingsRes.data ?? [];
  const access = accessRes.data ?? [];
  const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
      <p className="mt-1 text-sm text-zinc-600">
        Owners see every building. Managers and staff only see the buildings you tick for them. One manager can look after several buildings.
      </p>

      <ul className="mt-6 space-y-3">
        {members.map((m) => {
          const p = one(m.profiles);
          const r = one(m.roles);
          const mine = access.filter((a) => a.member_id === m.id).map((a) => a.building_id);
          const isSelf = m.profile_id === user.id;
          return (
            <li key={m.id} className="rounded-xl border border-zinc-200 bg-white shadow-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <b>{p?.full_name}</b> <span className="text-sm text-zinc-500">({p?.login_id})</span>
                  {isSelf ? <span className="ml-2 text-xs text-zinc-400">you</span> : null}
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs">{r?.name}</span>
                  {m.status === "disabled" ? <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-700">Disabled</span> : null}
                </div>
              </div>

              {r?.is_owner ? (
                <p className="mt-2 text-sm text-zinc-500">Owners can access all buildings.</p>
              ) : (
                <ActionForm action={updateMemberBuildings} hidden={{ slug, memberId: m.id }} className="mt-3 space-y-2">
                  <p className="text-sm font-medium text-zinc-700">Buildings this person can access</p>
                  <BuildingChecks buildings={buildings} selected={mine} />
                  {buildings.length > 0 ? <SubmitButton pendingText="Saving…">Save access</SubmitButton> : null}
                </ActionForm>
              )}

              <div className="mt-3 flex flex-wrap items-end gap-4 border-t border-zinc-100 pt-3">
                <ActionForm action={resetTeamPassword} hidden={{ slug, memberId: m.id }} className="flex flex-wrap items-end gap-2">
                  <input
                    name="password" type="text" autoComplete="off" placeholder="New temporary password"
                    className="w-52 rounded-lg border border-zinc-300 px-2 py-1 text-sm"
                  />
                  <SmallButton confirm="Reset this person's password?">Reset password</SmallButton>
                </ActionForm>
                {!isSelf ? (
                  <ActionForm action={setMemberActive} hidden={{ slug, memberId: m.id, status: m.status === "active" ? "disabled" : "active" }}>
                    <SmallButton danger={m.status === "active"} confirm={m.status === "active" ? "Disable this login? They won't be able to sign in." : undefined}>
                      {m.status === "active" ? "Disable login" : "Enable login"}
                    </SmallButton>
                  </ActionForm>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <section className="mt-8 rounded-xl border border-zinc-200 bg-white shadow-card p-4">
        <h2 className="mb-3 font-medium">Add a team member</h2>
        <ActionForm action={addTeamMember} hidden={{ slug }} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Select label="Role" name="role" defaultValue="Manager">
              {(rolesRes.data ?? []).map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
            </Select>
            <Field label="Full name" name="fullName" required />
            <Field label="Phone (optional)" name="phone" inputMode="tel" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Login ID (phone number or username)" name="loginId" required />
            <Field label="Temporary password" name="password" type="text" autoComplete="off" hint="They must change it at first sign-in." required />
          </div>
          <div>
            <p className="mb-1 text-sm font-medium text-zinc-700">Buildings they can access (not needed for owners)</p>
            <BuildingChecks buildings={buildings} />
          </div>
          <SubmitButton pendingText="Creating…">Create login</SubmitButton>
        </ActionForm>
      </section>
    </>
  );
}
