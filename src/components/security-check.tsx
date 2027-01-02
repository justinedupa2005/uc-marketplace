"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

import { CAPTCHA_FIELD } from "@/lib/auth/captcha";

type Turnstile = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window { turnstile?: Turnstile }
}

const NOTICES = {
  waiting: "Wait for the security check to say Success, and tick its box if it asks. Then try again.",
  refused: "The security check has not accepted this browser yet. It tries again by itself. If it keeps failing, turn off your VPN or browser extensions, or use another browser or device.",
  failed: "The security check was interrupted. Try again.",
  unavailable: "The security check could not load. Check your connection, then refresh the page.",
};

/**
 * Cloudflare Turnstile. It adds its token to the surrounding form. Tokens work
 * once, so pass the latest action state as `attempt` to get a new one after
 * each submission. Renders nothing until a site key is configured.
 *
 * It holds back a submission that has no token yet. The server would refuse it
 * anyway, and the new attempt would restart a check that is still running.
 */
export function SecurityCheck({ attempt, onVerified }: { attempt: unknown; onVerified?: () => void }) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const lastAttempt = useRef(attempt);
  const [notice, setNotice] = useState<keyof typeof NOTICES | null>(null);

  const renderWidget = useCallback(() => {
    if (!siteKey || !container.current || widgetId.current || !window.turnstile) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      size: container.current.clientWidth < 300 ? "compact" : "flexible",
      callback: () => {
        setNotice(null);
        onVerified?.();
      },
      // Cloudflare's 300 and 600 codes mean that the visitor failed the check.
      "error-callback": (code: unknown) => {
        setNotice(/^[36]00/.test(String(code)) ? "refused" : "failed");
        return true;
      },
    }) ?? null;
  }, [siteKey, onVerified]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    renderWidget();
    let compact = element.clientWidth < 300;
    const observer = new ResizeObserver(() => {
      if (compact === (element.clientWidth < 300)) return;
      compact = !compact;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
      renderWidget();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [renderWidget]);

  useEffect(() => {
    if (lastAttempt.current === attempt) return;
    lastAttempt.current = attempt;
    if (widgetId.current) window.turnstile?.reset(widgetId.current);
  }, [attempt]);

  useEffect(() => {
    const form = container.current?.closest("form");
    if (!form) return;
    const holdBack = (event: SubmitEvent) => {
      if (new FormData(form).get(CAPTCHA_FIELD)) return;
      event.preventDefault();
      setNotice((current) => current ?? "waiting");
    };
    form.addEventListener("submit", holdBack);
    return () => form.removeEventListener("submit", holdBack);
  }, []);

  if (!siteKey) return null;

  return (
    <div className="@container">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={renderWidget}
        onError={() => setNotice("unavailable")}
      />
      <div ref={container} className="min-h-[140px] @min-[300px]:min-h-[65px]" />
      {notice && <p role="alert" className="text-sm text-red-700">{NOTICES[notice]}</p>}
      {(notice === "failed" || notice === "refused") && (
        <button
          type="button"
          className="min-h-11 text-sm font-semibold text-[#0038a8] underline"
          onClick={() => {
            if (!widgetId.current || !window.turnstile) return;
            setNotice(null);
            window.turnstile.reset(widgetId.current);
          }}
        >
          Retry security check
        </button>
      )}
    </div>
  );
}
