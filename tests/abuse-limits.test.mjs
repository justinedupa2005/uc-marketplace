import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { SIGNUP_LIMIT_HOOK, summarizeAuth } from "../scripts/auth/configure.mjs";
import { isAbuseLimitError, isDailySignupLimitError, isUploadLimitError } from "../src/lib/abuse-limits.ts";
import { CAPTCHA_FIELD, CAPTCHA_MESSAGE, getCaptchaOptions } from "../src/lib/auth/captcha.ts";
import { validateDeploymentEnvironment } from "../src/lib/deployment-environment.ts";

const fixtureKey = Symbol.for("uc-marketplace.abuse-limits.fixture");
const stub = (source) => ({ url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true });
const fixture = `globalThis[Symbol.for("uc-marketplace.abuse-limits.fixture")]`;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") return stub("export {};");
  if (specifier === "next/headers") return stub(`export async function cookies() { return { delete() {}, get() {}, set(...values) { ${fixture}.cookies?.push(values); } }; }`);
  if (specifier === "next/cache") return stub("export function revalidatePath() {}");
  if (specifier === "next/navigation") return stub("export function redirect(path) { throw new Error(`redirect:${path}`); } export function unstable_rethrow() {}");
  if (specifier === "@/lib/supabase/server") return stub(`export async function createClient() { return ${fixture}.client; }`);
  if (specifier === "@/lib/auth/server") return stub("export const RECOVERY_COOKIE_NAME = 'recovery';");
  if (specifier === "@/lib/auth/authorization") return stub(`export async function requireVerifiedActiveStudent() { return { supabase: ${fixture}.client }; }
    export const requireActiveAdmin = requireVerifiedActiveStudent; export function parseAuthorizationProfile() {} export function getAuthorizedDestination() {}`);
  if (specifier.startsWith("@/")) return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
  return nextResolve(specifier, context);
} });
const { register } = await import("../src/app/(public)/register/actions.ts");
const { login } = await import("../src/app/(public)/login/actions.ts");
const { logout, logoutEverywhere } = await import("../src/features/auth/actions.ts");
const { verifyRegistrationCode } = await import("../src/app/(public)/register/check-email/actions.ts");
const { requestPasswordReset } = await import("../src/app/(public)/forgot-password/actions.ts");
const { resendConfirmation } = await import("../src/app/(public)/register/resend-confirmation/actions.ts");
const { sendMessage } = await import("../src/features/messages/actions.ts");
const { submitListingReport } = await import("../src/features/listings/actions.ts");
const { submitStudentReport } = await import("../src/features/moderation/actions.ts");

const id = "11111111-1111-4111-8111-111111111111";
const siteKey = "0x4AAAAAAAsyntheticSiteKey";
const password = "Synthetic-Passw0rd!";
function form(values) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}
const registration = { fullName: "Synthetic Student", studentIdNumber: "TEST-1234", course: "BSIT", yearLevel: "1",
  email: "student@example.test", password, confirmPassword: password, policyVersion: "2027-01-02", acceptTerms: "on", confirmAge: "on" };
async function withEnvironment(values, run) {
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  const { warn, error } = console;
  console.warn = console.error = () => {};
  try {
    for (const [name, value] of Object.entries(values)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    await run();
  } finally {
    Object.assign(console, { warn, error });
    for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    delete globalThis[fixtureKey];
  }
}
const appURL = "https://uc-online-shop-staging.vercel.app";

test("limit refusals are recognized without treating ordinary permission errors as limits", () => {
  assert.equal(isAbuseLimitError({ code: "PT429" }), true);
  for (const error of [null, undefined, {}, { code: "42501" }, { code: "PT409" }]) assert.equal(isAbuseLimitError(error), false);
  assert.equal(isUploadLimitError({ message: "Upload limit reached. Try again later." }), true);
  for (const error of [null, {}, { message: "new row violates row-level security policy" }]) assert.equal(isUploadLimitError(error), false);
});

test("app and database agree on the refusal contract", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261223000000_enforce_abuse_limits.sql", import.meta.url), "utf8");
  const uploads = /raise exception '(Upload limit[^']+)' using errcode = '42501'/.exec(sql);
  assert.equal(isUploadLimitError({ message: uploads?.[1] }), true);
  assert.equal([...sql.matchAll(/raise exception '[^']+' using errcode = 'PT429'/g)].length, 2);
  assert.match(sql, /create function private\.limit_signups\(event jsonb\)/);
  assert.equal(SIGNUP_LIMIT_HOOK, "pg-functions://postgres/private/limit_signups");
});

