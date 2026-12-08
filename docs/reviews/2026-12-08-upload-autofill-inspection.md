# Upload page: "Fill the form from this repository" inspection (2026-12-08)

Scope: the repository card in every state (empty, link error, linked with Fill, filled, after Undo,
"nothing new"), the green "GitHub" chips in the field label rows, and the card's place at the top
of the left column. Everything else on `/new` is out of scope and was not audited.

Method: local production build at `http://localhost:3000/new` (logged-in test account), Playwright
at 1280, 768 and 390 wide (1920 only to check the token scaling). Linked `github.com/fastapi/fastapi`
and pressed Fill. Linking calls only `POST /repos/preview`, which stores nothing. Render was never
pressed and no file was uploaded. Source read: `frontend/src/components/editor/repo-editor.tsx`,
`project-editor.tsx`, `lib/use-project-form.ts`, `lib/repo-fill.ts`, `components/ui/github-chip.tsx`,
`components/ui/form.tsx`, `components/profile/edit-profile-form.tsx`, `app/globals.css`, and the
design boards `UploadA.dc.html`, `UploadA390.dc.html`, `Errors.dc.html`. The Claude/AI parts of the
boards were ignored, as the brief asked.

Guidelines are from the `ui-ux-pro-max` skill (`references/quick-reference.md` rule ids, plus
`search.py --domain ux` results). Where no guideline matched, the reasoning is labelled as my own.

Measurement caveats (environment, not app):
- In this browser a declared 1px border computes to 0.524px (a test `div` with `border:1px` returns
  0.524246px [V]). Border widths below are therefore given as declared in CSS, not as computed px.
- A `fullPage` screenshot removes the 15px classic scrollbar, so card widths measured right after one
  read 5.5px wider. A clean re-run with no full-page shot showed the card staying 415.1px wide
  across link, fill and undo [V]. The card does **not** grow when filled.

Screenshots are in `.playwright-mcp/` under the `autofill-*` names listed with each finding.

---

## Summary (the five most damaging)

1. Pressing "Fill the form from this repository" leaves keyboard focus on `<body>`: the button
   removes itself, and nothing moves focus to "Undo the fill".
2. Change then Cancel (no change of repository at all) silently throws away the Undo offer and all 7
   GitHub chips. The next Fill then says "This repository had nothing new to copy into the form."
3. A screen-reader user moving from field to field is never told a value came from GitHub: the
   chip's hidden "filled from" text is not linked to the field (no `aria-describedby`). This affects
   both pages, because they share the chip.
4. One card has four button looks (28/36/44px tall, 13/15/16px text, 8/10px radii, halo or outline
   focus). The fixed `text-[13px]` and `text-[11px]` sizes ignore the type tokens, so at 1920 Change
   is 13px beside a 15px Undo and an 11px chip beside 15px labels.
5. The card's only action in the "Start with your repository" state, Link, is drawn as the weakest
   secondary button. The chosen design draws it dark (primary).

---

## Findings

### 1. [MAJOR] Focus is lost when Fill is pressed

- Page / element: `/new`, repository card, "Fill the form from this repository".
- What is wrong: the button only renders while `!filled?.undo` (`repo-editor.tsx:182`), so pressing it
  removes it from the page. Measured `document.activeElement` = `BODY` after pressing Enter on
  `#repo-fill` at 1280 [V]. The opposite direction is handled: `undo()` uses `flushSync` and then
  focuses `#repo-fill` (`repo-editor.tsx:99-102`), and focus was measured on `repo-fill` after Undo
  [V]. So the pair is asymmetric. In Chromium the next Tab happens to land on "Undo the fill",
  because Chromium remembers where focus was [V]. Other browsers and screen readers in reading mode
  [U]: cheapest check is the same key sequence in Firefox with NVDA.
- Screenshot: `.playwright-mcp/autofill-filled-1280.png`.
- Guideline: `focus-states` / `focus-management` in quick-reference §1 and §8. The skill's rule is
  about failed submits. Applying it to "focus must not drop to the document when the focused control
  disappears" is my own reasoning, in line with WCAG 2.4.3 Focus Order.
