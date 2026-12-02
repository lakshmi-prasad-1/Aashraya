import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildReceiptPdf, type ReceiptPdfInput } from "./receipt";

const base: ReceiptPdfInput = {
  orgName: "Sunrise PG", buildingLine: "Block A - 12 MG Road", receiptNo: "R-000001", dateText: "01 Jun 2027",
  residentLine: "Ravi Kumar (R0001)", paidByLine: "UPI - ref 123", lines: [{ label: "Rent June", amountText: "Rs. 5,000.00" }], totalText: "Rs. 5,000.00",
};

describe("receipt pdf", () => {
  it("produces a real one-page PDF", async () => {
    const bytes = await buildReceiptPdf(base);
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Receipt R-000001");
  });
  it("does not crash on names the standard fonts cannot draw", async () => {
    const bytes = await buildReceiptPdf({ ...base, orgName: "श्री PG ₹", residentLine: "रवि कुमार (R0001)", note: "😀 thanks" });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
  it("starts a new page for a very long receipt and wraps very long words", async () => {
    const lines = Array.from({ length: 80 }, (_, i) => ({ label: `Fee number ${i} `.repeat(6), amountText: "Rs. 1.00" }));
    const bytes = await buildReceiptPdf({ ...base, lines, note: "x".repeat(900), reversedText: "REVERSED on 02 Jun 2027: wrong resident. This receipt is no longer valid." });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  });
});
