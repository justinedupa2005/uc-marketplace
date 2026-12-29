import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArguments, policy, run, validatePolicy, validateTarget } from "../scripts/privacy/accounts.mjs";
import { registry } from "../scripts/privacy/school-ids.mjs";
import { daily } from "../scripts/privacy/daily.mjs";

const ref = registry.staging.supabaseProjectRef, production = registry.production.supabaseProjectRef;
const id = "11111111-1111-4111-8111-111111111111", other = "22222222-2222-4222-8222-222222222222";
const key = (project, role = "service_role") => `x.${Buffer.from(JSON.stringify({ ref: project, role })).toString("base64url")}.x`;
const env = (project, mode, change = {}) => ({ PRIVACY_ENV: mode, PRIVACY_PROJECT_REF: project, PRIVACY_SERVICE_ROLE_KEY: key(project),
  PRIVACY_CONFIRM: `${project}:purge`, ...change });
const purge = parseArguments(["purge"]);

function fakeClient(overrides = {}) {
  const calls = [];
  const answers = { list_due_account_deletions: [{ user_id: id, blocker: null }], start_account_deletion: true,
    list_account_files: [{ bucket_id: "avatars", name: `${id}/a.png` }, { bucket_id: "listing-images", name: `${id}/b.png` }],
    erase_account: true, confirm_account_deletion: true, account_deletion_summary: { due: 0 }, ...overrides };
  return { calls,
    async rpc(name) {
      calls.push(name);
      return overrides.fail === name ? { data: null, error: { message: `private ${id}` } } : { data: answers[name], error: null };
    },
    storage: { from: (bucket) => ({ async remove(names) { calls.push(`remove:${bucket}:${names.length}`); return { data: [], error: null }; } }) },
    auth: { admin: { async deleteUser(userId, soft) { calls.push(`auth:${userId === id}:${soft}`); return { data: {}, error: null }; } } },
  };
}

test("daily privacy review defaults to counts and blocks unapproved production changes", async () => {
  const client = fakeClient({ school_id_retention_summary: { unconfirmed: 1 } });
  const report = await daily(env(ref, "staging"), [], () => client);
  assert.equal(report.attention, true);
  assert.deepEqual(client.calls, ["school_id_retention_summary", "account_deletion_summary"]);
  await assert.rejects(daily(env(production, "production"), ["purge"]), /not approved/);
  await assert.rejects(daily(env(ref, "staging", { PRIVACY_CONFIRM: undefined }), ["purge"]), /CONFIRM/);
  await assert.rejects(daily(env(ref, "staging"), ["purge", "--days=0"]), /Expected/);
});

test("production deletion stays off until the owner turns it on", () => {
  assert.equal(policy.productionEnabled, false);
  assert.throws(() => validateTarget(env(production, "production"), purge, policy), /not enabled/);
  assert.equal(validateTarget(env(production, "production"), purge, { ...policy, productionEnabled: true }).mode, "production");
  assert.throws(() => validatePolicy({ ...policy, waitDays: 0 }));
  assert.throws(() => validatePolicy({ ...policy, deadlineDays: policy.waitDays }));
});

test("the operator needs the matching project, service key and confirmation", () => {
  assert.equal(validateTarget(env(ref, "staging"), purge, policy).ref, ref);
  for (const change of [{ PRIVACY_PROJECT_REF: production }, { PRIVACY_SERVICE_ROLE_KEY: key(ref, "anon") }, { PRIVACY_CONFIRM: undefined }]) {
    assert.throws(() => validateTarget(env(ref, "staging", change), purge, policy));
  }
  assert.throws(() => validateTarget(env(ref, "staging"), parseArguments(["purge", "--days=0"]), policy), /--user/);
  assert.throws(() => validateTarget(env(production, "production"), parseArguments(["purge", `--user=${id}`, "--days=0"]), { ...policy, productionEnabled: true }), /staging/);
  for (const args of [["drop"], ["plan", `--user=${id}`], ["purge", "--user=x"], ["purge", "--days=3"]]) assert.throws(() => parseArguments(args));
});

test("files go first, then details, then a soft-deleted login", async () => {
  const client = fakeClient();
  const result = await run(client, purge, policy);
  assert.deepEqual(client.calls, ["list_due_account_deletions", "start_account_deletion", "list_account_files", "remove:avatars:1",
    "remove:listing-images:1", "erase_account", "auth:true:true", "confirm_account_deletion", "account_deletion_summary"]);
  assert.deepEqual([result.deleted, result.blocked, result.failed], [1, 0, 0]);
});

test("blocked, cancelled and other accounts are left alone", async () => {
  const blocked = fakeClient({ list_due_account_deletions: [{ user_id: id, blocker: "review" }] });
  assert.equal((await run(blocked, purge, policy)).blocked, 1);
  assert.equal(blocked.calls.includes("start_account_deletion"), false);
  const cancelled = fakeClient({ start_account_deletion: false });
  assert.equal((await run(cancelled, purge, policy)).blocked, 1);
  assert.equal(cancelled.calls.some((call) => /^(remove|auth|erase)/.test(call)), false);
  const single = fakeClient();
  assert.equal((await run(single, parseArguments(["purge", `--user=${other}`]), policy)).deleted, 0);
  assert.equal(single.calls.includes("start_account_deletion"), false);
});

test("the login survives while files remain, and errors never include account IDs", async () => {
  const remaining = fakeClient({ erase_account: false });
  assert.equal((await run(remaining, purge, policy)).failed, 1);
  assert.equal(remaining.calls.some((call) => call.startsWith("auth")), false);
  assert.equal((await run(fakeClient({ confirm_account_deletion: false }), purge, policy)).failed, 1);
  await assert.rejects(run(fakeClient({ fail: "list_due_account_deletions" }), purge, policy), (error) => !error.message.includes(id));
});
