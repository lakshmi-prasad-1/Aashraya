import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ImportForm } from "./import-form";

export default async function ImportResidentsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("residents.manage"))) redirect(`/o/${slug}/residents`);

  const supabase = await createClient();
  const [buildings, types] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
    supabase.from("resident_types").select("id, name").eq("organization_id", org.id).is("archived_at", null).order("name"),
  ]);

  return (
    <>
      <Link href={`/o/${slug}/residents`} className="text-sm text-blue-700 hover:underline">← Residents</Link>
      <h1 className="mt-2 text-2xl font-semibold">Import residents from a spreadsheet</h1>
      <p className="mt-1 text-sm text-zinc-600">
        Moving from a notebook or Excel? Fill in the template, save it as <b>CSV</b>, and upload it. We check every row first and show you the problems.
        Nothing is saved until you press Import, and then everything is saved together or not at all.
      </p>
      <p className="mt-2 text-sm">
        <a href={`/o/${slug}/residents/import/template`} className="text-blue-700 underline">Download the template (CSV)</a>
        <span className="text-zinc-500"> · Columns: Name (required), Phone, Alt phone, Guardian name, Guardian phone, Address, Join date, Type, Room, Bed, Notes.
          Room and Bed must match a bed already set up in the building. Fees and deposits are added afterwards.</span>
      </p>
      {(buildings.data ?? []).length === 0 ? (
        <p className="mt-6 rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-600">Create a building first.</p>
      ) : (
        <ImportForm slug={slug} buildings={buildings.data ?? []} types={types.data ?? []} />
      )}
    </>
  );
}
