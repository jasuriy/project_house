# Profile details: inspection of the changes after Bek's answers (2026-11-29)

Scope: only the new work in `docs/design/profile-details/`:
(1) the banner going from 8:1 to 12:1 (`profile.html .banner`, `edit.html .banner-frame`, hint "2400 x 200");
(2) the "Fill empty fields from GitHub" button on `edit.html#github`, hidden by `body.dirty`;
(3) the new states `edit.html#github-filled` and `#github-none`, and the rules in design-notes.md
"Bek's answers (2026-11-29)", answer 3 (lines 134-144).
Not re-checked, as instructed: font scale, sideways scroll at 1440/1920, script errors, the 2 x 2 grid,
the field kit, earlier inspector findings, header copy at 390. The accepted 907 px first-row overrun is not repeated.

Method: I read the source, measured in Playwright (Chromium) against http://127.0.0.1:8765, and read
the screenshots in the folder. The ui-ux-pro-max `ux` domain was searched for: success feedback,
live region status, auto save, touch target size, disabled/hidden controls. Matching results are
cited per finding. There was no database entry for prefill from a linked account, for banner aspect
ratios, or for status icons, so those parts are my own judgment and are labelled as such.
Evidence screenshot I took: `.playwright-mcp/answers-edit-empty-banner-390.png` (gitignored folder).

Tags: `[V]` measured or read, `[D]` derived from `[V]` facts, `[A]` assumed (what breaks if wrong is stated).

## Summary

1. The fill ticks Open to work for someone who unticked it on purpose, and the fill saves at once, so a public badge they turned off goes live again.
2. The button is shown mostly to people GitHub cannot help, and under the written rules it comes back on every visit, even right after "GitHub had nothing to add". The mockup hides it there only because of its state name.
3. `#github-filled` saves at once on a page where every other change waits for Save. The notice never says "saved", and Save changes stays enabled.
4. With 12:1, the empty banner upload frame is 19 px tall at 390 and its text is clipped. It is 36 px at 1100.
5. The GitHub round trip is not needed to read these fields (public API, verified). It is the cause of the hide-on-typing rule, the save-at-once exception and the lost Back target.

## Findings

### 1. [BLOCKER] Fill re-ticks Open to work for someone who unticked it on purpose, and publishes it

- Page/element: `edit.html`, the "Fill empty fields from GitHub" rule. The same rule runs at GitHub sign-up and at Connect.
- What is wrong:
  - [V] Answer 3 (design-notes.md:140-141): the server writes "Open to work only if unticked and GitHub says hireable". The fill "saves at once" (design-notes.md:143).
  - [V] The same answer (design-notes.md:138-139) already knows that an unticked box can be a deliberate choice: "someone who unticked it on purpose is not shown the button forever". That clause only stops the button from showing. It does not stop the fill from ticking the box.
  - [D] Case: a person ticked Open to work, found a job, and unticked it. Their GitHub `hireable` is still true, which is common because GitHub's flag is rarely updated [A: if most people keep GitHub's flag current, this happens less often, but the overwrite is still possible]. They press Fill to get a missing location. The server ticks Open to work and saves. The "Open to work" badge shows next to their name (`check__hint`, edit.html:140) without them choosing it.
  - [D] An unticked box is a value, not an empty field. The button label says "empty fields" (edit.html:96), so the person has no reason to expect a setting to change.
  - [V] Answer 3, last bullet (design-notes.md:144): "The same hireable rule applies at GitHub sign-up and Connect." Connect on an existing account that unticked the box has the same overwrite, and there is no notice naming it.
- Why it matters: a public "I am looking for work" claim is set against the person's last explicit choice, and it is visible to their employer.
- Fix: store Open to work as three states (`null` = never chosen, `true`, `false`) and fill it from `hireable` only when it is `null`, i.e. at sign-up or the first Connect. Never change it from the Fill button. If Bek wants the button to touch it anyway, it must not save: see finding 5.
- Owner decision: Should GitHub's "hireable" ever change an Open to work box that the person has already set? Recommended: no. Fill it only when it was never set (null).
- Guideline: own judgment (no database entry for prefill from a linked account).

### 2. [MAJOR] The button mostly shows to people GitHub cannot help, and the rules bring it back after "nothing to add"

