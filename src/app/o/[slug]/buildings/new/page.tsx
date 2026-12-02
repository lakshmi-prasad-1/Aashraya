import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { BuildingWizard } from "./wizard";

export default async function NewBuildingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, can } = await getOrgContext(slug);
  if (!(await can("buildings.manage"))) redirect(`/o/${slug}`);

  const supabase = await createClient();
  const { data: categories } = await supabase
    .from("catalog_items")
    .select("id, name")
    .eq("organization_id", org.id)
    .eq("kind", "room_category")
    .is("archived_at", null)
    .order("sort_order");

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Add a building</h1>
      <p className="mb-6 mt-1 text-sm text-zinc-600">
        Sketch the rough layout now: floors, rooms and beds. Every floor and room can be different, and you can rename, add or remove anything afterwards.
      </p>
      <BuildingWizard slug={slug} categories={categories ?? []} />
    </>
  );
}
