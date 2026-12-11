import type { FormField, ProjectForm, RepoStory, RepoSuggestions } from "./api";

/** Who filled a field: it carries that chip until the person edits it. */
export type Marks = Partial<Record<FormField, "github" | "ai">>;

/** The fields the AI drafts from the README; `tools` is a list, the others are text. */
export const AI_FIELDS = ["project_type", "category", "problem", "how_it_works", "outcome", "short_description", "tools"] as const satisfies readonly FormField[];
export const AI_TEXT_FIELDS = AI_FIELDS.filter((field) => field !== "tools");

const same = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => v === b[i]) : a === b;

/**
 * The form fields the fill changes: GitHub has a value that differs from the form's own now. Null and
 * empty lists are skipped, so GitHub knowing nothing never wipes what the person chose. Every field is
 * replaced except Deliverables: "Source code" is added to what is chosen, nothing is removed.
 */
export function repoFillFields(suggestions: RepoSuggestions, form: ProjectForm): Partial<ProjectForm> {
  const { name, short_description, license, status, started_on, languages, tools } = suggestions;
  const deliverables = [...form.deliverables, ...suggestions.deliverables.filter((d) => !form.deliverables.includes(d))];
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries({ name, short_description, license, status, started_on, languages, tools, deliverables })) {
    if (value === null || (Array.isArray(value) && value.length === 0)) continue;
    if (!same(value, form[key as keyof ProjectForm])) fields[key] = value;
  }
  return fields as Partial<ProjectForm>;
}

/** What Undo puts back: only the fields still marked (GitHub or AI); a field the person edited stays as typed. */
export function undoValues(undo: Partial<ProjectForm> | null, marks: Marks): Partial<ProjectForm> {
  return Object.fromEntries(Object.entries(undo ?? {}).filter(([field]) => field in marks));
}

/** The text fields the draft left empty (the README did not say), as opposed to ones skipped for holding the same value. Tools are never a gap: many READMEs name none. */
export function storyGaps(story: RepoStory): (typeof AI_TEXT_FIELDS)[number][] {
  return AI_TEXT_FIELDS.filter((key) => !story[key]?.trim());
}

/** AI names first, then GitHub's, once each whatever the case (the first spelling stays), at most `max`. */
export function mergeTools(ai: string[], github: string[], max?: number): string[] {
  const seen = new Set<string>();
  return [...ai, ...github].filter((tool) => !seen.has(tool.toLowerCase()) && !!seen.add(tool.toLowerCase())).slice(0, max);
}

/**
 * The fields the AI's draft changes: empty or null values leave the field as it was, and so does an equal one.
 * `form` is the form as the GitHub step leaves it; the AI's tools go before `githubTools` (the suggestion's), and
 * an AI with no tools leaves the field alone.
 */
export function storyFields(story: RepoStory, form: ProjectForm, githubTools: string[] = [], maxTools?: number): Partial<ProjectForm> {
  const fields: Record<string, unknown> = {};
  for (const key of AI_TEXT_FIELDS) {
    const value = story[key];
    if (value?.trim() && value !== form[key]) fields[key] = value;
  }
  if (story.tools.length > 0) {
    const tools = mergeTools(story.tools, githubTools, maxTools);
    if (!same(tools, form.tools)) fields.tools = tools;
  }
  return fields as Partial<ProjectForm>;
}

/**
 * What Undo holds when the AI step starts: the AI fields as they are now, except the ones GitHub just
 * filled (`github`), which keep the value from before the GitHub step that `undo` already has.
 */
export function undoWithDraft(undo: Partial<ProjectForm> | null, form: ProjectForm, github: Partial<ProjectForm>): Partial<ProjectForm> {
  const before = AI_FIELDS.filter((field) => !(field in github)).map((field) => [field, form[field]]);
  return { ...undo, ...Object.fromEntries(before) };
}

/** The demo once the README picture has arrived: it fills only an empty demo, and not after the fill was undone or replaced (`stale`). */
export const demoAfterPicture = <T>(demo: T | null, picture: T, stale: boolean): T | null => (demo === null && !stale ? picture : demo);

/** The demo after Undo: the copied picture goes, anything the person put there since (another key) stays. */
export const demoAfterUndo = <T extends { key: string }>(demo: T | null, copiedKey: string | null): T | null =>
  demo && demo.key === copiedKey ? null : demo;
