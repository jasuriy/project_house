# Part B build inspection: author details and the Edit profile page (2026-11-29)

Scope: only the new, uncommitted Part B work (`docs/specs/2026-11-29-author-details-part-b.md`).
Read-only. The caller had already verified these, and I did not re-run them: backend pytest, ruff,
frontend lint/tsc/test/build, live vs mockup within 1px, the full Save round trip, Tab order and
390 sideways scroll. Also accepted before this review and not reported: the GitHub link arrow, the
success-notice check icon, the email error wording, and the spec's DEFERRED items.

Method: I read the diff and the new files. I ran the app locally against the test DB (re-seeded with
`seed_profiles_b2.py`). Playwright drove the browser with a route guard. Every non-GET request to
`/api/v1/**` was answered by a mock (422, 401, network failure, or a 200 echo of `GET /auth/me`),
so no write reached the server. The only refused requests sent with curl were a PUT with a foreign
Origin (403) and a PUT without a cookie (401). I ran ProfileEdit edge cases offline, by importing the
schema with no DB. ui-ux-pro-max guidelines are cited per finding. Where the database had nothing
relevant, the reasoning is marked as my own.

Temporary screenshots (scratchpad, may be cleared):
`C:\Users\HP\AppData\Local\Temp\claude\390d087a021edb9c\b3208616-ebb7-463a-b05d-de381d1d4a22\scratchpad\insp-*.png`.
Every finding also carries a measured number or a `path:line`, so it stands without them.

## Summary

1. After Save, the first Back (the page's Back link and the browser's) lands on the same profile. The visitor has to press Back twice to leave.
2. On a phone, any message next to Save squeezes the button to 113px and wraps "Save changes" onto two lines.
3. The Open to work checkbox is a 20x20 target with a separate 103x19 label. The 44px row the design notes promise does not toggle anything.
4. A session that expired while editing shows "Log in first" with no link and no way to keep the typed values.
5. Server errors for Headline, Bio, Company and Location are routed to fields that have no message slot. Focus jumps and nothing is shown. Latent today.

## Findings

### 1. [MAJOR] After Save, Back returns to the same profile

- Page: `/u/<username>?saved=1`, the Back link and the browser Back button.
- What is wrong:
  - [V] Mocked-success flow: `/` -> `/u/jasurbek` -> Edit profile -> Save (PUT answered by the mock).
    The history then ends `/`, `/u/jasurbek`, `/u/jasurbek?saved=1`. `router.replace` swapped out the
    edit entry, but the pre-edit profile entry stays behind it (`edit-profile-form.tsx:89`).
  - [V] First click on Back: `http://localhost:3000/u/jasurbek`, the same profile without the notice.
    Second click: `/`.
  - [D] Cause: `back-link.tsx:23-29` `readingEntryBefore` takes the entry just before the current one
    whenever it is a reading page, and `/u/jasurbek` is one. It does not care that this is the page
    already on screen.
  - [V] In dev the traverse refetched the page (`GET /u/jasurbek?_rsc=...`). Old data on Back was not
    observed and is not claimed. Production behaviour is [U]. Cheapest check: a real save on the
    preview build, then Back.
- Why it matters: the visitor presses Back, sees the page they are already on, and thinks Back is broken.
- Guideline: ui-ux-pro-max ux "Back Button" (Navigation, High): "Users expect back to work predictably... Don't break browser/app back button behavior."
- Fix: in `readingEntryBefore`, walk back past every entry whose `pathname` equals the current
  `location.pathname` (here `?saved=1` vs no query), and return the first reading page before them.
  That makes the in-page Back go to `/` in one click. It also means "Back from a profile after
  Save" behaves like "Back from a profile".
- Owner decision: the browser's own Back button will still step once onto the old profile entry.
  Should Save go back to the existing profile entry instead of adding one? That means
  `navigation.traverseTo(entryBeforeEdit)` plus a refresh, with the notice carried in state rather than
  `?saved=1`. Recommended answer: yes, if the entry before the edit page is the owner's own profile.
  Otherwise keep `router.replace`.

