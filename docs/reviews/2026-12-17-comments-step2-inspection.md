# Comments panel, Step 2: design and logic inspection

Date: 2026-12-17. Scope: the new comments work only (`frontend/src/components/project/comments.tsx`, `comment-thread.tsx`, `comment-composer.tsx`, `frontend/src/lib/comments.ts`, the edits in `frontend/src/app/projects/[slug]/page.tsx`, and the shared helpers these edits added). Spec: `docs/specs/2026-12-17-comments.md` ("Bek's rules" and "Step 2"). Mock: `.playwright-mcp/comments/out.html`.

Method:
- Build `frontend/.next/BUILD_ID` 16:34:47, newer than every changed source file (latest 16:29:19) [V].
- `next start` on :3000; uvicorn on :8000 against `prostagram_test`; mock served on :8794.
- Playwright desktop at 1920, 1440, 1100 and 768. Touch contexts (`hasTouch`, `isMobile`; `matchMedia('(pointer:coarse)')` true [V]) at 390 and 360.
- Three throwaway accounts (`inspa`, `inspb`, `inspc`) with their own comments, deleted again at the end. The server count went back to 10 [V].
- The ui-ux-pro-max skill was loaded. Its built-in priority table (touch 44px, focus management, contrast 4.5:1, consistency) is cited as "uupm".
- Screenshots are in the session scratchpad `C:\Users\HP\AppData\Local\Temp\claude\390d087a021edb9c\b3208616-ebb7-463a-b05d-de381d1d4a22\scratchpad\`, written below as `<scratch>/name.png`. They are temporary.

## Summary

1. **BLOCKER:** every Reply inside a "Comment deleted" thread fails with "Could not post. Comment not found". The server refuses a placeholder as parent, but the UI still offers Reply there.
2. **MAJOR:** after posting a reply, keyboard focus falls to `<body>`. The reply box unmounts before the composer re-focuses its field.
3. **MAJOR:** Cancel on the top composer does not fold it. The text clears, but Cancel and Comment stay, and focus stays in the field. The box also stays open after a post. The mock folds it both times.
4. **MINOR:** the "bring the panel up" scroll on open never fires on this page. At mount the panel is still loading, so the page is exactly one screen tall and `scrollIntoView` has nothing to scroll. The mock does scroll to `scrollY` 375 at 1440x900; the live page stays at 0.
5. **MINOR:** a thread whose top has no avatar (the placeholder, or "Former member") draws the rail as a stray bracket starting from nothing.

Counts: BLOCKER 1, MAJOR 2, MINOR 16.

## Findings

### 1. [BLOCKER] Reply under a "Comment deleted" placeholder always fails

- **Where:**
  - `comment-thread.tsx:129-138`: Reply is rendered on every comment that has text, including replies in a placeholder thread.
  - `comments.tsx:244`: `onSubmit={(body) => post(body, c.parent_id ?? c.id)}` sends the placeholder's id as `parent_id`.
  - `backend/app/projects/comments.py`, `add_comment`: `if parent is None or (parent.parent_id is None and parent.body is None): raise AppError(404, ...)`.
- **Evidence:**
  - [V] `curl POST /api/v1/projects/by-slug/gitui/comments {"parent_id":"4a945a96-..."}` (a placeholder) answered `404 {"code":"comment_not_found"}`.
  - [V] In the browser, Reply on Inspector b's reply under "Comment deleted", typing, then Reply showed the status line "Could not post. Comment not found" (`<scratch>/placeholder-reply-error-1440.png`). The console logged the 404.
- **Why it matters:** rule 5 keeps the replies "so the conversation stays", but nobody can continue that conversation, and the error blames a comment the person can still see.
- **Root cause:** the spec contradicts itself. Rules 2 and 5 keep the thread and its replies alive. Step 1 ("`parent_id` must be ... not a placeholder (otherwise 404)") refuses any new reply in it.
- **Fix, two options:**
  - (a) Server: accept a placeholder as `parent_id`. Drop the `parent.body is None` clause in `add_comment`. A `reply` notification then goes to nobody, since the author is null and already sits in `told`. Update the Step 1 table and the test "a reply to a placeholder is refused".
  - (b) Client: hide Reply on replies whose top is a placeholder. Pass `thread.top.body === null` into `CommentView` and skip the Reply row.
- **Owner decision:** may people keep replying in a thread whose first comment was deleted? Recommended: yes, option (a). It matches YouTube and the reason rule 5 exists. Option (b) leaves a thread nobody can answer.

### 2. [MAJOR] Focus is lost after posting a reply

- **Where:**
  - `comments.tsx:208-211`: a successful reply calls `setReplying(null)`, which unmounts the reply `Composer`.
  - `comment-composer.tsx:116-118`: after `await onSubmit`, `field.current?.focus()` runs on a detached textarea.
  - `reveal()` (`comments.tsx:122-134`) moves focus only when `link` is true.
- **Evidence:** [V] keyboard flow at 1440. Reply on a reply, type, click Reply. Afterwards `document.activeElement` was `BODY`. The heading and the counts were right ("16 Comments", "3 replies").
- **Why it matters:** a keyboard or screen-reader user is thrown to the top of the document after every reply. uupm "focus management" and WCAG 2.4.3.
- **Fix:** in `post()`, for a reply, set `after.current = () => { reveal(made.id); document.getElementById(`reply-${made.id}`)?.focus({ preventScroll: true }); }`, the new reply's own Reply button (the mock focuses the new comment's area). In the Composer, skip `field.current?.focus()` when `reply` is true, because the box is gone.

### 3. [MAJOR] Top composer Cancel does not fold the box, and the box stays open after a post

- **Where:**
  - `comment-composer.tsx:183-194`: Cancel runs `setText(""); field.current?.focus()` for a top box. The comment says "the box folds when focus leaves it", but Cancel puts focus back into it.
  - `comment-composer.tsx:117-118`: after a post, focus goes back into the field, so the box stays "used".
- **Evidence:**
  - [V] Focus the field, type "hi", click Cancel. Buttons after: `["Cancel","Comment"]`, focus on `TEXTAREA "Write a comment"`, value `""`.
  - [V] After posting a top comment, the buttons were still shown and focus was in the field.
  - Mock (`mock.js`, the `data-cancel` branch): clears, removes `.on`, blurs. After a submit it removes `.on` too.
- **Why it matters:** pressing Cancel seems to do nothing but empty the field. The two pill buttons sit there as if the person were still writing, which looks broken.
- **Fix:** keep the `used` state, add an `onFold` path, and on Cancel for a top box call `setUsed(false)` and `field.current?.blur()`. Do the same after a successful top post. Keep focus somewhere sensible for keyboard users: on Cancel, the field itself, folded, is fine (the mock blurs it). After a post, focus the new comment's Reply, as in finding 2.

### 4. [MINOR] "Bring the panel up" never scrolls on open

- **Where:** `comments.tsx:157-162`.
- **Evidence:**
  - [V] At 1440x900, logged in and as a visitor, `scrollY` stayed at 0 after opening (4 of 4 runs). The panel top was at 641px, which is more than 0.6 x 900 = 540, so the code path ran.
  - [V] An instrumented `scrollIntoView` showed it was called with `{block:"start",behavior:"smooth"}` while `document.documentElement.scrollHeight === innerHeight === 900`. Once the list loaded, the height grew to 2041, but nothing scrolled.
- [V] In the approved mock, the same click at 1440x900 ends at `scrollY` 375 (`<scratch>/mock-1440.png`). There the panel fills the screen; on the live page only about 260px of it shows below the fold.
- `<scratch>/visitor-1440b.png` shows a scrolled live page. That scroll came from Playwright's element screenshot (`locator.screenshot` scrolls the element into view), not from the app.
- **Why it matters:** the intended behaviour is dead code on any page where the media column is short. The visitor sees the panel header and composer at the bottom of the screen instead of the comments, which differs from the approved mock.
- **Fix:** run the "top > 0.6 x innerHeight" check in the `after` hook once the list is `ready`, when the page is tall enough to scroll, and only when the panel was opened by a press (not by a deep link).

### 5. [MINOR] Rail line starts from nothing when the top comment has no avatar

- **Where:** `comment-thread.tsx:161-168`. The avatar renders only `if (top.author)`, but the rail `span` with `flex-1 mt-[4px]` still renders.
- **Evidence:** [V] `<scratch>/u-1100-full.png` and `<scratch>/u-390-full.png`. Under "Comment deleted" and "Former member", a bare L-shaped line hangs from the top of the row with no circle above it.
- **Why it matters:** the curve is meant to say "these replies belong to this person". Without a head it reads as a rendering glitch.
- **Fix:** render a 40px (32px on a phone) neutral placeholder disc in column 1 for an author-less top (`bg-track` circle, `aria-hidden`), so the rail keeps its origin. Or start the line at `mt-[20px]` when there is no avatar. Recommended: the neutral disc. It also keeps the text column at the same x as other threads.

### 6. [MINOR] Focus falls to `<body>` after Retry, and after a deep link to a missing comment

- **Where:** `comments.tsx:187-190` (Retry unmounts itself), `comments.tsx:158-159` and `:170-175` (with a `linked` id that is not found, no heading focus and no message).
- **Evidence:**
  - [V] Fail GET (routed 500), then Retry. Focus ends on `BODY`.
  - [V] Open `/projects/gitui#comment-00000000-0000-0000-0000-000000000000`. The panel opens, focus is on `BODY`, `scrollY` is 0, and nothing tells the person the comment is gone.
