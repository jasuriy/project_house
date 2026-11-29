# Author details, Part B: text details and the Edit profile page

Design: `docs/design/profile-details/` (commit 3800e4e). Scope: Bek's answers in
`docs/design/profile-page/design-notes.md` ("Author details and Edit profile: Bek's answers") and
`docs/design/profile-details/design-notes.md` ("Bek's answers"). Not in Part B: username change
(Part C), photo and banner upload (Part D), any filling from GitHub (removed by Bek).

## What Part B does

A person can open "Edit profile" on their own profile, change their name, headline, bio, Open to
work, company, location and public email, press Save, and see them on their profile.

## Steps (one at a time; each is checked before the next)

### B1. Backend

1. Migration `0008_profile_details`: add to `users` five nullable text columns `headline`, `bio`,
   `company`, `location`, `public_email`, and `open_to_work` boolean NOT NULL, server default
   false. Additive only: the old code keeps working against the new table.
2. `User` model: the six columns.
3. Schema `ProfileEdit` (the whole form, sent in full every time):
   - `display_name`: the existing rule (trimmed, 1-60).
   - `headline` up to 80, `bio` up to 160, `company` up to 60, `location` up to 60.
   - `public_email` up to 254, trimmed, kept as typed (not lowercased), with its OWN stricter
     pattern: it becomes a `mailto:` link, and the sign-up shape check lets `?`, `&`, `#`, `,`,
     `;`, `%`, `<`, `>` and quotes through, so `me@x.io?bcc=...&body=...` would plant extra
     recipients and text in a visitor's mail. Allowed: letters, digits and `. _ + -` before the
     `@`; letters, digits, `-` and dots in the domain, with a dot.
   - Text cleaning for the five text fields: control characters removed, every run of whitespace
     (including new lines) becomes one space, trimmed; an empty result is stored as null.
     Limits are checked after cleaning.
   - `open_to_work`: boolean.
4. `PUT /api/v1/auth/me/profile` (login required; the existing Origin check covers PUT): saves the
   form, returns `Me`. Errors use the existing 422 shape, one message per field.
5. `Me` and the public `ProfileUser` (`GET /api/v1/users/{username}`) gain the six fields.
   `ProfileUser` never gains the login email; `public_email` is the only email it shows.
6. Catalog (`GET /api/v1/catalog`): add `profile_limits` {display_name 60, headline 80, bio 160,
   company 60, location 60, public_email 254}, read by the schema too, so the Edit page's
   `maxlength` and counters use the same numbers as the server.
7. `safe_next` allow-list: add `/settings/profile` (so "Continue with GitHub" on the login page can
   come back to it).
8. Tests (pytest, test database; the test setup runs `alembic upgrade head`): save and read back;
   cleaning (spaces, new lines, control characters, empty -> null); each limit at N and N+1; bad
   public email incl. `?`, `&`, `,`, `%0A`; logged out -> 401; wrong Origin -> refused; the public
   profile shows the fields and never the login email; the catalog limits.
9. Migration round trip on the local test DB: `alembic upgrade head`, `downgrade -1`,
   `upgrade head`; a row that existed before 0008 comes out with `open_to_work = false`.

### Comparison targets (drawn before B2 and B3)

The default mockups show parts Part B does not build. Two states are added and are the exact
target: `profile.html#nobanner` (also `#long-nobanner`, `#saved-nobanner`, `#visitor-nobanner`) and
`edit.html#part-b` (also `#part-b-empty`, `#part-b-errors`, `#part-b-saving`). Screenshots:
`docs/design/profile-details/*-nobanner-*.png`, `edit-part-b-*.png`.

### B2. Profile page (`/u/<username>`), design `profile.html`

1. The head band gets, each only when filled in: Open to work badge next to the name; headline;
   bio; the facts row company, location, public email (mailto link), then the existing GitHub /
   Connect GitHub and Joined.
2. Owner only: an "Edit profile" button at the right end of the band, linking to
   `/settings/profile`.
3. After Save the Edit page goes to `/u/<username>?saved=1` with `router.replace` (Back does not
   return to a form with old values; the profile reads fresh data); the owner sees
   "Profile saved." (the existing GitHub-connected notice style). Visitors never see it.
4. No banner in Part B (Part D); with no banner nothing is drawn, as designed.
5. Check: local render vs `profile.html` (`#nobanner`, `#plain`, `#long` without banner, `#saved`, `#visitor`) at
   1440 and 1920, measured; a 390 render for no sideways scroll in the band.

### B3. Edit profile page (`/settings/profile`), design `edit.html`

1. Server page: logged out -> `/login?next=/settings/profile`; API not reachable -> the app's
   existing error state. The account header as on other pages; Back to the owner's profile.
2. Form (client): Name; About you (Headline with counter, Bio with counter, Open to work); Details
   (Company or work, Location, Public email with its hint). Save changes with the saving state;
   errors under their fields as on the sign-up page; changes wait for Save; no Cancel.
