# Admin page

Bek's answers (2026-11-30): admin is only Bek (@jasuriy); the user list shows username and name,
login email, joined date, GitHub connected, project count; the admin can delete a user; a projects
list too. The page is reached only by typing `/admin` (nothing in any menu).

## What it does

Bek logs in as usual, types `projecthouse-pied.vercel.app/admin`, and sees every user and every
project. He can delete a user (with their projects and files) or a single project. Everyone else,
logged in or not, gets the normal 404 page: nothing tells them the page exists.

## Who is admin

- New optional setting `ADMIN_USER_IDS`: account ids (UUIDs), comma-separated. Empty (the default):
  nobody is admin and every admin request answers 404.
- An account id, not a username: usernames can change (Part C), ids never do.
- Bek adds it to the Modal secret `projecthouse-prod` in the Modal dashboard (never
  `modal secret create --force`). His id is shown at `/api/v1/auth/me` while he is logged in.
- Parsing: declared as a plain string and split on commas (pydantic-settings would read a list as
  JSON); whitespace and empty items ignored; a malformed id is logged and ignored, never stops the
  API from starting (it is an optional setting).

## Backend (`/api/v1/admin/...`)

All admin routes: logged in AND the account id in `ADMIN_USER_IDS`, else 404 `not_found` (the same
answer as an unknown address; also for logged-out requests). The existing Origin check covers DELETE.
The admin router is left out of `/openapi.json` (`include_in_schema=False`), so the public API
description does not list it. Its response shapes are separate from `Me` and the public profile (the
public profile still never shows a login email).

1. `GET /api/v1/admin/users`: every user, newest first: id, username, display_name, email,
   created_at, github_login, project count.
2. `GET /api/v1/admin/projects`: every project, newest first: id, slug, name, owner username,
   published_at, status.
3. `DELETE /api/v1/admin/projects/{id}`: deletes the row, then its R2 files (video, poster, feed
   preview) quietly after the commit.
4. `DELETE /api/v1/admin/users/{id}`: deletes the user's projects (projects reference their owner
   with RESTRICT, so they go first), then the user (sessions and old usernames go with it, CASCADE),
   in one transaction; after the commit, quietly deletes the projects' files and the user's photo and
   banner keys. The admin cannot delete their own account (409): that would lock the admin out.
5. No pagination for now (a handful of users); lists are capped at 1000 rows with a note.
6. Tests: 404 for logged out, for a normal user and with `ADMIN_USER_IDS` empty; lists and counts;
   deleting a project removes the row and its files; deleting a user removes projects, files, photo,
   banner, sessions and old usernames, and frees the username; self-delete refused; unknown id 404;
   Origin check on DELETE.

## Frontend (`/admin`)

- Server page: asks the API with the login cookie (as `getAccount` does), `no-store`, inside the
  dynamic part only (the lists hold emails); a 404 shows the app's normal not-found page (from the
  Suspense path it answers 200, the known DEFERRED item). The page title is set only after the admin
  check, never in the static shell.
- Two sections, Users and Projects: tables in the app's card style; each row has Delete.
- Delete asks first in a small confirm dialog naming what goes ("Delete @name and their 3 projects?
  This cannot be undone."); after it the row disappears and a short notice confirms.
- Design: mockup first, then a design critique before showing Bek (feedback rule), desktop first.

## Checks

pytest, ruff, lint, tsc, `npm test`, `npm run build`; local browser round trip with the stand-in
storage (never real R2): admin sees both lists, deletes a project and a user, files gone from the
stand-in; a normal user and a logged-out visitor get 404.

## Ship steps (with Bek's yes)

Commit; Bek adds `ADMIN_USER_IDS` to the Modal secret; Bek runs `modal deploy` (no migration); push;
Bek opens `/admin` logged in: that visit is the check (from outside, old and new backends both
answer 404). A 404 for him means, most likely: `ADMIN_USER_IDS` missing or wrong, the deploy not
done, or the old container still answering.

## Known and accepted

- A feed-preview job still running for a project deleted at that moment can leave one unused
  preview file in R2.

## Status

- Bek chose (a), 2026-11-30: deleting a user frees their usernames (CASCADE kept, no migration).
- Bek chose: reached only by typing `/admin`; login is the normal login.
- A1 backend: done (uncommitted). Re-run by me: pytest 347 passed, ruff clean. `app/admin.py`,
  `current_admin` in `accounts/dependencies.py`, `admin_user_ids` in `config.py`. A catch-all last
  route answers the unknown-route 404 for any other method/path under `/api/v1/admin/` (Starlette
  would otherwise answer 405 and show the route exists).
- A2 design: `docs/design/admin/admin.html` (default, `#confirm-user`, `#confirm-project`,
  `#deleted`); self-critique fixes: Delete muted at rest (red only on hover/focus and in the
  dialog), no Delete on the admin's own row.
- A3 frontend: done (uncommitted). `app/admin/page.tsx`, `components/admin/admin-lists.tsx`,
  `components/admin/confirm-dialog.tsx`; the Users list shows photos (`avatar_url` added to the
  admin user list). Gates re-run by me: pytest 348, ruff, lint, tsc, `npm test` 5 pass.
- Local browser check by me (test DB, stand-in storage, `ADMIN_USER_IDS` = the test admin):
  logged out and a normal user get the 404 page; the admin sees 3 users and 18 projects, no Delete
  on the own row; the dialog opens with focus on Cancel, Escape closes it and returns focus;
  deleting a project: notice, 18 -> 17; deleting @dilnoza (6 projects): users 3 -> 2, projects
  17 -> 11, `/u/dilnoza` 404; no sideways scroll at 390; no page errors. Screenshots:
  `docs/design/admin/live-admin-*.png`.
