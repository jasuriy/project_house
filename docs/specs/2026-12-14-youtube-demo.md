# YouTube demo, trial (2026-12-14)

Status: design picked (section 6), Q2 = a confirmed after the fzf finding (Bek, 2026-12-14). Coding: backend
first, then frontend.

## 1. Decisions

Bek, 2026-12-14:

- Try a YouTube video as a project demo. If we do not like it, remove it.
- Q1 = a: Fill takes only a picture wrapped in a YouTube link.
- Q2 = a: when the README has both a GitHub picture and a YouTube demo, Fill takes YouTube.
- Exception (Bek, 2026-12-15): a YouTube link wrapped around a GIF is skipped; the GIF is the demo.
  Case: ankandrew/fast-alpr wraps its own demo GIF in a link to an unrelated driving video.

## 2. What the measurement says

Sample: the 25 READMEs from the earlier count (`scratchpad/yt_context.py`, run 2026-12-14) [V].

| Repo | Where the YouTube link sits | Is it a demo of the project |
|---|---|---|
| junegunn/fzf | `<a href=youtube>` around a picture | partly: a tutorial by another person ("Vim universe" episode 3, oEmbed author Alexey Samoshkin) [V] |
| jesseduffield/lazygit | `[<img ...>](youtu.be/...)` "15 Lazygit Features in 15 Minutes", then plain links to tutorials | yes: by the repo owner (oEmbed author Jesse Duffield) [V] |
| fastapi/fastapi | `<a href=youtube><img ...>` "FastAPI Mini Documentary" | no (a documentary) |
| gitui-org/gitui | plain text link to a meetup talk | no |
| karpathy/nanoGPT | plain text link to a lecture | no |

- **Picture-link rule** (Q1). It finds 3 repos: 1 demo by the author (lazygit), 1 tutorial by someone else
  (fzf) and 1 documentary (fastapi).
- **Any-link rule.** It finds 5 repos, and still only 2 are demos. Plain text links pointed to talks and
  tutorials in all 3 cases where they were the only YouTube link.
- **Coverage.** Fill would set a YouTube demo for about 2 to 3 of 25 popular repos. The sample is 25
  hand-picked well-known repos, so this is not a rate for all of GitHub [D].
- **oEmbed check** (`https://www.youtube.com/oembed?url=...&format=json`) [V, curl 2026-12-14]:
  - live videos return 200 with the title;
  - a made-up ID returns 400;
  - a video with embedding turned off was not tested [U]. The cheapest check is one curl on such a video.
- **What Fill copies today on the same repos** (`pick_demo_images` plus Pillow size,
  `scratchpad/pick_yt_repos.py`) [V]:
  - fzf gets `fzf-color.png`, a still PNG of 4000x2200;
  - lazygit gets `subble.webp`, a still WEBP of 1200x900;
  - fastapi gets nothing.

  So with "picture first" (Q2), YouTube would fire only on fastapi, which is the documentary: 0 real demos.
  With "YouTube first", fzf and lazygit get the video in place of a still picture. No GIF demo is lost in
  this sample.
- **Thumbnails.** `i.ytimg.com/vi/{id}/hqdefault.jpg` returns 200 image/jpeg [V]. It is 480x360 (4:3) [V,
  oEmbed `thumbnail_width/height`]. A 16:9 video sits in it with 45 px black bars above and below. A 16:9
  frame with `object-cover` crops exactly those bars [D: 360 - 480*9/16 = 90 = 2*45].

## 3. Why an embed and not a copy

- **GitHub cannot embed YouTube.** A README cannot embed a YouTube player, because GitHub's HTML
  sanitizer drops iframes. So repos only link to the video [A: the sanitizer rule was not re-read; section
  2 shows only links].
- **No downloading.** Downloading the video to R2 is against YouTube's terms [A, not re-read in this
  session].
- **So:**
  - The project page plays the video in YouTube's own player. The iframe uses `youtube-nocookie.com` and
    `loading="lazy"`.
  - The feed card shows the YouTube thumbnail, which stays still. A YouTube demo has no moving feed
    preview, because that would need a copy of the video.

## 4. Data: one migration

- **New column.** Migration `0014_youtube_demo` adds a nullable `projects.youtube_id TEXT`.
- **Only the ID is stored,** never a URL. The ID is 11 characters of `[A-Za-z0-9_-]`. This check is the
  trust boundary: the page builds the embed URL and the thumbnail URL only from a checked ID.
- **One demo per project.** It is a video, an image or YouTube.

  | Demo | video_key | poster_key | youtube_id |
  |---|---|---|---|
  | video | set | first frame | null |
  | image | null | the picture | null |
  | YouTube | null | null | set |

- **Nothing to clean up.** A YouTube demo has no files in R2, so admin delete needs no change
  (`admin.py:37`).
- **No edit flow.** There is no project-edit API (only Render creates a project), so nothing else writes
  the field [D: grep finds no PATCH on projects; the one PUT, `router.py:148`, takes `MarkKind`, which is like
  or save].

## 5. Backend

