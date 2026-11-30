# Part D inspection: profile photo and banner upload

Date: 2026-11-30. Scope: only the uncommitted Part D work (git diff against HEAD a1ee551) listed in
the brief. Parts B and C and older work were not re-audited. Items in the spec's "Known and
accepted" list and the DEFERRED GitHub refill are not findings.

Environment: frontend production build http://localhost:3000, API http://127.0.0.1:8000 (test DB),
local R2 stand-in http://127.0.0.1:8002. Browser: Playwright Chromium. Test images were made with
Pillow in the session scratchpad (not in the repo). Real R2 was never called.

Tags: [V] measured or run, [D] derived from code or from [V] facts, [A] assumed (what breaks if
false is stated), [U] unknown.

Guidelines cited come from the ui-ux-pro-max UX database (`--domain ux`): "Focus States" (High),
"Image Optimization" (High, "4000px image for 400px display"), "Loading States" / "Submit
Feedback" (High), "Touch Target Size" (44pt iOS / 48dp Android / 24 CSS px web), "Confirmation
Dialogs". The live-region reasoning in finding 9 is my own (the search returned only tangential
rows).

## Summary

1. A photo picked just before pressing Save is silently dropped, and the page then says "Profile saved." (finding 1).
2. The metadata redraw keeps the full resolution and re-encodes at quality 0.92. A 4.99 MB JPEG is refused as "7 MB". A 12000 x 9000 photo is kept at full size and served to 24 px feed avatars. A valid large image is called "not an image" (finding 2).
3. On the empty banner frame, the keyboard focus ring is a 40% tint with 1.91:1 contrast. Every other control in the card uses the solid primary outline (finding 3).
4. A file dropped anywhere except the empty banner frame (on the filled banner, on the photo, beside the frame) opens the file in the tab and throws away every unsaved edit (finding 4).
5. Every public image link carries the account's internal user id (`avatars/<user id>/...`), although the public profile schema promises "no id" (finding 5).

Counts: 0 blocker, 3 major, 12 minor.

## Findings

### 1. [MAJOR] Saving while a picked image is still being redrawn drops it, and the page says "Profile saved."

Page: Edit profile, Photo (and Banner) field, Save changes.

- [V] Steps: open /settings/profile and note the avatar key from `/api/v1/auth/me` (`7b125cda...jpg`). Pick `big12k.jpg` (12000 x 9000, 1.8 MB; the redraw takes 1901 ms). Click "Save changes" at once. Observed: the only request is `PUT /api/v1/auth/me/profile`, with no `/uploads/avatar/url` and no R2 PUT. The page goes to /u/jasurbek showing "Profile saved." The avatar key afterwards is still `7b125cda...jpg`.
- [V] While the redraw runs, nothing on the page shows it. The button still reads "Change photo", the form has no `aria-busy`, and Save is enabled.
- [D] Cause. `pick` awaits `prepareImage`, and nothing records that work is pending (`profile-images.tsx` via `edit-profile-form.tsx` `pick`). `submit` sets `sending.current = true`. When the redraw finishes, `pick` sees `sending.current` and returns without a word (`if (sending.current) return;` after `await prepareImage`). The same holds when "Change photo" is used during "Saving...".

Why it matters: the person picked a photo, pressed Save and was told it saved, but the photo did not change.

Fix:
- Keep a per-image `preparing` state, set before `prepareImage` and cleared after it.
- While any image is preparing, show "Preparing image..." in that field's note (`role="status"`). Either let Save wait for the pending promise, or keep Save in its busy state until the promise settles.
- Never discard a finished pick without saying so. If a pick arrives during sending, show "Save is in progress; pick the image again after it finishes."

### 2. [MAJOR] The redraw keeps native resolution at JPEG/WebP quality 0.92: valid files are refused with a wrong size, huge images get a wrong message, and full-size files are served as tiny avatars

Page: Edit profile, both fields. Code: `frontend/src/lib/upload.ts:51-66` (`canvas.width = bitmap.width`, `toBlob(resolve, file.type, 0.92)`); size check `profile-images.tsx:42`; message `profile-images.tsx:23`.

