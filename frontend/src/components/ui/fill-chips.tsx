import { LoaderCircle } from "lucide-react";

const chip = "inline-flex items-center gap-[4px] rounded-full border border-sage-line px-[8px] py-px text-[11px] font-semibold leading-[1.5] text-primary-ink";

/** Marks a box (or the photo) the GitHub fill set, until it is edited. */
export function GitHubChip() {
  return (
    <span className={`${chip} bg-chip`}>
      <span className="sr-only">filled from </span>
      GitHub
    </span>
  );
}

/** Marks a box the AI's draft from the README set, until it is edited. */
export function AiDraftChip() {
  return (
    <span className={`${chip} bg-action`}>
      <span className="sr-only">drafted by </span>
      AI draft
    </span>
  );
}

/** Shown in place of the mark while the AI writes the field (the box itself is locked and shows bars). */
export function WritingChip() {
  return (
    <span className={`${chip} bg-card`}>
      <LoaderCircle size={11} strokeWidth={2.5} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      Writing
    </span>
  );
}
