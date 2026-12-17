import type { ProjectComment } from "./api";

export type Thread = { top: ProjectComment; replies: ProjectComment[] };

/** The server's flat list (top comments newest first, each top's replies oldest first) as threads. */
export function groupThreads(items: ProjectComment[]): Thread[] {
  const threads = new Map<string, Thread>();
  for (const c of items) if (!c.parent_id) threads.set(c.id, { top: c, replies: [] });
  for (const c of items) if (c.parent_id) threads.get(c.parent_id)?.replies.push(c);
  return [...threads.values()];
}

/** Comments with text: what the page's count shows (a placeholder is not counted). */
export const countOf = (items: ProjectComment[]) => items.filter((c) => c.body !== null).length;

/**
 * The list after the server deleted `id` (it answers 204 with no body, so its rule is repeated here): a top
 * comment that has replies becomes a placeholder; any other comment goes; a placeholder left with no reply goes too.
 */
export function withoutComment(items: ProjectComment[], id: string): ProjectComment[] {
  const gone = items.find((c) => c.id === id);
  if (!gone) return items;
  let next = items.some((c) => c.parent_id === id)
    ? items.map((c) => (c.id === id ? { ...c, author: null, body: null, mentions: [], can_delete: false } : c))
    : items.filter((c) => c.id !== id);
  const top = gone.parent_id;
  if (top && !next.some((c) => c.parent_id === top)) next = next.filter((c) => !(c.id === top && c.body === null));
  return next;
}

// The server's mention rule (backend/app/projects/comments.py): @name at the start or after a character
// that cannot be part of a username, so the "@techsphere.com" of an email is none.
const MENTION = /(?<![A-Za-z0-9-])@([A-Za-z0-9][A-Za-z0-9-]{1,28}[A-Za-z0-9])(?![A-Za-z0-9])/g;

export type Piece = { text: string; username?: string };

/** The body cut at the @names that are in `mentions` (those become links); the rest stays plain text. */
export function splitMentions(body: string, mentions: string[]): Piece[] {
  const known = new Set(mentions.map((name) => name.toLowerCase()));
  const pieces: Piece[] = [];
  let last = 0;
  for (const found of body.matchAll(MENTION)) {
    if (!known.has(found[1].toLowerCase())) continue;
    if (found.index > last) pieces.push({ text: body.slice(last, found.index) });
    pieces.push({ text: found[0], username: found[1].toLowerCase() });
    last = found.index + found[0].length;
  }
  if (last < body.length) pieces.push({ text: body.slice(last) });
  return pieces;
}

/** A comment that holds only @names says nothing yet. */
export const said = (text: string) => text.replace(/(^|\s)@[a-z0-9-]+/gi, "").trim() !== "";

/** The @name being typed just before the caret (at least one letter), and where its @ is. */
export function mentionQuery(text: string, caret: number): { q: string; start: number } | null {
  const found = /(^|\s)@([a-z0-9-]{1,30})$/i.exec(text.slice(0, caret));
  return found ? { q: found[2], start: caret - found[2].length - 1 } : null;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31536000],
  ["month", 2592000],
  ["week", 604800],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];
const relative = new Intl.RelativeTimeFormat("en", { numeric: "always" });

/** "20 minutes ago", "1 day ago"; under a minute "just now". */
export function relativeTime(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  const [unit, size] = UNITS.find(([, size]) => seconds >= size) ?? ["second", 0];
  return size ? relative.format(-Math.floor(seconds / size), unit) : "just now";
}
