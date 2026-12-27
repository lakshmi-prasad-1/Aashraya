import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { AuthShell } from "@/components/auth-shell";
import { logout } from "@/app/login/actions";
import { ChangePasswordForm } from "./form";

export const metadata: Metadata = { title: "Set a new password" };

export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const link = "inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-100";

  return (
    <AuthShell
      title="Set a new password"
      subtitle={`Hi ${user.fullName}`}
    >
      <ChangePasswordForm loginId={user.loginId} askCurrent={!user.mustChangePassword} />
      <div className="mt-4 flex justify-center">
        {user.mustChangePassword ? (
          <form action={logout}><button className={link}>Sign out</button></form>
        ) : (
          <Link href="/" className={link}>Cancel</Link>
        )}
      </div>
    </AuthShell>
  );
}
