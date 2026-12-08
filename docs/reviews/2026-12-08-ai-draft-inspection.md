# AI draft step of "Fill the form from this repository": design and UX inspection

Date: 2026-12-08. Scope: only the new AI draft step on `/new` (writing state, success, failures, daily
limit, no README). The rest of the page, and the already-known "How it works (optional)" label wrap at
1280, are out of scope.

Method: source read of the changed files (`git diff` on `frontend/src`); stored screenshots in
`docs/design/screenshots/autofill/`; live runs on `http://localhost:3000/new` (production build, logged
in) with `page.route` fakes for `/api/v1/repos/preview` and `/api/v1/autofill/repo-story` (no real
GitHub or Gemini call was made, nothing was submitted). Live screenshots taken for this review are in
the session scratchpad:
`C:/Users/HP/AppData/Local/Temp/claude/390d087a021edb9c/b3208616-ebb7-463a-b05d-de381d1d4a22/scratchpad/`
(`writing-1280.png`, `done-1280.png`, `failed-nothing-1280.png`, `failed-github-390.png`,
`writing-390-reduced.png`).

Guidelines: ui-ux-pro-max `--domain ux` searches. Matches used: "Loading Indicators" (accessible busy
status, do not leave long waits unexplained), "Excessive Motion" (animate 1-2 key elements per view),
"Reduced Motion", "Error Recovery" (provide clear next steps), "Error Messages" (announced). A search
for focus management after content is removed returned nothing relevant; findings on focus are my own
reasoning.

Tags: `[V]` measured or read, `[D]` derived from `[V]` facts, `[A]` assumed.

## Summary

1. When GitHub fills nothing and the AI fails, the card shows a green "nothing new" check, the Fill button
   again, and a red note with Try again: contradictory messages, two buttons for the same job, focus lost.
2. Pressing Render while the AI writes does nothing a sighted visitor can see; the "Wait for the AI to
   finish." text goes only to a screen-reader-only region.
3. The AI drafts are 45-74% hidden inside fixed 110px boxes while the status box says "Check them before
   you render".
4. When the AI answers with nothing, or skips a field, the visitor waited 4-13 s and is told nothing.
5. "The AI did not run" has three different looks (neutral line, red note without next step, red note with
   Try again) for what is one kind of event.

## Findings

### 1. [BLOCKER] Nothing from GitHub plus an AI failure: contradictory card, duplicate action, focus lost

- Page and element: `/new`, repository card after Fill, when every GitHub suggestion is null or already in
  the form and the AI request fails.
- What is wrong:
  - Live run (suggestions all null, `repo-story` 502 `ai_failed`) `[V]`: the card shows, top to bottom,
    the "Fill the form from this repository" button with its promise "...the AI drafts the type, category
    and story from the README. You can undo it.", a green box with a check mark "This repository had
    nothing new to copy into the form.", and a red box "The AI could not write... Try again, or write them
    yourself." with a "Try again" button. Buttons in the card: `["Change","Remove","Fill the form from this
    repository","Try again"]` `[V]`. Screenshot: `failed-nothing-1280.png`.
  - Why: `finish({}, false)` sets `undo` to null when `f.count + ids.length` is 0
    (`frontend/src/lib/use-project-form.ts:157`) `[V]`; the Fill button is shown whenever `!filled?.undo`
    (`frontend/src/components/editor/repo-editor.tsx:261`) `[V]`, and the red note is shown whenever
    `problem` is set (`repo-editor.tsx:301`) `[V]`. Nothing ties the two together.
  - Fill and Try again both start the AI request again; Fill also re-runs the GitHub part that just gave
    nothing `[D]` (`use-project-form.ts:180-191`, `198-201`). Each AI call counts toward the 20 a day
    (`docs/specs/2026-12-07-autofill.md:150`) `[V]`.
  - The green check says a success ("nothing new") next to a red failure about the same press `[V]`.
  - Focus: `fill()` moves focus to `#repo-undo` (`repo-editor.tsx:177`); when the failure removes the Undo
    button, focus falls to `BODY` (live: `document.activeElement` = `BODY`) `[V]`. A keyboard user is sent
    back to the top of the document.
  - The same path happens with the daily limit and with no README when GitHub gave nothing `[D]`: the
    limit case shows "nothing new to copy" plus the limit line plus the Fill button, which would hit the
    limit again.
