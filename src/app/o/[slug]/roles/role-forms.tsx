"use client";

import { createRole, deleteRole, saveRolePermissions } from "@/features/roles/actions";
import { ActionForm, Field, SmallButton, SubmitButton } from "@/components/ui";

export type Permission = { key: string; description: string };

const GROUP_LABEL: Record<string, string> = {
  org: "Organization", members: "Team", roles: "Roles", buildings: "Buildings", inventory: "Inventory", residents: "Residents",
  fees: "Fees", payments: "Payments", staff: "Staff", expenses: "Expenses", reports: "Reports", complaints: "Complaints",
};

function Checks({ permissions, selected }: { permissions: Permission[]; selected: Set<string> }) {
  const groups = [...new Set(permissions.map((p) => p.key.split(".")[0]))];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {groups.map((g) => (
        <fieldset key={g}>
          <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">{GROUP_LABEL[g] ?? g}</legend>
          <div className="space-y-1.5">
            {permissions.filter((p) => p.key.split(".")[0] === g).map((p) => (
              <label key={p.key} className="flex items-start gap-2 text-sm text-zinc-700">
                <input type="checkbox" name="keys" value={p.key} defaultChecked={selected.has(p.key)} className="mt-1" />
                <span>{p.description}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

export function RoleForm({ slug, roleId, permissions, selected }: { slug: string; roleId: string; permissions: Permission[]; selected: string[] }) {
  return (
    <ActionForm action={saveRolePermissions} hidden={{ slug, roleId }} className="space-y-4">
      <Checks permissions={permissions} selected={new Set(selected)} />
      <SubmitButton pendingText="Saving…">Save permissions</SubmitButton>
    </ActionForm>
  );
}

export function NewRoleForm({ slug, permissions }: { slug: string; permissions: Permission[] }) {
  return (
    <ActionForm action={createRole} hidden={{ slug }} className="space-y-4">
      <div className="max-w-sm"><Field label="Role name" name="name" placeholder="e.g. Accountant, Warden" maxLength={40} required /></div>
      <Checks permissions={permissions} selected={new Set(["buildings.view", "residents.view"])} />
      <SubmitButton pendingText="Creating…">Create role</SubmitButton>
    </ActionForm>
  );
}

export function DeleteRoleForm({ slug, roleId }: { slug: string; roleId: string }) {
  return (
    <ActionForm action={deleteRole} hidden={{ slug, roleId }} className="inline">
      <SmallButton danger confirm="Delete this role?">Delete role</SmallButton>
    </ActionForm>
  );
}
