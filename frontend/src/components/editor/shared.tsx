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
  /** The "GitHub" chip for a field the repository fill set and the person has not edited, else undefined. */
  chip: (field: FormField) => ReactNode;
};
