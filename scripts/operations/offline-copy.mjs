import assert from "node:assert/strict";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { command, controlledEnvironment } from "./process.mjs";
import { snapshotId } from "./policy.mjs";

export async function copyVerified(root, destination, env) {
  const source = await realpath(path.join(root, "vault"));
  const target = await realpath(destination);
  assert.ok(path.isAbsolute(destination) && !target.startsWith("\\"));
  assert.notEqual((await stat(source)).dev, (await stat(target)).dev, "Choose another volume.");
  const receipt = JSON.parse(await readFile(path.join(root, "verified.json"), "utf8"));
  assert.match(receipt.snapshot, snapshotId);
  const age = Date.now() / 1000 - receipt.time;
  assert.ok(age >= 0 && age < 36 * 3600);
  await transferSnapshot(path.join(root, "restic.exe"), source, target, receipt.snapshot, env);
}

export async function transferSnapshot(binary, source, target, snapshot, env) {
  assert.match(snapshot, snapshotId);
  assert.ok(env.RESTIC_FROM_PASSWORD && env.RESTIC_PASSWORD && env.RESTIC_FROM_PASSWORD !== env.RESTIC_PASSWORD);
  assert.match(env.OFFLINE_REPOSITORY_ID ?? "", snapshotId);
  const child = Object.fromEntries(Object.entries(controlledEnvironment(env))
    .filter(([key]) => !/^(AWS_|OPS_|RESTIC_REPOSITORY)/.test(key)));
  const run = async (args, from = false) => command(binary,
    ["--no-cache", "--repo", target, ...args], { env: from ? { ...child, RESTIC_FROM_PASSWORD: env.RESTIC_FROM_PASSWORD } : child });
  assert.match((await run(["version"])).toString(), /^restic 0\.19\.1\b/);
  assert.equal(JSON.parse(await run(["cat", "config"])).id, env.OFFLINE_REPOSITORY_ID);
  await run(["copy", "--from-repo", source, snapshot], true);
  await run(["check", "--read-data"]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assert.equal(process.platform, "win32");
    assert.equal(process.argv.length, 3);
    assert.match(process.argv[2], /^[a-z]:[\\/]/i);
    await copyVerified(path.join(process.env.LOCALAPPDATA, "UCMarketplace", "production-recovery"), process.argv[2], process.env);
    console.log("Verified snapshot copied and destination integrity checked. Test a restore before relying on it.");
  } catch {
    console.error("Offline copy refused or failed. Verify the volume, repository, passwords and latest restore receipt.");
    process.exitCode = 1;
  }
}
