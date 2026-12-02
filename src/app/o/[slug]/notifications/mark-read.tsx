"use client";

import { markNotificationsRead } from "@/features/notifications/actions";
import { ActionForm, SmallButton } from "@/components/ui";

export function MarkReadButton({ slug, id, label }: { slug: string; id?: string; label: string }) {
  return (
    <ActionForm action={markNotificationsRead} hidden={id ? { slug, id } : { slug }} className="inline">
      <SmallButton>{label}</SmallButton>
    </ActionForm>
  );
}
