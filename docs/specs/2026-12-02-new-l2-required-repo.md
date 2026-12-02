# /new layout L2, Built with under the story, repository required

Date: 2026-12-02. Bek's decisions, from the layout proposal (scratchpad `brand-v1`, option L2):

- "this looks better" about L2, whose frame shows the linked repository as one row in the form.
- "L2 ni hozir boshla" (start L2 now).
- "ha ostiga o'tsin": Built with moves under The story on the project page too.
- "repository is a must": the GitHub repository stops being optional.

Colours, fonts and icons do not change here. They are a separate, later task.

## Why

At 1440x900, /new scrolls 330 px [V, Playwright on the local app, 2026-12-02].

| Column | Cards | Ends at |
|---|---|---|
| Left | About the project 462 px, Facts 245, Built with 245, Repository 159 | y=1215 |
| Right | Demo video 539 px, author row, The story 226 | y=897 |

Shrinking the video alone cannot fix this, because the right column is already the shorter one. In the HTML rebuild, moving Built with into the wide right column removed the scroll: 7 chips fit on one line there, so the card keeps one height. The rebuild is about 30 px more compact than the live page. So on the real page, 1536x864 may still scroll a little [D]. The built page must be measured.

## Changes

1. **Repository is required.** Backend:
   - `repo_url` becomes required in the create schema;
   - the catalog's `required_fields` gains `repo_url`, so the form counts it;
   - a request without it gets a 422 that names the field;
   - the existing rule stays: the link must be a real, public GitHub repository that has been connected.

   The DB column stays nullable and there is no migration. Rows created before this change keep working, and the project page keeps its no-repository branch for them.

2. **Ready bar: 6 parts.** Repository joins `READY_PARTS` (`components/editor/sections.ts`), so the header reads "N of 6 ready". `FOCUS_ORDER` gains the repository box, so a failed Render focuses it when it is missing. The "Optional" label on the Repository card is removed.

3. **The linked repository is one row in the form.** It shows the owner/name, a "Public" badge, and Change and Remove buttons. The file and README preview no longer shows in the form; it stays on the project page.

4. **/new layout L2** (desktop, from 1100 px):

   | Column | Cards, top to bottom |
   |---|---|
   | Left | About the project, Facts, Repository |
   | Right | Demo video, author row, The story, Built with |

   - Built with keeps its two rows: languages, then frameworks and tools. In the wide column, all 7 chips fit on one line.
   - **Video slot.** It takes the height the right column has left, with a sensible minimum and maximum. A picked video is letterboxed inside the same box, so choosing a video never changes the page height.
   - **Visual reference:** scratchpad `brand-v1/frames/cur-l2-empty.html` and `cur-l2-filled.html`, rendered as `brand-v1/png/cur-l2-*.png`.

5. **Project page:** Built with moves under The story, in the video column, so the form still mirrors the page.

6. **Phones and tablets** (below 1100 px) stay one column. Built with goes right after The story there too. DOM order follows the reading order, so keyboard and screen-reader order match what people see (D30).

## Not changed

- Colours, fonts, icons, the header and the feed.
- The DB schema. There is no migration.

## Verification

- Backend: `pytest` and `ruff`. Running pytest empties the shared test DB, so reseed it before browser checks.
- Frontend: `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build`.
- On a production build (`next build && next start`, test DB plus the stand-in R2), measure `scrollHeight - innerHeight` for /new:

  | | Targets |
  |---|---|
  | States | empty; filled (7 languages, 5 tools, 2 deliverables, a video, a linked repository) |
  | Sizes, target 0 | 1440x900, 1920x1080 |
  | Sizes, number reported | 1536x864, 1280x800 |
  | Also checked | no horizontal overflow; 390 px and 768 px layouts |

- On the project page, check that Built with sits under the story at 1440, 768 and 390.
- Screenshots go in `docs/design/new-l2/`.

## Verification results (2026-12-02, production build, test DB, stand-in R2, real GitHub)

Commands, run after the last source edit:

- `pytest -q` (backend, `TEST_DATABASE_URL` = the local test DB): 348 passed. `ruff check .`: all checks passed. `ruff format --check .`: 54 files already formatted.
- Frontend: `npx tsc --noEmit` and `npm run lint`: no output (clean). `npm test`: 5 pass, 0 fail. `npm run build`: compiled, 11 pages.

Measured `scrollHeight - innerHeight` for /new, in px (Playwright, filled = 7 languages, 5 tools, 2 deliverables, a video, a linked repository):

| Size | Empty | Filled | Target |
|---|---|---|---|
| 1440x900 | 73 | 109 | 0, NOT MET |
| 1920x1080 | 0 | 0 | 0, met |
| 1536x864 | 109 | 145 | number only |
| 1280x800 | 173 | 228 | number only |

