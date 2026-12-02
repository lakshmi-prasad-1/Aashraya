import { describe, expect, it } from "vitest";
import { csvCell, parseCsv, toCsv } from "./csv";

describe("csv writing", () => {
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('Ravi, "Raj"')).toBe('"Ravi, ""Raj"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });
  it("neutralises spreadsheet formulas in text but not real numbers", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+91 98765")).toBe("'+91 98765");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(-500)).toBe("-500");
  });
  it("writes empty cells for null and a BOM + CRLF", () => {
    const out = toCsv(["a", "b"], [[1, null]]);
    expect(out).toBe("\uFEFFa,b\r\n1,\r\n");
  });
});

describe("csv reading", () => {
  it("reads quoted fields and both newline styles", () => {
    expect(parseCsv('name,note\r\n"Ravi, K","say ""hi"""\n\nAsha,\n')).toEqual([
      ["name", "note"], ["Ravi, K", 'say "hi"'], ["Asha", ""],
    ]);
  });
  it("round-trips what it writes", () => {
    const rows = [["Ravi, K", "line1\nline2"], ["x", '"q"']];
    expect(parseCsv(toCsv(["a", "b"], rows)).slice(1)).toEqual(rows);
  });
  it("ignores a BOM", () => {
    expect(parseCsv("\uFEFFa,b\n1,2")[0]).toEqual(["a", "b"]);
  });
});
