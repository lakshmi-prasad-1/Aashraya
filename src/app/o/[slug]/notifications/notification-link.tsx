"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { markNotificationsRead } from "@/features/notifications/actions";

type NotificationLinkProps = {
  slug: string;
  id: string;
  href: string;
  unread: boolean;
  children: React.ReactNode;
};

export function NotificationLink({ slug, id, href, unread, children }: NotificationLinkProps) {
  const router = useRouter();

  const markRead = async () => {
    if (!unread) return;
    const formData = new FormData();
    formData.set("slug", slug);
    formData.set("id", id);
    await markNotificationsRead(undefined, formData);
  };

  const handleClick = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (!unread) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      void markRead();
      return;
    }
    event.preventDefault();
    await markRead();
    router.push(href);
  };

  const handleAuxClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button === 1) void markRead();
  };

  return (
    <Link href={href} onClick={handleClick} onAuxClick={handleAuxClick}>
      {children}
    </Link>
  );
}
