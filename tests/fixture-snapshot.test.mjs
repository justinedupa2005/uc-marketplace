import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { restoreFixtures } from "../scripts/operations/fixture-snapshot.mjs";
import { QA_IMAGE } from "../scripts/qa/lib/fixtures.mjs";

function sample() {
  const profiles = ["admin", "seller", "buyer", "pending", "suspended"].map(label => ({
    id: randomUUID(), label, role: label === "admin" ? "admin" : "student",
    verification_status: label === "pending" ? "pending" : "verified",
    account_status: label === "suspended" ? "suspended" : "active",
  }));
  const seller_id = profiles[1].id, buyer_id = profiles[2].id;
  const listings = ["calculator", "textbook"].map(item => ({
    id: randomUUID(), title: "STAGING TEST " + item, seller_id, category: "books",
    price: 100, condition: "good", status: "available",
  }));
  return {
    profiles, listings,
    favorites: listings.map(l => ({ user_id: buyer_id, listing_id: l.id })),
    reservations: [{ id: randomUUID(), buyer_id, listing_id: listings[0].id, status: "accepted" }],
    covers: listings.map(l => ({ listing_id: l.id, path: seller_id + "/" + l.id + "/" + l.id + ".png", png: QA_IMAGE.toString("base64") })),
  };
}

test("isolated fixture restore validates membership, references, fields and image bytes", () => {
  assert.deepEqual(restoreFixtures(sample()), { profiles: 5, listings: 2, favorites: 2, reservations: 1, covers: 2 });
  for (const change of [
    d => d.profiles.push({ ...d.profiles[0], id: randomUUID(), label: "other" }),
    d => { d.profiles[0].email = "unexpected"; },
    d => { d.covers[0].png = "changed"; },
    d => { d.covers[0].path = "../other"; },
    d => { d.favorites[0].listing_id = randomUUID(); },
    d => { d.reservations[0].buyer_id = d.profiles[0].id; },
    d => { d.listings[0].seller_id = d.profiles[0].id; },
  ]) {
    const data = sample();
    change(data);
    assert.throws(() => restoreFixtures(data));
  }
});
