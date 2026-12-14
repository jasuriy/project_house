"use client";

// Owns everything on the upload page until Render: what the person typed, the uploaded video
// (waiting in R2's temporary folder) and the repository preview. Nothing is stored on the server
// before Render (Bek, 2026-11-24), so leaving the page in any way starts over with an empty form:
// - F5 or closing the tab: browser memory is gone, nothing to clean up here;
// - moving to another page of the site: Next.js keeps the page hidden (Activity) and would show
//   the old form on return, so the state is reset when the page is hidden.
// The temporary files of an abandoned form are removed by the bucket's lifecycle rule.
//
// Fill from the repository: the Fill button checks the link, links the repository and fills in one click
// (the Fill button after Undo fills again). The fill writes the values GitHub knows into the form and marks each box
// "GitHub" until the person edits it; Undo puts back only the boxes still marked. When the server has
// the AI draft, the fill then asks it for type, category, story, short description and tools: those fields are locked
// while it writes, and get an "AI draft" mark when it answers. Undo while it writes stops the request. Remove, or a
// link to a different repository, after a fill keeps the form values but drops the Undo offer and all marks
// (the values no longer belong to the linked repository). Change then Cancel, or linking the same
// repository again, changes nothing: the fill stays.
// The fill also puts a README demo into the demo slot, but only while it is empty: the YouTube video the
// README links (no request, the preview carries it), else its first picture (copied). Undo removes it
// only while it is still that demo, and Undo or Render stop a download still running. A new fill first
// removes the demo an earlier fill put there (if the person has not replaced it); Remove alone leaves the demo.

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ApiError, type Catalog, EMPTY_FORM, type FormField, type Project, type ProjectForm, type RepoSnapshot, type RepoSuggestions, api, youtubeThumbnail } from "./api";
import { demoAfterPicture, demoAfterUndo, type Marks, readmeDemo, repoFillFields, storyFields, undoValues, undoWithDraft } from "./repo-fill";

/** The demo: a video, an image or a YouTube video (the name and the form field `video` stay from when it could only be a video). */
export type UploadedVideo = {
  kind: "video" | "image" | "youtube"; // youtube: `key` is the video ID, `previewUrl` its thumbnail, nothing is uploaded
  key: string;
  posterKey: string | null;
  fileName: string;
  size: number;
  duration: number | null;
  // Preview from the person's own file (object URLs): no download from R2 is needed. A copied README picture uses its signed link.
  previewUrl: string;
  posterPreviewUrl: string | null;
};
export type LinkedRepo = { url: string; snapshot: RepoSnapshot; suggestions?: RepoSuggestions; demoImages?: string[]; demoYoutube?: string | null };
/** What a fill did: how many fields it set, and what Undo needs (null when it set none). `at` tells two
 * fills apart, so a repeat of the same words is announced again. */
export type Filled = {
  at: number;
  count: number; // fields set from GitHub (a field the AI then took over counts under `ai` only)
  ai: number; // fields the AI draft set
  undo: Partial<ProjectForm> | null;
};
/** Why the AI draft did not arrive (`message` is the server's words); "ai_off" is not shown, it only switches the draft off. */
export type DraftProblem = { code: string; message: string };
const AI_FAILED = "The AI could not write the type, category and story this time. Try again, or write them yourself.";

/** Same rule as the server: trimmed empty text, an empty list or no value counts as missing. */
function isBlank(value: unknown): boolean {
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return value === null || value === undefined;
}

/** `video` and `repo` live outside the form values, so they are checked by presence. */
export function missingFields(
  catalog: Catalog,
  form: ProjectForm,
  video: UploadedVideo | null,
  repo: LinkedRepo | null,
): Set<string> {
  const absent: Record<string, boolean> = { video: !video, repo_url: !repo };
  return new Set(
    catalog.required_fields.filter((field) => absent[field] ?? isBlank(form[field as FormField])),
  );
}

