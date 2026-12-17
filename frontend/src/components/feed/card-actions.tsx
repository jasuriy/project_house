"use client";

import { Bookmark, Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, api, type Marks } from "@/lib/api";
import { withNext } from "@/lib/next-path";

// Whether the reader is logged in, set once per page (SignedIn). false: a press goes straight to
// sign-up, with no request. null: the API could not say, so the press is tried and a 401 decides.
const SignedInContext = createContext<boolean | null>(null);

export function SignedIn({ value, children }: { value: boolean | null; children: ReactNode }) {
  return <SignedInContext value={value}>{children}</SignedInContext>;
}

// What this tab changed, by slug. Next keeps a page you left alive but hidden, so after browser Back
// its buttons still hold the marks from before a press made elsewhere; every button reads this store
// first and re-reads it when it changes or comes back into view.
const known = new Map<string, Marks>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function remember(slug: string, marks: Marks) {
  known.set(slug, marks);
  for (const listener of listeners) listener();
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
/** 0 shows no number; 1240 shows "1.2k". */
export const shown = (n: number) => (n === 0 ? "" : compact.format(n).toLowerCase());

/** The project page's bordered button (Like, Save, Comments). */
export const pageButton =
  "tap relative inline-flex h-[36px] items-center gap-[6px] rounded-[8px] border border-line bg-card px-[12px] text-cap font-semibold text-ink outline-none transition-colors " +
  "hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary";

const STYLES = {
  // Feed card and list row: thin outline icons, 36px (44px touch area on a phone, `tap`).
  card: {
    group: "flex items-center gap-[2px]",
    button:
      "tap relative inline-flex h-[36px] min-w-[36px] items-center justify-center gap-[4px] rounded-full px-[8px] text-cap text-muted outline-none transition-colors " +
      "hover:bg-page hover:text-ink aria-pressed:text-primary focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-primary",
    label: "sr-only",
    // A fixed slot (room for "1.2k"), so the heart never moves under the pointer as the number grows.
    count: "min-w-[30px]",
    countPressed: "font-bold text-ink",
  },
  // Project page, beside the author: the app's bordered button with its word; the word hides on a phone.
  page: {
    group: "flex items-center gap-[8px]",
    button: pageButton,
    label: "max-sm:sr-only",
    // The same fixed slot: the buttons sit at the row's right edge, so a growing number would move the heart.
    count: "order-last min-w-[30px] font-medium text-muted",
    countPressed: "",
  },
};

/**
 * Like and Save (Bek, 2026-12-06: design B, docs/specs/2026-12-06-like-save.md). Only with an
 * account: a visitor's press opens sign-up and comes back here. The button changes at once and takes
 * the server's answer when it comes; on an error it goes back. A press while one is on its way does
 * nothing, so two answers can never arrive out of order.
 */
export function CardActions({
  slug,
  name,
  marks,
  size = "card",
}: {
  slug: string;
  name: string;
  marks: Marks;
  size?: keyof typeof STYLES;
}) {
  const signedIn = useContext(SignedInContext);
  const router = useRouter();
  const remembered = useSyncExternalStore(subscribe, () => known.get(slug), () => undefined);
  // The change shown while the request is on its way; null otherwise.
  const [guess, setGuess] = useState<Marks | null>(null);
  const state = guess ?? remembered ?? marks;
  const busy = useRef(false);
  // Said by screen readers when a press fails for another reason than a lost login.
  const [failed, setFailed] = useState(false);
  const style = STYLES[size];

  const toSignUp = () => router.push(withNext("/signup", `${location.pathname}${location.search}`));

  async function press(kind: "like" | "save") {
    if (signedIn === false) return toSignUp();
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    const on = kind === "like" ? !state.liked_by_me : !state.saved_by_me;
    setGuess(
      kind === "like"
        ? { ...state, liked_by_me: on, like_count: state.like_count + (on ? 1 : -1) }
        : { ...state, saved_by_me: on },
    );
    try {
      remember(slug, await api.mark(slug, kind, on));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) toSignUp();
      else setFailed(true);
    } finally {
      // On success the store holds the server's answer; on an error the marks from before show again.
      setGuess(null);
      busy.current = false;
    }
  }

  const likes = state.like_count;
  return (
    <div className={style.group}>
      <span role="status" className="sr-only">
        {failed ? "Could not save, try again." : ""}
      </span>
      {/* The name carries the count; the pressed state is aria-pressed, not a change of words. */}
      <button
        type="button"
        aria-pressed={state.liked_by_me}
        aria-label={`Like ${name}, ${likes} ${likes === 1 ? "like" : "likes"}`}
        onClick={() => press("like")}
        className={style.button}
      >
        <Heart size={18} strokeWidth={1.8} fill={state.liked_by_me ? "currentColor" : "none"} aria-hidden="true" />
        <span className={style.label}>Like</span>
        <span
          aria-hidden="true"
          className={`inline-block text-left tabular-nums ${style.count} ${state.liked_by_me ? style.countPressed : ""}`}
        >
          {shown(likes)}
        </span>
      </button>
      <button
        type="button"
        aria-pressed={state.saved_by_me}
        aria-label={`Save ${name}`}
        onClick={() => press("save")}
        className={style.button}
      >
        <Bookmark size={18} strokeWidth={1.8} fill={state.saved_by_me ? "currentColor" : "none"} aria-hidden="true" />
        <span className={style.label}>Save</span>
      </button>
    </div>
  );
}
