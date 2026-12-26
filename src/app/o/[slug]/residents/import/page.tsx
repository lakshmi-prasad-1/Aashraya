import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { ImportForm } from "./import-form";
import { ButtonLink, EmptyState, PageHeader } from "@/components/kit";

export const metadata = { title: "Import residents" };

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
        title="Import residents"
        subtitle="Fill the template, save as CSV, upload. We check every row first. Nothing is saved until you press Import."
        actions={<ButtonLink href={`/o/${slug}/residents/import/template`} variant="secondary" icon="download">Download template</ButtonLink>}
      />
      <p className="mb-4 text-sm leading-6 text-zinc-600">
        <span className="font-medium text-zinc-800">Columns:</span> Name (required), Phone, Alt phone, Guardian name, Guardian phone, Address, Join date, Type, Room, Bed, Notes.
        Room and Bed must match a bed already set up in the building. Fees and deposits are added afterwards.
      </p>
      {(buildings.data ?? []).length === 0 ? (
        <EmptyState icon="building" title="Add a building first" action={{ label: "Add building", href: `/o/${slug}/buildings/new` }}>Residents are added to a building, so set one up before importing.</EmptyState>
      ) : (
        <ImportForm slug={slug} buildings={buildings.data ?? []} types={types.data ?? []} />
      )}
    </>
  );
}
