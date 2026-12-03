import { getOrgContext } from "@/lib/auth/org-context";
import { logout } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/server";
import { AppShell, type NavItem } from "@/components/app-shell";

export default async function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, user, can } = await getOrgContext(slug);
  const [canTeam, canFees, canStaff, canExpenses, canReports, canSettings, canComplaints, canRoles, canResidents] = await Promise.all([
    can("members.manage"), can("fees.view"), can("staff.view"), can("expenses.manage"), can("reports.view"), can("org.manage"), can("complaints.manage"), can("roles.manage"), can("residents.manage"),
  ]);

  const supabase = await createClient();
  const { count: unread } = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("organization_id", org.id).is("read_at", null);
  const { data: membership } = await supabase
    .from("org_members").select("roles(name)").eq("organization_id", org.id).eq("profile_id", user.id).maybeSingle();
  const role = Array.isArray(membership?.roles) ? membership?.roles[0]?.name : (membership?.roles as { name: string } | null | undefined)?.name;

  const base = `/o/${slug}`;
  const items: NavItem[] = [
    ...(canReports ? [{ href: `${base}/dashboard`, label: "Dashboard", icon: "dashboard" as const, group: "Overview" }] : []),
    { href: base, label: "Buildings", icon: "building", group: "Overview", exact: true },
    { href: `${base}/notifications`, label: "Notifications", icon: "bell", group: "Overview", badge: unread ?? 0 },
    { href: `${base}/residents`, label: "Residents", icon: "users", group: "People" },
    ...(canResidents ? [{ href: `${base}/requests`, label: "Room requests", icon: "building" as const, group: "People" }] : []),
    ...(canStaff ? [{ href: `${base}/staff`, label: "Staff", icon: "briefcase" as const, group: "People" }] : []),
    ...(canComplaints ? [{ href: `${base}/complaints`, label: "Complaints", icon: "tool" as const, group: "People" }] : []),
    ...(canTeam ? [{ href: `${base}/team`, label: "Team", icon: "shield" as const, group: "People" }] : []),
    ...(canFees ? [{ href: `${base}/fees`, label: "Fees", icon: "rupee" as const, group: "Money" }] : []),
    ...(canExpenses || canReports ? [{ href: `${base}/expenses`, label: "Expenses", icon: "receipt" as const, group: "Money" }] : []),
    ...(canReports ? [{ href: `${base}/reports`, label: "Reports", icon: "chart" as const, group: "Money" }] : []),
    ...(canRoles ? [{ href: `${base}/roles`, label: "Roles", icon: "shield" as const, group: "Admin" }] : []),
    ...(canSettings ? [{ href: `${base}/activity`, label: "Activity", icon: "chart" as const, group: "Admin" }] : []),
    ...(canSettings ? [{ href: `${base}/settings`, label: "Settings", icon: "cog" as const, group: "Admin" }] : []),
  ];

  return (
    <AppShell
      orgName={org.name}
      userName={user.fullName}
      roleLabel={user.isPlatformAdmin ? "Platform admin" : role}
      items={items}
      signOut={logout}
      searchAction={`${base}/search`}
      banner={org.status !== "active" ? <p className="bg-red-50 px-4 py-2 text-center text-sm text-red-700 print:hidden">This organization is suspended.</p> : null}
    >
      {children}
    </AppShell>
  );
}
