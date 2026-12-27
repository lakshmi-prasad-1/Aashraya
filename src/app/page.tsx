import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser, getMyOrganizations } from "@/lib/auth/session";
import { logout } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/server";
import { Icon } from "@/components/icons";
import { LogoMark } from "@/components/logo-mark";
import { logoSrc } from "@/lib/branding/logo-url";
import { Card, EmptyState } from "@/components/kit";

export const metadata: Metadata = { title: "Choose your PG" };

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) {
    // getCurrentUser is also null when the profile is disabled. Only a visitor who is signed in but disabled gets the notice.
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getUser();
    redirect(auth.user ? "/login?notice=disabled" : "/login");
  }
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
    <main className="min-h-dvh px-4 py-10 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-xl">
        <div className="mb-8 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-blue-700 text-white"><Icon name="building" className="h-5 w-5" /></span>
          <p className="font-semibold text-zinc-900">Aashraya</p>
        </div>

        <h1 className="font-display text-3xl font-medium tracking-tight text-zinc-900 sm:text-4xl">Choose your PG</h1>

        {memberships.length === 0 ? (
          <div className="mt-8">
            <EmptyState icon="building" title="No PG linked to your account">
              Ask your owner to add you.
            </EmptyState>
          </div>
        ) : (
          <Card padded={false} className="mt-8 overflow-hidden">
            <ul className="divide-y divide-zinc-100">
              {memberships.map((m) => {
                const org = Array.isArray(m.organizations) ? m.organizations[0] : m.organizations;
                return org ? (
                  <li key={org.id}>
                    <Link href={`/o/${org.slug}`} className="group flex min-h-16 items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-zinc-50 sm:px-6">
                      <span className="flex min-w-0 items-center gap-3">
                        {logoSrc("org", org.id, org.logo_updated_at)
                          ? <LogoMark src={logoSrc("org", org.id, org.logo_updated_at)} className="h-10 w-10" />
                          : <Icon name="building" className="h-5 w-5 shrink-0 text-zinc-500" />}
                        <span className="truncate font-semibold text-zinc-800">{org.name}</span>
                      </span>
                      <Icon name="chevron" className="h-5 w-5 shrink-0 text-zinc-400 group-hover:text-blue-700" />
                    </Link>
                  </li>
                ) : null;
              })}
            </ul>
          </Card>
        )}

        <div className="mt-7 flex items-center justify-between gap-4">
          <p className="text-sm text-zinc-600">Signed in as {user.fullName}</p>
          <form action={logout}>
            <button className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900">Sign out</button>
          </form>
        </div>
      </div>
    </main>
  );
}