- **Fix:**
  - After a successful load, if focus is on `body`, focus the heading (`heading.current?.focus({preventScroll:true})`).
  - For a missing target, fall through to the normal "opened by a press" path: focus the heading and bring the panel into view.

### 7. [MINOR] Delete dialog: off-mock look, and its copy does not say what happens

- **Where:** `comments.tsx:321-335` reuses `components/admin/confirm-dialog.tsx`.
- **Evidence:**
  - [V] Live dialog: 480px wide, buttons 40px tall with an 8px radius (`<scratch>/dialog-1440.png`). Mock `.pc-dlg`: 400px wide, pill buttons (`.pc-b`, 36px, fully rounded) matching the panel's Cancel/Comment pills.
  - [V] Copy is always "This cannot be undone.". It does not say that a top comment with replies stays as "Comment deleted" with its replies kept, which is the one non-obvious outcome of rule 5.
- **Why it matters:** the panel uses pill buttons everywhere and its dialog does not. The copy is generic where the person needs the specific consequence.
- **Fix:** keep reusing `ConfirmDialog`; it is the app's one dialog, and reuse beats a second one. Pass a `text` that depends on the case: "Its replies stay; the comment shows as deleted." for a top comment with replies, otherwise "This cannot be undone.".
- **Owner decision:** match the mock's pill dialog, or keep the app's admin dialog look? Recommended: keep the app dialog, because consistency across the app outweighs the mock's styling. Change only the copy.

