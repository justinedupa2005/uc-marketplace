import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { ensure, SafeError, uuid, validateOperator } from "./school-ids.mjs";

export const policy = JSON.parse(await readFile(new URL("../../config/account-deletion.json", import.meta.url), "utf8"));
const usage = `Usage: node scripts/privacy/accounts.mjs <command>
  plan                    counts only, changes nothing (default)
  purge [--user=<id>]     delete accounts whose waiting period is over;
                          --days=0 is allowed on staging with --user
Private environment: PRIVACY_ENV, PRIVACY_PROJECT_REF, PRIVACY_SERVICE_ROLE_KEY,
and PRIVACY_CONFIRM=<project ref>:purge for purge.`;

export function validatePolicy(value) {
  ensure(Number.isInteger(value.waitDays) && value.waitDays >= 1 && value.waitDays < value.deadlineDays
    && Number.isInteger(value.deadlineDays) && value.deadlineDays <= 90
    && Number.isInteger(value.maxPerRun) && value.maxPerRun >= 1 && value.maxPerRun <= 500
    && typeof value.productionEnabled === "boolean", "Invalid config/account-deletion.json.");
  return value;
}

export function parseArguments(args) {
  const [command = "plan", ...rest] = args;
  ensure(command === "purge" || (command === "plan" && rest.length === 0), usage);
  const request = { command };
  for (const item of rest) {
    const match = /^--(user|days)=(.+)$/.exec(item);
    ensure(match, usage);
    if (match[1] === "user") { ensure(uuid.test(match[2]), usage); request.userId = match[2]; }
    else { ensure(match[2] === "0", usage); request.days = 0; }
  }
  return request;
}

export function validateTarget(env, request, value) {
  validatePolicy(value);
  const target = validateOperator(env, request.command, value.productionEnabled, "Production account deletion is not enabled in config/account-deletion.json.");
  if (request.days === 0) ensure(target.mode === "staging" && request.userId, "--days=0 needs staging and one --user.");
  return target;
}

export async function run(client, request, value) {
  const call = async (name, args) => {
    const { data, error } = await client.rpc(name, args);
    ensure(!error, `Database step ${name} failed; details withheld.`);
    return data;
  };
  const waitDays = request.days ?? value.waitDays;
  const summary = () => call("account_deletion_summary", { p_wait_days: value.waitDays, p_deadline_days: value.deadlineDays });
  if (request.command === "plan") return { command: "plan", ...await summary() };

  const listed = await call("list_due_account_deletions", { p_wait_days: waitDays, p_limit: 500 });
  const due = listed.filter((item) => !request.userId || item.user_id === request.userId);
  const result = { command: "purge", deleted: 0, blocked: due.filter((item) => item.blocker).length, failed: 0 };
  for (const { user_id: userId } of due.filter((item) => !item.blocker).slice(0, value.maxPerRun)) {
    try {
      if (!await call("start_account_deletion", { p_user_id: userId, p_wait_days: waitDays })) { result.blocked++; continue; }
      const files = await call("list_account_files", { p_user_id: userId });
      for (const bucket of new Set(files.map((file) => file.bucket_id))) {
        const names = files.filter((file) => file.bucket_id === bucket).map((file) => file.name);
        for (let index = 0; index < names.length; index += 100) await client.storage.from(bucket).remove(names.slice(index, index + 100));
      }
      // Refused while Storage still lists a file, so a lost response is safe.
      ensure(await call("erase_account", { p_user_id: userId }), "Account not ready.");
      // Soft delete clears the email, password and details, and keeps the row
      // that other students' chats and reservations point at.
      await client.auth.admin.deleteUser(userId, true);
      if (await call("confirm_account_deletion", { p_user_id: userId })) result.deleted++;
      else result.failed++;
    } catch { result.failed++; }
  }
  return { ...result, after: await summary() };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const request = parseArguments(process.argv.slice(2));
    const target = validateTarget(process.env, request, policy);
    const client = createClient(target.url, process.env.PRIVACY_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const result = await run(client, request, policy);
    console.log(JSON.stringify({ environment: target.mode, ...result }));
    if (result.failed) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof SafeError ? error.message : "Account deletion failed; private details withheld.");
    process.exitCode = 1;
  }
}
