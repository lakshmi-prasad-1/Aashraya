import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/login/actions";
import { CreateOrganizationForm } from "./create-organization-form";

export default async function L0Home() {
  const user = await requirePlatformAdmin();
  const supabase = await createClient();
  const { data: orgs } = await supabase
    .from("organizations")
    .select("id, name, city, status, created_at")
    .order("created_at", { ascending: false });

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Platform console (L0)</h1>
          <p className="text-sm text-zinc-500">Signed in as {user.fullName}</p>
        </div>
        <form action={logout}>
          <button className="text-sm text-zinc-500 underline">Sign out</button>
        </form>
      </header>

      <section className="mt-8">
        <h2 className="mb-2 font-medium">Organizations ({orgs?.length ?? 0})</h2>
        {orgs && orgs.length > 0 ? (
          <ul className="divide-y rounded-lg border border-zinc-200">
            {orgs.map((o) => (
              <li key={o.id} className="flex items-center justify-between px-4 py-3">
                <Link href={`/l0/${o.id}`} className="font-medium text-blue-700 hover:underline">{o.name}</Link>
                <span className="text-sm text-zinc-500">
                  {o.city ?? ""} {o.status === "suspended" ? <b className="ml-2 text-red-600">Suspended</b> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">No organizations yet. Create the first one below.</p>
        )}
      </section>

      <section className="mt-10 rounded-lg border border-zinc-200 p-4">
        <h2 className="mb-4 font-medium">Create a new organization and its first owner</h2>
        <CreateOrganizationForm />
      </section>
    </main>
  );
}