- Why it matters: a keyboard or screen-reader user who has just filled the form is dropped at the top
  of the document and has to find their place again.
- Fix: do the same as `undo()`, in the other direction. Give the Undo button `id="repo-undo"`; in the
  Fill handler run `flushSync(() => state.fill(suggestions))`, then
  `document.getElementById("repo-undo")?.focus()`. When the fill set nothing, `filled.undo` is null and
  the Fill button stays, so focus stays on it.

### 2. [MAJOR] Change then Cancel throws away the fill (Undo and chips) without a change of repository

- Page / element: repository card, linked and filled, "Change" then "Cancel".
- What is wrong: `Change` calls `state.dropFill()` before it opens the field
  (`repo-editor.tsx:116-118`). `cancel()` (`repo-editor.tsx:84-88`) does not put the fill back.
  Measured: chips 7 to 0, Undo button present to absent, repository unchanged, field values kept [V].
  Pressing Fill again then shows "This repository had nothing new to copy into the form." with a
  green check, because every value already equals GitHub's (`repo-fill.ts:17-18`) [V].
- Screenshots: `.playwright-mcp/autofill-change-open-1280.png`,
  `.playwright-mcp/autofill-change-cancel-1280.png`, `.playwright-mcp/autofill-nothing-new-1280.png`.
- Guideline: `undo-support` (quick-reference §8). An action the user then cancels must have no effect;
  that part is my own reasoning.
- Why it matters: the visitor loses the only record of which values came from GitHub, and the only
  way back to their own values, by opening and closing a box.
- Fix: drop the fill only when the repository really changes: on a successful Save with a different
  URL (that already happens through `setRepo`, `use-project-form.ts:107-114`) and on Remove. Delete the
  `state.dropFill()` call from the Change handler.
- Owner decision: should Change followed by Cancel keep the fill and its Undo? Recommended: yes.
  `docs/specs/2026-12-07-autofill.md` and `use-project-form.ts:11-13` say "Change ... drop the Undo
  offer and all marks", but Cancel means the repository did not change.

### 3. [MAJOR] The GitHub chip is not announced when a filled field gets focus (both pages)

- Page / element: every field label row with a chip: Project name, Short description, What people
  get, License, Started, Programming languages, Frameworks & tools.
- What is wrong: the chip is a loose `<span>` beside the `<label>`, with sr-only text "filled from "
  (`github-chip.tsx`). It sits in `Field`'s aside slot, outside the `<label>` (`form.tsx:53-72`).
  Measured `aria-describedby` = null on `#name`, `#short_description`, `#license`, `#started_on` [V].
  The accessibility snapshot of `#name` is `textbox "Project name"` with no description [V]. A
  screen-reader user hears "filled from GitHub" only when reading the page line by line, never when
  tabbing from field to field. `edit-profile-form.tsx` uses the same component, so the Edit profile
  page has the same gap [D].
- Guideline: `error-placement` (quick-reference §8: "connect it with aria-describedby"). The skill
  writes that rule for errors. Applying the same wiring to a status mark on a field is my own
  reasoning.
- Why it matters: the brief's purpose for the chip is "check what was filled"; screen-reader users
  get no such signal.
- Fix: give the chip an id (`${field}-gh`) and add it to the control's `aria-describedby` while the
  field is marked. Visible text "GitHub" plus sr-only "filled from" then reads as "Project name, edit,
  fastapi, filled from GitHub". Do it once in the shared chip and `Field` so that both pages get it.

### 4. [MINOR] Focus is lost after Link, and success is not announced

- Page / element: repository card, empty state, Link (or Enter).
- What is wrong: on success the input is replaced by the repository row, so focus drops:
  `activeElement` = `BODY` after Enter at 390 [V]. Chromium's next Tab reaches "Fill the form from
  this repository" [V]. Nothing is announced: the live region in the card only speaks after a fill
  (`repo-editor.tsx:192-208`). The link step itself predates this feature, but Fill makes the
  linked state the place where the next step starts.
