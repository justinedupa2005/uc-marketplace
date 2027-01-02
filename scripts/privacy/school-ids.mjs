import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const read = async (name) => JSON.parse(await readFile(new URL(`../../config/${name}`, import.meta.url), "utf8"));
export const registry = await read("environments.json");
export const retention = await read("school-id-retention.json");
const bucket = "student-verifications";
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const usage = `Usage: node scripts/privacy/school-ids.mjs <command>
  plan                         counts only, changes nothing (default)
  purge [--verification=<id>]  delete due images; --days=0 is allowed on staging with --verification
  hold <id> <reference>        keep one image past its period
  erase <id> <reference>       delete one reviewed image at the next purge
  release <id>                 clear a hold or erase instruction
Private environment: PRIVACY_ENV, PRIVACY_PROJECT_REF, PRIVACY_SERVICE_ROLE_KEY,
and PRIVACY_CONFIRM=<project ref>:<command> for everything except plan.`;

/** Static messages only. Service errors can contain paths, so never print them. */
export class SafeError extends Error {}
export const ensure = (condition, message) => { if (!condition) throw new SafeError(message); };

export function validatePolicy(policy) {
  const range = (name, low, high) => ensure(Number.isInteger(policy[name]) && policy[name] >= low && policy[name] <= high,
    `Invalid ${name} in config/school-id-retention.json.`);
  range("retentionDays", 1, 365); range("cleanupGraceDays", 0, 30); range("abandonedUploadHours", 1, 720);
  range("backupExpiryDays", 1, 30); range("stalePendingDays", 1, 90); range("maxPerRun", 1, 1000);
  ensure(typeof policy.approved === "boolean" && typeof policy.productionEnabled === "boolean", "Approval flags must be true or false.");
  return policy;
}

export function parseArguments(args) {
  const [command = "plan", ...rest] = args;
  ensure(["plan", "purge", "hold", "erase", "release"].includes(command), usage);
  const result = { command };
  if (command === "purge") {
    for (const item of rest) {
      const match = /^--(verification|days)=(.+)$/.exec(item);
      ensure(match, usage);
      if (match[1] === "verification") { ensure(uuid.test(match[2]), usage); result.verificationId = match[2]; }
      else { ensure(match[2] === "0", usage); result.days = 0; }
    }
  } else if (command !== "plan") {
    ensure(uuid.test(rest[0] ?? "") && rest.length === (command === "release" ? 1 : 2), usage);
    result.verificationId = rest[0];
    // Keeps names, emails and ID numbers with spaces or symbols out of the record.
    if (command !== "release") { ensure(/^[A-Za-z0-9-]{3,40}$/.test(rest[1]), "Use a short case reference such as REQ-2027-001."); result.reference = rest[1]; }
  } else ensure(rest.length === 0, usage);
  return result;
}

/** Shared by the operator-only privacy jobs. Everything except plan needs PRIVACY_CONFIRM. */
export function validateOperator(env, command, productionReady, notReadyMessage) {
  const mode = env.PRIVACY_ENV;
  ensure(mode === "staging" || mode === "production", "Set PRIVACY_ENV to staging or production.");
  const ref = registry[mode].supabaseProjectRef;
  ensure(env.PRIVACY_PROJECT_REF === ref, "PRIVACY_PROJECT_REF must match the registered project.");
  if (mode === "production") ensure(productionReady, notReadyMessage);
  if (command !== "plan") ensure(env.PRIVACY_CONFIRM === `${ref}:${command}`, "Explicit PRIVACY_CONFIRM is required.");
  let claims;
  try { claims = JSON.parse(Buffer.from(env.PRIVACY_SERVICE_ROLE_KEY.split(".")[1], "base64url").toString()); } catch { claims = {}; }
  ensure(claims.ref === ref && claims.role === "service_role", "Use the operator-only service key of the same project.");
  return { mode, ref, url: `https://${ref}.supabase.co` };
}

export function validateTarget(env, request, policy) {
  validatePolicy(policy);
  const target = validateOperator(env, request.command, policy.approved && policy.productionEnabled && policy.backupExpiryVerified === true, "Production school ID retention is not approved and enabled.");
  if (request.days === 0) ensure(target.mode === "staging" && request.verificationId, "--days=0 needs staging and one --verification.");
  return target;
}

export async function run(client, request, policy) {
  const call = async (name, args) => {
    const { data, error } = await client.rpc(name, args);
    ensure(!error, `Database step ${name} failed; details withheld.`);
    return data;
  };
  const periods = { p_retention_days: request.days ?? policy.retentionDays, p_abandoned_hours: policy.abandonedUploadHours };
  const summary = () => call("school_id_retention_summary", { ...periods, p_retention_days: policy.retentionDays,
    p_grace_days: policy.cleanupGraceDays, p_stale_pending_days: policy.stalePendingDays });

  if (request.command === "plan") return { command: "plan", ...await summary() };
  if (request.command !== "purge") {
    await call("set_school_id_control", { p_verification_id: request.verificationId,
      p_control: request.command === "release" ? null : request.command, p_reference: request.reference ?? null });
    return { command: request.command, status: "recorded" };
  }

  const due = await call("list_due_school_ids", { ...periods, p_limit: policy.maxPerRun, p_verification_id: request.verificationId ?? null });
  const result = { command: "purge", deleted: 0, skipped: 0, failed: 0 };
  for (const { document_path: documentPath } of due) {
    try {
      if (!await call("claim_school_id_deletion", { ...periods, p_document_path: documentPath })) { result.skipped++; continue; }
      await client.storage.from(bucket).remove([documentPath]);
      // Trust the confirmation, not the response: a timeout may still have deleted it.
      if (await call("confirm_school_id_deletion", { p_document_path: documentPath })) result.deleted++;
      else result.failed++;
    } catch { result.failed++; }
  }
  return { ...result, after: await summary() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const request = parseArguments(process.argv.slice(2));
    const target = validateTarget(process.env, request, retention);
    const client = createClient(target.url, process.env.PRIVACY_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const result = await run(client, request, retention);
    console.log(JSON.stringify({ environment: target.mode, ...result }));
    if (result.failed) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof SafeError ? error.message : "School ID retention failed; private details withheld.");
    process.exitCode = 1;
  }
}
