import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser, getMyOrganizations } from "@/lib/auth/session";
import { logout } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/server";
import { Icon } from "@/components/icons";
import { Card, EmptyState } from "@/components/kit";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?notice=disabled");
  if (user.mustChangePassword) redirect("/change-password");
  if (user.isPlatformAdmin) redirect("/l0");

  // Residents have a portal login but no organization membership: send them to their own page.
  const supabase = await createClient();
  const { data: residentLink } = await supabase.from("resident_logins").select("profile_id").eq("profile_id", user.id).maybeSingle();
  if (residentLink) redirect("/me");

  const memberships = await getMyOrganizations();
  if (memberships.length === 1) {
    const org = Array.isArray(memberships[0].organizations) ? memberships[0].organizations[0] : memberships[0].organizations;
    if (org) redirect(`/o/${org.slug}`);
  }

  return (
    <main className="relative min-h-dvh overflow-hidden px-4 py-10 sm:px-6 sm:py-16">
      <div className="pointer-events-none absolute -right-36 -top-40 h-[30rem] w-[30rem] rounded-full bg-[#e6eadb] blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -bottom-48 -left-40 h-[32rem] w-[32rem] rounded-full bg-[#e9e4d7] blur-3xl" aria-hidden="true" />
      <div className="relative mx-auto max-w-xl">
        <div className="mb-9 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-700 text-white shadow-sm"><Icon name="building" className="h-5 w-5" /></span>
          <div>
            <p className="font-semibold tracking-tight text-zinc-900">PG Manager</p>
            <p className="text-xs text-zinc-500">The property desk</p>
          </div>
        </div>

        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-700">Your workspace</p>
        <h1 className="font-display text-4xl font-medium tracking-tight text-zinc-900 sm:text-5xl">Welcome, {user.fullName}</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-500">Choose an organization to continue managing its day-to-day operations.</p>

        {memberships.length === 0 ? (
          <div className="mt-8">
            <EmptyState icon="building" title="No workspace access yet">
              Your account isn&apos;t linked to any active organization yet. Ask your administrator.
            </EmptyState>
          </div>
        ) : (
          <Card className="mt-8 overflow-hidden p-0">
            <div className="border-b border-zinc-200/80 px-5 py-4 sm:px-6">
              <h2 className="font-display text-xl font-medium text-zinc-900">Your organizations</h2>
              <p className="mt-1 text-sm text-zinc-500">Select a workspace to open its dashboard.</p>
            </div>
            <ul className="divide-y divide-zinc-100">
              {memberships.map((m) => {
                const org = Array.isArray(m.organizations) ? m.organizations[0] : m.organizations;
                return org ? (
                  <li key={org.id}>
                    <Link href={`/o/${org.slug}`} className="group flex min-h-20 items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-zinc-50 sm:px-6">
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 ring-1 ring-blue-100 transition-colors group-hover:bg-blue-100"><Icon name="building" className="h-5 w-5" /></span>
                        <span className="truncate font-semibold text-zinc-800">{org.name}</span>
                      </span>
                      <Icon name="chevron" className="h-5 w-5 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-1 group-hover:text-blue-700" />
                    </Link>
                  </li>
                ) : null;
              })}
            </ul>
          </Card>
        )}

        <div className="mt-7 flex items-center justify-between gap-4">
          <p className="text-xs text-zinc-500">Signed in as {user.fullName}</p>
          <form action={logout}>
            <button className="inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-white hover:text-zinc-900">Sign out</button>
          </form>
        </div>
      </div>
    </main>
  );
}
