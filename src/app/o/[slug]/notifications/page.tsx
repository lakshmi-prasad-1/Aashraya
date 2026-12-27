import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { timeAgo } from "@/lib/format";
import { EmptyState, PageHeader } from "@/components/kit";
import { Icon, type IconName } from "@/components/icons";
import { MarkReadButton } from "./mark-read";
import { NotificationLink } from "./notification-link";

export const metadata = { title: "Notifications" };

const ICON: Record<string, IconName> = { complaint_new: "tool", complaint_assigned: "tool", resident_new: "users", overdue_digest: "alert" };

export default async function NotificationsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org, user } = await getOrgContext(slug);
  const supabase = await createClient();
  const [{ data, error }, unreadRes] = await Promise.all([
    supabase.from("notifications").select("id, kind, title, body, link, read_at, created_at").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(100),
    // a separate count, because the unread total can be more than the 100 shown
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("recipient", user.id).is("read_at", null),
  ]);
  if (error) console.error("notifications failed", error);
  const list = data ?? [];
  const unread = Math.max(unreadRes.count ?? 0, list.filter((n) => !n.read_at).length);

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} unread` : "No unread notifications."}
        actions={unread ? <MarkReadButton slug={slug} label="Mark all as read" /> : null}
      />
      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">Could not load notifications. Please refresh.</p>
      ) : list.length === 0 ? (
        <EmptyState icon="info" title="No notifications" />
      ) : (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
          {list.map((n) => (
            <li key={n.id} className={`flex flex-wrap items-start gap-3 px-4 py-3.5 sm:flex-nowrap ${n.read_at ? "" : "bg-blue-50/50"}`}>
              <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${n.read_at ? "bg-zinc-100 text-zinc-600" : "bg-blue-100 text-blue-700"}`}>
                <Icon name={ICON[n.kind] ?? "info"} className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {n.link ? (
                    <NotificationLink
                      slug={slug}
                      id={n.id}
                      href={`/o/${slug}${n.link}`}
                      unread={!n.read_at}
                    >
                      <span className={`inline-flex min-h-10 items-center text-zinc-900 hover:text-blue-700 hover:underline ${n.read_at ? "font-medium" : "font-bold"}`}>{n.title}</span>
                    </NotificationLink>
                  ) : <span className={n.read_at ? "font-medium" : "font-bold"}>{n.title}</span>}
                </div>
                {n.body ? <p className="text-sm text-zinc-600">{n.body}</p> : null}
                <p className="mt-0.5 text-xs text-zinc-600">{timeAgo(n.created_at)}</p>
              </div>
              {!n.read_at ? <MarkReadButton slug={slug} id={n.id} label="Mark read" /> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