- Why it matters: the visitor sees "done", "failed" and "start again" at once and cannot tell which
  button to press; keyboard users lose their place.
- Fix (smallest): while `problem` is set, hide the Fill button and its helper text (`repo-editor.tsx:261`,
  add `&& !problem`), and do not render the "nothing new" check line when a problem explains the outcome.
  When Undo unmounts, move focus to the Try again button (give it an id) or, for `readme_missing` and
  `ai_daily_limit`, to the Fill button.

### 2. [MAJOR] Render during the AI wait gives no visible response

- Page and element: header "Render project" button while the five fields are locked.
- What is wrong: `render()` returns early with `setStatus("Wait for the AI to finish.")`
  (`frontend/src/components/editor/project-editor.tsx:90-93`) `[V]`. The status is written into
  `<p aria-live="polite" className="sr-only">` (`frontend/src/components/editor/editor-header.tsx:71-73`)
  `[V]`. Live: after the click the live text is "Wait for the AI to finish.", its class is `sr-only`, focus
  stays on the button, no field message appears `[V]`. The button looks fully enabled during the wait
  (no busy or disabled look) `[V]` (`ai-writing-1280.png`). A second press sets the same string, so
  `aria-live` does not announce it again `[D]`.
- Why it matters: a sighted visitor presses the main button and nothing happens, which reads as broken.
- Fix: do what the other Render refusals already do, move focus to the place that explains it. In the
  `state.writing` branch, focus `#repo-undo` (it sits inside the "The AI is writing from the README..."
  box, so the browser scrolls to it). Clear the status first (`setStatus("")` then set it in the next
  tick) or append a counter so a repeat press is announced again. Guideline: "Loading Indicators", do not
  leave long waits unexplained.

### 3. [MAJOR] The AI drafts are mostly hidden while the visitor is told to check them

