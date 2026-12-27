/** The kinds of payment method, as shown when adding one. */
export const ACCOUNT_KINDS = ["upi", "qr", "phone", "bank", "other"] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const KIND_LABEL: Record<AccountKind, string> = {
  upi: "UPI ID", qr: "QR code", phone: "Phone number", bank: "Bank account", other: "Other",
};

/** Whether a method asks for the screenshot of the payment. */
export const PROOF_RULES = ["optional", "required", "off"] as const;
export type ProofRule = (typeof PROOF_RULES)[number];

/** The property's own questions about a payment (the database checks the same types in _clean_payment_questions). */
export const QUESTION_TYPES = ["text", "textarea", "number", "date", "boolean", "select"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  text: "Text", textarea: "Long text", number: "Number", date: "Date", boolean: "Yes / No", select: "Choose from a list",
};
export const MAX_QUESTIONS = 20;
export type PayQuestion = { id: string; label: string; type: QuestionType; required: boolean; options: string[] };

export type PayMethod = {
  id: string; kind: AccountKind; label: string; holder_name: string | null; upi_id: string | null; phone: string | null; bank_name: string | null;
  account_number: string | null; ifsc: string | null; instructions: string | null; qr_version: string | null;
  proof_rule: ProofRule; questions: PayQuestion[];
};

/** The one-line summary of a method in a list. */
export function methodSummary(m: Omit<PayMethod, "id" | "label" | "instructions" | "proof_rule" | "questions">): string {
  const main = m.kind === "bank" ? [m.bank_name, m.account_number, m.ifsc].filter(Boolean).join(" · ") : m.kind === "phone" ? m.phone : m.kind === "other" ? null : m.upi_id;
  return [main, m.holder_name, m.qr_version && m.kind !== "qr" ? "with QR code" : null].filter(Boolean).join(" · ");
}

/** "Screenshot mandatory · Asks: Name on the account (mandatory), Which app". Null when it only has the usual optional screenshot. */
export function asksSummary(m: Pick<PayMethod, "proof_rule" | "questions">): string | null {
  const proof = m.proof_rule === "required" ? "Screenshot mandatory" : m.proof_rule === "off" ? "No screenshot asked" : null;
  const asks = m.questions.length ? `Asks: ${m.questions.map((q) => q.label + (q.required ? " (mandatory)" : "")).join(", ")}` : null;
  return [proof, asks].filter(Boolean).join(" · ") || null;
}

/** Methods paid from a UPI app always give a 12-digit number. A bank transfer can also give 16 or 22 letters and digits. */
export const isUpiKind = (kind: AccountKind) => kind === "upi" || kind === "qr" || kind === "phone";

export const qrSrc = (id: string, version: string) => `/pay-qr/${id}?v=${version}`;

export const SUBMISSION_LABEL: Record<string, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", withdrawn: "Taken back" };
