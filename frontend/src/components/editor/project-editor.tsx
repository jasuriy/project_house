"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import { card, PageGrid, STORY } from "@/components/page/parts";
import { Byline } from "@/components/project/sections";
import { AiDraftChip, GitHubChip, WritingChip } from "@/components/ui/fill-chips";
import { ApiError, type Catalog, type FormField, type Owner, api } from "@/lib/api";
import { AI_FIELDS } from "@/lib/repo-fill";
import { dateError, missingFields, repoPending, useProjectForm } from "@/lib/use-project-form";
import { BuiltEditor } from "./built-editor";
import { EditorHeader } from "./editor-header";
import { FactsEditor } from "./facts-editor";
import { IdentEditor } from "./ident-editor";
import { RepoEditor } from "./repo-editor";
import { FOCUS_ORDER, isComplete, partsMatch, READY_PARTS } from "./sections";
import { StoryEditor } from "./story-editor";
import { VideoSlot } from "./video-slot";

const MESSAGES: Record<string, string> = {
  name: "Add the project's name.",
  short_description: "Add what it is and who it is for.",
  deliverables: "Choose at least one thing people get.",
  languages: "Add at least one language.",
  tools: "Add at least one framework or tool.",
  video: "Add a demo video.",
  problem: "Say what the problem is.",
  outcome: "Say what changed.",
  repo_url: "Link your GitHub repository.",
};

/**
 * The upload page "U4" (D29): the project page itself, every value edited where it shows.
 * Owns the form and the catalog, and lays the parts out on the project page's grid.
 */
