import { redirect } from "next/navigation";
import { EmptyState, PageHeader } from "@/components/kit";
import { getPortal } from "@/features/portal/data";
import { Notice } from "../parts";

export const metadata = { title: "Notices" };

export default async function NoticesPage() {
  const p = await getPortal();
  if (!p) return null;
  if (!p.announcements) redirect("/me");

  return (
    <>
      <PageHeader title="Notices" />
      <div className="space-y-3">
        {p.announcements.length === 0
          ? <EmptyState icon="bell" title="No notices" />
          : p.announcements.map((notice) => <Notice key={notice.id} notice={notice} />)}
      </div>
    </>
  );
}