- Screenshot: `.playwright-mcp/autofill-linked-390.png`.
- Guideline: `toast-accessibility` (quick-reference §8: announce with a polite live region),
  `focus-states`.
- Why it matters: after linking, a screen-reader user is not told that it worked or that a Fill
  button is now offered.
- Fix: after `state.setRepo(...)`, flushSync and focus `#repo-fill` when suggestions exist, or the
  Change button when they do not. Focusing the button announces its name, which is enough
  confirmation.

### 5. [MINOR] The "nothing new" state contradicts itself

- Page / element: repository card after a Fill that changed nothing.
- What is wrong: the card shows, in order: the primary Fill button, its caption "Copies what GitHub
  knows about the repository into the form. You can undo it.", then a green box with a check mark
  saying "This repository had nothing new to copy into the form." [V]. There is no Undo (correctly),
  but the caption promises one. The success styling (check icon, sage box) marks an action that did
  nothing. The Fill button stays live and gives the same result if pressed again [D] (`repo-editor.tsx:182`).
  The design's "nothing to copy" box on Errors.dc.html has no check icon.
- Screenshot: `.playwright-mcp/autofill-nothing-new-1280.png` (reached through finding 2).
- Guideline: `success-feedback` (quick-reference §8) is for completed actions; using it for a no-op is
  the contradiction. My own reasoning beyond that.
- Why it matters: the visitor sees "success" and "you can undo it" for something that did not happen.
- Fix: when `filled && !filled.undo`, hide the Fill button and its caption, and show the message
  without the `Check` icon (use `Info` or no icon). Once finding 2 is fixed this state is rare: it
  happens only when the form already matches GitHub.

### 6. [MINOR] The 70px reserve under the header is now dead space, and its comment is false

- Page / element: linked and filled states, the `RepoIdentity` wrapper.
- What is wrong: `<div className="flex min-h-[70px] items-center">` (`repo-editor.tsx:179`) exists
  "so linking never moves the page" (comment at `:176`). Fill now adds content under it, so linking
  grows the card from 161.1px to 269.1px at 1280 and pushes "About the project" from y=241 to y=349
  [V]. The reserve no longer prevents anything. It only centres a 40px identity block in 70px, so the
  gap from the header to the identity row and from the identity row to the Fill button is about 31px
  [V: header bottom 121.6, identity text top 152.5; wrapper bottom 207.6, Fill top 223.6]. The card's
  own gap is 16px (`FormSection` `gap-[16px]`).
- Screenshot: `.playwright-mcp/autofill-linked-1280.png`.
- Guideline: Typography "Font Size Scale / consistent hierarchy" (search result, Severity Medium)
  covers rhythm only loosely. The uneven gaps are my own reasoning.
- Why it matters: the card looks loosely spaced exactly where the eye goes first.
- Fix: remove `min-h-[70px]` and the wrapper (render `RepoIdentity` directly). Delete or rewrite the
  comment.

### 7. [MINOR] The 2px emphasis border pushes the card's content 1px inward

- Page / element: repository card vs the cards under it in the same column.
- What is wrong: the card has `border-2 border-primary!` (`repo-editor.tsx:110`) and keeps
  `p-[20px]` / `max-sm:p-[16px]` from `FormSection` (`form.tsx:278`). The other cards have a 1px
  border. Measured content left edge: repository header x=69.6 vs About header x=68.5 at 1280, and
  33.57 vs 32.52 at 390 [V]. Every icon, title and field in the card sits 1px right of the column's
  line.
- Guideline: none matched. Alignment reasoning is my own.
- Why it matters: small, but it is the first card on the page, and its icon tile visibly fails to line
  up with the tiles under it.
- Fix: keep the 1px border and draw the second pixel outside the box model:
  `className="border-primary! shadow-[0_0_0_1px_var(--color-primary)]"`. Or keep `border-2` and set
  `p-[19px] max-sm:p-[15px]`. The shadow version is better because it also works if card padding
  changes.

