import Link from "next/link";
import { Card, PageHeader, SectionTitle } from "@/components/kit";
import { Icon } from "@/components/icons";
import { requireUser } from "@/lib/auth/session";
import { formatTimestamp } from "@/lib/format";
import { getPortal } from "@/features/portal/data";
import { MyProfile } from "../profile-form";
import { listClass } from "../parts";

export const metadata = { title: "My account" };

export default async function AccountPage() {
  const user = await requireUser();
  const p = await getPortal();
  if (!p) return null;

  return (
    <>
      <PageHeader title="My account" />

      <MyProfile fields={p.resident.fields} />

      {p.documents ? (
        <>
          <SectionTitle>Documents</SectionTitle>
          {p.documents.length === 0 ? <p className="text-sm text-zinc-600">No documents</p> : (
            <ul className={listClass}>
              {p.documents.map((document) => (
                <li key={document.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{document.label || "Document"}</div>
                    <div className="truncate text-sm text-zinc-600">{document.file_name} · {formatTimestamp(document.created_at)}</div>
                  </div>
                  <a href={`/me/documents/${document.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 shrink-0 items-center text-sm font-medium text-blue-700 underline">Open</a>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      <SectionTitle>Security</SectionTitle>
      <Card>
        <p className="text-sm text-zinc-600">Login ID</p>
        <p className="mt-1 break-all text-sm font-semibold text-zinc-900">{user.loginId}</p>
        <Link href="/change-password" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">
          <Icon name="lock" className="h-4 w-4" />Change password
        </Link>
      </Card>
    </>
  );
}
