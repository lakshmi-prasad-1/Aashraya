import { describe, expect, it } from "vitest";
import { matchesMagicBytes, MAX_ATTACHMENT_BYTES, sanitizeFileName, validateUploadedFile } from "./validation";

describe("attachment validation", () => {
  it("accepts valid PDF, PNG, JPEG, and WebP magic bytes", () => {
    expect(matchesMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), "application/pdf")).toBe(true);
    expect(matchesMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]), "image/png")).toBe(true);
    expect(matchesMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg")).toBe(true);
    expect(
      matchesMagicBytes(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]),
        "image/webp",
      ),
    ).toBe(true);
  });

  it("rejects mismatched magic bytes (e.g. HTML disguised as PDF)", async () => {
    const fakePdf = new File(["<html>hi</html>"], "evil.pdf", { type: "application/pdf" });
    const res = await validateUploadedFile(fakePdf);
    expect(res).toEqual({ ok: false, error: "The file contents do not match its file type." });
  });

  it("rejects files larger than 5 MB", async () => {
    const big = new File([new Uint8Array(MAX_ATTACHMENT_BYTES + 1)], "huge.pdf", { type: "application/pdf" });
    const res = await validateUploadedFile(big);
    expect(res).toEqual({ ok: false, error: "File must be 5 MB or smaller." });
  });

  it("rejects disallowed MIME types and returns null for empty input", async () => {
    expect(await validateUploadedFile(null)).toBeNull();
    const empty = new File([], "empty.pdf", { type: "application/pdf" });
    expect(await validateUploadedFile(empty)).toBeNull();
    const exe = new File(["MZ"], "app.exe", { type: "application/octet-stream" });
    expect(await validateUploadedFile(exe)).toEqual({
      ok: false,
      error: "Only JPG, PNG, WebP images and PDF files are allowed.",
    });
  });

  it("sanitizes filenames", () => {
    expect(sanitizeFileName("../../bill 2026 (1).pdf")).toBe(".._.._bill_2026_1_.pdf");
  });
});
