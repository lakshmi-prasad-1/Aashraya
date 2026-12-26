import { requirePlatformAdmin } from "@/lib/auth/session";
import { logout } from "@/app/login/actions";
import { Icon } from "@/components/icons";

export const metadata = { title: "Platform console" };

export default async function L0Layout({ children }: { children: React.ReactNode }) {
  const user = await requirePlatformAdmin();
  return (
    <div className="min-h-screen">
      <header className="border-b border-white/10 bg-[#1d382b] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#dfe8d6] text-[#34563f]"><Icon name="shield" className="h-[18px] w-[18px]" /></span>
            <div className="leading-tight">
              <div className="text-sm font-semibold">Aashraya</div>
              <div className="text-xs text-[#c5d0c0]">Platform console</div>
            </div>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-[#e1e6dc] sm:inline">{user.fullName}</span>
            <form action={logout}>
              <button className="flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-[#e1e6dc] transition-colors hover:bg-white/10 hover:text-white">
                <Icon name="logout" className="h-4 w-4" />Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