### 8. [MINOR] Does the emphasis border work in every state?

- Measured / seen: empty (`autofill-empty-1280.png`), link error (`autofill-link-error-blurred-1280.png`),
  linked (`autofill-linked-1280.png`), filled (`autofill-filled-1280.png`), nothing new, phone
  (`autofill-filled-390.png`). The border is forest in every state [V].
  - Empty and linked: it does its job. It marks the starting point, and the title "Start with your
    repository" says so.
  - Link error: the red message under the field and the forest card border do not fight once the
    field loses focus. While the field still has focus (which it does right after Enter), the field's
    border is forest, not red (see finding 13).
  - Filled: the strongest frame on the page now marks a finished step, while the steps still to do
    (video, story) are unframed. The header progress still reads "2 of 6 ready" [V].
- Why it matters: emphasis that never moves stops meaning "do this next".
- Owner decision: should the emphasis border go away once a repository is linked (or once it is
  filled)? Recommended: keep it while the card says "Start with your repository" or shows an error,
  and drop it to the normal 1px `border-line` once linked. The design boards keep it in every state,
  but nothing on the boards argues for it after the step is done.

### 9. [MINOR] Four button looks and off-scale text sizes in one card

- Page / element: all buttons and the chip in the repository card.
- What is wrong (all [V] from computed styles unless marked):

  | Control | Height 1280 / 390 | Text 1280 / 390 / 1920 | Radius | Focus style (source) |
  |---|---|---|---|---|
  | Link | 44 / 44 | 13 / 13 / 13 (`text-[13px]`) | 10 | 3px halo (`shadow-halo`) |
  | Change, Remove | 28 / 28 (44 touch area via `.tap`) | 13 / 13 / 13 (`text-[13px]`) | 8 | 3px halo |
  | Fill (primary) | 44 / 44 | 15 / 16 / 17 [D] (`text-body`) | 10 | 2px outline, 2px offset |
  | Undo the fill | 36 / 44 | 13 / 16 / 15 (`text-cap`, `max-sm:text-body`) | 10 | 2px outline, 2px offset |
  | GitHub chip | 19.5 | 11 / 11 / 11 (`text-[11px]`) | full | n/a |

  - At 1920, Change is 13px next to a 15px Undo, and the chip is 11px next to a 15px label [V].
  - 11px is below the smallest token on the scale (`--fs-cap` 13px, `globals.css:118`).
  - The halo focus ring is `rgb(18 54 31 / 0.18)` on white, which composites to about
    rgb(212,219,215): about 1.4:1 against white [D, from the token at `globals.css:58`]. That is
    below the 3:1 a focus indicator needs. The halo style predates this feature; Fill and Undo already
    use the stronger outline.
- Guidelines: Typography "Font Size Scale: use consistent modular scale, don't use random font sizes"
  (search, Severity Medium); `focus-states` (2-4px visible ring); Focus Appearance search result
  ("2 CSS px perimeter with 3:1 state contrast").
- Why it matters: the card reads as built from parts of three different kits, and on wide screens
  the mismatch gets worse.
- Fix: one secondary button in this card: `h-[44px]` (36px allowed on desk), `text-cap`, `rounded-[10px]`,
  2px outline focus. Use it for Link, Change, Remove and Undo. Keep Fill as the only primary. Replace
  `text-[13px]` with `text-cap` in `button` and `small` (`repo-editor.tsx:12-14, 22-23`). Chip: see the
  proposed type scale below.
  - Owner decision: an 11px chip or a 13px chip? Recommended: `text-cap` (13px, 15px on wide), so
    the mark scales with the label beside it. 11px was taken from the board; the board itself has
    no type scale.

### 10. [MINOR] Link is drawn as the weakest button in the "start here" state

- Page / element: empty state, Link.
- What is wrong: the card title now says "Start with your repository" and the card has the page's only
  emphasis border, but its single action uses the outlined `button` style (white, 13px) [V:
  `autofill-empty-1280.png`]. Errors.dc.html (the chosen variant A) draws Link as `.btn.dark`, forest
  with white text.
