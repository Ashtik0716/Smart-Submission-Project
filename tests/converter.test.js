import test from "node:test";
import assert from "node:assert/strict";
import { convertedName, pickImageTarget, wrapText, pickPdfConverter } from "../src/converter.js";

// Fake measure: every character is 1 unit wide
const m = (s) => s.length;

test("wrapText wraps at word boundaries", () => {
  assert.deepEqual(wrapText("aaa bbb ccc", 7, m), ["aaa bbb", "ccc"]);
});

test("wrapText keeps blank lines", () => {
  assert.deepEqual(wrapText("a\n\nb", 10, m), ["a", "", "b"]);
});

test("wrapText splits a word longer than the line", () => {
  assert.deepEqual(wrapText("abcdefgh", 3, m), ["abc", "def", "gh"]);
});

test("pickPdfConverter chooses by source type", () => {
  assert.equal(typeof pickPdfConverter("png"), "function");
  assert.equal(typeof pickPdfConverter("txt"), "function");
  assert.equal(pickPdfConverter("docx"), null);
  assert.equal(pickPdfConverter("pdf"), null);
});


test("convertedName swaps the extension", () => {
  assert.equal(convertedName("photo.final.png", "jpg"), "photo.final.jpg");
});

test("convertedName without an extension appends one", () => {
  assert.equal(convertedName("README", "png"), "README.png");
});

test("pickImageTarget picks an allowed image format", () => {
  assert.equal(pickImageTarget("webp", ["png", "jpg"]), "png");
  assert.equal(pickImageTarget("png", ["png", "jpg"]), "jpg");
});

test("pickImageTarget returns null when no conversion applies", () => {
  assert.equal(pickImageTarget("docx", ["png"]), null);
  assert.equal(pickImageTarget("png", null), null);
  assert.equal(pickImageTarget("png", ["pdf"]), null);
});