- Horizontal overflow: `scrollWidth - innerWidth` is 0 at 1920 and -15 (the vertical scrollbar) elsewhere, so none. Also none at 768 and 390, empty and filled.
- DOM and visual order is About, Demo video, The story, Built with, Facts, Repository at every size; on the project page it is name card, video, story, Built with, facts, repository at 1440, 1920, 768 and 390 (Built with sits under the story at all of them).
- Video slot (empty, 1440x900): 799x253; the picked video is 798x216 in the filled state with the page height unchanged by the pick (the box is the same, the video is letterboxed inside it). At 1920x1400 the slot is capped at 16:9 of its width (564 px, computed max-height 564.161px).
- Why 1440x900 misses: the left column alone is 890 px (About 462, Facts 245, Repository 159, two 12 px gaps) against 816 px available (900 - 52 header - 32 padding), so it scrolls 73 px whatever the right column does; the right column is stretched to the left one (both end at y=958). Filled adds 36 px to About ("What people get" chips sit under the select, not inside it) and 36 px to each Built with field, so Built with is 317 px, not constant, and the left column grows to 926 px. The rebuild's "keeps one height" assumed chips inside the field. With injected compact tokens (fields 40 px, card padding 16 px, gaps 12 px) the filled page still scrolls 44 px at 1440x900 [measured, throwaway CSS, not in the code].
- Render with a linked repository ran end to end (project created, project page shows Built with under the story). A failed Render with nothing filled focuses the name field and lists "Repository" among the parts; Missing shows beside the GitHub link label; a typed but unlinked link shows "Press Link to check it." instead of Missing.
- Screenshots: `docs/design/new-l2/` (empty-/filled- at 1440x900, filled 1536x864 and 1920x1080, empty 1920x1080, /new at 768 and 390 empty and filled, project page at 1440, 768 and 390).

## Follow-up (Bek, 2026-12-02): no fit-to-one-screen target; chips in the field; sticky header

Bek: "if you try to match my screen size how about others? people use different screens." So the
goal is no NEEDLESS scroll, not zero scroll on one size. He approved ("ha"):

7. **Chosen chips sit inside the field box** (`components/ui/chips-field.tsx`; used by What people
   get, Programming languages, Frameworks & tools), as in the approved L2 frame. Empty: the box is
   44px with the placeholder. With chips: the box grows by whole chip rows, chips wrap inside it,
   the chevron stays at the right. Constraints: no button inside a button (a chip's remove control
   cannot live inside the trigger button), so the box is a container holding the chip list and the
   trigger; clicking empty space in the box opens the chooser as today; the "N of M chosen" text is
   replaced by the chips themselves (keep an sr-only count for screen readers); keyboard order:
   each chip's remove control, then the trigger. Phone: same, and every remove control keeps a
   44px touch area (the existing `tap` class).
8. **The /new header is sticky** (`components/editor/editor-header.tsx`): the header bar stays at
   the top while the page scrolls, so "Render project" and the ready count are always in view on any
   screen height. Only the bar is sticky, not the existing-account notice under it. It must stay
   above popovers' page content but below open popovers/sheets and dialogs (check z-index).

Verification for 7-8: the same commands; on a production build measure, for 1280x720, 1366x768,
1536x864, 1920x1080 and 390x844, empty and filled: both desktop columns end within 16px of each
other, picking a video or adding chips changes nothing above the changed card, the header stays in
view after scrolling to the bottom, no horizontal overflow. Screenshots in docs/design/new-l2/.

## Verification results for follow-up 7-8 (2026-12-02, production build, test DB, stand-in R2, real GitHub)

Gates, run after the last source edit: `npm run lint` and `npx tsc --noEmit` clean (no output); `npm test` 5 pass, 0 fail; `npm run build` compiled, 11 pages. Backend untouched, pytest not run.

Implementation: `ui/chips-field.tsx` (the box is a `div` with the `box` classes; chips list above a full-size trigger button, only the remove buttons take clicks; one chip row is 44px with the borders, more chips add whole rows; sr-only "N of M chosen" linked by `aria-describedby`; after a chip is removed focus goes to the trigger); `editor/editor-header.tsx` (`sticky top-0 z-20`, under the choosers and dialogs at z-30 and z-40).

Measured at the end of the page (Playwright; filled = 2 deliverables, 7 languages, 5 tools, a video, a linked repository). L and R are the lowest card bottoms of the left and right column in page px, diff = R - L; scroll = `scrollHeight - innerHeight`.

