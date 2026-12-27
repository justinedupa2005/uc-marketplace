"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "uc-marketplace-cookie-notice";
const listeners = new Set<() => void>();
let dismissed = false;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function isVisible() {
  if (dismissed) return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === null;
  } catch {
    return true;
  }
}

function dismiss() {
  dismissed = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, "seen");
  } catch {
    // Storage is blocked. The notice stays closed until the page reloads.
  }
  listeners.forEach((listener) => listener());
}

/**
 * Tells visitors about cookies. It asks for no choice because every cookie here
 * is needed to sign in. Adding analytics or ads needs a real accept and reject.
 * It sits in the page flow so that it never covers a form or a button.
 */
export function CookieNotice() {
  const visible = useSyncExternalStore(subscribe, isVisible, () => false);
  if (!visible) return null;

  return (
    <section aria-label="Cookie notice" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-[#e6eeff] px-5 py-3 text-sm leading-6 text-[#121c2a]">
      <p className="min-w-0 [overflow-wrap:anywhere]">
        We only use cookies needed to sign you in and keep the site secure. No ads or tracking.{" "}
        <Link href="/policies#cookies" className="text-[#0038a8] underline">Read about cookies</Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        className="min-h-9 rounded-md bg-[#0038a8] px-4 font-semibold text-white hover:bg-[#002576] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0038a8]"
      >
        Got it
      </button>
    </section>
  );
}
