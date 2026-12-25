import { TEMPLATES } from "./templates.ts";

// Supabase Auth waits five seconds in total, including a cold start of this
// function (1.2 seconds on staging, 24 December 2026).
// With one provider, it can use nearly all the time that is left.
const ONLY_PROVIDER_MS = 3300;
// With two providers, the count and both attempts must fit.
const ATTEMPT_MS = 1500;
const DATABASE_MS = 700;
// Counts and alerts that run beside the email do not hold up the student.
const BACKGROUND_MS = 10_000;

export type EmailConfig = {
  hookSecret: string;
  appOrigin: string;
  sender: string;
  ownerEmail: string;
  brevoKey: string;
  supabaseUrl: string;
  serviceKey: string;
  /** Empty until Amazon SES is approved. Overflow then falls back to Brevo. */
  sesRegion: string;
};
export type Dependencies = {
  fetch: typeof fetch;
  /** Adds the AWS signature. */
  sesFetch: typeof fetch;
  /** Lets an owner alert finish after the student has been answered. */
  defer: (work: Promise<unknown>) => void;
  now?: () => number;
};
type Email = { to: string; subject: string; html: string };
type Reservation = { route: "free" | "paid" | "delayed"; alert: string | null };

const ALERTS: Record<string, [subject: string, text: string]> = {
  signups_almost_full: ["Sign-ups are at 80% of today's free places", "Students are signing up. Today's free emails are close to the point where new sign-ups pause until tomorrow. Nothing is being charged."],
  signups_paused: ["Today's free sign-up places are full", "New students are now asked to come back tomorrow, and no account is made for them. Existing students can still log in and reset passwords. Nothing is being charged. If this keeps happening, consider setting up paid email."],
  free_all_used: ["All of today's free emails are used", "Password reset and other account emails may now arrive late or expired until the free allowance renews. Nothing is being charged."],
  free_used_up: ["Free emails used up for now", "Today's free account emails are used up. New ones are going through the paid provider automatically. Students are not affected."],
  budget_80: ["80% of this month's email budget is used", "Paid account emails have reached 80% of the monthly budget. Raise the budget if you expect more sign-ups, and check for a sign-up flood."],
  budget_reached: ["Monthly email budget reached: emails may be late", "The monthly budget is spent. Account emails now wait for the next free allowance, so confirmation links may arrive late or expired. Raise the budget to resume at once."],
  free_failed: ["Free email provider failed", "The free provider did not accept an email. If paid email is on, it took over; otherwise the student was asked to try again. Check the free provider's status and key."],
  paid_failed: ["Paid email provider failed", "The paid provider did not accept an email, so the free provider was used and delivery may be late. Check the paid provider's approval, key and status."],
};

