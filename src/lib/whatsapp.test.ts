import { describe, expect, it } from "vitest";
import { receiptWhatsAppUrl, reminderMessage, whatsappLink, whatsappNumber } from "./whatsapp";

describe("whatsappNumber", () => {
  it("adds 91 to ten-digit mobiles and strips punctuation", () => {
    expect(whatsappNumber("98765 43210")).toBe("919876543210");
    expect(whatsappNumber("+91-98765-43210")).toBe("919876543210");
    expect(whatsappNumber("09876543210")).toBe("919876543210");
    expect(whatsappNumber("0091 9876543210")).toBe("919876543210");
  });
  it("refuses numbers that cannot be Indian mobiles or are too short", () => {
    expect(whatsappNumber("12345")).toBeNull();
    expect(whatsappNumber("1234567890")).toBeNull();
    expect(whatsappNumber("")).toBeNull();
    expect(whatsappNumber(null)).toBeNull();
    expect(whatsappNumber("abc")).toBeNull();
  });
  it("keeps full international numbers", () => {
    expect(whatsappNumber("+1 415 555 2671")).toBe("14155552671");
  });
});

describe("links", () => {
  it("encodes the message and never leaks odd characters into the url", () => {
    const link = whatsappLink("9876543210", reminderMessage({ residentName: "Ravi & Co", orgName: "Sunrise PG", buildingName: "Block A", amountText: "₹5,000.00", oldestDueText: "01 Jun 2027" }))!;
    expect(link.startsWith("https://wa.me/919876543210?text=")).toBe(true);
    const text = decodeURIComponent(link.split("text=")[1]);
    expect(text).toContain("Ravi & Co");
    expect(text).toContain("₹5,000.00");
    expect(link.split("text=")[1]).not.toMatch(/[ &]/);
  });
  it("returns null without a usable phone", () => {
    expect(whatsappLink("123", "hi")).toBeNull();
  });
});

describe("receiptWhatsAppUrl", () => {
  const input = { residentName: "Ravi", orgName: "Sunrise PG", receiptNo: "RC-0042", amountText: "₹5,000", paidOnText: "26 Dec 2026" };
  it("builds a wa.me link carrying the receipt details", () => {
    const link = receiptWhatsAppUrl("98765 43210", input)!;
    expect(link.startsWith("https://wa.me/919876543210?text=")).toBe(true);
    const text = decodeURIComponent(link.split("text=")[1]);
    expect(text).toContain("RC-0042");
    expect(text).toContain("₹5,000");
    expect(text).toContain("Sunrise PG");
  });
  it("returns null without a usable phone", () => {
    expect(receiptWhatsAppUrl("123", input)).toBeNull();
    expect(receiptWhatsAppUrl(null, input)).toBeNull();
  });
});
