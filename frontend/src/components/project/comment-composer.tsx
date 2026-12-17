"use client";

import {
  type ChangeEvent,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Avatar } from "@/components/account/avatar";
import { focusRing } from "@/components/page/parts";
import { ApiError, api, type Owner } from "@/lib/api";
import { mentionQuery, said } from "@/lib/comments";

const pill = `tap relative inline-flex h-[36px] items-center justify-center rounded-full px-[16px] text-cap font-semibold max-sm:h-[40px] ${focusRing}`;

const why = (error: unknown) =>
  error instanceof ApiError ? (error.status === 401 ? "Log in again to comment." : `Could not post. ${error.message}`) : "Could not post. Try again.";

type People = { list: Owner[]; index: number; start: number };

/**
 * The comment box: YouTube's underlined field. A top comment's box shows Cancel and Comment once it is in
 * use; a reply's box always does. `@` opens a list of people (a combobox: arrows, Enter or Tab pick, Escape
 * closes). `onSubmit` throws when the post fails: the text stays and the reason is said in a status line.
 */
export function Composer({
  me,
  reply = false,
  initial = "",
  onSubmit,
  onCancel,
}: {
  me: Owner;
  reply?: boolean;
  initial?: string;
  onSubmit: (body: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [used, setUsed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [people, setPeople] = useState<People | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const asked = useRef(0); // the newest @ search; an older answer is dropped
  const folding = useRef(false); // Cancel puts the focus back in the field without opening the box again
  const listId = useId();
  const on = reply || used;
  const ready = said(text) && !busy;

  // A reply box opens with the caret after its @name.
  useEffect(() => {
    if (!reply) return;
    field.current?.focus();
    field.current?.setSelectionRange(initial.length, initial.length);
  }, [reply, initial]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function closeList() {
    asked.current++;
    clearTimeout(timer.current);
    setPeople(null);
  }

  function change(event: ChangeEvent<HTMLTextAreaElement>) {
    const { value, selectionStart } = event.target;
    setText(value);
    setUsed(true); // typing after Cancel opens the box again
    setError("");
    closeList();
    const found = mentionQuery(value, selectionStart);
    if (!found) return;
    const ticket = asked.current;
    timer.current = setTimeout(async () => {
      const list = await api.searchUsers(found.q).catch(() => []);
      if (ticket === asked.current && list.length) setPeople({ list, index: 0, start: found.start });
    }, 200);
  }

  function pick(person: Owner) {
    const box = field.current!;
    const at = people!.start + person.username.length + 2;
    const next = `${text.slice(0, people!.start)}@${person.username} ${text.slice(box.selectionStart)}`;
    closeList();
    flushSync(() => setText(next));
    box.setSelectionRange(at, at);
    box.focus();
  }

  function keys(event: KeyboardEvent) {
    if (!people) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step) setPeople({ ...people, index: (people.index + step + people.list.length) % people.list.length });
    else if (event.key === "Enter" || event.key === "Tab") pick(people.list[people.index]);
    else if (event.key === "Escape") closeList();
    else return;
    event.preventDefault();
  }

  // Focus leaving the box to somewhere else folds an empty top box back to its resting field.
  function leave(event: FocusEvent<HTMLFormElement>) {
    if (!event.currentTarget.contains(event.relatedTarget) && !text.trim()) setUsed(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(text.trim()); // the panel moves focus to the new comment
      setText("");
      setUsed(false);
    } catch (failure) {
      setError(why(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} onBlur={leave} className={`flex items-start ${reply ? "gap-[12px]" : "gap-[16px] max-sm:gap-[12px]"}`}>
      <Avatar name={me.display_name} src={me.avatar_url} size={reply ? 24 : "comment"} />
      <div className="flex min-w-0 flex-1 flex-col gap-[8px]">
        <div className={`relative ${reply ? "" : "mt-[4px]"}`}>
          <textarea
            ref={field}
            value={text}
            rows={1}
            maxLength={2000}
            role="combobox"
            aria-label={reply ? "Write a reply" : "Write a comment"}
            aria-autocomplete="list"
            aria-expanded={!!people}
            aria-controls={listId}
            aria-activedescendant={people ? `${listId}-${people.index}` : undefined}
            placeholder={reply ? "Add a reply..." : "Add a comment..."}
            onChange={change}
            onKeyDown={keys}
            onFocus={() => {
              if (!folding.current) setUsed(true);
              folding.current = false;
            }}
            onBlur={closeList}
            className="field-sizing-content block max-h-[200px] min-h-[32px] w-full resize-none rounded-none border-0 border-b border-field-line bg-transparent pt-[5px] pb-[4px] text-body leading-[22px] text-ink outline-none placeholder:text-faint focus:border-b-2 focus:border-ink focus:pb-[3px]"
          />
          <ul
            id={listId}
            role="listbox"
            aria-label="People"
            hidden={!people}
            className="absolute top-[calc(100%+4px)] left-0 z-30 m-0 w-[min(320px,100%)] list-none rounded-[12px] border border-line bg-card p-[6px] shadow-popover"
          >
            {people?.list.map((person, i) => (
              <li
                key={person.username}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === people.index}
                // mousedown, not click: the box keeps its focus (a blur would close the list first).
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(person);
                }}
                className="flex min-h-[44px] cursor-pointer items-center gap-[10px] rounded-[8px] px-[10px] hover:bg-page aria-selected:bg-page"
              >
                <Avatar name={person.display_name} src={person.avatar_url} size={28} />
                <span className="min-w-0">
                  <b className="block truncate text-body leading-[20px] font-semibold">{person.display_name}</b>
                  <small className="block truncate text-cap leading-[18px] text-muted">@{person.username}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p role="status" className={error ? "text-cap text-danger" : "sr-only"}>
          {error}
        </p>
        {on && (
          <div className="flex justify-end gap-[8px]">
            <button
              type="button"
              onClick={() => {
                setText("");
                setError("");
                if (reply) return onCancel?.();
                setUsed(false);
                folding.current = true;
                field.current?.focus();
              }}
              className={`${pill} hover:bg-page`}
            >
              Cancel
            </button>
            <button
              type="submit"
              aria-disabled={!ready}
              className={`${pill} ${ready ? "bg-primary text-card hover:bg-primary-strong" : "cursor-default bg-track text-muted"}`}
            >
              {reply ? "Reply" : "Comment"}
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