- [V] A 4,992,818-byte JPEG (`grow.jpg`, quality 60, under the 5 MB limit) picked as the photo is refused with "This image is 7 MB. Choose one up to 5 MB." The person's file is 4.8 MB, and the message names a size that no file of theirs has.
- [V] Growth on re-encode. `noise_q60.jpg` went from 2,265,980 to 3,146,394 bytes (+39%). `noise_q75.jpg` went from 2,379,317 to 2,983,200 (+25%). `noise.webp` went from 985,974 to 1,129,690 (+15%). These are synthetic noise images, so the percentages are an upper-end illustration, not a phone-photo measurement. The mechanism holds for any source saved below about q0.92 [D].
- [V] Resolution is kept. The redraw of `big12k.jpg` is 12000 x 9000. [D] That file becomes the lasting avatar, and `photo_url` (`accounts/service.py:94`) hands it to the header (36 px), the feed card footer (24 px) and the profile (96 px). Guideline "Image Optimization": "4000px image for 400px display" is the named anti-pattern.
- [V] A valid 20000 x 20000 PNG (1.2 MB file) is refused after about 6 s with "This file could not be read as an image." The image is readable. It is too large in pixels for the canvas, so the message is wrong.
- [A] Safari. The code comment at `upload.ts:49` says Safari answers PNG for a WebP request. A WebP photo then becomes a much larger PNG and is refused with a size the person never saw. If false: only the Chromium growth above remains.
- [A] iOS Safari caps canvas area at about 16.7 MP. A 24 MP or 48 MP phone JPEG would fail with "could not be read as an image". If false: only the desktop cases above remain.

Why it matters: people are refused for files that meet the stated limit, they are told wrong numbers, and every feed card downloads a full-size photo for a 24 px circle.

Fix, one change in `redrawImage`:
- Downscale while redrawing: photo to at most 1024 px on the long side, banner to at most 3600 px wide. Use `createImageBitmap(file, { resizeWidth, resizeHeight, resizeQuality: "high" })`, or draw into a smaller canvas.
- Then encode JPEG/WebP at 0.9. If the result is still over the limit, step quality down (0.85, 0.8) before refusing.
- Keep PNG only when the source has alpha. Otherwise encode as JPEG, so an opaque PNG photo does not stay a PNG.
- Check pixel count before decoding: read width x height from `createImageBitmap` and refuse above about 100 MP with "This image is too large (N x N pixels)."
- Base the size message on the person's file (`file.size`), never on the re-encoded blob.

### 3. [MAJOR] The empty banner frame's focus ring has 1.91:1 contrast and differs from every other focus ring in the card

Page: Edit profile, Banner field with no banner (also the `#empty` state). Code: `profile-images.tsx:210` (`focus-visible:shadow-[0_0_0_3px_rgba(79,70,229,0.4)]`).

- [V] Computed while `:focus-visible`: `box-shadow ... rgba(79, 70, 229, 0.4) 0px 0px 0px 3px` on a white card (`rgb(255, 255, 255)`).
- [D] Composited colour (184.6, 181.0, 244.6). Its contrast against white is 1.91:1 (computed with the WCAG formula), below the 3:1 non-text minimum.
- [V] Screenshot: `C:\Users\HP\AppData\Local\Temp\claude\390d087a021edb9c\b3208616-ebb7-463a-b05d-de381d1d4a22\scratchpad\dropframe-focus.png`. The ring is a faint lavender band.
- [V] In the same card, "Change photo" shows a solid `rgb(79, 70, 229)` outline (6.29:1 on white) with an offset (screenshot `...\scratchpad\photo-focus.png`). The mockup gives the frame no focus style (`edit.html:52-53`), so the 40% shadow was invented in code.

Why it matters: a keyboard user who tabs to the banner frame, the only control in that field, can barely see where focus is. Guideline "Focus States" (High): use a visible focus ring on every interactive control.

Fix: draw the dashed line with `border: 1px dashed #a9a7c0` instead of `outline`. That frees `outline` for the shared `focusRing` constant (`focus-visible:outline-2 outline-offset-2 outline-primary`), so the frame matches the photo and banner buttons.

### 4. [MINOR] Dropping a file outside the empty banner frame navigates the tab to the file and discards unsaved edits

Page: Edit profile. Code: drop handling exists only on the empty frame (`profile-images.tsx:198-208`). [V] A grep of `frontend/src` for `dragover|onDragOver|beforeunload` finds only that frame and `editor/video-slot.tsx`.

