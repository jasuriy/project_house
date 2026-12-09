# Image demo (2026-12-09)

Design: canvas https://claude.ai/artifact/SskyDM67WMRTM2KnNH3sov (version 1796797846-2173).

## 1. Bek's decisions

- One demo per project: a video or an image (2026-12-08, 1a).
- Image types: JPEG, PNG, WebP, GIF; at most 10 MB. Video stays MP4/WebM, 300 MB (1b, and "ha, artifact qil").
- Fill copies a README picture only from GitHub-hosted addresses (3a), only into an empty demo (4); Undo the
  fill removes it (5). A picture the person put in after Fill stays.
- Feed card: the picture fills the 16:9 frame, top kept (object-cover, object-top) (2026-12-09, 1a).
- GIF: the server turns it into an MP4 and it then behaves exactly like a video (2026-12-09, 2a).
- The section and the ready-bar part are called "Demo" (2026-12-09, 3).
- No explanatory caption under the demo (2026-12-09). The GitHub chip is the only mark.

## 2. Data: no migration

The `projects` columns already hold both kinds:

| Demo | video_key | video_content_type | poster_key | preview_key |
|---|---|---|---|---|
| video (today) | `videos/{id}/{hex}.mp4/webm` | video/mp4, video/webm | JPEG first frame (browser) | job |
| image JPEG/PNG/WebP | null | null | `posters/{id}/{hex}.{jpg,png,webp}` | null |
| GIF, just rendered | null | null | `posters/{id}/{hex}.gif` | null |
| GIF, after the job | `videos/{id}/{hex}.mp4` | video/mp4 | JPEG first frame (job) | job |

An image demo is "poster without video". The feed card and the share card already read `poster_key`, so
they need no new field for the picture itself. A GIF waits as an image demo until the job turns it into a
video, so no reader ever points a `<video>` at a GIF (`video_out` returns a video only when `video_key` is
set, `service.py:52`). Until then the GIF animates in the feed: seconds in production, always in local runs
(`no_preview`) or when the job fails. Admin delete already removes all three keys
(`admin.py:37`).

## 3. Backend

1. `catalog.py`
   - `UPLOAD_RULES["image"] = {content_types: jpeg, png, webp, gif; max_bytes: 10 MB}`.
   - `REQUIRED_FIELDS` keeps the key `"video"` (it now means "a video or an image"): the backend (Modal) and
     the frontend (Vercel) deploy separately, and renaming the key would break Render while only one side is
     new. Only the label changes to "Demo".
2. `uploads.py`
   - `FILE_EXTENSIONS["image/gif"] = "gif"`.
   - `TEMP_KEYS["image"] = uploads/{hex}/image.(jpg|png|webp|gif)`.
3. `ProjectCreate`: new optional `image: {key, file_name}` next to `video`.
   - Missing `video` when both are absent.
   - 422 when both are given.
4. `create_project`, image branch
   - Check it with `checked_upload("image")`.
   - Copy the file to `posters/{id}/{hex}.{ext}` and leave the `video_*` columns null.
   - GIF only: start the preview job. JPEG/PNG/WebP: no job.
5. `previews.build_preview`, GIF case (`video_key` null, `poster_key` ends in `.gif`)
   - Turn the whole GIF into an MP4 (same H.264 settings; cap 60 s) and store it as `videos/{id}/{hex}.mp4`.
   - Make a JPEG first frame as the new `poster_key`.
   - Set `video_key`, `video_content_type`, `video_size` in one commit, then delete the GIF.
   - Make the preview as today.
   - `backfill` also picks up projects whose `poster_key` still ends in `.gif`.
6. Output
   - Project page: `image_url` (signed `poster_key`) when there is no video.
   - Feed item: `demo_type: "video" | "image"` (image when `video_key` is null), so only image cards get
     `object-top`.
   - The project page is read on every request and never cached (`projects/[slug]/page.tsx:36`), so a
     one-hour signed `image_url` is enough.
7. No extra GitHub API call. `/repos/preview` already fetches the README text, so it applies section 5 steps
   1 to 4 there and returns `demo_images`: at most 5 absolute candidate URLs (relative paths already
   resolved).
8. New endpoint `POST /api/v1/repos/demo-image {urls}`, logged in.
   - The URLs now come from the browser, so the server checks every one against the allowlist again.
   - For each candidate in order: read only the first bytes (at most 64 KB) for the type and size check
     (section 5 step 5). Skip a candidate whose size is over 10 MB, from Content-Length or the stream; never
     truncate it.
   - Download only the winner in full.
   - Store it at `uploads/{hex}/image.{ext}`.
   - Return `{key, url (signed GET), content_type, size, file_name}`, or 204 when no candidate is usable.
   - Downloads from raw.githubusercontent.com and github.com/user-attachments are not GitHub API calls [A].

## 4. Safety of the README download (SSRF)