- Guideline: `primary-action` (quick-reference §4: one primary CTA, secondaries subordinate).
- Why it matters: the card says "start here", but its action does not look like the one to press.
- Fix: draw Link in the primary style while no repository is linked (same classes as `primary`,
  `repo-editor.tsx:16-18`). Keep `disabled` for an empty box, and add a visible disabled look
  (`disabled:opacity-50`). Primary-button count stays one per state: Link before linking, Fill after.

### 11. [MINOR] Remove's danger colour never applies

- Page / element: linked state, Remove.
- What is wrong: `className={`${small} text-danger`}` (`repo-editor.tsx:124`). `small` already has
  `text-ink`, and the computed colour of Remove is rgb(18,44,22) = ink [V]. The danger tint is dead
  code. This predates the feature but is in this card.
- Why it matters: the code says Remove is destructive, but the screen shows it the same as Change.
- Fix: decide on the look. The board draws Remove as a borderless muted text button. Then remove
  `text-ink` from the shared `small` string and give each button its own colour. Or drop `text-danger`.

### 12. [MINOR] Repeated GitHub marks and a repeated label

- Page / element: empty and linked states.
- What is wrong:
  - Empty state: three signals say the same thing. The 18px GitHub icon in the header tile, the
    18px GitHub icon inside the input, and the label "GitHub link" under a title that already says
    repository, with placeholder "github.com/owner/repo" [V: `autofill-empty-1280.png`].
  - Linked state: the header GitHub tile, then 48px lower a 28px GitHub icon in the repository row
    [V: svg boxes at y=96.6 and y=158.6].
  - The board shows neither repeat: no icon in the input, no icon before the repository name.
- Guideline: none matched. Redundancy judged on my own reasoning.
- Why it matters: repeated marks add noise to the first card a visitor reads.
- Fix: drop the icon inside the input (and its `pl-[44px]`, back to `px-[14px]`). Hide the
  `RepoIdentity` GitHub icon in this card: add a prop, or render name, badge and description without
  it. Keep the "GitHub link" label for accessibility. It could be `sr-only`, but a visible label
  is the safer default, so keep it visible.

### 13. [MINOR] Link error: the field does not turn red while it has focus

- Page / element: empty state after Link fails ("Repository not found or not public").
- What is wrong: focus stays in the input after Enter, and the shared `box` class has
  `focus:border-primary` (`form.tsx:17`), which beats `border-danger`. Measured border colour while
  focused: rgb(18,54,31) = forest; after Tab: rgb(165,27,27) = danger [V]. The board (Errors.dc.html,
  `.bad`) shows a red border with a 1px red ring, and its note says "the field turns red". The cause
  is the shared field style, not this feature.
- Screenshots: `.playwright-mcp/autofill-link-error-focused-1280.png`,
  `.playwright-mcp/autofill-link-error-blurred-1280.png`.
- Guideline: `error-placement` (quick-reference §8).
- Why it matters: at the moment the error appears, the field still looks fine.
- Fix: in `box`, apply the invalid colour after the focus colour, for example
  `aria-[invalid=true]:border-danger aria-[invalid=true]:focus:border-danger`. The input already sets
  `aria-invalid`. Shared change: it affects every field in the app, so it needs its own step.

### 14. [MINOR] Undo is silent, and the status line goes stale after edits

- Page / element: filled state, "Undo the fill".
- What is wrong:
  - Undo empties the live region (`filled` becomes null), so nothing is announced; focus moving to
    Fill is the only signal [V: status text "" after Undo].
  - Undo keeps a field the person edited: name "fastapiX" stayed, while the other fields cleared
    [V]. This is correct, but nothing says so.
  - After an edit the line still says "Filled 7 fields from GitHub" while only 6 chips remain [V].
  - The profile page behaves the same (`edit-profile-form.tsx:311-320`) [D].
