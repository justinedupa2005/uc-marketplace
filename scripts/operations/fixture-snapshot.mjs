import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, mkdir, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createManagementApi, verifyStagingProject, staging, fixtureStoragePaths } from "../staging/lib.mjs";
import { QA_IMAGE } from "../qa/lib/fixtures.mjs";
import { command } from "./process.mjs";
import { policy } from "./policy.mjs";

const tables = {
  profiles: ["id", "label", "role", "verification_status", "account_status"],
  listings: ["id", "seller_id", "title", "price", "condition", "status", "category"],
  favorites: ["user_id", "listing_id"],
  reservations: ["id", "buyer_id", "listing_id", "status"],
  covers: ["listing_id", "path", "png"],
};
const sorted = values => [...values].sort();

// Never treat this projection as a full staging backup or write it into a live database.
export function restoreFixtures(data) {
  assert.deepEqual(sorted(Object.keys(data)), sorted(Object.keys(tables)));
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  try {
    db.exec(`
      create table profiles(id text primary key, label text unique, role text, verification_status text, account_status text) strict;
      create table listings(id text primary key, seller_id text references profiles, title text unique, price real, condition text, status text, category text) strict;
      create table favorites(user_id text references profiles, listing_id text references listings, primary key(user_id,listing_id)) strict;
      create table reservations(id text primary key,buyer_id text references profiles,listing_id text references listings,status text) strict;
      create table covers(listing_id text primary key references listings, path text unique,png text) strict;
    `);
    for (const [name, keys] of Object.entries(tables)) {
      const insert = db.prepare(`insert into ${name} values (${keys.map(() => "?").join(",")})`);
      assert.ok(data[name]?.length);
      for (const row of data[name]) {
        assert.deepEqual(sorted(Object.keys(row)), sorted(keys));
        assert.ok(keys.every(k => row[k] != null));
        insert.run(...keys.map(k => row[k]));
      }
    }
    assert.deepEqual(sorted(data.profiles.map(x => x.label)), ["admin", "buyer", "pending", "seller", "suspended"]);
    assert.deepEqual(sorted(data.listings.map(x => x.title)), ["STAGING TEST calculator", "STAGING TEST textbook"]);
    const seller = data.profiles.find(x => x.label === "seller").id;
    const buyer = data.profiles.find(x => x.label === "buyer").id;
    assert.ok(data.listings.every(x => x.seller_id === seller));
    assert.ok(data.favorites.every(x => x.user_id === buyer) && data.reservations.every(x => x.buyer_id === buyer));
    assert.equal(data.covers.length, 2);
    for (const image of data.covers) {
      assert.equal(image.path, fixtureStoragePaths(seller, image.listing_id).listing);
      assert.equal(image.png, QA_IMAGE.toString("base64"));
    }
    assert.equal(db.prepare("pragma integrity_check").get().integrity_check, "ok");
    return Object.fromEntries(Object.keys(tables).map(name => [name, db.prepare(`select count(*) n from ${name}`).get().n]));
  } finally { db.close(); }
}

async function capture() {
  const api = createManagementApi(process.env);
  await verifyStagingProject(api);
  const query = await readFile(new URL("./fixture-snapshot.sql", import.meta.url), "utf8");
  const [data] = await api("/database/query/read-only", { method: "POST", body: { query } });
  assert.equal(data.covers.length, 2);
  const seller = data.profiles.find(row => row.label === "seller").id;
  const key = (await api("/api-keys")).find(item => item.name === "service_role").api_key;
  for (const image of data.covers) {
    assert.equal(image.path, fixtureStoragePaths(seller, image.listing_id).listing);
    const response = await fetch(`https://${staging.supabaseProjectRef}.supabase.co/storage/v1/object/authenticated/listing-images/${image.path}`, {
      redirect: "error", signal: AbortSignal.timeout(15000), headers: { apikey: key, Authorization: "Bearer " + key },
    });
    assert.ok(response.ok);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.equals(QA_IMAGE));
    image.png = bytes.toString("base64");
  }
  restoreFixtures(data);
  return Buffer.from(JSON.stringify({ source: staging.supabaseProjectRef, captured: Date.now(), data }));
}

// Windows DPAPI binds this local copy to the operator. No key or plaintext file on disk.
async function protect(input, decrypt = false) {
  const script = `$ErrorActionPreference="Stop"; Add-Type -AssemblyName System.Security
  $b=[Convert]::FromBase64String([Console]::In.ReadToEnd())
  $out=[Security.Cryptography.ProtectedData]::${decrypt ? "Unprotect" : "Protect"}($b,$null,"CurrentUser")
  [Console]::Write([Convert]::ToBase64String($out))`;
  const { SystemRoot, USERPROFILE, LOCALAPPDATA, APPDATA, TEMP, TMP } = process.env;
  const output = await command(path.join(SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", script], {
      input: input.toString("base64"), env: { SystemRoot, USERPROFILE, LOCALAPPDATA, APPDATA, TEMP, TMP },
    });
  assert.ok(output.length);
  return Buffer.from(output.toString(), "base64");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let phase = "configuration";
  try {
    assert.equal(process.platform, "win32");
    assert.equal(process.argv.length, 3);
    const action = process.argv[2];
    assert.ok(["capture", "verify"].includes(action));
    const dir = path.join(process.env.LOCALAPPDATA, "UCMarketplace", "staging-fixtures");
    const file = path.join(dir, "verified.dpapi");
    let data;
    if (action === "capture") {
      phase = "staging selection and cover validation";
      data = await capture();
      phase = "local encryption";
      await mkdir(dir, { recursive: true });
      await writeFile(file + ".pending", await protect(data), { flag: "wx" });
    }
    phase = "isolated restore";
    const restored = await protect(await readFile(data ? file + ".pending" : file), true);
    if (data) assert.ok(restored.equals(data));
    const snapshot = JSON.parse(restored);
    assert.equal(snapshot.source, staging.supabaseProjectRef);
    const counts = restoreFixtures(snapshot.data);
    const age = Date.now() - snapshot.captured;
    assert.ok(age >= 0);
    const stale = age >= policy.staging.backupStaleHours * 3600000;
    if (stale && data) throw new Error("Stale capture");
    if (data) await rename(file + ".pending", file);
    console.log(JSON.stringify({ scope: "staging-fixtures-only", counts, ageMinutes: Math.floor(age / 60000), stale, fullBackup: false }));
    if (stale) process.exitCode = 1;
  } catch {
    console.error("Fixture backup failed during " + phase + ". Check the source, Windows user, file and 26-hour freshness limit.");
    process.exitCode = 1;
  }
}
