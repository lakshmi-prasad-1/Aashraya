import { getOrgContext } from "@/lib/auth/org-context";
import { createClient } from "@/lib/supabase/server";
import { timeAgo } from "@/lib/format";
import { Badge, EmptyState, PageHeader } from "@/components/kit";
import { Icon, type IconName } from "@/components/icons";
import { MarkReadButton } from "./mark-read";
import { NotificationLink } from "./notification-link";

const ICON: Record<string, IconName> = { complaint_new: "tool", complaint_assigned: "tool", resident_new: "users", overdue_digest: "alert" };

export default async function NotificationsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org } = await getOrgContext(slug);
  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select("*").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(100);
  const list = data ?? [];
  const unread = list.filter((n) => !n.read_at).length;

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} unread` : "You are all caught up."}
        actions={unread ? <MarkReadButton slug={slug} label="Mark all as read" /> : null}
      />
      {list.length === 0 ? (
        <EmptyState icon="info" title="Nothing yet">New complaints, new residents and a daily summary of overdue fees will show up here.</EmptyState>
      ) : (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
          {list.map((n) => (
            <li key={n.id} className={`flex items-start gap-3 px-4 py-3.5 ${n.read_at ? "" : "bg-blue-50/50"}`}>
              <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${n.read_at ? "bg-zinc-100 text-zinc-500" : "bg-blue-100 text-blue-700"}`}>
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
                      <span className="font-medium text-zinc-900 hover:text-blue-700 hover:underline">{n.title}</span>
                    </NotificationLink>
                  ) : <span className="font-medium">{n.title}</span>}
                  {!n.read_at ? <Badge tone="brand">New</Badge> : null}
                </div>
                {n.body ? <p className="text-sm text-zinc-600">{n.body}</p> : null}
                <p className="mt-0.5 text-xs text-zinc-400">{timeAgo(n.created_at)}</p>
              </div>
              {!n.read_at ? <MarkReadButton slug={slug} id={n.id} label="Mark read" /> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
