# Profile page: sidebar layout (direction A, refined)

Date: 2026-12-01. Approved by Bek: "I like this design and build this" (artifact
https://claude.ai/artifact/6KNqCxrS4yn9dUcU8RhzGM). Banner: "Olib tashlash". Add project: option 2
(drawn in the approved frames: it moves to the right edge on your own profile).

Design reference: `docs/design/profile-details/profile-sidebar.html` (copy of the artifact).
`profile-cover.html` is superseded.

## What changes

1. **Layout** (`app/u/[username]/page.tsx`). From `desk` (1100px; at 1024 the cards would collapse to one column) a two-column grid: the identity
   column 320px (360px on wide), a 48px gap, then the projects. Row 1: Back | "Projects N" (both 32px
   tall). Row 2: the identity column | the cards or the empty state. DOM order: notice, Back, identity,
   heading, cards, so below `desk` the page stacks in reading order (Back, person, projects).
   Cards: `auto-fill, minmax(min(100%, 300px), 1fr)`: 3 columns at 1440, 2 at 1280 and 1100, 4 at 1920. A notice sits above the grid, so when it hides itself the page moves up as one piece.
2. **Identity column** (`profile-head.tsx`, rewritten). No card, no banner: photo (140px, the same
   ring), name (h1, 32px; 28px on phones, 40px on wide), @username, Open to work, headline, bio, the
   facts as a vertical list, then for the owner a row under a hairline: Edit profile (the existing
   quiet button, text only) and Log out (muted text action with icon). GitHub fact reads
   `github.com/<login>` (it repeated the @username before).
3. **Back**: a new BackLink variant `row`: the `page` look without its margins, 32px tall, so its
   baseline matches the heading. The `cover` and `cover-plain` variants are removed (no other user).
   Back shows on phones too, as it does on the project page (it covers nothing now).
4. **Header**: `AccountNav` gets `showMenu` (default true). The profile page passes
   `showMenu={!isOwner}`: on your own profile the avatar menu is not drawn and Add project sits at
   the right edge. Everywhere else nothing changes.
5. **Log out**: the log-out logic moves out of `AccountMenu` into `useLogOut()` in
   `account/log-out.tsx`, used by the menu item and by the new `LogOutButton`. Same behaviour: POST,
   then a full reload.
6. **Banner removed from the frontend**: `BannerField` deleted; `IMAGE_IDS = ["photo"]`; the Edit
   profile card is titled "Photo" (the field's own "Photo" label is kept for screen readers only, so
   the word is not shown twice); the form sends no banner fields. `lib/api.ts` keeps its banner
   types: they describe the API, which still has them.
7. **Small copy fix**: the Open to work hint says "under your name" (the badge is no longer beside it).
8. **Name**: a new type token `text-name` (`--fs-name`: 28px phone, 32px, 40px wide), plus
   `hyphens-auto` for words the browser can hyphenate. Measured: a word longer than the column
   ("Muhammadyusufovich", 32px in 320px) breaks mid-word with no hyphen in Chromium
   (`overflow-wrap:anywhere` does the break). Open.

## Follow-up (Bek, 2026-12-01: "don't need artifact. build it"; "why do we have empty space ...")

9. **0-project state** (`ProfileEmpty`). Was a white card whose visitor text repeated the person's
   full name, which is already beside it. Now a dashed box across the whole projects column (the
   upload page's dashed "nothing here yet" frame; Bek: it must cover the column to the right edge, a
   card-wide tile was rejected):
   - visitor: icon, "No projects yet", "See all projects";
   - owner: the whole box links to /new, "Add your first project" plus one sentence. It is not a
     second "Add project" button beside the header's.
10. **Edit profile gap.** The four cards were one 2-column grid of rows; without the banner the Photo
    card is about 196px shorter than "About you", so row 2 left a hole under it. Now two stacks from
    1100px: Photo over "Name and username", "About you" over "Details". Phones stack them in that
    order (Photo, Name, About, Details); the focus order to the first error follows it.

11. **Phone and tablet** (Bek, 2026-12-01: "now build them", no artifact). Below desk the photo sits
    beside the name and @username (72px phone, 96px from 640px; 140/152px from desk as before), and
    the details are a wrapping row (24px apart) instead of a list. On phones every detail is a 44px
    row, so the row has one even pitch and links are full tap targets. The owner's hairline spans the
    column below desk (360px from desk). A name whose longest word does not fit beside the photo
    drops under it (flex-wrap, `overflow-wrap: break-word`), so it wraps at word boundaries instead
    of mid-word. Measured at 390 (test data): first card y 748 on jasurbek's profile seen by a
    visitor (the card's top shows at the bottom of an 844px screen), y 820 on his own view, y 412 on
    a short profile; 768: two card columns, first card y 630. The even 44px detail rows cost about
    24px of that.

## Not changed (DEFERRED)

- Done 2026-12-07 (Bek: "ishlatilmay qolgan banner maydonlari"): the banner API fields, the banner
  upload kind and the frontend banner types are gone; migration 0012 drops `users.banner_key`. Old
  forms that still send `banner_*` are not refused (unknown fields are dropped). Deploy order: push,
  `modal deploy`, then migration 0012 once only the new backend answers, then the R2 `banners/`
  prefix is deleted by hand.
- `docs/design/profile-details/edit.html` still draws the banner field.
- Tablet (640-1099) links stay 32px tall (44px only below 640). An 18-letter word in a name still
  breaks mid-word in the 320px desk column (not below desk). "Log in" wraps at 768. The phone header
  button is 40x40 (all pages).
- Sticky identity column; designed 1-project state; long-name and long-bio behaviour beyond wrapping.

## Verification

lint, tsc, `npm test`, `npm run build`; local run (test DB + stand-in R2) measured with Playwright
at 1440, 1280, 1920 (owner and visitor) against the reference: Back/heading same row and baseline,
photo ring top = card top, Add project right edge = cards right edge, no horizontal scroll; 390 for
the stacked phone order; Edit profile at 1440 and 390 without the banner field; app-inspector, then
advisor.