| Size | State | L | R | diff | scroll | Header after scroll to bottom | Horizontal overflow |
|---|---|---|---|---|---|---|---|
| 1280x720 | empty | 962 | 962 | 0 | 258 | top 0, Render clickable | 0 |
| 1280x720 | filled | 962 | 962 | 0 | 258 | top 0, Render clickable | 0 |
| 1366x768 | empty | 962 | 962 | 0 | 210 | top 0, Render clickable | 0 |
| 1366x768 | filled | 962 | 962 | 0 | 210 | top 0, Render clickable | 0 |
| 1536x864 | empty | 962 | 962 | 0 | 114 | top 0, Render clickable | 0 |
| 1536x864 | filled | 962 | 962 | 0 | 114 | top 0, Render clickable | 0 |
| 1920x1080 | empty | 1007 | 1064 | 57 | 0 | top 0, Render clickable | 0 |
| 1920x1080 | filled | 1003 | 1064 | 61 | 0 | top 0, Render clickable | 0 |
| 390x844 | empty | 2336 | one column | - | 1508 | top 0, Render clickable | 0 |
| 390x844 | filled | 2336 | one column | - | 1508 | top 0, Render clickable | 0 |

- Not met, 1920x1080: the columns end 57 px (empty) and 61 px (filled) apart, target 16. The page is one screen high and the right column stretches to the bottom of it, while the left column is as tall as its cards; the video slot is capped at 16:9, so it cannot take the rest. Not changed here.
- Not met, "adding chips changes nothing above the changed card": at 1280x720 and 1366x768, the seventh language wraps to a second chip row, so Built with grows 36 px and the Demo video card above it shrinks by 36 px (the video slot gives the room back, because the right column's height is set by the left one). At 1536x864 and wider the 7 languages fit one row and nothing moves. The deliverables chips in About (2 chips, one row) and the 5 tools move nothing at any measured size. Picking the video moves no card at any size.
- At 1920x1080 linking the repository makes the Repository card 4 px shorter (the linked row is shorter than the 70 px reserved for the field at the wider type scale). This is the earlier repository row, not part of 7-8.
- Keyboard (1440x900): from Short description, Tab goes to each chip's remove button in order, then the trigger; with no chips, Tab goes straight to the trigger. Enter and Space on the trigger open the chooser (focus in its search box); Escape closes it and focus returns to the trigger. Enter or Space on a remove button removes the chip and focus moves to the trigger; the box returns to 44 px when empty. A click on empty space in the box opens the chooser. Focus ring: the trigger shows the box border in primary plus the 3 px ring (rgba(79,70,229,0.16)); a remove button shows a solid 2 px primary outline. A bug found and fixed during the check: `outline-none` plus `focus-visible:outline-2` draws no outline (Tailwind 4 keeps the style as none), so the remove button needs `focus-visible:outline-solid`; the same pattern in `ui/tag-picker.tsx`'s remove buttons was left alone (outside this task).
- Phone (390): the remove button is drawn 20x20 and its `::before` touch area is 44x44.
- z-order: with the Deliverables chooser open and the page scrolled until its panel top is 20 px from the top of the window (1280x400), the panel draws over the sticky header; at 390 the dimmed backdrop covers the header and the sheet is above it.
- Screenshots in `docs/design/new-l2/`: `chips-filled-1440x900.png`, `chips-focus-trigger.png`, `chips-focus-remove.png`, `chips-built-390.png`, `sticky-<size>-filled-top.png` (1366x768, 390x844) and `sticky-<size>-filled-bottom.png` (1280x720, 1366x768, 1440x900, 1536x864, 1920x1080, 390x844), `sticky-1280x400-chooser-over-header.png`, `sticky-390-sheet-open.png`.

### Follow-ups to 7-8 (2026-12-02)

- Sticky header and focus: `EditorLayout` (`editor/project-editor.tsx`) sets `scroll-padding-top: 88px` on the document in a layout effect and removes it on unmount, so it applies on /new only. 88 px is the 52 px header plus the field's label row. Measured at 1366x420, page scrolled to the bottom, `element.focus()`: the Story "problem" field lands with top at 13 px (label at -13 px, under the header) without the padding and at 232 px (label 206 px, header bottom 52 px) with it. Failed Render at 1366x768 (everything filled except Project name, scrolled to the bottom, Render pressed): focus goes to Project name, label top 137 px, field top 163 px, header bottom 52 px, so both are fully visible (the page scrolls back to y=0 there, so this case alone does not exercise the padding). Shift+Tab through 12 fields from the bottom: every focused control's top stayed at or below the header's bottom (52 px).
- `ui/tag-picker.tsx`: the chooser's chip remove buttons got `focus-visible:outline-solid`. Keyboard check in an open chooser (Shift+Tab from the search box to the last remove button): computed outline `solid 2px rgb(79, 70, 229)`. Screenshot `docs/design/new-l2/chips-chooser-focus-remove.png`; `sticky-1366x768-failed-render-focus.png` shows the failed Render.
- Gates after these edits: `npm run lint` and `npx tsc --noEmit` clean, `npm test` 5 pass 0 fail, `npm run build` compiled, 11 pages.
