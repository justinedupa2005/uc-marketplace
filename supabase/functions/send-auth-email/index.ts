import { AwsClient } from "npm:aws4fetch@1.0.20";
import { createHandler } from "./handler.ts";

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

function required(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
const accessKeyId = Deno.env.get("SES_ACCESS_KEY_ID");
const secretAccessKey = Deno.env.get("SES_SECRET_ACCESS_KEY");
const sesRegion = accessKeyId && secretAccessKey ? Deno.env.get("SES_REGION") ?? "" : "";
const ses = sesRegion
  ? new AwsClient({ accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey!, region: sesRegion, service: "ses", retries: 0 })
  : null;

Deno.serve(createHandler({
  hookSecret: required("SEND_EMAIL_HOOK_SECRET"),
  appOrigin: required("APP_ORIGIN"),
  sender: required("EMAIL_SENDER"),
  ownerEmail: required("OWNER_ALERT_EMAIL"),
  brevoKey: required("BREVO_API_KEY"),
  // Supabase provides the project URL and key.
  supabaseUrl: required("SUPABASE_URL"),
  serviceKey: secretKeys.default ?? required("SUPABASE_SERVICE_ROLE_KEY"),
  sesRegion,
}, {
  fetch,
  sesFetch: (input, init) => ses!.fetch(input as string, init),
  defer: (work) => EdgeRuntime.waitUntil(work),
}));
