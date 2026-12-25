import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { authPolicy, registry, summarizeAuth, templateFiles } from "../scripts/auth/configure.mjs";
import { buildEmails, createHandler, isSignedByAuth } from "../supabase/functions/send-auth-email/handler.ts";
import { TEMPLATES } from "../supabase/functions/send-auth-email/templates.ts";

const origin = "https://uc-online-shop.vercel.app";
const secretBytes = randomBytes(32);
const config = { hookSecret: `v1,whsec_${secretBytes.toString("base64")}`, appOrigin: origin, sender: "hello@shop.example.test",
  ownerEmail: "owner@example.test", brevoKey: "synthetic-brevo", supabaseUrl: "https://project.example.test", serviceKey: "sb_secret_synthetic", sesRegion: "ap-southeast-1" };
const signup = { user: { email: "student@example.test" }, email_data: { email_action_type: "signup", token: "12345678", token_hash: "synthetic-hash" } };
const now = Date.now();

function signed(payload, { secret = secretBytes, time = now, body = JSON.stringify(payload) } = {}) {
  const timestamp = String(Math.floor(time / 1000));
  const signature = createHmac("sha256", secret).update(`message-1.${timestamp}.${body}`).digest("base64");
  return new Request("https://project.example.test/functions/v1/send-auth-email", { method: "POST", body: JSON.stringify(payload),
    headers: { "webhook-id": "message-1", "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` } });
}

async function run(payload, { reservations = [], brevo = () => 201, ses = () => 200, claimed = true, request = signed(payload), overrides = {} } = {}) {
  const sent = [], reserved = [], deferred = [], logs = [];
  const queue = [...reservations];
  const fetcher = async (input, init) => {
    const url = String(input), body = JSON.parse(init.body);
    if (url.endsWith("/rpc/reserve_auth_email")) {
      reserved.push(body);
      const next = queue.shift();
      if (!next) throw new Error("database unavailable");
      return Response.json(next);
    }
    if (url.endsWith("/rpc/claim_email_alert")) return Response.json(claimed);
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    sent.push({ via: "brevo", to: body.to[0].email, subject: body.subject, html: body.htmlContent });
    return new Response(null, { status: brevo(body) });
  };
  const sesFetch = async (input, init) => {
    assert.equal(String(input), "https://email.ap-southeast-1.amazonaws.com/v2/email/outbound-emails");
    const body = JSON.parse(init.body);
    sent.push({ via: "ses", to: body.Destination.ToAddresses[0], subject: body.Content.Simple.Subject.Data, html: body.Content.Simple.Body.Html.Data });
    return new Response(null, { status: ses(body) });
  };
  const original = console.error;
  console.error = (...values) => logs.push(values);
  try {
    const handler = createHandler({ ...config, ...overrides }, { fetch: fetcher, sesFetch, defer: (work) => deferred.push(work), now: () => now });
    const response = await handler(request);
    // Counting can queue an owner alert of its own.
    while (deferred.length) await Promise.all(deferred.splice(0));
    return { status: response.status, sent, reserved, logs, student: sent.filter(({ to }) => to !== config.ownerEmail), owner: sent.filter(({ to }) => to === config.ownerEmail) };
  } finally { console.error = original; }
}
const route = (name, alert = null) => ({ route: name, alert });

test("only fresh requests signed by Supabase Auth can send email", async () => {
  assert.equal((await run(signup, { reservations: [route("free")] })).status, 200);
  for (const request of [signed(signup, { secret: randomBytes(32) }), signed(signup, { time: now - 301_000 }), signed(signup, { body: "{}" }),
    new Request("https://project.example.test", { method: "POST", body: JSON.stringify(signup) })]) {
    const result = await run(signup, { request });
    assert.equal(result.status, 401);
    assert.equal(result.sent.length + result.reserved.length, 0);
  }
  assert.equal(await isSignedByAuth("{}", new Headers(), "not-a-secret"), false);
});

test("free allowance is used first and overflow continues on the paid provider with one owner alert", async () => {
  const free = await run(signup, { reservations: [route("free")] });
  assert.deepEqual(free.sent.map(({ via, to }) => [via, to]), [["brevo", "student@example.test"]]);
  const paid = await run(signup, { reservations: [route("paid", "free_used_up")] });
  assert.equal(paid.status, 200);
  assert.deepEqual(paid.student.map(({ via }) => via), ["ses"]);
  assert.match(paid.owner[0].subject, /Free emails used up/);
  assert.equal(paid.owner.length, 1);
});

test("either provider failing is covered by the other without a student error", async () => {
  const freeDown = await run(signup, { reservations: [route("free"), route("paid", "free_failed")], brevo: () => 500 });
  assert.equal(freeDown.status, 200);
  assert.deepEqual(freeDown.student.map(({ via }) => via), ["brevo", "ses"]);
  assert.deepEqual(freeDown.reserved, [{ p_emails: 1 }, { p_emails: 1, p_free_failed: true }]);
  const paidDown = await run(signup, { reservations: [route("paid")], ses: () => 403 });
  assert.equal(paidDown.status, 200);
  assert.deepEqual(paidDown.student.map(({ via }) => via), ["ses", "brevo"]);
  assert.match(paidDown.owner.at(-1).subject, /Paid email provider failed/);
  assert.equal((await run(signup, { reservations: [route("paid")], ses: () => 403, claimed: false })).owner.length, 0);
});

test("a spent budget or unreachable counter never pays and still accepts the student's request", async () => {
  const delayed = await run(signup, { reservations: [route("delayed", "budget_reached")] });
  assert.equal(delayed.status, 200);
  assert.deepEqual(delayed.student.map(({ via }) => via), ["brevo"]);
  assert.match(delayed.owner[0].subject, /budget reached/);
  const uncounted = await run(signup, { reservations: [] });
  assert.equal(uncounted.status, 200);
  assert.deepEqual(uncounted.sent.map(({ via }) => via), ["brevo"]);
});

test("the free-only launch sends everything through the free provider and tells the owner", async () => {
  const free = { sesRegion: "" };
  for (const [name, alert, subject] of [["free", "signups_almost_full", /80% of today's free places/], ["free", "signups_paused", /sign-up places are full/], ["delayed", "free_all_used", /free emails are used/]]) {
    const result = await run(signup, { reservations: [route(name, alert)], overrides: free });
    assert.equal(result.status, 200);
    assert.ok(result.sent.every(({ via }) => via === "brevo"));
    assert.match(result.owner[0].subject, subject);
    assert.match(result.owner[0].html, /Nothing is being charged/);
  }
  const down = await run(signup, { reservations: [route("free"), route("delayed")], brevo: (body) => body.to[0].email === config.ownerEmail ? 201 : 500, overrides: free });
  assert.equal(down.status, 500);
  assert.match(down.owner[0].subject, /Free email provider failed/);
});

test("with one provider, slow or failed counting never holds up the student's email", async () => {
  let release;
  const counting = new Promise((resolve) => { release = resolve; });
  const calls = [], deferred = [];
  const handler = createHandler({ ...config, sesRegion: "" }, { now: () => now, defer: (work) => deferred.push(work), sesFetch: () => assert.fail("SES is not set up"),
    fetch: async (input) => {
      calls.push(String(input).split("/").at(-1));
      if (!String(input).endsWith("reserve_auth_email")) return new Response(null, { status: 201 });
      await counting;
      return Response.json(route("free"));
    } });
  assert.equal((await handler(signed(signup))).status, 200);
  assert.deepEqual(calls.sort(), ["email", "reserve_auth_email"]);
  release();
  await Promise.all(deferred);

  const uncounted = await run(signup, { overrides: { sesRegion: "" } });
  assert.equal(uncounted.status, 200);
  assert.deepEqual(uncounted.student.map(({ via }) => via), ["brevo"]);
  assert.deepEqual(uncounted.logs, [["Account email not counted", { code: "DATABASE_UNREACHABLE" }]]);
});

test("a failed send logs which step ran out of time and nothing private", async () => {
  const forStudent = (error) => (body) => {
    if (JSON.stringify(body).includes(config.ownerEmail)) return 201;
    throw error;
  };
  const timedOut = forStudent(new DOMException("student@example.test synthetic-hash", "TimeoutError"));
  const only = await run(signup, { reservations: [route("free")], brevo: timedOut, overrides: { sesRegion: "" } });
  assert.equal(only.status, 500);
  assert.deepEqual(only.logs, [["Account email failed", { code: "BREVO_TIMED_OUT" }]]);
  const both = await run(signup, { reservations: [route("free"), route("paid")], brevo: timedOut, ses: timedOut });
  assert.deepEqual(both.logs, [["Account email failed", { code: "SES_TIMED_OUT" }]]);
  const unreachable = await run(signup, { reservations: [route("free")], brevo: forStudent(new Error("student@example.test")), overrides: { sesRegion: "" } });
  assert.deepEqual(unreachable.logs, [["Account email failed", { code: "BREVO_UNREACHABLE" }]]);
});

test("before the paid provider is set up, overflow falls back to the free provider", async () => {
  const result = await run(signup, { reservations: [route("paid", "free_used_up")], overrides: { sesRegion: "" } });
  assert.equal(result.status, 200);
  assert.ok(result.sent.every(({ via }) => via === "brevo"));
});

test("when both providers fail Auth is told, and logs hold no address or link", async () => {
  const result = await run(signup, { reservations: [route("free"), route("paid")], brevo: () => 500, ses: () => 500 });
  assert.equal(result.status, 500);
  assert.doesNotMatch(JSON.stringify(result.logs), /student@|synthetic-hash|12345678/);
});

test("emails match the reviewed templates and link only to the app", () => {
  const actions = { confirmation: "signup", recovery: "recovery", email_change: "email_change", reauthentication: "reauthentication" };
  for (const [purpose, file] of Object.entries(templateFiles)) {
    const source = readFileSync(new URL(`../supabase/templates/${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
    assert.equal(TEMPLATES[actions[purpose]].html, source, `${file} changed: copy it into templates.ts`);
  }
  assert.match(buildEmails(signup, origin)[0].html, /href="https:\/\/uc-online-shop\.vercel\.app\/auth\/confirm\?token_hash=synthetic-hash&amp;type=email"/);
  const recovery = buildEmails({ ...signup, email_data: { ...signup.email_data, email_action_type: "recovery" } }, origin)[0];
  assert.match(recovery.html, /\/auth\/recovery\?token_hash=synthetic-hash&amp;type=recovery/);
  assert.match(buildEmails({ ...signup, email_data: { ...signup.email_data, email_action_type: "reauthentication", token_hash: "" } }, origin)[0].html, />12345678</);
  for (const { html } of [recovery, buildEmails(signup, origin)[0]]) assert.doesNotMatch(html, /{{/);
});

test("an email change sends each address its own link", async () => {
  const change = { user: { email: "old@example.test", new_email: "new@example.test" },
    email_data: { email_action_type: "email_change", token: "1", token_new: "2", token_hash: "hash-for-new", token_hash_new: "hash-for-old" } };
  const emails = buildEmails(change, origin);
  assert.deepEqual(emails.map(({ to, html }) => [to, /token_hash=([a-z-]+)/.exec(html)[1]]), [["old@example.test", "hash-for-old"], ["new@example.test", "hash-for-new"]]);
  assert.deepEqual((await run(change, { reservations: [route("free")] })).reserved, [{ p_emails: 2 }]);
});

test("unsupported actions, unsafe values and header-like recipients are refused", () => {
  for (const data of [{ email_action_type: "invite" }, { email_action_type: "constructor" }, { token_hash: '"><script>' }, { token_hash: undefined }]) {
    assert.throws(() => buildEmails({ ...signup, email_data: { ...signup.email_data, ...data } }, origin), /UNSUPPORTED_EMAIL/);
  }
  for (const email of [undefined, "a@example.test, b@example.test", "a@example.test\nBcc: b@example.test"]) assert.throws(() => buildEmails({ ...signup, user: { email } }, origin));
  assert.throws(() => buildEmails(null, origin));
});

test("Auth policy leaves room for a class and reports whether the overflow hook is on", () => {
  assert.ok(authPolicy("production").rate_limit_email_sent >= 500);
  const uri = `https://${registry.production.supabaseProjectRef}.supabase.co/functions/v1/send-auth-email`;
  assert.equal(summarizeAuth({ hook_send_email_enabled: true, hook_send_email_uri: uri }, "production").emailOverflowHookEnabled, true);
  assert.equal(summarizeAuth({ hook_send_email_enabled: true, hook_send_email_uri: uri }, "staging").emailOverflowHookEnabled, false);
});
