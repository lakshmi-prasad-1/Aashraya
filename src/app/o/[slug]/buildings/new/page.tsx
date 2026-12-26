import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/kit";
import { BuildingWizard } from "./wizard";

export const metadata = { title: "Add building" };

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
      <PageHeader
        back={{ href: `/o/${slug}`, label: "All buildings" }}
        title="Add building"
        subtitle="Set up floors, rooms and beds. You can change anything later."
      />
      <BuildingWizard slug={slug} categories={categories ?? []} />
    </>
  );
}
