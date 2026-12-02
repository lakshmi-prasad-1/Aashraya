import { describe, expect, it } from "vitest";
import { keyFromLabel, parseCustomFields, type FieldDef } from "./custom-fields";

const defs: FieldDef[] = [
  { id: "1", key: "company", label: "Company", field_type: "text", options: [], required: true },
  { id: "2", key: "age", label: "Age", field_type: "number", options: [], required: false },
  { id: "3", key: "joined", label: "Joined", field_type: "date", options: [], required: false },
  { id: "4", key: "vegetarian", label: "Vegetarian", field_type: "boolean", options: [], required: false },
  { id: "5", key: "blood", label: "Blood group", field_type: "select", options: ["A+", "B+", "O+"], required: false },
];

const form = (entries: Record<string, string>) => {
  const f = new FormData();
  Object.entries(entries).forEach(([k, v]) => f.set(k, v));
  return f;
};

describe("custom field parsing", () => {
  it("accepts valid values and converts types", () => {
    const r = parseCustomFields(form({ cf_company: " Acme ", cf_age: "21", cf_joined: "2027-01-05", cf_vegetarian: "on", cf_blood: "O+" }), defs);
    expect(r).toEqual({ ok: true, values: { company: "Acme", age: 21, joined: "2027-01-05", vegetarian: true, blood: "O+" } });
  });
  it("omits empty optional fields", () => {
    const r = parseCustomFields(form({ cf_company: "Acme", cf_age: "" }), defs);
    expect(r).toEqual({ ok: true, values: { company: "Acme" } });
  });
  it("enforces required fields", () => {
    expect(parseCustomFields(form({ cf_company: "  " }), defs)).toEqual({ ok: false, error: "Company is required" });
  });
  it("rejects bad numbers, dates and options sent by a tampered form", () => {
    expect(parseCustomFields(form({ cf_company: "x", cf_age: "abc" }), defs).ok).toBe(false);
    expect(parseCustomFields(form({ cf_company: "x", cf_joined: "2027-13-45" }), defs).ok).toBe(false);
    expect(parseCustomFields(form({ cf_company: "x", cf_blood: "Z+" }), defs).ok).toBe(false);
  });
  it("ignores fields that are not defined", () => {
    const r = parseCustomFields(form({ cf_company: "x", cf_hacker: "1" }), defs);
    expect(r).toEqual({ ok: true, values: { company: "x" } });
  });
});

describe("keyFromLabel", () => {
  it("makes database-safe keys", () => {
    expect(keyFromLabel("Company name")).toBe("company_name");
    expect(keyFromLabel("  Blood Group (ABO) ")).toBe("blood_group_abo");
    expect(keyFromLabel("2nd phone")).toBe("f_2nd_phone");
    expect(keyFromLabel("a".repeat(100)).length).toBeLessThanOrEqual(40);
  });
});
