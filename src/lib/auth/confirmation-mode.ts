import "server-only";

// The repository's email templates contain only codes, for registration and
// password reset. Link mode remains for a project still using Supabase's default
// emails, which cannot carry a code.
export function usesCodeConfirmation() {
  return process.env.EMAIL_CONFIRMATION_MODE === "code";
}