- [D] The empty frame teaches "drop an image here". When the person later drags a new banner onto the filled banner, or a photo onto the photo, no handler cancels `dragover`/`drop`. The browser's default action is to open the dropped file in the tab. The form deliberately has no leave warning (`edit-profile-form.tsx` header comment), so every typed change is lost.
- [U] Synthetic events in Playwright cannot trigger the browser's default navigation. Cheapest check: drag a JPG from Explorer onto the filled banner in a real Chrome window.

Why it matters: a natural gesture throws away the whole form without a warning.

Fix:
- Make the filled banner preview and the photo drop targets too. Use the same `onDragOver` (preventDefault, highlight) and `onDrop` (pass the first file to `onFile`) as the empty frame, so drop works wherever an image is shown.
- Add a form-level `onDragOver={e => e.preventDefault()}` and `onDrop={e => e.preventDefault()}`, so a miss does nothing instead of navigating.

### 5. [MINOR] Public image links expose the internal user id

Page: profile, feed cards, project page (public JSON). Code: `accounts/service.py` `_lasting_copy`, key `f"{kind}s/{user_id}/{uuid}.{ext}"`.

- [V] Logged out, `GET /api/v1/users/jasurbek` returns `avatar_url` with path `avatars/551bbd8a-cd10-4746-976f-9b2221909dd1/7b125...` and `banner_url` with `banners/551bbd8a-.../20411...`. The feed `GET /api/v1/projects` returns the same id in the owner's `avatar_url`. Only path prefixes are printed here; query strings were not printed.
- [V] `ProfileUser` is documented as "public fields only, no email, no id" (`projects/schemas.py:184-186`), and the JSON has no `id` field. The id leaks through the image path instead.
- [V] No route takes a user id (`grep "/users/{"` finds only `/users/{username}`, `projects/router.py:99`). So the leak is an identifier, not an access path [D]. The id survives a username change, so it links an old @name to a new one.

Why it matters: the profile promises no id, and the image path quietly breaks that promise.

Fix: key lasting files by a random value only (`avatars/<uuid4 hex>.<ext>`). The row stores the key, so nothing needs the user id in it, and cleanup reads the old key from the row.

Owner decision: should public image paths carry the user id? Recommended: no. Drop it from the key now, before any production file exists.

### 6. [MINOR] The `upload_missing` message tells the person to do something they need not do, and the field is parsed out of the message text

Page: Edit profile, under the photo or banner. Code: `accounts/service.py` (`f"{field}: the image is missing or not allowed, upload it again"`); `edit-profile-form.tsx` (`error.message.split(": ")`).

- [V] Steps: pick `banner.png`, then rewrite the key in the save request to `uploads/000.../banner.png`. Observed message under Banner: "The image is missing or not allowed, upload it again". Focus moves to the banner button. The preview still shows the picked image. Pressing Save again re-uploads it by itself (new `POST /uploads/banner/url` and R2 PUT observed).
- [D] So "upload it again" asks for a re-pick that is not needed. The message also lacks the final period that every other message has, and "or not allowed" offers no next step.
- [D] The server reports only the first bad key. If both keys are stale, the person needs two failed saves to see both messages.
- [D] The browser learns which field failed by splitting the human sentence on ": ". Rewording the server message would break the routing without a test failing on the frontend.

Why it matters: the copy sends the person to redo work that Save already does for them.

Fix:
- Copy: "This image did not reach the server. Press Save to send it again." Include the final period.
- Return the field in the error body (`{"code": "upload_missing", "field": "banner_upload", ...}`) and read `field`, not the text.
- Check both keys before raising, and report both.

### 7. [MINOR] An R2 refusal is reported as a connection problem

Page: Edit profile, alert above Save. Code: `edit-profile-form.tsx` catch around `sendImage` (`UPLOAD_FAILED`); `upload.ts` `putWithProgress` rejects with a plain `Error`.

- [V] Steps: route the R2 PUT to answer 403, pick a banner, Save. Observed alert: "The image did not upload. Check your connection and try again." The pick is kept, and the next Save asks for a fresh link.
- [D] An expired link, a CORS or signature mismatch, or a bucket refusal also says "check your connection". The person's connection is fine, and retrying may fail the same way.

Why it matters: the message points at the wrong cause.

Fix: when `xhr.status` is a 4xx, say "The image could not be stored. Try again; if it keeps failing, try a different image." Keep the connection copy for `onerror` (status 0).

### 8. [MINOR] During "Saving..." the image controls look live but do nothing, and a long upload shows no progress

Page: Edit profile, `#saving` state.

