# Part C inspection: changing the username

Date: 2026-11-30. Inspector: app-inspector (read-only). Scope: only the uncommitted Part C work
(`git diff HEAD` of backend `accounts/{models,schemas,service}.py`, `projects/service.py`,
`alembic/versions/0009_usernames.py`, `tests/test_username_change.py`; frontend
`edit-profile-form.tsx`, `settings/profile/page.tsx`, `u/[username]/page.tsx`, `back-link.tsx`,
`lib/api.ts`). Part B and older work and the findings in `docs/reviews/2026-11-29-*.md` are not
repeated. Settled and not reported: the in-page forward (HTTP 200 + meta refresh) instead of a 307.

Environment: frontend production build at http://localhost:3000, backend on the TEST database at
http://127.0.0.1:8000, logged in as @jasurbek (cookie from the brief). Browser: Playwright
(Chromium). Screenshots of my own runs are in the session scratchpad (paths at the end).

Tags: `[V]` measured or read, `[D]` derived from `[V]` facts, `[A]` assumed.

## Summary

1. A second open Edit profile tab (or another device) silently renames the account back to the old
   name on its next Save, and says "Profile saved.".
2. The new Back rule skips an old profile address on every page, so Back on a project page jumps
   past the profile the reader came from and lands on the feed.
3. Deploy window: the API now requires `username`, so a Part B page still open in a browser fails
   every Save once the backend is deployed. With the frontend first, a rename is silently ignored.
4. Pressing Enter in the Username box and getting "This username is taken" gives a screen reader
   user nothing: focus does not move and the message is not a live region.
5. If old and new backend code ever run side by side, `on_conflict_do_nothing` can leave a renamed
   account without its old name held, and that old address then belongs to someone else.

## Findings

### 1. [MAJOR] A stale Edit profile tab silently reverts a rename

