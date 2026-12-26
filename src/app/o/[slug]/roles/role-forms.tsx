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
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {groups.map((g) => (
        <fieldset key={g} className="rounded-lg border border-zinc-200 p-3">
          <legend className="px-1 text-sm font-medium text-zinc-900">{GROUP_LABEL[g] ?? g}</legend>
          <div>
            {permissions.filter((p) => p.key.split(".")[0] === g).map((p) => (
              <label key={p.key} className="flex min-h-10 items-center gap-2.5 py-1 text-sm text-zinc-700">
                <input type="checkbox" name="keys" value={p.key} defaultChecked={selected.has(p.key)} className="h-4 w-4 shrink-0" />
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
      <SubmitButton pendingText="Saving…">Save role</SubmitButton>
    </ActionForm>
  );
}

export function NewRoleForm({ slug, permissions }: { slug: string; permissions: Permission[] }) {
  return (
    <ActionForm action={createRole} hidden={{ slug }} className="space-y-4">
      <div className="max-w-sm"><Field label="Role name" name="name" placeholder="e.g. Accountant, Warden" maxLength={40} required /></div>
      <Checks permissions={permissions} selected={new Set(["buildings.view", "residents.view"])} />
      <SubmitButton pendingText="Adding…">Add role</SubmitButton>
    </ActionForm>
  );
}

export function DeleteRoleForm({ slug, roleId }: { slug: string; roleId: string }) {
  return (
    <ActionForm action={deleteRole} hidden={{ slug, roleId }} className="inline">
      <SmallButton danger dialog confirm="Delete this role?" dialogTitle="Delete role" dialogConfirmLabel="Delete role">Delete role</SmallButton>
    </ActionForm>
  );
}
