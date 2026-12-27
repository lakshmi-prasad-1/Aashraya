import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

const portalSchema = z.object({
  today: z.string(),
  resident: z.object({
    organization: z.string(),
    currency: z.string(),
    fields: z.array(z.object({
      key: z.string(),
      label: z.string().nullable(),
      type: z.enum(["text", "number", "date", "boolean", "select", "textarea"]),
      value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
      editable: z.boolean(),
      options: z.array(z.string()),
      required: z.boolean(),
    })),
  }),
  sections: z.object({
    fees: z.boolean().optional(),
    payments: z.boolean().optional(),
    complaints: z.boolean().optional(),
    documents: z.boolean().optional(),
    announcements: z.boolean().optional(),
    bed_changes: z.boolean().optional(),
    mess: z.boolean().optional(),
  }),
  balance: z.object({ outstanding: z.number(), overdue: z.number(), upcoming: z.number(), credit: z.number(), deposit: z.number() }).optional(),
  dues: z.array(z.object({
    label: z.string(), due_date: z.string(), amount: z.number(), adjustment: z.number(), paid: z.number(), outstanding: z.number(),
  })).optional(),
  payments: z.array(z.object({
    receipt_no: z.string(), paid_on: z.string(), amount: z.number(), method: z.string(), reversed: z.boolean(),
  })).optional(),
  complaints: z.array(z.object({
    no: z.string(), title: z.string(), status: z.string(), category: z.string(), created_at: z.string(),
  })).optional(),
  documents: z.array(z.object({
    id: z.string(), label: z.string().nullable(), file_name: z.string(), mime_type: z.string(), size_bytes: z.number(), created_at: z.string(),
  })).optional(),
  announcements: z.array(z.object({
    id: z.string(), title: z.string(), body: z.string(), created_at: z.string(),
  })).optional(),
  bed_change_requests: z.array(z.object({
    id: z.string(), preferred_room: z.string().nullable(), reason: z.string(), status: z.enum(["pending", "approved", "declined"]),
    manager_note: z.string().nullable(), created_at: z.string(), reviewed_at: z.string().nullable(),
  })).optional(),
});
export type Portal = z.infer<typeof portalSchema>;

/**
 * Everything the signed-in resident may see, loaded once per request and shared by the layout and the page.
 * Returns null when the person is a resident whose portal is closed (their PG is suspended, for example).
 * That case must NOT redirect to "/", because "/" sends residents back here and the browser would loop.
 * Anyone who is not a resident is sent to their own start page.
 */
export const getPortal = cache(async (): Promise<Portal | null> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: link, error: linkError } = await supabase.from("resident_logins").select("profile_id").eq("profile_id", user.id).maybeSingle();
  if (linkError) throw new Error("Could not load your portal.");
  if (!link) redirect(user.isPlatformAdmin ? "/l0" : "/");

  const { data, error } = await supabase.rpc("my_portal");
  if (error?.code === "42501") return null;
  if (error || !data) throw new Error("Could not load your portal."); // a passing fault: the error page offers "try again"
  const parsed = portalSchema.safeParse(data);
  if (!parsed.success) throw new Error("The resident portal returned an invalid response.");
  return parsed.data;
});

/** A field from the resident's own record, when their property shares it with them. */
export function portalText(portal: Portal, key: string): string | null {
  const value = portal.resident.fields.find((field) => field.key === key)?.value;
  return typeof value === "string" && value ? value : null;
}
