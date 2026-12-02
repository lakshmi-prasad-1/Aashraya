import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ImportForm } from "./import-form";
import { ButtonLink, EmptyState, PageHeader } from "@/components/kit";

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
      <PageHeader
        back={{ href: `/o/${slug}/residents`, label: "Residents" }}
        title="Import residents from a spreadsheet"
        subtitle="Moving from a notebook or Excel? Fill in the template, save it as CSV and upload it. We check every row first and show you the problems. Nothing is saved until you press Import, and then everything is saved together or not at all."
        actions={<ButtonLink href={`/o/${slug}/residents/import/template`} variant="secondary" icon="download">Download template</ButtonLink>}
      />
      <p className="mb-4 rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-900">
        <b>Columns:</b> Name (required), Phone, Alt phone, Guardian name, Guardian phone, Address, Join date, Type, Room, Bed, Notes.
        Room and Bed must match a bed already set up in the building. Fees and deposits are added afterwards.
      </p>
      {(buildings.data ?? []).length === 0 ? (
        <EmptyState icon="building" title="Create a building first">Residents are added to a building, so set one up before importing.</EmptyState>
      ) : (
        <ImportForm slug={slug} buildings={buildings.data ?? []} types={types.data ?? []} />
      )}
    </>
  );
}
