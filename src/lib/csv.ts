export type CsvCell = string | number | boolean | null | undefined;

/**
 * One CSV cell. Text that starts with = + - @ (or a tab/CR) would be run as a formula by Excel or Sheets,
 * so it gets a leading apostrophe (resident names and notes come from users). Real numbers are never touched.
 */
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV with a UTF-8 byte-order mark (so Excel shows ₹ and Indian names correctly) and Windows line endings. */
export function toCsv(columns: string[], rows: CsvCell[][]): string {
  const lines = [columns, ...rows].map((r) => r.map(csvCell).join(","));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/**
 * Minimal CSV reader for imports: handles quotes, escaped quotes, commas and newlines inside quotes, BOM, CRLF.
 * Blank rows are dropped; `lineNumbers[i]` is the 1-based line of the file where `rows[i]` starts (what a spreadsheet shows).
 */
export function parseCsvWithLines(input: string): { rows: string[][]; lineNumbers: number[] } {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  const lineNumbers: number[] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let line = 1;
  let startLine = 1;
  const finishRow = () => {
    row.push(cell); cell = "";
    if (row.some((x) => x.trim() !== "")) { rows.push(row); lineNumbers.push(startLine); }
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else {
        if (c === "\n" || (c === "\r" && text[i + 1] !== "\n")) line++;
        cell += c;
      }
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      finishRow();
      line++;
      startLine = line;
    } else cell += c;
  }
  if (cell !== "" || row.length) finishRow();
  return { rows, lineNumbers };
}

/** Same as parseCsvWithLines, rows only. */
export function parseCsv(input: string): string[][] {
  return parseCsvWithLines(input).rows;
}