test("limited messages and reports ask the student to wait; other failures stay generic", async () => {
  await withEnvironment({}, async () => {
    for (const [code, expected] of [["PT429", /too quickly|several reports recently/], ["42501", /could not be sent|Unable to submit/]]) {
      globalThis[fixtureKey] = { client: { async rpc() { return { data: null, error: { code, message: "private" } }; } } };
      const results = [
        await sendMessage({ message: null, error: false, sentMessage: null }, form({ conversationId: id, body: "Hello" })),
        await submitListingReport(id, "scam", ""),
        await submitStudentReport(id, "spam", ""),
      ];
      for (const result of results) { assert.match(result.message, expected); assert.doesNotMatch(result.message, /private/); }
    }
  });
});

test("only explicit all-device logout revokes other sessions and failures stay visible", async () => {
  await withEnvironment({}, async () => {
    const scopes = [];
    const signOut = async ({ scope }) => { scopes.push(scope); return { error: scopes.length === 3 ? { status: 500 } : null }; };
    globalThis[fixtureKey] = { client: { auth: { signOut } } };
    await assert.rejects(logout(), /logged-out/);
    await assert.rejects(logoutEverywhere(), /logged-out/);
    await assert.rejects(logoutEverywhere(), /logout=failed/);
    assert.deepEqual(scopes, ["local", "global", "global"]);
  });
});

test("login, confirmation and resend recognize HTTP 429 without a provider code", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined, NEXT_PUBLIC_APP_URL: appURL }, async () => {
    const limited = async () => ({ error: { status: 429 } });
    globalThis[fixtureKey] = { client: { auth: { signInWithPassword: limited, verifyOtp: limited, resend: limited } } };
    const data = form({ email: registration.email, password, code: "12345678" });
    for (const submit of [login, verifyRegistrationCode, resendConfirmation]) {
      assert.match((await submit({ message: null }, data)).message, /Too many.*wait/i);
    }
  });
});

test("registration and resend keep provider configuration out of student messages", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined, NEXT_PUBLIC_APP_URL: appURL }, async () => {
    const refused = async () => ({ data: {}, error: { code: "email_address_not_authorized", status: 403 } });
    globalThis[fixtureKey] = { client: { auth: { signUp: refused, resend: refused } } };
    for (const submit of [register, resendConfirmation]) {
      const { message } = await submit({ message: null }, form(registration));
      assert.match(message, /contact support/);
      assert.doesNotMatch(message, /supabase|smtp|organization/i);
    }
  });
});

test("resend logs only recognized operational metadata", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined, NEXT_PUBLIC_APP_URL: appURL }, async () => {
    const logs = [];
    console.warn = console.error = (...args) => logs.push(args.join(" "));
    const resend = async () => ({ error: { code: "private-provider-detail", status: 500 } });
    globalThis[fixtureKey] = { client: { auth: { resend } } };
    await resendConfirmation({ message: null }, form({ email: registration.email }));
    assert.equal(logs.length, 1);
    assert.doesNotMatch(logs[0], /private-provider-detail|student@example/);
    assert.equal(JSON.parse(logs[0]).operation, "resend");
  });
});

test("registration sends only student profile fields and never puts credentials in metadata", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined, NEXT_PUBLIC_APP_URL: appURL }, async () => {
    let metadata;
    globalThis[fixtureKey] = { client: { auth: { async signUp({ options }) {
      metadata = options.data;
      return { data: {}, error: { status: 429 } };
    } } } };
    await register({ message: null }, form(registration));
    assert.deepEqual(Object.keys(metadata).sort(), ["course", "full_name", "policy_version", "student_id_number", "year_level"]);
    assert.ok(!JSON.stringify(metadata).includes(password));
  });
});

