import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { getCurrentUser } from "@/lib/auth/session";
import { DISABLED_MESSAGE } from "@/lib/auth/messages";
import { LoginForm, type LoginNotice } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, LoginNotice> = {
  disabled: { tone: "warning", text: DISABLED_MESSAGE },
  "signed-out": { tone: "success", text: "You have signed out." },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  // Someone already signed in goes straight to their pages. (A disabled account counts as signed out here.)
  if (await getCurrentUser()) redirect("/");
  const { notice } = await searchParams;

  return (
    <AuthShell title="Sign in">
      <LoginForm notice={notice && Object.hasOwn(NOTICES, notice) ? NOTICES[notice] : undefined} />
    </AuthShell>
  );
}
