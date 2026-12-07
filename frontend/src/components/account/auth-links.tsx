"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { headerPrimaryButton } from "@/components/page/parts";
import { withNext } from "@/lib/next-path";

const quietButton =
  "inline-flex h-[40px] items-center rounded-[8px] px-[14px] text-[13px] font-semibold text-on-band outline-none transition-colors hover:bg-on-band/10 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-action max-sm:h-[44px]";

/**
 * Log in and Sign up for a visitor; both bring them back to this page afterwards (?next=). The
 * ?github= notice is left out: after logging in, a notice that says "log in" would show again.
 */
export function AuthLinks() {
  const query = new URLSearchParams(useSearchParams());
  query.delete("github");
  const here = `${usePathname()}${query.size ? `?${query}` : ""}`;
  return (
    <>
      <Link href={withNext("/login", here)} className={quietButton}>
        Log in
      </Link>
      <Link href={withNext("/signup", here)} className={headerPrimaryButton}>
        Sign up
      </Link>
    </>
  );
}
