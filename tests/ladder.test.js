import test from "node:test";
import assert from "node:assert/strict";
import { runQualityLadder } from "../src/ladder.js";

// Fake encoder: size depends only on quality
const sizes = { 0.8: 500, 0.6: 300, 0.4: 100, 0.25: 50 };
const encode = async (q) => ({ size: sizes[q], data: `q${q}` });

test("stops at the first quality that fits", async () => {
  const r = await runQualityLadder(encode, 350);
  assert.equal(r.quality, 0.6);
  assert.equal(r.met, true);
  assert.equal(r.data, "q0.6");
  assert.equal(r.attempts.length, 2);
});

test("uses the highest quality when it already fits", async () => {
  const r = await runQualityLadder(encode, 1000);
  assert.equal(r.quality, 0.8);
  assert.equal(r.attempts.length, 1);
});

test("reports met:false when nothing fits", async () => {
  const r = await runQualityLadder(encode, 10);
  assert.equal(r.met, false);
  assert.equal(r.quality, 0.25);
  assert.equal(r.size, 50);
  assert.equal(r.attempts.length, 4);
});

test("empty steps returns an error", async () => {
  const r = await runQualityLadder(encode, 100, []);
  assert.ok(r.error);
});
