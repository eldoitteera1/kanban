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

---

# Original implementation plan

> The plan this app was built from, kept for reference. Reflects the intended design at
> build time; the sections above are the authoritative description of the current code.

## Context

The user wanted a small app that turns raw meeting notes into a to-do list, then lets them
manage those items on a kanban board with three columns — **To Do**, **In Progress**, **Done**
— where cards move between columns.

It lives in a fresh folder (built in the same spirit as a sibling car-game project). Confirmed
decisions:

- **Extraction:** pure in-browser heuristic parsing of pasted notes — no API key, no network.
- **Persistence + style:** `localStorage` (via a safe wrapper) and vanilla HTML/CSS/JS with
  **zero dependencies, no build step**, openable by double-clicking `index.html`.

Outcome: paste notes → click "Extract" → action items appear as To Do cards → drag (or use
arrow buttons) to move them across columns → state survives reload.

## Files

- `index.html` — notes panel (textarea + "Extract action items" + "Clear notes") and the board
  (3 columns with headers + live counts). `app.js` loaded as a plain classic `<script>`.
- `style.css` — dark, rounded aesthetic.
- `app.js` — single classic script holding all logic.

## app.js design

### Data model
```js
// one card
{ id: string, text: string, owner: string|null, status: 'todo'|'doing'|'done', createdAt: number }
let cards = [];               // full board state
```

### Safe persistence
- `safeStore` get/set wrapper with try/catch so `localStorage` under `file://` never throws.
- Key: `kanbanBoard` (JSON-serialized `cards`); `load()` on startup, `save()` after every mutation.

### Heuristic extraction — `extractActionItems(text)`
Split pasted text into lines; for each line decide if it's an action item and normalize it:
- Strip leading bullets/numbering (`-`, `*`, `•`, `1.`, `1)`).
- Treat as an item if the line has: a checkbox (`[ ]`/`[x]`); a prefix (`TODO:`, `Action:`,
  `Action item:`, `AI:`, `Follow up:`, `Next step(s):`, `Task:`); a starting action verb
  (`send, email, call, schedule, review, prepare, draft, create, update, fix, write, share,
  set up, follow up, investigate, confirm, finalize, contact, book, organize, assign`, …); or an
  assignment pattern (`@name`, `Name to <verb>`, `Name will <verb>`).
- Capture owner from `@name` or the leading name; clean the remaining text.
- De-duplicate against existing card text (case-insensitive). Return `{ added, duplicates }`.
- Each new item becomes a card with `status: 'todo'`.

### Rendering — `render()`
Rebuild the three column bodies from `cards` filtered by status; each card shows text, optional
owner chip, move controls, delete; update column counts; empty columns show a placeholder hint.

### Card movement (both update `status` + `save()` + `render()`)
1. **Drag & drop** (primary): cards `draggable`; columns are drop targets; on drop set status.
2. **Arrow buttons** (`◀`/`▶`): shift to the previous/next column; hidden at the ends.

### Other actions
- **Delete** (`×`) removes the card.
- **Inline edit**: double-click a card's text to edit in place (blur/Enter commits, Esc cancels).
- **Clear notes** empties the textarea; **Clear board** wipes all cards (confirm-guarded).

## Verification (end-to-end)

1. Open `index.html` directly (`file://`); confirm no console errors on load.
2. Paste mixed notes (bullets, `Action:` lines, `@owner` lines, prose, non-actions); click
   **Extract**; confirm only real action items become To Do cards, owners are detected, and the
   duplicate count is reported on a second extract.
3. Drag a card To Do → In Progress → Done; repeat with the `◀`/`▶` buttons; confirm counts update.
4. Edit a card, delete a card, reload the page, and confirm the board persisted via `localStorage`.
5. Optional: serve over HTTP and screenshot the populated board as proof.

## Notes / non-goals

- No frameworks, bundler, or package manager.
- No Claude API / network calls (heuristic extraction only).