test("a sign-up refused by the project limit is explained instead of blamed on the student's details", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined, NEXT_PUBLIC_APP_URL: appURL }, async () => {
    globalThis[fixtureKey] = { client: { auth: { async signUp() { return { data: {}, error: { status: 429, code: undefined } }; } } } };
    assert.match((await register({ message: null }, form(registration))).message, /Too many people are registering/);
  });
});

test("a full day of free sign-up emails invites the student back tomorrow", async () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261223010000_add_email_overflow.sql", import.meta.url), "utf8");
  const message = /'message', '(Daily sign-up[^']+)'/.exec(sql)?.[1];
  assert.equal(isDailySignupLimitError({ message }), true);
  for (const error of [null, {}, { message: "Sign-up limit reached. Try again later." }]) assert.equal(isDailySignupLimitError(error), false);
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined, NEXT_PUBLIC_APP_URL: appURL }, async () => {
    globalThis[fixtureKey] = { client: { auth: { async signUp() { return { data: {}, error: { status: 429, code: undefined, message } }; } } } };
    assert.match((await register({ message: null }, form(registration))).message, /details are fine.*no account was created.*tomorrow/);
  });
});

test("a sign-up undone because its email failed says so and invites a retry", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined, NEXT_PUBLIC_APP_URL: appURL }, async () => {
    for (const [error, expected] of [
      [{ status: 500, message: "Unexpected status code returned from hook: 500" }, /confirmation email.*no account was created.*register again/],
      [{ status: 422, code: "hook_timeout", message: "Failed to reach hook" }, /confirmation email.*no account was created/],
      [{ status: 500, message: "Database error saving new user" }, /student ID may already be associated/],
      [{ status: 500, message: "Internal Server Error" }, /^Registration was unsuccessful/],
    ]) {
      globalThis[fixtureKey] = { client: { auth: { async signUp() { return { data: {}, error }; } } } };
      assert.match((await register({ message: null }, form(registration))).message, expected);
    }
  });
});

test("the code page learns the address from sign-up and resend, whether or not an account exists", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined, NEXT_PUBLIC_APP_URL: appURL, EMAIL_CONFIRMATION_MODE: "code" }, async () => {
    const cookies = [];
    globalThis[fixtureKey] = { cookies, client: { auth: {
      async signUp() { return { data: {}, error: null }; },
      async resend() { return { data: {}, error: { code: "user_not_found", status: 404 } }; },
    } } };
    await assert.rejects(register({ message: null }, form({ ...registration, email: " Student@Example.test " })), /redirect:\/register\/check-email$/);
    assert.equal((await resendConfirmation({ status: "idle", message: null }, form({ email: registration.email }))).status, "success");
    assert.equal(cookies.length, 2);
    for (const [name, value, options] of cookies) {
      assert.deepEqual([name, value], ["uc-marketplace-confirm-email", "student@example.test"]);
      assert.deepEqual([options.httpOnly, options.path, options.maxAge], [true, "/register", 3600]);
    }
    globalThis[fixtureKey] = { cookies, client: { auth: { async signUp() { return { data: {}, error: { status: 500 } }; } } } };
    await register({ message: null }, form(registration));
    assert.equal(cookies.length, 2);
  });
});

const captchaForms = [
  ["signUp", (extra) => register({ message: null }, form({ ...registration, ...extra }))],
  ["signInWithPassword", (extra) => login({ message: null }, form({ email: registration.email, password, ...extra }))],
  ["resetPasswordForEmail", (extra) => requestPasswordReset({ status: "idle", message: null }, form({ email: registration.email, ...extra }))],
  ["resend", (extra) => resendConfirmation({ status: "idle", message: null }, form({ email: registration.email, ...extra }))],
];

