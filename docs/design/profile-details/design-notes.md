# Author details and Edit profile: design notes (Part A, desktop 1440 / 1920)

Design only. No app code was changed. Bek's answers that set the scope are in
`../profile-page/design-notes.md` ("Author details and Edit profile: Bek's answers (2026-11-29)").

| File | What it shows |
|---|---|
| `profile.html` (default) | The owner's profile with everything filled in: banner, Open to work, headline, bio, company, location, public email, GitHub, Edit profile |
| `profile.html#visitor` | The same profile as everyone else sees it (no Edit profile) |
| `profile.html#plain` | A new email account with nothing filled in: letter photo, no banner, Connect GitHub (owner) |
| `profile.html#long` | Every field at its limit, visitor view |
| `profile.html#saved` | The owner's profile right after Save: "Profile saved." |
| `edit.html` (default) | Edit profile, filled in |
| `edit.html#empty` | Edit profile for a new email account |
| `edit.html#errors` | A taken username, a bad public email, a banner over 10 MB |
| `edit.html#saving` | Save pressed: spinner, "Saving..." |
| `*-1440.png`, `*-1920.png` | Screenshots of every view at both widths |
| `banner-sample.svg` | A stand-in banner image (1600 x 200; shown cropped to 12:1) |

## Profile head

```
Back
[ banner, 12:1, 16px corners ]                      only when there is one; no empty strip otherwise
(photo)  Jasurbek  [Open to work]                  [Edit profile]   owner only
         @jasurbek
         Computer vision engineer: ...             headline, 17px, ink, 500
         I build inspection systems ...            bio, 15px, ink-2, at most 72 characters a line
         [bldg] Techsphere  [pin] Tashkent  [mail] email  [gh] jasuriy  [cal] Joined Nov 2026
------------------------------------------------------------------
cards
```

- **The approved band stays the same.** The photo, name, handle and line are unchanged. The new
  lines go between the handle and the facts, and each one appears only when it is filled in, so an
  empty profile looks exactly like the approved one.
- **Banner:** 12:1 (Bek, 2026-11-29: 111 px tall at 1440, 151 px at 1920; it was 8:1), the cards' 16px corners, inside the 48px
  frame, 16 px above the photo (Bek, 2026-11-29; it was 24 px). With no banner, nothing is drawn: a grey placeholder strip would be a box with no content.
  The photo does not overlap the banner. That way the band is the same whether there is a banner
  or not, which means one layout to build and test.
- **Open to work** is a badge next to the name, in the project type badge's colours (no new
  colour). Next to the name, it is the first thing a recruiter sees. It wraps under a long name.
- **Facts:** company, location, public email, GitHub, Joined: one row, each with an icon, as in
  the approved band. The email and GitHub are links (ink-2, 500). Company and location are plain
  text. GitHub's "@org" company form is never turned into a link.
