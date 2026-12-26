import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader } from "@/components/kit";
import { DeleteRoleForm, NewRoleForm, RoleForm } from "./role-forms";

export const metadata = { title: "Roles" };

export default async function RolesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("roles.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();

  const [rolesRes, permsRes, rpRes] = await Promise.all([
    // org_members(count) is counted by the database, so the page never reads the member rows.
    supabase.from("roles").select("id, name, is_owner, org_members(count)").eq("organization_id", org.id).order("is_owner", { ascending: false }).order("name"),
    supabase.from("permissions").select("key, description").order("key"),
    supabase.from("role_permissions").select("role_id, permission_key").eq("organization_id", org.id),
  ]);
  if (rolesRes.error || permsRes.error || rpRes.error) {
    console.error("roles page: could not load roles", rolesRes.error ?? permsRes.error ?? rpRes.error);
    return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load roles. Please refresh.</p>;
  }
  const roles = rolesRes.data ?? [];
  const permissions = permsRes.data ?? [];
  const byRole = new Map<string, string[]>();
  for (const rp of rpRes.data ?? []) byRole.set(rp.role_id, [...(byRole.get(rp.role_id) ?? []), rp.permission_key]);
  const peopleIn = (r: { org_members?: { count: number }[] | null }) => Number(r.org_members?.[0]?.count ?? 0);

  return (
    <>
      <PageHeader title="Roles" subtitle="What each role can do. People only see buildings you give them." />
      <div className="space-y-4">
        {roles.map((r) => (
          <Card key={r.id}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 className="font-display text-xl font-medium text-zinc-900">{r.name === "Staff" ? "Staff login" : r.name}</h2>
                <span className="text-sm text-zinc-600">{r.is_owner ? "Full access · " : ""}{peopleIn(r)} {peopleIn(r) === 1 ? "person" : "people"}</span>
              </div>
              {!r.is_owner && !["Manager", "Staff"].includes(r.name) ? <DeleteRoleForm slug={slug} roleId={r.id} /> : null}
            </div>
            {r.is_owner ? (
              <p className="text-sm text-zinc-600">The owner can do everything in every building. This cannot be changed.</p>
            ) : (
              <RoleForm slug={slug} roleId={r.id} permissions={permissions} selected={byRole.get(r.id) ?? []} />
            )}
          </Card>
        ))}
        <Card>
          <h2 className="font-display text-xl font-medium text-zinc-900">Add a role</h2>
          <p className="mb-4 mt-1 text-sm text-zinc-600">For example an Accountant who can see fees and record payments but not change buildings, or a Warden who handles residents and complaints.</p>
          <NewRoleForm slug={slug} permissions={permissions} />
        </Card>
      </div>
    </>
  );
}
