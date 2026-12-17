# Comments step 3: notification bell inspection (2026-12-17)

Scope: only the new step 3 work.

- `frontend/src/components/account/notification-bell.tsx`, which is new.
- The bell's placement in `frontend/src/components/account/account-nav.tsx`.
- The `hashchange` path in `frontend/src/components/project/comments.tsx`.
- The new `Notification` type, `unread_notifications` and the two calls in `frontend/src/lib/api.ts`.

The comments panel itself is not re-audited (see `docs/reviews/2026-12-17-comments-step2-inspection.md`).

Method:

- Production build (`npm run build`, `next start -p 3000`), with the backend on `prostagram_test` (port 8000).
- The mock served on 8794.
- Playwright at 1920, 1440, 1280, 768, 390 and 360 wide, plus heights of 900, 844, 720 and 640.
- Measurements from `getBoundingClientRect` and `getComputedStyle`.
- ui-ux-pro-max `--domain ux` searches, cited per finding.

Tags: `[V]` measured or read, `[D]` derived from `[V]` facts, `[A]` assumed.

Test data written to `prostagram_test`, as the brief allows:

- Accounts `inspa` and `inspb`.
- Two top comments by `inspa` (gitui, tinyfetch).
- 25 replies and one @mention by `inspb`. In total `inspa` received 26 notifications, and they are now marked read.

Screenshots are in the session scratchpad and are temporary: `C:\Users\HP\AppData\Local\Temp\claude\390d087a021edb9c\b3208616-ebb7-463a-b05d-de381d1d4a22\scratchpad\shots\`. The files are:

- `closed-<w>.png`, `open-<w>.png`
- `kbd-open-1440.png`, `loading-1440.png`, `error-1440.png`, `empty-1440.png`, `error-390.png`
- `many-390-scrolled.png`, `many-1440-scrolled-max.png`
- `same-project-row-390.png`

## Summary

1. **BLOCKER:** The panel has no height limit. With the backend's 20 rows it is about 2115px tall. Rows below the fold cannot be reached: rows 8 to 20 on a phone, rows 11 to 20 at 1440x900.
2. **MAJOR:** The unread dot comes back on browser Back. Home showed "2 unread" again after the bell had been opened and everything marked read.
3. **MAJOR:** Following a bell row to the same project while comments are open wipes a half-typed comment. The panel is remounted with `key={seq}`.
4. **MAJOR (a spec question):** Opening marks every notification read, including ones never shown. 23 were unread, 20 rows were shown and all 23 were marked. This is what the approved spec says, so it is a risk in the spec, not an implementation bug.
5. **MINOR:** History glitches on the same page. Clicking the same row twice pushes a duplicate entry, so one Back does nothing. Back to the address without a hash leaves the comments panel open.

## Findings

### 1. [BLOCKER] The panel grows without limit and its lower rows cannot be reached

- **Where:** `notification-bell.tsx:100`, the `#notifications-panel` classes. There is no `max-height` and no `overflow`.
- **Evidence:**
  - [V] The backend returns up to `NOTIFICATIONS_SHOWN = 20` rows (`backend/app/projects/comments.py:31`).
  - [V] With 23 notifications the panel held 20 rows. Its computed style was `overflow-y: visible` and `max-height: none`.
  - [V] At 390x844 and 360x640 the panel's top was 60 and its bottom 2195; the last row's bottom was 2186.
  - [V] The panel is `position: fixed`. After `scrollTo(0, 600)` it stayed at top 60, and only 7 of 20 rows were inside the viewport (`many-390-scrolled.png`).
  - [V] At 1440x900 the panel is `absolute` inside a `position: sticky` header. Page height grew from about 900 to 2169.
  - [V] At maximum page scroll (`scrollY` 1268), the target row at index 18 still sat at top 1552 with a viewport of 900. Row 10 was the last visible one, and the page under the panel was empty green (`many-1440-scrolled-max.png`).
  - [V] Focusing the last row by keyboard leaves it at 1636 to 1740 at 1440 and 2082 to 2186 at 390, both off screen.
  - [D] The mock shows only 3 rows, so it never exposes this.
