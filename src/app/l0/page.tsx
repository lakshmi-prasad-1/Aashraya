import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, EmptyState, PageHeader } from "@/components/kit";
import { ACTIVE_STATUS_TONE, toneOf } from "@/lib/status";
import { Icon } from "@/components/icons";
import { formatTimestamp } from "@/lib/format";
import { CreateOrganizationForm } from "./create-organization-form";

export const metadata = { title: "Organizations" };

export default async function L0Home() {
  await requirePlatformAdmin();
  const supabase = await createClient();
  const { data: orgs, error } = await supabase
    .from("organizations")
    .select("id, name, city, status, created_at")
    .order("created_at", { ascending: false });
  if (error) console.error("l0 home: could not load organizations", error);

  return (
    <>
      <PageHeader title="Organizations" subtitle="Every PG on the platform. Add one, then give its owner a login." />

      <section aria-label="Organizations" className="mb-10">
        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load organizations. Please refresh.</p>
        ) : orgs && orgs.length > 0 ? (
          <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
            {orgs.map((o) => (
              <li key={o.id}>
                <Link href={`/l0/${o.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-zinc-50">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600"><Icon name="building" /></span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-zinc-900">{o.name}</span>
                      <span className="block text-sm text-zinc-600">{[o.city, `added ${formatTimestamp(o.created_at)}`].filter(Boolean).join(" · ")}</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={toneOf(ACTIVE_STATUS_TONE, o.status)}>{o.status === "suspended" ? "Suspended" : "Active"}</Badge>
                    <Icon name="chevron" className="h-4 w-4 text-zinc-400" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="building" title="No organizations yet">Add the first one below. You set up its owner login at the same time.</EmptyState>
        )}
      </section>

      <Card>
        <h2 className="font-display text-xl font-medium text-zinc-900">Add an organization and its first owner</h2>
        <p className="mb-5 mt-1 text-sm text-zinc-600">The owner chooses their own password the first time they sign in.</p>
        <CreateOrganizationForm />
      </Card>
    </>
  );
}
