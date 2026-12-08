"use client";

import type { ReactNode } from "react";
import type { Catalog, FormField, ProjectForm } from "@/lib/api";

// What every section of the upload page (U5) receives.

export type SectionProps = {
  form: ProjectForm;
  setField: <K extends FormField>(field: K, value: ProjectForm[K]) => void;
  catalog: Catalog;
  /** The message for a field after Render found a problem with it, or null. */
  errorFor: (field: string) => string | null;
  /** The chip of a field: "Writing" while the AI writes it, "GitHub" or "AI draft" until the person edits it, else undefined. */
  chip: (field: FormField) => ReactNode;
  /** True while the AI writes this field: its box is locked and shows the waiting look. */
  busy: (field: FormField) => boolean;
};
