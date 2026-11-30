"use client";

import { type ComponentProps, useEffect, useState } from "react";

// How long a success notice stays on screen, and how long its fade takes.
const VISIBLE_MS = 4000;
const FADE_MS = 300;

/**
 * A <div> that removes itself VISIBLE_MS after it appears: a short fade, then it leaves the layout
 * (no empty gap). With prefers-reduced-motion it is removed without the fade. The one place every
 * success notice (the `ok` GitHubNotice) is wrapped in; error notices are not. role="status" lives
 * on the notice inside, so a screen reader still hears it when it appears.
 */
export function AutoHide({ className = "", ...props }: ComponentProps<"div">) {
  const [phase, setPhase] = useState<"shown" | "fading" | "gone">("shown");
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let removeTimer: number | undefined;
    const fadeTimer = window.setTimeout(() => {
      if (reduce) {
        setPhase("gone");
        return;
      }
      setPhase("fading");
      removeTimer = window.setTimeout(() => setPhase("gone"), FADE_MS);
    }, VISIBLE_MS);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(removeTimer);
    };
  }, []);
  if (phase === "gone") return null;
  return (
    <div
      {...props}
      className={`${className} transition-opacity duration-300 motion-reduce:transition-none ${phase === "fading" ? "opacity-0" : ""}`}
    />
  );
}
