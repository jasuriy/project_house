# Colour direction B "Forest band"

Date: 2026-12-02. Bek's decision on the green proposal (artifact "Green Directions",
https://claude.ai/artifact/DzDfBLfwWXUEtHq2JRq8mP): "I like this B. Forest band option. build this.
then push and commit. I want to see this in live."

The palette was sampled from an image Bek chose (forest green, sage, pale sage, small yellow
accents). Layout, sizes, fonts and icons stay as they are; only colour changes, plus a light press
feedback and two focus-ring fixes.

The approved look is the proposal's B renders: the CSS that produced them was injected into the live
app, so it already matches the app's real DOM.

| | Path, under `<sp>/brand-v3/` |
|---|---|
| Renders | `png/b-*.png` |
| Stylesheets | `css/b.css`, `css/_literals.css`, `css/_motion.css` |
| Findings and fixes | `notes.md`, `inspection.md` |

`<sp>` = `C:/Users/HP/AppData/Local/Temp/claude/390d087a021edb9c/b3208616-ebb7-463a-b05d-de381d1d4a22/scratchpad`.

The build reproduces those renders in proper source code. Every colour comes from tokens, there are no attribute-selector overrides, and nothing is injected.

## Palette and roles

| Token (new or re-valued) | Hex | Role |
|---|---|---|
| page | #dae2cb | page ground (pale sage) |
| card | #ffffff | cards stay white |
| line | #c6d1b6 | card borders, dividers |
| ink | #122c16 | headings, values |
| ink-2 | #2a4232 | body text |
| muted | #3f5a45 | labels, secondary text |
| faint | #4f6553 | placeholders |
| primary | #12361f | forest: primary buttons on light surfaces, active states in cards, focus ring on light |
| primary-strong | #1f4a2d | primary hover |
| primary-ink | #12361f | text on the type badge |
| badge | #dae2cb | type badge, selected README row |
| chip | #edf4e5 | chips (mist) |
| track | #dae2cb | empty segments |
| seg-1 / seg-2 | #92a497 / #496655 | story bar |
| danger / danger-line / danger-bg | #a51b1b / #e7b8b8 / #fbefef | errors (the old #b91c1c fails on sage) |
| band (new) | #12361f | the top band |
| on-band (new) | #edf4e5 | text and wordmark on the band |
| on-band-muted (new) | #dae2cb | idle tabs, muted text on the band |
| action (new) | #f5f888 | the main action on the band: Add project, Render project, Sign up; ink is forest |
| action-hover (new) | #fafcb8 | |
| field-line (new) | #647a68 | text field borders (replaces #d3d1e0) |
| field-hover (new) | #3f5a45 | field border on hover (replaces #a9a7c0) |
| sage (new) | #c8d6b1 | avatars, avatar rings |
| mist (new) | #edf4e5 | current filter and current view on the band, icon tiles |

### Rules

- **Yellow** means one thing: the main action on the band. It is never text and never an edge on a light surface (1.19:1).
- **Active category tab and active Grid/List** on the band: a mist fill with forest ink.
- **The /new ready dashes** on the band are mist when filled, and on-band at 24% when empty.
- **"Choose video" inside the drop zone** is an outlined pill: a white fill, forest ink and a 1px forest edge. It must not compete with the yellow Render project.
- **Focus ring:** yellow on the band, forest on light surfaces. It is never the same colour as a selected fill.
- **Logo squares:** sage and yellow. PRODUCT.md's "purple squares" line is superseded by this decision.
- Every text/background pair keeps at least 4.5:1, and UI edges at least 3:1. The proposal's `notes.md` has the computed table; recompute for anything new.

## Changes

1. **Tokens** in `frontend/src/app/globals.css`: re-value the existing ones and add the new ones above.

2. **Hard-coded colour literals.**
   - **Where they are:** 53 literals in the components. `<sp>/brand-v3/colour-literals.txt` lists them with file:line. Examples: `#d3d1e0` field borders, the `rgba(79,70,229,...)` focus halos and glows, `bg-[#17162f]` video placeholders, `#9b98c4`, `#cfcbf6`, `#c9c5f5`, `#eef0f5`, `#fafafd`, `#991b1b`, and the logo fills `#4F46E5` / `#8B5CF6` in `ui/icons.tsx`.
   - **What to do:** replace each with a token, so no indigo or violet value is left in `src/`.
   - **Exception:** the teal letter badge for a technology without a logo (`#e3f4f1` / `#115e59`) stays.
   - **Primary-button glows:** `shadow-[...rgba(79,70,229...)]` goes; buttons are flat.
   - **Mapping:** follow `css/_literals.css` for which token each literal becomes.

