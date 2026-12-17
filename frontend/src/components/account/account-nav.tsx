import { Plus } from "lucide-react";
import Link from "next/link";
import { headerAddButton } from "@/components/page/parts";
import { getAccount } from "@/lib/server-api";
import { AccountMenu } from "./account-menu";
import { AuthLinks } from "./auth-links";
import { NotificationBell } from "./notification-bell";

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
        <AuthLinks />
      ) : (
        <>
          {showAdd && (
            // Icon only on phones: the name stays for screen readers (aria-label and the hidden text).
            <Link href="/new" aria-label="Add project" className={headerAddButton}>
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" className="max-sm:size-[18px]" />
              <span className="max-sm:sr-only">Add project</span>
            </Link>
          )}
          <NotificationBell unread={account.me.unread_notifications} newestUnreadAt={account.me.newest_unread_at} />
          {showMenu && <AccountMenu name={account.me.display_name} username={account.me.username} avatarUrl={account.me.avatar_url} />}
        </>
      )}
    </nav>
  );
}
