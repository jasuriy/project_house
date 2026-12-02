import { Plus } from "lucide-react";
import Link from "next/link";
import { headerAddButton, headerPrimaryButton } from "@/components/page/parts";
import { getAccount } from "@/lib/server-api";
import { AccountMenu } from "./account-menu";

const quietButton =
  "inline-flex h-[40px] items-center rounded-[8px] px-[14px] text-[13px] font-semibold text-on-band outline-none transition-colors hover:bg-on-band/10 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-action max-sm:h-[44px]";

/**
 * The right end of the header (accounts step 2): Log in and Sign up for a visitor; Add project and
 * the account menu for a logged-in person. Reads the request, so callers put it inside <Suspense>;
 * nothing is drawn while it waits, and nothing when the API could not say who it is (a logged-in
 * person must never be shown "Log in"). `showAdd={false}` leaves out Add project (the admin page);
 * `showMenu={false}` leaves out the account menu (your own profile: its photo repeats the page's and
 * its Log out sits beside Edit profile there), so Add project moves to the right edge.
 */
export async function AccountNav({ showAdd = true, showMenu = true }: { showAdd?: boolean; showMenu?: boolean } = {}) {
  const account = await getAccount();
  if (account.state === "unknown") return null;
  return (
    <nav aria-label="Account" className="flex items-center gap-[12px]">
      {account.state === "out" ? (
        <>
          <Link href="/login" className={quietButton}>
            Log in
          </Link>
          <Link href="/signup" className={headerPrimaryButton}>
            Sign up
          </Link>
        </>
      ) : (
        <>
          {showAdd && (
            // Icon only on phones: the name stays for screen readers (aria-label and the hidden text).
            <Link href="/new" aria-label="Add project" className={headerAddButton}>
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" className="max-sm:size-[18px]" />
              <span className="max-sm:sr-only">Add project</span>
            </Link>
          )}
          {showMenu && <AccountMenu name={account.me.display_name} username={account.me.username} avatarUrl={account.me.avatar_url} />}
        </>
      )}
    </nav>
  );
}
