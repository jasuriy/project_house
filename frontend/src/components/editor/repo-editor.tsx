"use client";

import { Check, LoaderCircle, Undo } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { RepoIdentity } from "@/components/page/parts";
import { box, Field, FormSection } from "@/components/ui/form";
import { GitHubIcon } from "@/components/ui/icons";
import { ApiError, api } from "@/lib/api";
import { linkedRepoText, type ProjectFormState } from "@/lib/use-project-form";

const button =
  "inline-flex h-[44px] shrink-0 items-center justify-center gap-[8px] rounded-[10px] border border-field-line bg-card px-[16px] text-[13px] font-semibold text-ink outline-none transition-colors " +
  "hover:border-field-hover hover:bg-page focus-visible:shadow-halo disabled:cursor-default disabled:text-muted disabled:hover:bg-card";

const primary =
  "inline-flex h-[44px] shrink-0 items-center justify-center rounded-[10px] bg-primary px-[16px] text-body font-semibold text-white outline-none transition-colors " +
  "hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary";

// Link while nothing is linked yet: the card's main action.
const linkPrimary = `${primary} disabled:cursor-default disabled:opacity-60 disabled:hover:bg-primary`;

const NOTHING_TO_FILL = "This repository had nothing new to copy into the form.";

const small =
  "tap relative inline-flex h-[28px] items-center rounded-[8px] border border-field-line bg-card px-[12px] text-[13px] font-semibold text-ink outline-none transition-colors hover:bg-page focus-visible:shadow-halo";

/**
 * The repository section (required). A link field: Link asks the server to read GitHub (nothing is
 * saved before Render), then the field becomes one row (name, Public) with Change and Remove; the
 * file and README preview is left to the project page. The typed text lives in the form state, so
 * Render can refuse a link that was typed but never checked.
 * Fill: when the server sent suggestions, one button copies what GitHub knows into the form (the form
 * state owns the fill, its marks and Undo); this card shows the button and the result. The card has the
 * emphasis border: it is where the page starts.
 * `missing`: Render found no repository (shown as "Missing" beside the label).
 */
export function RepoEditor({ state, error: renderError, missing }: { state: ProjectFormState; error: string | null; missing: boolean }) {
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
    // emptying the box does nothing until Save (Cancel must keep the old link).
    if (text.trim() === "" && !editing) state.setRepoText(null);
    else state.setRepoText(text);
  }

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
      const { suggestions, ...snapshot } = await api.previewRepo(text);
      if (snapshot.html_url === state.repo?.url) return cancel(); // the same repository: the fill stays
      flushSync(() => {
        state.setRepo({ url: snapshot.html_url, snapshot, suggestions });
        state.setRepoText(null);
        setEditing(false);
      });
      document.getElementById("repo-fill")?.focus(); // the Link button is gone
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
  const fill = () => {
    if (!suggestions) return;
    flushSync(() => state.fill(suggestions));
    document.getElementById("repo-undo")?.focus(); // stays on Fill when the fill changed nothing
  };
  const undo = () => {
    flushSync(() => state.undoFill()); // the Fill button is back in the page before it takes focus
    document.getElementById("repo-fill")?.focus(); // the Undo button is gone
  };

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
              onClick={() => setEditing(true)}
              className={small}
            >
              Change
            </button>
            <button type="button" onClick={remove} className={`${small} text-danger`}>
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
              <button type="button" disabled className={button}>
                <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                Checking
              </button>
            ) : (
              <button type="button" disabled={(typed ?? value).trim() === ""} onClick={() => void link()} className={repo ? button : linkPrimary}>
                {editing ? "Save" : "Link"}
              </button>
            )}
            {editing && !linking && (
              <button type="button" onClick={cancel} className={`${button} border-transparent`}>
                Cancel
              </button>
            )}
          </div>
        </Field>
      ) : (
        repo && (
          <>
            <RepoIdentity repo={repo} />
            {suggestions && !filled?.undo && (
              <div className="flex flex-col gap-[8px]">
                <button type="button" id="repo-fill" onClick={fill} className={`${primary} self-start`}>
                  Fill the form from this repository
                </button>
                <p className="text-cap text-muted">Copies what GitHub knows about the repository into the form. You can undo it.</p>
              </div>
            )}
            {/* The live region stays in the page, empty, so the text put in it is announced; a new key for
                each fill makes a repeat of the same words a new text. Undo stays outside it. */}
            <div
              className={
                filled
                  ? "flex flex-col gap-[10px] rounded-[10px] border border-sage-line bg-chip px-[14px] py-[12px] text-body text-primary-ink"
                  : "sr-only"
              }
            >
              <p role="status" className="flex gap-[8px]">
                {filled && (
                  <span key={filled.at} className="flex gap-[8px]">
                    <Check size={18} strokeWidth={2} aria-hidden="true" className="mt-[3px] shrink-0" />
                    {filled.undo
                      ? `Filled ${filled.count} ${filled.count === 1 ? "field" : "fields"} from GitHub. Check them before you render.`
                      : NOTHING_TO_FILL}
                  </span>
                )}
              </p>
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
          </>
        )
      )}
    </FormSection>
  );
}
