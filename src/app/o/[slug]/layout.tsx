import { getNavSignals, getOrgContext } from "@/lib/auth/org-context";
import { logout } from "@/app/login/actions";
import { formatMoney, todayIn } from "@/lib/format";
import { logoSrc } from "@/lib/branding/logo-url";
import { planNotice } from "@/lib/plans";
import { AppShell, type AttentionItem, type BottomNavItem, type NavItem } from "@/components/app-shell";

export default async function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // the sidebar counts load alongside the organization: one round trip, not two
  const [{ org, user, can, role }, signals] = await Promise.all([getOrgContext(slug), getNavSignals(slug)]);
  const { unread, openComplaints, pendingRequests, newEnquiries, pendingPayments, overdue } = signals;
  const [canTeam, canFees, canStaff, canExpenses, canReports, canSettings, canComplaints, canRoles, canResidents, canRecord, canMethods] = await Promise.all([
    can("members.manage"), can("fees.view"), can("staff.view"), can("expenses.manage"), can("reports.view"), can("org.manage"), can("complaints.manage"), can("roles.manage"), can("residents.manage"), can("payments.record"), can("payment_methods.manage"),
  ]);

  const plan = planNotice(org.plan, org.plan_until, todayIn(org.timezone));
  const base = `/o/${slug}`;
  // one icon per entry; money screens together
  const items: NavItem[] = [
    ...(canReports ? [{ href: `${base}/dashboard`, label: "Dashboard", icon: "dashboard" as const, group: "Overview" }] : []),
    { href: base, label: "Buildings", icon: "building", group: "Overview", exact: true },
    { href: `${base}/mess`, label: "Mess menu", icon: "food", group: "Overview" },
    { href: `${base}/notifications`, label: "Notifications", icon: "bell", group: "Overview" },
    { href: `${base}/residents`, label: "Residents", icon: "users", group: "People" },
    ...(canResidents ? [{ href: `${base}/enquiries`, label: "Enquiries", icon: "inbox" as const, group: "People" }] : []),
    ...(canResidents ? [{ href: `${base}/reservations`, label: "Reservations", icon: "calendar" as const, group: "People" }] : []),
    ...(canResidents ? [{ href: `${base}/requests`, label: "Requests", icon: "swap" as const, group: "People" }] : []),
    ...(canComplaints ? [{ href: `${base}/complaints`, label: "Complaints", icon: "tool" as const, group: "People" }] : []),
    ...(canFees ? [{ href: `${base}/fees`, label: "Fees", icon: "rupee" as const, group: "Money" }] : []),
    ...(canRecord ? [{ href: `${base}/payments`, label: "Payments to check", icon: "checkCircle" as const, group: "Money" }] : []),
    ...(canMethods ? [{ href: `${base}/payment-methods`, label: "Payment methods", icon: "wallet" as const, group: "Money" }] : []),
    ...(canFees ? [{ href: `${base}/utilities`, label: "Utility bills", icon: "file" as const, group: "Money" }] : []),
    ...(canFees ? [{ href: `${base}/billing`, label: "Billing rules", icon: "clipboard" as const, group: "Money" }] : []),
    ...(canExpenses || canReports ? [{ href: `${base}/expenses`, label: "Expenses", icon: "receipt" as const, group: "Money" }] : []),
    ...(canStaff ? [{ href: `${base}/staff`, label: "Staff and salaries", icon: "briefcase" as const, group: "Money" }] : []),
    ...(canReports ? [{ href: `${base}/reports`, label: "Reports", icon: "chart" as const, group: "Money" }] : []),
    ...(canTeam ? [{ href: `${base}/team`, label: "Team", icon: "users2" as const, group: "Admin" }] : []),
    ...(canRoles ? [{ href: `${base}/roles`, label: "Roles", icon: "shield" as const, group: "Admin" }] : []),
    ...(canSettings ? [{ href: `${base}/activity`, label: "Activity", icon: "history" as const, group: "Admin" }] : []),
    ...(canSettings ? [{ href: `${base}/settings`, label: "Settings", icon: "cog" as const, group: "Admin" }] : []),
  ];
  // what is waiting for this person, most urgent money first only when there is something to chase
  const attention: AttentionItem[] = [
    ...(unread > 0 ? [{ href: `${base}/notifications`, label: "Notifications", icon: "bell" as const, count: unread }] : []),
    ...(canRecord && pendingPayments ? [{ href: `${base}/payments`, label: "Payments to check", icon: "rupee" as const, count: pendingPayments }] : []),
    ...(canResidents && newEnquiries ? [{ href: `${base}/enquiries`, label: "New enquiries", icon: "inbox" as const, count: newEnquiries }] : []),
    ...(canResidents && pendingRequests ? [{ href: `${base}/requests`, label: "Resident requests", icon: "swap" as const, count: pendingRequests }] : []),
    ...(canComplaints && openComplaints ? [{ href: `${base}/complaints`, label: "Open complaints", icon: "tool" as const, count: openComplaints }] : []),
    ...(canFees && overdue && overdue.residents > 0
      ? [{ href: `${base}/fees`, label: "Overdue rent", icon: "rupee" as const, count: overdue.residents, tone: "bad" as const,
           detail: `${formatMoney(overdue.amount, org.currency)} from ${overdue.residents === 1 ? "1 resident" : `${overdue.residents} residents`}` }]
      : []),
  ];
  // phone shortcuts: the four screens people open all day
  const bottomNav: BottomNavItem[] = [
    canReports ? { href: `${base}/dashboard`, label: "Dashboard", icon: "dashboard" } : { href: base, label: "Buildings", icon: "building", exact: true },
    { href: `${base}/residents`, label: "Residents", icon: "users" },
    ...(canFees ? [{ href: `${base}/fees`, label: "Fees", icon: "rupee" as const }] : []),
    canComplaints ? { href: `${base}/complaints`, label: "Complaints", icon: "tool", badge: openComplaints ?? undefined } : { href: `${base}/notifications`, label: "Alerts", icon: "bell", badge: unread },
  ];

  return (
    <AppShell
      orgName={org.name}
      logoSrc={logoSrc("org", org.id, org.logo_updated_at)}
      userName={user.fullName}
      roleLabel={user.isPlatformAdmin ? "Platform admin" : (role ?? undefined)}
      items={items}
      attention={attention}
      bottomNav={bottomNav}
      signOut={logout}
      searchAction={`${base}/search`}
      banner={
        org.status !== "active" ? <p className="bg-red-50 px-4 py-2 text-center text-sm text-red-700 print:hidden">This organization is suspended.</p>
        : plan ? <p role="status" className={`px-4 py-2 text-center text-sm print:hidden ${plan.tone === "bad" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-900"}`}>{plan.text}</p>
        : null
      }
    >
      {children}
    </AppShell>
  );
}