- **Edit profile:** a quiet button (the GitHub button's look, 40px / 13px, like the header buttons)
  at the right end of the band, top-aligned with the name. Only the owner sees it.
- **After Save** the page goes to the profile with "Profile saved." (the "GitHub connected"
  message style).

## Edit profile page (`/settings/profile`)

- **Address without the username,** because the username can be changed on this page.
  `/settings/profile` is added to both `next` allow-lists (frontend `safeNext`, backend `safe_next`),
  so logging in from there comes back to it. Back never steps back to it (the Back allow-list names
  only reading pages).
- **A 2 x 2 grid of section cards, full width:** row 1 "Photo and banner" | "About you", row 2
  "Name and username" | "Details". Each row starts on one line; each card is as tall as its content
  (no stretching). The field kit is the approved one (label above, 44px box, message under it).
- **Changes wait for Save.** Change and Remove only change the form; nothing is stored until Save.
  Remove photo shows the letter. Leaving without saving loses the edits, with no warning, as on the
  upload page (D24). Remove is not drawn as a delete (no red hover).
- **Empty banner:** the dashed frame is itself the upload button (click, or drop an image on it),
  like the upload page's video slot. With a banner: Change banner and Remove under it.
- **One way out without saving: Back** at the top. There is no Cancel button, because it would do
  the same job as Back.
- **No live preview.** It was not asked for. Save takes you to the profile, which is the preview.
- **Counters** for headline (80) and bio (160), always shown, so the limit is known before typing.
- **Username:** a plain box. The hint under it is the one place that shows the address, built from
  the site address setting (`SITE_ORIGIN`), and it follows what is typed. The exact rule waits for
  rules in Part C (Bek's answer 4).
- **Screen readers:** the counters are hidden from them; each limited field has a fixed description
  ("Up to 80 characters."). The two Remove buttons are named "Remove photo" and "Remove banner".
  The Open to work hint is linked to the checkbox as its description, not inside its label.
- **Errors** sit under their field in red, as on the sign-up page. An image that is too big is
  refused before it uploads.

## Limits (my choice, small technical)

| Field | Limit |
|---|---|
| Display name | 1-60 (unchanged) |
| Username | the existing rule (3-30, a-z 0-9 -, reserved names) |
| Headline | 80 |
| Bio | 160 (Bek) |
| Company or work | 60 |
| Location | 60 |
| Public email | 254, checked like the sign-up email |
| Photo | JPG, PNG or WebP, up to 5 MB |
| Banner | JPG, PNG or WebP, up to 10 MB, best at 3600 x 300 (12:1, sharp on 2x screens at 1920) |

## Measured (Playwright, Chromium, after `document.fonts.ready`)

- [V] Font sizes on all views: 13, 15, 17, 40 at 1440; 13, 15, 17, 21, 56 at 1920 (the wide step).
  The only other value is 22.5 px on the screen-reader-only "Projects" h2, which is never drawn
  (it is in the approved mockup too). The 32 px on the Edit page is the letter inside the 72px photo.
- [V] No sideways scroll on any view at 1440 or 1920.
- [V] **Where the first row of cards ends** (approved rule: on screen at 1440 x 900):

  | View | 1440 x 900 | 1920 x 1080 |
  |---|---|---|
  | Nothing filled in (`#plain`) | 687 (on screen) | 746 (on screen) |
  | Everything filled in, 8:1 banner (before) | 963 | 1094 |
  | Everything filled in, 12:1 banner, 24 px gap | 907 (7 px below) | 1018 |
  | Everything filled in, 12:1 banner, 16 px gap (now) | **899** (on screen) | **1010** (on screen) |
  | Every field at its limit (`#long`), now | 971 | 1118 |

  With Bek's 12:1 banner and 16 px gap, the first row is on screen at 1440 x 900 and 1920 x 1080
  when everything is filled in. Only every field at its limit at once (`#long`) goes past it.
- [V] Edit page: the Save button ends at y=986 at 1440 x 900 and 1089 at 1920 x 1080 (12:1 banner),
  so it needs a short scroll (86 px at 1440). The section rows start at y=172 and 557 (1440), both cards in a row
  on the same line.
- [V] No script errors on any view (checked with a page-error listener).
- [V] Narrow widths (phone design is deferred; these rules only keep Part B from breaking phones):
  the Edit page goes to one column below 1100 px (the app's one-column breakpoint, D30): no
  sideways scroll at 768 and 390, cards 657 / 279 px wide. The profile band may wrap: when its text
  column would get under 160 px, Edit profile moves to its own line (390: text column 279 px).
  The profile mockup still scrolls 27 px sideways at 390 because its copy of the header (search +
  account group) does not fit; the live header (accounts step 2) handles phones, so this is the
  mockup's header copy, not the band.
- [V] Targets under 40 px: Back (32 px, as on every page) and the 20 px checkbox, whose whole
  label row is the 44 px target.
- The ui-ux-pro-max database had no entry for profile banners or unsaved-changes warnings. Those
  choices are my own judgment. The form rules it returned (visible labels; loading then result on
  submit) are followed.

## Bek's answers (2026-11-29)

1. **Banner thinner: 12:1** (was 8:1). Done in both mockups.
2. **Keep both headline and company.** Each person decides what to write.
3. **No filling from GitHub at all** (Bek, 2026-11-29: "I wanted to create that page, that is it").
   The fill at GitHub sign-up / Connect and the "Fill empty fields from GitHub" button were my
   ideas, not Bek's request; both are removed. Every field is typed by the person. Open to work is
   a plain yes / no, starting at no.
4. **Username change: old addresses redirect; nobody else can ever take an old name.**
   - Old names are kept for the account that had them. The owner may take an old name back.
   - The redirect is temporary (307), not permanent: if an owner goes A to B and back to A, a
     cached permanent A-to-B redirect would loop.

## Notes for the build (not design)

- Part B: check the public email's format before it becomes a `mailto:` link.
- Part D: the poster upload puts files in R2 `uploads/`, which the bucket's lifecycle rule deletes
  after 1 day. A photo or banner must be moved to a lasting key. `avatar_url` already holds two
  kinds of value (a GitHub address and a site path such as `/jasurbek.jpg`). An R2 key would be a
  third, and R2 links are signed and expire. Decide how the column tells them apart before Part D.
- Part C: old names are stored (owner, old name), are reserved from sign-up and from other
  people's username changes, and redirect with 307 (see answer 4).

## Inspector findings (2026-11-29) and what changed

Report: `docs/reviews/2026-11-29-profile-details-design-inspection.md` (0 blocker, 4 major, 7 minor).
Fixed: the dead empty-banner frame (1); Fill from GitHub moved to page level (later removed by Bek), redrawn with empty
fields (2); the in-box `/u/` prefix removed, the address hint follows typing (3); distinct Remove
names (4); limit descriptions (5); the Open to work hint out of the label (6); "Name and username",
photo before banner (7); 2 x 2 grid with aligned rows (8); changes wait for Save, no red Remove,
letter after Remove, no leave warning as D24 (9, my choice); the badge comment and 28px height,
one 720px cap for headline and bio, 16px banner corners on both pages (11).
Not now: moving the banner inside its frame (10), noted for Part D.

## Inspector findings on the answers (2026-11-29) and what changed

Report: `docs/reviews/2026-11-29-profile-details-answers-inspection.md` (1 blocker, 4 major, 7 minor).
- Gone with the GitHub fill (Bek removed it): 1, 2, 3, 5, 6, 7, 8, 10, and the button's icon in 12.
- Fixed: the empty banner upload frame keeps 72 px (`aspect-ratio: auto; min-height: 72px`; it was
  19 px at 390) (4); upload advice 3600 x 300, sharp on 2x screens (9); `banner-sample.svg` is now
  12:1 (12).
- DEFERRED to the phone step: 11 (the 12:1 profile banner is 23 px tall at 390).

## Profile cover redesign (2026-11-30)

Bek found the 12:1 banner a thin strip and the Back link above it ugly, and asked for a LinkedIn-like
head. Mockup: `profile-cover.html` (default, `#plain`, `#visitor`, `#long`); screenshots `cover-*.png`;
live check `live/prod-cover-*.png`.

- Bek's answers: banner **4:1** (LinkedIn's 1584 x 396, so LinkedIn banners fit uncut); **Back on the
  banner** (white pill, top-left); header **Add project without the glow**; **no banner = no banner**
  drawn (the photo sits beside the name); all critique fixes.
- Layout: one card; banner 4:1; photo 128px (152px wide, 88px phones) over the banner's bottom edge
  with the halo ring; text column at most 720px; details as a vertical list next to it (64px gap);
  Edit profile in the strip beside the photo, above the details; visible "Projects N" heading with
  its icon.
- Header: Add project flat, label-scale text (13px, 15px wide), 40px (44px wide), avatar 40px (44px
  wide), 12px apart. In-page primaries keep the glow (DESIGN.md updated).
- Edit page: banner frame 4:1; hint "Best at 3200 x 800. Keep text away from the bottom-left (photo)
  and top-left (Back)."
- impeccable critique of the first proposal: 20/32 (`.impeccable/critique/`); the revision addressed
  its P1/P2 items. Measured: live = mockup at 1440, 1920 and without a banner (every box).
- Known: at 1440 x 900 the first project row starts at y=759 (below the fold) because of the 4:1
  banner; Bek accepted this. Phone: Back pill and photo 2px apart; phone design is a later step.
