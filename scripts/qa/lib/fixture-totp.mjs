import { createHmac } from "node:crypto";

// RFC 6238 for disposable QA identities only. Never persist their enrollment keys.
export function fixtureCode(secret, now = Date.now()) {
  if (!/^[A-Z2-7]{16,128}$/.test(secret)) throw new Error("Invalid QA enrollment.");
  const bits = Array.from(secret, c => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const value = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
  return String(value % 1000000).padStart(6, "0");
}

export async function verifyFixturePage(page, secret) {
  await page.getByLabel("Authenticator code").fill(fixtureCode(secret));
  await page.getByRole("button", { name: "Verify code", exact: true }).click();
  await page.waitForURL("**/admin/verifications");
}

// Persistent staging fixtures must be enrolled by their operator in advance.
export async function verifyStagingModerator(client) {
  const { data, error } = await client.auth.mfa.listFactors();
  if (error || data.totp.length !== 1) throw new Error("Check the staging moderator authenticator.");
  const verification = await client.auth.mfa.challengeAndVerify({
    factorId: data.totp[0].id, code: fixtureCode(process.env.STAGING_FIXTURE_TOTP_SECRET),
  });
  if (verification.error) throw new Error("Staging moderator verification failed.");
}
