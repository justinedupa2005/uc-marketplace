import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { policy, registry, validateTarget, validateBackupPolicy, backupFreshness, snapshotId } from "./policy.mjs";
import { connect } from "./database.mjs";
import { prepareCa } from "./backup.mjs";
import { command, controlledEnvironment } from "./process.mjs";
import { resticClient } from "./restic.mjs";
import { incidentCodes, sendBrevoAlert } from "./brevo.mjs";

export const logQuery = `select
  countIf(source='edge_logs') as requests,
  countIf(source='edge_logs' and toInt32OrZero(log_attributes['response.status_code'])>=500) as api_errors,
  countIf(source='edge_logs' and startsWith(log_attributes['request.path'],'/auth/v1/')) as auth_requests,
  countIf(source='edge_logs' and startsWith(log_attributes['request.path'],'/auth/v1/') and toInt32OrZero(log_attributes['response.status_code']) in (400,401,403,429)) as auth_failures,
  countIf(source='auth_logs' and upper(severity_text) in ('ERROR','FATAL') and (positionCaseInsensitive(event_message,'smtp')>0 or positionCaseInsensitive(event_message,'mail')>0)) as smtp_errors,
  countIf(source='postgres_logs' and upper(severity_text) in ('ERROR','FATAL','PANIC')) as database_errors,
  countIf(source='storage_logs' and upper(severity_text) in ('ERROR','FATAL')) as storage_errors,
  countIf(source='realtime_logs' and upper(severity_text) in ('ERROR','FATAL')) as realtime_errors,
  countIf(source='edge_logs' and match(log_attributes['request.path'],'^/rest/v1/rpc/(request_reservation|accept_reservation|reject_reservation|cancel_reservation|upsert_meetup|complete_sale)$') and toInt32OrZero(log_attributes['response.status_code'])>=400) as reservation_failures
  from logs where source in ('edge_logs','auth_logs','postgres_logs','storage_logs','realtime_logs') limit 1`;

export const databaseMetricsSql = `select pg_database_size(current_database())::text as database_bytes,
  (select coalesce(sum(emails),0) from private.email_sends where occurred_at >= now()-interval '24 hours') as account_emails,
  (select signup_emails_per_day from private.email_overflow_settings where id) as signup_budget,
  (select count(*) from private.email_overflow_settings where monthly_budget_usd = 0) as free_policy,
  (select count(*) from (
    select action, user_id from private.abuse_events where occurred_at >= now()-interval '15 minutes'
    group by action, user_id having count(*) >= case action
      when 'signup' then 10 when 'message' then 60 when 'report' then 5
      when 'school_id' then 4 when 'avatar' then 8 else 20 end
  ) bursts) as activity_bursts,
  (select coalesce(sum(coalesce((metadata->>'size')::bigint, 5242880)),0)::text from storage.objects) as storage_bytes,
  (select count(*) from pg_stat_activity where datname=current_database())::text as connections,
  current_setting('max_connections') as max_connections,
  (select count(*) from pg_stat_activity where datname=current_database() and state='active' and backend_type='client backend' and now()-query_start>interval '30 seconds')::text as slow_active_queries,
  (select count(*) from pg_stat_activity where datname=current_database() and application_name like 'realtime%')::text as realtime_database_connections,
  (select deadlocks from pg_stat_database where datname=current_database())::text as deadlocks_total`;

export function countsOnly(row, names) {
  const result = {};
  assert.ok(row && typeof row === "object");
  for (const name of names) {
    const value = Number(row[name]);
    assert.ok((typeof row[name] === "number" || typeof row[name] === "string" && /^\d+$/.test(row[name])) && Number.isSafeInteger(value) && value >= 0);
    result[name] = value;
  }
  return result;
}

export function vercelIncidents(signals, scope = "full") {
  const incidents = [];
  if (signals.deployment?.state !== "READY") incidents.push("DEPLOYMENT_NOT_READY");
  if (scope === "hosted-only") return incidents;
  if (!signals.runtime || signals.runtime.truncated) incidents.push("RUNTIME_COVERAGE_INCOMPLETE");
  else if (signals.runtime.errors || signals.runtime.serverFailures) incidents.push("SERVER_ERRORS");
  return incidents;
}

