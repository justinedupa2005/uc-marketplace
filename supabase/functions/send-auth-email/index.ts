import { createHandler } from "./handler.ts";

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

function required(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;

Deno.serve(createHandler({
  hookSecret: required("SEND_EMAIL_HOOK_SECRET"),
  appOrigin: required("APP_ORIGIN"),
  sender: required("EMAIL_SENDER"),
  ownerEmail: required("OWNER_ALERT_EMAIL"),
  brevoKey: required("BREVO_API_KEY"),
  // Supabase provides the project URL and key.
  supabaseUrl: required("SUPABASE_URL"),
  serviceKey: secretKeys.default ?? required("SUPABASE_SERVICE_ROLE_KEY"),
  sesRegion: "",
}, {
  fetch,
  sesFetch: async () => { throw new Error("Paid sending disabled"); },
  defer: (work) => EdgeRuntime.waitUntil(work),
}));