- **Guideline:** ui-ux-pro-max ux "Overflow Hidden" (Layout): "Test all content fits within containers. Good: overflow-auto with scroll."
- **Why it matters:** A person with more than about 7 notifications on a phone, or about 10 on a laptop, cannot open the older ones at all.
- **Fix:**
  - Keep the heading fixed and let the list scroll inside the panel. On the `ul`, set `max-height: min(480px, calc(100dvh - <panel top> - 16px - <heading block>))`, `overflow-y: auto` and `overscroll-behavior: contain`.
  - A simpler form is to put `max-height: calc(100dvh - 76px); overflow-y: auto` on the panel, where 76 is the phone top of 60 plus a 16px bottom margin.
  - The panel then no longer stretches the page at 1440 either.

### 2. [MAJOR] The unread dot comes back on browser Back

- **Where:** `notification-bell.tsx:26,30` (`cleared` is per-instance state). `AccountNav` is rendered by each page, not by a shared layout (`src/app/page.tsx:47`, `src/app/projects/[slug]/page.tsx:46`).
- **Evidence:** [V] One sequence at 1440, with a marker `window.__mark` that survived every step, so there was no reload:
  - Home showed "Notifications, 2 unread".
  - A card link took me to gitui.
  - Opening the bell sent GET then POST `/me/notifications/read`, and the label became "Notifications".
  - A row took me to tinyfetch, where the label read "Notifications".
  - Back went to gitui: "Notifications".
  - Back again went to home: **"Notifications, 2 unread"**. No RSC request was made for `/`, so the page was restored from the client cache.
- **Checked and fine in the same area:** [V] Following a Link (the logo) back to home fetched a fresh payload and showed "Notifications". A reload showed no dot.
- **Guideline:** ui-ux-pro-max ux "Back Button" (Navigation): "Users expect back to work predictably."
- **Why it matters:** The person has just read everything, presses Back, and the badge says they have 2 unread again.
- **Fix:** Keep the "read" fact outside the component instance, so a restored header cannot resurrect it. Two options:
  - A module-level store, read with `useSyncExternalStore`, that records the `unread` value that was cleared. A bell whose `unread` prop equals that recorded value shows 0. A different value means a fresh server count, which is shown.
  - Calling `router.refresh()` after the POST resolves. [A] I did not verify that this also evicts the pages kept by `cacheComponents`, so I would take the module store.

  The module store has a known edge case. [D] A genuinely new count that happens to equal the cleared value is shown as 0 until the next open. Keep that limit in a `shortcut:` comment.

### 3. [MAJOR] A same-project row wipes a comment being written

- **Where:** `comments.tsx`, `StoryOrComments`: `<CommentsPanel key={seq} />`. The `hashchange` handler increments `seq` on every followed link.
- **Evidence:** [V] At 1440 on gitui:
  - I followed a gitui row, and the comments panel opened.
  - I typed "half-written draft that should survive" into the composer `textarea`.
  - I opened the bell and followed another gitui row.
  - The `textarea` value was then `""`. Clicking the same row again also resets it.
- **Guideline:** no ui-ux-pro-max match for draft loss (the "form draft preserve data loss" search returned unrelated rows). This is my own reasoning.
- **Why it matters:** The person's unsent text disappears without a warning. This is data loss.
- **Fix:**
  - Do not remount the panel. Keep `CommentsPanel` mounted and add an effect keyed on `seq`. It sets `jump.current = linked`, rereads the list (`setAttempt(n => n + 1)`) and reveals the target, expanding its thread.
  - The composer and reply drafts then survive.
  - If a remount is kept, at minimum skip it when a draft is non-empty.

### 4. [MAJOR, spec question] Opening marks unseen notifications read

The implementation follows the approved spec here. Step 3 says "Opening marks everything read" (`docs/specs/2026-12-17-comments.md:120`). This finding is about the risk in that rule, not an implementer error. Changing it needs a backend contract change and Bek's decision.

- **Where:** `notification-bell.tsx:35-40` (GET, then `api.readNotifications()`), and `backend/app/projects/comments.py:215-221`. `mark_all_read` updates every unread row of the person.
- **Evidence:**
  - [V] With 23 unread, the label read "Notifications, 23 unread" and the dot read "23". The panel showed 20 rows. After the POST, `/auth/me` reported 0.
  - [D] So 3 notifications were marked read without being shown, and the panel offers no way to see them.
  - [D] A notification created between the GET and the POST is marked read unseen as well.
