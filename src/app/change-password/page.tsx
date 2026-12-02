import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { ChangePasswordForm } from "./form";

export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <h1 className="text-2xl font-semibold text-zinc-900">Set a new password</h1>
      <p className="mb-6 mt-1 text-sm text-zinc-500">
        Hi {user.fullName}. {user.mustChangePassword ? "Choose your own password before continuing." : "Choose a new password."}
      </p>
      <ChangePasswordForm />
    </main>
  );
}
