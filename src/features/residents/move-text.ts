import { formatDate, formatMoney } from "../../lib/format";

/** What the database says happens to one fee when someone moves or a fee is changed. */
export type FeeResult = {
  label: string; action: "keep" | "amount" | "plan" | "stop"; old_amount: number; new_amount?: number; from?: string; extra: number; credit: number;
};
export type MoveResult = { fees: FeeResult[]; left_over: number; when?: "now" | "planned"; on?: string };

/** The fee part of a move in short sentences, for the preview and the message after saving. */
export function feeLines(result: Pick<MoveResult, "fees" | "left_over">, currency: string): string[] {
  const money = (n: number) => formatMoney(n, currency);
  const lines: string[] = [];
  for (const f of result.fees) {
    if (f.action === "stop") lines.push(`${f.label} stops.`);
    else if (Number(f.new_amount) === Number(f.old_amount)) lines.push(`${f.label} stays ${money(f.old_amount)}.`);
    else lines.push(`${f.label}: ${money(f.old_amount)} → ${money(Number(f.new_amount))} from ${formatDate(f.from)}.`);
    if (Number(f.extra) > 0) lines.push(`Extra for the remaining days: ${money(f.extra)}.`);
    if (Number(f.credit) > 0) lines.push(`Less for the remaining days: ${money(f.credit)}.`);
  }
  if (lines.length === 0) lines.push("Fees stay the same.");
  if (Number(result.left_over) > 0) lines.push(`Give back ${money(result.left_over)} yourself: there is no fee left to take it off.`);
  return lines;
}

export type FeeChange = { assignment: string; action: "keep" | "amount" | "plan" | "stop"; amount?: number; plan?: string };

/** One line of the move history on the resident page. */
export function moveTitle(m: { kind: string; from_label: string | null; to_label: string | null; from: string; to: string }): string {
  if (m.kind === "fee") return "Fee changed";
  if (m.kind === "building") return `${m.from}${m.from_label ? `, ${m.from_label}` : ""} → ${m.to}${m.to_label ? `, ${m.to_label}` : ""}`;
  return `${m.kind === "swap" ? "Swapped: " : ""}${m.from_label ?? "No bed"} → ${m.to_label ?? "No bed"}`;
}
