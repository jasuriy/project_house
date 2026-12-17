"use client";

import { ChevronDown, EllipsisVertical, Trash2 } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/account/avatar";
import { focusRing } from "@/components/page/parts";
import type { ProjectComment } from "@/lib/api";
import { relativeTime, splitMentions, type Thread } from "@/lib/comments";

const nameLink = "underline-offset-[3px] hover:underline";
const chip = `tap relative inline-flex items-center rounded-full ${focusRing}`;

const replyLook = `${chip} h-[32px] px-[12px] text-cap leading-[20px] font-semibold text-ink hover:bg-page`;

type Actions = {
  owner: string; // the project owner's username: their comments carry the Author label
  onReply: (comment: ProjectComment) => void;
  // A visitor's Reply is a link to Log in that comes back to this comment; a reader's is a button.
  loginHref: ((comment: ProjectComment) => string) | null;
  onDelete: (id: string, opener: HTMLElement) => void;
  // The reply box when it is open under this comment, else nothing.
  replyBox: (comment: ProjectComment) => ReactNode;
};

/** The three dots on a comment the reader may delete: a one-item menu, then the panel's dialog asks. */
function CommentMenu({ onDelete }: { onDelete: (opener: HTMLElement) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const dots = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  return (
    <div
      ref={box}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        setOpen(false);
        dots.current?.focus();
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      // Hidden until the comment is hovered or the menu is used, where a pointer can hover at all.
      className="absolute -top-[8px] -right-[8px] pointer-coarse:-top-[12px] pointer-coarse:-right-[12px] [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/c:opacity-100 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:hover)]:has-aria-expanded:opacity-100"
    >
      <button
        ref={dots}
        type="button"
        aria-expanded={open}
        aria-label="More actions for this comment"
        onClick={() => setOpen(!open)}
        className={`relative inline-flex h-[36px] w-[36px] items-center justify-center rounded-full text-ink hover:bg-page aria-expanded:bg-page pointer-coarse:h-[44px] pointer-coarse:w-[44px] ${focusRing}`}
      >
        <EllipsisVertical size={20} strokeWidth={2} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute top-[calc(100%+4px)] right-0 z-30 min-w-[160px] rounded-[12px] border border-line bg-card p-[6px] shadow-popover">
          <button
            type="button"
            autoFocus
            onClick={() => {
              setOpen(false);
              onDelete(dots.current!);
            }}
            className={`flex h-[40px] w-full items-center gap-[10px] rounded-[8px] px-[10px] text-left text-body text-ink hover:bg-page ${focusRing}`}
          >
            <Trash2 size={18} strokeWidth={1.8} aria-hidden="true" />
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

function CommentView({ c, owner, onReply, loginHref, onDelete, className }: { c: ProjectComment; className: string } & Omit<Actions, "replyBox">) {
  const id = `comment-${c.id}`;
  if (c.body === null) {
    return (
      <article id={id} className={`min-w-0 text-body leading-[22px] text-muted ${className}`}>
        Comment deleted
      </article>
    );
  }
  // An author who is gone from a comment that still has text: shown without a name or picture.
  const name = c.author?.display_name ?? "Former member";
  return (
    <article id={id} className={`group/c relative min-w-0 rounded-[10px] ${className}`}>
      <div className={`flex items-start gap-[8px] ${c.can_delete ? "pr-[32px]" : ""}`}>
        <p className="m-0 min-w-0 flex-1 text-cap leading-[20px] text-muted">
          {c.author ? (
            <Link href={`/u/${c.author.username}`} className={`tap relative mr-[4px] rounded-[4px] font-semibold text-ink ${nameLink} ${focusRing}`}>
              {name}
            </Link>
          ) : (
            <span className="mr-[4px] font-semibold text-ink">{name}</span>
          )}
          {c.author?.username === owner && (
            <span className="mr-[4px] rounded-full bg-badge px-[8px] font-semibold text-primary-ink">Author</span>
          )}
          <time dateTime={c.created_at} className="whitespace-nowrap">
            {relativeTime(c.created_at)}
          </time>
        </p>
        {c.can_delete && <CommentMenu onDelete={(opener) => onDelete(c.id, opener)} />}
      </div>
      <p
        className={`mt-[2px] max-w-[72ch] text-body leading-[22px] whitespace-pre-wrap text-ink [overflow-wrap:anywhere] ${c.can_delete ? "pointer-coarse:pr-[32px]" : ""}`}
      >
        {splitMentions(c.body, c.mentions).map((piece, i) =>
          piece.username ? (
            <Link
              key={i}
              href={`/u/${piece.username}`}
              className="font-medium text-primary underline decoration-sage-line underline-offset-[3px] hover:decoration-current"
            >
              {piece.text}
            </Link>
          ) : (
            piece.text
          ),
        )}
      </p>
      <div className="mt-[4px] -ml-[12px] flex gap-[4px]">
        {loginHref ? (
          <Link id={`reply-${c.id}`} href={loginHref(c)} aria-label={`Reply to ${name}`} className={replyLook}>
            Reply
          </Link>
        ) : (
          <button id={`reply-${c.id}`} type="button" aria-label={`Reply to ${name}`} onClick={() => onReply(c)} className={replyLook}>
            Reply
          </button>
        )}
      </div>
    </article>
  );
}

/**
 * One thread, as YouTube draws it: the avatar with a curved line down to "N replies", which opens the
 * replies (one level only; a reply to a reply goes into the same thread).
 */
export function ThreadView({
  thread: { top, replies },
  open,
  onToggle,
  ...actions
}: { thread: Thread; open: boolean; onToggle: () => void } & Actions) {
  const k = replies.length;
  const box = (c: ProjectComment, className: string) => {
    const form = actions.replyBox(c);
    return form && <div className={className}>{form}</div>;
  };
  return (
    <li className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-[16px] py-[8px] max-sm:grid-cols-[32px_minmax(0,1fr)] max-sm:gap-x-[12px]">
      <div className="col-start-1 row-[1/span_3] flex flex-col">
        {top.author ? (
          <Avatar name={top.author.display_name} src={top.author.avatar_url} size="comment" />
        ) : (
          // No author (a placeholder): a plain disc keeps the rail's origin.
          <span aria-hidden="true" className="h-[40px] w-[40px] shrink-0 rounded-full bg-track max-sm:h-[32px] max-sm:w-[32px]" />
        )}
        {k > 0 && (
          <span
            aria-hidden="true"
            className="mt-[4px] mb-[17px] ml-[19px] w-[25px] flex-1 rounded-bl-[12px] border-b border-l border-sage-line max-sm:ml-[15px] max-sm:w-[21px]"
          />
        )}
      </div>
      <CommentView c={top} className="col-start-2 row-start-1" {...actions} />
      {box(top, "col-start-2 row-start-2 mt-[6px] mb-[4px]")}
      {k > 0 && (
        <div className="col-start-2 row-start-3">
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className={`${chip} -ml-[12px] h-[36px] gap-[6px] px-[12px] text-body leading-[22px] font-medium text-primary hover:bg-chip aria-expanded:[&_svg]:rotate-180`}
          >
            <ChevronDown size={20} strokeWidth={2} aria-hidden="true" className="transition-transform motion-reduce:transition-none" />
            {k === 1 ? "1 reply" : `${k} replies`}
          </button>
        </div>
      )}
      {k > 0 && open && (
        <div className="col-start-2 row-start-4 flex flex-col">
          {replies.map((r) => (
            <Fragment key={r.id}>
              <div className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-[12px] py-[6px]">
                <div className="col-start-1 flex flex-col">
                  {r.author && <Avatar name={r.author.display_name} src={r.author.avatar_url} size={24} />}
                </div>
                <CommentView c={r} className="col-start-2" {...actions} />
              </div>
              {box(r, "mt-[6px] mb-[4px]")}
            </Fragment>
          ))}
        </div>
      )}
    </li>
  );
}