- [V] With the R2 PUT delayed 3 s: Save reads "Saving..." and the form has `aria-busy="true"`, but "Change photo" and "Remove photo" are not disabled. [D] Their handlers return early on `sending.current`, so a click does nothing, with no feedback.
- [D] `putWithProgress` is called with `() => undefined` (`edit-profile-form.tsx` `sendImage`). On a slow uplink, a 10 MB banner can sit at "Saving..." for a minute with no sign of progress, even though progress events exist. The mockup's `#saving` does not disable the image buttons either (`edit.html:204-207`), so this is a gap in the design too.

Why it matters: controls that look enabled but ignore clicks feel broken, and a long silent wait looks like a hang. Guideline "Loading States" (High): do not leave the UI frozen with no feedback.

Fix:
- Give the image buttons `aria-disabled="true"` plus muted styling while sending.
- Feed `putWithProgress` progress into the Save label ("Saving... 40%"), or into a thin bar under the field being uploaded.

### 9. [MINOR] Screen-reader feedback: refusals may not be announced, and a successful pick is never confirmed

Page: Edit profile, both fields. Code: `profile-images.tsx:94-103` (`Note`).

- [D] `Note` renders the same `<p>` for the hint and the message (React reuses the node). It adds `role="status"` in the same commit that changes the text. A live region that gains its role and its content at the same moment is not reliably announced. After a refused pick, focus stays on the button, so this announcement is the only feedback. This mirrors the form kit's `Field` (`components/ui/form.tsx:74`), so it is a shared pattern, not a Part D divergence. It matters more here because no focus move follows. (My own reasoning; the guideline search returned only tangential rows.)
- [D] After a successful pick, focus returns to a button whose name is unchanged ("Change photo" before and after when a photo existed). The photo itself is `aria-hidden` (`avatar.tsx:15`). Nothing tells a screen-reader user that a new image is now pending.

Why it matters: a blind user cannot tell whether the pick worked or was refused.

Fix:
- Render one always-present, visually hidden `role="status"` region per image field and set its text on each outcome: the refusal text, "New photo chosen. It is saved when you press Save.", or "Photo will be removed when you press Save."
- Keep the visible red note as is.

### 10. [MINOR] "Remove" after a pick also removes the saved image, and there is no way back without reloading

Page: Edit profile, Photo and Banner. Code: `profile-images.tsx:72` (`remove: () => put(saved ? { type: "remove" } : null)`).

- [D] With a saved photo, pick a new one, then press "Remove" to undo the pick. The state becomes "remove the saved photo", and the letter shows. To get the saved photo back, the person must reload, which also discards their other edits, or leave with Back.

Why it matters: the person cannot undo a wrong pick without losing the photo they already had or their other edits.

Fix: after a pick, show "Undo" (restore the saved image, `put(null)`) next to "Change photo" instead of "Remove". Show "Remove" only when the field is showing the saved image.

Owner decision: should a pending pick be undoable? Recommended: yes. Show "Undo" while a pick or a remove is pending, and "Remove" otherwise.

### 11. [MINOR] Hardening: temporary keys are not bound to the account, and the key patterns accept a trailing newline

Code: `backend/app/uploads.py:28-33` (patterns), `:56-63` (`checked_upload`).

- [D] `checked_upload` checks the shape, presence, type and size of a temporary key, not who asked for it. Any logged-in account that learns another account's temporary key (`uploads/<32 hex>/avatar.jpg`) can save it as its own photo, and the server copies that file into the claiming account's lasting folder. This is not practically exploitable: the key is 128-bit random and returned only to the requester. But nothing enforces ownership, and `test_a_bad_key_is_refused_under_its_field` (`tests/test_profile_images.py:331`) has no "another account's key" case.
- [V] Lasting keys cannot be claimed. A `PUT /me/profile` with `photo_upload = "uploads/../avatars/<id>/x.jpg"` returned 422 `upload_missing`, and so did `avatars/...` (covered by the `lasting_key` test).
- [V] The patterns use `^...$`, and Python's `$` matches before a final newline. `re.match(TEMP_KEYS["avatar"], "uploads/" + "a"*32 + "/avatar.jpg\n")` is `True`. Live, that key returned 422 (the object does not exist), so this is not exploitable today [V]. It is a latent bug shared with the video and poster patterns.

Why it matters: ownership of an uploaded file rests on the key staying secret, not on any check the server makes.

