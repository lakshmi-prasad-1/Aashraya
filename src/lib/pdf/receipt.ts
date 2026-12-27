import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type ReceiptPdfInput = {
  orgName: string;
  buildingLine: string;
  receiptNo: string;
  dateText: string;
  residentLine: string;
  paidByLine: string;
  lines: { label: string; amountText: string }[];
  totalText: string;
  note?: string | null;
  receivedBy?: string | null;
  reversedText?: string | null;
  /** Phone and similar one-line contact text printed under the address. */
  contactLine?: string | null;
  /** "Pay rent by UPI to name@bank" */
  upiLine?: string | null;
  /** The owner's own message at the bottom (rules, bank details, thanks). */
  footerNote?: string | null;
  /** PNG bytes of the Aashraya crest, printed small at the bottom. */
  logoPng?: Uint8Array | null;
  /** PNG bytes of the organization's (or building's) own logo, printed above the name at the top. */
  headerLogoPng?: Uint8Array | null;
};

/** Standard PDF fonts only cover Western characters. Anything else becomes "?" instead of crashing the download. */
export function pdfSafe(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text.replace(/[\r\n\t]+/g, " ")) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

function wrap(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) cur = next;
    else {
      if (cur) lines.push(cur);
      // a single very long word: hard-split it
      let rest = w;
      while (font.widthOfTextAtSize(rest, size) > maxWidth) {
        let n = rest.length;
        while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > maxWidth) n--;
        lines.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      cur = rest;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

export async function buildReceiptPdf(input: ReceiptPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const S = (f: PDFFont, t: string) => pdfSafe(f, t);

  const W = 595, H = 842, M = 48, CW = W - M * 2;
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const grey = rgb(0.4, 0.4, 0.4), black = rgb(0, 0, 0), red = rgb(0.75, 0.1, 0.1), line = rgb(0.8, 0.8, 0.8);

  const ensure = (need: number) => {
    if (y - need < M + 30) { page = pdf.addPage([W, H]); y = H - M; }
  };
  const center = (text: string, f: PDFFont, size: number, color = black) => {
    const t = S(f, text);
    page.drawText(t, { x: (W - f.widthOfTextAtSize(t, size)) / 2, y, size, font: f, color });
  };
  const rule = () => page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: line });
  const pair = (label: string, value: string) => {
    const lines = wrap(regular, S(regular, value), 10.5, CW - 140);
    ensure(lines.length * 15);
    page.drawText(S(regular, label), { x: M, y, size: 10.5, font: regular, color: grey });
    for (const l of lines) { page.drawText(l, { x: M + 140, y, size: 10.5, font: regular, color: black }); y -= 15; }
  };

  if (input.headerLogoPng) {
    try {
      const mark = await pdf.embedPng(input.headerLogoPng);
      const scale = Math.min(150 / mark.width, 58 / mark.height, 1);
      const w = mark.width * scale, h = mark.height * scale;
      page.drawImage(mark, { x: (W - w) / 2, y: y - h + 10, width: w, height: h });
      y -= h + 16;
    } catch { /* a bad logo file must never stop a receipt */ }
  }
  center(input.orgName, bold, 17); y -= 18;
  for (const l of wrap(regular, S(regular, input.buildingLine), 10, CW)) { center(l, regular, 10, grey); y -= 13; }
  if (input.contactLine) { center(input.contactLine, regular, 10, grey); y -= 13; }
  y -= 4; center("PAYMENT RECEIPT", bold, 11.5); y -= 12; rule(); y -= 22;

  if (input.reversedText) {
    const ls = wrap(bold, S(bold, input.reversedText), 10.5, CW - 20);
    const h = ls.length * 14 + 10;
    page.drawRectangle({ x: M, y: y - h + 12, width: CW, height: h, borderColor: red, borderWidth: 1, color: rgb(1, 0.94, 0.94) });
    for (const l of ls) { page.drawText(l, { x: M + 10, y: y - 2, size: 10.5, font: bold, color: red }); y -= 14; }
    y -= 14;
  }

  pair("Receipt no.", input.receiptNo);
  pair("Date", input.dateText);
  pair("Received from", input.residentLine);
  pair("Paid by", input.paidByLine);
  y -= 8; rule(); y -= 18;

  page.drawText("TOWARDS", { x: M, y, size: 9, font: bold, color: grey });
  const amtRight = (text: string, f: PDFFont, size: number, yy: number, color = black) => {
    const t = S(f, text);
    page.drawText(t, { x: W - M - f.widthOfTextAtSize(t, size), y: yy, size, font: f, color });
  };
  amtRight("AMOUNT", bold, 9, y, grey);
  y -= 8; rule(); y -= 16;

  for (const l of input.lines) {
    const ls = wrap(regular, S(regular, l.label), 10.5, CW - 130);
    ensure(ls.length * 15 + 4);
    ls.forEach((t, i) => {
      page.drawText(t, { x: M, y, size: 10.5, font: regular, color: black });
      if (i === 0) amtRight(l.amountText, regular, 10.5, y);
      y -= 15;
    });
  }
  y -= 2; rule(); y -= 20;
  ensure(40);
  page.drawText("Total received", { x: M, y, size: 12, font: bold, color: black });
  amtRight(input.totalText, bold, 13, y);
  y -= 26;

  if (input.note) {
    const ls = wrap(regular, S(regular, `Note: ${input.note}`), 10, CW);
    ensure(ls.length * 14);
    for (const l of ls) { page.drawText(l, { x: M, y, size: 10, font: regular, color: grey }); y -= 14; }
  }
  if (input.upiLine) {
    ensure(18);
    page.drawText(S(regular, input.upiLine), { x: M, y, size: 10, font: regular, color: black });
    y -= 16;
  }
  if (input.footerNote) {
    const ls = wrap(regular, S(regular, input.footerNote), 10, CW);
    ensure(ls.length * 14);
    for (const l of ls) { page.drawText(l, { x: M, y, size: 10, font: regular, color: grey }); y -= 14; }
  }
  y -= 18;
  ensure(44);
  if (input.logoPng) {
    try {
      const logo = await pdf.embedPng(input.logoPng);
      page.drawImage(logo, { x: M, y: y - 26, width: 26, height: 26 });
      page.drawText("Issued with Aashraya", { x: M + 34, y: y - 17, size: 8.5, font: regular, color: grey });
      y -= 40;
    } catch { /* a bad logo file must never stop a receipt */ }
  }
  page.drawText(S(regular, `Received by ${input.receivedBy ?? "-"}. This is a computer-generated receipt.`), { x: M, y, size: 9, font: regular, color: grey });

  pdf.setTitle(S(regular, `Receipt ${input.receiptNo}`));
  pdf.setProducer("Aashraya");
  return pdf.save();
}
