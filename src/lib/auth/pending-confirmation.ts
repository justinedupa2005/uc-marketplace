import "server-only";

import { cookies } from "next/headers";

import { emailCodeSchema } from "@/lib/auth/validation";

const COOKIE_NAME = "uc-marketplace-confirm-email";
const MAX_AGE_SECONDS = 60 * 60;
// Sent only to the registration pages, never to the browser's scripts.
const options = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/register",
};

/** Remembers which address the code page is for, so students type only the code. */
export async function rememberPendingConfirmation(email: string) {
  (await cookies()).set(COOKIE_NAME, email, { ...options, maxAge: MAX_AGE_SECONDS });
}

export async function getPendingConfirmation() {
  const result = emailCodeSchema.shape.email.safeParse((await cookies()).get(COOKIE_NAME)?.value);
  return result.success ? result.data : null;
}

export async function forgetPendingConfirmation() {
  (await cookies()).set(COOKIE_NAME, "", { ...options, maxAge: 0 });
}
