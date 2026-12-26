"use server";

import { z } from "zod";

import { getAppUrl } from "@/lib/auth/app-url";
import { CAPTCHA_MESSAGE, getCaptchaOptions } from "@/lib/auth/captcha";
import { usesCodeConfirmation } from "@/lib/auth/confirmation-mode";
import { createClient } from "@/lib/supabase/server";
import { reportOperationalEvent } from "@/lib/observability/events";

const forgotPasswordSchema = z.object({
  email: z
    .string({ error: "Enter a valid email address." })
    .trim()
    .email("Enter a valid email address.")
    .max(254, "Email address is too long.")
    .transform((email) => email.toLowerCase()),
});

export type ForgotPasswordState = {
  status: "idle" | "error" | "success";
  message: string | null;
};

function getGenericSuccessMessage() {
  const credential = usesCodeConfirmation() ? "code" : "link";
  return `If an account exists for that email address, check your inbox for a password reset ${credential}. Wait before requesting another ${credential}.`;
}

export async function requestPasswordReset(
  _previousState: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const result = forgotPasswordSchema.safeParse({
    email: formData.get("email"),
  });

  if (!result.success) {
    return {
      status: "error",
      message:
        result.error.issues[0]?.message ?? "Enter a valid email address.",
    };
  }

  const captcha = getCaptchaOptions(formData);
  if (!captcha) return { status: "error", message: CAPTCHA_MESSAGE };

  try {
    const appUrl = getAppUrl();
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(
      result.data.email,
      {
        redirectTo: `${appUrl}/auth/recovery`,
        ...captcha,
      },
    );

    if (error) {
      reportOperationalEvent("email_request_failed", { operation: "recover", code: error.code, status: error.status });

      // The check runs before any account lookup, so this reveals nothing.
      if (error.code === "captcha_failed") return { status: "error", message: CAPTCHA_MESSAGE };

      // Keep the response indistinguishable for registered and unregistered
      // addresses. Operational details remain server-side only.
      return { status: "success", message: getGenericSuccessMessage() };
    }
  } catch {
    reportOperationalEvent("email_request_failed", { operation: "recover" });
    // Provider throttles/outages can depend on whether an account exists.
    // Valid email inputs always receive the same public response; never retry.
    return { status: "success", message: getGenericSuccessMessage() };
  }

  return { status: "success", message: getGenericSuccessMessage() };
}
