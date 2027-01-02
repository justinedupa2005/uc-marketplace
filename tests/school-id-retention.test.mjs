import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArguments, registry, retention, run, validatePolicy, validateTarget } from "../scripts/privacy/school-ids.mjs";

const ref = registry.staging.supabaseProjectRef, production = registry.production.supabaseProjectRef;
const id = "11111111-1111-4111-8111-111111111111", path = `${id}/${id}/student-id.png`;
const key = (project, role = "service_role") => `x.${Buffer.from(JSON.stringify({ ref: project, role })).toString("base64url")}.x`;
const env = (command, overrides = {}) => ({ PRIVACY_ENV: "staging", PRIVACY_PROJECT_REF: ref, PRIVACY_SERVICE_ROLE_KEY: key(ref),
  PRIVACY_CONFIRM: `${ref}:${command}`, ...overrides });

function fakeClient({ due = [path], claim = true, removed = true, fail } = {}) {
  const calls = [];
  return { calls,
    async rpc(name) {
      calls.push(name);
      if (name === fail) return { data: null, error: { message: `private ${path}` } };
      return { error: null, data: { list_due_school_ids: due.map((document_path) => ({ document_path })), claim_school_id_deletion: claim,
        confirm_school_id_deletion: removed, school_id_retention_summary: { due: 0 } }[name] ?? null };
    },
    storage: { from: (bucket) => ({ async remove(paths) { calls.push(`remove:${bucket}:${paths.length}`); return { data: [], error: null }; } }) },
  };
}

test("the seven-day policy is approved for rehearsal only", () => {
  assert.equal(retention.approved, true);
  assert.deepEqual([retention.retentionDays, retention.stalePendingDays, retention.abandonedUploadHours], [7, 7, 24]);
  assert.equal(retention.productionEnabled, false);
  assert.throws(() => validatePolicy({ ...retention, retentionDays: 0 }), /retentionDays/);
});

test("target validation refuses production, mixed projects, public keys and missing confirmation", () => {
  const purge = parseArguments(["purge"]);
  assert.equal(validateTarget(env("purge"), purge, retention).ref, ref);
  const live = { PRIVACY_ENV: "production", PRIVACY_PROJECT_REF: production, PRIVACY_SERVICE_ROLE_KEY: key(production), PRIVACY_CONFIRM: `${production}:purge` };
  assert.throws(() => validateTarget(live, purge, retention), /not approved/);
  assert.throws(() => validateTarget(live, purge, { ...retention, approved: false, productionEnabled: true }), /not approved/);
  assert.throws(() => validateTarget(live, purge, { ...retention, productionEnabled: true }), /not approved/);
  assert.equal(validateTarget(live, purge, { ...retention, approved: true, productionEnabled: true, backupExpiryVerified: true }).mode, "production");
  for (const change of [{ PRIVACY_PROJECT_REF: production }, { PRIVACY_SERVICE_ROLE_KEY: key(production) }, { PRIVACY_SERVICE_ROLE_KEY: key(ref, "anon") },
    { PRIVACY_SERVICE_ROLE_KEY: undefined }, { PRIVACY_CONFIRM: `${ref}:plan` }, { PRIVACY_ENV: undefined }]) {
    assert.throws(() => validateTarget(env("purge", change), purge, retention));
  }
});

test("zero-day rehearsal is limited to one staging image", () => {
  const one = parseArguments(["purge", `--verification=${id}`, "--days=0"]);
  assert.equal(validateTarget(env("purge"), one, retention).mode, "staging");
  assert.throws(() => validateTarget(env("purge"), parseArguments(["purge", "--days=0"]), retention), /--verification/);
  assert.throws(() => validateTarget({ PRIVACY_ENV: "production", PRIVACY_PROJECT_REF: production, PRIVACY_SERVICE_ROLE_KEY: key(production),
    PRIVACY_CONFIRM: `${production}:purge` }, one, { ...retention, approved: true, productionEnabled: true, backupExpiryVerified: true }), /staging/);
});

test("arguments accept only case references, not personal details", () => {
  assert.equal(parseArguments([]).command, "plan");
  assert.equal(parseArguments(["hold", id, "REQ-2027-001"]).reference, "REQ-2027-001");
  for (const args of [["hold", id, "student@example.test"], ["hold", id, "Juan Cruz"], ["erase", id], ["purge", "--days=5"], ["drop"], ["release", "x"]]) {
    assert.throws(() => parseArguments(args));
  }
});

test("purge claims, removes through Storage, then confirms", async () => {
  const client = fakeClient();
  const result = await run(client, parseArguments(["purge"]), retention);
  assert.deepEqual(client.calls, ["list_due_school_ids", "claim_school_id_deletion", "remove:student-verifications:1", "confirm_school_id_deletion", "school_id_retention_summary"]);
  assert.equal(result.deleted, 1);
});

test("purge never removes an unclaimed image and reports an unconfirmed removal", async () => {
  const held = fakeClient({ claim: false });
  assert.equal((await run(held, parseArguments(["purge"]), retention)).skipped, 1);
  assert.equal(held.calls.some((call) => call.startsWith("remove")), false);
  assert.equal((await run(fakeClient({ removed: false }), parseArguments(["purge"]), retention)).failed, 1);
  const broken = fakeClient({ fail: "claim_school_id_deletion" });
  assert.equal((await run(broken, parseArguments(["purge"]), retention)).failed, 1);
  assert.equal(broken.calls.some((call) => call.startsWith("remove")), false);
});

test("plan changes nothing and errors never include paths", async () => {
  const client = fakeClient();
  await run(client, parseArguments(["plan"]), retention);
  assert.deepEqual(client.calls, ["school_id_retention_summary"]);
  await assert.rejects(run(fakeClient({ fail: "list_due_school_ids" }), parseArguments(["purge"]), retention), (error) => !error.message.includes(id));
});
