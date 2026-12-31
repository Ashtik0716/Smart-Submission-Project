import test from "node:test";
import assert from "node:assert/strict";
import { buildFileName, makeRenamedFile } from "../src/renamer.js";

const T = "RegistrationNumber_FullName.pdf";

test("fills the template", () => {
  const r = buildFileName(T, { RegistrationNumber: "21BCE1234", FullName: "Ashtik Agrawal" });
  assert.equal(r.name, "21BCE1234_Ashtik-Agrawal.pdf");
});

test("reports missing values instead of guessing", () => {
  const r = buildFileName(T, { RegistrationNumber: "21BCE1234" });
  assert.deepEqual(r.missing, ["FullName"]);
  assert.equal(r.name, undefined);
});

test("strips illegal filename characters", () => {
  const r = buildFileName(T, { RegistrationNumber: "1/2", FullName: 'A:B*C?"' });
  assert.equal(r.name, "12_ABC.pdf");
});

test("uses the file's extension when the template has none", () => {
  const r = buildFileName("RegistrationNumber_FullName", { RegistrationNumber: "1", FullName: "A" }, "docx");
  assert.equal(r.name, "1_A.docx");
});

test("makeRenamedFile keeps content and changes only the name", async () => {
  const original = new File(["hello"], "old.pdf", { type: "application/pdf" });
  const renamed = makeRenamedFile(original, "new.pdf");
  assert.equal(renamed.name, "new.pdf");
  assert.equal(original.name, "old.pdf");
  assert.equal(await renamed.text(), "hello");
});

