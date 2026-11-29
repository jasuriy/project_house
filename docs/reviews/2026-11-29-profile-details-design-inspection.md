# Profile details and Edit profile: design inspection (2026-11-29)

Scope: only the new parts of `docs/design/profile-details/profile.html` (profile head, banner,
Open to work, headline, bio, facts, Edit profile, saved notice, logged-in header group) and
`docs/design/profile-details/edit.html` (all states). The card grid and `auth.css` itself are not
reviewed. Read-only: no mockup was edited.

Method: read both mockups, both design-notes files and the app precedents they cite; measured the
pages at 1440 x 900 and 1920 x 1080 in Playwright (Chromium, after `document.fonts.ready`) from
`http://127.0.0.1:8765/profile-details/`; read the existing screenshots; searched the ui-ux-pro-max
database (`--domain ux`) for each concern. Where the database had no match it is said so.

Not re-reported (already verified by the caller): the font sizes, no sideways scroll, where the
first card row ends, the 86px Save scroll, the 32px Back and 20px checkbox, phone layouts, the
fields Bek chose, the headline/company overlap (question 2).

## Summary

1. Edit `#empty`: the dashed "No banner" frame looks like the app's click-or-drop upload slot but
   is an inert box; a separate button does the job (dead affordance plus duplicate control).
2. Edit `#github`: "Fill from GitHub" is drawn in a state where it would do nothing (every field it
   fills is already filled), sits in a card that holds only half the fields it fills, and pushes
   that card's title 6px out of line.
3. Edit: the username box draws "/u/" inside the box with a fixed 42px padding; at 1920 the prefix
   touches the value ("/u/jasurbek"), and the hint under it repeats the same address in full.
4. Edit: two buttons with the same accessible name "Remove"; the counters are hidden from screen
   readers; the checkbox's hint is read as part of its name.
5. Edit: when Change / Remove take effect (at once or on Save) and what leaving the page does to
   them is not decided anywhere, so the build has no rule to follow.

## Findings

### 1. [MAJOR] The empty banner frame looks like an upload slot but does nothing

- Page and element: `edit.html#empty`, Photo and banner card, the "No banner" frame and the
  "Upload banner" button under it.
- What is wrong:
  - [V] The empty frame is a plain `div` with a dashed outline and the text "No banner"
    (`edit.html:52`, `edit.html:185-186`). It has no role, no click handler and no drop handler.
  - [V] The CSS comment calls the dashes "the edit-in-place cue of the upload page"
    (`edit.html:49`). In the app, that dashed slot IS the control: `video-slot.tsx:140-163` is a
    `<button>` with `border-dashed`, an `onClick` that opens the file picker and `onDrop` that
    uploads the dropped file.
  - [D] So in this app, dashes mean "click or drop here". This frame borrows the look without the
    behaviour, and the real control is a second element ("Upload banner", `edit.html:96`) below
    it. Two elements for one job, and the bigger, more inviting one is dead.
  - Evidence: `docs/design/profile-details/edit-empty-1440.png` (frame at y 266-342, button at
    y 348-388).
- Guideline: ui-ux-pro-max "Input Affordance" (Forms): inputs must look interactive, and by the
  same rule non-inputs must not look like inputs. No database row covers drop zones directly; the
  rest is my judgment plus the app's own precedent.
- Why it matters: a visitor clicks or drops a file on the dashed box, nothing happens, and the
  page feels broken.
