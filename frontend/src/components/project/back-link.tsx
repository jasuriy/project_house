"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { MouseEvent } from "react";

// The Navigation API is not in TypeScript's DOM types yet; only the part used here is declared.
type NavigationLike = {
  currentEntry: { index: number } | null;
  entries(): { key: string; url: string | null }[];
  traverseTo(key: string): unknown;
};

// The pages Back may return to: the feed, a project, a profile. Named, not excluded, so a page added
// later (settings, an edit page) is never a Back target by accident; the upload, login and sign-up
// pages are steps of a task, not something to read.
const isReadingPage = (path: string) => path === "/" || /^\/(projects|u)\/[^/]+$/.test(path);

// What this tab knows about a profile rename (author details Part C), in sessionStorage as JSON:
// `current` is the profile's address now, `old` the addresses it was renamed away from. Storage can
// throw (private windows, blocked site data): then nothing is remembered or read, and Back may land
// on the forward once. An older shape (a bare array) or anything unreadable counts as nothing.
const RENAMES = "ph_old_profile_paths";
type Renames = { current: string; old: string[] };

function readRenames(): Renames {
  try {
    const stored = JSON.parse(sessionStorage.getItem(RENAMES) ?? "null");
    if (stored && typeof stored.current === "string" && Array.isArray(stored.old)) {
      return { current: stored.current, old: stored.old.filter((p: unknown) => typeof p === "string") };
    }
  } catch {}
  return { current: "", old: [] };
}

/**
 * Called by the Edit profile form after a rename, before it moves to the new address. The new
 * address leaves the list: after A -> B -> A, A is the live profile again and a fine Back target.
 */
export function rememberRename(oldPath: string, newPath: string) {
  try {
    const old = readRenames().old.filter((p) => p !== newPath && p !== oldPath);
    sessionStorage.setItem(RENAMES, JSON.stringify({ current: newPath, old: [...old, oldPath] }));
  } catch {}
}

/**
 * The history entry before this one in the tab when it is a page to read, else null. Entries of the
 * page already on screen are passed over (the same address with another query: a profile after Save
 * is /u/x?saved=1, with the earlier /u/x behind it), so Back never lands on the page you are on.
 * So are the old addresses of a renamed profile, but only while the page on screen is that profile
 * (they would only forward straight back here, and history entries cannot be rewritten, so the tab
 * remembers those addresses). From any other page, such as a project, an old address is an ordinary
 * Back target: it forwards to the live profile, which is where the reader was.
 * entries() lists only this site's pages, so another site never counts.
 */
function readingEntryBefore(nav: NavigationLike): string | null {
  const entries = nav.entries();
  const pathOf = (i: number) => (entries[i]?.url ? new URL(entries[i].url as string).pathname : null);
  const renames = readRenames();
  const old = window.location.pathname === renames.current ? renames.old : [];
  let index = (nav.currentEntry?.index ?? 0) - 1;
  while (index >= 0 && (pathOf(index) === window.location.pathname || old.includes(pathOf(index) ?? ""))) index--;
  const path = index >= 0 ? pathOf(index) : null;
  return path !== null && isReadingPage(path) ? entries[index].key : null;
}

// How Back looks. "page": a text link in its own row above the content. "cover": a white pill on
// the profile cover's top-left corner (the parent card is `relative`), legible on any banner, with
// its own white and indigo focus ring. "cover-plain": the same pill on a card with no banner, solid
// white with a hairline ring. Both pills are not shown on a phone (they would cover the photo; the
// browser's own back and the logo do the job). The tap area is 44px: the 36px pill plus an invisible
// `after` frame. focus-visible:outline-solid is needed: outline-none sets the outline style variable
// to none, which focus-visible:outline-2 alone would reuse, leaving no ring.
const pill =
  "absolute left-[16px] top-[16px] z-10 flex h-[36px] w-fit items-center gap-[6px] rounded-full pl-[10px] pr-[14px] text-body font-medium text-ink outline-none transition-colors " +
  "after:absolute after:inset-[-4px] after:content-[''] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-solid focus-visible:outline-white " +
  "focus-visible:shadow-[0_0_0_4px_var(--color-primary)] max-sm:hidden";
const BACK_LOOK = {
  page:
    "tap relative mb-[calc(var(--gs)-4px)] -mt-[4px] flex h-[32px] w-fit items-center gap-[6px] rounded-[8px] text-body font-medium text-muted outline-none transition-colors hover:text-ink " +
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary",
  cover: `${pill} bg-white/92 shadow-[0_1px_2px_rgb(23_22_47/0.12),0_0_0_1px_rgb(23_22_47/0.06)] backdrop-blur-[6px] hover:bg-white`,
  "cover-plain": `${pill} bg-card shadow-[0_0_0_1px_var(--color-line)]`,
} as const;

/**
 * "Back" above a project or a profile (Bek, 2026-11-27, D33; extended to profiles the same day).
 * The logo already goes home, so Back does what the logo cannot: it returns to the page the reader
 * came from (the feed with its category, search and scroll; a project; a profile). In every other
 * case (a shared link opened fresh, the upload page after Render, the login page, a browser without
 * the Navigation API) it is a plain link to the feed, or to `fallback` (the Edit profile page: your
 * own profile).
 */
export function BackLink({ fallback = "/", variant = "page" }: { fallback?: string; variant?: keyof typeof BACK_LOOK }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    // Ctrl/Cmd/Shift-click and middle-click keep their own meaning (open in a new tab or window).
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const nav = (window as { navigation?: NavigationLike }).navigation;
    const target = nav && readingEntryBefore(nav);
    if (!nav || !target) return;
    e.preventDefault();
    // Going to that exact entry, not "one step back": a double-click then lands there twice instead
    // of stepping past it.
    nav.traverseTo(target);
  };
  return (
    <Link
      href={fallback}
      onClick={onClick}
      className={BACK_LOOK[variant]}
    >
      <ArrowLeft strokeWidth={2} aria-hidden="true" className="size-[1em]" />
      Back
    </Link>
  );
}
