import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { PwaHelper } from "@/components/pwa";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Aashraya", template: "%s · Aashraya" },
  description: "Run your PG or hostel: residents, rooms, fees, staff and expenses in one place.",
  applicationName: "Aashraya",
  // iPhone: open without Safari's address bar once added to the Home Screen.
  appleWebApp: { capable: true, title: "Aashraya", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

// viewportFit "cover" lets the app use the whole screen on phones with a notch; the bottom bar adds its own safe-area padding.
export const viewport: Viewport = { themeColor: "#1d382b", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // browser extensions add their own attributes to <html> before React starts; this ignores that on this one tag only
    <html lang="en" className={`${inter.variable} h-full`} suppressHydrationWarning>
      <body className="min-h-full font-sans text-zinc-900">
        {children}
        <PwaHelper />
      </body>
    </html>
  );
}