- Page/element: `edit.html#github` button, and the visibility rule.
- What is wrong:
  - [V] Profile-page answer 2 (`docs/design/profile-page/design-notes.md:147-148`): at GitHub sign-up and at Connect, empty bio, company and location are already filled from GitHub.
  - [D] So a connected account that still has an empty bio, company or location is, in most cases, one where GitHub had nothing for that field at sign-up or Connect, or where the person cleared it here on purpose. For the first group, the most likely result of pressing the button is `#github-none`. For the second group, the button invites them to bring back what they removed. It only helps when the person has added data to GitHub since Connect.
  - [V] The rule (design-notes.md:136-137) is: connected, and bio, company or location empty, and no unsaved changes. After `#github-none` all three conditions are still true (the mockup clears bio, company and location in that state, edit.html:215). So the rule shows the button again, under the notice that says GitHub had nothing, and on every later visit.
  - [V] The mockup does not show this. The button is hidden in `#github-none` and `#github-filled` only because the CSS shows it for `[data-state="github"]` alone (edit.html:73-74). Measured: `display: none` in both states at 1440. The mockup and the written rule disagree.
  - [D] The same thing happens after a partial fill. If GitHub has a bio but no location, `#github-filled` comes back with location still empty. The rule shows the button again, and pressing it leads to `#github-none`.
  - [D] This is the "shown forever" problem that answer 3 avoids for Open to work, now on the three text fields. A person who leaves location empty for privacy sees the button for good.
- Why it matters: a button that usually answers "nothing to add", and keeps coming back after saying so, reads as broken.
- Fix: show the button only when the server knows GitHub currently has a value for at least one field that is empty here.
  - The server can read this without the person leaving the page. [V] `curl https://api.github.com/user/583231` (by numeric id, no token) returns `bio`, `company`, `location` and `hireable`.
  - [V] `users.github_id` is stored (spec `docs/specs/2026-11-27-accounts.md:68`). Read by id rather than login: `github_login` is refreshed only on GitHub login (spec:265), so it can go stale.
  - Cache the answer, e.g. per user for a day.
  - Name what will be filled in the label: "Fill company and location from GitHub".
  - With this rule, `#github-none` cannot happen and that state can be deleted.
  - Only the server-side check fixes the forever-button on later visits. If the round trip is kept, the minimum is two changes:
    - never show the button on the page the round trip returns to. Write this into answer 3, so the mockup's behaviour becomes the rule rather than a side effect of the state name;
    - store which fields GitHub had nothing for (e.g. `github_fill_empty_at` plus the field list), and keep the button hidden for those fields until the person reconnects GitHub.
- Owner decision: Should the button appear only when GitHub actually has something to add? Recommended: yes. It removes `#github-none` and the forever-button.
- Guideline: own judgment.

### 3. [MAJOR] `#github-filled` saves at once, but the page says nothing about it and Save changes stays enabled

- Page/element: `edit.html#github-filled`: the notice text, the Save changes button, and the button label.
- What is wrong:
  - [V] Answer 3 (design-notes.md:143): "It saves at once, like Connect does; the notice says so by inviting changes."
  - [V] The notice text (edit.html:210): "Filled from GitHub: bio, company, location, Open to work. Change anything here, or keep it as it is." It does not contain "saved" or "on your profile".
  - [V] Elsewhere on this page, changes wait for Save (earlier inspector finding 9, design-notes.md:169). Save goes to the profile with "Profile saved." (profile.html:284-285).
  - [V] In `#github-filled`, Save changes is still the enabled primary button: 149 x 44 at y=1025, background rgb(79,70,229), no `aria-disabled` (measured at 1440; screenshot `edit-github-filled-1440.png`). `body.dirty` is false.
  - [D] A visitor sees "Filled from GitHub" on a form and an enabled Save button. On a form, "filled" means pre-filled and not yet saved, so they will either press Save "to be sure" (harmless) or leave thinking nothing changed. If they leave, their bio from GitHub, and possibly the Open to work badge (finding 1), are already public. "Inviting changes" does not tell them it is saved.
  - [D] The label "Fill empty fields from GitHub" (edit.html:96) also does not say that the person leaves the page and that the result is saved.
- Why it matters: the person cannot tell whether their public profile has changed.
- Fix (if save-at-once stays):
  - Notice: "Saved from GitHub: bio, company and location. You can change any of it below."
  - Only if finding 1's recommendation is not taken and the button may still set Open to work: add a separate sentence, "Open to work is on because your GitHub profile says you are available for hire." It is a public state, not a text field.
  - The preferred fix is finding 5: fill in place, unsaved, and let Save changes do the saving. Then the notice becomes "Filled from GitHub: company and location. Check them, then press Save changes." and the page has one save model.
