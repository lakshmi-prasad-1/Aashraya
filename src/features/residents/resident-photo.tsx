"use client";

import { InlineDisclosure } from "@/components/disclosure";
import { ActionForm, SmallButton, SubmitButton } from "@/components/ui";
import { PhotoField } from "./photo-field";
import { removeResidentPhoto, saveResidentPhoto } from "./photo-actions";

/** Add, change or remove a resident's photo (on the resident page). */
export function ResidentPhoto({ slug, residentId, name, src }: { slug: string; residentId: string; name: string; src: string | null }) {
  const hidden = { slug, residentId };
  return (
    <div className="-ml-2 mb-4">
      <InlineDisclosure label={src ? "Change photo" : "Add photo"}>
        <ActionForm action={saveResidentPhoto} hidden={hidden}>
          {/* a new key after each save clears the chosen file and its preview */}
          <PhotoField key={src ?? "none"} name={name} currentSrc={src} />
          <SubmitButton>Save photo</SubmitButton>
        </ActionForm>
        <ActionForm action={removeResidentPhoto} hidden={hidden} className="mt-3 space-y-3">
          {src ? <SmallButton danger dialog confirm="Remove this photo?" dialogTitle="Remove photo" dialogConfirmLabel="Remove">Remove photo</SmallButton> : null}
        </ActionForm>
      </InlineDisclosure>
    </div>
  );
}