- Guideline: `success-feedback`, `toast-accessibility` (quick-reference §8).
- Why it matters: after Undo, a screen-reader user cannot tell what happened, and a sighted user
  cannot tell why one field kept the GitHub-derived text.
- Fix: after Undo, put a short message in the same live region for a few seconds. For example "Put
  back 6 fields. Fields you edited were kept." (count = untouched fields restored). Keep "Filled N
  fields" as the count at fill time; that is acceptable.

### 15. [MINOR] The status box is laid out differently from the profile page's

- Page / element: filled state, status box with Undo.
- What is wrong: profile: `sm:flex-row sm:items-center sm:gap-[12px] sm:py-[10px]`
  (`edit-profile-form.tsx:516-518`), with Undo on the message's row from 640px up. Upload: always a
  column (`repo-editor.tsx:195`). At 768 the upload box spans 614px, with a one-line message and Undo
  alone underneath, leaving the right side empty [V: `autofill-filled-768.png`, message width 584.6px,
  Undo at y=269 under it]. Otherwise the two are identical: chip component, box colours, padding,
  Undo button classes, message wording except "render" vs "save" [V].
- Why it matters: the brief asks for the two pages to be consistent; the same component lays out two
  ways for no stated reason.
- Fix: at 1280 the column is right, because the left column is about 415px and a row would wrap.
  Use the row layout only where the card is wide (`sm:max-desk:flex-row sm:max-desk:items-center`).
  Or accept the difference and say so in the component comment.

### 16. [MINOR] The loading skeleton does not match the real card

- Page / element: `EditorSkeleton`, first block.
- What is wrong: `block(162)` (`project-editor.tsx:184`). The real empty card is 161.1px at 1280 and
  153.1px at 390 [V]. On a phone the page jumps about 9px when the catalog arrives.
- Guideline: `content-jumping` / Performance "Reserve space (CLS < 0.1)" (SKILL.md priority table).
- Fix: `block` with `h-[162px] max-sm:h-[153px]` (or a class per breakpoint) instead of an inline
  height. Better: measure after findings 7, 10 and 12 change the card.

### 17. [MINOR] The Link spinner ignores reduced motion

- Page / element: empty state while checking, "Checking" button.
- What is wrong: `<LoaderCircle ... className="animate-spin" />` (`repo-editor.tsx:160`), with no
  `motion-reduce:animate-none`. The profile Fill spinner has it (`edit-profile-form.tsx:502`) [V].
  This state was not captured in the browser; it lasts only as long as the preview request.
- Guideline: `reduced-motion` (quick-reference §1).
- Fix: add `motion-reduce:animate-none`.

### 18. [MINOR] The spec says Undo restores the whole form; the code restores untouched fields

- What is wrong: `docs/specs/2026-12-07-autofill.md` section 4: "An Undo puts the whole form back as
  it was just before the fill". `use-project-form.ts:127-131` and `edit-profile-form.tsx:311-316`
  restore only fields still marked, and measured behaviour matches the code [V]. The code's rule is
  the better one; the document is out of date.
- Fix: update the spec sentence: "Undo puts back the fields the fill set and the person has not
  edited since."

---

## Proposed type scale (this card and its chips)

Every size is a token from `globals.css`; nothing else is needed.

| Role | Token | Base / phone / wide (px) | Line height | Weight |
|---|---|---|---|---|
| Card title ("Start with your repository", "Repository") | `text-h` | 17 / 17 / 21 | 28px | 600 |
| Repository name | `text-body` | 15 / 16 / 17 | `--lh-cap` | 600 |
| Status message ("Filled 7 fields...") | `text-body` | 15 / 16 / 17 | 1.5 | 400 |
| Field label | `text-cap` | 13 / 13 / 15 | 20 / 24 | 500 |
| Caption, repo description, error text | `text-cap` | 13 / 13 / 15 | 20 / 24 | 400 |
| Primary button (Link before linking, Fill after) | `text-body` | 15 / 16 / 17 | 1.5 | 600 |
| Secondary button (Change, Remove, Undo, Cancel) | `text-cap` | 13 / 13 / 15 | 20 / 24 | 600 |
| GitHub chip, "Public" badge | `text-cap` | 13 / 13 / 15 | `calc(var(--lh-cap) - 2px)` | 600 |

