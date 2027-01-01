"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const ACCESS_REFRESH_INTERVAL_MS = 60_000;

export function AccessRefresh() {
  const router = useRouter();

  useEffect(() => {
    let lastRefresh = -Infinity;
    const refreshWhenVisible = () => {
      // Returning to a tab can fire both visibilitychange and focus.
      const now = performance.now();
      if (document.visibilityState !== "visible" || now - lastRefresh < 500) return;
      lastRefresh = now;
      router.refresh();
    };

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    const interval = window.setInterval(refreshWhenVisible, ACCESS_REFRESH_INTERVAL_MS);

    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.clearInterval(interval);
    };
  }, [router]);

  return null;
}
