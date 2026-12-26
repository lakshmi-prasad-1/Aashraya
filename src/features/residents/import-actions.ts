"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { dbError } from "@/lib/db-error";
import { todayIn } from "@/lib/format";
import { uuid } from "@/lib/validation";
import { analyzeImport, digitsOf, MAX_IMPORT_BYTES, type ImportAnalysis } from "./import";

export type ImportPreview = {
  fatal: string | null;
  ignoredColumns: string[];
  validCount: number;
  errorCount: number;
  warningCount: number;
  rows: { row: number; label: string; bed: string; typeName: string; errors: string[]; warnings: string[] }[];
};
export type ImportState = { error?: string; success?: string; preview?: ImportPreview } | undefined;

function toPreview(a: ImportAnalysis): ImportPreview {
  return {
    fatal: a.fatal,
    ignoredColumns: a.ignoredColumns,
    validCount: a.validCount,
    errorCount: a.errorCount,
    warningCount: a.rows.filter((r) => r.warnings.length > 0).length,
    rows: a.rows.map((r) => ({ row: r.row, label: r.label, bed: r.bed, typeName: r.typeName, errors: r.errors, warnings: r.warnings })),
  };
}

async function load(formData: FormData) {
  await requireUser();
  const buildingId = uuid.safeParse(formData.get("buildingId"));
  if (!buildingId.success) return { error: "Choose a building" } as const;
  const defaultType = uuid.safeParse(formData.get("defaultTypeId"));
  if (!defaultType.success) return { error: "Choose the default resident type" } as const;
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file" } as const;
  if (file.size > MAX_IMPORT_BYTES) return { error: "The file is too large (limit 1 MB)." } as const;
  const text = await file.text();
  // a file that is not UTF-8 decodes with U+FFFD in place of the characters it could not read
  if (text.includes("\uFFFD")) return { error: "This file is not UTF-8. In Excel choose Save As > CSV UTF-8." } as const;

  const supabase = await createClient();
  const { data: building } = await supabase.from("buildings").select("id, organization_id").eq("id", buildingId.data).is("archived_at", null).maybeSingle();
  if (!building) return { error: "Building not found, or you don't have access to it." } as const;
  const { data: org } = await supabase.from("organizations").select("timezone").eq("id", building.organization_id).single();

  const [types, beds, residents] = await Promise.all([
    supabase.from("resident_types").select("id, name, includes_stay").eq("organization_id", building.organization_id).is("archived_at", null),
    supabase.from("bed_directory").select("bed_id, room_label, bed_label, bed_status, resident_id").eq("building_id", building.id),
    supabase.from("residents").select("phone").eq("building_id", building.id).eq("status", "active").not("phone", "is", null).limit(5000),
  ]);
  if (!(types.data ?? []).some((t) => t.id === defaultType.data)) return { error: "That resident type is not available." } as const;

  const analysis = analyzeImport(text, {
    today: todayIn(org?.timezone ?? "Asia/Kolkata"),
    types: (types.data ?? []).map((t) => ({ id: t.id, name: t.name, includes_stay: t.includes_stay })),
    defaultTypeId: defaultType.data,
    beds: (beds.data ?? []).map((b) => ({ id: b.bed_id as string, room: b.room_label as string, bed: b.bed_label as string, status: b.bed_status as string, occupied: b.resident_id !== null })),
    existingPhones: new Set((residents.data ?? []).map((r) => digitsOf(r.phone ?? "")).filter((d) => d.length >= 6)),
  });
  return { supabase, building, analysis } as const;
}

/** Checks the file and reports problems row by row. Saves nothing. */
export async function previewResidentImport(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const loaded = await load(formData);
  if ("error" in loaded) return { error: loaded.error };
  return { preview: toPreview(loaded.analysis) };
}

/** Re-checks the file from scratch, then saves every row in a single transaction (all or nothing). */
export async function commitResidentImport(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const slug = String(formData.get("slug"));
  const key = uuid.safeParse(formData.get("batchKey"));
  if (!key.success) return { error: "Please choose the file again." };
  const loaded = await load(formData);
  if ("error" in loaded) return { error: loaded.error };
  const { supabase, building, analysis } = loaded;

  if (analysis.fatal) return { error: analysis.fatal, preview: toPreview(analysis) };
  const skip = formData.get("skipErrors") === "on";
  if (analysis.errorCount > 0 && !skip) {
    return { error: `${analysis.errorCount} row(s) have errors. Fix the file, or tick "Skip rows with errors" to import only the valid rows.`, preview: toPreview(analysis) };
  }
  const valid = analysis.rows.filter((r) => r.data);
  const rows = valid.map((r) => r.data!);
  if (rows.length === 0) return { error: "There are no valid rows to import.", preview: toPreview(analysis) };

  const { data, error } = await supabase.rpc("import_residents", { p_building: building.id, p_key: key.data, p_rows: rows });
  if (error) {
    if (/already imported/i.test(error.message)) return { error: "This file was already imported. Nothing was added again." };
    const failed = /^Row (\d+): ([\s\S]*)$/.exec(error.message);
    if (failed) {
      // the database counts valid rows only; show the row number as it is in the user's file
      const fileRow = valid[Number(failed[1]) - 1]?.row ?? failed[1];
      return { error: `Nothing was imported. Row ${fileRow}: ${dbError({ code: error.code, message: failed[2] })}` };
    }
    return { error: `Nothing was imported. ${dbError(error)}` };
  }
  revalidatePath(`/o/${slug}/residents`, "layout");
  const skipped = analysis.errorCount;
  return { success: `Imported ${data} resident${data === 1 ? "" : "s"}${skipped ? ` (${skipped} row${skipped === 1 ? "" : "s"} skipped)` : ""}.` };
}