/** `owner`: the logged-in person, shown as the author; null when the server could not say. */
export function ProjectEditor({ owner }: { owner: Owner | null }) {
  const router = useRouter();
  const state = useProjectForm();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    api.catalog().then(setCatalog, () => setCatalogError(true));
  }, []);

  // The page was left (the form itself is reset by useProjectForm): start without old messages.
  useLayoutEffect(
    () => () => {
      setShowErrors(false);
      setRendering(false);
      setRenderError(null);
      setStatus("");
    },
    [],
  );

  if (catalogError) {
    return (
      <EditorLayout header={<EditorHeader />}>
        <p role="alert" className="text-cap text-danger">
          Could not reach the server. Reload the page to try again.
        </p>
      </EditorLayout>
    );
  }
  if (!catalog) return <EditorSkeleton />;
  if (process.env.NODE_ENV !== "production" && !partsMatch(catalog.required_fields)) {
    console.error("READY_PARTS does not hold exactly the catalog's required_fields", catalog.required_fields);
  }

  const missing = missingFields(catalog, state.form, state.video, state.repo);
  const done = READY_PARTS.map((part) => isComplete(part.fields, missing));
  const repoWaiting = repoPending(state);
  // While the link is being checked the card shows "Checking", so no message then. A typed but
  // unchecked link also counts as missing; its own message wins over "Missing".
  const repoError = showErrors && repoWaiting && !state.repoLinking ? "Press Link to check it." : null;
  const repoMissing = showErrors && missing.has("repo_url") && !repoWaiting;
  const datesWrong = dateError(state.form);
  const busy = (field: FormField) => state.writing && (AI_FIELDS as readonly string[]).includes(field);
  const errorFor = (field: string) => {
    if (field === "started_on") return datesWrong;
    if (busy(field as FormField)) return null; // "Writing" shows instead of "Missing" while the AI writes it
    return showErrors && missing.has(field) ? (MESSAGES[field] ?? "Required") : null;
  };

  async function render() {
    if (state.writing) {
      setStatus("Wait for the AI to finish.");
      document.getElementById("repo-undo")?.focus(); // scrolls to the "AI is writing" box
      return;
    }
    setShowErrors(true);
    setRenderError(null);
    const bad = new Set<string>([...missing, ...(datesWrong ? ["started_on"] : [])]);
    if (bad.size > 0) {
      const left = READY_PARTS.filter((part) => !isComplete(part.fields, missing)).map((p) => p.label);
      setStatus(left.length ? `Not ready yet: ${left.join(", ")}.` : "Check the dates.");
      // Focus (and so scroll to) the first field that needs attention, in reading order.
      const first = FOCUS_ORDER.find(([field]) => bad.has(field));
      if (first) document.getElementById(first[1])?.focus();
      return;
    }
    if (repoWaiting) {
      setStatus("The repository link is not checked yet.");
      document.getElementById("repo_url")?.focus();
      return;
    }
    setRendering(true);
    setStatus("Rendering the project.");
    try {
      const project = await state.submit();
      router.push(`/projects/${project.slug}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "busy") return; // a second click while rendering
      const message = e instanceof ApiError ? e.message : "Could not render the project";
      setRenderError(message);
      setStatus(message);
      setRendering(false);
    }
  }

  const chip = (field: FormField) => {
    if (busy(field)) return <WritingChip />;
    return { github: <GitHubChip />, ai: <AiDraftChip />, none: undefined }[state.marks[field] ?? "none"];
  };
  // Under the story card: why the boxes are locked, then what to do with the drafts (announced by the repo card).
  const storyNote = state.writing
    ? "Locked until the AI finishes."
    : STORY.some(({ field }) => state.marks[field] === "ai")
      ? "Check these drafts: keep only what is true for your project."
      : null;
  const props = { form: state.form, setField: state.setField, catalog, errorFor, chip, busy };
  return (
    <EditorLayout header={<EditorHeader done={done} onRender={render} rendering={rendering} status={status} />}>
      <PageGrid
        fill
        first={
          <div className="flex flex-col gap-gs">
            <RepoEditor state={state} aiDrafts={catalog.ai_drafts} error={repoError} missing={repoMissing} />
            {renderError && (
              <p role="alert" className="text-cap text-danger">
                {renderError}
              </p>
            )}
            <IdentEditor {...props} />
          </div>
        }
        media={
          <>
            <VideoSlot state={state} catalog={catalog} error={errorFor("video")} />
            {owner && <Byline owner={owner} />}
            <StoryEditor {...props} note={storyNote} />
            <BuiltEditor {...props} />
          </>
        }
        rest={[<FactsEditor key="facts" {...props} />]}
      />
    </EditorLayout>
  );
}

/**
 * Header and page frame, shared by the editor and its loading state, so nothing jumps when data arrives.
 * The page is a flex column at least one screen high, so the grid (`fill`) can take what the header
 * (and the notice under it) leaves, whatever its height.
 */
function EditorLayout({ header, children }: { header: ReactNode; children: ReactNode }) {
  // The header is sticky (52px), so a field scrolled into view by focus() (a failed Render) or by Tab
  // must stop below it, with its label: the document scrolls with a top margin while this page is open.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.scrollPaddingTop = "88px";
    return () => {
      root.style.removeProperty("scroll-padding-top");
    };
  }, []);
  return (
    <div className="flex min-h-screen flex-col">
      {header}
      <main className="mx-auto flex w-full max-w-[1920px] flex-1 flex-col px-[16px] py-[16px] sm:px-[48px]">
        <h1 className="sr-only">Build your project page</h1>
        {children}
      </main>
    </div>
  );
}

export function EditorSkeleton() {
  const block = (height: number) => <div className={`${card} animate-pulse`} style={{ height }} />;
  return (
    <EditorLayout header={<EditorHeader />}>
      <PageGrid
        fill
        first={
          <div className="flex flex-col gap-gs">
            {block(162)}
            {block(213)}
          </div>
        }
        media={
          <>
            <div className={`${card} aspect-video animate-pulse desk:aspect-auto desk:min-h-[200px] desk:flex-1`} />
            {block(40)}
            {block(153)}
            {block(137)}
          </>
        }
        rest={[block(234)]}
      />
    </EditorLayout>
  );
}
