// Supabase Auth verifies the token with Cloudflare. The app only forwards it,
// so calling Auth directly without a token is refused as well.
export const CAPTCHA_FIELD = "cf-turnstile-response";
export const CAPTCHA_MESSAGE = "Complete the security check and try again.";

/** Null means the check is switched on but this form has no usable token. */
export function getCaptchaOptions(formData: FormData): { captchaToken?: string } | null {
  if (!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return {};
  const token = formData.get(CAPTCHA_FIELD);
  return typeof token === "string" && token.length > 0 && token.length <= 2048
    ? { captchaToken: token }
    : null;
}
