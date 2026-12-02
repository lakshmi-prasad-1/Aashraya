import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";
import { MIME_EXTENSION, type ValidatedFile } from "./validation";

export type AttachmentEntityType = "payment" | "resident_document" | "expense" | "complaint";

type UserClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Stores a validated attachment in the private `attachments` bucket.
 * Inserts the DB metadata row via the caller's RLS client FIRST so org/building/permission checks
 * are enforced before any bytes touch Storage.
 */
export async function saveAttachment({
  supabase,
  orgId,
  buildingId,
  entityType,
  entityId,
  label,
  file,
}: {
  supabase: UserClient;
  orgId: string;
  buildingId: string | null;
  entityType: AttachmentEntityType;
  entityId: string;
  label?: string | null;
  file: Extract<ValidatedFile, { ok: true }>;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const id = crypto.randomUUID();
  const ext = MIME_EXTENSION[file.mime];
  const storagePath = `${orgId}/${entityType}/${entityId}/${id}.${ext}`;

  const { error: dbErr } = await supabase.from("attachments").insert({
    id,
    organization_id: orgId,
    building_id: buildingId,
    entity_type: entityType,
    entity_id: entityId,
    label: label ? label.trim().slice(0, 80) : null,
    file_name: file.fileName,
    mime_type: file.mime,
    size_bytes: file.size,
    storage_path: storagePath,
  });
  if (dbErr) {
    return { ok: false, error: "Could not save attachment record." };
  }

  const admin = createAdminClient();
  const { error: storageErr } = await admin.storage.from("attachments").upload(storagePath, file.bytes, {
    contentType: file.mime,
    upsert: false,
  });
  if (storageErr) {
    await admin.from("attachments").delete().eq("id", id);
    return { ok: false, error: "Could not upload file to storage." };
  }

  return { ok: true, id };
}

/**
 * Verifies the caller can read the attachment via RLS, then creates a short-lived signed URL.
 */
export async function getAttachmentSignedUrl(
  supabase: UserClient,
  orgId: string,
  attachmentId: string,
  expiresInSeconds = 60,
): Promise<string | null> {
  const { data: row } = await supabase
    .from("attachments")
    .select("storage_path")
    .eq("id", attachmentId)
    .eq("organization_id", orgId)
    .is("archived_at", null)
    .maybeSingle();

  if (!row) return null;

  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from("attachments")
    .createSignedUrl(row.storage_path, expiresInSeconds);

  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
