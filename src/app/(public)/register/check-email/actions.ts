"use server";

import { redirect } from "next/navigation";

import { isAuthRateLimitError } from "@/lib/abuse-limits";
import { forgetPendingConfirmation } from "@/lib/auth/pending-confirmation";
import { reportOperationalEvent } from "@/lib/observability/events";
import { emailCodeSchema } from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/server";

export type VerificationCodeState = { message: string | null };

export async function verifyRegistrationCode(
  _previousState: VerificationCodeState,
  formData: FormData,
): Promise<VerificationCodeState> {
  const result = emailCodeSchema.safeParse({
    email: formData.get("email"),
    code: formData.get("code"),
  });

  if (!result.success) {
    return {
      message: result.error.issues[0]?.message ?? "Check your email and code.",
    };
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({
      email: result.data.email,
      token: result.data.code,
      type: "email",
    });

    if (error) {
      if (isAuthRateLimitError(error)) {
        return { message: "Too many attempts. Please wait before trying again." };
      }

      return {
        message: "The code is invalid or expired. Request a new code and try again.",
      };
    }

    await forgetPendingConfirmation();

    // OTP verification establishes a session. Registration finishes at Login.
    const { error: signOutError } = await supabase.auth.signOut({
      scope: "local",
    });

    if (signOutError) {
      reportOperationalEvent("auth_request_failed", {
        operation: "logout", route: "register",
        code: signOutError.code,
        status: signOutError.status,
      });
      return {
        message: "Your email was verified, but we could not finish signing out. Please refresh and try logging in.",
      };
    }
  } catch {
    return {
      message: "Unable to reach the verification service. Please try again.",
    };
  }

  redirect("/login?confirmation=success");
}