### 2. [MAJOR] On a phone, Save shrinks and wraps when a message appears beside it

- Page: `/settings/profile` at 390, the row holding Save and the form message.
- What is wrong:
  - [V] With a network failure (route aborted) at 390, the Save button is 113 x 44 px at x=16 and its
    label is on two lines ("Save" / "changes"). The alert "Could not reach Prostagram. Check your
    connection and try again." is 213 x 117 px beside it, four lines.
  - [V] With no message the button is 155 px wide.
  - [V] With the short 401 text the button keeps 155 px (alert 131 x 45).
  - [D] Cause: `edit-profile-form.tsx:220` is `flex items-center gap-[16px]` with no wrap, and
    neither the button nor the alert stops shrinking. `SubmitButton` (`auth-forms.tsx:100-114`) has no
    `shrink-0` / `whitespace-nowrap`. The sign-up and login forms never hit this because there the
    button is `w-full` and the alert sits above it.
  - Screenshot: `...\scratchpad\insp-offline-390-row.png`.
- Why it matters: the main action of the page changes shape and reads as broken exactly when something has gone wrong.
- Guideline: no ui-ux-pro-max match for "button text wrap" (the search returned unrelated rows). This is my own judgment.
- Fix: put the alert on its own full-width line above the button, the way the sign-up and login
  forms do (`<FormAlert>` before `<SubmitButton>`, row `flex flex-col items-start gap-[12px]`).
  Alternatively, keep it beside the button from 640 px up (`sm:flex-row`) and add
  `shrink-0 whitespace-nowrap` to the button through its `className`.

### 3. [MINOR] The Open to work checkbox target is 20px. The 44px row is not clickable.

- Page: `/settings/profile`, the Open to work row.
- What is wrong:
  - [V] At 390: checkbox 20 x 20 px, label 103 x 19 px. The surrounding row is a `DIV` of 294 x 74 px.
  - [V] A click in the row to the right of the label does not toggle the checkbox, and neither does a
    click on the hint line.
  - [D] `edit-profile-form.tsx:153-171`: `<label htmlFor="open">` wraps only the words, and the
    `min-h-[44px]` div is not a label.
  - `docs/design/profile-details/design-notes.md` says "the 20 px checkbox, whose whole label row is
    the 44 px target". That is not what was built.
  - The codebase's own phone rule is 44 px: the `.tap` utility in `globals.css` and
    `max-sm:h-[44px]` on 40 px buttons.
- Why it matters: on a phone the only control in the "About you" card that is not a text box is the hardest one to hit.
- Guideline: ui-ux-pro-max ux "Touch Target Size" (Touch, High): 44pt iOS / 48dp Android. Web minimum
  per WCAG 2.2 "Target Size (Minimum)" is 24 CSS px. The 20 px box fails both. The project rule is 44.
- Fix: make a `<label htmlFor="open" className="flex min-h-[44px] items-start gap-[12px] cursor-pointer">`
  wrap the checkbox and the "Open to work" text. Keep the hint `<p id="open-hint">` outside the
  label and linked with `aria-describedby`, as now. Then correct the design note.

### 4. [MINOR] An expired session shows "Log in first" with no way forward

- Page: `/settings/profile`, Save after the session ended (or after logging out in another tab).
- What is wrong:
  - [V] With a mocked 401, the alert next to Save reads "Log in first" and contains 0 links. Focus
    stays on Save.
  - [D] `edit-profile-form.tsx:103-104` shows `error.message` raw. The message comes from
    `dependencies.py:28`.
  - [D] Reaching the login page means leaving the form, and all typed values are lost, because the
    form state lives only in `useState`.
