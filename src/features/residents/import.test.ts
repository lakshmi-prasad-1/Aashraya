import { describe, expect, it } from "vitest";
import { analyzeImport, parseImportDate, TEMPLATE_CSV, type ImportContext } from "./import";

const ctx: ImportContext = {
  today: "2027-06-10",
  types: [
    { id: "t-sf", name: "Stay + Food", includes_stay: true },
    { id: "t-fo", name: "Food only", includes_stay: false },
  ],
  defaultTypeId: "t-sf",
  beds: [
    { id: "b101A", room: "101", bed: "A", status: "active", occupied: false },
    { id: "b101B", room: "101", bed: "B", status: "active", occupied: true },
    { id: "b102A", room: "102", bed: "A", status: "maintenance", occupied: false },
    { id: "b103A", room: "103", bed: "A", status: "active", occupied: false },
  ],
  existingPhones: new Set(["9000000001"]),
};
const H = "Name,Phone,Join date,Type,Room,Bed\n";

describe("dates", () => {
  it("reads Indian and ISO formats and rejects impossible dates", () => {
    expect(parseImportDate("01/06/2027")).toBe("2027-06-01");
    expect(parseImportDate("1-6-2027")).toBe("2027-06-01");
    expect(parseImportDate("2027-06-01")).toBe("2027-06-01");
    expect(parseImportDate("31/02/2027")).toBeNull();
    expect(parseImportDate("01/06/27")).toBeNull();
    expect(parseImportDate("June 1")).toBeNull();
  });
});

describe("analyzeImport", () => {
  it("accepts the downloadable template when the beds exist", () => {
    const a = analyzeImport(TEMPLATE_CSV, ctx);
    expect(a.fatal).toBeNull();
    expect(a.errorCount).toBe(0);
    expect(a.rows[0].data).toMatchObject({ full_name: "Ravi Kumar", join_date: "2027-06-01", bed_id: "b101A", resident_type_id: "t-sf" });
    expect(a.rows[1].data).toMatchObject({ resident_type_id: "t-fo", bed_id: "" });
  });

  it("defaults the type and join date", () => {
    const a = analyzeImport(H + "Asha,9111111111,,,,\n", ctx);
    expect(a.rows[0].data).toMatchObject({ resident_type_id: "t-sf", join_date: "2027-06-10" });
  });

  it("requires a Name column and rejects an empty or oversized file", () => {
    expect(analyzeImport("Phone\n123456", ctx).fatal).toMatch(/Name/);
    expect(analyzeImport("", ctx).fatal).toMatch(/empty/);
    expect(analyzeImport("Name\n", ctx).fatal).toMatch(/no residents/);
    const many = "Name\n" + Array.from({ length: 501 }, (_, i) => `P${i}`).join("\n");
    expect(analyzeImport(many, ctx).fatal).toMatch(/at most 500/);
    expect(analyzeImport("Name,Room\nA,1", ctx).fatal).toMatch(/both/);
  });

  it("matches headers by common names and reports unknown columns", () => {
    const a = analyzeImport("Full Name,Mobile,Joining Date,Favourite colour\nAsha,9111111111,05/06/2027,blue\n", ctx);
    expect(a.rows[0].data).toMatchObject({ full_name: "Asha", phone: "9111111111", join_date: "2027-06-05" });
    expect(a.ignoredColumns).toEqual(["Favourite colour"]);
  });

  it("flags every kind of bad row with a specific message and keeps good rows importable", () => {
    const a = analyzeImport(
      H +
        ",9111111111,,,,\n" + // 1 no name
        "Bad Phone,98ab,,,,\n" + // 2
        "Excel Phone,9.87654E+9,,,,\n" + // 3
        "Bad Date,9222222222,31/02/2027,,,\n" + // 4
        "Bad Type,9333333333,,Hotel,,\n" + // 5
        "Taken,9444444444,,,101,B\n" + // 6 occupied
        "Maint,9555555555,,,102,A\n" + // 7 maintenance
        "Ghost,9666666666,,,999,Z\n" + // 8 missing bed
        "Food bed,9777777777,,Food only,103,A\n" + // 9 food only with bed
        "Good,9888888888,,,103,A\n" + // 10 ok
        "Clash,9999999999,,,103,A\n", // 11 same bed as row 10
      ctx,
    );
    const msg = (i: number) => a.rows[i - 1].errors.join(" | "); // i = data row; spreadsheet line = i + 1
    expect(msg(1)).toMatch(/Name is missing/);
    expect(msg(2)).toMatch(/can only have digits/);
    expect(msg(3)).toMatch(/scientific notation/);
    expect(msg(4)).toMatch(/not a valid date/);
    expect(msg(5)).toMatch(/not one of/);
    expect(msg(6)).toMatch(/already occupied/);
    expect(msg(7)).toMatch(/not available/);
    expect(msg(8)).toMatch(/no bed/);
    expect(msg(9)).toMatch(/does not include a stay/);
    expect(a.rows[9].errors).toEqual([]);
    expect(a.rows[9].data?.bed_id).toBe("b103A");
    expect(msg(11)).toMatch(/also given to row 11/);
    expect(a.validCount).toBe(1);
    expect(a.errorCount).toBe(10);
    expect(a.rows.filter((r) => r.errors.length).every((r) => r.data === null)).toBe(true);
  });

  it("warns about shared phones but blocks exact duplicates", () => {
    const a = analyzeImport(H + "Ravi,9000000001,,,,\nSibling,9000000002,,,,\nSibling 2,9000000002,,,,\nSibling,9000000002,,,,\n", ctx);
    expect(a.rows[0].warnings.join()).toMatch(/already belongs/);
    expect(a.rows[0].errors).toEqual([]);
    expect(a.rows[2].warnings.join()).toMatch(/Same phone number as row 3/);
    expect(a.rows[2].errors).toEqual([]);
    expect(a.rows[3].errors.join()).toMatch(/duplicate/);
  });

  it("matches room and bed labels ignoring case and spacing", () => {
    expect(analyzeImport("Name,Room,Bed\nX, 101 , a \n", ctx).rows[0].data?.bed_id).toBe("b101A");
  });

  it("handles quoted commas and newlines in addresses", () => {
    const a = analyzeImport('Name,Address\n"Last, First","12 Road,\nCity"\n', ctx);
    expect(a.rows[0].data).toMatchObject({ full_name: "Last, First", address: "12 Road,\nCity" });
  });

  it("reports real spreadsheet line numbers even when blank lines were skipped", () => {
    const a = analyzeImport(H + "\nRavi,9000000001,,,,\n\n,9000000002,,,,\n", ctx);
    expect(a.rows.map((r) => r.row)).toEqual([3, 5]);
    expect(a.rows[1].label).toBe("(row 5)");
  });
});
