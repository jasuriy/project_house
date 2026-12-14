"use client";

import { Check, LoaderCircle, Undo } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { RepoIdentity } from "@/components/page/parts";
import { box, Field, FormSection } from "@/components/ui/form";
import { AiDraftChip, GitHubChip } from "@/components/ui/fill-chips";
import { GitHubIcon } from "@/components/ui/icons";
import { ApiError, type FormField, api } from "@/lib/api";
import { AI_TEXT_FIELDS } from "@/lib/repo-fill";
import { type DraftProblem, type Filled, linkedRepoText, type ProjectFormState } from "@/lib/use-project-form";

const button =
  "inline-flex h-[44px] shrink-0 items-center justify-center gap-[8px] rounded-[10px] border border-field-line bg-card px-[16px] text-[13px] font-semibold text-ink outline-none transition-colors " +
  "hover:border-field-hover hover:bg-page focus-visible:shadow-halo disabled:cursor-default disabled:text-muted disabled:hover:bg-card";

const primary =
  "inline-flex h-[44px] shrink-0 items-center justify-center rounded-[10px] bg-primary px-[16px] text-body font-semibold text-white outline-none transition-colors " +
  "hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary";

// Fill while nothing is linked yet: the card's main action.
const linkPrimary = `${primary} disabled:cursor-default disabled:opacity-60 disabled:hover:bg-primary`;
// One width for "Fill" and the checking spinner (same colours), so the input neither moves nor narrows on phones.
const fieldWidth = "w-[88px]";

const NOTHING_TO_FILL = "This repository had nothing new to copy into the form.";

const small =
  "tap relative inline-flex h-[28px] items-center rounded-[8px] border border-field-line bg-card px-[12px] text-[13px] font-semibold text-ink outline-none transition-colors hover:bg-page focus-visible:shadow-halo disabled:cursor-default disabled:opacity-60 disabled:hover:bg-card";

const plural = (n: number) => `${n} ${n === 1 ? "field" : "fields"}`;
/** Said only when the AI drafted nothing at all. A few empty fields get no line: they show as empty
 * themselves, and the extra line made the card grow when the answer came (Bek, 2026-12-14). */
function gapsLine(gaps: FormField[]) {
  return gaps.length === AI_TEXT_FIELDS.length ? "The README did not say enough for the AI to draft anything." : null;
}

/** What the status box says (the live region): the AI writing, what was filled, or that nothing was. */
function FillNote({ filled, writing, problem }: { filled: Filled; writing: boolean; problem: DraftProblem | null }) {
  const line = "flex items-center gap-[8px] text-cap font-normal text-ink-2";
  const copied = filled.count > 0 && (
    <span className={line}>
      <span aria-hidden="true">
        <GitHubChip />
      </span>
      {filled.count} copied from the repository
    </span>
  );
  if (writing) {
    // The rows a normal answer has (headline, copied, written), so the card keeps its height when the answer arrives.
    return (
      <>
        <span className="flex gap-[8px] font-semibold">
          <LoaderCircle size={18} strokeWidth={2.5} aria-hidden="true" className="mt-[3px] shrink-0 animate-spin motion-reduce:animate-none" />
          Reading the README...
        </span>
        {copied}
        <span className={line}>
          <span aria-hidden="true">
            <AiDraftChip />
          </span>
          The rest follows in a few seconds.
        </span>
      </>
    );
  }
  const total = filled.count + filled.ai;
  // Nothing was filled and the AI has a problem to report: that problem explains it, not "nothing new".
  const headline = filled.undo
    ? filled.ai
      ? `Filled ${plural(total)}.` // one line, like the writing headline, so the card keeps its height
      : `Filled ${plural(filled.count)} from GitHub.`
    : problem
      ? null
      : NOTHING_TO_FILL;
  const gaps = gapsLine(filled.gaps);
  return (
    <>
      {headline && (
        <span className="flex gap-[8px]">
          <Check size={18} strokeWidth={2} aria-hidden="true" className="mt-[3px] shrink-0" />
          {headline}
        </span>
      )}
      {filled.ai > 0 && (
        <>
          {copied}
          <span className={line}>
            <span aria-hidden="true">
              <AiDraftChip />
            </span>
            {filled.ai} written from the README
          </span>
          {filled.cut && <span className={line}>The AI read the first part of a long README.</span>}
        </>
      )}
      {gaps && <span className={line}>{gaps}</span>}
      {problem?.code === "ai_daily_limit" && <span className={line}>{problem.message}</span>}
    </>
  );
}