- Why it matters: the person cannot finish, and the obvious recovery throws away what they typed.
- Guideline: ui-ux-pro-max ux "Error Placement" (Forms, High) covers field errors only. For form-level recovery there was no match, so this is my own judgment.
- Fix: for `status === 401`, show "Your session has ended. Log in again, then save." with a link to
  `/login?next=%2Fsettings%2Fprofile`. Before following it, write the current values to
  `sessionStorage` (try/catch). `startValues` reads them back once, then clears them.
- Owner decision: is keeping unsaved values across a re-login worth the extra code for a rare case? Recommended answer: yes for the link (one line). The `sessionStorage` part is optional.

### 5. [MINOR] Server errors for Headline, Bio, Company and Location are never shown (latent)

- Page: `/settings/profile`.
- What is wrong:
  - [V] With a mocked `422 "headline: Value error, use at most 80 characters"`: focus moves to
    `#headline`, but `aria-invalid` is null, `aria-describedby` is still `headline-limit`, there is no
    `#headline-message`, and no text appears.
  - [D] `edit-profile-form.tsx:97-101` accepts any id in `FIELDS` (`:20`), but only Name (`:113`) and
    Public email (`:196-202`) pass `message`, `invalid` and `describedBy`. The other four fields
    (`:125`, `:139`, `:175`, `:186`) have no message slot.
  - Reachability today [D]:
    - The client `maxLength` uses the same catalog numbers as the server (`catalog.py` PROFILE_LIMITS).
    - Server cleaning only shortens text (`schemas.py` `_clean_text`).
    - The browser counts UTF-16 units, which is stricter than Python `len()`.
    - [V] The server accepts 80 emoji in a headline, which the browser would cap at 40.
    - So the UI cannot trigger it now. It goes live the first time the server rejects instead of
      cleaning, for example if the DEFERRED zero-width/bidi item is done as a rejection.
  - Screenshot: `...\scratchpad\insp-headline-422-1440.png`.
- Why it matters: when it happens, Save looks like it did nothing, and focus jumps for no visible reason.
- Guideline: ui-ux-pro-max ux "Error Placement" (Forms, High): "Each invalid field needs an inline error connected to that field... reference it with aria-describedby."
- Fix: pass `message={shown.X}`, `invalid={!!shown.X}` and `describedBy="X-message"` to all six
  fields (Headline and Bio keep `hintId` for the valid state). Or, smaller: in the catch branch,
  fall back to `setAlert(failure.message)` when the field has no message slot.

### 6. [MINOR] "Profile saved." stays in the address and reappears on reload

- Page: `/u/<username>?saved=1`.
- What is wrong:
  - [V] After a reload of `/u/jasurbek?saved=1`, the owner still sees "Profile saved.".
  - [D] The same happens for a bookmark, a copied link opened later, or a hand-typed `?saved=1`
    (`u/[username]/page.tsx:46-47`). The notice claims a save that did not just happen. Visitors
    never see it ([V], tested logged out and as another user).
- Why it matters: a success message that appears without an action teaches people to ignore it.
- Guideline: ui-ux-pro-max ux "Success Feedback" (Interaction, Medium): confirm a completed action. The persistence aspect is my own judgment (no match for URL state).
- Fix: once the notice has rendered, drop the parameter without a navigation, using a tiny client
  child of the notice:
  `useEffect(() => { const u = new URL(location.href); u.searchParams.delete("saved"); history.replaceState(history.state, "", u); }, [])`.
  Keep `history.state`, because the Next router stores its own data there. The same pattern would
  suit `?github=`, which is older work and out of scope.

### 7. [MINOR] After Save, focus is lost and the notice is probably not announced

- Page: `/u/<username>?saved=1` right after Save.
- What is wrong:
  - [V] After the mocked-success navigation, `document.activeElement` is `BODY`.
  - [D] The notice is `role="status"` (`github-parts.tsx:32`). It is rendered with its text already
    in place on a new route, not inserted into a live region that already existed.
  - [U] Whether NVDA or VoiceOver reads "Profile saved." in that case. Cheapest check: one NVDA run of
    Save. Next's route announcer reads the page title or h1, which is "Jasurbek", not the outcome.
