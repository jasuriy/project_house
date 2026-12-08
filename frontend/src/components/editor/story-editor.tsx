"use client";

import { BookOpen } from "lucide-react";
import { STORY } from "@/components/page/parts";
import { Field, FormSection, TextAreaField } from "@/components/ui/form";
import type { SectionProps } from "./shared";

const PLACEHOLDER = {
  problem: "Who has the problem, and what does it cost them?",
  how_it_works: "The main idea, in a sentence or two",
  outcome: "What changed: a number, a before and after, what people can do now",
} as const;

/** The story: the three parts of the project page's story card, side by side. */
export function StoryEditor({ form, setField, catalog, errorFor, chip, busy, note }: SectionProps & { note: string | null }) {
  return (
    <FormSection id="story" icon={BookOpen} title="The story">
      {/* On desk each field spans two rows of the grid and takes them as a subgrid, so the three label rows
          share one height (a chip can wrap one label to two lines) and the boxes line up. */}
      <div className="grid grid-cols-3 gap-x-[16px] max-desk:grid-cols-1 max-desk:gap-y-[16px] desk:[&>div]:row-span-2 desk:[&>div]:grid desk:[&>div]:grid-rows-subgrid">
        {STORY.map((step) => (
          <Field
            key={step.field}
            id={step.field}
            label={step.title}
            optional={step.field === "how_it_works"}
            missing={!!errorFor(step.field)}
            aside={chip(step.field)}
            count={{ value: (form[step.field] ?? "").length, max: catalog.text_limits[step.field] }}
          >
            <TextAreaField
              id={step.field}
              rows={6}
              value={form[step.field]}
              maxLength={catalog.text_limits[step.field]}
              placeholder={PLACEHOLDER[step.field]}
              invalid={!!errorFor(step.field)}
              busy={busy(step.field)}
              onChange={(v) => setField(step.field, v)}
            />
          </Field>
        ))}
      </div>
      {note && <p className="text-cap text-muted">{note}</p>}
    </FormSection>
  );
}
