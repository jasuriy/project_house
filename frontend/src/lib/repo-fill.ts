import type { FormField, ProjectForm, RepoStory, RepoSuggestions } from "./api";

/** Who filled a field: it carries that chip until the person edits it. */
export type Marks = Partial<Record<FormField, "github" | "ai">>;

/** The five fields the AI drafts from the README. */
export const AI_FIELDS = ["project_type", "category", "problem", "how_it_works", "outcome"] as const satisfies readonly FormField[];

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

/** The AI fields the draft left empty (the README did not say), as opposed to ones skipped for holding the same value. */
export function storyGaps(story: RepoStory): (typeof AI_FIELDS)[number][] {
  return AI_FIELDS.filter((key) => !story[key]?.trim());
}

/** The fields the AI's draft changes: empty or null values leave the field as it was, and so does an equal one. */
export function storyFields(story: RepoStory, form: ProjectForm): Partial<ProjectForm> {
  const fields: Record<string, string> = {};
  for (const key of AI_FIELDS) {
    const value = story[key];
    if (value?.trim() && value !== form[key]) fields[key] = value;
  }
  return fields as Partial<ProjectForm>;
}

/** The demo once the README picture has arrived: it fills only an empty demo, and not after the fill was undone or replaced (`stale`). */
export const demoAfterPicture = <T>(demo: T | null, picture: T, stale: boolean): T | null => (demo === null && !stale ? picture : demo);

/** The demo after Undo: the copied picture goes, anything the person put there since (another key) stays. */
export const demoAfterUndo = <T extends { key: string }>(demo: T | null, copiedKey: string | null): T | null =>
  demo && demo.key === copiedKey ? null : demo;
