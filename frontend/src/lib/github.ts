// "Continue with GitHub" and "Connect GitHub" (accounts step 4). Both are plain links: the browser
// goes to the API, which sends it on to GitHub and, after GitHub, back to a page of this site with
// ?github=<code> when there is something to say.

/** Where the GitHub button points: the API's start, with the page to return to. */
export function githubStart(next: string, mode: "login" | "signup" | "connect" = "login"): string {
  const query = new URLSearchParams({ next });
  if (mode !== "login") query.set("mode", mode);
  return `/api/v1/auth/github/start?${query}`;
}

// The API sends only these codes (no free text in addresses); anything else shows nothing.
const MESSAGES: Record<string, { text: string; ok?: boolean }> = {
  connected: { text: "GitHub connected. You can now log in with GitHub too.", ok: true },
  // The account with this email may already be connected to another GitHub account; then its profile
  // offers no Connect GitHub, so the text names both ways in.
  email_taken: {
    text: "This email already has an account. Log in with your password, or with the GitHub account connected to it. An account without GitHub can connect it on its profile.",
  },
  no_email: { text: "Your GitHub account has no verified email. Add one on GitHub, or sign up with email." },
  in_use: { text: "This GitHub account is already connected to another Prostagram account." },
  session_changed: { text: "You were logged out while GitHub was open. Log in and try again." },
  cancelled: { text: "GitHub sign-in was cancelled." },
  failed: { text: "Signing in with GitHub did not work. Try again." },
};

export function githubMessage(code: string | string[] | undefined) {
  const key = Array.isArray(code) ? code[0] : code;
  return key && Object.hasOwn(MESSAGES, key) ? MESSAGES[key] : null;
}
