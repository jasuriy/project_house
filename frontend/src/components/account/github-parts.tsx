import { Check, TriangleAlert } from "lucide-react";
import { GitHubIcon } from "@/components/ui/icons";

// The GitHub button and the "or" line of the login and sign-up cards (approved mockup, #github view),
// and the message a return from GitHub can bring.

export function GitHubButton({ href }: { href: string }) {
  return (
    // A plain <a>: the API answers with a redirect to GitHub, which needs a full page load.
    <a
      href={href}
      className="inline-flex h-[44px] w-full items-center justify-center gap-[10px] rounded-[10px] border border-field-line bg-card text-body font-medium text-ink outline-none transition-colors hover:border-field-hover hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-primary"
    >
      <GitHubIcon size={18} />
      Continue with GitHub
    </a>
  );
}

export function OrLine() {
  return (
    <p className="flex items-center gap-[12px] text-cap text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
      or
    </p>
  );
}

/** What a return from GitHub says: red for a problem, the badge colours for "connected". */
export function GitHubNotice({ text, ok }: { text: string; ok?: boolean }) {
  return (
    <p
      role={ok ? "status" : "alert"}
      className={`flex gap-[8px] rounded-[10px] border px-[12px] py-[10px] text-body ${
        ok ? "border-sage-line bg-badge text-primary-ink" : "border-danger-line bg-danger-bg text-danger"
      }`}
    >
      {ok ? (
        <Check size={16} strokeWidth={2} aria-hidden="true" className="mt-[3px] shrink-0" />
      ) : (
        <TriangleAlert size={16} strokeWidth={2} aria-hidden="true" className="mt-[3px] shrink-0" />
      )}
      {text}
    </p>
  );
}
