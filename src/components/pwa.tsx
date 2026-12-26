"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "./icons";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "aashraya-install-dismissed";
const DISMISS_DAYS = 14;

const noopSubscribe = () => () => {};
/** Reads a browser-only value without hydration mismatches: the server and first paint use `fallback`. */
function useBrowserValue<T>(read: () => T, fallback: T): T {
  return useSyncExternalStore(noopSubscribe, read, () => fallback);
}

function useOnline(): boolean {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener("online", notify);
      window.addEventListener("offline", notify);
      return () => { window.removeEventListener("online", notify); window.removeEventListener("offline", notify); };
    },
    () => navigator.onLine,
    () => true,
  );
}

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIosSafari = () => {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
};
const wasDismissedRecently = () => {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch { return false; }
};

/** Registers the service worker (production only, so development hot reload is never cached). */
function useServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, []);
}

/**
 * Makes the website installable and tells people when they lose internet:
 *  - Android / desktop Chrome: an "Install" button that opens the browser's own install dialog.
 *  - iPhone Safari (which has no install dialog): a two-line instruction.
 *  - A thin "you are offline" strip, because the app needs internet to show live data.
 */
export function PwaHelper() {
  useServiceWorker();
  const online = useOnline();
  const standalone = useBrowserValue(isStandalone, true);
  const ios = useBrowserValue(isIosSafari, false);
  const dismissedBefore = useBrowserValue(wasDismissedRecently, true);
  const [hidden, setHidden] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallEvent); };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* private mode: it just shows again later */ }
    setHidden(true);
  }

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    setInstallEvent(null);
    if (outcome === "dismissed") dismiss();
  }

  const showInstall = !standalone && !hidden && !dismissedBefore && (installEvent !== null || ios);

  return (
    <>
      {!online ? (
        <p role="status" className="fixed inset-x-0 top-0 z-[60] bg-zinc-900 px-4 py-2 text-center text-sm font-medium text-white print:hidden">
          You are offline. Reconnect to see the latest numbers.
        </p>
      ) : null}

      {showInstall ? (
        <aside
          aria-label="Install the app"
          className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 rounded-2xl border border-zinc-200 bg-white p-4 shadow-[0_10px_40px_-8px_rgb(29_56_43_/_0.35)] sm:left-auto sm:right-4 sm:max-w-sm lg:bottom-4 print:hidden"
        >
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-192.png" alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-xl border border-zinc-200" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-zinc-900">Install Aashraya</p>
              {installEvent ? (
                <p className="mt-0.5 text-sm leading-5 text-zinc-600">Add it to your home screen. It opens full screen, like any other app.</p>
              ) : (
                <p className="mt-0.5 text-sm leading-5 text-zinc-600">
                  Tap <span className="font-semibold">Share</span> <Icon name="upload" className="inline h-4 w-4 align-[-3px]" /> in Safari, then <span className="font-semibold">Add to Home Screen</span>.
                </p>
              )}
              <div className="mt-3 flex gap-2">
                {installEvent ? (
                  <button type="button" onClick={install} className="inline-flex min-h-10 items-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800">Install</button>
                ) : null}
                <button type="button" onClick={dismiss} className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-zinc-600 hover:bg-zinc-100">Not now</button>
              </div>
            </div>
          </div>
        </aside>
      ) : null}
    </>
  );
}
