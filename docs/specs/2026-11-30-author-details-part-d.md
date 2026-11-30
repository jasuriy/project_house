# Author details, Part D: profile photo and banner upload

Design: `docs/design/profile-details/edit.html` (default, `#empty`, `#errors`, `#saving`: the
"Photo and banner" card) and `profile.html` (default: the banner above the head band). Approved in
Part A (3800e4e): photo JPG, PNG or WebP up to 5 MB; banner JPG, PNG or WebP up to 10 MB, shown at
12:1 with 16 px corners and a 16 px gap above the photo, nothing drawn without one; best at
3600 x 300; an empty banner frame is itself the upload button (click or drop); changes wait for
Save; Remove photo shows the letter; Remove is not drawn as a delete; a file over the limit is
refused before it uploads.

## What Part D does

On Edit profile a person picks a photo and a banner, sees them in the form, presses Save, and their
profile, the header and their project cards show the new photo; the profile shows the banner.

## How the files travel (the upload page's way, reused)

1. The browser asks the API for a signed upload link (`POST /api/v1/uploads/{kind}/url`, login
   required, kinds `avatar` and `banner` added). The API checks type and size and answers a link
   into R2's temporary folder `uploads/<random>/<kind>.<ext>`.
2. The browser sends the file straight to R2 (the bytes never pass through the API).
3. Save sends the temporary key with the form. The server checks the key is one of ours for that
   kind, that the file is really there with an allowed type and size, then copies it inside R2 to a
   lasting key (`avatars/<random>.<ext>`, `banners/<random>.<ext>`, no user id: the key is public). The
   lifecycle rule empties only `uploads/`, so the lasting copy stays.
4. After the save is committed, the person's previous lasting file is deleted (a failure is logged,
   never shown). If the save fails, the new copies are deleted, as on Render.

## Data

- Migration `0010_profile_images`: `users.avatar_key` and `users.banner_key`, nullable text.
  Additive.
- `avatar_url` keeps what it holds today: a GitHub address or a site path. The photo shown is the
  uploaded one when `avatar_key` is set (a signed R2 link, as posters are), otherwise `avatar_url`,
  otherwise the letter. Two columns instead of one column holding three kinds of value, so nothing
  has to guess what a stored string is.
- Remove photo clears both `avatar_key` and `avatar_url` (a GitHub photo too), so the letter shows,
  as designed.

## Backend

1. Catalog `upload_rules`: `avatar` {image/jpeg, image/png, image/webp, 5 MB}, `banner` {same
   types, 10 MB}. File extensions for png and webp. No SVG (it can carry script).
2. `ProfileEdit` gains, all optional (absent = keep, so a stale tab or an older page never drops an
   image): `photo_upload` (a temporary key), `photo_remove` (bool), `banner_upload`,
   `banner_remove`. Upload and remove together: 422.
3. `update_profile` does the checks, copies, column changes and the cleanup above.
4. Read side: `Me`, the public profile user and the project `Owner` (feed cards, project page) give
   `avatar_url` already resolved (signed link or stored address). `Me` and the public profile gain
   `banner_url`.
5. Tests (the existing fake storage; R2 is never touched): rules per kind; a key that is not ours,
   of the wrong kind, missing, too big or of a wrong type is refused; the copy goes to a lasting
   key; replace and remove delete the old lasting file after the commit; a failed save leaves no
   copy; remove photo clears a GitHub photo; a form without the image fields keeps both images;
   profile, feed owner and `Me` show the signed link; logged out cannot ask for an upload link.

## Frontend

1. Edit profile gets the design's 2 x 2 grid back: row 1 "Photo and banner" | "About you", row 2
   "Name and username" | "Details".
2. Photo: the 72 px photo (or the letter), "Change photo" / "Upload photo", "Remove" (named
   "Remove photo"). Banner: the 12:1 frame; empty, the frame is the upload button (click or drop);
   filled, "Change banner" and "Remove" (named "Remove banner"). Hints and limits as designed.