- **Why it matters:** Replies and mentions can be lost from the person's view silently.
- **Fix:** Mark only what was shown. Send the shown ids, or `up_to = items[0].created_at`, in `POST /me/notifications/read`. This is a backend contract change, so it needs a small step 1 follow-up.
- **Owner decision:** Should opening the bell mark only the rows it showed, leaving older unread ones counted? Recommended: yes, mark only the shown rows. With finding 1 fixed, the 20 rows become scrollable, so there is no need for a "see all" page now.

### 5. [MINOR] The same row twice pushes a duplicate history entry

- **Where:** `notification-bell.tsx:141-143`, which calls `history.pushState` on every click.
- **Evidence:** [V] I clicked the same gitui row twice, then closed comments with X. The first Back stayed on the same `#comment-ff83...` address with comments closed, so there was no visible change. Only the second Back moved.
- **Guideline:** ui-ux-pro-max ux "Back Button": "Preserve navigation history properly."
- **Why it matters:** Back looks broken once.
- **Fix:** When `location.hash === "#comment-" + id`, skip `pushState` and still dispatch the `hashchange`.

### 6. [MINOR] Back to the address without a hash leaves comments open

- **Where:** `comments.tsx`, the `follow` handler (`if (!id) return;`). `hashed` never re-reads, because `noSubscribe` never subscribes.
- **Evidence:**
  - [V] I followed a gitui row from `/projects/gitui`, then pressed Back to `/projects/gitui`. The comments panel stayed open with the Reply button of the old target focused.
  - [V] A fresh load of the same address shows it closed (the "fwd 1" step of the same run).
- **Why it matters:** One address shows two different pages depending on how the person got there.
- **Fix:** In `follow`, when the hash no longer names a comment and nothing was pressed (`chosen === null`), reset with `setLink(l => ({ id: "", seq: l.seq + 1 }))` so the story shows again.
- **Owner decision:** Should Back from a bell link close the comments it opened? Recommended: yes.

### 7. [MINOR] The phone panel's 60px top does not follow the header

- **Where:** `notification-bell.tsx:100`, `max-sm:top-[60px]`.
- **Evidence:**
  - [V] At 390, the bell's bottom edge is at 46 on `/projects/gitui` and `/settings/profile`, where the header is 52px tall. It is at 54 on `/` and `/u/<name>`, where the bell sits at y=14.
  - [D] The gap between the bell and the panel is therefore 14px on project pages and 6px on home and profile.
  - [V] On desktop the gap is 8px (`top-[calc(100%+8px)]`).
- **Why it matters:** The space between the bell and its panel changes from page to page.
- **Fix:** Derive the phone top from the bell rather than a constant. For example, keep the panel absolute on phones with `top: calc(100% + 8px)`, and set its horizontal sides against the viewport through a fixed-width wrapper. Another way is to set a `--header-bottom` variable per header.

### 8. [MINOR] Escape needs the focus inside the bell box

- **Where:** `notification-bell.tsx:65-69`, an `onKeyDown` on the wrapper `div`.
- **Evidence:**
  - [V] In Chromium, Escape works after keyboard or mouse open. Focus returns to the bell (`escape.focusOnBell: true`).
  - [V] I could not reproduce the focus-on-`body` case in Chromium. Calling `blur()` while the panel was loading closed the panel, but through `onBlur` (`relatedTarget` null), not through Escape. That test was inconclusive.
  - [A] Safari does not focus a `button` on click, so the focus stays on `body`. If that holds, then during loading, error or empty states there is no row to focus, Escape never reaches the wrapper, and the panel stays open. Not tested in Safari.
  - [V] The mock listens on `document` (`mock.js` "keydown").
- **Guideline:** ui-ux-pro-max quick reference, Accessibility, "Keyboard nav".
- **Fix:** While open, add a `keydown` listener on `document` in the same effect as the `mousedown` one.

### 9. [MINOR] A failed mark-read is invisible

- **Where:** `notification-bell.tsx:39-40`: `setCleared(true)` runs before the POST, and its error is swallowed.
- **Evidence:** [D] If the POST fails, the dot is gone for this page view, but the next load shows the full count again. The rows also keep their unread dots on the next open.
- **Fix:** Set `cleared` only when the POST resolves (`.then(() => setCleared(true))`). Accept the small delay.

### 10. [MINOR] Three elements share one name

