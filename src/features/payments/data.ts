import "server-only";
import { cache } from "react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ACCOUNT_KINDS, PROOF_RULES, QUESTION_TYPES } from "./kinds";

const text = z.string().nullable();
export const questionsSchema = z.array(z.object({ id: z.string(), label: z.string(), type: z.enum(QUESTION_TYPES), required: z.boolean(), options: z.array(z.string()) }));
export const proofRuleSchema = z.enum(PROOF_RULES);
const answers = z.array(z.object({ label: z.string(), type: z.enum(QUESTION_TYPES), value: z.string() }));
const mySchema = z.object({
  org_id: z.string(), org_name: z.string(), currency: z.string(), today: z.string(), resident_code: text,
  dues: z.array(z.object({ label: z.string(), due_date: z.string(), outstanding: z.number() })),
  methods: z.array(z.object({
    id: z.string(), kind: z.enum(ACCOUNT_KINDS), label: z.string(), holder_name: text, upi_id: text, phone: text, bank_name: text,
    account_number: text, ifsc: text, instructions: text, qr_version: text,
    proof_rule: proofRuleSchema, questions: questionsSchema,
  })),
  waiting: z.number(),
  submissions: z.array(z.object({
    id: z.string(), amount: z.number(), utr: z.string(), paid_on: z.string(), status: z.enum(["pending", "approved", "rejected", "withdrawn"]), method: text,
    created_at: z.string(), reviewed_at: text, reject_reason: text, has_proof: z.boolean(), answers, receipt_no: text, reversed: z.boolean(), reverse_reason: text,
  })),
});
export type MyPayments = z.infer<typeof mySchema>;

/** What the signed-in resident can pay, where, and what they already sent. Null when the property has turned payments off for residents. */
export const getMyPayments = cache(async (): Promise<MyPayments | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_payments_page");
  if (error?.code === "42501") return null;
  if (error) throw new Error("Could not load your payments.");
  return data ? mySchema.parse(data) : null;
});

const pageSchema = z.object({
  counts: z.object({ pending: z.number(), approved: z.number(), rejected: z.number(), pending_amount: z.number() }),
  rows: z.array(z.object({
    id: z.string(), resident_id: z.string(), resident: z.string(), code: text, building: z.string(), amount: z.number(), utr: z.string(), paid_on: z.string(), note: text,
    account: z.object({ label: z.string(), kind: z.string(), upi_id: z.string().optional(), phone: z.string().optional(), account_end: z.string().optional() }),
    account_off: z.boolean(), proof_id: text, answers, status: z.string(), created_at: z.string(), reviewed_at: text, reviewer: text, reject_reason: text,
    payment_id: text, receipt_no: text, reversed: z.boolean(), pending_fees: z.number(),
    recorded: z.object({ receipt_no: z.string(), same: z.boolean() }).nullable(),
    before: z.object({ same_resident: z.boolean(), reason: text }).nullable(),
  })),
});
export type SubmissionPage = z.infer<typeof pageSchema>;
export type SubmissionRow = SubmissionPage["rows"][number];

export async function getSubmissions(orgId: string, o: { status: "pending" | "approved" | "rejected"; building?: string; resident?: string; limit?: number; offset?: number }): Promise<SubmissionPage> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("payment_submissions_page", {
    p_org: orgId, p_status: o.status, p_building: o.building, p_resident: o.resident, p_limit: o.limit, p_offset: o.offset,
  });
  if (error) throw new Error("Could not load the payments.");
  return pageSchema.parse(data);
}
