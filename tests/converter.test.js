import test from "node:test";
import assert from "node:assert/strict";
import { convertedName, pickImageTarget } from "../src/converter.js";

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
