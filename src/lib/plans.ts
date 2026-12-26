export const PLANS = [
  ["trial", "Free trial"],
  ["starter", "Starter"],
  ["standard", "Standard"],
  ["pro", "Pro"],
] as const;

export const PLAN_LABEL: Record<string, string> = Object.fromEntries(PLANS);

export type PlanNotice = { tone: "warn" | "bad"; text: string } | null;

/** What to tell the owner about their plan, or nothing when all is well. `today` is YYYY-MM-DD in the organization's time zone. */
export function planNotice(plan: string, planUntil: string | null | undefined, today: string): PlanNotice {
  if (!planUntil) return null;
  const days = Math.round((Date.parse(`${planUntil}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const name = plan === "trial" ? "free trial" : `${PLAN_LABEL[plan] ?? plan} plan`;
  if (days < 0) return { tone: "bad", text: `Your ${name} ended on ${planUntil.split("-").reverse().join("/")}. Please contact your administrator to continue.` };
  if (days <= 7) return { tone: "warn", text: days === 0 ? `Your ${name} ends today.` : `Your ${name} ends in ${days} ${days === 1 ? "day" : "days"}. Contact your administrator to continue.` };
  return null;
}