- Page and element: Edit profile, Save; `PUT /api/v1/auth/me/profile`.
- What is wrong:
  - [V] Steps run: tab B opened `/settings/profile` while the name was `jasurbek` (Username box
    value `jasurbek`). Tab A then renamed to `jb-test1` and landed on `/u/jb-test1`. Tab B pressed
    Save without touching anything. Tab B went to `/u/jasurbek?saved=1`, and afterwards
    `curl http://127.0.0.1:8000/api/v1/users/jb-test1` answered `"username":"jasurbek"`: the
    rename was undone.
  - [D] Cause: the form always sends `username` (`edit-profile-form.tsx:46`, spec Backend 1 "The
    form always sends it"), `update_profile` treats any difference from the stored name as a rename
    (`backend/app/accounts/service.py:93-94`), and taking back one's own old name is allowed
    without a new row (`service.py:111-115`). So "the name this form was loaded with" is
    indistinguishable from "I want this name".
  - [D] Tab A is also left showing `/u/jb-test1` as the owner, and its sessionStorage marks
    `/u/jasurbek` as an old address although it is live again (feeds into finding 2).
  - [D] The other fields have the same last-write-wins behaviour (Part B design: the whole form is
    sent), but for them the loss is visible on the page. A reverted username moves the public
    address back, and links shared in the meantime at the new name now forward to the old one.
- Why it matters: a person who renamed on their phone and later saves a bio on a laptop tab loses
  their new address without any message.
- Fix (recommended): send the name the form started from, e.g. `username_was: me.username`, next
  to `username`. Server: rename only when `username != username_was`; if
  `user.username != username_was`, answer 409 `profile_changed` "Your profile changed in another
  window. Reload to see it." and save nothing. Cheaper alternative: the client sends `username`
  only when it differs from `me.username` (make it optional on the server, `None` = keep). That
  stops the silent revert from an untouched box but not a deliberate edit in a stale tab; the
  first option covers both. Add a test: stale form with the old name after a rename keeps the new
  name.

### 2. [MAJOR] The new Back rule skips the profile the reader came from on project pages

- Page and element: the page Back link (`frontend/src/components/project/back-link.tsx:55-57`),
  any page that shows it after a rename in that tab.
- What is wrong:
  - [V] Steps run in one tab: `/` -> `/u/jb-test1` (then the current name) -> click a project card
    -> `/projects/gpt-researcher` -> open `/settings/profile` -> rename to `jasurbek` -> land on
    `/u/jasurbek?saved=1`. History then held `/ (7)`, `/u/jb-test1 (8)`,
    `/projects/gpt-researcher (9)`, `/u/jasurbek (10)`. Browser Back to the project (index 9),
    then the page's Back link: it went to index 7, the feed `/`. The reader came to the project
    from the profile; Back skipped it.
  - [D] Cause: `readingEntryBefore` skips every entry whose path is in the remembered old-address
    list, whatever page is on screen (`back-link.tsx:57`). The skip is only right when the page on
    screen is the profile that old address forwards to; from any other page, landing on the old
    entry forwards once to the right profile, which is the expected result.
  - [V] The list also outlives its meaning: this tab's list read
    `["/u/jasur-new","/u/jb-test1"]`, and after the stale-tab revert in finding 1 it still held
    `/u/jasurbek` while that address was the live profile. A name taken back in another tab is
    never removed from this tab's list, so Back skips a live profile.
- Guideline: ui-ux-pro-max ux "Back Button" (Navigation, severity High): "Users expect back to
  work predictably ... Preserve navigation history properly".
- Why it matters: the fix for one wasted Back step after a rename makes Back go to the wrong page
  for the rest of the tab's life.
- Fix (recommended): store pairs, not bare paths: `{ from: "/u/old", to: "/u/new" }` (update every
  pair whose `to` is the renamed-from path, so A -> B -> C maps A and B to C). In
  `readingEntryBefore` skip an entry only when it is a `from` whose `to` equals
  `window.location.pathname`. Then Back on the new profile still passes over the forward, and Back
  on any other page lands where the reader came from.

### 3. [MINOR] Deploy window: the Save contract changes in both directions

- Page and element: `PUT /api/v1/auth/me/profile`, `ProfileEdit`.
- What is wrong:
  - [V] `username: Username` is required (`backend/app/accounts/schemas.py:106`), and a test pins
    that a form without it gets 422 (`backend/tests/test_username_change.py:291-297`).
  - [D] Backend first: a Part B Edit profile page still open in a browser (or a cached Part B
    bundle) sends no `username` and gets 422 on every Save until it reloads the new frontend.
  - [V] `ProfileEdit` sets no `model_config` (`schemas.py:102-117`), so Pydantic's default ignores
    unknown fields. [D] Frontend first: the new form sends `username` to the Part B backend, which
    ignores it; the form then goes to `/u/<old name>?saved=1` with "Profile saved."
    (`edit-profile-form.tsx:131-133` uses the server's returned name), so a rename silently does
    not happen.
  - [D] The spec's deploy-window section (spec lines 29-31) covers only the database side.
- Why it matters: for the minutes between the two deploys, either every profile save fails or a
  rename claims success and does nothing.
- Fix (recommended): deploy in the order migration -> backend -> frontend, and for this one release
  make `username` optional on the server (`Username | None = None`, `None` = keep the name); drop
  the `test_the_username_must_be_sent` test or turn it into "a form without username keeps the
  name". Then old pages keep working and the new form never meets the old backend.

### 4. [MINOR] Enter in the Username box: "taken" is not announced

- Page and element: Edit profile, Username box, server answer `username_taken`.
- What is wrong:
  - [V] Steps run: typed `dilnoza` in Username, focus in the box, pressed Enter. The message "This
    username is taken" appeared; `document.activeElement` was `username` before and after; a
    `focus` listener on the box fired 0 times; the message `<p>` has no `role` and no
    `aria-live`.
  - [V] The field opts out of announcing (`edit-profile-form.tsx:187`, `announce={false}`) and
    relies on focus moving (`focusFirst`, `frontend/src/components/account/auth-forms.tsx:36-40`,
    a plain `.focus()`).
  - [D] Focusing an element that already has focus fires no focus event, so a screen reader does
    not re-read the field, and the new `aria-describedby` target is not announced. The 409 path
    is the one most likely to be hit from inside the box (type a name, press Enter).
  - [D] The same pattern exists for Name on this page and on sign-up; it is reported here only for
    the new Username path.
- Guideline: ui-ux-pro-max ux "Focusable Error Summary" (Forms / Accessibility, severity High):
  failed validation "must be easy to find by keyboard and screen reader users". No closer database
  match for "error appears on the already-focused field"; the rest is my reasoning.
- Why it matters: a blind user presses Enter, hears nothing, and does not know the save failed.
- Fix (recommended): in the 409 branch (`edit-profile-form.tsx:139-145`), when
  `document.activeElement` is already the target, blur and refocus it
  (`el.blur(); el.focus();`), or render the message with `role="alert"` only for answers that come
  back from the server. One shared change in `focusFirst` fixes Name and sign-up too.

### 5. [MINOR] `on_conflict_do_nothing` can hide a row owned by another account

- Page and element: `backend/app/accounts/service.py:105-110` (the deploy-window insert of the
  current name).
- What is wrong:
  - [V] The insert of `(old_name, me)` ignores any conflict, including a row for that name owned
    by a different account.
  - [D] That state needs an account currently named X with the X row owned by someone else. The
    new code cannot produce it. Old code running after the migration can: a Part B sign-up only
    checks `uq_users_username`, so if old and new backends serve at the same time (rolling deploy,
    or a rollback of the code without a migration downgrade), an account can sign up with a name
    another account held in the past.
  - [A] Whether the host does rolling deploys or rollbacks is not known; if it never does, this is
    latent.
  - [D] Result if it happens: the newcomer renames, their old name stays owned by the first account,
    and `/u/<that name>` then forwards to the first account's profile, not to the renamer's.
- Why it matters: a mixed deploy can make one person's old links open someone else's profile.
- Fix (recommended): after the insert, read the row's owner
  (`select(Username.user_id).where(Username.name == old_name)`) and, if it is not `me`, log it and
  refuse the rename with 409 rather than continue. Also state in the spec: never run Part B code
  against a 0009 database except during the planned window.

### 6. [MINOR] The forward drops the query string

- Page and element: `/u/<old name>`, `frontend/src/app/u/[username]/page.tsx:44`.
- What is wrong:
  - [V] `redirect(\`/u/${profile.user.username}\`)` builds the target from the name only.
  - [D] Any query on the old address is lost: `?github=<code>` (the Connect GitHub return,
    `page.tsx:47-51`) and `?saved=1`. Example: the owner starts Connect GitHub (return path built
    with the then-current name, `page.tsx:52`), renames in another tab before finishing, and the
    GitHub result notice is never shown.
- Why it matters: rare, but the result of an action the person took disappears without a word.
- Fix (recommended): carry the query over:
  `redirect(\`/u/${profile.user.username}${qs ? \`?${qs}\` : ""}\`)` with `qs` built from
  `await searchParams` (strings only; the target path stays the server's regex-bound name, so this
  adds no open-redirect risk).

### 7. [MINOR] Interim three-card grid leaves a 90-128px hole under "Name and username"

- Page and element: Edit profile, card grid (`edit-profile-form.tsx:171`).
- What is wrong:
  - [V] Measured card boxes (x, y, w, h): at 1440 "Name and username" 48,172,656,275 (bottom 447),
    "About you" 720,172,656,370 (bottom 542), "Details" starts at y=557: 110px of empty page under
    the first card. At 1280: bottom 467, Details at 557 (90px). At 1920: bottom 497, Details at
    625 (128px).
  - [D] The grid now has rows, so row 1 is as tall as "About you". This is the cost of the
    row-aligned grid recommended in design-inspection 2026-11-29 #8, but with three cards the cost
    is 90-128px, not the 19-37px estimated there, and the empty quarter at the bottom right makes
    it worse. The design target draws the same hole (`edit-part-c-1440.png`), so the build matches
    the mockup; the mockup is the problem.
- Guideline: no ui-ux-pro-max database match searched for this specific layout; my judgment.
- Why it matters: a card with a large gap under it reads as something missing.
- Fix: none needed if Part D (photo and banner card, back to 2 x 2) ships soon.
- Owner decision: keep the interim hole until Part D? Recommended: yes; if Part D is more than a
  release away, stack "Name and username" and "Details" in the left column
  (`flex flex-col gap-gc`) for now.

## Noted, not findings

- Rename hoarding. One account can hold any number of names by renaming often (spec "Risk").
  Owner decision: add a limit? Recommended: yes, a cheap one, e.g. at most 5 held names per account
  or one rename per 30 days, answered with 429 and a plain message.
- The forward is public and permanent: anyone who opens an old address learns the account's new
  name. This follows Bek's rule (old address forwards, never reusable) and is not reported as a
  defect; it means a person cannot rename away from a name they no longer want linked to them.

## Proposed type scale and spacing/radius set

No new sizes, spacings or radii: Part C reuses the Part B field kit. The tables in
`docs/reviews/2026-11-29-part-b-build-inspection.md` ("Proposed type scale", "Proposed spacing /
radius set") stand. The only new text role:

| Role | Size / line-height | Weight | Colour | Measured |
|------|--------------------|--------|--------|----------|
| Field hint (username address) | 13px / 20px | 400, name in 500 | rgb(91, 90, 116) | [V] computed style of `#username-hint` at 1440 |

| Element | Value | Measured |
|---------|-------|----------|
| Username box | 44px tall | [V] 294x44 at 390, 828x44 at 1920 |
| Card gap (grid) | `gap-gc` (16px; 24px from 1700px) | [V] 1440: 720-704=16; 1920: 965-941=24 |

## Checked and fine

- Taking someone else's name: refused now (`uq_users_username`) and in the past (`pk_usernames`)
  for rename, sign-up and GitHub candidates [V] code `service.py:31-36,73,116-126,253-260`; live
  [V] rename to `Dilnoza ` answered 409 and showed "This username is taken" under the box with
  focus on it.
- Two renames to one name at once: the primary key decides; covered by
  `test_two_renames_to_one_name_at_once_give_it_to_one` (`test_username_change.py:177-191`) [V]
  read. Same account, two renames at once: both names end up held by that account, no corruption
  [D].
- Case: names are trimmed and lowercased by the schema (`schemas.py:27-28,83`), the old-name
  lookup lowercases (`projects/service.py:324`), the form lowercases before sending
  (`edit-profile-form.tsx:46`) [V].
- Reserved words: refused by the schema and by the form (`admin` -> "This username is taken",
  matching sign-up) [V] live.
- Bad shapes: `-ab` -> "Use 3-30 letters, digits or hyphens, with no hyphen at the start or end";
  empty -> "Choose a username"; messages re-check as you type [V] live.
- Open redirect: the forward target is `/u/` + the server's current username, which matches
  `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$` [V] `page.tsx:44`, `catalog.py:190`.
- Loops: A -> B -> A ends at a direct hit because the current-name lookup runs first
  (`projects/service.py:325-329`) [V]; live: after `jasurbek -> jb-test1 -> jasurbek`,
  `/api/v1/users/jb-test1` and `/api/v1/users/jasur-new` both answer with `jasurbek` [V].
- The forward on the wire: `curl -D - http://localhost:3000/u/jasurbek` (while the name was
  `jb-test1`) answered 200, `Cache-Control: private, no-cache, no-store`, and
  `<meta id="__next-page-redirect" http-equiv="refresh" content="1;url=/u/jb-test1"/>` [V]. Never
  cached, as the spec intends. In the browser the forward replaces the history entry (going
  Forward onto an old entry turned it into `/u/jb-test1`, no extra entry) [V].
- After Save: lands on `/u/<new>` with "Profile saved.", title `Jasurbek (@jb-test1) - Prostagram`
  [V] live; the Back link right after the rename skips the old address (went to `/`, the entry
  before the old profile) [V].
- Deploy-window rows: an account without a row gets one for its current name on its first rename
  (`service.py:105-110`), and a name held now by a row-less account is refused through
  `uq_users_username` [V] code and tests `test_username_change.py:162,258`.
- Migration 0009: creates the table with `pk_usernames`, the FK with CASCADE and the index, and
  copies every current name with its `created_at` [V] read. Downgrade drops the held names
  irreversibly (upgrading again holds only current names) [D]; acceptable for a downgrade.
- Hint: follows the typed name, lowercased, "..." when empty, host from the request
  (`settings/profile/page.tsx:36`) [V] live (`localhost:3000/u/dilnoza` while typing).
- Screen reader wiring: valid -> `aria-describedby="username-hint"`; invalid ->
  `aria-invalid="true"`, `aria-describedby="username-message"` [V] live. The hint is not a live
  region, so typing does not chatter [V].
- Keyboard order: Back, Name, Username, Headline, Bio, Open to work, Company, Location, Email,
  Save changes; matches visual order and the `FIELDS` focus order (`edit-profile-form.tsx:25`) [V].
- Username box attributes: `autocomplete="off"`, `autocapitalize="none"`, `spellcheck=false`,
  `maxlength=30` [V]. The design says `autocomplete="username"`; `off` is defensible here (a
  password manager would offer the login, which is an email) and is not reported.
- No sideways scroll: scrollWidth equals clientWidth at 390 (375/375), 1280 (1265/1265), 1440
  (1425) and 1920 (1905/1905) [V].
- Visual match with `edit-part-c-1440.png`: same three cards, same positions; the only difference
  is the host string (`localhost:3000` vs the mockup's production host), so the hint is one line
  here and two in the mockup [V] screenshots.

## Housekeeping

- Test DB state: @jasurbek's current username is `jasurbek` again [V]
  (`curl .../users/jasurbek` -> `"username":"jasurbek"`). The `usernames` table now also holds
  `jb-test1` for @jasurbek (from this inspection); `jasur-new` was already held before I started
  (it was in the tab's sessionStorage list from an earlier run). Removing them needs a DB write,
  which I did not do.
- My screenshots: `C:/Users/HP/AppData/Local/Temp/claude/390d087a021edb9c/b3208616-ebb7-463a-b05d-de381d1d4a22/scratchpad/edit-1440.png`,
  `.../scratchpad/edit-taken-1440.png`, `.../scratchpad/edit-1280.png`,
  `.../scratchpad/edit-1920.png`, `.../scratchpad/edit-390.png` (same scratchpad folder).
- Playwright console logs went to `.playwright-mcp/`, which is gitignored (`.gitignore:18`) [V].

## Counts

BLOCKER 0, MAJOR 2, MINOR 5.
