"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";

/**
 * Logging out: the request, then a full load of "/", which is the landing once the cookie is gone
 * (Bek, 2026-12-07: staying on your own profile as a visitor was awkward). `leaving` is true from
 * the click on; a second click does nothing.
 */
export function useLogOut() {
  const [leaving, setLeaving] = useState(false);
  const logOut = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await api.logOut();
    } catch {
      // Not logged out (no answer): "/" then shows the feed, still logged in, which is the truth.
    }
    // A full load on purpose: router.push would keep the client cache of pages drawn as logged in.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  };
  return { leaving, logOut };
}

/** Log out as a quiet text action: beside Edit profile on your own profile, where the header has no account menu. */
export function LogOutButton() {
  const { leaving, logOut } = useLogOut();
  return (
    <button
      type="button"
      onClick={logOut}
      aria-disabled={leaving || undefined}
      className="tap relative inline-flex h-[40px] items-center gap-[6px] rounded-[8px] px-[8px] text-cap font-semibold text-muted outline-none transition-colors hover:bg-card hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary aria-disabled:cursor-default aria-disabled:opacity-70"
    >
      <LogOut size={16} strokeWidth={2} aria-hidden="true" />
      Log out
    </button>
  );
}
