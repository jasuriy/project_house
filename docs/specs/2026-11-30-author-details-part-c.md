# Author details, Part C: changing the username

Design: `docs/design/profile-details/edit.html` (the "Name and username" card). Bek's rules
(2026-11-29, `docs/design/profile-details/design-notes.md`, answer 4): an old address forwards to
the new one, temporarily (not a permanent redirect, so A -> B -> A cannot loop in a browser cache);
nobody else can ever take an old name; the owner may take their own old name back. Not in Part C:
photo and banner (Part D).

## What Part C does

On Edit profile a person changes their username, presses Save, and lands on their profile at the
new address. Links to the old address keep working: they forward to the new one.

## Data: one table of every name an account has held

`usernames (name text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
created_at timestamptz)`, index on `user_id`.

- Every name an account has ever had is a row, the current one included. The primary key makes a
  name belong to one account forever, so "taken" is decided by the database in one insert, and two
  people claiming the same name at the same moment cannot both get it.
- `users.username` stays the current name (and keeps its unique rule). Projects read the owner's
  username through the relation, so cards, project pages and the feed show the new name at once.
- `ON DELETE CASCADE` is a deliberate choice for now: deleting an account would free its old
  names, but the app has no account deletion, so nothing frees a name today. Revisit if deletion
  is ever added (Bek's rule: never reusable by anyone else).
- Migration `0009_usernames`: create the table, copy every `users.username` into it. Downgrade
  drops it. Additive: the Part B code keeps working with it.
- The deploy window: an account that signs up between the migration and the deploy has no row yet.
  So whenever a username changes, the current name is first inserted for its owner if it is
  missing (insert, ignore if present). The old name is then held even for such an account.

## Backend

1. `ProfileEdit` gains `username` (the existing rule: 3-30, a-z 0-9 and "-", no hyphen at either
   end, reserved words refused). The form always sends it.
2. `update_profile`: the field loop skips `username`, which is handled here: if the name changed, insert `(new name, me)` into `usernames` unless I already
   hold it (my own old name comes back). A primary-key clash means another account holds or held
   it: 409 `username_taken` "This username is taken". Then set `users.username`. One transaction.
3. Sign-up and new GitHub accounts also insert their name into `usernames` in the same flush. A
   held name now fails on the constraint `pk_usernames` (not `uq_users_username`), so
   `pk_usernames` is added to sign-up's `TAKEN` map (`username_taken`) and to the "try the next
   candidate" branch of `_create_github_user`.
4. `GET /api/v1/users/{name}`: if no account has it now, look in `usernames`; if an account held
   it, answer with that account's profile (its current username in the body). Otherwise 404.
5. Tests: change and read back; the same name again (no change); taken by someone now; held by
   someone in the past (sign-up, rename, GitHub candidate all refused); my own old name back;
   A -> B -> A; the old address answers with the current profile; reserved and bad shapes; the
   Part B deploy-window case (an account without a row renames, and its old name stays held);
   two renames to the same name, one wins.

## Frontend

1. `/u/<name>`: when the profile that comes back has a different username, go to
   `/u/<current>` with Next's `redirect()`. Inside the streaming page this arrives as an in-page
   forward (HTTP 200 + meta tag, never cached), not an HTTP 307: see "For Bek to decide".
2. Edit profile, three cards: row 1 "Name and username" (Name, Username) | "About you"
   (Headline, Bio, Open to work); row 2 "Details". Part D adds "Photo and banner" and the design's
   2 x 2 grid comes back.
3. Username box with the design's hint: "Your profile address: <site>/u/<name>." It follows what
   is typed. The site part comes from the request's host (the frontend has no SITE_ORIGIN setting).
   The design's text is kept as is: "Changing the username changes this address."
4. Checked on Save with the catalog's `username_rules` (as on sign-up); a taken name comes back
   from the server and shows under the box, which takes focus.
5. After Save: `router.replace("/u/<new name>?saved=1")`, using the name the server returned.

## Comparison targets (drawn before the build)

`edit.html#part-c`, `#part-c-errors` (a taken username), screenshots at 1440 and 1920; a 390 render
for no sideways scroll.

## Checks

pytest (test DB), ruff, lint, tsc, `npm test`, `npm run build`; migration round trip on the test
DB; production build round trip: rename, land on the new address with "Profile saved.", open the
old address and arrive at the new one, take the old name back. Also: after a rename the page
Back link (history holds `/u/old`) must not step back to the old address only to be forwarded
straight to the new one; check it, and fix it only if it reproduces.

## For Bek to decide

1. The forwarding status. Next 16: in a streaming page `redirect()` "will insert a meta tag to emit
   the redirect on the client side" (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md:12`),
   so the server answers 200 and the browser moves at once (known, DEFERRED: `/settings/profile`
   logged out does this live). Bek's reason for "temporary" (a cached permanent redirect could
   loop on A -> B -> A) is met: an in-page forward is never cached. A real HTTP 307 would need a
   Proxy (`proxy.ts`, runs before the page) that asks the API whether the name is an old one, on
   every profile visit; the Proxy docs say it is "not intended for slow data fetching"
   (`.../01-getting-started/16-proxy.md`). Recommended: the in-page forward; the real 307 is
   recorded as DEFERRED next to the Suspense-200 item.

