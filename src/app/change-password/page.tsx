import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { AuthShell } from "@/components/auth-shell";
import { ChangePasswordForm } from "./form";

export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <AuthShell
      title="Set a new password"
      subtitle={`Hi ${user.fullName}. ${user.mustChangePassword ? "Choose your own password before continuing." : "Choose a new password."}`}
    >
      <ChangePasswordForm />
    </AuthShell>
  );
}
