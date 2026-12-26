import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, Field, PhoneField, Select, SmallButton, SubmitButton } from "@/components/ui";
import { Card, PageHeader } from "@/components/kit";
import { addTeamMember, resetTeamPassword, setMemberActive, updateMemberBuildings } from "@/features/team/actions";

export const metadata = { title: "Team" };

/** The login role named "Staff" reads as "Staff login" so it is not mistaken for the employees on the Staff page. Display only. */
const roleLabel = (name: string | null | undefined) => (name === "Staff" ? "Staff login" : name ?? "");

function BuildingChecks({ buildings, selected = [] }: { buildings: { id: string; name: string }[]; selected?: string[] }) {
  if (buildings.length === 0) return <p className="text-sm text-zinc-600">No buildings yet. Add a building first to give access.</p>;
  return (
    <div className="flex flex-wrap gap-x-5">
      {buildings.map((b) => (
        <label key={b.id} className="flex min-h-10 items-center gap-2 text-sm text-zinc-700">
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
  if (membersRes.error) {
    console.error("team page: could not load members", membersRes.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load the team. Please refresh.</p>;
  }
  const members = membersRes.data ?? [];
  const buildings = buildingsRes.data ?? [];
  const access = accessRes.data ?? [];
  const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v);

  return (
    <>
      <PageHeader title="Team" subtitle="Owners see every building. Managers and staff logins only see the buildings you tick for them." />

      <ul className="space-y-4">
        {members.map((m) => {
          const p = one(m.profiles);
          const r = one(m.roles);
          const mine = access.filter((a) => a.member_id === m.id).map((a) => a.building_id);
          const isSelf = m.profile_id === user.id;
          return (
            <li key={m.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl font-medium text-zinc-900">
                      {p?.full_name}
                      {isSelf ? <span className="ml-2 font-sans text-sm font-normal text-zinc-500">you</span> : null}
                    </h2>
                    <p className="text-sm text-zinc-600">Login ID {p?.login_id}</p>
                  </div>
                  <p className="text-sm font-medium text-zinc-700">
                    {roleLabel(r?.name)}
                    {m.status === "disabled" ? <span className="ml-3 text-red-700">Disabled</span> : null}
                  </p>
                </div>

                {r?.is_owner ? (
                  <p className="mt-3 text-sm text-zinc-600">Owners can access all buildings.</p>
                ) : (
                  <ActionForm action={updateMemberBuildings} hidden={{ slug, memberId: m.id }} className="mt-4 space-y-2">
                    <p className="text-sm font-medium text-zinc-700">Buildings this person can access</p>
                    <BuildingChecks buildings={buildings} selected={mine} />
                    {buildings.length > 0 ? <SubmitButton pendingText="Saving…">Save access</SubmitButton> : null}
                  </ActionForm>
                )}

                <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3 border-t border-zinc-100 pt-4">
                  <ActionForm action={resetTeamPassword} hidden={{ slug, memberId: m.id }} className="flex flex-wrap items-end gap-2">
                    <div className="w-full sm:w-64"><Field label="New temporary password" name="password" type="text" autoComplete="off" required /></div>
                    <SmallButton dialog confirm="They will have to choose a new password when they next sign in." dialogTitle={`Reset password for ${p?.full_name ?? "this person"}?`} dialogConfirmLabel="Reset password">Reset password</SmallButton>
                  </ActionForm>
                  {!isSelf ? (
                    <ActionForm action={setMemberActive} hidden={{ slug, memberId: m.id, status: m.status === "active" ? "disabled" : "active" }}>
                      {m.status === "active" ? (
                        <SmallButton danger dialog confirm="They will not be able to sign in." dialogTitle={`Disable login for ${p?.full_name ?? "this person"}?`} dialogConfirmLabel="Disable login">Disable login</SmallButton>
                      ) : (
                        <SmallButton>Enable login</SmallButton>
                      )}
                    </ActionForm>
                  ) : null}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>

      <div className="mt-8">
        <Card>
          <h2 className="mb-4 font-display text-xl font-medium text-zinc-900">Add a team member</h2>
          <ActionForm action={addTeamMember} hidden={{ slug }} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Select label="Role" name="role" defaultValue="Manager">
                {(rolesRes.data ?? []).map((r) => <option key={r.id} value={r.name}>{roleLabel(r.name)}</option>)}
              </Select>
              <Field label="Full name" name="fullName" required />
              <PhoneField label="Phone" name="phone" optional />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Login ID" name="loginId" required hint="A phone number or a username." />
              <Field label="Temporary password" name="password" type="text" autoComplete="off" hint="They must change it at first sign-in." required />
            </div>
            <div>
              <p className="mb-1 text-sm font-medium text-zinc-700">Buildings they can access</p>
              <p className="mb-1 text-sm text-zinc-600">Not needed for owners.</p>
              <BuildingChecks buildings={buildings} />
            </div>
            <SubmitButton pendingText="Adding…">Add team member</SubmitButton>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