## Risk (flagged, nothing added for it)

Every rename holds one more name forever, so one account can hold many names by renaming often.
There is no limit on renames unless Bek asks for one.

## Status

- C1 backend: done 2026-11-30 (uncommitted). Re-run by me on the test DB: `pytest -q` 238 passed,
  `ruff check .` clean, `alembic check` "No new upgrade operations detected". Migration round trip
  (an account made before 0009 gets its row): claim by the implementer, output in its report.
  Beyond the plan: a rename to a name another account holds now but has no row for (the deploy
  window) is refused through `uq_users_username` (409), with its own test.
- Bek chose (a), 2026-11-30: the in-page forward. A real HTTP 307 is DEFERRED next to the
  Suspense-200 item.
- C2 frontend: done 2026-11-30 (uncommitted). Design twin `edit.html#part-c` / `#part-c-errors`
  drawn first; live cards match it at 1440 and 1920 (same x, y, width; the Name card is 20 px
  shorter at 1440 locally because "localhost:3000" makes the hint one line).
- Production build check by me (local backend on the test DB, fake R2): taken name -> "This
  username is taken" under the box, focused; bad shape re-checked as typed; rename -> new address
  with "Profile saved."; old address forwards (visitors too); taking the old name back works;
  page Back after a rename -> the feed; no page errors; no sideways scroll at 390.
- Inspection `docs/reviews/2026-11-30-part-c-inspection.md` (0 blocker, 2 major, 5 minor). Fixed:
  1 + 3 (`username` optional: sent only when changed, so a stale tab or a Part B page never moves
  the address back), 2 (Back skips old addresses only on the renamed profile itself), 4 (blur
  before focus so the "taken" message is read; checked in code only, no screen reader run).
  Re-checked by me in the browser: stale tab keeps the new name; project page Back after a rename
  lands on the profile; profile Back after a rename -> the feed. pytest 240 passed, ruff clean;
  lint, tsc, `npm test` 4 pass re-run by me; `npm run build` ran and served. 768: one column, no
  sideways scroll (`live/prod-c-edit-768.png`).
- Accepted, protected by the ship order: 5. The real exposure is that Part B's sign-up never READS
  `usernames`: while an old container still answers after `modal deploy` (seen for about a minute
  before), a rename on the new code could vacate a name and the old code could give it to a new
  sign-up. So the frontend (the only place a rename starts) goes live only after the new backend
  is confirmed to be the only one answering.
- DEFERRED: 6 (the forward drops the query string, e.g. `?github=`); a real HTTP 307 for old names.
  Accepted until Part D: 7 (the three-card gap, as drawn).
- Bek to decide: a limit on renames (inspector recommends one; nothing added).

## Ship steps (with Bek's yes)

1. Bek decides the rename limit first: option (b) would need a column (when the name last
   changed), which belongs in 0009 before it runs in production.
2. Commit Part C (named files only).
3. Bek runs the production migration 0009 (creates `usernames`, copies every current name).
4. Bek runs `modal deploy modal_app.py`.
5. I confirm the new backend is the one answering, with no login: `/openapi.json` shows
   `username` in the `ProfileEdit` schema (today it does not), repeated after a minute; and
   `/api/v1/users/jasuriy` still answers.
6. Only then push (Vercel builds the frontend). Never the frontend before the backend: the old
   backend drops `username` silently, so a rename would say "Profile saved." and do nothing.