- **Allowed hosts.** Allowed hosts are `raw.githubusercontent.com`, `github.com` (only `/{o}/{r}/raw|blob/...`
  and `/user-attachments/...`), `user-images.githubusercontent.com` and
  `private-user-images.githubusercontent.com`. Redirects may go to those hosts, `objects.githubusercontent.com`
  and `github-production-user-asset-*.s3.amazonaws.com`.
- **Redirects.** Redirects are followed by hand, at most 3. Each hop's host is checked again. https only.
- **Paths and blob links.** A relative path resolves to `raw.githubusercontent.com/{o}/{r}/HEAD/{path}`. A
  `blob` link is rewritten to `raw`.
- **Size and type.** The download is streamed and stops after 10 MB. The type is taken from the first bytes
  (JPEG, PNG, GIF, WebP signatures), never from the header or the name. SVG is never accepted.
- **Timeouts.** 10 s overall.

## 5. Pick rule

Earlier measurement on 20 repos (2026-12-08; the filtering script was not kept, so these numbers are not
re-verifiable [A]): 17 READMEs had a non-badge image; the filtered rule picked one for 15, about 2 of them
wrong (a sponsor image, a square logo), so roughly 13 of 17 right. Acceptance: after implementation, run the
real code on the same 20 repos (`scratchpad/readme_images.json` lists them) and report the count [V].


1. Look at the README's images in order (Markdown `![]()` and HTML `<img src>`), at most the first 5 that pass
   steps 2 and 3.
2. Skip badges: shields.io, badge, travis-ci, codecov, circleci, badgen, /actions/workflows/, .svg, deepwiki,
   pepy.tech, star-history. Also skip every image under a README heading (Markdown `#` or HTML `<h1>` to
   `<h6>`) whose text contains "sponsor", until the next heading of the same or a higher level.
3. Keep only the GitHub hosts from section 4.
4. Skip a file name with logo, icon, sponsor, avatar or hero.
5. Skip a picture under 400 px wide or wider than 3:1, measured from its header. This needs Pillow
   (`Image.open` reads only the header; it is not decoded). Pillow is a new dependency, chosen over a
   hand-written header parser for four formats.
6. The first picture left wins. If none is left, return 204 and say nothing.

## 6. Frontend

- **Demo slot** (`video-slot.tsx`). It takes a video or an image (one `accept`). The empty state, errors,
  progress and drag-and-drop match the canvas and stay at today's sizes. An image shows contained on the dark
  16:9 frame with Replace. A GIF plays in the editor (`<img>`).
- **Images and the poster.** Images upload to kind `image`. A video keeps `readVideo` and its poster. No
  browser poster for an image or GIF.
- **Ready bar.** `READY_PARTS` label "Video" becomes "Demo"; the field key stays `video`. `missingFields`
  counts a video or an image as `video`.
- **Fill** (`repo-fill.ts`, `use-project-form.ts`). After the text answer, if the demo is empty and
  `demo_images` is not empty, call `/repos/demo-image`. The picture is marked GitHub and counted in "N
  copied".
  - Races: when the answer arrives, use it only if the demo is still empty and the fill was not undone or
    replaced. Undo the fill and Render ignore a pending download, as Undo already stops the AI draft.
  - Undo the fill removes the picture only if it is still the copied one.
- **Feed card** (`feed.tsx`, `feed-list.tsx`). `object-top` when `demo_type === "image"`. A video card is
  unchanged.
- **Project page** (`sections.tsx`). No video plus `image_url`: an `<img>` contained on the same dark frame,
  with no controls. The share card image is `video?.poster_url ?? image_url`.
- **Wording.** Every "video" word in the slot and the ready bar becomes "Demo" or neutral. "Replace video"
  becomes "Replace".
- **Story note.** Already done: the story note "Check these drafts..." is removed (Bek, 2026-12-09).

## 7. Tests

- **Backend**
  - The pick rule against the README fixtures (badge, logo, relative path, user-attachments, none).
  - Allowlist: a non-GitHub host is refused, and so is a redirect off the list.
  - The 10 MB cut and the first-bytes type check (SVG refused).
  - Render with an image, with a GIF, with both (422), with neither (missing `video`).
  - GIF job: MP4, poster and preview made; GIF deleted; the page shows the GIF as an image before the job.
  - `/repos/preview` returns `demo_images` without an extra GitHub call.
- **Frontend**
  - `repo-fill.test.mjs`: the picture fills only an empty demo; a late answer after Undo or a chosen file is
    ignored; Undo keeps a replaced one.
- **Visual**
  - 1440/768/390 screenshots against the canvas, through the design loop.

## 8. Not in this step (DEFERRED)

- **Share card image type.** WebP or PNG as the share card image: whether LinkedIn and Telegram show WebP is
  not checked [U].
- **Abuse of the endpoint.** A logged-in person can make the server download up to 10 MB per call. There is no
  extra limit, as with their own uploads.
- **README branch.** README images on a branch other than the default branch resolve through `HEAD`.