Fix:
- Issue keys as `uploads/<user id>/<random>/<kind>.<ext>`, or keep an HMAC of (user id, key), and check it in `checked_upload` (the user id here is in a temporary key that is never shown publicly).
- Use `pattern.fullmatch(key)` or `\Z`.
- Add both cases to the bad-key test.

### 12. [MINOR] Phone touch targets are 40 px tall

Page: Edit profile at 390 wide.

- [V] Boxes at 390: "Change photo" 140.7 x 40, "Remove photo" 70 x 40, "Change banner" 147.9 x 40, "Remove banner" 70 x 40. The WCAG 2.5.8 web minimum (24 px) is met. The 44 px phone guideline is not (guideline "Touch Target Size": 44pt iOS / 48dp Android).
- [D] The 40 px size copies the existing GitHub-button look at a smaller size (`profile-images.tsx:82-84`). The GitHub button itself is 44 px (`github-parts.tsx:12`).

Why it matters: a 40 px button is easier to miss with a thumb than the 44 px the guideline asks for.

Fix: `h-[44px] sm:h-[40px]` for both button styles, or 44 px everywhere, as the GitHub button already is.

### 13. [MINOR] On a phone the banner is a 25-29 px strip

Page: profile at 390, Edit profile at 390.

- [V] The profile banner box at 390 is 343 x 28.6. The edit preview is 293.8 x 24.5. At 1440 the profile banner is 1329 x 110.7, and at 1920 it is 1809 x 150.8.
- [D] At phone width, a 12:1 crop of any real image is a coloured line. It pushes the head band down 45 px (28.6 + 16 gap) and shows almost none of the picture.

Why it matters: on a phone the banner takes space without showing the picture.

Fix: on narrow screens give the banner a minimum height, for example `min-h-[64px]` with `object-cover` (centre crop), or a 6:1 ratio below `sm`. Keep 12:1 from `sm` up.

Owner decision: should the banner keep 12:1 on phones? Recommended: no. Use a 64 px minimum height below 640 px.

### 14. [MINOR] Signed image links change on every request, so the photo is downloaded again on every page

Code: `accounts/service.py:94` (`storage.presign_get` per request); `storage.py:65-70`.

- [D] A SigV4 presigned URL includes `X-Amz-Date` and a signature that change with each signing second. The header avatar (from `/me`) and every feed avatar therefore get a new URL on each server render, and the browser cache never hits.
- [U] The local stand-in returns unsigned paths (verified: no query string), so this could not be observed here. Check in production: load two pages and compare the header avatar's `X-Amz-Date`.
- [D] Combined with finding 2, a multi-MB photo is re-fetched on every navigation. The one-hour expiry is accepted in the spec. The cache-busting is a separate cost the spec does not mention.

Why it matters: the same photo is downloaded again on every page view, which costs time and data, especially on phones.

Fix: profile photos and banners are public by design. Serve them from a public bucket domain under immutable random keys with `Cache-Control: public, max-age=31536000, immutable`. Or, at minimum, sign with a fixed time window (round the signing time to the hour), so the URL stays stable for an hour.

Owner decision: should public profile images keep signed links? Recommended: no. Use public immutable URLs for avatars and banners only, and keep videos and posters as they are.

### 15. [MINOR] Off-scale letter size on the 72 px photo

Code: `avatar.tsx:8` (`text-[32px]`).

- [V] The site's title step is 28 / 40 / 56 px by breakpoint (`globals.css:68,83,94`). 32 px is a raw value outside the token set. The mockup also says 32 px (`edit.html:56`), which is why it "matches"; that is not a defence.

Why it matters: a one-off size outside the token set drifts from the scale the rest of the site uses.

Fix: use the `h` step or the title token for the letter, or add a named avatar-letter size to the tokens if 32 px is intentional. The 96 px profile avatar already uses `text-title`.

## Proposed type scale (Part D card only)

| Role | Now | Proposed |
|---|---|---|
| Card title ("Photo and banner") | `text-h` | keep |
| Field label (Photo, Banner) | `text-cap` 500 | keep |
| Button text (Change photo, Remove) | `text-[13px]` 600 | `text-cap` 600 (13 px is the cap step; use the token, not a raw value) |
| Hint / message | `text-cap` | keep |
| Letter in 72 px photo | `text-[32px]` 600 | `text-title` at its mobile step, or a named `--fs-avatar` token |

## Proposed spacing / radius set (Part D card only)

