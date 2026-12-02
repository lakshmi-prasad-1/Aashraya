import Link from "next/link";
import { getOrgContext } from "@/lib/auth/org-context";
import { logout } from "@/app/login/actions";

export default async function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, user, can } = await getOrgContext(slug);
  const [canTeam, canFees, canStaff, canExpenses, canReports, canSettings] = await Promise.all([
    can("members.manage"),
    can("fees.view"),
    can("staff.view"),
    can("expenses.manage"),
    can("reports.view"),
    can("org.manage"),
  ]);

  const link = "hover:text-zinc-900";
  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="border-b border-zinc-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href={`/o/${slug}`} className="font-semibold text-zinc-900">{org.name}</Link>
            <nav className="flex flex-wrap gap-4 text-sm text-zinc-600">
              {canReports ? <Link href={`/o/${slug}/dashboard`} className={link}>Dashboard</Link> : null}
              <Link href={`/o/${slug}`} className={link}>Buildings</Link>
              <Link href={`/o/${slug}/residents`} className={link}>Residents</Link>
              {canFees ? <Link href={`/o/${slug}/fees`} className={link}>Fees</Link> : null}
              {canStaff ? <Link href={`/o/${slug}/staff`} className={link}>Staff</Link> : null}
              {canExpenses || canReports ? <Link href={`/o/${slug}/expenses`} className={link}>Expenses</Link> : null}
              {canReports ? <Link href={`/o/${slug}/reports`} className={link}>Reports</Link> : null}
              {canTeam ? <Link href={`/o/${slug}/team`} className={link}>Team</Link> : null}
              {canSettings ? <Link href={`/o/${slug}/settings`} className={link}>Settings</Link> : null}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm text-zinc-500">
            <span>{user.fullName}</span>
            <form action={logout}><button className="underline">Sign out</button></form>
          </div>
        </div>
      </header>
      {org.status !== "active" ? (
        <p className="bg-red-50 px-4 py-2 text-center text-sm text-red-700">This organization is suspended.</p>
      ) : null}
      <main className="mx-auto max-w-5xl px-4 py-8 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}