/**
 * The repository section (required). A link field: Fill asks the server to read GitHub (nothing is
 * saved before Render), links the repository and, when the server sent suggestions, fills the form in
 * the same click (the form state owns the fill, its marks and Undo). The field then becomes one row
 * (name, Public) with Change and Remove; the file and README preview is left to the project page.
 * The typed text lives in the form state, so Render can refuse a link that was typed but never checked.
 * This card shows the result and, after Undo, a Fill button to fill again. The card has the
 * emphasis border: it is where the page starts. With `aiDrafts` the fill goes on to the AI's draft of
 * the type, category and story (locked meanwhile): the card shows the wait, a failure with Try again,
 * and Change and Remove are off until it ends.
 * `missing`: Render found no repository (shown as "Missing" beside the label).
 */
export function RepoEditor({
  state,
  aiDrafts,
  error: renderError,
  missing,
}: {
  state: ProjectFormState;
  aiDrafts: boolean;
  error: string | null;
  missing: boolean;
}) {
  const repo = state.repo?.snapshot ?? null;
  const linkedUrl = linkedRepoText(state.repo);
  const typed = state.repoText;
  const linking = state.repoLinking;
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false); // the pencil reopened the field of a linked repository

  // The page was left: the form is emptied (useProjectForm), so is this card.
  useLayoutEffect(
    () => () => {
      setError(null);
      setEditing(false);
    },
    [],
  );

  const value = typed ?? (editing ? linkedUrl : "");
  const showField = !repo || editing;

  function change(text: string) {
    setError(null);
    // Without a linked repository an emptied box is simply no link; while changing a linked one,
    // emptying the box does nothing until Fill (Cancel must keep the old link).
    if (text.trim() === "" && !editing) state.setRepoText(null);
    else state.setRepoText(text);
  }

  // Undo is there once the fill set something; else the Fill button (no AI, nothing new) takes the focus the field button left.
  const focusFillResult = () => (document.getElementById("repo-undo") ?? document.getElementById("repo-fill"))?.focus();

  async function link() {
    const text = (typed ?? "").trim();
    if (text === "") {
      if (editing) remove();
      return;
    }
    if (repo && text === linkedUrl) return cancel();
    state.setRepoLinking(true);
    setError(null);
    try {
      const { suggestions, demo_images: demoImages, ...snapshot } = await api.previewRepo(text);
      if (snapshot.html_url === state.repo?.url) return cancel(); // the same repository: the fill stays
      const next = { url: snapshot.html_url, snapshot, suggestions, demoImages };
      flushSync(() => {
        state.setRepo(next);
        state.setRepoText(null);
        setEditing(false);
        state.fill(next, aiDrafts && !state.aiOff); // linked and filled in one click; without suggestions it only links
      });
      focusFillResult();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not link the repository");
    } finally {
      state.setRepoLinking(false);
    }
  }

  function cancel() {
    setError(null);
    state.setRepoText(null);
    setEditing(false);
  }

  function remove() {
    setError(null);
    state.setRepo(null);
    state.setRepoText(null);
    setEditing(false);
  }

  const suggestions = state.repo?.suggestions;
  const filled = state.filled;
  const problem = state.problem;
  const fill = () => {
    const linked = state.repo;
    if (!linked) return;
    flushSync(() => state.fill(linked, aiDrafts && !state.aiOff));
    focusFillResult();
  };
  const retry = () => {
    flushSync(() => state.retryDraft());
    document.getElementById("repo-undo")?.focus(); // the Try again button is gone
  };
  // The draft ended with nothing filled, which took the focused Undo with it: go to Try again, else to a
  // control that is left in the card, never to the page. When Undo stays (a success), nothing moves.
  useLayoutEffect(() => {
    if (state.writing || !filled || filled.undo || document.activeElement !== document.body) return;
    const next = ["repo-retry", "repo-fill", "repo-change"].map((id) => document.getElementById(id)).find((el) => el && !(el as HTMLButtonElement).disabled);
    next?.focus();
  }, [state.writing, filled, problem]);
  // A copied picture made the fill count after all (it set nothing before): Fill is gone and focus with it, so go to Undo.
  const undoShown = !!filled?.undo;
  const undoWasShown = useRef(undoShown);
  useLayoutEffect(() => {
    if (undoShown && !undoWasShown.current && document.activeElement === document.body) document.getElementById("repo-undo")?.focus();
    undoWasShown.current = undoShown;
  }, [undoShown]);
  const undo = () => {
    flushSync(() => state.undoFill()); // the Fill button is back in the page before it takes focus
    document.getElementById("repo-fill")?.focus(); // the Undo button is gone
  };

  // A failure other than the daily limit is told by its own note below; then the box would only repeat it.
  const showBox = filled && (state.writing || filled.undo || !problem || problem.code === "ai_daily_limit");

  const message = error ?? renderError;
  return (
    <FormSection
      id="repository"
      icon={GitHubIcon}
      title={repo ? "Repository" : "Start with your repository"}
      className="border-2 border-primary!"
      aside={
        repo && !editing ? (
          <div className="flex items-center gap-[8px]">
            <button
              type="button"
              id="repo-change"
              onClick={() => setEditing(true)}
              disabled={state.writing}
              className={small}
            >
              Change
            </button>
            <button type="button" onClick={remove} disabled={state.writing} className={`${small} text-danger`}>
              Remove
            </button>
          </div>
        ) : null
      }
    >
      {showField ? (
        <Field id="repo_url" label="GitHub link" missing={missing && !message} message={message}>
          <div className={`flex items-center gap-[8px] ${editing ? "max-sm:flex-wrap" : ""}`}>
            <span className={`relative block min-w-0 flex-1 ${editing ? "max-sm:basis-full" : ""}`}>
              <span aria-hidden="true" className="pointer-events-none absolute left-[14px] top-1/2 inline-flex -translate-y-1/2 text-ink">
                <GitHubIcon size={18} />
              </span>
              <input
                id="repo_url"
                type="text"
                inputMode="url"
                autoFocus={editing}
                value={value}
                placeholder="github.com/owner/repo"
                aria-invalid={!!message || missing || undefined}
                aria-describedby={message ? "repo_url-message" : missing ? "repo_url-error" : undefined}
                onChange={(e) => change(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void link();
                  }
                  if (e.key === "Escape" && editing && !linking) cancel();
                }}
                className={`${box} ${message || missing ? "border-danger" : "border-field-line"} h-[44px] pl-[44px] pr-[14px]`}
              />
            </span>
            {linking ? (
              <button type="button" disabled className={`${repo ? button : linkPrimary} ${fieldWidth}`}>
                <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span className="sr-only">Checking</span>
              </button>
            ) : (
              <button type="button" disabled={(typed ?? value).trim() === ""} onClick={() => void link()} className={`${repo ? button : linkPrimary} ${fieldWidth}`}>
                Fill
              </button>
            )}
            {editing && (
              // Hidden, not removed, while checking: the input keeps its width.
              <button type="button" onClick={cancel} className={`${button} border-transparent ${linking ? "invisible" : ""}`}>
                Cancel
              </button>
            )}
          </div>
        </Field>
      ) : (
        repo && (
          <>
            <RepoIdentity repo={repo} />
            {suggestions && !filled?.undo && !problem && (
              // No caption under the button: the button says what it does (Bek, 2026-12-09).
              <button type="button" id="repo-fill" onClick={fill} className={`${primary} self-start`}>
                Fill
              </button>
            )}
            {/* The live region stays in the page, empty, so the text put in it is announced; a new key for
                each fill makes a repeat of the same words a new text. Undo stays outside it. */}
            <div
              className={
                showBox
                  ? "flex flex-col gap-[10px] rounded-[10px] border border-sage-line bg-chip px-[14px] py-[12px] text-body text-primary-ink"
                  : "sr-only"
              }
            >
              <div role="status" className="flex flex-col gap-[6px]">
                {filled && (
                  <span key={filled.at} className="flex flex-col gap-[6px]">
                    <FillNote filled={filled} writing={state.writing} problem={problem} />
                  </span>
                )}
              </div>
              {filled?.undo && (
                <button
                  type="button"
                  id="repo-undo"
                  onClick={undo}
                  className="inline-flex h-[36px] shrink-0 items-center justify-center gap-[8px] self-start rounded-[10px] border border-field-line bg-card px-[16px] text-cap font-semibold text-ink outline-none transition-colors hover:border-field-hover hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary max-sm:h-[44px] max-sm:text-body"
                >
                  <Undo size={16} strokeWidth={2} aria-hidden="true" />
                  Undo the fill
                </button>
              )}
            </div>
            {problem && problem.code !== "ai_daily_limit" && (
              <div role="alert" className="flex flex-col gap-[10px] rounded-[10px] border border-danger-line bg-danger-bg px-[12px] py-[10px] text-body text-danger">
                <span>{problem.message}</span>
                {problem.code !== "readme_missing" && (
                  <button type="button" id="repo-retry" onClick={retry} className={`${button} self-start`}>
                    Try again
                  </button>
                )}
              </div>
            )}
          </>
        )
      )}
    </FormSection>
  );
}