- Page and element: The story textareas (The problem, How it works, The result) after success.
- What is wrong: live, with a realistic draft, each box is 110px tall: The problem shows 110 of 245px
  (55% hidden), How it works 110 of 425px (74% hidden), The result 110 of 200px (45% hidden) `[V]`. The
  stored screenshots show lines cut mid-word (`ai-done-1280-full.png`, `ai-done-768.png`: "drawn style
  while..." and "...PWA capabilities" clipped) `[V]`. The status box headline says "Check them before you
  render." (`repo-editor.tsx:55`) `[V]`. The drafts can be up to 600 characters each
  (`0 / 600` counters) `[V]`.
- Why it matters: the step's whole risk is unchecked AI text; hiding most of it behind an inner scroll
  makes checking it a chore that most visitors will skip.
- Fix: let the story textareas grow with their content: `field-sizing: content` with
  `min-height` equal to today's 4 rows and a `max-height` of about 12 lines on the three story boxes
  (`story-editor.tsx:29-38` / `TextAreaField` className). `[A]` `field-sizing` is not supported in every
  browser (Safari and Firefox support were not checked here); where it is missing the box keeps today's
  fixed height, so the fallback is the current behaviour, not a regression.

### 4. [MAJOR] An empty or partial AI answer is not explained

- Page and element: status box and the five fields after a successful but empty or partial answer.
- What is wrong:
  - Empty answer (all fields null or ""): live result, the status box reads only "Filled 3 fields from
    GitHub. Check them before you render." `[V]`. The AI line is hidden because `filled.ai > 0` is false
    (`repo-editor.tsx:58`) `[V]`. The visitor saw "Type, category and the story follow in a few seconds."
    for 4-13 s and is then told nothing about them.
  - Partial answer (category null): live, Type gets "AI draft", Category returns to "Choose" with no chip
    and no note; the status says "4 written from the README" `[V]`. The visitor does not know which field
    was skipped or why.
- Why it matters: a promise made on screen ("follow in a few seconds") is silently not kept, so the visitor
  may think the app is still working or that it failed.
- Fix: one line in the status box when the AI set fewer than the five fields:
  "The README did not say enough for: Category." (list the skipped field names; for all five: "The README
  did not say enough to draft the type, category or story."). It goes in the existing `FillNote`, next to
  the `cut` line (`repo-editor.tsx:74`).

### 5. [MAJOR] "The AI did not run" has three different presentations

- Page and element: repository card after the AI step fails.
- What is wrong `[V]`:
  - Daily limit: a neutral line inside the green status box (`repo-editor.tsx:77`, `ai-limit-1280.png`),
    with a next step ("Write the type, category and story yourself.").
  - No README: a separate red box with `role="alert"` and no next step: "This repository has no README for
    the AI to read." (`repo-editor.tsx:301-310`, `ai-noreadme-1280.png`; message from
    `backend/app/projects/service.py:123`).
  - Any other failure: the red box plus a Try again button.
  - Red is used for a condition the visitor did nothing wrong in and cannot fix on this page (no README),
    while the limit, which is equally final, is neutral.
  - Two live regions fire together on a failure: `finish({})` gives the fill a new `at`, which re-keys the
    status content and re-announces "Filled N fields from GitHub..." (`repo-editor.tsx:284`,
    `use-project-form.ts:157`), while the `role="alert"` box announces the failure `[D]`. The assertive
    alert can cut off the polite status.
  - The card then holds two stacked boxes with different inner padding: status box `px-[14px] py-[12px]`
    (`repo-editor.tsx:278`), red box `px-[12px] py-[10px]` (`repo-editor.tsx:302`) `[V]`.
- Why it matters: the same event looks like three different things, and a red box for "no README" reads
  as "you broke something". Guideline: "Error Recovery", provide clear next steps (missing for no README).
- Fix: show every AI outcome as one line inside the existing status box, in the same neutral style as the
  limit line, with Try again inline only for retryable codes (`ai_failed`, `network_error`,
  `github_unavailable`). Remove the separate red box. Give no README a next step: "This repository has no
  README, so the AI had nothing to read. Write the type, category and story yourself." This also removes
  the double announcement and the padding mismatch.
- `Owner decision:` should the Try again line say it uses one of the 20 daily drafts (spec line 150 counts
  failures and retries)? Recommended: yes, only once fewer than 5 are left ("4 AI drafts left today").

### 6. [MAJOR] Undo is the only way out of the wait, and it also throws away the GitHub fill

- Page and element: status box "Undo the fill" while writing; Change and Remove disabled.
- What is wrong:
  - While writing, Change and Remove are disabled with `opacity: 0.6` and no stated reason `[V]` (live
    computed style; `repo-editor.tsx:201,206`). Render refuses (finding 2). The only enabled control is
    "Undo the fill" `[V]`.
  - Undo aborts the AI and reverts every marked field, including the GitHub ones
    (`use-project-form.ts:193-196`, `undoValues` in `repo-fill.ts:29-31`) `[V]`.
  - There is no client timeout on the AI request; only Undo aborts it (`api.ts` `repoStory` passes only
    the Undo signal) `[V]`. If the server hangs, the five fields, Change, Remove and Render stay locked
    until the visitor undoes everything `[D]`.
- Why it matters: a visitor who just wants to write the story themselves has to lose the GitHub fill to get
  the fields back.
- Fix: add a client timeout (for example 30 s, about twice the measured 13 s upper bound) that ends as a
  retryable failure; and see the owner decision below.
- `Owner decision:` should the writing box offer "Stop the AI" that ends only the AI part and keeps the
  GitHub fill (Undo stays for the whole fill)? Recommended: yes; it is the exit a visitor in a hurry needs.

### 7. [MINOR] The "AI draft" chip uses the exact colour of the Render button

- Page and element: "AI draft" chip on the five fields and in the status legend.
- What is wrong: chip background `rgb(245, 248, 136)` and the header "Render project" background
  `rgb(245, 248, 136)` `[V]` (live computed styles). The token is documented as "the main action on the
  band" (`frontend/src/app/globals.css:38`) `[V]`. After success, up to five yellow pills appear in the
  form below a yellow main button (`ai-done-1280-full.png`).
- Why it matters: the action colour stops meaning "press here" when passive labels wear it.
- Fix: give the AI chip its own pale tint that is not the action yellow (for example a pale amber at
  roughly the lightness of `--color-chip`), with the same `--color-primary-ink` text; keep GitHub on
  `--color-chip`. Add it as a token in `globals.css`, not as raw hex in `fill-chips.tsx`.

### 8. [MINOR] Six spinners and five pulsing covers at once

- Page and element: writing state.
- What is wrong: live at 1280, 6 `.animate-spin` icons are visible (one in the status box, one in each of
  the five "Writing" chips) plus 5 pulsing covers with 3 or 1 bars each `[V]`. Every locked field
  signals "busy" three times: chip text, chip spinner, pulsing cover `[V]` (`ai-writing-1280.png`).
- Why it matters: eleven moving things for one wait is noise. Guideline: "Excessive Motion", animate 1-2
  key elements per view.
- Fix: drop the spinner from `WritingChip` (`fill-chips.tsx:24`), keep the word "Writing", the pulsing
  cover, and the one spinner in the status box.

### 9. [MINOR] A GitHub error is shown as the AI step's failure, and repeats its own button

- Page and element: red note after Try again or Fill when the server cannot reach GitHub.
- What is wrong: the AI request re-reads the README from GitHub (`backend/app/projects/router.py:71`)
  `[V]`, so a GitHub outage shows "GitHub did not answer, try again" above a "Try again" button (live,
  `failed-github-390.png`) `[V]`. GitHub did answer moments earlier (the GitHub fields are filled), so
  the message contradicts what the visitor sees `[D]`, and "try again" is said twice.
- Why it matters: the visitor cannot connect a GitHub failure to the AI step they are waiting for.
- Fix: in the AI step, map `github_unavailable` to the AI wording: "Could not read the README from GitHub
  just now." with the Try again button. Related to the spec's DEFERRED item on `github_unavailable`
  wording (`docs/specs/2026-12-07-autofill.md:90-92`), but this is the AI-step context, which is new.

### 10. [MINOR] Status box wording: a total that repeats the breakdown, and two names for one source

- Page and element: status box after success, and during writing.
- What is wrong `[V]`: the headline "Filled 11 fields." is the sum of the two lines below it ("6 copied from
  the repository", "5 written from the README") (`repo-editor.tsx:55,65,72`). The same source is called
  "GitHub" in the chip and in the writing text ("already copied from GitHub", `repo-editor.tsx:42`) and
  "the repository" in the legend (`repo-editor.tsx:65`).
- Why it matters: three numbers where two do, and two names for one thing make the visitor compare words
  instead of reading.
- Fix: headline "Check these fields before you render." (no total) when the breakdown is shown; legend
  line "6 copied from GitHub".

### 11. [MINOR] The "AI draft" chip has no screen-reader wording

- Page and element: chip in each field's label row.
- What is wrong: `GitHubChip` carries a hidden "filled from " prefix, `AiDraftChip` carries nothing
  (`fill-chips.tsx:9` vs `fill-chips.tsx:17`) `[V]`. Neither chip is tied to its field: live
  `aria-describedby` on the story textareas is `null` `[V]`; the GitHub half is already DEFERRED in the
  spec (`docs/specs/2026-12-07-autofill.md:93-94`).
- Why it matters: a screen-reader user reading the label row hears a bare "AI draft" with no subject, and
  tabbing into the field says nothing about the text being machine-written.
- Fix: add `<span className="sr-only">written by the </span>` style wording to `AiDraftChip` to match the
  GitHub chip; tie both to the field when the DEFERRED describedby item is done.

### 12. [MINOR] Chip text is 11px, below the page's 13px label step

- Page and element: "GitHub", "AI draft", "Writing" chips.
- What is wrong: computed `font-size: 11px`, `line-height: 16.5px`, `font-weight: 600`, height 20px `[V]`
  (`fill-chips.tsx:3`). Field labels and counters on the same row are `text-cap` (13px) `[V]`
  (`form.tsx:71,85`). The 11px size predates this step (the old `github-chip.tsx` used it), but this step
  adds two more chips at that size `[V]` (`git show HEAD:frontend/src/components/ui/github-chip.tsx`).
- Why it matters: an off-scale size used only here; ui-ux-pro-max lists "Text < 12px" as an anti-pattern.
- Fix: use `text-cap` at weight 600 for the chips, or, if the label row cannot take 13px, define one
  `--text-tag` step (12px / 16px) and use it for every chip.

## Proposed type scale (only the roles this feature uses)

| Role | Size / line-height / weight | Used by |
|---|---|---|
| Status headline | 15px (`text-body`) / 1.5 / 600 while writing, 400 after | status box first line |
| Status detail | 13px (`text-cap`) / 20px / 400 | breakdown, limit, README lines |
| Field label | 13px (`text-cap`) / 20px / 500 | unchanged |
| Chip | 13px / 20px / 600, or one 12px / 16px tag step | GitHub, AI draft, Writing |

## Proposed spacing and radius set (this feature)

| Element | Padding | Gap | Radius |
|---|---|---|---|
| Status box (single box for every outcome) | 12px 14px | 6px between lines, 10px before buttons | 10px |
| Inline action in the box (Undo, Try again) | 0 16px, height 44px on phone, 36px on desktop | 8px between buttons | 10px |
| Chip | 1px 8px | 4px icon to text | full |

## Checked and fine

- Reduced motion: under `prefers-reduced-motion: reduce` all 6 spinners and all pulse bars report
  `animationName: none` `[V]`; the word "Writing" and the status text still carry the meaning, so the wait
  stays understandable (guideline "Reduced Motion").
- Busy versus disabled: the locked boxes get `aria-busy="true"`, `disabled`, `cursor: wait`, and a pulsing
  cover `[V]`; with the "Writing" chip and the status text they read as working, not as disabled forever.
- Keyboard: during writing, focus is on "Undo the fill" `[V]`; Tab skips the five locked fields and goes
  name, short description, deliverables, video, languages `[V]`. After success or a retryable failure
  with a GitHub fill, focus stays on Undo `[V]`.
- Chip text contrast: `#12361f` text on `#f5f888` (AI draft), `#edf4e5` (GitHub) and white (Writing) is
  high; no contrast problem `[V]` (computed colours).
- Try again touch target: 91 x 44px at 390 `[V]`.
- Daily limit copy ("You used today's 20 AI drafts. Write the type, category and story yourself.") is
  plain and gives a next step `[V]` (`ai-limit-1280.png`).
- Undo during writing aborts the request and ignores a late answer (`controller.signal.aborted` checks,
  `use-project-form.ts:161,164`) `[V]` (read, not triggered live).
- The stored `ai-failed-390.png` shows the AI fields with the grey disabled fill after the failure; a live
  re-check found them white and enabled (`disabled: false`, `rgb(255, 255, 255)`) `[V]`, so that image
  most likely caught the 150ms colour transition. Not a finding.

## DEFERRED (seen, outside this step)

- `DESIGN.md` describes an indigo palette (`primary: #4f46e5`) that no longer matches `globals.css` (sage
  and forest, action `#f5f888`) `[V]`. Colour judgements here use `globals.css`.
- Change and Remove are 28px tall; they carry the `tap` class (44px hit area via `::before` in
  `globals.css:191-195`) and fall under the spec's DEFERRED note on card button sizes.