- **Where:**
  - `notification-bell.tsx:79`: the button is labelled "Notifications".
  - `notification-bell.tsx:96-97`: the region has `aria-label="Notifications"`.
  - `notification-bell.tsx:102`: the `h2` reads "Notifications".
- **Evidence:** [V] Measured in the accessible names. The region label repeats the visible heading.
- **Fix:** Replace `aria-label` with `aria-labelledby` pointing to an `id` on the `h2`, so that one source names it.

### 11. [MINOR] The exported type `Notification` shadows the DOM global

- **Where:** `frontend/src/lib/api.ts`, `export type Notification`, which is imported in `notification-bell.tsx:9`.
- **Evidence:** [V] `Notification` is a browser global (the Web Notifications API). Importing the type hides it in that module.
- **Fix:** Rename it to `BellRow` or `NotificationItem`.

### 12. [MINOR] The badge is a one-off 12px size that does not scale up at the wide breakpoint

- **Where:** `notification-bell.tsx:88`, `text-[12px]`.
- **Evidence:**
  - [V] The app's type scale has cap 13px and body 15px (`globals.css:115-117`). At `wide` "every role moves one step up" (`globals.css:81`).
  - [V] The only other raw size in the app is `text-[11px]` in `fill-chips.tsx:3`.
  - [V] At 1920 the bell grows to 44px, but the badge stays 12px and 18px tall.
  - [D] `shown()` uses `Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })`, lower-cased (`card-actions.tsx:33-35`). It prints "1.2k" for 1200 and "150" for 150, so the badge widens over the bell's left half.
  - The mock also uses 12px. That does not prove it right.
- **Guideline:** ui-ux-pro-max ux "Compact Label Overflow": "Bound only unpredictable values."
- **Fix:** Keep 12px as a named token (`--fs-badge`) if the owner wants it. Cap the shown value at "99+".
- **Owner decision:** Should the count stop at 99+? Recommended: yes.

### 13. [MINOR] A null answer leaves the panel stuck on "Loading..."

- **Where:** `notification-bell.tsx:35-45`. The success handler destructures `({ items })` before the `live` check. The error handler is the second argument of the same `.then`.
- **Evidence:**
  - [V] In one run my test route answered GET `/me/notifications` with 200 and an empty body. The console showed `TypeError: Cannot destructure property 'items' of 'object null' as it is null` at `k.notifications.then`. The panel never left "Loading..." (`waitForSelector('#notifications-panel li')` timed out after 30s), and no Retry appeared.
  - [V] `request()` returns `null` for any body that does not parse as JSON (`api.ts:286`, `.catch(() => null)`).
  - [D] An exception thrown inside a `.then` success handler skips the error handler of that `.then`. The rejection goes unhandled and the state stays "loading".
  - [D] In production this only happens on a 2xx with a non-JSON body, such as a proxy or HTML page. That makes it rare.
- **Fix:** Inside the handler, use `(data) => { if (!live) return; if (!data) return setLoad({ status: "error" }); ... }`. Or write the effect as one `async` function with `try/catch` around the `await`, so any throw reaches the error state.

## Proposed values

The type and spacing of the bell already follow the app scale, except the badge (finding 12).

| Role | Size / line-height / weight (base; wide) | Where |
|---|---|---|
| Panel title | 17 / 28 / 600; 21 / 28 / 600 | `h2` (measured, matches mock) |
| Row text | 15 / 20 / 400 (16 on phone); 17 / 20 / 400 | row `div` (measured) |
| Time | 13 / 20 / 400; 15 / 20 / 400 | `time` (measured) |
| Badge | 12 / 18 / 700 as token `--fs-badge` | dot (finding 12) |

| Spacing or radius | Value | Status |
|---|---|---|
| Panel offset under bell | 8px (desktop); same 8px on phone | phone varies 6 to 14 (finding 7) |
| Panel side inset on phone | 16px | measured 16 / 16 at 390 and 360, fine |
| Panel radius / padding | 12px / 8px | matches mock |
| Row radius / padding / gap | 8px / 10px 8px / 10px | matches mock |
| List max height | `calc(100dvh - 76px)` with internal scroll | missing (finding 1) |

## Checked and fine

