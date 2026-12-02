import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser, getMyOrganizations } from "@/lib/auth/session";
import { logout } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/server";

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
    <main className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-xl font-semibold">Hello, {user.fullName}</h1>
      {memberships.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-600">
          Your account isn&apos;t linked to any active organization yet. Ask your administrator.
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {memberships.map((m) => {
            const org = Array.isArray(m.organizations) ? m.organizations[0] : m.organizations;
            return org ? (
              <li key={org.id}>
                <Link className="text-blue-700 underline" href={`/o/${org.slug}`}>{org.name}</Link>
              </li>
            ) : null;
          })}
        </ul>
      )}
      <form action={logout} className="mt-8">
        <button className="text-sm text-zinc-500 underline">Sign out</button>
      </form>
    </main>
  );
}
