# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Action Board** — a kanban app that turns pasted meeting notes into action-item cards you
move across **To Do → In Progress → Done**. Runs entirely in the browser with **zero
dependencies and no build step**. The whole app is three static files: `index.html`,
`style.css`, and `app.js`.

## Running & previewing

- **Simplest:** double-click `index.html` (it must keep working this way — see constraint).
- **Local HTTP server** (used for preview/verification): `.claude/serve.ps1` is a
  dependency-free raw-TCP static server (no admin/URLACL needed).
  ```powershell
  pwsh .claude/serve.ps1            # serves the app folder at http://localhost:8000/
  pwsh .claude/serve.ps1 -Port 9000 # custom port
  ```
  The server is registered as the `kanban` preview config (port 8050) in the cargame
  project's `.claude/launch.json` at `C:/Eldo/code/cargame/.claude/launch.json`.

There is **no build, lint, test, or package manager** — no `package.json`, no Node. Do not add
a toolchain unless explicitly asked; the project's value is that it's openable from disk.

> Server note: this copy of `serve.ps1` sets `$stream.ReadTimeout = 4000`. The server is
> single-threaded; without the timeout a speculative browser connection that opens but sends
> no request blocks the loop forever, so later requests (e.g. `app.js`) silently fail to load.

## Hard constraint: must run from `file://`

The app is expected to work when opened directly off disk (no server). Two easy ways to break it:

- **All `localStorage` access goes through the `safeStore` wrapper** in `app.js`, which swallows
  exceptions. Browsers throw on `localStorage` under `file://`; touching it directly will crash
  the app on load. The board persists under the `kanbanBoard` key.
- **No ES modules / `import`** — module loading is blocked by CORS under `file://`. Keep `app.js`
  a single classic script loaded via a plain `<script src="app.js">` tag (not `type="module"`).

## Architecture (all in `app.js`)

State is a single array `cards`, each card `{ id, text, owner, status, createdAt }` where
`status` is one of `STATUSES = ['todo', 'doing', 'done']`. The board is re-rendered from that
array; `load()` reads it on startup and `save()` writes it after **every** mutation.

Key pieces to know before editing:

- **Extraction heuristic** — `extractActionItems(text)` splits pasted notes into lines and runs
  each through `parseLine()`, which decides if a line is an action item and normalizes it. A line
  qualifies if it has a checkbox (`[ ]`/`[x]`), an `Action:/TODO:/Task:/Follow up:/...` prefix
  (`PREFIX_RE`), an `@mention`, a "Name to/will <verb>" assignment (`ASSIGN_RE`), or starts with
  a verb in the `ACTION_VERBS` list (`VERB_RE`). Owner is captured from `@name` or the assignment
  name. Results are de-duplicated against existing card text (case-insensitive); the return value
  `{ added, duplicates }` drives the status message. **`ACTION_VERBS` is the main tuning knob**
  for what counts as an action.
- **`cleanText()`** strips leading bullets/markers and trailing punctuation/whitespace and is
  used both during extraction and when committing an inline edit.
- **Rendering** — `render()` rebuilds the three column bodies from `cards` filtered by status,
  builds each card via `makeCard()`, and updates the per-column counts. Empty columns show a CSS
  `:empty` placeholder.
- **Card movement (two paths, both call `save()` + `render()`)** — drag & drop sets a card's
  status via `setStatus(id, status)` on the target column's `drop` handler; the `◀`/`▶` buttons
  call `moveCard(id, dir)` to step between adjacent statuses (buttons hide at the ends).
- **Inline edit / delete** — double-clicking a card's text calls `startEdit()` (contenteditable;
  Enter/blur commits, Escape cancels); the `✕` button calls `deleteCard(id)`. **Clear board**
  is `confirm()`-guarded.

## Files

- `index.html` — markup: notes textarea + Extract/Clear buttons, and the 3-column board.
- `style.css` — dark, rounded styling; per-column accent colors; `.cards.drag-over` drop
  highlight; done cards get a line-through.
- `app.js` — all logic (state, extraction, render, movement, persistence).
