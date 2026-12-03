import { describe, expect, it } from "vitest";
import { readResidentPortalForm, residentPortalFieldLabel } from "./portal-fields";

describe("resident portal profile fields", () => {
  it("uses the last checkbox value and ignores non-profile form values", () => {
    const formData = new FormData();
    formData.append("slug", "sunrise-hostel");
    formData.append("field:custom:vegetarian", "false");
    formData.append("field:custom:vegetarian", "true");
    formData.append("field:phone", "+91 98765 43210");

    expect(readResidentPortalForm(formData)).toEqual({
      "custom:vegetarian": "true",
      phone: "+91 98765 43210",
    });
  });

  it("uses owner-defined labels for custom fields and the shared label for built-ins", () => {
    expect(residentPortalFieldLabel("custom:government_id", "Government ID")).toBe("Government ID");
    expect(residentPortalFieldLabel("phone")).toBe("Phone number");
  });
});