### 8. [MINOR] A one-item menu makes deleting a three-step act

- **Where:** `comment-thread.tsx:23-81`. Three dots open a menu whose only item is Delete, then the dialog asks again.
- **Evidence:** [V] keyboard flow: dots, then Enter (focus on "Delete"), then Enter (dialog, focus on Cancel), then Tab, then Enter. The spec (rule 4) rules out editing, so the menu can never hold a second item under the current rules.
- **Why it matters:** a menu promises choices. Here it is an extra click that guards nothing the dialog does not already guard.
- **Owner decision:** keep the three-dot menu (room for later Edit or Report) or show Delete directly? Recommended: keep it only if Edit or Report is planned soon. Otherwise replace it with a direct trash icon button labelled "Delete comment" in the same corner, still followed by the dialog.

### 9. [MINOR] Phone and tablet: the opener repeats the heading, two controls close the panel side by side, and the chevron points the wrong way

- **Where:** `comments.tsx:87-110` (row opener with `ChevronRight`) and `:255-267` (panel header with X).
- **Evidence:**
  - [V] At 390 (`<scratch>/m-390-reply.png`) the stack reads "Comments 13 >" (pressed, dark), then 12px lower "13 Comments" and an X. The pressed opener and the X both close the panel.
  - [V] At 768 (`<scratch>/t-768-open.png`) the pressed "Comments 13" sits right above "13 Comments".
  - [V] The chevron stays `ChevronRight` (a "go to another page" sign) while the panel is open beneath it.
