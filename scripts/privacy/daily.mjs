import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import * as ids from "./school-ids.mjs";
import * as accounts from "./accounts.mjs";

// Validate both jobs before either can remove data. Do not accept targeted or accelerated purges.
export async function daily(env, args, clientFactory = createClient) {
  ids.ensure(args.length <= 1 && ["plan", "purge"].includes(args[0] ?? "plan"), "Expected plan or purge.");
  const request = { command: args[0] ?? "plan" };
  const target = ids.validateTarget(env, request, ids.retention);
  accounts.validateTarget(env, request, accounts.policy);
  const client = clientFactory(target.url, env.PRIVACY_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const schoolIds = await ids.run(client, request, ids.retention);
  const accountRequests = await accounts.run(client, request, accounts.policy);
  const idCounts = schoolIds.after ?? schoolIds;
  const accountCounts = accountRequests.after ?? accountRequests;
  const attention = Boolean(schoolIds.failed || accountRequests.failed || idCounts.overdue ||
    idCounts.unconfirmed || idCounts.stalePending || accountCounts.overdue || accountCounts.blocked);
  return { environment: target.mode, schoolIds, accountRequests, attention };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = await daily(process.env, process.argv.slice(2));
    console.log(JSON.stringify(report));
    if (report.attention) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof ids.SafeError ? error.message : "Privacy job failed. Private details withheld.");
    process.exitCode = 1;
  }
}
