// Run with `npm test` (Node's own test runner; Node strips the types from repo-fill.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { AI_FIELDS, demoAfterPicture, demoAfterUndo, repoFillFields, storyFields, storyGaps, undoValues } from "./repo-fill.ts";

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

test("undoValues: puts back only the fields still marked, GitHub or AI; an edited field is not restored", () => {
  const undo = { name: "Old name", license: null, problem: "Mine", category: null };
  assert.deepEqual(undoValues(undo, { license: "github", problem: "ai" }), { license: null, problem: "Mine" });
  assert.deepEqual(undoValues(null, { name: "github" }), {});
});

const story = { project_type: "library", category: null, problem: "Slow reports", how_it_works: "", outcome: "  ", readme_cut: false };

test("storyFields: null, empty and blank values are skipped, the rest replace", () => {
  assert.deepEqual(storyFields(story, form), { project_type: "library", problem: "Slow reports" });
});

test("storyFields: a value equal to the current one is not returned", () => {
  assert.deepEqual(storyFields(story, { ...form, project_type: "library", problem: "Slow reports" }), {});
});

test("storyGaps: names the fields the AI left empty, not the ones skipped for being equal", () => {
  assert.deepEqual(storyGaps(story), ["category", "how_it_works", "outcome"]);
  assert.deepEqual(storyGaps({ ...story, project_type: null, category: null, problem: null }), [...AI_FIELDS]);
});

test("repoFillFields never produces an AI field (draft() reads the pre-fill form and relies on that)", () => {
  const everything = { ...suggestions, short_description: "d", status: "archived", tools: ["Docker"], deliverables: ["source_code"] };
  const keys = Object.keys(repoFillFields(everything, { ...form, name: null, short_description: null, status: null, tools: [], deliverables: [] }));
  assert.ok(keys.length > 0);
  assert.deepEqual(keys.filter((k) => AI_FIELDS.includes(k)), []);
});

const picture = { key: "uploads/a/image.png" };
const chosen = { key: "uploads/b/video.mp4" };

test("demoAfterPicture: the README picture fills an empty demo", () => {
  assert.equal(demoAfterPicture(null, picture, false), picture);
});

test("demoAfterPicture: a late answer is ignored once a file was chosen, or after Undo or a new fill (stale)", () => {
  assert.equal(demoAfterPicture(chosen, picture, false), chosen);
  assert.equal(demoAfterPicture(null, picture, true), null);
});

test("demoAfterUndo: removes the copied picture, keeps a replaced demo and an empty one", () => {
  assert.equal(demoAfterUndo(picture, picture.key), null);
  assert.equal(demoAfterUndo(chosen, picture.key), chosen);
  assert.equal(demoAfterUndo(null, picture.key), null);
  assert.equal(demoAfterUndo(chosen, null), chosen);
});
