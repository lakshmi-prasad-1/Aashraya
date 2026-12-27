import Link from "next/link";
import { ButtonLink, PageHeader, SectionTitle } from "@/components/kit";
import { IdentityBanner } from "@/components/identity-banner";
import { requireUser } from "@/lib/auth/session";
import { logoFor } from "@/lib/branding/logo-url";
import { getBranding } from "@/features/portal/branding";
import { getPortal, portalText } from "@/features/portal/data";
import { getMyMess } from "@/features/portal/mess";
import { mealStates } from "@/features/mess/menu";
import { MealInfo } from "@/features/mess/meal-info";
import { summarizeFees } from "@/features/portal/fee-summary";
import { FeeBreakdown, FeeTotals, monthRows } from "./fee-overview";
import { FeePlanCard } from "./fee-plan-card";
import { getMyPayments } from "@/features/payments/data";
import { formatMoney } from "@/lib/format";
import { ComplaintList, DueList, listClass, Notice } from "./parts";

export const metadata = { title: "My portal" };

export default async function PortalHome() {
  const [user, p, branding, mess, mine] = await Promise.all([requireUser(), getPortal(), getBranding(), getMyMess(), getMyPayments()]);
  if (!p) return null; // the layout explains that the portal is closed
  const cur = p.resident.currency;
  // "today" comes from the database in the organization's time zone (the server clock is UTC, which is the wrong day for the first 5½ hours after midnight in India)
  const today = p.today;
  const name = portalText(p, "full_name") ?? "resident";
  const place = [portalText(p, "building"), portalText(p, "room") && `Room ${portalText(p, "room")}`, portalText(p, "bed") && `Bed ${portalText(p, "bed")}`].filter(Boolean).join(" · ");
  // oldest first: that is the one to pay first
  const unpaid = (p.dues ?? []).filter((d) => Number(d.outstanding) > 0).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const summary = p.dues ? summarizeFees(p.dues, today) : null;
  const food = mess?.days[0];
  const foodStates = mess && food ? mealStates(food.meals, mess.now) : null;
  const openComplaints = (p.complaints ?? []).filter((c) => c.status !== "resolved" && c.status !== "closed");

  return (
    <>
      <IdentityBanner organization={p.resident.organization} person={user.fullName} role="Resident"
        logoSrc={branding ? logoFor({ id: branding.orgId, at: branding.orgLogo }, { id: branding.buildingId, at: branding.buildingLogo }) : null} />
      <PageHeader
        title={`Hello, ${name.split(" ")[0]}`}
        subtitle={place || undefined}
        actions={<>
          {mine ? <ButtonLink href="/me/payments/pay" icon="rupee">Pay</ButtonLink> : null}
          {p.sections.complaints ? <ButtonLink href="/me/requests" icon="tool" variant={mine ? "secondary" : "primary"}>New Complaint</ButtonLink> : null}
        </>}
      />

      {summary ? <FeeTotals summary={summary} currency={cur} credit={Number(p.balance?.credit ?? 0)} /> : null}
      {mine && mine.waiting > 0 ? <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">{formatMoney(mine.waiting, cur)} is waiting to be checked. <Link href="/me/payments" className="font-semibold underline">See it</Link></p> : null}

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-2">
        {food && food.meals.length > 0 ? (
          <div>
            <SectionTitle>Food Today</SectionTitle>
            <ul className={listClass}>
              {food.meals.map((m) => <li key={m.slot} className="px-4 py-3"><MealInfo meal={m} state={foodStates?.get(m.slot)} /></li>)}
            </ul>
            <Link href="/me/food" className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">See the next 7 days</Link>
          </div>
        ) : null}

        {summary && summary.months.length > 0 ? (
          <div>
            <FeeBreakdown title="This month" first="Month" currency={cur}
              rows={[{ key: "now", label: monthRows({ ...summary, months: [{ month: today.slice(0, 7), ...summary.thisMonth }] })[0].label, ...summary.thisMonth }]} />
            <Link href="/me/payments" className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">See every month</Link>
          </div>
        ) : null}

        {p.sections.fees ? <FeePlanCard currency={cur} /> : null}

        {unpaid.length > 0 ? (
          <div>
            <SectionTitle>Pending Fees</SectionTitle>
            <DueList dues={unpaid.slice(0, 3)} today={today} currency={cur} />
            {unpaid.length > 3 ? <Link href="/me/payments" className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-blue-700 underline">See all {unpaid.length} unpaid</Link> : null}
          </div>
        ) : null}

        {p.announcements?.[0] ? (
          <div>
            <SectionTitle>Notice</SectionTitle>
            <Notice notice={p.announcements[0]} />
          </div>
        ) : null}

        {openComplaints.length > 0 ? (
          <div>
            <SectionTitle>Open Complaints</SectionTitle>
            <ComplaintList complaints={openComplaints.slice(0, 3)} />
          </div>
        ) : null}
      </div>
    </>
  );
}