The chip at `text-cap` with line height `--lh-cap - 2px` plus a 1px border gives a 20px-tall chip
(24px on wide), which fits the label row's `min-h-[20px]`. Check: the label row has a 20px minimum
and grows with its content, so on wide the row height follows the 24px label line [D from
`form.tsx:53`].

## Proposed spacing / radius set (this card)

| Use | Value | Now |
|---|---|---|
| Card padding | 20 desk / 16 phone (19 / 15 if `border-2` stays) | 20 / 16 with a 2px border (finding 7) |
| Gap between card blocks | 16 | 16, but about 31 around the identity row (finding 6) |
| Gap inside a block (button and caption, message and Undo) | 8 | 8 and 10 |
| Status box padding | 12 x 14 | 12 x 14 (fine) |
| Button height | 44 (36 allowed for secondary on desk) | 28 / 36 / 44 |
| Button radius | 10 | 8 and 10 |
| Chip radius | full | full (fine) |
| Focus indicator | 2px solid `primary`, 2px offset | halo (about 1.4:1) and outline |

---

## Checked and fine

- Phone tap targets: Fill 281.7 x 44, Undo 151.9 x 44, Link 59.3 x 44 [V]. Change and Remove are
  28px visually but `.tap::before` extends them to about 45px tall [V: `::before` top -8.5px], with an
  8.2px gap between them [V]. No phone tap target is under 44px.
- Fill result: 7 chips appear on exactly the 7 fields counted ("Filled 7 fields") [V].
- Values for fastapi: name `fastapi`, short description from the repo, License MIT, Started
  2018-12-08, What people get "Source code", Status left empty (repo not archived) [V]. All follow the
  spec table.
- Editing a field removes only that field's chip (7 to 6) [V].
- Undo restores the untouched fields and keeps the edited one [V], removes every chip [V], and
  returns focus to the Fill button [V: `activeElement` = `repo-fill`].
- The live region is announced once per fill: `role="status"` stays in the page, empty, with a new
  `key` per fill (`repo-editor.tsx:192-208`) [D].
- The chip does not change the label row's height: 19.5px chip in a 20px row [V]. With a "Missing"
  error, the chip is replaced by "Missing" (`form.tsx:58-63`), so the two never compete [D].
- Colour contrast: status text `primary-ink` #12361f on `chip` #edf4e5, chip text the same pair,
  caption `muted` #3f5a45 on white. All are dark ink on near-white and well above 4.5:1 [D from tokens].
- Focus ring on Fill and Undo: 2px solid forest outline, 2px offset, `:focus-visible` true [V].
- Card place: first card on the page at all three widths ("Start with your repository" is the first
  `section` heading at 390 and 768 [V]). After a failed Render, focus order now starts at `repo_url`
  (`sections.ts`), which matches the reading order [D].
- No sideways scroll at 390 (`scrollWidth` 375 = client width with scrollbar) [V].
- Consistency with `/settings/profile`: same `GitHubChip` component, same status-box colours and
  padding, same Undo button classes, same live-region pattern, same "only untouched fields" Undo rule
  [V by source]. The differences are layout (finding 15), the spinner (finding 17), and focus after
  Fill (finding 1: on profile, Fill stays in the page, so focus is kept).

## Not checked

- Outside the brief: at 768 (above the `max-sm` boundary), Undo is 36px tall and Change/Remove are
  28px with no `.tap` extension [V]. Tablets are touch devices too; flagged here, not ranked.
- The "Checking" state in the browser (too short to capture); behaviour taken from source.
- The Render-time "Missing" state of the repository field, because Render was not to be pressed.
  Taken from source only.
- Screen-reader output in a real reader (NVDA, VoiceOver). Announcements are inferred from the DOM
  and the accessibility snapshot.
- Browsers other than Playwright's Chromium.