- Fix (recommended): make the empty frame the control, exactly as `video-slot.tsx` does: a
  `<button type="button">` filling the 8:1 frame, with the text "Upload banner" (plus "or drop it
  here" on hover-capable screens), `aria-describedby="banner-hint"`, and drop handling. Then delete
  the separate "Upload banner" button in the empty state. Keep "Change banner" and "Remove" when a
  banner exists. Alternative if drop is not wanted: keep the button and draw the empty frame as a
  plain `--chip` fill with no dashes.

### 2. [MAJOR] `#github`: "Fill from GitHub" is shown where it does nothing, in the wrong card

- Page and element: `edit.html#github`, the "Fill from GitHub" button in the "About you" card head
  (`edit.html:134`).
- What is wrong:
  - [V] The notes define the action as "asks GitHub again and fills the empty fields"
    (`design-notes.md:117`). Bek's rule is "anything already typed is never overwritten"
    (`profile-page/design-notes.md:147-148`).
  - [V] In the `#github` state every field it could fill is already filled: bio, company and
    location are all set, and Open to work is ticked (`edit.html:142`, `151`, `155`, `144`).
  - [D] So the state drawn to sell the idea shows a button that would change nothing. Bek is asked
    to decide question 3 on a picture of a no-op.
  - [V] The button fills bio (in "About you"), company and location (in "Details", a different
    card, `edit.html:147-161`), and maybe Open to work. Placed in the "About you" head, it says
    "this fills About you", which is only half true.
  - [V] The 40px button makes that card head 40px tall instead of 28px. "About you" then sits at
    y=202.5 while "Photo and banner" is at y=196.5 in the next column: 6px out of line. The whole
    right column moves 12px down (Save moves from 942.5 to 954.5). Measured at 1440.
- Guideline: ui-ux-pro-max "Submit Feedback" (Forms): show a result after the action. No row
  covers placement; the rest is my judgment.
- Why it matters: a button that does nothing when pressed, or whose reach is unclear, costs trust.
  It also makes question 3 look simpler than it is.
- Fix (only if Bek says yes to question 3):
  - Move the button to page level, next to or under the h1, not inside one card. Name it for what
    it does: "Fill empty fields from GitHub".
  - Show it only when GitHub is connected AND at least one fillable field is empty.
  - After it runs, say what changed, under the button. For example "Filled bio and location from
    GitHub. Save to keep them." or "Nothing to fill: your fields are already filled in."
  - Redraw `#github` with some fields empty, so the picture shows the action doing something.

### 3. [MAJOR] Username box: the "/u/" prefix touches the value at 1920 and repeats the hint

- Page and element: `edit.html`, "Name and address" card, Username field (`edit.html:39-40`,
  `edit.html:124-125`).
- What is wrong:
  - [V] The prefix is drawn absolutely at `left: 14px`, and the input gets a fixed
    `padding-left: 42px` (`edit.html:40`). The prefix font follows `--fs-body`, 15px at 1440 and
    17px at 1920. The padding does not follow it.
  - [V] Measured gap between the end of "/u/" and the start of the value: 4.5px at 1440 (the
    prefix ends at x=110.0, the value starts at 114.5) and 1.9px at 1920 (121.1 to 123.0).
  - [V] Screenshot `.playwright-mcp/pd-username-1920.png` shows "/u/jasurbek" with no space. At
    1440 it reads "/u/ jasurbek" with a visible space (`edit-1440.png`). The same control looks
    different at each width, and at 1920 the muted prefix reads as part of the value.
  - [V] Redundancy: the hint directly under the box already spells out the address in full
    ("projecthouse-pied.vercel.app/u/**jasurbek**", `edit.html:125`). "/u/" in the box is a
    partial copy of the same fact.
  - [V] The hint text is hard-coded in the mockup (`edit.html:125`, `191`). The site address is a
    setting (`backend/app/config.py:21`).
  - [V] The mockup does not update the hint while you type: only the counters have input
    listeners (`edit.html:213`).
- Guideline: none of my ui-ux-pro-max searches returned a row on input prefixes ("Input Labels"
  only requires a visible label, which is met). The rest is my judgment.
- Why it matters: the value looks glued to a muted fragment, and the same address is shown twice
  in two different forms.
- Fix (recommended): remove the in-box "/u/" prefix and `box--prefixed`, and keep the hint as the
  single place that shows the address. Build rules for the hint:
  - it shows the configured site origin, not a hard-coded host;
  - it updates the bold username as the person types.

  Alternative: keep the prefix and delete the address from the hint. Then measure the prefix's
  width at run time, or set it as a flex segment next to the input, so the gap is the same at
  every width (8px).
- Related note: in `#errors` the error replaces this hint (the kit's one-message slot, which is
  inherited and fine). But the hint is the only line that says "Changing the username changes
  this address". Part C will decide whether old links break, so its copy may need a warning that
  survives an error. Record it for Part C, not now.

### 4. [MAJOR] Two buttons named "Remove"

- Page and element: `edit.html` default, `#errors`, `#saving`, `#github`: the "Remove" button next
  to "Change banner" (`edit.html:97`) and the one next to "Change photo" (`edit.html:108`).
- What is wrong:
  - [V] Both buttons have the accessible name "Remove", measured from the rendered DOM: the
    focusables list at 1440 shows `BUTTON "Remove"` at x=228 and again at x=317.
  - [V] Neither has an `aria-label` or `aria-describedby`.
  - [D] A screen-reader user moving by button hears "Remove, button" twice and cannot tell which
    one removes the photo.
- Guideline: ui-ux-pro-max "Compact Control Semantics" (Accessibility, Critical): the accessible
  name must say what the control acts on. WCAG 2.4.6 (headings and labels describe purpose) is
  the standard behind it.
- Why it matters: pressing the wrong one removes the wrong image.
- Fix: visible text "Remove banner" and "Remove photo". If the short visual is wanted, keep
  "Remove" visible and add `aria-label="Remove banner"` / `aria-label="Remove photo"`. The label
  starts with the visible word, so speech input still works.

### 5. [MINOR] The character counters are hidden from screen readers

- Page and element: `edit.html`, Headline and Bio counters (`edit.html:137`, `edit.html:141`).
- What is wrong:
  - [V] Both counters carry `aria-hidden="true"`, and nothing else tells assistive technology the
    limit.
  - [V] The inputs rely on `maxlength` (80 and 160, `edit.html:138`, `142`).
  - [D] A pasted 200-character bio is cut at 160 with no word to the user.
  - [D] The notes give the reason for always showing the counters: "so the limit is known before
    typing" (`design-notes.md:64`). That reason applies to screen-reader users as much as anyone,
    yet the limit is withheld from them.
- Guideline: ui-ux-pro-max "Contextual Live Badge Updates": announce a meaningful status, not a
  bare number, and do not make every count a live region.
- Why it matters: a blind user cannot tell the limit, and loses text without knowing.
- Fix:
  - Add a static, non-live, screen-reader-only description to each field: `aria-describedby` to
    "Up to 80 characters." and "Up to 160 characters.".
  - Keep the visual counter `aria-hidden`.
  - Optional: announce once, politely, when 10 characters remain.

### 6. [MINOR] The checkbox hint is read as part of the checkbox's name

- Page and element: `edit.html`, "Open to work" checkbox (`edit.html:144`).
- What is wrong:
  - [V] The hint `<span class="check__hint">` sits inside the `<label>` that wraps the input.
  - [D] So the accessible name becomes "Open to work Shows an "Open to work" badge next to your
    name.", with "Open to work" said twice.
- Guideline: ui-ux-pro-max "Input Labels" / "Form Labels": the label names the control, and help
  text goes in a description.
- Why it matters: a long, repetitive name slows every screen-reader pass over the form.
- Fix: keep only "Open to work" inside the label. Give the hint an id and point to it with
  `aria-describedby` on the input. The row can stay the 44px click target: make the outer element
  a `div`, with the label wrapping the checkbox and its title.

### 7. [MINOR] Section title "Name and address" reads as a postal address

- Page and element: `edit.html`, left column, second card title (`edit.html:117`).
- What is wrong:
  - [V] The card holds Name and Username.
  - [V] The other column has a "Location" field ("Tashkent, Uzbekistan", `edit.html:155`).
  - [D] "Address", placed next to a location field, reads as a street address. The web-address
    meaning only comes clear after reading the hint.
  - [V] Smaller point: the first card is titled "Photo and banner", but it shows the banner first
    and the photo second (`edit.html:92-113`).
- Guideline: no database match for section naming. My judgment.
- Why it matters: a visitor scanning the titles looks for their city under "address".
- Fix: rename the card "Name and username". Make the first card's title follow its order: either
  "Banner and photo", or put the photo first. I recommend the photo first, since the photo is
  shown on every page (header, menu, cards) and the banner only on the profile.

### 8. [MINOR] Second-row cards start 19px apart (37px at 1920)

- Page and element: `edit.html`, the two-column card layout (`edit.html:28-29`).
- What is wrong:
  - [V] "Name and address" starts at y=576.9 and "Details" at y=557.5 at 1440, so their titles sit
    19.4px apart side by side.
  - [V] At 1920 the tops are 662 and 625: 37px.
  - [V] The column bottoms are also uneven: 871.9 and 918.5 at 1440.
  - [D] The notes chose "each card as tall as its content" on purpose (`design-notes.md:58`). The
    result is a masonry layout whose offset is small enough to look like a mistake, not a
    choice.
- Guideline: no database match ("alignment grid consistency" returned 0 results). My judgment.
- Why it matters: titles that nearly line up look like a layout bug to a careful eye.
- Fix (recommended): lay the four cards out as one 2 x 2 grid with rows, so each row's cards
  start at the same y. Drop `.col`, put the four sections straight into `.cols`, and use
  `align-items: stretch`. The cost is 19px (37px at 1920) of empty space at the bottom of the
  shorter card in each row.
- Owner decision: rows lined up (my recommendation), or keep content-height cards as the notes
  chose?

### 9. [MINOR] When Change / Remove take effect, and leaving with unsaved edits, are undefined

- Page and element: `edit.html`, image buttons, Back, Save.
- What is wrong:
  - [V] The notes give one way out, Back, and give no rule for edits that were never saved
    (`design-notes.md:61`). Line 104 says the unsaved-changes choice is "my own judgment", but
    the choice itself is not written down.
  - [V] Part D will upload directly to R2 (`design-notes.md:128-131`).
  - [D] Nothing says whether choosing a banner, or pressing Remove, changes the live profile at
    once or only on Save. Nothing says what happens to an uploaded-but-unsaved image when the
    person presses Back.
  - [V] "Remove" turns red on hover (`edit.html:46`), which signals an immediate destructive act.
    That is wrong if the removal waits for Save.
  - [V] For a GitHub account, `avatar_url` holds the GitHub picture (`design-notes.md:129-130`).
    The mockup does not say what Remove shows then (the letter?), or whether a later Connect
    GitHub brings the picture back.
  - [V] App precedent: the upload page also drops unsaved work when you leave
    (`profile-page/design-notes.md:113`, D24). No `beforeunload` exists in `frontend/src` (grep:
    no hits).
- Guideline: ui-ux-pro-max "Confirmation Dialogs" (prevent accidental destructive actions) and
  "Submit Feedback".
- Why it matters: a person may think Remove already took effect, or lose nine edited fields with
  one Back click.
- Fix (recommended):
  - (a) Every change, images included, is staged in the form and applied only by Save. The
    preview shows the staged result (the empty frame or the letter), and Remove is not red.
  - (b) Leaving with changes asks once ("Leave without saving?"), via Back and `beforeunload`.
  - (c) Save replaces the history entry, so the browser's back button does not land on a
    submitted form.
  - (d) Removing the photo shows the letter, and a later Connect GitHub does not refill it.
- Owner decision: staged until Save, with a leave warning (my recommendation), or apply at once
  and accept the upload page's lose-on-leave rule?

### 10. [MINOR] The banner is centre-cropped with no control

- Page and element: `edit.html` banner preview, `profile.html` banner (`edit.html:51`,
  `profile.html:113`).
- What is wrong:
  - [V] Both frames use `object-fit: cover` at 8:1, with no way to move the image.
  - [D] A 16:9 photo keeps (16/8)/9 = 22% of its height, the middle strip. A 4:3 photo keeps 17%.
  - [V] The only guard is the hint "Wide images work best: 1600 x 200" (`edit.html:99`).
  - [D] The photo is cropped the same way to a circle, which is less of a problem with "a square
    photo works best".
- Guideline: no database match. My judgment.
- Why it matters: most people upload an ordinary photo, and the part they wanted is cut off.
- Fix: the edit preview already shows the crop before Save (good). For Part D, add a vertical
  "drag to reposition" control on the banner preview that stores one focal value (0-100%), used
  as `object-position` on both pages.
- Owner decision: add reposition in Part D, or accept the centre crop for now? I recommend adding
  it, since it is one number per banner.

### 11. [MINOR] Small spec contradictions a builder could misread

- [V] `profile.html:119` comment: "Open to work: the type badge's colours (D29), body size so it
  reads next to a 40px name". The value is `--fs-cap` (13px), not body (15px), and the height is
  32px. The project type badge on the same page is 28px tall (measured `.badge` 28px vs `#open`
  32px at 1440). Decide which is meant (32px is reasonable next to a 40px name), then fix the
  comment so the build does not "correct" it.
- [V] Different text widths: the headline is capped at 72ch of 17px = 770.9px and the bio at 72ch
  of 15px = 669.5px (`profile.html:122-123`, measured). The block has two right edges, plus the
  facts row, which is uncapped. Fix: give both one cap in fixed units (for example
  `max-width: 44rem`, about 704px).
- [V] Banner radius: the profile banner uses 16px (`profile.html:113`) and the edit preview 12px
  (`edit.html:50`), yet the notes call the preview "the profile's 8:1 frame". Use 16px for both,
  or note that the preview is scaled down on purpose.
- Why it matters: small, but each one invites a "fix" in the wrong direction during the build.

## Proposed type scale

On scale, as the caller has already verified. No change proposed.

| Role | 1440 | 1920 (wide step) |
|---|---|---|
| Page title / name (h1) | 40 / 1.1 / 700 | 56 / 1.1 / 700 |
| Section title, headline, handle | 17 / 28 or 1.5 / 600 (title), 500 (headline), 400 (handle) | 21 |
| Body, bio, facts, inputs | 15 / 1.5 (bio 1.6) | 17 |
| Label, hint, counter, badge | 13 / 20 | 15 / 24 |

## Proposed spacing / radius set

| Token | Values in use (new parts) | Proposal |
|---|---|---|
| Radius | 8 (buttons, Back), 10 (boxes, notice), 12 (edit banner preview, menu), 16 (cards, profile banner), 999 (badge) | Keep 8 / 10 / 12 / 16 / 999. Edit banner preview 12 -> 16 to match the profile banner (finding 11) |
| Head stack gaps | handle +4, headline +8, bio +4, facts +8 | Fine as is: the 4px gap ties the bio to the headline |
| Card gaps | `--gc` 16 / 24, section gap 16, padding `--pi` 24 / 32 | Fine. Row alignment is in finding 8 |
| Prefix padding | fixed 42px | Remove (finding 3) |

## Checked and fine

- 48px line [V]: Back, banner, profile band, photo ring (avatar at x=52 with a 4px ring, so its
  outer edge is at 48), h1 and both edit columns start at x=48. The banner and the band end at
  x=1376.9, the same as the grid.
- Edit profile button [V]: its top (y=310.1) matches the name box top (310.1). Centre 330 vs the
  name glyph centre 331. It sits at the band's right end, on the same 1376.9 line as the banner.
- Owner + longest name (not drawn in the mockup, injected at run time) [V]: the name wraps to two
  lines (right edge 884 at most), the badge moves to its own line, and the button stays at
  x=1279-1377 with no overlap. No sideways scroll (scrollWidth 1425 at a 1440 window with a
  scrollbar).
- Open to work badge [V]: contrast `#3730a3` on `#e9e7fd` = 8.19:1. It wraps under a long name
  (`profile-long-1440.png`).
- New colour pairs [V], all at least 4.5:1:
  - muted on chip ("No banner"): 5.88
  - muted on white (counter, prefix, Remove): 6.65
  - placeholder `#6e6c88` on white: 5.04
  - Connect GitHub `#4338ca` on page: 7.27
  - facts muted on page: 6.12
  - bio ink-2 on page: 9.78
  - error red `#b91c1c` on page `#f5f5fa`: 5.95 (so above that on white [D])
- Heading order [V]: profile h1 (name), then sr-only h2 "Projects", then card h3. Edit page h1
  "Edit profile", then four h2 section titles. No skipped levels.
- Links in facts [V]: the GitHub link's `aria-label` "jasuriy on GitHub (opens in a new tab)"
  contains the visible text, so label-in-name holds. Email is a `mailto:` link. Company and
  location are plain text, as the notes say.
- Banner `alt=""` on the profile: decorative, correct. Edit preview `alt="Your banner"`: fine.
- Labels [V]: every text input and the textarea has a `<label for>`. Public email is
  `type="email"`.
- Focus [V]: the global `:focus-visible` 2px indigo outline comes from `auth.css:18`, and boxes
  get the kit's focus ring. Tab order follows the DOM, left column then right, then Save.
- Inherited and fine (precedent cited, not findings):
  - `aria-disabled` on Save while saving (`auth-forms.tsx:104`)
  - an error replacing the hint in the same slot (the kit, `auth.css:92`)
  - the "Profile saved." notice copying the GitHub notice pattern (`lib/github.ts`)
  - Connect GitHub in the facts row (step 4)
  - SiteHeader (52px) on a settings page, as on the auth and project pages
    (`auth-shell.tsx:13`)
- Not raised on purpose: at 1920 the bio textarea is 827px wide (more than 72ch per line),
  because of Bek's full-width rule. With no live preview, the person cannot see the profile's line
  breaks while typing. Minor, and the full-width choice is Bek's.
- On-submit errors [D]: the notes do not say where focus goes after a failed Save. The app's form
  precedent focuses the first invalid field (`auth-forms.tsx:38`, `project-editor.tsx:93`). State
  that in the notes for Part B.
- The file-size error is shown when a file is picked, not on Save. It should be announced with
  `role="status"`, as `video-slot.tsx:173` does. The mockup swaps a plain `<p>`
  (`edit.html:204-205`).

## Counts

MAJOR 4 (findings 1-4), MINOR 7 (findings 5-11), BLOCKER 0.
