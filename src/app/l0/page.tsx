import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, EmptyState, PageHeader } from "@/components/kit";
import { Icon } from "@/components/icons";
import { formatTimestamp } from "@/lib/format";
import { CreateOrganizationForm } from "./create-organization-form";

export default async function L0Home() {
  await requirePlatformAdmin();
  const supabase = await createClient();
  const { data: orgs } = await supabase
    .from("organizations")
    .select("id, name, city, status, created_at")
    .order("created_at", { ascending: false });

  return (
    <>
      <PageHeader title="Organizations" subtitle="Every PG or hostel business on the platform. Create one, then give its owner a login." />

      <section aria-label="Organizations" className="mb-10">
        {orgs && orgs.length > 0 ? (
          <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
            {orgs.map((o) => (
              <li key={o.id}>
                <Link href={`/l0/${o.id}`} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-zinc-50">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Icon name="building" /></span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-zinc-900">{o.name}</span>
                      <span className="block text-xs text-zinc-500">{[o.city, `added ${formatTimestamp(o.created_at)}`].filter(Boolean).join(" · ")}</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {o.status === "suspended" ? <Badge tone="bad">Suspended</Badge> : <Badge tone="good">Active</Badge>}
                    <Icon name="chevron" className="h-4 w-4 text-zinc-400" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="building" title="No organizations yet">Create the first one below. You will set up its owner login at the same time.</EmptyState>
        )}
      </section>

      <Card>
        <h2 className="text-base font-semibold">Create a new organization and its first owner</h2>
        <p className="mb-5 mt-1 text-sm text-zinc-500">The owner is asked to choose their own password the first time they sign in.</p>
        <CreateOrganizationForm />
      </Card>
    </>
  );
}
