import { describe, expect, it } from "vitest";
import { planNotice } from "./plans";

describe("plan notice", () => {
  const today = "2027-03-10";
  it("says nothing when there is no end date or plenty of time", () => {
    expect(planNotice("standard", null, today)).toBeNull();
    expect(planNotice("trial", "2027-04-10", today)).toBeNull();
    expect(planNotice("trial", "2027-03-18", today)).toBeNull(); // 8 days left
  });
  it("warns in the last 7 days, including today", () => {
    expect(planNotice("trial", "2027-03-17", today)).toEqual({ tone: "warn", text: "Your free trial ends in 7 days. Contact your administrator to continue." });
    expect(planNotice("pro", "2027-03-11", today)?.text).toContain("ends in 1 day.");
    expect(planNotice("pro", today, today)?.text).toBe("Your Pro plan ends today.");
  });
  it("is an error once the plan has ended", () => {
    expect(planNotice("trial", "2027-03-09", today)).toEqual({ tone: "bad", text: "Your free trial ended on 09/03/2027. Please contact your administrator to continue." });
  });
});
