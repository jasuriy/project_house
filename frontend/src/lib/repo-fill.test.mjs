// Run with `npm test` (Node's own test runner; Node strips the types from repo-fill.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { repoFillFields, undoValues } from "./repo-fill.ts";

const suggestions = {
  name: "data-tool",
  short_description: null,
  license: "mit",
  status: null,
  languages: ["Python"],
  tools: [],
  deliverables: ["source_code"],
  started_on: "2024-03-01",
};
const form = {
  name: "Old name",
  short_description: "My text",
  license: null,
  status: "ongoing",
  languages: [],
  tools: ["Docker"],
  deliverables: ["package"],
  started_on: null,
};

test("repoFillFields: null and empty values are skipped, the rest replace", () => {
  assert.deepEqual(repoFillFields(suggestions, form), {
    name: "data-tool",
    license: "mit",
    languages: ["Python"],
    deliverables: ["package", "source_code"],
    started_on: "2024-03-01",
  });
});

test("repoFillFields: a value equal to the current one is not returned (lists compared by content)", () => {
  const same = { ...form, name: "data-tool", languages: ["Python"], license: "mit", started_on: "2024-03-01" };
  assert.deepEqual(repoFillFields(suggestions, same), { deliverables: ["package", "source_code"] });
  assert.deepEqual(repoFillFields(suggestions, { ...same, deliverables: ["source_code"] }), {});
});

test("repoFillFields: filling the same repository twice changes nothing the second time", () => {
  const once = { ...form, ...repoFillFields(suggestions, form) };
  assert.deepEqual(repoFillFields(suggestions, once), {});
});

test("undoValues: an edited field is not restored", () => {
  const undo = { name: "Old name", license: null };
  assert.deepEqual(undoValues(undo, ["license"]), { license: null });
  assert.deepEqual(undoValues(null, ["name"]), {});
});