- **Why it matters:** two labels with the same count and two close controls 12px apart are the kind of redundancy a visitor notices. The right chevron promises navigation that does not happen.
- **Fix:** turn the chevron into `ChevronDown`, rotated 180 degrees when `aria-expanded` (the "N replies" toggle already does this). Keep X, since it is the only close control on desktop once the byline scrolls away.
- **Owner decision:** on a phone, should the opener row hide while the panel is open, leaving the header and X? Recommended: keep the row, so the panel can be closed from the top, but use the down chevron.

### 10. [MINOR] Composer avatar and thread avatars disagree

- **Where:** `comment-composer.tsx:128` (`size={reply ? 24 : 40}`), `avatar.tsx` (`40: text-h`, `comment: text-body ... max-sm:h-[32px]`).
- **Evidence:**
  - [V] At 1440 the composer's 40px avatar letter is 17px/600 and a thread's 40px avatar letter is 15px/600. The two circles are the same size with different letter sizes.
  - [V] At 390 the composer avatar is 40px and the thread avatars are 32px. The composer text starts at x=73 and the comment text at x=61 inside the panel, a 12px step.
  - The mock has the same phone mismatch, which is not a defence.
- **Fix:** use `size="comment"` for the top composer avatar (40, and 32 on a phone, 15px letter). Use `max-sm:gap-[12px]` on the top form, so the composer text lines up with the comment text on every width.

### 11. [MINOR] Touch targets under 44px on a phone

- **Where:**
  - `comments.tsx:272-277` ("Log in to comment": `h-[40px]`, no `tap` or `touch`).
  - `comment-thread.tsx:99` (author name link, inline in a 20px line).
  - `comment-composer.tsx:147` (textarea `min-h-[32px]`).
- **Evidence:** [V] coarse-pointer context at 360 and 390:
  - "Log in to comment" is 149x40.
  - Author links are 15px tall (for example "Dilnoza Rahimova" 111x15).
  - The textarea is 269x32.
  - Everything else passes: Reply 32+12=44 effective, "N replies" 48, dots 44, X 44, opener row 48.
- **Why it matters:** uupm priority 2, touch: 44x44 minimum. "Log in to comment" is the only action a visitor has in the panel.
- **Fix:** add `max-sm:h-[44px]` to "Log in to comment". Add the house `tap` class plus `relative` to the author link (an invisible 44px area). Leave the textarea alone; a text field's tap area is its whole row in practice. Mention links inside a sentence are exempt (WCAG 2.5.8 inline exception).

### 12. [MINOR] On touch screens, the dots' 44px area covers the first line of the comment

- **Where:** `comment-thread.tsx:51,59`: `pointer-coarse:-top-[12px] -right-[12px]` with a 44px button, while the header reserves only `pr-[32px]` (`:96`).
- **Evidence:**
  - [V] At 390 (touch) the dots button spans y = -12 to +32 from the article top, and the body line starts at +22. In `<scratch>/m-390-menu.png` the pressed circle covers the end of "Top comment posted by inspector b".
  - [V] The button sits 4.5px from the panel's right edge.
