import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const { notice } = await searchParams;
  const message = notice === "disabled" ? "This account is disabled or its organization is suspended. Contact your administrator." : undefined;

  return (
    <AuthShell title="Sign in" subtitle="Use the login ID and password your owner gave you.">
      <LoginForm notice={message} />
    </AuthShell>
  );
}