/** The linked repository's address as shown in the box (without https://). */
export const linkedRepoText = (repo: LinkedRepo | null) => repo?.snapshot.html_url.replace(/^https?:\/\//, "") ?? "";

/**
 * A link that is typed and not connected yet (or still being checked) must not be dropped silently
 * on Render: the repository is required, so without it the project cannot be rendered anyway.
 */
export function repoPending(state: ProjectFormState): boolean {
  if (state.repoLinking) return true;
  const typed = state.repoText?.trim() ?? "";
  return typed !== "" && typed !== linkedRepoText(state.repo);
}

/** The server's two date rules, shown while typing (the server checks them again on Render). */
export function dateError(form: ProjectForm): string | null {
  if (form.ongoing && form.finished_on) return "An ongoing project has no finish date";
  if (form.started_on && form.finished_on && form.finished_on < form.started_on) {
    return "The finish date is before the start date";
  }
  return null;
}

function revoke(video: UploadedVideo | null) {
  if (!video) return;
  URL.revokeObjectURL(video.previewUrl);
  if (video.posterPreviewUrl) URL.revokeObjectURL(video.posterPreviewUrl);
}

/** `maxTools`: the catalog's limit for the tools the fill writes (unknown until the catalog has loaded; no fill happens before). */
export function useProjectForm(maxTools?: number) {
  const [form, setForm] = useState<ProjectForm>(EMPTY_FORM);
  const [video, setVideoState] = useState<UploadedVideo | null>(null);
  const [repo, setRepoState] = useState<LinkedRepo | null>(null);
  const [marks, setMarks] = useState<Marks>({}); // the fields still marked "GitHub" or "AI draft"
  const [filled, setFilled] = useState<Filled | null>(null);
  const [writing, setWriting] = useState(false); // the AI draft is being written
  const [problem, setProblem] = useState<DraftProblem | null>(null);
  const [aiOff, setAiOff] = useState(false); // the server said the draft is off: behave as if it were not set up
  const abortRef = useRef<AbortController | null>(null);
  const imageAbortRef = useRef<AbortController | null>(null); // the README picture being copied
  const [copiedKey, setCopiedKey] = useState<string | null>(null); // the demo's key while it is the copied picture
  const pictureKeyRef = useRef<string | null>(null); // the last picture a fill put in the demo; unlike copiedKey, it outlives Remove (dropFill)
  // What is typed in the repository box; null shows the linked repository instead.
  const [repoText, setRepoText] = useState<string | null>(null);
  const [repoLinking, setRepoLinking] = useState(false);
  const videoRef = useRef<UploadedVideo | null>(null);
  const uploadingRef = useRef(false); // the person's own file is uploading: the demo counts as taken
  const setUploading = useCallback((on: boolean) => {
    uploadingRef.current = on;
  }, []);
  // A ref, not state: a second click must be refused before React re-renders the button.
  const submittingRef = useRef(false);

  const setField = useCallback(<K extends FormField>(field: K, value: ProjectForm[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
    setMarks((m) => {
      if (!(field in m)) return m;
      const rest = { ...m }; // edited: no longer the fill's
      delete rest[field];
      return rest;
    });
  }, []);

  const setVideo = useCallback((next: UploadedVideo | null) => {
    revoke(videoRef.current);
    videoRef.current = next;
    setVideoState(next);
  }, []);

  // Also stops a draft still being written and a picture still being copied.
  const dropFill = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    imageAbortRef.current?.abort();
    imageAbortRef.current = null;
    setCopiedKey(null);
    setWriting(false);
    setProblem(null);
    setMarks({});
    setFilled(null);
  }, []);

  // Any new link (or none) drops the fill: see the note at the top.
  const setRepo = useCallback(
    (next: LinkedRepo | null) => {
      setRepoState(next);
      dropFill();
    },
    [dropFill],
  );

  // The AI draft of its fields. Undo gets what they hold now (it puts that back, if the draft marked them):
  // they are locked while it writes, so it cannot change before the answer. `github`: the fields the GitHub
  // step set (Undo keeps their value from before it), `githubTools`: its tool suggestion, which follows the AI's.
  const draft = useCallback(
    async (url: string, github: Partial<ProjectForm>, githubTools: string[]) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setFilled((f) => f && { ...f, undo: undoWithDraft(f.undo, form, github) });
      setProblem(null);
      setWriting(true);
      // The answer, or nothing: sets what the draft wrote and says how many fields that was.
      const finish = (changes: Partial<ProjectForm>) => {
        const ids = Object.keys(changes) as FormField[];
        const taken = ids.filter((id) => id in github).length; // GitHub's fields the AI took over: counted once, as the AI's
        setForm((current) => ({ ...current, ...changes })); // not setField: the draft's own fields stay marked
        setMarks((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, "ai"])) }));
        // Nothing set at all: the fill is "nothing new", so Undo goes and Fill comes back.
        setFilled((f) => f && { ...f, at: Date.now(), count: f.count - taken, ai: ids.length, undo: f.count - taken + ids.length ? f.undo : null });
      };
      try {
        const story = await api.repoStory(url, controller.signal);
        if (controller.signal.aborted) return;
        finish(storyFields(story, { ...form, ...github }, githubTools, maxTools));
      } catch (error) {
        if (controller.signal.aborted) return;
        const code = error instanceof ApiError ? error.code : "network_error";
        if (code === "ai_off") setAiOff(true);
        else setProblem({ code, message: error instanceof ApiError && code !== "network_error" ? error.message : AI_FAILED });
        finish({});
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setWriting(false);
        }
      }
    },
    [form, maxTools],
  );

  // A demo the fill put in: Undo removes it while it is still this one (copiedKey), a new fill replaces it (pictureKeyRef).
  const placeDemo = useCallback(
    (demo: UploadedVideo) => {
      setVideo(demo);
      setCopiedKey(demo.key);
      pictureKeyRef.current = demo.key;
      setFilled((f) => f && { ...f, at: Date.now(), count: f.count + 1, undo: f.undo ?? {} });
    },
    [setVideo],
  );

  // The README's first usable picture goes into the demo if it is still empty when the answer comes.
  // No answer (none usable, or an error): nothing is said and the demo stays empty.
  const copyPicture = useCallback(
    async (urls: string[]) => {
      imageAbortRef.current?.abort();
      const controller = new AbortController();
      imageAbortRef.current = controller;
      try {
        const found = await api.demoImage(urls, controller.signal);
        if (!found) return;
        const picture: UploadedVideo = {
          kind: "image", key: found.key, posterKey: null, fileName: found.file_name, size: found.size,
          duration: null, previewUrl: found.url, posterPreviewUrl: null,
        };
        if (demoAfterPicture(videoRef.current, picture, controller.signal.aborted || uploadingRef.current) !== picture) return;
        placeDemo(picture);
      } catch {
        // stopped, or no picture could be fetched: the demo stays empty
      } finally {
        if (imageAbortRef.current === controller) imageAbortRef.current = null;
      }
    },
    [placeDemo],
  );

  // `next` is passed in, not read from `repo`: Link calls this in the same click that sets it, before `repo` is updated.
  // `withAi`: the server has the AI draft (and has not switched it off), so it follows the rule fill.
  const fill = useCallback(
    ({ url, suggestions, demoImages, demoYoutube }: LinkedRepo, withAi: boolean) => {
      if (!suggestions) return;
      const changes = repoFillFields(suggestions, form);
      const ids = Object.keys(changes) as FormField[];
      setForm((current) => ({ ...current, ...changes })); // not setField: the fill's own fields stay marked
      setMarks(Object.fromEntries(ids.map((id) => [id, "github"]))); // Fill is offered only while no mark is left
      const undo = ids.length ? Object.fromEntries(ids.map((id) => [id, form[id]])) : null;
      setFilled({ at: Date.now(), count: ids.length, ai: 0, undo });
      if (withAi) void draft(url, changes, suggestions.tools);
      // A picture an earlier fill copied goes first (a different repository's, or the same one's after Remove); the person's own file stays.
      const earlier = demoAfterUndo(videoRef.current, pictureKeyRef.current);
      if (earlier !== videoRef.current) setVideo(earlier);
      const readme = readmeDemo(demoYoutube, demoImages);
      if (!readme || videoRef.current || uploadingRef.current) return;
      if ("youtube" in readme) {
        placeDemo({
          kind: "youtube", key: readme.youtube, posterKey: null, fileName: "YouTube", size: 0,
          duration: null, previewUrl: youtubeThumbnail(readme.youtube), posterPreviewUrl: null,
        });
      } else void copyPicture(readme.images);
    },
    [form, draft, copyPicture, placeDemo, setVideo],
  );

  const undoFill = useCallback(() => {
    setForm((current) => ({ ...current, ...undoValues(filled?.undo ?? null, marks) }));
    const kept = demoAfterUndo(videoRef.current, copiedKey);
    if (kept !== videoRef.current) setVideo(kept);
    dropFill();
  }, [filled, marks, copiedKey, setVideo, dropFill]);

  // "Try again": only the AI part, as after the Fill button.
  const retryDraft = useCallback(() => {
    // The fields still marked "GitHub" are the earlier fill's: the draft builds on them.
    const github = Object.fromEntries(Object.entries(marks).filter(([, by]) => by === "github").map(([field]) => [field, form[field as FormField]]));
    if (repo) void draft(repo.url, github, repo.suggestions?.tools ?? []);
  }, [repo, draft, marks, form]);

  const reset = useCallback(() => {
    submittingRef.current = false;
    setForm(EMPTY_FORM);
    setVideo(null);
    setRepo(null); // also clears the marks and the fill
    setRepoText(null);
    setRepoLinking(false);
    setAiOff(false);
  }, [setVideo, setRepo]);

  // Runs when the page is hidden (another page of the site opened, including the new project's
  // page after Render) and on unmount.
  useLayoutEffect(() => reset, [reset]);

  /**
   * Render: sends everything in one request. After success the lock stays on until the page is
   * left (reset), so the same form cannot create a second project.
   */
  const submit = useCallback(async (): Promise<Project> => {
    if (submittingRef.current) throw new ApiError(409, "busy", "Already rendering");
    submittingRef.current = true;
    imageAbortRef.current?.abort(); // a picture that arrives now would be left out of the request
    try {
      return await api.createProject({
        ...form,
        video: video?.kind === "video" ? { key: video.key, file_name: video.fileName, duration_seconds: video.duration } : null,
        image: video?.kind === "image" ? { key: video.key, file_name: video.fileName } : null,
        youtube_id: video?.kind === "youtube" ? video.key : null,
        poster_key: video?.posterKey ?? null,
        repo_url: repo?.url ?? null,
      });
    } catch (error) {
      submittingRef.current = false; // nothing was created: the person may fix and try again
      throw error;
    }
  }, [form, video, repo]);

  return {
    form, video, demoFromGitHub: !!video && video.key === copiedKey, setUploading, repo, repoText, repoLinking, marks, filled, writing, problem, aiOff,
    setField, setVideo, setRepo, setRepoText, setRepoLinking, fill, retryDraft, undoFill, submit,
  };
}

export type ProjectFormState = ReturnType<typeof useProjectForm>;
