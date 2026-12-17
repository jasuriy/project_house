"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type CSSProperties, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { focusRing } from "@/components/page/parts";
import { api, type AppNotification } from "@/lib/api";
import { relativeTime } from "@/lib/comments";
import { Avatar } from "./avatar";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; items: AppNotification[] };

// The newest notification this tab has read (its server time, ms). Next keeps a page you left alive, so after
// browser Back its bell still holds an old count; every bell hides what is not newer than this.
let seenUpTo: number | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function markRead(newest: number) {
  seenUpTo = newest;
  for (const listener of listeners) listener();
}

const WHAT = { reply: "replied to your comment on", mention: "mentioned you on" };

/**
 * The bell in the header (comments step 3): the unread count from the page's own account read, and a
 * panel that loads the newest rows when it opens and marks them all read. Escape, a click outside or
 * tabbing out closes it. A row is a link to its comment (the project page opens its comments there).
 */
export function NotificationBell({ unread, newestUnreadAt }: { unread: number; newestUnreadAt: string | null }) {
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0); // Retry: a new number runs the read again
  const [top, setTop] = useState(60); // where the panel starts on screen, to size it to the room below
  const seen = useSyncExternalStore(subscribe, () => seenUpTo, () => null);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const bell = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  // Server time against server time: only a notification newer than what was read counts.
  const count = seen === null || (newestUnreadAt !== null && Date.parse(newestUnreadAt) > seen) ? unread : 0;

  useEffect(() => {
    if (!open) return;
    let live = true;
    api.notifications().then(
      ({ items }) => {
        if (!live) return;
        setLoad({ status: "ready", items });
        if (items.length) markRead(Date.parse(items[0].created_at)); // the list is newest first
        api.readNotifications().catch(() => {}); // the rows keep their dots until the panel is closed
        // Focus the first row, as a keyboard person expects after opening (nothing to focus when empty).
        requestAnimationFrame(() => box.current?.querySelector<HTMLElement>("a")?.focus());
      },
      () => live && setLoad({ status: "error" }),
    );
    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    // On the document, so it works whatever has the focus (nothing, while the list loads).
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      bell.current?.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      live = false;
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, attempt]);

  function toggle() {
    if (!open) {
      setLoad({ status: "loading" });
      // The same 8px under the bell on every page (a phone's fixed panel has no parent to follow it).
      setTop(bell.current!.getBoundingClientRect().bottom + 8);
    }
    setOpen(!open);
  }

  return (
    <div
      ref={box}
      className="relative"
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={bell}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
        onClick={toggle}
        // The ::after adds a 2px margin all round: 44px to touch.
        className={`relative inline-flex h-[40px] w-[40px] items-center justify-center rounded-full text-on-band after:absolute after:-inset-[2px] after:content-[''] hover:bg-on-band/12 aria-expanded:bg-on-band/12 wide:h-[44px] wide:w-[44px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-action`}
      >
        <Bell size={20} strokeWidth={2} aria-hidden="true" />
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-[3px] right-[1px] h-[18px] min-w-[18px] rounded-full bg-action px-[5px] text-center text-[12px] leading-[18px] font-bold text-primary-ink shadow-[0_0_0_2px_var(--color-band)]"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>
      <div
        id={id}
        role="region"
        aria-labelledby={`${id}-title`}
        hidden={!open}
        style={{ "--bell-top": `${top}px` } as CSSProperties}
        tabIndex={-1} // a click on its text keeps the focus inside, so it does not count as leaving
        className="absolute top-[calc(100%+8px)] right-0 z-40 flex max-h-[calc(100dvh-var(--bell-top)-16px)] w-[min(380px,calc(100vw-32px))] flex-col rounded-[12px] border border-line bg-card p-[8px] text-ink shadow-popover max-sm:fixed max-sm:inset-x-[16px] max-sm:top-[var(--bell-top)] max-sm:w-auto"
      >
        <h2 id={`${id}-title`} className="mx-[8px] mt-[4px] mb-[6px] text-h font-semibold">Notifications</h2>
        {load.status === "loading" && (
          <p role="status" className="my-[24px] text-center text-body text-muted">
            Loading...
          </p>
        )}
        {load.status === "error" && (
          <div className="my-[24px] flex flex-col items-center gap-[12px]">
            <p role="alert" className="text-body text-muted">
              Could not load notifications.
            </p>
            <button
              type="button"
              onClick={() => {
                setLoad({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
              className={`tap relative inline-flex h-[36px] items-center rounded-full border border-line bg-card px-[16px] text-cap font-semibold text-ink hover:bg-page ${focusRing}`}
            >
              Retry
            </button>
          </div>
        )}
        {load.status === "ready" &&
          (load.items.length === 0 ? (
            <p className="my-[24px] text-center text-body text-muted">No notifications yet</p>
          ) : (
            <ul className="m-0 min-h-0 list-none overflow-y-auto overscroll-contain p-0">
              {load.items.map((n) => {
                const href = `/projects/${n.project.slug}#comment-${n.comment_id}`;
                return (
                  <li key={n.id}>
                    <Link
                      href={href}
                      onClick={(event) => {
                        setOpen(false);
                        if (pathname !== `/projects/${n.project.slug}`) return; // another page: it opens at the comment
                        // Same page: a Link only pushes the new hash, and that fires no `hashchange`, which is
                        // what the comments panel listens for. Push it by hand (once) and fire the event ourselves.
                        event.preventDefault();
                        if (location.hash !== `#comment-${n.comment_id}`) history.pushState(null, "", href);
                        dispatchEvent(new HashChangeEvent("hashchange"));
                      }}
                      className={`flex min-h-[44px] gap-[10px] rounded-[8px] px-[8px] py-[10px] text-body leading-[20px] text-ink-2 hover:bg-page ${focusRing}`}
                    >
                      <Avatar name={n.actor.display_name} src={n.actor.avatar_url} size={40} />
                      <div className="min-w-0 flex-1">
                        <b className="font-semibold text-ink">{n.actor.display_name}</b> {WHAT[n.kind]}{" "}
                        <b className="font-semibold text-ink">{n.project.name ?? n.project.slug}</b>
                        <q className="mt-[2px] block truncate text-muted [quotes:none]">{n.preview}</q>
                        <time dateTime={n.created_at} className="mt-[2px] block text-cap leading-[20px] text-muted">
                          {relativeTime(n.created_at)}
                        </time>
                      </div>
                      {!n.read && (
                        <>
                          <span aria-hidden="true" className="h-[8px] w-[8px] shrink-0 self-center rounded-full bg-primary" />
                          <span className="sr-only">Unread</span>
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ))}
      </div>
    </div>
  );
}
