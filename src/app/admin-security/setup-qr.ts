export function setupQrUrl(value: string) {
  const prefix = "data:image/svg+xml;utf-8,";
  if (!value.startsWith(prefix)) throw new Error("Unexpected authenticator image.");
  // Supabase returns raw SVG. Escape colors and whitespace before passing it to Next Image.
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(value.slice(prefix.length));
}
