import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const { notice } = await searchParams;
  const message = notice === "disabled" ? "This account is disabled or its organization is suspended. Contact your administrator." : undefined;

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <h1 className="text-2xl font-semibold text-zinc-900">PG Manager</h1>
      <p className="mb-6 mt-1 text-sm text-zinc-500">Sign in with the ID your administrator gave you.</p>
      <LoginForm notice={message} />
    </main>
  );
}
