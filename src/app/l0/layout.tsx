import { requirePlatformAdmin } from "@/lib/auth/session";
import { logout } from "@/app/login/actions";
import { Icon } from "@/components/icons";

export default async function L0Layout({ children }: { children: React.ReactNode }) {
  const user = await requirePlatformAdmin();
  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-800 bg-blue-600 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500"><Icon name="shield" className="h-[18px] w-[18px]" /></span>
            <div className="leading-tight">
              <div className="text-sm font-semibold">PG Manager</div>
              <div className="text-xs text-zinc-400">Platform console</div>
            </div>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-zinc-300 sm:inline">{user.fullName}</span>
            <form action={logout}>
              <button className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-white">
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
