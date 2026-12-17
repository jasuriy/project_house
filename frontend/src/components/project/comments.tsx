"use client";

import { ChevronRight, MessageSquare, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { pageButton, shown } from "@/components/feed/card-actions";
import { card, focusRing } from "@/components/page/parts";
import { ApiError, api, type Owner, type ProjectComment } from "@/lib/api";
import { countOf, groupThreads, withoutComment } from "@/lib/comments";
import { withNext } from "@/lib/next-path";
import { Composer } from "./comment-composer";
import { ThreadView } from "./comment-thread";

// Comments on the project page (docs/specs/2026-12-17-comments.md). The panel takes the story card's place
// in the media column; the opener sits beside Like and Save (and on a phone in a row above the story).
// One small provider holds what the opener and the panel share.

type Shared = {
  slug: string;
  owner: string; // the project owner's username
  me: Owner | null; // null: a visitor
  open: boolean;
  count: number;
  setCount: (count: number) => void;
  linked: string; // a comment the page address points to (#comment-<id>), until a button is pressed
  toggle: (opener: HTMLElement) => void;
  close: () => void;
};

const Context = createContext<Shared | null>(null);

function useComments() {
  const shared = useContext(Context);
  if (!shared) throw new Error("Comments parts need a CommentsProvider");
  return shared;
}

// The address hash is only known in the browser: the server render sees "", so the panel opens right
// after hydration instead of making the two renders differ.
const noSubscribe = () => () => {};
const hashedComment = () => /^#comment-([0-9a-f-]{36})$/i.exec(location.hash)?.[1] ?? "";

export function CommentsProvider({
  slug,
  owner,
  count: initial,
  me,
  children,
}: {
  slug: string;
  owner: string;
  count: number;
  me: Owner | null;
  children: ReactNode;
}) {
  const [count, setCount] = useState(initial);
  const [chosen, setChosen] = useState<boolean | null>(null); // null: nothing pressed yet, the address decides
  const hashed = useSyncExternalStore(noSubscribe, hashedComment, () => "");
  const [link, setLink] = useState(""); // a #comment link followed on this page (the bell's)
  const linked = link || hashed;
  const open = chosen ?? linked !== "";
  const last = useRef<HTMLElement | null>(null); // the opener pressed: focus goes back to it

  // A link to a comment of this same page only changes the hash (`hashchange`; the bell fires it by hand,
  // as pushState does not): open the panel at it, whatever was pressed before (an open panel jumps itself).
  useEffect(() => {
    const follow = () => {
      const id = hashedComment();
      if (!id) return;
      setChosen(null);
      setLink(id);
    };
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);

  const shared: Shared = {
    slug,
    owner,
    me,
    open,
    count,
    setCount,
    linked: chosen === null ? linked : "",
    toggle: (opener) => {
      last.current = opener;
      setChosen(!open);
    },
    close: () => {
      setChosen(false);
      // Opened by an address: no button was pressed, so the visible one gets the focus.
      const visible = [...document.querySelectorAll<HTMLElement>("[data-comments-opener]")].find((el) => el.offsetParent);
      (last.current ?? visible)?.focus();
    },
  };
  return <Context value={shared}>{children}</Context>;
}

/** "Comments N" beside Like and Save; `row`: the phone's full-width row above the story. Pressed while open. */
export function CommentsOpener({ row = false }: { row?: boolean }) {
  const { open, count, toggle } = useComments();
  const look = row
    ? `tap relative flex h-[48px] w-full items-center gap-[10px] rounded-[16px] border border-line bg-card px-[16px] text-body font-semibold text-ink hover:bg-page sm:hidden ${focusRing}`
    : `${pageButton} max-sm:hidden`;
  return (
    <button
      type="button"
      data-comments-opener
      aria-expanded={open}
      aria-controls={open ? "comments-panel" : undefined}
      aria-label={`Comments, ${count}`}
      onClick={(event) => toggle(event.currentTarget)}
      className={`group/opener ${look} aria-expanded:border-primary aria-expanded:bg-primary aria-expanded:text-card aria-expanded:hover:bg-primary`}
    >
      <MessageSquare size={18} strokeWidth={1.8} aria-hidden="true" />
      Comments
      <span aria-hidden="true" className="font-medium tabular-nums text-muted group-aria-expanded/opener:text-on-band-muted">
        {shown(count)}
      </span>
      {row && <ChevronRight size={20} strokeWidth={2} aria-hidden="true" className="ml-auto" />}
    </button>
  );
}

/** The story while comments are closed, the comments panel while open. `story` is a server component, passed through. */
export function StoryOrComments({ story }: { story: ReactNode }) {
  return useComments().open ? <CommentsPanel /> : story;
}

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; items: ProjectComment[] };

const calm = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** Brings a comment into view and flashes it, so the eye finds it; `link`: the page address pointed to it. */
function reveal(id: string, link = false) {
  const element = document.getElementById(`comment-${id}`);
  if (!element) return;
  element.scrollIntoView({ block: link ? "center" : "nearest", behavior: link ? calm() : "auto" });
  element.animate(
    [
      { backgroundColor: "var(--color-row)", boxShadow: "0 0 0 8px var(--color-row)", offset: 0.6 },
      { backgroundColor: "transparent", boxShadow: "0 0 0 8px transparent" },
    ],
    1600,
  );
  if (link) document.getElementById(`reply-${id}`)?.focus({ preventScroll: true });
}

/** The open threads with `target`'s thread added. A new Set always, so the panel renders and its `after` step runs. */
const unfold = (target: ProjectComment) => (threads: ReadonlySet<string>) => {
  const next = new Set(threads);
  if (target.parent_id) next.add(target.parent_id);
  return next;
};

function CommentsPanel() {
  const { slug, owner, me, count, setCount, linked, close } = useComments();
  const pathname = usePathname();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0); // Retry: a new number runs the read again
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set()); // threads with their replies shown
  const [replying, setReplying] = useState<ProjectComment | null>(null); // the comment whose reply box is open
  const [pending, setPending] = useState<{ id: string; opener: HTMLElement } | null>(null); // asking to delete
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const jump = useRef(linked);
  const heading = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLElement>(null);
  // What to do once the next render is on screen (scroll, flash, focus), set where the change is made.
  const after = useRef<(() => void) | null>(null);
  useEffect(() => {
    after.current?.();
    after.current = null;
  });

  // Opened by a press: focus the heading (an address that points to a comment goes there instead).
  useEffect(() => {
    if (!jump.current) heading.current?.focus({ preventScroll: true });
  }, []);

  // The list is read when the panel opens, not with the page.
  useEffect(() => {
    let live = true;
    api.comments(slug).then(
      ({ items }) => {
        if (!live) return;
        // Nothing to point at (a press, a missing comment, Retry): keep the focus on the panel, and on
        // the first read bring the panel up when its top sits low (the page was too short to scroll before).
        const target = items.find((c) => c.id === jump.current);
        if (target) {
          setExpanded(unfold(target));
          after.current = () => reveal(target.id, true);
        } else {
          after.current = () => {
            if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
            if (attempt === 0 && panel.current!.getBoundingClientRect().top > innerHeight * 0.6) {
              panel.current!.scrollIntoView({ block: "start", behavior: calm() });
            }
          };
        }
        jump.current = "";
        setCount(countOf(items));
        setLoad({ status: "ready", items });
      },
      () => live && setLoad({ status: "error" }),
    );
    return () => {
      live = false;
    };
  }, [slug, attempt, setCount]);

  // A link to another comment of this page, followed while the panel is open (the bell): jump in place, so
  // drafts and open threads stay. A comment posted after the list was read is not in it: read the list again.
  useEffect(() => {
    const follow = () => {
      const id = hashedComment();
      if (!id) return;
      const point = (items: ProjectComment[]) => {
        const target = items.find((c) => c.id === id);
        if (!target) return false;
        setExpanded(unfold(target));
        after.current = () => reveal(target.id, true);
        return true;
      };
      if (load.status === "ready" && point(load.items)) return;
      api.comments(slug).then(
        ({ items }) => {
          setLoad({ status: "ready", items });
          setCount(countOf(items));
          point(items);
        },
        () => {},
      );
    };
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, [slug, load, setCount]);

  const items = load.status === "ready" ? load.items : [];
  const reload = () => {
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  };
  const change = (next: ProjectComment[]) => {
    setLoad({ status: "ready", items: next });
    setCount(countOf(next));
  };
  const toggle = (id: string) =>
    setExpanded((threads) => {
      const next = new Set(threads);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // Throws when the post fails: the box keeps its text and says why.
  async function post(body: string, parentId: string | null) {
    const made = await api.addComment(slug, body, parentId);
    if (load.status !== "ready") return reload(); // the list is not here yet: read it, the new one comes with it
    after.current = () => {
      reveal(made.id);
      document.getElementById(`reply-${made.id}`)?.focus({ preventScroll: true }); // the box is gone or folded
    };
    change(parentId ? [...items, made] : [made, ...items]);
    if (parentId) {
      setExpanded(new Set(expanded).add(parentId));
      setReplying(null);
    }
  }

  async function remove() {
    const { id } = pending!;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteComment(id);
      // Focus the next comment's Reply (or the one before, or the thread's), not the far-away box.
      const gone = items.find((c) => c.id === id)!;
      const siblings = items.filter((c) => c.parent_id === gone.parent_id);
      const at = siblings.indexOf(gone);
      const near = [siblings[at + 1]?.id, siblings[at - 1]?.id, gone.parent_id];
      after.current = () => (near.map((n) => document.getElementById(`reply-${n}`)).find(Boolean) ?? heading.current)?.focus();
      change(withoutComment(items, id));
      setPending(null);
    } catch (failure) {
      setDeleteError(failure instanceof ApiError ? failure.message : "Could not delete the comment. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  const replyBox = (c: ProjectComment) =>
    me &&
    replying?.id === c.id && (
      <Composer
        key={c.id}
        me={me}
        reply
        // A reply to a reply starts with the @name, as on YouTube.
        initial={c.parent_id && c.author && c.author.username !== me.username ? `@${c.author.username} ` : ""}
        onSubmit={(body) => post(body, c.parent_id ?? c.id)}
        onCancel={() => {
          setReplying(null);
          after.current = () => document.getElementById(`reply-${c.id}`)?.focus();
        }}
      />
    );

  const note = "my-[24px] text-center text-body text-muted";
  return (
    <section ref={panel} id="comments-panel" aria-labelledby="comments-heading" className={`${card} flex scroll-mt-[68px] flex-col desk:flex-auto`}>
      <header className="flex items-center justify-between gap-[12px] pt-[12px] pr-[12px] pb-[4px] pl-pi max-sm:pl-[16px]">
        <h2 ref={heading} id="comments-heading" tabIndex={-1} className="text-h font-semibold outline-none">
          {count === 0 ? "Comments" : `${count} ${count === 1 ? "Comment" : "Comments"}`}
        </h2>
        <button
          type="button"
          aria-label="Close comments"
          onClick={close}
          className={`inline-flex h-[40px] w-[40px] items-center justify-center rounded-full text-ink hover:bg-page max-sm:h-[44px] max-sm:w-[44px] ${focusRing}`}
        >
          <X size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      <div className="px-pi pt-[12px] pb-[8px] max-sm:px-[16px] max-sm:py-[8px]">
        {me ? (
          <Composer me={me} onSubmit={(body) => post(body, null)} />
        ) : (
          <Link
            href={withNext("/login", pathname)}
            className={`inline-flex h-[40px] items-center max-sm:h-[44px] rounded-full border border-line bg-card px-[16px] text-cap font-semibold text-ink hover:bg-page ${focusRing}`}
          >
            Log in to comment
          </Link>
        )}
      </div>
      <div className="min-h-0 flex-1 px-pi pt-[8px] pb-[16px] max-sm:px-[16px] max-sm:pt-[4px] max-sm:pb-[12px]">
        {load.status === "loading" && (
          <p role="status" className={note}>
            Loading comments...
          </p>
        )}
        {load.status === "error" && (
          <div className="my-[24px] flex flex-col items-center gap-[12px]">
            <p role="alert" className="text-body text-muted">
              Could not load the comments.
            </p>
            <button
              type="button"
              onClick={reload}
              className={`tap relative inline-flex h-[36px] items-center rounded-full border border-line bg-card px-[16px] text-cap font-semibold text-ink hover:bg-page ${focusRing}`}
            >
              Retry
            </button>
          </div>
        )}
        {load.status === "ready" &&
          (items.length === 0 ? (
            <p className={note}>No comments yet</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {groupThreads(items).map((thread) => (
                <ThreadView
                  key={thread.top.id}
                  thread={thread}
                  owner={owner}
                  open={expanded.has(thread.top.id)}
                  onToggle={() => toggle(thread.top.id)}
                  onReply={setReplying}
                  // A visitor's Reply goes to Log in and comes back to that comment (the address opens the panel there).
                  loginHref={me ? null : (c) => withNext("/login", `${pathname}#comment-${c.id}`)}
                  onDelete={(id, opener) => setPending({ id, opener })}
                  replyBox={replyBox}
                />
              ))}
            </ul>
          ))}
      </div>
      {pending && (
        <ConfirmDialog
          title="Delete comment?"
          text="This cannot be undone."
          confirmLabel="Delete"
          busy={deleting}
          error={deleteError}
          opener={pending.opener}
          onConfirm={remove}
          onCancel={() => {
            setPending(null);
            setDeleteError(null);
          }}
        />
      )}
    </section>
  );
}
