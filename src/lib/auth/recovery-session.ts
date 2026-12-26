import "server-only";

import { cookies } from "next/headers";

import { getRecoverySessionIdentity, issueRecoveryGrant, type RecoverySource } from "@/lib/auth/recovery-grant";
import { RECOVERY_COOKIE_MAX_AGE_SECONDS, RECOVERY_COOKIE_NAME } from "@/lib/auth/server";
import type { createClient } from "@/lib/supabase/server";

/**
 * Call only after Auth accepted a recovery credential for `userId`. Allows the
 * new-password page for this session, or ends the session and returns false.
 */
export async function grantRecovery(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  source: RecoverySource,
) {
  let marker: string | null = null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    const result = await supabase.auth.getUser();
    const user = result.error ? null : result.data.user;
    const identity = !error && user?.id === userId
      ? getRecoverySessionIdentity(data?.claims, user.id, source)
      : null;
    if (identity) marker = issueRecoveryGrant(identity.userId, identity.sessionId);
  } catch {
    marker = null;
  }

  const cookieStore = await cookies();
  if (marker) {
    cookieStore.set(RECOVERY_COOKIE_NAME, marker, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: RECOVERY_COOKIE_MAX_AGE_SECONDS,
    });
    return true;
  }

  cookieStore.delete(RECOVERY_COOKIE_NAME);
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // The password page remains closed even if Auth is unavailable.
  }
  return false;
}