3. A picked file is checked against the catalog rules before anything is sent ("This image is
   14 MB. Choose one up to 10 MB." under the field, as drawn), then shown in the form from the
   browser's own copy.
4. Save: the picked files upload first (the button shows "Saving..."), then the form goes with
   their keys; on success, the profile, as now. An upload that fails shows one message above Save.
5. Profile page: the banner above the head band when there is one (12:1, 16 px corners, 16 px gap),
   nothing otherwise.

## Checks

- pytest, ruff, lint, tsc, `npm test`, `npm run build`; migration round trip on the test DB.
- Live render vs `edit.html` (default, `#empty`, `#errors`, `#saving`) and `profile.html` at 1440
  and 1920, measured; 768 and 390 for no sideways scroll.
- Local browser round trip WITHOUT R2 (the bucket is shared with production): a throwaway runner in
  the scratchpad starts the API with a stand-in storage that keeps files on local disk and serves
  them, so the real browser path (pick, preview, upload, Save, see it on the profile, replace,
  remove) runs end to end. Nothing of it goes into the repo.
- In production, after the ship: Bek uploads his own photo and banner (real use, not a test file);
  I check they show, and read `avatar_url` / `banner_url` from `/api/v1/users/jasuriy`, printing
  only each link's path prefix (`avatars/...`, `banners/...`), never the full link or its query
  (signed links are never printed).
- The bucket's CORS rule: a preflight matches the method (PUT) and the header NAME
  (content-type), not the type's value, and the live video upload already sends that exact
  preflight from the site, so image uploads pass the same rule [D]. (A direct read-only check was
  blocked by the auto-mode classifier; the production upload confirms it.)
- The local runner keeps the fake R2 settings too, so a call that misses the stand-in signs
  against a dead address, never the real bucket; its upload address answers the browser's CORS
  preflight for http://localhost:3000.

## Known and accepted

- Two tabs saving a photo at the same moment can leave one unused file in the bucket.
- A visitor's page opened before a replace shows a broken image once the old file is deleted
  (until it is reloaded).
- Signed links last an hour, as posters do; a page left open longer shows broken images until it
  is reloaded.

## For Bek to decide

1. Photo metadata. Phone photos often carry where they were taken (GPS) inside the file. The
   bytes go to R2 untouched and become public. The server cannot remove it (the bytes never pass
   through the API); only the browser can, by redrawing the image before upload (as the upload
   page already does for the poster). (a) upload as is; (b) the browser removes the metadata
   before upload: the file is re-encoded, so quality and size change a little and a PNG can grow;
   the re-encoded file must still pass the limit. Recommended: (b).

## Ship steps (with Bek's yes)

Commit; Bek runs migration 0010; Bek runs `modal deploy`; I confirm the new backend is the only one
answering (`/openapi.json`: `photo_upload` in `ProfileEdit`), repeated after a minute; then push.

## Status

- D1 backend: done 2026-11-30 (uncommitted). Re-run by me on the test DB: pytest 288 passed, ruff
  clean, `alembic check` clean. Migration round trip: claim by the implementer (output in its
  report). Small choice by the implementer, kept: the upload helpers (`create_upload`,
  `checked_upload`, `delete_quietly`, the key patterns) moved unchanged from `projects/service.py`
  to `app/uploads.py`, so accounts and projects share them without importing each other.
  The temporary files are never deleted on save (the lifecycle rule does it), so a save refused
  for another reason (e.g. a taken username) can be sent again with the same keys.
- DEFERRED: Connect GitHub refills an empty `avatar_url`, so someone who removed their photo and
  later connects GitHub gets the GitHub photo back.
- Local runner note: `app/previews.py:99` calls `get_storage()` directly (the feed preview job, not
  a request path); the stand-in storage does not cover it, which does not matter for profile images.
- Bek chose (b), 2026-11-30: the browser redraws the image before upload (metadata removed).
- D2 frontend: done 2026-11-30 (uncommitted). Live vs mockup, measured by me (local stand-in
  storage, never R2): `edit.html` default and `#empty`, `profile.html` default: every measured box
  equal at 1440 and 1920 (the Name card differs only by the shorter local address in the hint);
  banner 1329 x 111 at 1440 (12:1). No sideways scroll at 768 and 390.
- Round trip by me: pick photo (with a GPS EXIF entry) + banner -> preview -> Save -> uploads to
  `uploads/`, copies to the lasting folders, profile + header show them; the stored photo has no
  EXIF (the original had); replace deletes the old lasting file; Remove shows the letter / no
  banner and deletes both; 14 MB banner and a GIF get the designed messages.
- Inspection `docs/reviews/2026-11-30-part-d-inspection.md` (0 blocker, 3 major, 12 minor). Fixed:
  1 (Save waits for a pick still being prepared: checked by submitting in the same moment as the
  pick, the banner still uploaded first), 2 (redraw shrinks: photo at most 1024 px, banner at most
  3600 px wide, quality steps 0.92 / 0.85 / 0.75, refuse over 100 megapixels: a 4.99 MB photo now
  passes, a 9000 x 6000 banner is stored at 3600 x 2400, a 20000 x 20000 PNG gets the megapixel
  message), 3 (empty frame: dashed border, the shared focus ring; still 607 x 72), 4 (a stray drop
  does not open the file), 5 (lasting keys `avatars/<random>.<ext>`, no user id), 6, 7 (wording),
  8 (image buttons look off while saving), 9 (the status region exists before its text), 11
  (`fullmatch` on keys). Gates re-run by me: pytest 290, ruff, `alembic check`, lint, tsc,
  `npm test` 4 pass; the build ran and served.
- Kept: 10 (Remove after a pick also removes the saved image, as designed), 15 (the 32 px letter is
  the approved design). DEFERRED: 12, 13 (phone step: 44 px buttons, the thin banner at 390), 14
  (signed links change per request, as posters), upload progress (8).
- Not checked: a real screen reader; Safari / iOS (WebP falls back to PNG there, canvas limits).
  Also: the banner has no height cap and PNG gets no quality steps, so a photographic PNG banner
  (or a WebP banner that Safari saves as PNG) can come out of the redraw larger than the picked
  file, possibly over 10 MB.
- Production check expectation: lasting keys look like `avatars/<hex>.<ext>` (no second folder);
  `avatars/<something>/<hex>` would mean the old code answered.
