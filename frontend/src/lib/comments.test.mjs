// Run with `npm test` (Node's own test runner; Node strips the types from comments.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { countOf, groupThreads, mentionQuery, relativeTime, said, splitMentions, withoutComment } from "./comments.ts";

const c = (id, parent_id = null, body = "text") => ({ id, parent_id, author: { username: id }, body, mentions: [], created_at: "", can_delete: true });

test("groupThreads keeps the server's order and puts replies under their top comment", () => {
  const threads = groupThreads([c("b"), c("b1", "b"), c("b2", "b"), c("a")]);
  assert.deepEqual(threads.map((t) => [t.top.id, t.replies.map((r) => r.id)]), [["b", ["b1", "b2"]], ["a", []]]);
});

test("withoutComment: a top with replies becomes a placeholder, others go", () => {
  const items = [c("a"), c("a1", "a"), c("b")];
  const marked = withoutComment(items, "a");
  assert.equal(marked[0].body, null);
  assert.equal(marked[0].author, null);
  assert.equal(marked.length, 3);
  assert.deepEqual(withoutComment(items, "b").map((x) => x.id), ["a", "a1"]);
  assert.deepEqual(withoutComment(items, "a1").map((x) => x.id), ["a", "b"]);
});

test("withoutComment: the last reply under a placeholder takes the placeholder with it", () => {
  const items = [c("a", null, null), c("a1", "a"), c("a2", "a")];
  assert.deepEqual(withoutComment(items, "a1").map((x) => x.id), ["a", "a2"]);
  assert.deepEqual(withoutComment(withoutComment(items, "a1"), "a2"), []);
});

test("countOf skips placeholders", () => {
  assert.equal(countOf([c("a", null, null), c("a1", "a"), c("b")]), 2);
});

test("splitMentions links only names the server stored, and not an email", () => {
  const pieces = splitMentions("@Sardor hi @nobody, mail bek@techsphere.com or @ab-cd.", ["sardor", "ab-cd"]);
  assert.deepEqual(pieces, [
    { text: "@Sardor", username: "sardor" },
    { text: " hi @nobody, mail bek@techsphere.com or " },
    { text: "@ab-cd", username: "ab-cd" },
    { text: "." },
  ]);
  assert.deepEqual(splitMentions("plain", []), [{ text: "plain" }]);
});

test("said: only @names is not a comment", () => {
  assert.equal(said("@sardor "), false);
  assert.equal(said("@sardor hi"), true);
  assert.equal(said("   "), false);
});

test("mentionQuery reads the @name before the caret", () => {
  assert.deepEqual(mentionQuery("hi @sa", 6), { q: "sa", start: 3 });
  assert.equal(mentionQuery("hi @", 4), null);
  assert.equal(mentionQuery("mail a@sa", 9), null);
  assert.equal(mentionQuery("hi @sa there", 12), null);
});

test("relativeTime", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const ago = (seconds) => relativeTime(new Date(now - seconds * 1000).toISOString(), now);
  assert.equal(ago(10), "just now");
  assert.equal(ago(20 * 60), "20 minutes ago");
  assert.equal(ago(3600), "1 hour ago");
  assert.equal(ago(86400 * 4), "4 days ago");
  assert.equal(ago(86400 * 14), "2 weeks ago");
});
