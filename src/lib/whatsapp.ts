/**
 * Normalises an Indian phone number for wa.me links: digits only, with country code 91.
 * Returns null when it cannot be a real mobile number, so we never build a link to a wrong person.
 */
export function whatsappNumber(raw: string | null | undefined, defaultCountry = "91"): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = defaultCountry + d;
  // 91 + 10 digits is the Indian form; other countries are accepted if they look like a full international number
  if (d.startsWith("91") && d.length === 12) return /^91[6-9]\d{9}$/.test(d) ? d : null;
  return d.length >= 11 && d.length <= 15 && !d.startsWith("0") ? d : null;
}

export type ReminderInput = {
  residentName: string;
  orgName: string;
  buildingName?: string | null;
  amountText: string;
  oldestDueText?: string | null;
};

export function reminderMessage(i: ReminderInput): string {
  const place = i.buildingName ? `${i.orgName} (${i.buildingName})` : i.orgName;
  const since = i.oldestDueText ? ` The oldest due was on ${i.oldestDueText}.` : "";
  return `Hello ${i.residentName}, this is a reminder from ${place}. Your pending fee is ${i.amountText}.${since} Please pay at the earliest. Thank you.`;
}

/** A link that opens WhatsApp with the message already typed. The sender still presses Send. */
export function whatsappLink(phone: string | null | undefined, message: string): string | null {
  const n = whatsappNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(message)}` : null;
}

export type ReceiptMessageInput = {
  residentName: string;
  orgName: string;
  receiptNo: string;
  amountText: string;
  paidOnText: string;
};

/** A wa.me link with a short payment receipt typed in. Null when the resident has no usable phone number. */
export function receiptWhatsAppUrl(phone: string | null | undefined, i: ReceiptMessageInput): string | null {
  const message = `Hello ${i.residentName}, we received ${i.amountText} on ${i.paidOnText}. Receipt no. ${i.receiptNo}. Thank you. ${i.orgName}`;
  return whatsappLink(phone, message);
}
