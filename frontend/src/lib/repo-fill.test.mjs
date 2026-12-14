// Run with `npm test` (Node's own test runner; Node strips the types from repo-fill.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { AI_FIELDS, AI_TEXT_FIELDS, demoAfterPicture, demoAfterUndo, mergeTools, readmeDemo, repoFillFields, storyFields, undoValues, undoWithDraft } from "./repo-fill.ts";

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

const story = { project_type: "library", category: null, problem: "Slow reports", how_it_works: "", outcome: "  ", short_description: null, tools: [], readme_cut: false };

test("storyFields: null, empty and blank values are skipped, the rest replace", () => {
  assert.deepEqual(storyFields(story, form), { project_type: "library", problem: "Slow reports" });
});

test("storyFields: a value equal to the current one is not returned", () => {
  assert.deepEqual(storyFields(story, { ...form, project_type: "library", problem: "Slow reports" }), {});
});

test("tools are an AI field but not a text field", () => {
  assert.ok(!AI_TEXT_FIELDS.includes("tools") && AI_FIELDS.includes("tools"));
});

test("storyFields: the AI's short description replaces GitHub's, a blank one leaves it", () => {
  const afterGitHub = { ...form, short_description: "A monitor of resources" };
  assert.deepEqual(storyFields({ ...story, short_description: "Shows CPU, memory and disk use in the terminal." }, afterGitHub), {
    project_type: "library",
    problem: "Slow reports",
    short_description: "Shows CPU, memory and disk use in the terminal.",
  });
  assert.equal("short_description" in storyFields({ ...story, short_description: "  " }, afterGitHub), false);
});

test("mergeTools: AI first, then GitHub, no repeats whatever the case (first spelling stays), at most max", () => {
  assert.deepEqual(mergeTools(["React", "Vite"], ["vite", "Docker", "Redis"], 4), ["React", "Vite", "Docker", "Redis"]);
  assert.deepEqual(mergeTools(["React", "Vite"], ["Docker", "Redis", "Git", "Nginx"], 5), ["React", "Vite", "Docker", "Redis", "Git"]);
  assert.deepEqual(mergeTools([], ["Docker"]), ["Docker"]);
});

test("storyFields: tools are the AI's then GitHub's, capped; an AI with no tools leaves the field alone", () => {
  const afterGitHub = { ...form, tools: ["Docker", "Git"] };
  const fields = storyFields({ ...story, tools: ["PyTorch", "docker"] }, afterGitHub, ["Docker", "Git", "Redis"], 3);
  assert.deepEqual(fields.tools, ["PyTorch", "docker", "Git"]);
  assert.equal("tools" in storyFields(story, afterGitHub, ["Docker", "Git"], 5), false);
  assert.equal("tools" in storyFields({ ...story, tools: ["Docker", "Git"] }, afterGitHub, [], 5), false); // equal to what the form holds
});

test("undoWithDraft: a field GitHub filled keeps its value from before the GitHub step, the others take the form's now", () => {
  const before = { ...form, short_description: "Mine", tools: ["Docker"], problem: "Typed" };
  const github = repoFillFields({ ...suggestions, short_description: "From GitHub", tools: ["Vite"] }, before);
  assert.deepEqual(github.short_description, "From GitHub");
  const undo = { short_description: "Mine", tools: ["Docker"] }; // what fill() stored
  // The AI step right after the fill sees the pre-fill form; Try again later sees the filled one: same Undo.
  for (const seen of [before, { ...before, ...github }]) {
    const held = undoWithDraft(undo, seen, github);
    assert.equal(held.short_description, "Mine");
    assert.deepEqual(held.tools, ["Docker"]);
    assert.equal(held.problem, "Typed");
  }
  // Undo after the AI took both over puts back the person's own values, not GitHub's.
  const held = undoWithDraft(undo, { ...before, ...github }, github);
  assert.deepEqual(undoValues(held, { short_description: "ai", tools: "ai" }), { short_description: "Mine", tools: ["Docker"] });
  // A GitHub field the person edited since is no longer GitHub's: their edit is what Undo holds.
  assert.equal(undoWithDraft(undo, { ...before, short_description: "Edited" }, { tools: ["Vite"] }).short_description, "Edited");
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

test("a new fill removes the earlier fill's picture (even after Remove), then copies its own; the person's own file stays", () => {
  const next = { key: "uploads/c/image.png" };
  const lastFillKey = picture.key; // what use-project-form keeps in a ref, so Remove (which clears copiedKey) does not forget it
  const emptied = demoAfterUndo(picture, lastFillKey);
  assert.equal(emptied, null);
  assert.equal(demoAfterPicture(emptied, next, false), next);
  assert.equal(demoAfterUndo(chosen, lastFillKey), chosen);
});

// A YouTube demo is a demo whose key is the video ID: it rides on the same functions as the copied picture.
const youtube = { kind: "youtube", key: "CPLdltN7wgE" };

test("a YouTube demo goes only into an empty demo", () => {
  assert.equal(demoAfterPicture(null, youtube, false), youtube);
  assert.equal(demoAfterPicture(chosen, youtube, false), chosen);
  assert.equal(demoAfterPicture(picture, youtube, false), picture);
});

test("Undo removes the YouTube demo while it is still the fill's, and keeps a replacement", () => {
  assert.equal(demoAfterUndo(youtube, youtube.key), null);
  assert.equal(demoAfterUndo(chosen, youtube.key), chosen);
});

test("a new fill replaces the earlier fill's YouTube demo (even after Remove), then puts its own; the person's own file stays", () => {
  const lastFillKey = youtube.key;
  const emptied = demoAfterUndo(youtube, lastFillKey);
  assert.equal(emptied, null);
  assert.equal(demoAfterPicture(emptied, picture, false), picture);
  assert.equal(demoAfterUndo(chosen, lastFillKey), chosen);
});

test("readmeDemo: the YouTube video wins over the pictures; pictures only without one; nothing when neither", () => {
  assert.deepEqual(readmeDemo("CPLdltN7wgE", ["https://x/a.png"]), { youtube: "CPLdltN7wgE" });
  assert.deepEqual(readmeDemo(null, ["https://x/a.png"]), { images: ["https://x/a.png"] });
  assert.deepEqual(readmeDemo(undefined, ["https://x/a.png"]), { images: ["https://x/a.png"] });
  assert.equal(readmeDemo(null, []), null);
  assert.equal(readmeDemo(), null);
});