test("every public Auth form refuses a missing check locally and forwards a present token", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: siteKey, NEXT_PUBLIC_APP_URL: appURL }, async () => {
    for (const [method, submit] of captchaForms) {
      const calls = [];
      globalThis[fixtureKey] = { client: { auth: { async [method](...values) { calls.push(values); return { data: {}, error: { code: "captcha_failed", status: 400 } }; } } } };
      assert.equal((await submit({})).message, CAPTCHA_MESSAGE);
      assert.equal(calls.length, 0, `${method} must not run without a token`);
      const refused = await submit({ [CAPTCHA_FIELD]: "synthetic-token" });
      assert.match(refused.message, /security check/i);
      assert.equal((method === "resetPasswordForEmail" ? calls[0][1] : calls[0][0].options).captchaToken, "synthetic-token");
    }
  });
});

test("without a site key the forms send no token, and oversized tokens are refused with one", async () => {
  await withEnvironment({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined }, async () => {
    assert.deepEqual(getCaptchaOptions(form({ [CAPTCHA_FIELD]: "ignored" })), {});
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = siteKey;
    assert.equal(getCaptchaOptions(form({ [CAPTCHA_FIELD]: "x".repeat(2049) })), null);
  });
});

test("only a real Turnstile site key can reach production", () => {
  const registry = JSON.parse(readFileSync(new URL("../config/environments.json", import.meta.url), "utf8"));
  const environment = (mode, key) => ({ APP_ENV: mode, NEXT_PUBLIC_SUPABASE_URL: `https://${registry[mode].supabaseProjectRef}.supabase.co`,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: `sb_publishable_${randomBytes(24).toString("hex")}`, NEXT_PUBLIC_APP_URL: registry[mode].appOrigin,
    AUTH_RECOVERY_SECRET: randomBytes(32).toString("hex"), EMAIL_CONFIRMATION_MODE: "link", NEXT_PUBLIC_TURNSTILE_SITE_KEY: key });
  const testKey = "1x00000000000000000000AA";
  for (const mode of ["staging", "production"]) assert.doesNotThrow(() => validateDeploymentEnvironment(environment(mode, siteKey)));
  assert.doesNotThrow(() => validateDeploymentEnvironment(environment("staging", testKey)));
  assert.throws(() => validateDeploymentEnvironment(environment("production", testKey)), /never a test key/);
  assert.throws(() => validateDeploymentEnvironment(environment("staging", "not-a-key")), /Turnstile site key/);
});

test("Auth summary shows whether the sign-up protections are really switched on", () => {
  const off = summarizeAuth({}, "production");
  assert.deepEqual([off.captchaEnabled, off.signupLimitHookEnabled], [false, false]);
  const on = summarizeAuth({ security_captcha_enabled: true, hook_before_user_created_enabled: true, hook_before_user_created_uri: SIGNUP_LIMIT_HOOK }, "production");
  assert.deepEqual([on.captchaEnabled, on.signupLimitHookEnabled], [true, true]);
  assert.equal(summarizeAuth({ hook_before_user_created_enabled: true, hook_before_user_created_uri: "pg-functions://postgres/public/other" }, "production").signupLimitHookEnabled, false);
});

test("private report topics require details, fit the storage limit and return a reference", async () => {
  const calls = [];
  globalThis[fixtureKey] = { client: { async rpc(name, args) {
    calls.push([name, args]);
    return { data: id, error: null };
  } } };
  try {
    for (const details of ["short", "x".repeat(1000)]) {
      assert.equal((await submitStudentReport(id, "privacy", details)).ok, false);
    }
    assert.equal(calls.length, 0);
    const student = await submitStudentReport(id, "privacy", "Synthetic example");
    assert.equal(student.ok, true);
    assert.ok(student.message.includes(id));
    assert.deepEqual(calls[0], ["report_student", {
      p_subject_id: id, p_reason: "other", p_details: "[Privacy violation] Synthetic example",
    }]);
    const listing = await submitListingReport(id, "scam", "");
    assert.equal(listing.ok, true);
    assert.ok(listing.message.includes(id));
  } finally {
    delete globalThis[fixtureKey];
  }
});
