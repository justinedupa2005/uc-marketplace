// The database enforces every limit. These helpers only recognize its refusal,
// so people see "wait" instead of a generic failure.
type LimitError = { code?: unknown; message?: unknown; status?: unknown } | null | undefined;

export function isAuthRateLimitError(error: LimitError) {
  return error?.status === 429 || error?.code === "over_request_rate_limit" || error?.code === "over_email_send_rate_limit";
}

export const UPLOAD_LIMIT_MESSAGE =
  "You've reached the upload limit for now. Please try again later.";

export function isAbuseLimitError(error: LimitError) {
  return error?.code === "PT429";
}

// Supabase Auth forwards only the hook's message.
export function isDailySignupLimitError(error: LimitError) {
  return typeof error?.message === "string" && error.message.startsWith("Daily sign-up places are full");
}

// Supabase Auth undoes the sign-up when its Send Email hook fails or is too slow.
export function isEmailHookError(error: LimitError) {
  return error?.code === "hook_timeout" || error?.code === "hook_timeout_after_retry"
    || (typeof error?.message === "string" && /^Unexpected status code returned from hook\b/.test(error.message));
}

// Supabase Auth reports a profile the database refused only by this message.
export function isProfileRefusedError(error: LimitError) {
  return error?.message === "Database error saving new user";
}

// Storage does not forward the database code, only its message.
export function isUploadLimitError(error: LimitError) {
  return typeof error?.message === "string" && error.message.startsWith("Upload limit reached");
}
