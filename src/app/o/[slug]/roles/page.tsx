import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, PageHeader } from "@/components/kit";
import { DeleteRoleForm, NewRoleForm, RoleForm } from "./role-forms";

export default async function RolesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("roles.manage"))) redirect(`/o/${slug}`);
  const supabase = await createClient();

  const [rolesRes, permsRes, rpRes, membersRes] = await Promise.all([
    supabase.from("roles").select("id, name, is_owner").eq("organization_id", org.id).order("is_owner", { ascending: false }).order("name"),
    supabase.from("permissions").select("key, description").order("key"),
    supabase.from("role_permissions").select("role_id, permission_key").eq("organization_id", org.id),
    supabase.from("org_members").select("role_id").eq("organization_id", org.id),
  ]);
  const roles = rolesRes.data ?? [];
  const permissions = permsRes.data ?? [];
  const byRole = new Map<string, string[]>();
  for (const rp of rpRes.data ?? []) byRole.set(rp.role_id, [...(byRole.get(rp.role_id) ?? []), rp.permission_key]);
  const people = new Map<string, number>();
  for (const m of membersRes.data ?? []) people.set(m.role_id, (people.get(m.role_id) ?? 0) + 1);

  return (
    <>
      <PageHeader title="Roles and permissions" subtitle="Decide what each kind of team member can do. A person only sees the buildings you give them, whatever their role." />
      <div className="space-y-4">
        {roles.map((r) => (
          <Card key={r.id}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">{r.name}</h2>
                {r.is_owner ? <Badge tone="brand">Full access</Badge> : null}
                <span className="text-sm text-zinc-500">{people.get(r.id) ?? 0} {(people.get(r.id) ?? 0) === 1 ? "person" : "people"}</span>
              </div>
              {!r.is_owner && !["Manager", "Staff"].includes(r.name) ? <DeleteRoleForm slug={slug} roleId={r.id} /> : null}
            </div>
            {r.is_owner ? (
              <p className="text-sm text-zinc-500">The owner can do everything in every building. This cannot be changed, so you can never lock yourself out.</p>
            ) : (
              <RoleForm slug={slug} roleId={r.id} permissions={permissions} selected={byRole.get(r.id) ?? []} />
            )}
          </Card>
        ))}
        <Card>
          <h2 className="mb-1 text-base font-semibold">Create a new role</h2>
          <p className="mb-4 text-sm text-zinc-500">For example an <b>Accountant</b> who can see fees and record payments but not change buildings, or a <b>Warden</b> who handles residents and complaints.</p>
          <NewRoleForm slug={slug} permissions={permissions} />
        </Card>
      </div>
    </>
  );
}