- Owner decision: Should Fill save at once (like Connect) or fill the form and wait for Save (like every other change on this page)? Recommended: wait for Save.
- Guideline: ui-ux-pro-max ux "Success Feedback" / "Confirmation Messages": confirm completed actions with a clear success message. This message confirms the fill but not the save.

### 4. [MAJOR] With 12:1 the empty banner upload frame is too thin: clipped at 390, under 44 px up to 1279

- Page/element: `edit.html#empty`, `.banner-frame--empty`, the upload button that replaces the frame (edit.html:52, 194).
- What is wrong:
  - [V] `.banner-frame` keeps `aspect-ratio: 12 / 1` (edit.html:49), and the empty state uses the same class.
  - [V] Measured height of the empty upload button by width:

    | Viewport | 390 | 768 | 1099 | 1100 | 1280 | 1440 | 1920 |
    |---|---|---|---|---|---|---|---|
    | Height (px) | **19.2** | 50.6 | 78.2 | **36.4** | 44.0 | 50.6 | 68.9 |

  - [V] At 390 the label "Upload a banner, or drop an image here" (13px, line-height 19.5px) wraps. `scrollHeight` 29 > `clientHeight` 19 with `overflow: hidden`, so the text is visibly cut in half. Screenshot: `.playwright-mcp/answers-edit-empty-banner-390.png`.
  - [V] design-notes.md:117 says the narrow-width rules exist to "keep Part B from breaking phones". This change broke one at 390. At 8:1 the same frame was 1.5x taller [D: 12/8].
- Why it matters: the upload control has unreadable text on a phone, and between 1100 and 1279 it is a 36-44 px tall target.
- Fix: the empty frame is a button, not a crop preview, so it does not have to keep 12:1:
  `.banner-frame--empty { aspect-ratio: auto; min-height: 72px; padding: 12px 16px; text-align: center; }`
  The filled preview keeps 12:1, so it still shows the exact crop the profile will use.
