/** Marks a box (or the photo) the GitHub fill set, until it is edited. */
export function GitHubChip() {
  return (
    <span className="inline-flex items-center rounded-full border border-sage-line bg-chip px-[8px] py-px text-[11px] font-semibold leading-[1.5] text-primary-ink">
      <span className="sr-only">filled from </span>
      GitHub
    </span>
  );
}
