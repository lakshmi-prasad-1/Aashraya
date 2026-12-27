import { describe, expect, it } from "vitest";
import { initials, photoSrc } from "./photo-url";

describe("photoSrc", () => {
  it("is null without a photo or with a bad date", () => {
    expect(photoSrc("a", null)).toBeNull();
    expect(photoSrc("a", "nonsense")).toBeNull();
  });
  it("changes when the photo changes", () => expect(photoSrc("a", "2026-12-27T00:00:00Z")).not.toBe(photoSrc("a", "2026-12-27T00:00:01Z")));
});
describe("initials", () => {
  it("uses the first two words", () => expect(initials("  asha  rao kumar ")).toBe("AR"));
  it("handles one word and empty names", () => { expect(initials("Asha")).toBe("A"); expect(initials(" ")).toBe(""); });
});