function decode(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

/** Standard Webhooks signature, as sent by Supabase Auth. */
export async function isSignedByAuth(body: string, headers: Headers, secret: string, now = Date.now()) {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp") ?? "";
  const encoded = /^v1,whsec_([A-Za-z0-9+/]{32,}={0,2})$/.exec(secret)?.[1];
  if (!encoded || !id || !/^\d{1,12}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", decode(encoded), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
  for (const [, signature] of (headers.get("webhook-signature") ?? "").matchAll(/v1,([A-Za-z0-9+/]{43}=)/g)) {
    if (await crypto.subtle.verify("HMAC", key, decode(signature), signed)) return true;
  }
  return false;
}

function render(action: string, to: unknown, appOrigin: string, token: unknown, tokenHash: unknown): Email {
  const template = Object.hasOwn(TEMPLATES, action) ? TEMPLATES[action] : undefined;
  if (!template || typeof to !== "string" || !/^[^\s@<>",;]+@[^\s@<>",;]+$/.test(to)) throw new Error("UNSUPPORTED_EMAIL");
  const values: Record<string, unknown> = { SiteURL: appOrigin, Token: token, TokenHash: tokenHash };
  const html = template.html.replace(/{{\s*\.(\w+)\s*}}/g, (_match, name: string) => {
    const value = values[name];
    if (typeof value !== "string" || !/^[A-Za-z0-9_:/.-]+$/.test(value)) throw new Error("UNSUPPORTED_EMAIL");
    return value;
  });
  return { to, subject: template.subject, html };
}

/** Auth swaps the hash names on email changes: `token_hash` is the new address's. */
export function buildEmails(payload: unknown, appOrigin: string): Email[] {
  const { user, email_data: data } = (payload ?? {}) as { user?: Record<string, unknown>; email_data?: Record<string, unknown> };
  if (!user || !data || typeof data.email_action_type !== "string") throw new Error("UNSUPPORTED_EMAIL");
  const action = data.email_action_type;
  if (action !== "email_change") return [render(action, user.email, appOrigin, data.token, data.token_hash)];
  const emails = [render(action, user.new_email, appOrigin, data.token_new || data.token, data.token_hash)];
  if (data.token_hash_new) emails.unshift(render(action, user.email, appOrigin, data.token, data.token_hash_new));
  return emails;
}

/** Fixed codes only, so a log line can never hold an address or a link. */
function failureCode(error: unknown) {
  return error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : "DELIVERY_FAILED";
}

async function step<T>(name: "DATABASE" | "BREVO" | "SES", work: () => Promise<T>) {
  try { return await work(); }
  catch (error) {
    if ((error as { name?: unknown } | null)?.name === "TimeoutError") throw new Error(`${name}_TIMED_OUT`);
    const code = failureCode(error);
    throw new Error(code === "DELIVERY_FAILED" ? `${name}_UNREACHABLE` : code);
  }
}

export function createHandler(config: EmailConfig, dependencies: Dependencies) {
  const database = (name: string, body: unknown, timeout = DATABASE_MS) => step("DATABASE", async () => {
    const response = await dependencies.fetch(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {
      method: "POST", signal: AbortSignal.timeout(timeout),
      headers: { "Content-Type": "application/json", apikey: config.serviceKey,
        // Only the older JWT keys belong in Authorization.
        ...(!config.serviceKey.startsWith("sb_secret_") && { Authorization: `Bearer ${config.serviceKey}` }) },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("DATABASE_UNAVAILABLE");
    return await response.json();
  });

  const accepted = (name: "BREVO" | "SES", request: () => Promise<Response>, status: number) => step(name, async () => {
    const response = await request();
    await response.body?.cancel().catch(() => {});
    if (response.status !== status) throw new Error("PROVIDER_REFUSED");
  });

  function viaBrevo({ to, subject, html }: Email) {
    return accepted("BREVO", () => dependencies.fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(config.sesRegion ? ATTEMPT_MS : ONLY_PROVIDER_MS),
      headers: { "Content-Type": "application/json", "api-key": config.brevoKey },
      body: JSON.stringify({ sender: { email: config.sender, name: "UC Marketplace" }, to: [{ email: to }], subject, htmlContent: html }),
    }), 201);
  }

  async function viaSes({ to, subject, html }: Email) {
    if (!config.sesRegion) throw new Error("PROVIDER_NOT_CONFIGURED");
    return accepted("SES", () => dependencies.sesFetch(`https://email.${config.sesRegion}.amazonaws.com/v2/email/outbound-emails`, {
      method: "POST", signal: AbortSignal.timeout(ATTEMPT_MS), headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ FromEmailAddress: `UC Marketplace <${config.sender}>`, Destination: { ToAddresses: [to] },
        Content: { Simple: { Subject: { Data: subject, Charset: "UTF-8" }, Body: { Html: { Data: html, Charset: "UTF-8" } } } } }),
    }), 200);
  }

  const sendAll = (send: (email: Email) => Promise<void>, emails: Email[]) => Promise.all(emails.map(send));

  function alertOwner(kind: string | null, claimed = true) {
    if (!kind || !Object.hasOwn(ALERTS, kind)) return;
    const [subject, text] = ALERTS[kind];
    const email = { to: config.ownerEmail, subject: `[UC Marketplace] ${subject}`, html: `<p>${text}</p>` };
    dependencies.defer((async () => {
      if (!claimed && !(await database("claim_email_alert", { p_kind: kind }, BACKGROUND_MS))) return;
      // The free provider may be the one that is out of allowance.
      await viaSes(email).catch(() => viaBrevo(email));
    })().catch(() => console.error("Email alert failed", { kind })));
  }

  /** Until SES is set up every route ends at Brevo, so the count need not come first. */
  async function deliverWithBrevoOnly(emails: Email[]) {
    dependencies.defer((async () => {
      const reservation: Reservation = await database("reserve_auth_email", { p_emails: emails.length }, BACKGROUND_MS);
      alertOwner(reservation.alert);
      // A budget was set before SES was ready.
      if (reservation.route === "paid") alertOwner("paid_failed", false);
    })().catch((error) => console.error("Account email not counted", { code: failureCode(error) })));
    try { return await sendAll(viaBrevo, emails); }
    catch (error) { alertOwner("free_failed", false); throw error; }
  }

  async function deliver(emails: Email[]) {
    if (!config.sesRegion) return deliverWithBrevoOnly(emails);
    let reservation: Reservation;
    try {
      reservation = await database("reserve_auth_email", { p_emails: emails.length });
    } catch (error) {
      console.error("Account email not counted", { code: failureCode(error) });
      // Never spend money that could not be counted.
      return sendAll(viaBrevo, emails);
    }
    alertOwner(reservation.alert);
    if (reservation.route === "paid") {
      try { return await sendAll(viaSes, emails); }
      catch { alertOwner("paid_failed", false); return sendAll(viaBrevo, emails); }
    }
    try { return await sendAll(viaBrevo, emails); }
    catch (error) {
      if (reservation.route === "delayed") throw error;
      const retry: Reservation = await database("reserve_auth_email", { p_emails: emails.length, p_free_failed: true });
      alertOwner(retry.alert);
      if (retry.route !== "paid") { alertOwner("free_failed", false); throw error; }
      return sendAll(viaSes, emails);
    }
  }

  return async (request: Request) => {
    const body = await request.text();
    if (request.method !== "POST" || !(await isSignedByAuth(body, request.headers, config.hookSecret, dependencies.now?.()))) {
      return new Response(null, { status: 401 });
    }
    try {
      await deliver(buildEmails(JSON.parse(body), config.appOrigin));
      return Response.json({});
    } catch (error) {
      // Codes only: the payload holds an address and a working account link.
      console.error("Account email failed", { code: failureCode(error) });
      return Response.json({ error: { http_code: 500, message: "Email could not be sent." } }, { status: 500 });
    }
  };
}