- **Why it matters:** a tap near the end of the first text line opens the menu, and the pressed state hides text.
- **Fix:** on a coarse pointer, reserve the space on the body too. Add `pointer-coarse:pr-[32px]` to the body `p` of a deletable comment, or move the dots to `top-0 right-0` with the 44px area extending only downward and leftward.

### 13. [MINOR] Visitor Reply is a button that navigates, and the intent is lost after login

- **Where:** `comments.tsx:313` (`router.push(loginHref)` from a `<button>`), `comments.tsx:139` (`withNext("/login", usePathname())`, no hash).
- **Evidence:**
  - [V] The visitor's Reply navigated to `/login?next=%2Fprojects%2Fgitui` and sent no API request.
  - [D] After login, the person lands back on the page with the panel closed. `next` has no `#comment-<id>`, and `chosen` starts as null.
- **Why it matters:** the person pressed Reply on a specific comment and must find it again. A button that navigates also cannot be opened in a new tab.
- **Fix:** render the visitor's Reply as a `Link` with `href={withNext("/login", `${pathname}#comment-${c.id}`)}`, which reuses the deep link to reopen the panel on that comment. Check that `withNext` keeps the hash.
- **Owner decision:** should login bring the visitor back to the comment they wanted to answer? Recommended: yes, through the existing deep link.

### 14. [MINOR] "Just now" is capitalised mid-line

- **Where:** `lib/comments.ts:75`.
- **Evidence:** [V] the meta line reads "Inspector a Just now" next to "Dilnoza Rahimova 5 minutes ago" (`<scratch>/visitor-1440b.png`).
- **Fix:** `"just now"`.

### 15. [MINOR] The opener count is formatted differently from Like and Save

- **Where:** `comments.tsx:105` (`{count || ""}`, raw number) and `feed/card-actions.tsx:35` (`shown`: compact "1.2k").
- **Evidence:** [D] from the two lines. 1240 comments would show "1240" beside a "1.2k" like count.
- **Fix:** export `shown` from `card-actions.tsx` and use it in the opener.

### 16. [MINOR] Status line in the composer outlives the error

- **Where:** `comment-composer.tsx:72-83`. `change()` does not clear `error`; only submit and Cancel do.
- **Evidence:** [V] after a routed 500, "Could not post. Server error" was shown with the text kept (correct). [D] it stays while the person edits the text.
- **Fix:** `setError("")` in `change()`.

### 17. [MINOR] Small ARIA gaps

- **Where:**
  - `comments.tsx:97`: `aria-controls="comments-panel"` names an element that does not exist while the panel is closed.
  - `comment-thread.tsx:53-58`: the dots button has `aria-expanded` but no `aria-haspopup`, and the popup has no role.
- **Evidence:** [V] `#comments-panel` is absent from the DOM when closed. [V] The menu markup reads as a plain `div`.
- **Fix:** set `aria-controls` only when `open`. Leave the menu as a disclosure, since one item does not need `role="menu"` (if finding 8 is accepted, it goes away).

### 18. [MINOR] Code hygiene in the new shared helpers

- **Where:**
  - `comment-composer.tsx:20`: a new `touch` class (coarse pointer, `::after`, vertical only) beside the house `.tap` utility (`globals.css:186-196`: phone width, `::before`, both axes).
  - `page/parts.tsx:27-29`: the new exported `focusRing` duplicates `admin/admin-lists.tsx:21` byte for byte.
  - `comment-thread.tsx:12`: a local `textLink` shadows the exported `textLink` in `page/parts.tsx`, with a different meaning.
- **Evidence:** [V] the lines named.
- **Why it matters:** two touch-area mechanisms mean a control can be 44px on a phone and not on a touch tablet, or the other way round, depending on which one its author picked.
- **Fix:**
  - Pick one mechanism. Recommended: keep `.tap` for phone width and drop `touch`, or move `touch` into `globals.css` next to `.tap` with a comment saying when to use each.
  - Import `focusRing` in `admin-lists.tsx` (flag it as a touch outside the brief).
  - Rename the local `textLink` (for example `nameLink`).

