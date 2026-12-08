// Run with `npm test` (Node's own test runner; Node strips the types from profile-fill.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fillFields } from "./profile-fill.ts";

const suggestions = {
  display_name: "Sample Person",
  bio: null,
  company: "Freelance",
  location: null,
  public_email: "me@example.com",
  avatar_url: "https://avatars.githubusercontent.com/u/1",
};
const current = { name: "Old Name", bio: "My bio", company: "Freelance", location: "", email: "" };

test("fillFields: server names become box ids; null, unchanged and the photo are skipped", () => {
  assert.deepEqual(fillFields(suggestions, current), { name: "Sample Person", email: "me@example.com" });
});

test("fillFields: filling the same account twice changes nothing the second time", () => {
  const once = { ...current, ...fillFields(suggestions, current) };
  assert.deepEqual(fillFields(suggestions, once), {});
});