3. **The band.**
   - Every top header (feed, project page, profile, settings, /new, admin, auth pages) gets the band background and on-band text.
   - On the feed, the search, category tabs and Grid/List switch sit inside the band: one continuous forest block from the top edge to below the tabs. Do it in markup (the toolbar inside the band's block), not with the proposal's box-shadow trick. On phones the scrolling tab row stays inside the band.
   - On the band:
     - the search pill is pale sage, and mist with a yellow 3px ring when focused;
     - the header avatar is sage with forest ink;
     - Log in and other text links are on-band.

4. **Below the band.**
   - White cards on the pale sage page.
   - Avatars sage; icon tiles (the 32px and 64px badge circles) mist.
   - The selected README row is badge-coloured, and the repo file panel is #f3f6ec.
   - Story bar: seg-1 and seg-2.

5. **Press feedback** (apple-design, from `css/_motion.css`):
   - **What presses:** buttons, the More summary, nav tabs and links in a nav, and primary link-buttons.
   - **How:** `scale(0.97)` on `:active` (not disabled), with a 100 ms ease-out transform; colour transitions 150 ms.
   - **What does not:** feed cards do not shrink.
   - **Reduced motion:** no transform.
   - **How to write it:** one small rule in `globals.css`, or a shared class used by the button styles. Pick the clearer of the two and say which.

6. **Focus fixes**, which ship with the recolour.
   - In the live app the category tabs draw no keyboard focus ring: the outline style stays `none`.
   - The header's primary button draws a white ring on the old white header.
   - Fix both in the components (`outline-solid` and the right outline colour), and check every `focus-visible:outline-2` that lacks `outline-solid`.

7. **Browser surfaces:** `::selection` in sage with ink; `accent-color` primary on checkboxes.

## Not changed

- Layout, sizes, spacing, type, icons (lucide), copy, the backend, and the API.
- (The placeholder is now item 8.)
- DESIGN.md and PRODUCT.md: they are Bek's untracked files. Do not edit them.

## Verification

1. **Commands:** `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`.

2. **Grep:** `rg -n "4f46e5|4338ca|3730a3|8b5cf6|79,\s*70,\s*229|d3d1e0|a9a7c0|cfcbf6|c9c5f5|9b98c4|17162f|e9e7fd|f1f0fa|f5f5fa|e6e5ef" -i frontend/src` returns nothing (or only the comment that names the decision).

3. **Production build** (test DB plus the stand-in R2). Render with Playwright and compare side by side with the proposal's B renders:

   | Page | Sizes and state |
   |---|---|
   | feed grid | 1440 and 390 |
   | feed list | 1440 |
   | project page | 1440 |
   | /new | filled 1440, and invalid after Render |
   | profile | 1440 |
   | Edit profile | 1440 |
   | login | 1440, including the error |

   In every render:
   - no indigo or violet pixels except technology logos;
   - the yellow action is the strongest element on the band;
   - Tab through the header and the category row shows a visible ring;
   - press feedback measures scale 0.97, and `none` under reduced motion.

4. **Layout:** element boxes are unchanged against the commit before this change (feed 1440 and 390, project 1440), except where the band markup change on the feed moves the toolbar into the band; report that difference.

5. **Screenshots** go in `docs/design/forest-band/`.

8. **/new Project name placeholder** (Bek, 2026-12-02): "e.g. Reflex" becomes "Enter your project name" (`components/editor/ident-editor.tsx`). Reflex is a real sample project name.

## Verification results

Run 2026-12-02 on the production build (test DB, stand-in R2), commit 70f3ac7 plus this change.

- **Commands:** `npm run lint`, `npx tsc --noEmit`, `npm test` (5 of 5 pass), `npm run build`: all clean.
- **Grep:** the spec's `rg` over `frontend/src` returns nothing (exit 1). Any `#rrggbb` left in `src/` is in `globals.css` tokens, except the teal letter badge in `ui/icons.tsx`.
- **Indigo pixels:** 0 unmasked in all 10 renders (photos, videos and technology logos masked; Chromium run with `--disable-lcd-text`, because sub-pixel text fringes otherwise read as blue). Control: the same count on the 70f3ac7 build gives 10812 (feed) and 9483 (project). The computed-style scan finds no indigo or violet hue either.
- **Action on the band:** yellow `#f5f888` has CIELAB chroma 55.6; the next band fills are sage 20.1, pale search pill 12.3, mist 8.1. The Add project / Render project / Sign up button is the largest yellow shape; the logo's second square is yellow too (spec).
- **Focus rings:** Tab through the feed: logo, Add project, account menu, every category tab, More, Grid, List draw a solid 2px yellow ring; search draws the yellow 3px ring; card link, author link, Like and Save draw a solid 2px forest ring. Render project on /new: solid 2px yellow.
- **Press:** transform `matrix(0.97, 0, 0, 0.97, 0, 0)` on a tab, More, the view switch, Add project and a Like button; transform transition 0.1s ease-out; the feed card link stays `none`; under reduced motion every one is `none`.
- **Layout:** boxes against 70f3ac7 for feed 1440, feed 390, feed list 1440, empty feed 1440 and project 1440. Project: no difference. Feed: only `main` (now starts below the band) and its sr-only `h1` move, and two wrapper divs are added for the band; the toolbar, cards and list keep their x, y, width and height.
- **Screenshots:** `docs/design/forest-band/` (feed grid 1440 and 390, feed list, project, /new filled and invalid, profile, Edit profile, login and login error, focus on a tab and on the search).

- **Band seam fix** (after c0c4294): live, the feed's header and toolbar were two band boxes meeting at y = 67.996, and pixel row 68 read `44,76,53` instead of `18,54,31`. Both rows now sit in one band box in `FeedHeader`; rows around the old edge read `18,54,31` at 1440, 1280, 768 and 390, and `main` still starts at 132.5. The profile header (no toolbar) is unchanged. lint, tsc, `npm test` (5 of 5) and build pass. Screenshot: `band-seam-fixed-1440.png`.

Decisions the spec did not cover: press is one unlayered rule in `globals.css` for `button`, `summary`, `nav a` and a `.press` class on the link-buttons; accent-color is set on `:root`; extra tokens for the values `b.css` used but the table does not list (`sage-line`, `dash`, `video-dark`, `video-icon`, `video-bg`, `row`, `repo-panel`, `danger-strong`, `shadow`, `halo`, `halo-strong`); the account-menu avatar rings use the band as the gap colour; Log in hover is `on-band` at 10%. Bek also asked for the Project name placeholder to become "Enter your project name".