### 19. [MINOR] Spec names two different routes for the @ list

- **Where:** `docs/specs/2026-12-17-comments.md:43` (`GET /users?q=`) and `:102` ("It reads `/users/search`").
- **Evidence:** [V] the code calls `/users?q=` (`lib/api.ts`, `searchUsers`), which matches line 43.
- **Fix:** change line 102 to `GET /users?q=`.

Also noted, within spec (no fix needed):
- [V] After the last reply in a placeholder thread is deleted, the placeholder goes and focus falls back to the heading ("12 Comments"), not to the next thread's Reply. Spec line 103 says "the next comment's Reply". Low impact. If finding 6's heading fallback is added, consider `near.push(next top's id)` for this case.

## Proposed type scale (measured: already coherent)

Measured inside the panel at 1440 [V]: 17/28/600 (heading), 15/22/400 (body), 15/22/500 (mention, "N replies"), 13/20/600 (name, Reply, Author label), 13/20/400 (time), 15/22/400 muted ("Comment deleted"). There are no fractional sizes and only three steps.

| Role | Size / line-height / weight | Where |
|---|---|---|
| Panel title | 17 / 28 / 600 (`text-h`) | "N Comments" |
| Body | 15 / 22 / 400 (`text-body`) | comment text, composer, "No comments yet", "Comment deleted" |
| Body emphasis | 15 / 22 / 500 | mentions, "N replies" |
| Meta | 13 / 20 / 400 (`text-cap`) | time |
| Meta strong / small control | 13 / 20 / 600 | name, Author, Reply, pills |
| Avatar letter | 15 / 600 at 40px, 13 at 32px, 13 at 24-28px | all avatars (finding 10: the composer uses 17) |

One small token drift [V]: the `text-body` token's line-height is 1.5 (22.5px; avatar letters measure 22.5px), while the panel overrides it to `leading-[22px]` everywhere. Either set `--text-body--line-height` to 22px app-wide (a separate task, it touches other pages) or accept the 0.5px difference. Recommended: accept it; it is DEFERRED, outside this brief.

## Proposed spacing and radius set

| Token | Values in use (measured or read) | Proposal |
|---|---|---|
| Panel padding | header 12/12/4/24, composer 12/24/8, list 8/24/16; phone 16 sides | keep (matches the mock to the pixel at 1440 [V]) |
| Column gap | 16 (top, 40px avatar), 12 (phone 32px, replies 24px) | keep; apply 12 to the top composer on a phone (finding 10) |
| Vertical rhythm | thread 8, reply row 6, body 2, actions 4 | keep |
| Radius | panel 16, popover 12, menu item 8, comment flash 10, pills full, dialog buttons 8 | keep 16/12/8/full; fold the one-off 10 into 12 (`rounded-[12px]`, the popover radius) |
| Control heights | pills 36 (40 on phone), Reply 32 (+44 area), "N replies" 36, dots 36/44, X 40/44, Log in 40 | Log in 40, 44 on phone (finding 11) |

## Checked and fine

- **Visual match to the mock at 1440:** the [V] bounding boxes, relative to the panel, are identical. Values are [x,y,w,h] relative to the panel:
  - header [1,1,839,56];
  - close [788,13,40,40];
  - composer avatar [25,69,40,40];
  - textarea [81,73,735,32];
  - thread avatar [25,132,40,40];
  - rail [44,176,25,*];
  - name and time 13/20;
  - Reply [69,*,60,32];
  - "N replies" [69,*,112,36].
  - Colours are also identical: time `rgb(63,90,69)`, name `rgb(18,44,22)`, toggle `rgb(18,54,31)`.
  - These positions are relative to the panel, so they do not show the difference in page scroll position (finding 4).