export function evaluateSignals(signals, selected = policy.staging, scope = "full") {
  const incidents = vercelIncidents(signals, scope);
  if (!signals.database) incidents.push("DATABASE_UNAVAILABLE");
  else {
    const db = signals.database;
    function capacity(name, used, budget) {
      const percent = used * 100 / budget;
      if (percent >= 70) incidents.push(name + "_CAPACITY_" +
        (percent >= 90 ? "CRITICAL" : percent >= 80 ? "PRESSURE" : "WARNING"));
    }
    if (db.connections >= db.max_connections * 0.8) incidents.push("DATABASE_CONNECTION_PRESSURE");
    if (db.slow_active_queries > 0) incidents.push("SLOW_ACTIVE_QUERIES");
    if (db.free_policy !== 1) incidents.push("FREE_EMAIL_POLICY_UNCONFIRMED");
    capacity("EMAIL", db.account_emails, db.signup_budget);
    if (db.activity_bursts > 0) incidents.push("ACTIVITY_REVIEW");
    if (!selected.databaseBudgetBytes || !selected.storageBudgetBytes) incidents.push("CAPACITY_BUDGETS_UNCONFIGURED");
    else {
      capacity("DATABASE", db.database_bytes, selected.databaseBudgetBytes);
      capacity("STORAGE", db.storage_bytes, selected.storageBudgetBytes);
    }
  }
  if (!signals.logs) incidents.push("SERVICE_LOGS_UNAVAILABLE");
  else {
    const logs = signals.logs;
    if (logs.api_errors >= 5) incidents.push("API_ERROR_SPIKE");
    if (logs.auth_requests >= 20 && logs.auth_failures >= 10 && logs.auth_failures / logs.auth_requests >= 0.2) incidents.push("AUTH_FAILURE_SPIKE");
    if (logs.requests >= 10000) incidents.push("TRAFFIC_REVIEW");
    for (const [name, code] of [["smtp_errors", "SMTP_FAILURES"], ["database_errors", "DATABASE_ERRORS"], ["storage_errors", "STORAGE_ERRORS"], ["realtime_errors", "REALTIME_ERRORS"], ["reservation_failures", "RESERVATION_FAILURES"]]) {
      if (logs[name] > 0) incidents.push(code);
    }
  }
  if (signals.backup?.status !== "healthy") incidents.push("BACKUP_NOT_VERIFIED_FRESH");
  return incidents;
}

