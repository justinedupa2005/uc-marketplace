import assert from "node:assert/strict";
import { policy, validateTarget } from "./policy.mjs";

export class BrevoFailure extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export const incidentCodes = Object.freeze(["DEPLOYMENT_NOT_READY", "RUNTIME_COVERAGE_INCOMPLETE", "SERVER_ERRORS", "DATABASE_UNAVAILABLE",
  "FREE_EMAIL_POLICY_UNCONFIRMED", "EMAIL_CAPACITY_PRESSURE", "ACTIVITY_REVIEW",
  "EMAIL_CAPACITY_WARNING", "DATABASE_CAPACITY_WARNING", "STORAGE_CAPACITY_WARNING",
  "EMAIL_CAPACITY_CRITICAL", "DATABASE_CAPACITY_CRITICAL", "STORAGE_CAPACITY_CRITICAL",
  "DATABASE_CONNECTION_PRESSURE", "SLOW_ACTIVE_QUERIES", "CAPACITY_BUDGETS_UNCONFIGURED", "DATABASE_CAPACITY_PRESSURE", "STORAGE_CAPACITY_PRESSURE",
  "SERVICE_LOGS_UNAVAILABLE", "API_ERROR_SPIKE", "AUTH_FAILURE_SPIKE", "TRAFFIC_REVIEW", "SMTP_FAILURES", "DATABASE_ERRORS", "STORAGE_ERRORS", "REALTIME_ERRORS", "RESERVATION_FAILURES", "BACKUP_NOT_VERIFIED_FRESH"]);

// Operator-only transport. Never import into application/browser code, reuse
// Supabase SMTP credentials, accept caller URLs, or print provider responses.
export async function sendBrevoAlert(report, env, fetcher = fetch, test = false) {
  validateTarget(env);
  const selected = policy.staging;
  assert.equal(selected.alertProvider, "brevo");
  assert.equal(selected.monitoringApproved, true); assert.equal(env.OPS_ALERTS_ENABLED, "1");
  assert.equal(selected.alertEmail, "ucmarketplace.security@gmail.com");
  assert.equal(selected.alertSenderVerified, true, "Confirm the selected sender is verified in Brevo.");
  assert.match(selected.alertSenderEmail ?? "", /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/);
  const key = env.OPS_BREVO_API_KEY;
  if (!key) throw new BrevoFailure("BREVO_KEY_MISSING");
  if (typeof key !== "string" || key.length < 32 || key.length > 512 || /\s|example|placeholder|changeme/i.test(key)) {
    throw new BrevoFailure("BREVO_KEY_FORMAT_INVALID");
  }
  assert.equal(new Date(report.sampledAt).toISOString(), report.sampledAt);
  assert.ok(Array.isArray(report.incidents) && report.incidents.length > 0);
  if (test) {
    assert.equal(env.OPS_ALERT_TEST_CONFIRM, selected.alertEmail);
    assert.deepEqual(report.incidents, ["OPS_TEST_ALERT"]);
  } else {
    assert.equal(selected.monitoringEnabled, true);
    assert.ok(report.incidents.every(code => incidentCodes.includes(code)));
  }
  const request = {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json", "api-key": key },
    body: JSON.stringify({ sender: { email: selected.alertSenderEmail, name: "UC Marketplace Operations" },
      to: [{ email: selected.alertEmail }],
      subject: test ? "[STAGING] UC Marketplace operational alert test" : "[STAGING] UC Marketplace operational alerts",
      textContent: `UC Marketplace staging operations\n${test ? "This is the single requested synthetic delivery test." : "Investigate these operational signals in the private dashboards."}\nSampled at: ${report.sampledAt}\nSignals: ${report.incidents.join(", ")}\nNo student records, passwords, tokens or verification images are included.\nProduction deployment remains disabled.`,
      tags: ["ucmarketplace-staging-operations", test ? "delivery-test" : "incident"] }),
  };
  let response;
  try {
    response = await fetcher(new URL("https://api.brevo.com/v3/smtp/email"), request);
  } catch (error) {
    throw new BrevoFailure(error?.name === "TimeoutError" ? "BREVO_TIMEOUT" : "BREVO_TRANSPORT_FAILED");
  }
  // A timeout may follow provider acceptance: never automatically resend. Review
  // Brevo privately before retrying; acceptance is not inbox delivery evidence.
  await response.body?.cancel().catch(() => {});
  if (response.status !== 201) {
    const code = {
      400: "BREVO_BAD_REQUEST",
      401: "BREVO_UNAUTHORIZED",
      403: "BREVO_FORBIDDEN",
      429: "BREVO_RATE_LIMITED",
    }[response.status] ?? "BREVO_UNEXPECTED_STATUS";
    throw new BrevoFailure(code, response.status);
  }
  return { environment: "staging", provider: "brevo", providerAccepted: true, inboxDeliveryConfirmed: false, productionTouched: false };
}
