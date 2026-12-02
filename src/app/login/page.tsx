import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const { notice } = await searchParams;
  const message = notice === "disabled" ? "This account is disabled or its organization is suspended. Contact your administrator." : undefined;

  return (
    <AuthShell title="Welcome back" subtitle="Sign in with the ID your administrator gave you.">
      <LoginForm notice={message} />
    </AuthShell>
  );
}