- Why it matters: a screen-reader user presses Save and may hear only the person's name, with no confirmation.
- Guideline: ui-ux-pro-max ux "Contextual Live Badge Updates" (Accessibility, High): announce one meaningful status message without moving focus.
- Fix: give the notice `tabIndex={-1}` and focus it once on mount when `saved` is set. It is the
  first thing in `main` after Back, so this also puts keyboard users at the top of the result.

### 8. [MINOR] The Bio box invites paragraphs and then silently joins them

- Page: `/settings/profile` Bio, and the profile's bio line.
- What is wrong:
  - [D] Bio is a resizable multi-line `<textarea>` (`edit-profile-form.tsx:140-148`). Enter inserts a
    new line, and the counter counts it.
  - [V] The server turns every run of whitespace into one space (`_clean_text`; offline check
    `"  a\n\n b \t c "` -> `"a b c"`).
  - The spec records "Bio is one paragraph" as a choice, but nothing on the page says so. A person
    who writes two paragraphs sees one run-on line after Save.
- Why it matters: what the person typed and what the profile shows differ, with no warning.
- Guideline: no ui-ux-pro-max match (searched "line breaks textarea"). This is my own judgment.
- Fix: in the Bio `onChange`, replace `\n` with a space (so the counter and the result agree), or
  block Enter in that box. Optionally add the hint "One short paragraph."

### 9. [MINOR] Name, Company and Location cut pasted text without saying so

- Page: `/settings/profile`.
- What is wrong:
  - [D] `maxLength` is 60 on Name (`:120`), Company (`:182`) and Location (`:192`), but these fields
    have no counter and no screen-reader description of the limit.
  - Headline and Bio get both, as a visible counter and the sr-only "Up to N characters."
    (`:135-137`, `:149-151`).
  - A 70-character company pasted in is silently cut to 60.
- Why it matters: the end of the text disappears and the person may not notice until it is on the public profile.
- Guideline: no ui-ux-pro-max match for limits (searched "character counter", then "input max length", which returned "Input Types"). This is my own judgment.
- Fix: give these three fields the same sr-only "Up to 60 characters." through `hintId`. A visible
  counter is optional, because 60 is rarely reached. At minimum keep the pattern consistent for
  screen readers.

### 10. [MINOR] Bio and headline lines are about 100 characters long, against the target's 72

- Page: `/u/<username>`, the head band.
- What is wrong:
  - [V] At 1440 the bio box is 720 px wide (`max-w-[720px]`, `profile-head.tsx:53`; the headline uses
    the same value at `:50`). Its first line holds 100 characters, then an orphan second line
    "the side." (9 characters).
  - [V] At 1920 the box is still 720 px at 17 px text.
  - `design-notes.md` (Profile head diagram) specifies "bio, 15px, ink-2, at most 72 characters a line".
  - `profile.html:125` also uses `720px`, so the mockup has the same slip, and "within 1px of the
    mockup" does not cover it.
- Why it matters: long lines and a one-word last line are harder to read and look unbalanced in the most-read part of the band.
- Guideline: no ui-ux-pro-max match for line length. The 45-75 character measure is general typography practice. The 72 limit is the design's own rule.
- Fix: `max-w-[65ch] [text-wrap:pretty]` on the bio, and the same `max-w` on the headline (it scales
  with the 15/17 px step at 1920). Update `profile.html:124-125` to match.

### 11. [MINOR] On a phone, Edit profile is 40px tall, while the codebase's 40px buttons grow to 44

- Page: `/u/<username>` at 390, owner.
- What is wrong:
  - [V] Edit profile measures 122 x 40 px at 390.
  - [D] The codebase's 40 px buttons add `max-sm:h-[44px]`: `parts.tsx:31` `primaryButton` and
    `account-nav.tsx:9` `quietButton`. Edit profile (`profile-head.tsx:118`) does not.