- **Box by box against the mock.** [V] At 1920, 1440, 1280, 768, 390 and 360, these match the mock to 0.1px:
  - panel x, y and width (380, or the viewport minus 32);
  - `h2` box and type (17/28/600, and 21px at 1920);
  - row x and width;
  - avatar (40x40 in both);
  - `q` and `time` boxes;
  - bell box (40, and 44 at 1920);
  - dot offset (top 3, right 1, 18x18).
- **Header rhythm.** [V] The gaps from Add project to bell and from bell to avatar are both 12px. The bell is placed between Add project and the avatar on every page. On `/u/<own name>` the menu is hidden and the bell is last. No other control or menu entry duplicates the bell; `rg "otification"` hits only the three scoped files.
- **Unread dot and label.** [V] The label reads "Notifications, 5 unread" and later "23 unread", and the dot text matches. Unread rows carry an 8px primary dot plus sr-only "Unread". Read rows have neither.
- **Open marks read.** [V] Opening sends GET, then POST `/me/notifications/read`. The label becomes "Notifications", and after a reload there is no dot. Back is the exception (finding 2).
- **Loading, error and empty states.**
  - Loading: [V] the panel shows "Loading..." in a `role=status`, and the label keeps the count.
  - Error: [V] "Could not load notifications." in a `role=alert`, plus Retry. The count is kept and nothing is marked read.
  - Empty: [V] "No notifications yet", and the label becomes "Notifications".
- **Keyboard.**
  - [V] Keyboard open focuses the first row, with a `:focus-visible` outline in the primary colour.
  - [V] Tab goes through the rows. Tabbing past the last one closes the panel and moves on to the account menu.
  - [V] Escape closes and returns focus to the bell.
  - [V] Mouse open also moves focus to the first row, after the list loads (about 1s locally).
  - [V] An outside click closes the panel.
  - [V] A click on the panel heading keeps it open.
  - [V] A second bell click closes it, with focus left on the bell.
- **Touch.** [V] The bell is 40px with a `::after` inset of -2px, giving 44px. On a phone, Retry is 36px plus a `.tap` inset of -4.5px, giving 45px. Rows are at least 84px tall.
- **Phone panel.** [V] It is `position: fixed` with 16px sides at 390 and 360. At 390 and 360 `scrollWidth` equals `clientWidth` (375/375 and 345/345), so there is no sideways scroll, with or without the panel open.
- **Row to another project.** [V] Client navigation goes to `/projects/tinyfetch#comment-...`. The comments panel opens, the target is in the viewport and its Reply button has focus. There is no full reload.
- **Row to the same project, comments closed.**
  - [V] No reload. The panel opens, the collapsed thread of 23 replies expands, and the target's Reply button gets focus.
  - [V] The target scrolls into view, but late. At 1440, sampled every 500ms after the click, `scrollY` stayed 0 for about 1.5s, then reached 2376 to 2387, with the target top at 440. At 390, after 2.5s, the target top was 442.
  - [V] The screenshot `same-project-row-1440.png`, taken at 2.5s, is a blank viewport and is not evidence.
  - [D] The delay is the comments re-read plus a smooth scroll. It is an observation, not a finding.
- **Row to the same project, comments open.** [V] The panel re-opens at the new target with focus on its Reply button, but the draft is lost (finding 3).
- **Back and Forward between comment hashes on one page.**
  - [V] There was no reload (`window.__mark` survived each step).
  - [V] At each step the comments panel was open with the right target's Reply button focused.
  - [U] Whether the target was scrolled into view after each history step is unknown: it was sampled at 1.2 to 1.5s, before the reveal delay above had passed, and it read `inView: false`. The cheapest check is to sample 3s after each Back.
  - The exceptions are findings 5 and 6.
- **Contrast.** [V] Computed WCAG ratios:

  | Text | On white | On the hover background (#dae2cb) |
  |---|---|---|
  | Muted text (63,90,69) | 7.61 | 5.70 |
  | Row text (42,66,50) | 10.92 | 8.17 |

  [V] Badge text on the badge: 11.86. [V] The unread dot on white: 13.35.
- **Console.**
  - [V] In the last listener-instrumented run (390 and 360 flows, then the error state), the only error was the intentional 500.
  - [V] Earlier in the session there was one `TypeError`, caused by a route of mine that sent an empty body. It exposes finding 13.

DEFERRED (outside this scope, seen in passing): after Forward to `/projects/tinyfetch#comment-...`, focus landed on the comments heading, not on the target's Reply button. That is comments-panel behaviour on history restore.
