# Smarter Fill: description, tools, two new types, one-click Fill

Date: 2026-12-10. Status: PLAN, Bek's decisions taken, nothing built.

## 1. Why

Bek's live test on `aristocratos/btop` (after migration 0013 made the AI draft work):

- Short description came from GitHub: "A monitor of resources". A fragment, not a description.
- Frameworks & tools stayed empty: btop has no GitHub topics, and only topics feed it today.
- Type stayed empty: no catalog type fits a terminal program (Web app, Website, AI model, Library,
  API, Mobile app), so the AI correctly answered null.
- Link and then Fill are two clicks for the common case (now one: the button is "Fill", decision 4).

## 2. Decisions (Bek, 2026-12-10)

1. **Short description (1a, 2a).** The AI writes it as a summary of the whole README (the GitHub
   description is given as a hint), never a copied sentence; 1-2 complete sentences, at most 160
   characters (the limit stays 160). When the AI answers, its text replaces GitHub's; when the AI is
   off, fails or there is no README, GitHub's stays. Chip: "AI draft".
2. **Frameworks & tools.** Bek: "from the README; if nothing relevant, check the code, like
   `import useState from 'react'` means React". Bek 2026-12-10: dependency files yes; catalog names
   only ("46 are enough, more gets crowded"); the draft cost of variant B accepted.
   - The code is read through the root dependency files, not source imports (Bek agreed):
     `import ... from "react"` always has `"react"` in `package.json`, so it is the same fact from one
     file instead of hundreds. Files: `package.json` (dependencies, devDependencies),
     `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `Gemfile`, `composer.json`,
     `pubspec.yaml`; `Dockerfile` / `docker-compose.yml` mean Docker.
   - One AI call gets the README and the dependency names together and picks at most 5 main
     frameworks and tools, the README first.
   - Catalog names only (Bek). This leaves 3 of Bek's 4 test repos with empty tools (section 3);
     the person can still add any name by hand.
   - Without the AI (off or failed): GitHub topics plus catalog matches from the dependency files.
   - One rule when both have names: AI first, then topics and code, no duplicates, at most 5; chip
     "AI draft" when the AI gave any of them, else "GitHub".
3. **Two new project types:** `cli_tool` "CLI tool" and `desktop_app` "Desktop app".
4. **One button, "Fill" (Bek, 2026-12-14; replaces variant B).** The link field's button is "Fill":
   it checks the link, links the repository and runs the fill in one click, also after Change (the
   old Save). With no suggestions from the server it only links. The Fill button after Undo (same
   name, was "Fill from this repo") fills again. Linking the same repository again still cancels and
   keeps the fill. The fill therefore also overwrites a form that already holds something.
5. **A new fill replaces the earlier fill's picture (Bek, 2026-12-14).** When a fill starts and the
   demo is still a picture an earlier fill copied (not replaced or removed by the person), that picture
   goes first, then the new repository's picture is copied if it has one (else the demo stays empty).
   A file the person uploaded is never removed. Remove alone does not touch the demo. The form keeps
   the last copied picture's key in a ref (it outlives Remove).
6. **The card does not jump when the AI answers.** While the AI writes, the status box shows the same
   rows as a normal answer (headline, "N copied from the repository", AI row), so its height holds.
   Both headlines fit one line ("Reading the README...", "Filled N fields."; the old "Check them before
   you render." caption is gone). Measured 2026-12-14, fake answers: 294 -> 294 px at 1280, 295 -> 295 px at 390.
   The "did not say enough" lines are gone (Bek, 2026-12-14, it grew the card by 26 px at 1280
   and 46 px at 390); empty fields stay empty and the person types them. "The AI read the first part of a
   long README." is gone too (README over 60,000 characters). Kept: "This repository had nothing new to
   copy into the form." (nothing at all came). Only an error box changes the height. The field button is 88 px; while checking it shows a spinner
   ("Checking" for screen readers), so the input keeps its width (276 px at 1280, 212 px at 390).
   DEFERRED: Edit profile still says "Check them before you save."; the fill uses the form as it was when
   Fill was clicked, so an edit made during the 1 s link check can be undone to its older value.

Unchanged: Status (only "Archived" from GitHub) and Finished (never filled).

## 3. What Bek's test repos will get

Checked 2026-12-10 without an AI call (root files from the GitHub API, README by text search):

| Repo | Root dependency files | Catalog tools found | Type |
|---|---|---|---|
| aristocratos/btop | CMakeLists.txt, Makefile (C++) | none | CLI tool (new) |
| ClementTsang/bottom | Cargo.toml (Rust: ratatui, crossterm, ...) | none | CLI tool (new) |
| extrawurst/gitui | Cargo.toml (40 dependencies: ratatui, crossterm, clap, ...) | none | CLI tool (new) |
| karpathy/nanoGPT | none | PyTorch, Hugging Face (README names torch, transformers) | AI model |

Description: an AI summary for all four (each has a README).

Measured 2026-12-11 with step 2 built (real Gemini, 8 repos): every AI description was 1-2 complete
sentences of 100-130 characters, sharing at most 6 consecutive words with its README. nanoGPT's AI
tools were PyTorch only (not Hugging Face). Its type came out `cli_tool` in 2 of 3 runs until the
prompt got one-line definitions of `cli_tool`, `ai_model` and `desktop_app`; then `ai_model` 3 of 3,
with btop and gitui still `cli_tool`.

## 4. Fill rules the change must keep

- **Undo:** description and tools are now written twice (GitHub, then the AI). Undo must bring back
  what the person had before the first step, not GitHub's text. A test in `repo-fill.test.mjs`.
- **Lock:** description and tools are locked while the AI writes, like the five story fields, so
  the AI never overwrites what the person types meanwhile.
- **Counts and chips:** a field the AI takes over from GitHub counts once, under "written from the
  README"; `storyGaps` gets readable names for the two new fields.
- **Blank form (variant B):** every text and choice field empty. The demo and Deliverables are not
  counted (the fill never touches a demo the person put there). Only a name typed means not blank,
  so the Fill button shows. A pure function with a test.

## 5. Where it goes

| Part | Change |
|---|---|
| `backend/app/catalog.py` | two entries in `PROJECT_TYPES`. `project_type` is a `Text` column (`models.py:38`): no migration. The AI prompt lists types from this dict, so it learns them by itself |
| `backend/app/readme_reader.py` | `RepoStory` / `RepoStoryOut` gain `short_description` and `tools` (catalog names only, at most 5); prompt lines for both; description cut to 160 like the story fields |
| `backend/app/github.py` | `RepoFacts` keeps the download links of root dependency files from the `/contents` answer Link already fetches (no new GitHub API call) |
| `backend/app/manifests.py` (new) | reads those files (size cap, time budget, `raw.githubusercontent.com` only), parses them, maps package names to catalog names |
| `backend/app/autofill.py` | GitHub tool suggestions = topics plus code, at most 5 |
| `frontend/src/lib/repo-fill.ts` | the AI step also fills `short_description` and `tools` (tools only when the AI found some) |
| `frontend/src/lib/use-project-form.ts` | `fill` takes the linked repository as an argument; a new fill removes the earlier fill's picture |
| `frontend/src/components/editor/repo-editor.tsx` | the field button is "Fill" (link + fill), fixed width; the writing box has the rows of a normal answer |
| `frontend/src/components/editor/ident-editor.tsx` | icons for the two types (lucide `Terminal`, `AppWindow`) |
| tests | pytest: prompt schema, manifest parsing and mapping, description cut; `repo-fill.test.mjs`: tools from the AI vs from GitHub |

## 6. Costs and risks

- **Every first Fill now spends one of the 20 daily AI drafts**, because linking starts the fill. Before,
  Link alone cost nothing.
- GitHub API calls per Link: unchanged. The dependency files come from their `download_url` on
  `raw.githubusercontent.com`; its answers carry no `X-RateLimit` headers (checked with `curl -sI`
  on a gitui file), so they do not count against the REST API limit.
- API shape: `/autofill/repo-story` and `/repos/preview` answers gain fields. An old frontend ignores
  extra fields, so deploy order is Modal first, then push. An old frontend shown a new type id falls
  back to the Monitor icon (`ident-editor.tsx:40`), so the deploy window cannot crash `/new`.
- `pubspec.yaml` is read without a new YAML dependency (a dependencies block scan), or dropped.

## 7. Steps, one at a time

1. Two new types.
2. AI description and tools (before it ships: old vs new output on about 8 real repos, shown to Bek).
3. Dependency-file reading.
4. Fill button links and fills.

## 8. Deferred

- Monorepos: only root dependency files are read; packages in subfolders are missed.
- Reading source files for imports (dependency files cover the same case).
