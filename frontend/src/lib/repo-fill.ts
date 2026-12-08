import type { ProjectForm, RepoSuggestions } from "./api";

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

/** What Undo puts back: only the fields still marked "GitHub"; a field the person edited stays as typed. */
export function undoValues(undo: Partial<ProjectForm> | null, marked: string[]): Partial<ProjectForm> {
  return Object.fromEntries(Object.entries(undo ?? {}).filter(([field]) => marked.includes(field)));
}
