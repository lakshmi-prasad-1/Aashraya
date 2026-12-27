"use client";

import { useEffect, useRef, useState } from "react";
import { ActionForm, SmallButton, SubmitButton } from "@/components/ui";
import { LogoMark } from "@/components/logo-mark";
import { LOGO_MAX_UPLOAD_BYTES, LOGO_TYPES } from "@/lib/branding/logo-url";
import { removeLogo, saveLogo } from "./actions";

/**
 * Upload, preview and remove the logo of the organization or of one building.
 * `currentSrc` is the logo now in use (null when none). The preview shows the picture chosen but not yet saved.
 */
export function LogoSettings({ slug, kind, buildingId, currentSrc, what }: {
  slug: string; kind: "org" | "building"; buildingId?: string; currentSrc: string | null;
  /** Words for the screen: "organization" or "building". */
  what: string;
}) {
  // The picture chosen but not yet saved, remembered with the logo that was current when it was chosen. Once a save changes
  // the current logo the preview no longer applies, so it disappears by itself.
  const [pick, setPick] = useState<{ url: string; base: string | null } | null>(null);
  const preview = pick && pick.base === currentSrc ? pick.url : null;
  const [problem, setProblem] = useState<string | null>(null);
  const previewRef = useRef<string | null>(null);
  const hidden = { slug, kind, ...(buildingId ? { buildingId } : {}) };

  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current); }, []);

  function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setPick(null);
    setProblem(null);
    if (!file) return;
    if (!(LOGO_TYPES as readonly string[]).includes(file.type)) { input.value = ""; setProblem("Use a PNG, JPG or WebP picture."); return; }
    if (file.size > LOGO_MAX_UPLOAD_BYTES) { input.value = ""; setProblem("The picture must be 2 MB or smaller."); return; }
    previewRef.current = URL.createObjectURL(file);
    setPick({ url: previewRef.current, base: currentSrc });
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <div className="flex flex-col items-start gap-2">
        {preview || currentSrc ? <LogoMark src={preview ?? currentSrc} className="h-24 w-24" /> : (
          <div className="flex h-24 w-24 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-2 text-center text-xs text-zinc-500">No logo yet</div>
        )}
        {preview ? <span className="text-xs text-zinc-600">Not saved yet</span> : null}
      </div>

      <div className="min-w-0 flex-1 space-y-3">
        <ActionForm action={saveLogo} hidden={hidden} className="space-y-3">
          <label className="block text-sm">
            <span className="mb-2 block font-medium text-zinc-700">{currentSrc ? "Choose a new logo" : "Choose a logo"}</span>
            <input type="file" name="logo" accept={LOGO_TYPES.join(",")} onChange={choose}
              className="block w-full max-w-md rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm file:mr-3 file:min-h-10 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-zinc-700" />
            {problem ? <span role="alert" className="mt-2 block text-sm font-medium text-red-700">{problem}</span>
              : <span className="mt-2 block text-xs leading-relaxed text-zinc-500">PNG, JPG or WebP, up to 2 MB. A square picture or a transparent background looks best. It shows beside the {what} name across the app and on receipts.</span>}
          </label>
          <SubmitButton pendingText="Saving…">Save logo</SubmitButton>
        </ActionForm>
        {/* Always mounted: when the logo goes, this form must stay so its "Logo removed." message is not lost with it. */}
        <ActionForm action={removeLogo} hidden={hidden} className="space-y-3">
          {currentSrc ? <SmallButton danger confirm={`Remove the ${what} logo? The Aashraya crest is used instead.`}>Remove logo</SmallButton> : null}
        </ActionForm>
      </div>
    </div>
  );
}
