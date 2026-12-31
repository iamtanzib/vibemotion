# Repository Guidelines

## Project Structure & Module Organization

VibeMotion is a local revision studio for code-generated motion graphics.

- `server.js`: loopback HTTP API, uploaded media, source previews, and job routes.
- `library.js`: atomic metadata writes and ordered project versions. `numberVersions` groups automatic saves into the V numbers people see; never count `versionIds`.
- `source-projects.js`: content-addressed snapshots, managed workspaces, bundling, and exact source edits.
- `storage.js`: every save location. Never build a data path elsewhere; use `library.dirOf(id)` for a version folder.
- `organize.js`: first library setup, undo, and moving the library or cache.
- `outputs.js`, `move-file.js`: finished renders, review exports, and moves between drives.
- `media-cache.js`: copies preview footage from a slow library drive to the computer's own disk, within a limit.
- `phone-copies.js`: small copies of footage for phone previews, in `Phone Copies/<Client>/<Project>/…` inside the cache; limits and cleanup. Computers and final renders never use them.
- `app/preview-files.js`: on phones the app's page downloads a preview's files (the sandboxed preview has no browser cache) and hands them to the preview; order and start time are in `openFilmOnPhone` in `runtime/preview-warm.js` (HyperFrames) and in `runtime/remotion-footage.jsx`.
- `runtime/remotion-footage.jsx`: on phones looks through a Remotion clip once out of sight to learn which files play when, then plays them from memory through the `Video`, `Audio` and `Img` of `runtime/remotion-shim.jsx`. Raise `RECIPE` in `phone-copies.js` when the encoder settings change: it is part of the copies' address.
- `cache-cleaner.js`: size limit for rebuildable preview copies in `runtime-cache/`.
- `agent.js`, `preview-capture.js`: restricted Claude Code jobs, selected frame screenshots, and explicit final renders.
- `captions.js`, `app/captions.js`: Captions tab for Remotion films with a `captions.json`.
- `cold-open.js`, `app/cold-open-doc.js` (reads and writes the film's `index.html`, all edit operations, no DOM), `app/cold-open-motion.js` (his animations as numbers and his sounds; its `motionKit` is copied into films that use it), `app/cold-open-sound.js` (plays the film with unsaved sounds), `app/cold-open-editor.js` (the screen, styles `.co-*`), `runtime/cold-open-live.js` (shows unsaved edits in the running preview): full-screen editor for HyperFrames cold opens, opened with Edit. Letter sizes, layouts and guest pictures come from the `cold-open-code` skill in `~/.claude/skills`; guests' pictures never go into this public repository. An unedited film must be written back byte for byte.
- `settings.js`, `integrations.js`, `mcp.js`: private provider settings and local Claude connections.
- `app/`: browser UI (`library.js` is home and folders, `app.js` the review screen), comparison, dictation, drawing, and review exports.
- `app/ui.js`, `app/palette.js`: shared icons, loader, dialogs, menus, toasts, tooltips, page transitions, and the ⌘K search. Use these instead of native `confirm`/`prompt`.
- `app/style.css`: one dark theme for every screen. Take colours, radii and easing from the variables at the top.
- Phone review screen: the last `max-width: 560px` block of `app/style.css`, plus `setComposing`, `pinOnPhone` and `PHONE` in `app/app.js`. The video gets the room and the notes are a panel (`showNotes`, tap or swipe) that opens under a smaller video; the note box is one line until used; typing and drawing each take over the screen. `app/pins.js` joins timeline pins that would overlap.
- `app/kept-notes.js`: notes and the half-written note stay in the browser until the computer has saved them; only the changes are kept and `applyChanges` puts them on the notes the computer has by then.
- `phone-link.js`: the Tailscale address of this app, returned to Claude as `phoneUrl` by `mcp.js`.
- `runtime/`: Remotion Player host and official HyperFrames player bridge.
- `tests/*.test.js`: Node integration/unit tests using temporary data and fake agents/providers.
- `Sample Videos/`: supplied source examples; read any nested `AGENTS.md` before editing them.

## Build, Test, and Development Commands

Use Node.js 22+. Run `npm ci` to install pinned dependencies; `npm start` runs the server. `PORT=4848 npm start` chooses a different starting port. Launchers support macOS and Windows.

`npm test` runs the regression suite. Use `node --check server.js` for server syntax and `node --input-type=module --check < app/app.js` for browser modules. Source previews bundle on demand; no application build or video export is needed to review code.

Linked Remotion projects need their own dependencies installed. FFprobe reads uploaded metadata; final rendering can require FFmpeg and a compatible browser.

## Coding Style & Naming Conventions

Use two-space indentation, semicolons, single-quoted JavaScript strings, `camelCase` functions/variables, `PascalCase` classes, and `UPPER_SNAKE_CASE` constants. Keep server CommonJS and browser ES modules. Reuse CSS variables. No formatter or linter is configured.

## Testing Guidelines

Name tests `*.test.js`. Set `VIBEMOTION_DATA_DIR` to isolate test libraries. Never charge real provider accounts in automated tests. Verify source immutability, comment isolation, failed jobs, and explicit render gating. Browser-check playback, seeking, comparison synchronization, drawing, dictation, and missing assets after player changes. No coverage threshold is set.

## Commit & Pull Request Guidelines

Use descriptive imperative subjects, e.g. `Preserve source snapshots during revisions`. PRs should explain behavior, link issues, describe validation, and show screenshots for UI changes. This folder is its own Git repository (github.com/iamtanzib/vibemotion); pushing to main ships the update to every Mac and Windows copy through `updater.js`.

## Data & Agent Boundaries

Preserve `projects/`, `source-objects/`, `jobs/`, and `reviews/`; exclude them and keys from code commits. The same applies to an organized `VibeMotion Library/` folder; only Settings or `organize.js` moves it. Snapshot secrets must remain excluded. Keep loopback binding and sandboxed previews. Claude revisions edit managed copies with restricted file tools; only explicit finalization starts video encoding. Preserve normalized drawings, zero-based frames, old media links, and saved/export formats.
