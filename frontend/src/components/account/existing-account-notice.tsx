"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { AutoHide } from "@/components/account/auto-hide";
import { GitHubNotice } from "@/components/account/github-parts";

// Shown under the site header when "Continue with GitHub" on the sign-up page found an account that
// already existed (the API adds ?github=existing to the page it returns to). Both headers render it.
// Like SavedNotice, it takes focus once (no scroll) and takes the code out of the address, so a
// reload or a copied link does not repeat it. The text is not in MESSAGES (github.ts): the login and
// profile pages show those codes themselves, this one is shown here only. It hides itself after a
// few seconds (AutoHide).

function Notice() {
  const flagged = useSearchParams().get("github") === "existing";
  // Kept once seen: removing the code from the address must not remove the notice.
  const [shown, setShown] = useState(false);
  if (flagged && !shown) setShown(true);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown) return;
    ref.current?.focus({ preventScroll: true });
    const url = new URL(window.location.href);
    if (url.searchParams.get("github") === "existing") {
      url.searchParams.delete("github");
      window.history.replaceState(window.history.state, "", url);
    }
  }, [shown]);
  if (!shown) return null;
  return (
    <AutoHide className="mx-auto max-w-[1920px] px-[16px] pt-[16px] sm:px-[48px]">
      <div ref={ref} tabIndex={-1} className="max-w-[640px] outline-none">
        <GitHubNotice text="You already have an account. You are logged in." ok />
      </div>
    </AutoHide>
  );
}

// useSearchParams needs a Suspense boundary so the rest of a prerendered page is not held back.
export function ExistingAccountNotice() {
  return (
    <Suspense fallback={null}>
      <Notice />
    </Suspense>
  );
}
