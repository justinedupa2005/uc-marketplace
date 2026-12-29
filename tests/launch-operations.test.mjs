import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { copyVerified } from "../scripts/operations/offline-copy.mjs";

registerHooks({ resolve(specifier, context, next) {
  if (specifier === "next/server") return next("next/server.js", context);
  if (specifier === "@/lib/supabase/proxy") return {
    url: "data:text/javascript,export async function updateSession(){return 'normal'}", shortCircuit: true,
  };
  return next(specifier, context);
} });

test("maintenance mode stops requests before session work and never caches the outage", async () => {
  const { proxy } = await import("../src/proxy.ts");
  const previous = process.env.UC_MAINTENANCE_MODE;
  try {
    process.env.UC_MAINTENANCE_MODE = "1";
    for (const method of ["GET", "POST"]) {
      const response = await proxy({ method });
      assert.equal(response.status, 503);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
      assert.equal(response.headers.get("Retry-After"), "900");
    }
    delete process.env.UC_MAINTENANCE_MODE;
    assert.equal(await proxy({}), "normal");
  } finally {
    if (previous === undefined) delete process.env.UC_MAINTENANCE_MODE;
    else process.env.UC_MAINTENANCE_MODE = previous;
  }
});

test("free release has no paid transport and public monitoring requires explicit activation", async () => {
  const entry = await readFile(new URL("../supabase/functions/send-auth-email/index.ts", import.meta.url), "utf8");
  assert.doesNotMatch(entry, /SES_ACCESS|SES_SECRET|AwsClient/);
  assert.match(entry, /sesRegion: ""/);
  const workflow = await readFile(new URL("../.github/workflows/public-availability.yml", import.meta.url), "utf8");
  assert.match(workflow, /private == false && vars.UC_PUBLIC_MONITOR == 'enabled'/);
  assert.doesNotMatch(workflow, /secrets\./);
});

test("offline backup refuses a second directory on the same volume", async t => {
  const { mkdtemp, mkdir, rmdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "uc-backup-test-"));
  const vault = join(root, "vault");
  await mkdir(vault);
  t.after(async () => { await rmdir(vault); await rmdir(root); });
  await assert.rejects(copyVerified(root, root, {}), /another volume/);
});