- **Layout:**
  - No horizontal overflow at 1920, 1440, 1100, 768, 390 or 360 (`scrollWidth === clientWidth`, no panel child wider than the panel) [V].
  - Unbroken 200-character strings and long URLs wrap inside the column [V].
  - A 48-character display name wraps under its avatar without pushing the time out [V].
- **Rule 9:** Built with gets `flex: 0 0 auto` while the panel is open at 1100 and above, and `0 1 auto` below 1100 [V].
- **Counts:**
  - header and opener after a reply post (15 to 16), a reply delete (16 to 15), a top delete with replies (15 to 14, placeholder kept), the reply deletes (14 to 13 to 12, placeholder removed) [V];
  - the server's `comment_count` and the list agreed (12) [V];
  - "1 reply" and "N replies" update [V].
- **Reply-to-reply prefill:** "@inspb " with the caret at 7. The reply box opens directly under the answered reply. Cancel returns focus to that Reply [V].
- **@ list combobox:**
  - `role=combobox`, `aria-expanded`, `aria-activedescendant` follows the arrows;
  - Enter picks and leaves "@inspc " with the caret after the space;
  - Escape closes it and keeps focus in the field;
  - no list for an unknown prefix;
  - the asker is left out [V].
- **Menu:** Enter opens it with focus on Delete; Escape closes it and returns focus to the dots. On hover devices the dots appear on keyboard focus (opacity 1) [V].
- **Dialog:**
  - focus starts on Cancel;
  - Escape cancels and returns focus to the dots;
  - Tab reaches Delete;
  - after a reply delete, focus goes to the neighbouring Reply;
  - after a top delete, to the next thread's Reply [V].
- **Visitor:**
  - "Log in to comment" goes to `/login?next=%2Fprojects%2Fgitui`;
  - Reply navigates there;
  - no API request is sent;
  - no dots shown [V].
- **Empty state:** heading "Comments", opener without a number, "No comments yet" [V] (`<scratch>/empty-1440.png`).
- **Load failure:** "Could not load the comments." (`role=alert`) with Retry; Retry loads the list [V]. A failed post keeps the text and shows the reason in `role=status` [V].
- **Deep link to a reply:** opens the panel, expands the thread, centres the reply (top 440 of 900), and focuses its Reply [V]. Close returns focus to the visible opener [V].
- **Opening:** opening focuses the heading [V].
- **Contrast on white:**
  - time and "Comment deleted" 7.61:1;
  - placeholder text 6.33:1;
  - field underline 4.64:1 (non-text, needs 3:1);
  - Author label `rgb(18,54,31)` on `rgb(218,226,203)` 9.99:1;
  - mentions 13.35:1 and set apart by underline, not colour alone [V].
- **Console:** no React, hydration or script errors from the app [V].
  - In my session the log holds only the mock's favicon 404, the 404 of finding 1 and the network errors of my routed 500s.
  - The shared log `.playwright-mcp/console-2026-12-17T07-31-35-067Z.log` also holds a 500 and a 422 on `/comments` at +132 s and +137 s (about 07:33:50Z). That is before my first request (signup at 07:37:46Z), so they come from the implementer's earlier session and I did not attribute them further [V].
- **Safe text:** the body is rendered through `splitMentions` as React text. There is no `dangerouslySetInnerHTML` in the new files [V] (read `comment-thread.tsx:114-128`).

Not checked:
- A numeric box-by-box diff against the mock at 1920, 1100, 768, 390 and 360. At those widths I checked overflow, layout, touch targets and screenshots by eye; the numeric diff was done at 1440 only.
- The owner's and admin's delete rights in the UI: I have no owner password. [D] from `_may_delete` and `can_delete`.
- The bell (Step 3, not built).
- A real phone's on-screen keyboard covering the reply box.
- Reduced-motion visuals beyond the code path. The flash animation runs regardless; it is a colour fade, not movement.

Test data: accounts `inspa`, `inspb` and `inspc` remain in `prostagram_test`, with no comments.