export async function readLogCounts(env, fetcher = fetch, now = Date.now()) {
  validateTarget(env); assert.ok(env.OPS_MANAGEMENT_TOKEN);
  const url = new URL(`https://api.supabase.com/v1/projects/${registry.staging.supabaseProjectRef}/analytics/endpoints/logs`);
  url.searchParams.set("sql", logQuery);
  url.searchParams.set("iso_timestamp_start", new Date(now - 15 * 60000).toISOString());
  url.searchParams.set("iso_timestamp_end", new Date(now).toISOString());
  const response = await fetcher(url, { redirect: "error", signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${env.OPS_MANAGEMENT_TOKEN}` } });
  assert.ok(response.ok);
  const result = await response.json();
  assert.ok(!result.error && Array.isArray(result.result) && result.result.length === 1, "Log coverage is unavailable, not a zero-error success.");
  return countsOnly(result.result[0], ["requests", "api_errors", "auth_requests", "auth_failures", "smtp_errors", "database_errors", "storage_errors", "realtime_errors", "reservation_failures"]);
}

export async function vercelSignals(env, execute = command, scope = "full") {
  const selected = registry.staging;
  // Uses an existing CLI login locally or VERCEL_TOKEN in an authorized runner.
  const entry = env.OPS_VERCEL_CLI || path.join(env.APPDATA || "", "npm/node_modules/vercel/dist/vc.js");
  assert.ok(path.isAbsolute(entry));
  const pins = JSON.parse(await readFile(new URL("../../config/operations-tools.json", import.meta.url), "utf8"));
  const installed = JSON.parse(await readFile(path.resolve(path.dirname(entry), "..", "package.json"), "utf8"));
  assert.equal(installed.name, "vercel"); assert.equal(installed.version, pins.vercelVersion);
  const childEnv = Object.fromEntries(Object.entries(controlledEnvironment(env)).filter(([key]) => !/^(OPS_|AWS_|RESTIC_)/.test(key)));
  if (env.OPS_VERCEL_TOKEN) childEnv.VERCEL_TOKEN = env.OPS_VERCEL_TOKEN;
  childEnv.VERCEL_ORG_ID = selected.vercelTeamId;
  childEnv.VERCEL_PROJECT_ID = selected.vercelProjectId;
  childEnv.VERCEL_TELEMETRY_DISABLED = "1";
  const query = `teamId=${selected.vercelTeamId}`;
  const project = JSON.parse((await execute(process.execPath, [entry, "api", `/v9/projects/${selected.vercelProjectId}?${query}`, "--method", "GET", "--raw", "--non-interactive"], { env: childEnv, timeoutMs: 60000 })).toString());
  assert.equal(project.id, selected.vercelProjectId); assert.equal(project.ssoProtection?.deploymentType, "all");
  const deployment = project.targets?.production;
  assert.match(deployment?.id ?? "", /^dpl_[A-Za-z0-9]+$/);
  const detail = JSON.parse((await execute(process.execPath, [entry, "api", `/v13/deployments/${deployment.id}?${query}`, "--method", "GET", "--raw", "--non-interactive"], { env: childEnv, timeoutMs: 60000 })).toString());
  assert.equal(detail.projectId, selected.vercelProjectId);
  const state = ["READY", "ERROR", "CANCELED", "BUILDING", "QUEUED"].includes(detail.readyState) ? detail.readyState : "unknown";
  if (scope === "hosted-only") return { deployment: { state } };
  const end = Date.now();
  const failures = {};
  async function logs(kind, filter, field) {
    try {
      return logSummary(await execute(process.execPath, [entry, "logs", kind, "--deployment", deployment.id,
      "--project", selected.vercelProjectId, "--query", filter, "--fields", field, "--json",
      "--since", new Date(end - 900000).toISOString(), "--until", new Date(end).toISOString(),
      "--limit", "1000", "--non-interactive", "--debug"], { env: childEnv, timeoutMs: 60000, vercelDiagnostics: true }));
    } catch (error) {
      failures[kind] = error.vercelFailure ?? { reason: "invalid_summary" };
      return null;
    }
  }
  const errors = await logs("runtime", "level:error OR level:fatal", "level");
  const requests = await logs("requests", "httpStatus >= 500", "httpStatus");
  if (!errors || !requests) return { deployment: { state }, runtime: null, runtimeFailures: failures };
  return { deployment: { state }, runtime: { errors: errors.count, serverFailures: requests.count,
    truncated: errors.truncated || requests.truncated } };
}

export function logSummary(raw) {
  const lines = raw.toString().trim().split(/\r?\n/);
  const summary = JSON.parse(lines.pop());
  assert.equal(summary.type, "summary");
  assert.equal(summary.recordsReturned, lines.length);
  assert.ok(Array.isArray(summary.excludedIntervals));
  return { count: lines.length, truncated: lines.length >= 1000 || summary.pagination?.hasMore !== false || summary.excludedIntervals.length > 0 };
}

export async function verifiedBackupFreshness(storage, selected, now = Date.now()) {
  const snapshots = await storage.snapshots(), byId = new Map(snapshots.map(item => [item.id, item]));
  const bundles = snapshots.filter(item => item.tags?.includes("component:bundle")).sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const latest = bundles[0];
  if (!latest) return { status: "stale", ageHours: null };
  const chunks = []; let size = 0;
  await storage.dump(latest.id, "bundle", chunk => { size += chunk.length; assert.ok(size < 1000000); chunks.push(chunk); });
  const manifest = JSON.parse(Buffer.concat(chunks).toString());
  assert.equal(manifest.complete, true); assert.equal(manifest.version, 1); assert.equal(manifest.projectRef, registry.staging.supabaseProjectRef);
  assert.ok(latest.tags.includes(`run:${manifest.runId}`));
  for (const component of ["database", "media", "verification"]) {
    assert.match(manifest.snapshots?.[component] ?? "", snapshotId);
    const referenced = byId.get(manifest.snapshots[component]);
    assert.ok(referenced?.tags?.includes(`run:${manifest.runId}`) && referenced.tags.includes(`component:${component}`) && referenced.tags.includes("ucm:staging"), "Incomplete backup bundle.");
  }
  return backupFreshness([latest], now, selected.backupStaleHours);
}

export async function monitor(env, adapters = {}, scope = "full") {
  validateTarget(env);
  assert.ok(scope === "full" || (scope === "hosted-only" && env.OPS_ALERTS_ENABLED === "0" &&
    !env.OPS_SCHEDULE_RUN_ID && !env.OPS_SCHEDULE_CRON && env.OPS_OPERATION === "monitor"));
  const signals = { database: null, logs: null, deployment: null, runtime: null, backup: null };
  try {
    const { client } = await (adapters.connect ?? connect)(env);
    try { signals.database = countsOnly((await client.query(databaseMetricsSql)).rows[0], ["database_bytes", "storage_bytes", "connections", "max_connections", "slow_active_queries", "realtime_database_connections", "deadlocks_total", "account_emails", "signup_budget", "free_policy", "activity_bursts"]); }
    finally { await client.end(); }
  } catch { /* Missing coverage must remain visible. */ }
  try { signals.logs = await (adapters.logs ?? readLogCounts)(env); } catch { /* No raw API body/errors. */ }
  try { Object.assign(signals, await (adapters.vercel ?? vercelSignals)(env, command, scope)); } catch { /* No raw runtime logs. */ }
  try {
    const selected = validateBackupPolicy(env), storage = adapters.restic ?? resticClient(env);
    await storage.verify(selected.repositoryId);
    signals.backup = await verifiedBackupFreshness(storage, selected);
  } catch { /* An unconfigured/failed backup is not healthy. */ }
  const incidents = evaluateSignals(signals, policy.staging, scope);
  return { version: 1, environment: "staging", scope, sampledAt: new Date().toISOString(), windowMinutes: 15,
    status: incidents.length ? "attention_required" : scope === "hosted-only" ? "hosted_checks_passed" : "healthy", incidents, signals,
    limits: { realtimeDatabaseConnectionsAreNotClientConnections: true, smtpAcceptanceNotTested: true,
      requestVolumeIsNotUniqueUsers: true, restoreTestNotImplied: true } };
}

export async function notify(report, env, fetcher = fetch) {
  validateTarget(env);
  assert.equal(report.scope, "full");
  assert.equal(env.OPS_ALERTS_ENABLED, "1");
  assert.equal(policy.staging.monitoringEnabled, true);
  assert.ok(Array.isArray(report.incidents) && report.incidents.every(code => incidentCodes.includes(code)));
  assert.equal(new Date(report.sampledAt).toISOString(), report.sampledAt);
  if (!report.incidents.length) return;
  if (policy.staging.alertProvider === "brevo") return sendBrevoAlert(report, env, fetcher);
  assert.ok(policy.staging.alertWebhookOrigin);
  const url = new URL(env.OPS_ALERT_WEBHOOK_URL);
  assert.equal(url.origin, policy.staging.alertWebhookOrigin); assert.equal(url.protocol, "https:"); assert.ok(!url.username && !url.password);
  const response = await fetcher(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ application: "UC Marketplace", environment: "staging", sampledAt: report.sampledAt, incidents: report.incidents }) });
  assert.ok(response.ok, "Alert delivery failed; do not silently retry.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const mode = process.argv[2];
    assert.ok(process.argv.length <= 3);
    if (mode === "--local-vercel") {
      assert.ok(!process.env.GITHUB_ACTIONS && !process.env.OPS_VERCEL_TOKEN);
      const signals = await vercelSignals({ ...process.env, OPS_VERCEL_CLI: path.resolve(".qa/operations/vercel/node_modules/vercel/dist/vc.js") });
      const incidents = vercelIncidents(signals);
      console.log(JSON.stringify({ environment: "staging", scope: "vercel-only", sampledAt: new Date().toISOString(),
        windowMinutes: 15, incidents, signals }));
      if (incidents.length) process.exitCode = 1;
    } else {
      assert.ok(mode === undefined || mode === "--notify" || mode === "--hosted-only");
      const report = await monitor(await prepareCa(process.env), {}, mode === "--hosted-only" ? "hosted-only" : "full");
      if (mode === "--notify") await notify(report, process.env);
      console.log(JSON.stringify(report));
      if (report.incidents.length) process.exitCode = 1;
    }
  } catch { console.error("Monitoring failed or is unconfigured; private service logs and credentials withheld. Do not interpret missing telemetry as healthy."); process.exitCode = 1; }
}
