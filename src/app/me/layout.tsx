import { logout } from "@/app/login/actions";
import { AppShell, type AttentionItem, type BottomNavItem, type NavItem } from "@/components/app-shell";
import { EmptyState } from "@/components/kit";
import { requireUser } from "@/lib/auth/session";
import { addDays, formatMoney } from "@/lib/format";
import { getPortal } from "@/features/portal/data";
import { getMyMess } from "@/features/portal/mess";
import { changedMeals } from "@/features/mess/menu";
import { getMyPayments } from "@/features/payments/data";
import { getBranding } from "@/features/portal/branding";
import { logoFor } from "@/lib/branding/logo-url";

/** Residents get the same frame as owners and managers (sidebar, phone top bar and bottom bar), with their own menu. */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const [user, portal, branding, mess, mine] = await Promise.all([requireUser(), getPortal(), getBranding(), getMyMess(), getMyPayments().catch(() => null)]);

  if (!portal) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <EmptyState icon="lock" title="Your resident portal is closed">
          Contact your owner or manager.
        </EmptyState>
        <form action={logout} className="mt-4 flex justify-center">
          <button className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-100">Sign out</button>
        </form>
      </main>
    );
  }

  const s = portal.sections;
  const items: NavItem[] = [
    { href: "/me", label: "Home", icon: "home", group: "Overview", exact: true },
    ...(mess ? [{ href: "/me/food", label: "Food", icon: "food" as const, group: "Overview" }] : []),
    ...(s.announcements ? [{ href: "/me/notices", label: "Notices", icon: "bell" as const, group: "Overview" }] : []),
    ...(s.fees || s.payments ? [{ href: "/me/payments", label: "Payments", icon: "rupee" as const, group: "Money" }] : []),
    ...(s.complaints || s.bed_changes ? [{ href: "/me/requests", label: "Requests", icon: "tool" as const, group: "Help" }] : []),
    { href: "/me/account", label: "Account", icon: "user", group: "You" },
  ];
  // the phone bar, in the order people use it; five fit, the rest (Account) is in the menu
  const bottomNav: BottomNavItem[] = ["/me", "/me/food", "/me/payments", "/me/requests", "/me/notices", "/me/account"]
    .flatMap((href) => items.filter((i) => i.href === href)).slice(0, 5);

  const overdue = Number(portal.balance?.overdue ?? 0);
  const overdueFees = (portal.dues ?? []).filter((d) => Number(d.outstanding) > 0 && d.due_date < portal.today).length;
  const changed = changedMeals(mess?.days[0]);
  // a rejected payment stays here until it is sent again, for a week at most
  const weekAgo = addDays(portal.today, -7);
  const rejected = (mine?.submissions ?? []).filter((x) => x.status === "rejected" && (x.reviewed_at ?? "") >= weekAgo && !mine!.submissions.some((y) => y.created_at > x.created_at && y.status !== "withdrawn"));
  const attention: AttentionItem[] = [
    ...(rejected.length > 0 ? [{ href: "/me/payments", label: "Payment rejected", icon: "alert" as const, count: rejected.length, tone: "bad" as const, detail: rejected[0].reject_reason ?? undefined }] : []),
    ...(overdue > 0 && overdueFees > 0
      ? [{ href: "/me/payments", label: "Overdue fees", icon: "rupee" as const, count: overdueFees, tone: "bad" as const, detail: formatMoney(overdue, portal.resident.currency) }] : []),
    ...(changed.length > 0 ? [{ href: "/me/food", label: "Food changed today", icon: "food" as const, count: changed.length, detail: changed.map((m) => m.name).join(", ") }] : []),
  ];

  return (
    <AppShell
      orgName={portal.resident.organization}
      logoSrc={branding ? logoFor({ id: branding.orgId, at: branding.orgLogo }, { id: branding.buildingId, at: branding.buildingLogo }) : null}
      userName={user.fullName}
      roleLabel="Resident"
      items={items}
      attention={attention}
      bottomNav={bottomNav}
      signOut={logout}
    >
      {children}
    </AppShell>
  );
}
