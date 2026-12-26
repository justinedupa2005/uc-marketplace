import { type NextRequest, NextResponse } from "next/server";

import { hasRecoveryGrantSecret, parseRecoveryCallback } from "@/lib/auth/recovery-grant";
import { grantRecovery } from "@/lib/auth/recovery-session";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const callback = parseRecoveryCallback(request.nextUrl.searchParams);
  const supabase = await createClient();
  let exchangeSucceeded = false;
  let exchangeUserId: string | null = null;

  try {
    if (callback?.kind === "token_hash" && hasRecoveryGrantSecret()) {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: callback.tokenHash,
        type: "recovery",
      });
      exchangeSucceeded = Boolean(!error && data.user && data.session);
      exchangeUserId = exchangeSucceeded ? data.user!.id : null;
    } else if (callback?.kind === "pkce" && hasRecoveryGrantSecret()) {
      const result = await supabase.auth.exchangeCodeForSession(
        callback.code,
        callback.flowId ? { flowId: callback.flowId } : undefined,
      );
      exchangeSucceeded = Boolean(!result.error && result.data.user && result.data.session);
      exchangeUserId = exchangeSucceeded ? result.data.user!.id : null;
    }
  } catch {
    exchangeSucceeded = false;
  }

  const granted = Boolean(exchangeSucceeded && callback && exchangeUserId
    && await grantRecovery(supabase, exchangeUserId, callback.kind));

  // NextURL normalizes loopback hosts. A relative Location preserves the
  // browser's origin and its host-only Auth cookies without trusting headers.
  const response = new NextResponse(null, {
    status: 307,
    headers: { Location: granted ? "/reset-password" : "/reset-password?error=invalid" },
  });
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export function HEAD() {
  return new NextResponse(null, { status: 405, headers: { Allow: "GET",
    "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow" } });
}
