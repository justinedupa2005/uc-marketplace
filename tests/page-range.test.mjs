import assert from "node:assert/strict";
import { test } from "node:test";

import { parseMarketplaceSearchParams } from "../src/features/listings/search-params.ts";
import { listingDetailsSchema } from "../src/features/listings/validation.ts";
import { getAdminSearch } from "../src/features/moderation/rules.ts";
import { loadPage } from "../src/lib/supabase/page-range.ts";
import { hasLetterOrNumber, truncateText } from "../src/lib/text.mjs";

function query(answers) {
  const ranges = [];
  return { ranges, async range(from, to) { ranges.push([from, to]); return answers.shift(); } };
}

test("an existing page is loaded once and other failures stay failures", async () => {
  const page = { data: [1], error: null, count: 13 };
  const good = query([page]);
  assert.equal(await loadPage(good, 2, 12), page);
  assert.deepEqual(good.ranges, [[12, 23]]);
  const failure = { data: null, error: { code: "57014" }, count: null };
  const bad = query([failure]);
  assert.equal(await loadPage(bad, 1, 12), failure);
  assert.equal(bad.ranges.length, 1);
});

test("a page past the end is empty with the real total instead of unavailable", async () => {
  const past = { data: null, error: { code: "PGRST103" }, count: null };
  const shrunk = query([past, { data: [1], error: null, count: 12 }]);
  assert.deepEqual(await loadPage(shrunk, 2, 12), { data: [], error: null, count: 12 });
  assert.deepEqual(shrunk.ranges, [[12, 23], [0, 0]]);
  const failure = { data: null, error: { code: "57014" }, count: null };
  assert.equal(await loadPage(query([past, failure]), 2, 12), failure);
});

test("shortened searches never end with half an emoji", () => {
  const long = `${"a".repeat(79)}😀 more`;
  assert.equal(truncateText(long, 80), "a".repeat(79));
  assert.equal(truncateText(`${"a".repeat(78)}😀`, 80), `${"a".repeat(78)}😀`);
  assert.equal(parseMarketplaceSearchParams({ search: long }).filters.search, "a".repeat(79));
  assert.equal(getAdminSearch(long), "a".repeat(79));
});

test("invisible or symbol-only text is not a title or description", () => {
  const zeroWidth = "\u200b".repeat(12);
  assert.equal(hasLetterOrNumber(zeroWidth), false);
  assert.equal(hasLetterOrNumber("Niño 😀"), true);
  const listing = { title: "Scientific calculator", description: "Works well, no scratches.", categoryId: token(), price: "50", condition: "good" };
  assert.equal(listingDetailsSchema.safeParse(listing).success, true);
  for (const text of [zeroWidth, "😀".repeat(6)]) {
    assert.equal(listingDetailsSchema.safeParse({ ...listing, title: text }).success, false);
    assert.equal(listingDetailsSchema.safeParse({ ...listing, description: text }).success, false);
  }
});

function token() { return "22222222-2222-4222-8222-222222222222"; }
