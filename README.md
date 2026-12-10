# VibeMotion

A local revision studio for motion graphics made with Remotion or HyperFrames. Preview source code, compare saved versions, dictate frame-specific revisions, and let your own Claude Code connection update a managed copy. Export a video only when you finalize it.

## Start

Requires Node.js 22 or later.

```sh
npm ci
npm start
```

You can also use `Start Review.command` on macOS or `Start Review.bat` on Windows. The app starts at `http://localhost:4747`, choosing the next available port if needed. Use the URL printed in the terminal.

FFprobe supplies uploaded-video metadata. FFmpeg is needed for final video/audio processing; Remotion and HyperFrames may need a compatible browser for final rendering. Each linked Remotion project's dependencies must be installed in its original folder. VibeMotion's preview runtime currently pins Remotion 4.0.540.

## Mac + Windows sync (auto-update)

The code lives on GitHub. Clone it once on each computer:

```sh
git clone https://github.com/iamtanzib/vibemotion.git
```

Every launch of `Start Review.command` / `Start Review.bat` pulls the newest version first and reinstalls dependencies only if `package-lock.json` changed. While the app runs it checks GitHub every 10 minutes; when an update arrives it restarts itself as soon as no revision or render job is queued or running. So a change pushed from either computer reaches the other one on its own.

- Only code syncs. Your library (`projects/`, `source-objects/`, `jobs/`, `reviews/`, `runtime-cache/`) and `local-settings.json` (API keys) stay on each computer and are never uploaded.
- A copy with uncommitted code edits or its own unpushed commits is never overwritten; the updater prints a message instead. Commit and push changes to share them.
- `VIBEMOTION_AUTO_UPDATE=0` turns auto-update off. `node updater.js` runs one update by hand.

## Live source review

1. Click **Open source project → Browse folders** and choose your video's main folder. VibeMotion finds Remotion and HyperFrames projects inside it, including nested folders such as `videos/short3`. One result is selected automatically; choose from the list if several are found, then click **Open live preview**. No path typing is needed. A folder-location field remains available as a fallback.
2. Play or scrub the composition directly from code. Linking, checkpointing, and previewing do not encode an MP4.
3. Use **Project actions → Refresh source** to capture changes made in the original folder. Unchanged source does not create duplicate versions.
4. Use **Compare** to view two versions side by side, with synchronized playback, frame steps, seeking, and audio selection. A shorter version holds its last frame.
5. Click **Render video** only when ready. The app renders the chosen immutable version, one job at a time, and provides a download when finished. A failed render can be retried.

Smooth preview: every video layer keeps its last decoded frame on screen until the next one is ready, upcoming sequences mount one second early, and a version's images and fonts load before the preview reports ready, so cuts, seeks and the first frame never flash black (`VIBEMOTION_VIDEO_HOLD=0` turns the frame hold off for comparison). Previews only: final renders never use these shims.

Smart render: when a render starts, VibeMotion reads free CPU cores, free memory, macOS memory pressure and thermal limits (`node render-budget.js` prints the current reading) and runs as many parallel renderers as the Mac can spare. An idle Mac gets nearly every core; a busy or hot one gets fewer. Quality settings stay the project's own. Render progress (frames, encoding, time left) streams to the review page as it happens.

The home page offers **Open project folder** for Remotion/HyperFrames code and **Import video** for rendered MP4, MOV or WebM files. **Export notes** (beside Send to Claude) and **Export review for Claude** (for imported videos) save REVIEW.md, review.json, and frame images with your drawings to the reviews folder.

Scrubbing sends only the latest requested frame, waits for composition/media readiness, and settles the exact release frame before resuming playback. Immutable snapshot assets are browser-cached; comparison follows the actual player clock instead of repeatedly seeking against a wall clock.

Snapshots preserve source and assets using content hashes. Claude and MCP edits use separate work copies; earlier previews and the original source folder are preserved. Images missing from a source project show labeled placeholders and a warning. Restore the original image and refresh the source to repair them. Existing uploaded-video projects, comments, reference images, sketches, and exports remain supported.

