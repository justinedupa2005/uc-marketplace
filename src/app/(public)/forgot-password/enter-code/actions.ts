"use server";

import { redirect } from "next/navigation";

import { isAuthRateLimitError } from "@/lib/abuse-limits";
import { hasRecoveryGrantSecret } from "@/lib/auth/recovery-grant";
import { grantRecovery } from "@/lib/auth/recovery-session";
import { emailCodeSchema } from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/server";

export type RecoveryCodeState = { message: string | null };

const UNAVAILABLE = "Unable to reach the password service. Please try again.";

export async function verifyRecoveryCode(
  _previousState: RecoveryCodeState,
  formData: FormData,
): Promise<RecoveryCodeState> {
  const result = emailCodeSchema.safeParse({
    email: formData.get("email"),
    code: formData.get("code"),
  });

  if (!result.success) {
    return { message: result.error.issues[0]?.message ?? "Check your email and code." };
  }

  // Without the secret the code would be used up and the reset could not finish.
  if (!hasRecoveryGrantSecret()) return { message: UNAVAILABLE };

  let granted = false;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({
      email: result.data.email,
      token: result.data.code,
      type: "recovery",
    });

    if (isAuthRateLimitError(error)) {
      return { message: "Too many attempts. Please wait before trying again." };
    }
    if (error && (!error.status || error.status >= 500)) return { message: UNAVAILABLE };
    // The same answer for a wrong code and an address with no account.
    if (error || !data.user || !data.session) {
      return { message: "The code is invalid or expired. Request a new code and try again." };
    }

    granted = await grantRecovery(supabase, data.user.id, "email_code");
  } catch {
    return { message: UNAVAILABLE };
  }

  redirect(granted ? "/reset-password" : "/reset-password?error=invalid");
}
