import { describe, expect, it } from "vitest";
import { clock, dayTitle, mealStates, parseMess } from "./menu";

const meal = (slot: string, starts: string, ends: string, closed = false) => ({ slot, starts, ends, closed });
const day = [meal("b", "07:30", "09:30"), meal("l", "12:30", "14:30"), meal("d", "19:30", "21:30")];
const at = (now: string, meals = day) => meals.map((m) => mealStates(meals, now).get(m.slot));

describe("mealStates", () => {
  it("marks the running meal and the next one", () => expect(at("08:00")).toEqual(["now", "next", "later"]));
  it("starts on the first minute and ends on the last", () => {
    expect(at("07:30")[0]).toBe("now");
    expect(at("09:30")[0]).toBe("over");
  });
  it("has nothing next at the end of the day", () => expect(at("22:00")).toEqual(["over", "over", "over"]));
  it("never points to a meal that is not served", () => expect(at("06:00", [meal("b", "07:30", "09:30", true), day[1]])).toEqual(["later", "next"]));
  it("keeps a late meal running past midnight", () => expect(at("23:45", [meal("n", "23:00", "00:30")])).toEqual(["now"]));
});

describe("labels", () => {
  it("writes the time the way people say it", () => expect(["00:05", "07:30", "12:00", "19:05"].map(clock)).toEqual(["12:05 AM", "7:30 AM", "12:00 PM", "7:05 PM"]));
  it("names today, tomorrow and other days", () => {
    expect(dayTitle({ date: "2027-01-01", weekday: 5 }, "2027-01-01")).toBe("Today");
    expect(dayTitle({ date: "2027-01-01", weekday: 5 }, "2026-12-31")).toBe("Tomorrow");
    expect(dayTitle({ date: "2027-01-03", weekday: 7 }, "2027-01-01")).toBe("Sunday");
  });
  it("ignores an unexpected answer instead of crashing", () => expect(parseMess(null)).toBeNull());
});
