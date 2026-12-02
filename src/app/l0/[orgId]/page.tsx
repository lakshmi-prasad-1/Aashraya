import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { setOrganizationStatus } from "../actions";
import { AddMemberForm, ResetPasswordForm } from "./member-forms";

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
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Link href="/l0" className="text-sm text-blue-700 hover:underline">← All organizations</Link>
      <div className="mt-2 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{org.name}</h1>
          <p className="text-sm text-zinc-500">
            {[org.address, org.city, org.state, org.pincode].filter(Boolean).join(", ") || "No address"} ·{" "}
            ~{org.expected_building_count ?? "?"} buildings · ~{org.avg_strength ?? "?"} people
          </p>
          <p className="mt-1 text-sm">
            Status: <b className={org.status === "active" ? "text-green-700" : "text-red-600"}>{org.status}</b>
          </p>
        </div>
        <form action={setOrganizationStatus}>
          <input type="hidden" name="orgId" value={org.id} />
          <input type="hidden" name="status" value={org.status === "active" ? "suspended" : "active"} />
          <button className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50">
            {org.status === "active" ? "Suspend" : "Reactivate"}
          </button>
        </form>
      </div>

      <section className="mt-8">
        <h2 className="mb-2 font-medium">People with a login ({members?.length ?? 0})</h2>
        <ul className="divide-y rounded-lg border border-zinc-200">
          {(members ?? []).map((m) => {
            const p = one(m.profiles);
            const r = one(m.roles);
            return (
              <li key={m.id} className="space-y-2 px-4 py-3">
                <div className="flex items-center justify-between">
                  <span><b>{p?.full_name}</b> <span className="text-sm text-zinc-500">({p?.login_id})</span></span>
                  <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs">{r?.name}</span>
                </div>
                {p ? <ResetPasswordForm profileId={p.id} /> : null}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-8 rounded-lg border border-zinc-200 p-4">
        <h2 className="mb-4 font-medium">Add owner / manager / staff login</h2>
        <AddMemberForm orgId={org.id} />
      </section>
    </main>
  );
}
