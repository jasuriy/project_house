"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { AutoHide } from "@/components/account/auto-hide";

/**
 * Holds the "Profile saved." notice the owner sees right after Save on the Edit profile page
 * (the address then carries ?saved=1). Once it is on screen it
 * - takes focus once, so a keyboard or screen-reader user lands on the outcome (the page's name is
 *   all the route announcer reads); preventScroll keeps the page where it is, and no ring is drawn
 *   (the notice is not a control; it is where reading continues), and
 * - removes `saved` from the address without a navigation, so a reload, a bookmark or a copied
 *   link does not claim a save that did not just happen. Other query parts stay; history.state is
 *   passed on because the Next router keeps its own data there, and
 * - hides itself after a few seconds (AutoHide).
 */
export function SavedNotice({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const url = new URL(window.location.href);
    if (url.searchParams.has("saved")) {
      url.searchParams.delete("saved");
      window.history.replaceState(window.history.state, "", url);
    }
  }, []);
  return (
    <AutoHide
      ref={ref}
      tabIndex={-1}
      className="mb-[16px] max-w-[640px] outline-none"
    >
      {children}
    </AutoHide>
  );
}