1. **Parse.** `youtube.py` holds `video_id(url) -> str | None`. It accepts these forms:
   - `youtube.com/watch?v=ID`
   - `youtu.be/ID`
   - `youtube.com/embed/ID`
   - `youtube.com/shorts/ID`
   - `m.` and `www.` hosts

   Anything else returns None.
2. **Find in a README, no network.** `pick_youtube(readme) -> str | None`.
   - It looks for a YouTube link wrapped around a picture (Q1):
     - Markdown `[![..](..)](yt)`;
     - Markdown `[<img ..>](yt)`;
     - HTML `<a href="yt"> <img ..> </a>`, which may span lines.
   - The first match wins.
   - `/repos/preview` returns it as `demo_youtube: str | None` next to `demo_images`. This adds no GitHub
     call.
3. **Check, inside `/repos/preview`.**
   - When `pick_youtube` finds an ID, the preview asks oEmbed once (3 s timeout).
   - Only a 200 answer returns `demo_youtube`.
   - Anything else (400, 401 or a timeout) returns null, and Fill falls back to the picture.
   - No new endpoint.
4. **Render.**
   - `ProjectCreate` gets `youtube_id: str | None`, checked against `^[A-Za-z0-9_-]{11}$`.
   - More than one of `video`, `image` and `youtube_id` returns 422, as `video` with `image` does today.
   - None of them counts as missing `video` (the "Demo" field; the key name stays, see image-demo spec 3.1).
   - Render does not call oEmbed again. A video deleted later is a weak demo, not a safety issue.
5. **Output.**
   - `ProjectOut` gets `youtube_id`.
   - `ProjectCard.demo_type` becomes `"video" | "image" | "youtube"`.
   - For YouTube, `poster_url` is the `hqdefault.jpg` URL built from the ID. So the feed and the share card
     keep reading one field.
   - No preview job is started.

## 6. Frontend

- **Demo slot** (`video-slot.tsx`).
  - It can hold a YouTube demo; only Fill puts one there.
  - Design A (Bek, 2026-12-14): the still thumbnail with a centre play mark, Replace top-right, same box
    height as today. Undo of the fill removes it (`video-slot.tsx:150`).
- **Fill** (`use-project-form.ts`).
  - It treats a YouTube demo like the copied picture today:
    - only into an empty demo;
    - GitHub chip;
    - counted in "N copied";
    - Undo removes it;
    - a new fill replaces it (`pictureKeyRef` logic).
  - Order per Q2. With "YouTube first", `demo_youtube` wins and `/repos/demo-image` is not called.
    Otherwise it works as today.
  - No extra request: `demo_youtube` already arrives with the preview.
- **Feed cards** (`feed.tsx`, `feed-list.tsx`).
  - `poster_url` with `object-cover`, centred, which crops the black bars.
  - No `<video>` preview.
  - No mark (Bek, 2026-12-14: "like videos in Insta feeds"). The card looks like an image card.
- **Project page** (`sections.tsx`).
  - `youtube_id` gives an iframe: `https://www.youtube-nocookie.com/embed/{id}`, `loading="lazy"`,
    `allowfullscreen`, `title="Demo of {name}"`, on the same 16:9 frame.
  - The share card image is the thumbnail URL.
- **Ready bar.** A YouTube demo counts as the Demo part.

## 7. Tests

- **Backend.**
  - `video_id` against every URL form, plus bad hosts and bad IDs.
  - `pick_youtube` against the real README lines from section 2:
    - fzf and lazygit give an ID;
    - gitui and nanoGPT give none;
    - fastapi gives an ID; the rule accepts this miss (Q1).
  - Render with YouTube alone gives 201; YouTube plus a video or an image gives 422; a bad ID gives 422.
  - `/repos/preview` with oEmbed mocked: 200 gives `demo_youtube`; 400 and a timeout give null.
  - oEmbed for a video with embedding turned off: check it once with curl during implementation [U].
- **Frontend.**
  - `repo-fill.test.mjs`:
    - YouTube goes only into an empty demo;
    - Undo removes it;
    - a new fill replaces it.
- **Visual.**
  - 1440/768/390 against the Artifact, through the design loop.

## 8. Deploy order and removal

- **Deploy order.**
  1. Bek runs the migration on Neon.
  2. Bek runs `modal deploy`.
  3. Push the frontend. An old frontend never sends `youtube_id`, so the backend can go first.
- **Removal, if the trial fails.**
  - Projects with a YouTube demo would lose their demo. They must get a new demo, or be deleted by Bek,
    before the column is dropped.
  - Then remove the code from sections 5 and 6 and add a migration that drops `youtube_id`.

## 9. Not in this step (DEFERRED)

- **Higher-quality thumbnail.** `maxresdefault.jpg` is not there for every video [A]; `hqdefault` is.
- **Pasting a link by hand.** Nobody asked for a way to paste a YouTube link into the Demo slot, so only
  Fill sets a YouTube demo.
- **Privacy note.** The feed loads thumbnails from `i.ytimg.com`, a Google host, so every feed visitor's
  browser contacts Google. Copying thumbnails to R2 would avoid that.
- **Videos inside GitHub READMEs.** `<video src=user-attachments...>` is a separate trial: the earlier count
  found 7 of 25 READMEs with a video file or an attachment link (some may be images) [V, count only].