- Why it matters: it is the owner's main action on their own profile, and it is the one control below the phone target size.
- Guideline: ui-ux-pro-max ux "Touch Target Size" (Touch, High). The project rule is 44 px.
- Fix: add `max-sm:h-[44px]` to the class.

### 12. [MINOR] Fragile code

- Files: `edit-profile-form.tsx`, `profile-head.tsx`, `github-parts.tsx`.
- What is wrong:
  - [V] `FIELD_OF.display_name` (`edit-profile-form.tsx:26`) is dead code. `readFailure` already
    maps `display_name` to `name` (`auth-forms.tsx:31`), so two places own one mapping. Map all
    server names in one place.
  - [V] `GitHubNotice` (`github-parts.tsx:29`) now renders a notice that has nothing to do with GitHub
    ("Profile saved."). Rename it to `Notice` and keep the GitHub texts in `githubMessage`.
  - [V] The Edit profile class (`profile-head.tsx:118`) is a hand copy of the `GitHubButton` look,
    with raw `#d3d1e0` and `#a9a7c0` (the same raw values appear in 13 places in `src`). Add a shared
    `secondaryButton` constant next to `primaryButton` in `parts.tsx`, with `--color-control-line` and
    `--color-control-line-hover` tokens, so the next change is made once.
- Why it matters: the next notice, button or error mapping will drift from the others.
- Fix: as listed. This touches no behaviour.

### 13. [MINOR] The public email check accepts addresses that cannot exist

- Backend: `backend/app/accounts/schemas.py` `PUBLIC_EMAIL`.
- What is wrong:
  - [V] Offline: `.@-.-` is accepted and would be shown as a `mailto:` link. `a@b..c`, a zero-width
    space and non-ASCII are rejected.
  - [D] There is no security impact. The character set still cannot carry `?`, `&`, `%` or `,`, so
    the mailto injection the spec guards against stays closed.
- Why it matters: a typo-shaped address on a public profile looks careless. This is low severity.
- Fix: `^[A-Za-z0-9._+-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$`, plus no
  leading, trailing or double dot before the `@`. Add `.@-.-` to the test list.

## Proposed type scale (the new pages already follow it)

Measured [V] on `/settings/profile` and the profile band at 1440. The steps are 13 / 15 / 17 / 40
(17 / 25.5 for the logo). No fractional or near-duplicate sizes were found. The scale below is what
is already in use. No change is proposed.

| Role | Size / line-height / weight (1440) | 1920 | Where |
|---|---|---|---|
| Page title | 40 / 44 / 700 | 56 | "Edit profile", profile name |
| Section / card title | 17 / 28 / 600 | 21 | "About you", "Details" |
| Lead line | 17 / 25.5 / 500 | 21 | headline |
| Handle | 17 / 25.5 / 400 muted | 21 | @username |
| Body / input | 15 / 22.5 / 400 | 17 | inputs, facts, notice |
| Long text | 15 / 24 / 400 | 17 | bio, textarea |
| Label | 13 / 20 / 500 | 15 | field labels |
| Caption / hint / counter | 13 / 20 / 400 | 15 | hints, counters |
| Badge | 13 / 20 / 600 | 15 | Open to work |
| Small button | 13 / 19.5 / 600 (raw 13px) | 13 | Edit profile, header buttons |

One inconsistency, which I am not reporting as a finding: the checkbox label "Open to work" is
15 / 500 while field labels are 13 / 500. That is a normal inline-checkbox convention.

## Proposed spacing / radius set

| Token | Value | Status |
|---|---|---|
| Card radius | 16 | in use (`card`) |
| Control radius | 10 (inputs, Save), 8 (small buttons) | in use |
| Control border | `#d3d1e0`, hover `#a9a7c0` | raw hex in 13 places: make tokens (finding 12) |
| Card padding | `p-pi` 24 / 32 | in use |
| Field gap | 16 (inside a section), 6 (label to box) | in use |
| Column gap | `gap-gc` 16 / 24 | in use |
| Button height | 40 desktop, 44 phone | Edit profile misses the phone step (finding 11) |

