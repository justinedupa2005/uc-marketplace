"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

type Turnstile = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window { turnstile?: Turnstile }
}

/**
 * Cloudflare Turnstile. It adds its token to the surrounding form. Tokens work
 * once, so pass the latest action state as `attempt` to get a new one after
 * each submission. Renders nothing until a site key is configured.
 */
export function SecurityCheck({ attempt }: { attempt: unknown }) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const lastAttempt = useRef(attempt);
  const [unavailable, setUnavailable] = useState(false);

  const renderWidget = useCallback(() => {
    if (!siteKey || !container.current || widgetId.current || !window.turnstile) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      size: "flexible",
      callback: () => setUnavailable(false),
      "error-callback": () => setUnavailable(true),
    }) ?? null;
  }, [siteKey]);

  useEffect(() => {
    renderWidget();
    return () => {
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [renderWidget]);

  useEffect(() => {
    if (lastAttempt.current === attempt) return;
    lastAttempt.current = attempt;
    if (widgetId.current) window.turnstile?.reset(widgetId.current);
  }, [attempt]);

  if (!siteKey) return null;

  return (
    <div>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={renderWidget}
        onError={() => setUnavailable(true)}
      />
      <div ref={container} />
      {unavailable && (
        <p role="alert" className="text-sm text-red-700">
          The security check could not load. Check your connection, then refresh the page.
        </p>
      )}
    </div>
  );
}