3. Layout until Parts C and D (`edit.html#part-b`): two cards side by side, "About you" (Name,
   Headline, Bio, Open to work) | "Details". A "Name" card holding only Name would repeat its title
   as its label and leave half a column empty. Part C brings back "Name and username"; Part D brings
   back "Photo and banner"; then the design's 2 x 2 grid returns.
4. Check: local render vs `edit.html#part-b` (and its empty, errors and saving forms) at 1440 and 1920,
   measured; keyboard order; 390 render has no sideways scroll (one column below 1100 px).

### B4. Review and ship

1. Inspector on the new work only; advisor on the finished part; show Bek.
2. Ship with Bek's yes, in this order: Bek runs migration 0008 in production (additive, safe under
   the old code); Modal deploy; confirm `/api/v1/auth/me` and `/api/v1/users/jasuriy` carry the
   new fields; push to Vercel.

   Bek sees the drawn interim state in the B3 report before it goes live.

## Small choices made here (reported to Bek)

- One full-form `PUT` instead of per-field updates: the form always holds every field.
- Bio is one paragraph: new lines become spaces (the profile shows it as one line of text).
- The public email keeps the case it was typed in.

## Status

- B1 backend: done 2026-11-29 (uncommitted). Reviewed: `pytest -q` 200 passed, `ruff check .`
  clean (run by me); migration round trip on the test DB: an existing row comes out with
  `open_to_work = false` (claim by the implementer, output shown in its report).
- DEFERRED (not in the brief): the display name is only trimmed, so a name sent straight to the
  API can hold a line break or control character (the form's one-line box cannot); invisible
  format characters (bidi overrides, zero-width) are not removed from the text fields.
- B2 profile page: done 2026-11-29 (uncommitted). Live local render vs `profile.html` targets:
  within 1px at 1440 and 1920 in 5 states (claim by the implementer, table in its report; I read
  the diff and compared `live/live-profile-saved-1440.png` by eye). Kept on purpose: the GitHub
  link's arrow (approved in 352508e; the mockup copy dropped it). Fixed in passing: the GitHub link
  was muted because two colour classes fought; now ink-2 as designed. Success notices (also
  "GitHub connected") now carry a check icon, as in the mockup.
- B3 Edit page: done 2026-11-29 (uncommitted). Gates re-run by me: lint, tsc, `npm test` 4 pass,
  pytest 200 passed. Measurement and round trip: claim by the implementer.
- B4 inspection: `docs/reviews/2026-11-29-part-b-build-inspection.md` (0 blocker, 2 major, 11 minor).
  To fix now: 1 (Back after Save lands on the same profile: BackLink skips an entry with the same
  pathname; with 6, the `?saved=1` is removed from the address), 2 (alert above Save, not beside),
  3 (the whole 44px Open to work row toggles), 5 (message slot for headline, bio, company,
  location), 6 + 7 (remove `?saved=1` with history.replaceState after the notice shows; focus the
  notice once), 8 (new lines in Bio become spaces as typed), 9 ("Up to N characters." for name,
  company, location), 13 (stricter public email: no leading, trailing or double dots before the @;
  domain labels start and end with a letter or digit).
  DEFERRED: 4 (login link on an expired session), 11 (44px Edit profile on phones: phone design
  step), 12 (code tidy-ups). Kept: 10 (bio 720px cap, as designed).
- B4 fixes: done (uncommitted). Gates re-run by me: pytest 207 passed, ruff clean, lint, tsc,
  `npm test` 4 pass. Production build check by me (`next build` + `next start`, local backend on
  the test DB, fake R2): logged out `/settings/profile` -> `/login?next=%2Fsettings%2Fprofile`;
  feed -> profile -> Edit profile -> change location -> Save -> `/u/jasurbek` (no `?saved=1`),
  "Profile saved." shown and focused, new location shown; the page Back link -> `/`; reload shows
  no notice; project page Back -> `/`; Name empty + `me@x.io?bcc=...` -> both messages under their
  fields; at 390 a failed save puts the alert above Save, Save stays 155 x 44, no sideways scroll.
  Screenshots: `docs/design/profile-details/live/prod-*.png`.
- Known, minor (DEFERRED): the browser's own Back button after Save lands once on the same
  profile (the page's Back link skips it). The local dev database `prostagram` is at 0005 and has
  ownerless projects, so `alembic upgrade head` stops at 0007 there (as designed); local runs use
  the test database.

## Ship steps (with Bek's yes)

1. Commit Part B.
2. Bek runs the production migration 0008 (adds six columns, safe under the old code).
3. Bek runs `modal deploy`.
4. I check, with no login, after about a minute (warm container): `/api/v1/catalog` has
   `profile_limits`; `/api/v1/users/jasuriy` has the six new fields.
5. Push to GitHub (Vercel builds the frontend).
