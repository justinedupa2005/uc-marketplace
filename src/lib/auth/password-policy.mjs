// Shared application/provider policy. Whitespace alone is not a symbol.
export const PASSWORD_MIN_LENGTH = 12;
// Longest value accepted in any password field.
export const PASSWORD_MAX_LENGTH = 256;
// Supabase Auth refuses new passwords over 72 bytes, bcrypt's limit.
export const NEW_PASSWORD_MAX_BYTES = 72;
export const PASSWORD_SYMBOLS = "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~";
export const SUPABASE_PASSWORD_CHARACTERS = [
  "abcdefghijklmnopqrstuvwxyz", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "0123456789",
  PASSWORD_SYMBOLS.replaceAll(":", "\\:"),
].join(":");
