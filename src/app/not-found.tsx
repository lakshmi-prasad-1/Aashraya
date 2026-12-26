import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-zinc-50 px-6 py-12 text-center">
      <div className="max-w-md">
        <Icon name="search" className="mx-auto h-10 w-10 text-zinc-400" strokeWidth={1.5} />
        <h1 className="mt-5 font-display text-3xl font-medium leading-tight tracking-tight text-zinc-900 sm:text-4xl">Page not found</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-zinc-600">This page does not exist, or you do not have access to it.</p>
        <Link href="/" className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800">
          Go to home
        </Link>
      </div>
    </main>
  );
}
