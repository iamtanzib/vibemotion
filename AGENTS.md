# Repository Guidelines

## Project Structure & Module Organization

VibeMotion is a local revision studio for code-generated motion graphics.

- `server.js`: loopback HTTP API, uploaded media, source previews, and job routes.
- `library.js`: atomic metadata writes and ordered project versions.
- `source-projects.js`: content-addressed snapshots, managed workspaces, bundling, and exact source edits.
- `agent.js`, `preview-capture.js`: restricted Claude Code jobs, selected frame screenshots, and explicit final renders.
- `settings.js`, `integrations.js`, `mcp.js`: private provider settings and local Claude connections.
- `app/`: browser UI, comparison, dictation, drawing, and review exports.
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

Preserve `projects/`, `source-objects/`, `jobs/`, and `reviews/`; exclude them and keys from code commits. Snapshot secrets must remain excluded. Keep loopback binding and sandboxed previews. Claude revisions edit managed copies with restricted file tools; only explicit finalization starts video encoding. Preserve normalized drawings, zero-based frames, old media links, and saved/export formats.
