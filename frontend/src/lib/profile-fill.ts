import type { ProfileSuggestions } from "./api";

/** The Edit profile box each GitHub suggestion goes into (the photo is not text; it has its own path). */
const BOX_OF = { display_name: "name", bio: "bio", company: "company", location: "location", public_email: "email" } as const;
export type FillId = (typeof BOX_OF)[keyof typeof BOX_OF];

/** The text boxes the fill changes, by box id: GitHub has a value that differs from the box's own now. */
export function fillFields(suggestions: ProfileSuggestions, current: Record<FillId, string>): Partial<Record<FillId, string>> {
  const fields: Partial<Record<FillId, string>> = {};
  for (const [key, id] of Object.entries(BOX_OF)) {
    const value = suggestions[key as keyof typeof BOX_OF];
    if (value !== null && value !== current[id]) fields[id] = value;
  }
  return fields;
}