| Item | Now | Proposed |
|---|---|---|
| Button height | 40 px | 44 px on phone, 40 px from `sm` |
| Gap photo to buttons | 16 px | keep |
| Gap between buttons | 8 px | keep |
| Button radius | 8 px | keep (matches the button family) |
| Banner radius | 16 px | keep |
| Border colours `#d3d1e0`, `#a9a7c0`, ring `#cfcbf6` | raw hex (reused from existing buttons) | move to tokens (`--color-line-strong`, `--color-line-hover`, `--color-ring`) when the button family is next touched; not Part D's to fix alone |

## Checked and fine

- [V] EXIF orientation 6. A 400 x 200 JPEG tagged "rotate 90" is redrawn as 200 x 400 with no tag (read back with `imageOrientation: "none"`), so it is upright (Chromium).
- [V] PNG transparency is kept. The corner pixel of `alpha.png` reads RGBA (0, 0, 0, 0) after the redraw.
- [V] WebP stays `image/webp` in Chromium.
- [V] An SVG is refused before upload ("Choose a JPG, PNG or WebP image."). An SVG renamed `.png` is refused ("This file could not be read as an image.").
- [V] A refused save (taken username, 409) keeps the uploaded key. The next Save sends the same `photo_upload` with no second upload request.
- [V] `upload_missing` drops the key, and the next Save uploads again (the copy is finding 6).
- [V] An R2 failure keeps the pick and shows the alert above Save (the copy is finding 7).
- [V] Upload together with remove is refused with 422 `validation_error`.
- [V] Keyboard: tab order is Change photo, Remove photo, Change banner, Remove banner, Headline. Remove photo moves focus to "Upload photo", and Remove banner moves focus to the empty frame. Names: "Remove photo" / "Remove banner" contain the visible "Remove" (label in name). The groups are named "Photo" and "Banner".
- [V] Drag-over feedback on the empty frame: background `rgb(233, 231, 253)` and outline `rgb(79, 70, 229)` on dragover, reset on dragleave. A brief flicker when the pointer crosses onto the icon is possible in theory [D] and is smoothed by the 150 ms colour transition.
- [V] "Change photo" focus ring: solid primary outline with an offset (screenshot).
- [V] No sideways scroll on Edit profile or the profile at 390, 768, 1440 and 1920. `scrollWidth - innerWidth` is -15 at all four widths, which is the scrollbar.
- [V] At 768 the Edit profile grid is one column (cards 656 px). At 1440 and 1920 it is 2 x 2, as designed.
- [V] After a save, the header and the profile show the new photo. The profile shows the banner 16 px above the head band.
- [D] Cleanup ordering in `update_profile`. Both keys are checked before any copy. New copies are deleted if the save fails, including a username clash. Old lasting keys are deleted only after commit. `avatar_url` (GitHub) is never passed to delete. The tests `test_a_refused_banner_leaves_no_copy_of_the_photo`, `test_a_failed_save_leaves_no_copy_and_keeps_the_old_images` and `test_removing_the_photo_clears_a_github_photo_too` cover this.
- [D] Stale tab. Absent image fields keep both images (`ProfileEdit` defaults, test `test_a_form_without_image_fields_keeps_both_images`). An unchanged field sends nothing (`sendImage` returns `{}`).
- [D] Size and type are re-checked at save time with `storage.head` (`uploads.py:56-63`). A file larger than the limit, or of another declared type, is never kept, whatever the PUT accepted. Whether R2 enforces the signed Content-Length at PUT time is [U] (the stand-in cannot show it), and it was not new in Part D.
- [D]/[A] A non-image body uploaded with `Content-Type: image/png` by a direct API client is kept and served from the R2 host as `image/png`. It renders as a broken image in `<img>`, and it runs no script on the app's origin. If false (R2 sniffed and served it as HTML on the app origin), it would be stored XSS. R2 serves from its own host, so the app origin is not exposed.
- [V] Migration `0010`: additive nullable columns with a reversible downgrade (read only; the round trip was claimed by the implementer and not re-run here).

## State left behind

@jasurbek has a photo and a banner (`/api/v1/auth/me`: `avatar_url` path `avatars/551bbd8a-.../7b125...jpg`, `banner_url` path `banners/551bbd8a-.../20411...jpg`). My test save replaced the earlier photo (`6a5a097e...`) with a plain 800 x 800 test image (a yellow circle on purple). The banner is the one that was there before. All writes went to the test DB and the local stand-in.