Folder discovery only reads project markers; it does not import, execute, or render anything until you open a project. It skips dependencies, hidden folders, assets, generated output, and nested symlinks. Broad searches are limited to five folder levels and 2,000 directories; choose a narrower folder if the app reports a partial search. Native folder dialogs use macOS's folder chooser, Windows's folder browser, or Zenity/KDialog on Linux. Advanced options allow an engine or Remotion composition override.

## Claude connections and revisions

Open **Connections** and sign in through **Claude Code**. VibeMotion runs the unmodified local CLI; Anthropic handles login and credentials. Ordinary Claude Desktop chats are not directly messaged.

The review screen shows the helper's connection status. Complete browser sign-in, click **Check connection**, then save with automatic revisions enabled. If the browser does not open, run `./node_modules/.bin/claude auth login` from this folder and finish any code prompt in Terminal. **How it works** includes a copyable prompt for Claude, using the linked source path when available.

- **Post revision** saves a frame/range note and, when automatic submission is enabled, queues a local code revision. KEEP notes are preserved as constraints.
- The helper uses restricted file tools, without shell execution. It validates code before adding a new source version. Failed/interrupted work stays available for inspection and retry.
- Completed jobs show **Open updated preview**, changed-file summaries when supplied by Claude, and reported token usage. The default is Sonnet with medium effort and a 12-turn limit; Connections also offers Opus and Haiku.
- Revision packets contain notes, normalized drawings, scene hints, and relevant file locations. Reference images are copied into the job workspace. At most two small visual frame captures accompany drawing/layout/color/text notes when Chrome is available; text-only notes do not automatically attach video frames. Session reuse supports cached context; savings depend on the task and model.

Optional **Connect Desktop MCP** configures the local tools in Claude Desktop. **Enable new-project registration** configures Claude Code MCP and adds a marked motion-project rule to `~/.claude/CLAUDE.md`. Existing configuration is backed up and preserved; restart the relevant client to load it. Claude can register new video projects, checkpoint source changes, read targeted notes/files, and apply exact source replacements through these tools.

## Voice dictation

Connections supports Groq Whisper (`whisper-large-v3-turbo`, limited free tier) or OpenAI transcription (`gpt-transcribe`, separately billed API usage). Add your own key, click **Dictate**, speak, then stop. The transcript enters the composer for correction; it is submitted as a revision only when posted. Audio is sent only to the selected provider and is not saved locally. API limits and provider errors are shown in the app.

## Data and configuration

- `projects/<version-id>/`: version metadata, comments, reference images, and source snapshot manifests.
- `projects/library.json`: project titles and ordered version membership.
- `source-objects/`: immutable, deduplicated source/assets. Back this up with `projects/`.
- `jobs/`: persistent revision/render job state.
- `runtime-cache/`: preview bundles, work copies, and Claude session references. Failed work copies can live here.
- `reviews/`: prior and newly exported review packages.
- `local-settings.json`: private local API settings, mode `0600`, excluded from Git and source snapshots.

`PORT` changes the starting port. `VIBEMOTION_DATA_DIR` selects another library root. `GROQ_API_KEY` and `OPENAI_API_KEY` can provide dictation keys through the environment. `VIBEMOTION_CHROME_PATH` selects Chrome for targeted screenshots; `VIBEMOTION_CLAUDE_BIN` selects an existing Claude Code binary. Automatic upload transcoding is off; `VIBEMOTION_AUTO_PROXY=1` explicitly restores the older proxy behavior. The app binds to loopback.

## Contributor checks

```sh
npm test
node --check server.js
node --check agent.js
for f in app/*.js; do node --input-type=module --check < "$f" || exit; done
```

Tests use temporary libraries and fake provider/agent responses. They cover legacy compatibility, isolated versions, snapshots, exact edits, restricted agent jobs, failed-revision recovery, private keys, and dictation routing. For preview/player changes also exercise real Remotion and HyperFrames sources in a browser. Real Claude editing and voice transcription require your own connected account/key.
