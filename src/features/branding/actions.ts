"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { processLogo, storeLogo, deleteLogoFile } from "@/lib/branding/logo";
import type { LogoKind } from "@/lib/branding/logo-url";
import type { FormState } from "@/app/login/actions";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Target = { supabase: Supabase; kind: LogoKind; id: string; slug: string };

/** Works out which logo the form is about (the organization's, or one building's) and that it belongs to this organization. */
async function target(formData: FormData): Promise<Target | { error: string }> {
  await requireUser();
  const slug = String(formData.get("slug") ?? "");
  const kind = formData.get("kind") === "building" ? "building" : "org";
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", slug).maybeSingle();
  if (!org) return { error: "Organization not found" };
  if (kind === "org") return { supabase, kind, id: org.id, slug };
  const buildingId = z.string().uuid().safeParse(formData.get("buildingId"));
  if (!buildingId.success) return { error: "Invalid building" };
  const { data: building } = await supabase.from("buildings").select("id").eq("id", buildingId.data).eq("organization_id", org.id).maybeSingle();
  if (!building) return { error: "Building not found" };
  return { supabase, kind, id: building.id, slug };
}

/** Sets or clears the logo version as the signed-in user, so the database's own permission rules apply. Returns false when not allowed. */
async function setVersion(t: Target, value: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = t.kind === "org"
    ? await t.supabase.from("organizations").update({ logo_updated_at: value }).eq("id", t.id).select("id")
    : await t.supabase.from("buildings").update({ logo_updated_at: value }).eq("id", t.id).select("id");
  if (error) return { ok: false, error: dbError(error) };
  if (!data?.length) return { ok: false, error: "You do not have permission to change this logo." };
  return { ok: true };
}

async function currentVersion(t: Target): Promise<string | null> {
  const { data } = t.kind === "org"
    ? await t.supabase.from("organizations").select("logo_updated_at").eq("id", t.id).maybeSingle()
    : await t.supabase.from("buildings").select("logo_updated_at").eq("id", t.id).maybeSingle();
  return data?.logo_updated_at ?? null;
}

function refresh(slug: string) {
  revalidatePath(`/o/${slug}`, "layout");
  revalidatePath("/me", "layout");
}

export async function saveLogo(_prev: FormState, formData: FormData): Promise<FormState> {
  const t = await target(formData);
  if ("error" in t) return { error: t.error };

  const processed = await processLogo(formData.get("logo"));
  if (!processed) return { error: "Choose a picture first." };
  if (!processed.ok) return { error: processed.error };

  // Permission first (the update is refused for anyone who may not change this logo), then the picture itself.
  const before = await currentVersion(t);
  const set = await setVersion(t, new Date().toISOString());
  if (!set.ok) return { error: set.error };
  if (!(await storeLogo(t.kind, t.id, processed.png))) {
    await setVersion(t, before);
    return { error: "Could not save the picture. Please try again." };
  }
  refresh(t.slug);
  return { success: "Logo saved. It now shows across the app and on receipts." };
}

export async function removeLogo(_prev: FormState, formData: FormData): Promise<FormState> {
  const t = await target(formData);
  if ("error" in t) return { error: t.error };
  const set = await setVersion(t, null);
  if (!set.ok) return { error: set.error };
  await deleteLogoFile(t.kind, t.id);
  refresh(t.slug);
  return { success: "Logo removed." };
}