- Guideline: ui-ux-pro-max ux "Overflow Hidden" (Do: test that all content fits within containers; Don't: overflow-hidden truncating content). Also "Touch Target Size" (44pt on touch).

### 5. [MAJOR] The GitHub round trip is not needed to read these fields, and it causes several of the problems above

- Page/element: answer 3, bullet 2 ("It goes to GitHub and back like Connect").
- What is wrong:
  - [V] The access token is not stored (spec:241), which is presumably why the round trip was chosen. But bio, company, location and hireable are public. `curl https://api.github.com/users/octocat` and `.../user/583231` return all four with no token. Response header `X-RateLimit-Limit: 60` (per IP, unauthenticated).
  - [D] The round trip is the cause of:
    - the hide-on-typing rule (finding 6);
    - the save-at-once exception to this page's Save model (finding 3);
    - a full page reload, so `role=status` content is present at load (finding 7);
    - the lost Back target (finding 10).
  - [D] A server-side read at page render can feed both the button visibility (finding 2) and an in-page fill.
- Why it matters: one round trip creates four problems and one inconsistent save model.
- Fix: at Edit profile render, if GitHub is connected and bio, company or location is empty, the server reads `GET /user/{github_id}`:
  - Authenticate with the OAuth app's client id and secret to get past the 60/hour limit [A: GitHub allows a higher limit for app credentials; if not, cache per user and hide the button when the call fails].
  - Pass the values that would fill empty fields to the page.
  - The button fills those inputs in place and marks the form dirty. Save changes saves.
  - Drop `#github-none`, the dirty-hide rule and the save-at-once exception.
- Owner decision: Should Fill read GitHub's public profile from the server and fill the form in place, instead of going to GitHub and back? Recommended: yes.
- Guideline: own judgment.

### 6. [MINOR] `#github-none`: the text can be false, and the icon says success

- Page/element: `edit.html#github-none`, the notice.
- What is wrong:
  - [V] The text (edit.html:211) is "GitHub had nothing to add: its bio, company and location are empty."
  - [D] The server only fills fields that are empty here. Example: bio is filled here, and GitHub has a bio but no company or location. The result is "nothing to add", yet "its bio ... is empty" is untrue. The sentence is only true when all three were empty here.
  - [V] The icon is the success check (`M20 6 9 17l-5-5`, edit.html:214), the same one as "Profile saved.". A check mark for "nothing happened" sends a mixed message.
- Why it matters: a status message that states something false about the person's GitHub erodes trust in every other message.
- Fix (only if `#github-none` survives finding 2):
  - Name only the fields that were empty here: "GitHub has no company or location to add."
  - Use an info icon (circle with "i"), not the check.
- Guideline: own judgment (no database entry for status icons).

### 7. [MINOR] The dirty gate misses image changes, never resets, and hides the button without a word

- Page/element: `edit.html`, `body.dirty` (edit.html:75, 218).
- What is wrong:
  - [V] Dirty is set by the form's `input` event only (edit.html:218). Photo and banner Change and Remove are `type="button"` (edit.html:110-111, 121-122) and fire no `input`.
  - [D] In the build, a pending image Remove or upload (changes wait for Save, design-notes.md:169) leaves the button visible. Going to GitHub then drops that change, which is exactly what the rule exists to prevent.
  - [V] Ticking Open to work sets dirty and hides the button (measured: `display: none` after `click()` at 1440 and 390). Unticking it again leaves dirty set and the button hidden (measured at 390: checked false, dirty true, `display: none`).
  - [V] No layout shift at 1440: `.cols` stays at y=172.
  - [V] At 390 the button sits on its own row, so hiding it moves the form up by 56 px while the person is typing: `.cols` y=228 before the tick, 172 after. Phone design is deferred.
  - [D] The button disappears with no explanation.
- Why it matters: a control that vanishes on the first keystroke, and never returns, looks like a glitch.
- Fix: made unnecessary by finding 5. If the round trip stays:
  - Define "unsaved changes" as any difference from the loaded values, including image changes, and compare values instead of listening for `input`.
  - Keep the button visible, and when there are unsaved changes, show a short line in its place: "Save your changes first to fill from GitHub."
- Guideline: ui-ux-pro-max ux "Disabled States" (clearly indicate non-interactive elements). Hiding with no cue is the opposite.

### 8. [MINOR] `role="status"` on a notice that is already there when the page loads

- Page/element: `edit.html#github-filled` and `#github-none`, `.notice[role=status]` (edit.html:214).
- What is wrong:
  - [D] The notice appears after a full redirect back from GitHub. In the build it will be in the server-rendered HTML.
  - [A] Screen readers announce changes to a live region that already exists, not content present at load. If that is wrong (some screen readers do read it), the finding drops.
  - [V] Focus is on BODY after load, and `document.title` is unchanged ("Edit profile - Prostagram").
  - The same pattern exists on `profile.html#saved` (profile.html:284-285), outside this review's scope.
- Why it matters: a screen-reader user may never hear what the fill did.
- Fix: render the notice with `tabindex="-1"` and move focus to it on load. Or render an empty `role="status"` container and insert the text after hydration.
- Guideline: ui-ux-pro-max ux "Contextual Live Badge Updates" (one atomic `role=status` message for async changes) and "Submit Feedback" (show the result state).

### 9. [MINOR] The upload advice "2400 x 200" is below what 2x screens draw

- Page/element: `edit.html` banner hint (edit.html:124), the profile banner (profile.html:113, 149).
- What is wrong:
  - [V] Measured rendered banner sizes: 1329 x 110.7 CSS px at 1440 and 1809 x 150.7 at 1920 (profile.html, scrollbar present).
  - [D] On a 2x display that is about 2658 x 222 and 3618 x 302 device pixels. A 2400 x 200 image is upscaled by about 1.1x at 1440 and 1.5x at 1920, so it looks soft on common laptops and 4K monitors.
- Why it matters: people follow the advised size and get a blurry banner.
- Fix: change the hint to "Wide images work best: 3600 x 300." [A: a 3600 x 300 JPG/WebP fits well under the 10 MB limit; if the build re-encodes to a cap below 3600, use that cap instead]. Change the `width`/`height` attributes on profile.html:149 to match.
- Guideline: own judgment.

### 10. [MINOR] After the GitHub round trip, Back on Edit profile loses the profile it came from

- Page/element: `edit.html` Back (edit.html:19-20, 93); build component `frontend/src/components/project/back-link.tsx`.
- What is wrong:
  - [V] BackLink steps back only to the history entry just before the current one, read from `navigation.entries()`, and only if it is a reading page. Otherwise it goes to "/" (back-link.tsx:23-29, 43-44).
  - [A] `navigation.entries()` lists only the current run of same-origin entries. After a redirect to github.com and back, the earlier profile entry is not in the list, so Back goes to the feed. If this is wrong, Back may still reach the profile and the finding drops.
  - [D] If the assumption holds, Back after a fill goes to the feed, not to the person's profile. The mockup comment (edit.html:19) says Back here "steps back to the profile the person came from".
  - [U] Not run in the browser. The cheapest check is to open /u/x, then Edit, then go through the round trip, and press Back.
- Why it matters: Back takes the person somewhere they did not come from.
- Fix: made unnecessary by finding 5. Otherwise, give Edit profile's Back a fallback to the owner's own `/u/<username>` instead of "/".
- Guideline: own judgment (D33 behaviour).

### 11. [MINOR] The 12:1 profile banner is a 23 px stripe on a phone

- Page/element: `profile.html .banner` (profile.html:113).
- What is wrong: [V] Measured height: 23.2 px at 390, 54.7 at 768, 82.3 at 1100. [D] At 390 the banner is a thin coloured line, not a picture. Phone design is deferred (design-notes.md:117), so this is noted for that step, not a defect of Part A.
- Why it matters: on a phone the banner adds a stripe that carries no image content.
- Fix: in the phone step, either give the banner `min-height: 64px` under 768 px (`object-fit: cover` already crops), or do not draw it under 768 px.
- Owner decision (at phone design): Keep a cropped banner on phones or hide it? Recommended: a min-height of 64 px. The edit preview should use the same rule so it stays faithful.
- Guideline: own judgment.

### 12. [MINOR] Polish on the new button and the sample asset

- [V] The button's GitHub icon has both `role="img"` and `aria-hidden="true"` (edit.html:96). These contradict each other. Fix: drop `role="img"`.
- [D] In the mockup the button is a `<button type="button">` that would start a navigation to GitHub and a write. In the build, it should be a `<form method="post">` submit, not a GET link, so a third-party page cannot trigger the fill. The session cookie is `SameSite=Lax` (spec:23), which is sent on a cross-site top-level GET but not on a cross-site POST. If finding 5 is adopted, it stays a plain button that fills the form.
- [V] `banner-sample.svg` is still 1600 x 200 (8:1) and is shown cropped to 12:1. This is documented (design-notes.md:21), but the mockup no longer shows what an image at the advised size looks like. Fix: redraw it at the advised size (3600 x 300 if finding 9 is taken, otherwise 2400 x 200).

## Proposed type scale and spacing set

Not re-proposed: the font scale passed earlier and was out of scope. The new elements use existing tokens, verified:

| Element | Size / line-height / weight | Radius | Spacing | Source |
|---|---|---|---|---|
| Fill button | 13px / 19.5px / 600, 40px tall | 8px | right edge at x=1377 = cards' right edge (1440) | edit.html:42, measured |
| Notice | 15px / 22.5px / 400 (17px at 1920) | 10px (field box radius) | 16px under the title, 24px above the cards | edit.html:77, measured |

No new value is needed.

## Checked and fine

- [V] The notice style is the same as profile.html `#saved` (edit.html:77 vs profile.html:130). Only the margin side differs, as the placement requires.
- [V] Notice text/background contrast: rgb(55,48,163) on rgb(233,231,253) = 8.19:1, above 4.5:1.
- [V] The notice sits under the title and above the cards: 16 px gap above, 24 px below at 1440 (title bottom 148, notice 164-230, cards 254). Same pattern at 1920 (notice 186-258, cards 282). Max width 640 px: two lines at 1440 (66 px), 44 px for `#github-none`.
- [V] The button's bottom aligns with the title's bottom at 1440 (both 148) and 1920 (both 170). It wraps under the title at 390 without sideways scroll (scrollWidth 375 in a 390 frame with scrollbar).
- [V] Hiding the button causes no layout shift at desktop (`.cols` y=172 before and after).
- [V] The filled banner preview on Edit profile and the profile banner are both 12:1 (edit.html:49, profile.html:113), so the preview shows the same crop the profile shows (607 x 50.6 and 1329 x 110.7 at 1440).
- [V] The hint text says "2400 x 200" (edit.html:124), and profile.html's `width`/`height` attributes match it (profile.html:149). The only issue is the size itself (finding 9).
- [V] The button is not redundant with another control. Connect GitHub (on `profile.html#plain`) is for accounts without GitHub, and the Fill button (on `edit.html`) is for connected accounts, so the two cover different account states on different pages. Edit profile has no other GitHub control.