## Checked and fine

- Security:
  - [V] PUT with a foreign Origin returns 403 (`main.py:34` lists PUT in `CHANGES_DATA`).
  - [V] PUT without a cookie returns 401.
  - [V] Extra keys `username`, `email`, `id`, `github_login` and `avatar_url` are dropped by
    `ProfileEdit` (`model_dump` keys are only the 7 form fields). `update_profile` writes only to
    the session user's own row ([D] `service.py`, `router.py`). One person cannot change another's
    profile.
  - [V] `GET /users/jasurbek` carries `public_email` and never the login email.
  - [V] The mailto `href` is exactly `mailto:jasurbek@techsphere.uz`.
  - [D] All new text is rendered as React text nodes, so there is no HTML injection.
  - [D] `open_to_work: "yes"` is coerced to true by pydantic lax mode. That is harmless.
- Backend:
  - [V] `expire_on_commit=False` (`db.py:29`), so returning `Me` after commit does not lazy-load.
  - [D] `current_user` and `DbSession` share one `get_session` per request.
  - [V] Migration 0008 is additive, with a server default false.
  - [V] `safe_next` allows `/settings/profile`.
  - [D] The frontend `safeNext` accepts any same-origin path, so login comes back to the page.
- Logged out:
  - [V] `/settings/profile` redirects to `/login?next=%2Fsettings%2Fprofile`.
  - [V] Visitors and other logged-in people see no "Profile saved." and no Edit profile.
- Empty account: [V] Dilnoza's Edit page opens with the name filled, other fields empty, the box
  unticked, and Back falling back to `/u/dilnoza`.
- Unknown account state: [D] the page throws to the error page instead of opening an empty form that
  would overwrite the details (`settings/profile/page.tsx:30`).
- Shared component changes ([D] by reading every caller):
  - `SubmitButton` defaults to `w-full`, so sign-up and login are unchanged.
  - `TextAreaField` defaults to `leading-[1.5]` and `hintId` is optional, so ident-editor and
    story-editor are unchanged.
  - `BackLink` defaults to `fallback="/"`, so the project and profile pages are unchanged.
  - The `auth-forms` exports are pure.
  - [V] Connect GitHub is now `rgb(67,56,202)` (primary-strong), no longer fighting `text-muted`.
- Contrast [V]:
  - badge text 8.19:1, notice 8.19:1
  - muted on page 6.12:1, muted on card 6.65:1
  - ink-2 on page 9.78:1
  - placeholder 5.04:1
  - danger 6.47:1, danger on danger-bg 5.90:1
  - The borders `#d3d1e0` at 1.38:1 (on page) and 1.5:1 (on card) are not WCAG 1.4.11 failures here:
    the button is identified by its text and each input by its visible label, and the input kit is
    older work.
- Edit page layout: the unequal card heights at 1440 (About you ends at y=627, Details at y=532) are
  the spec's stated choice (B3.3, "each card as tall as its content").
- Deferred, not numbered (the caller verified 390 for sideways scroll; `design-notes.md` defers
  phone design): [V] at 390 the 96 px avatar stays beside a 215 px text column. The facts stack one
  per line and the band is 585 px tall before the first project. Worth a decision when phone design
  is done.
- Leaving with unsaved edits has no warning. That is the design's stated choice (design-notes D24).

## Housekeeping

- The test DB `prostagram_test` was re-seeded with `seed_profiles_b2.py` (TRUNCATE plus refill). The
  seed rewrote `scratchpad\b2_tokens.json` with new session tokens, so earlier tokens are no longer
  valid.
- No write reached the server: every PUT from the browser was mocked or blocked, and the two curl
  PUTs were refused.
