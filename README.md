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

- Only code syncs. Your library (the VibeMotion Library folder, or before setup `projects/`, `source-objects/`, `jobs/`, `reviews/`, `runtime-cache/`) and `local-settings.json` (API keys) stay on each computer and are never uploaded.
- A copy with uncommitted code edits or its own unpushed commits is never overwritten; the updater prints a message instead. Commit and push changes to share them.
- `VIBEMOTION_AUTO_UPDATE=0` turns auto-update off. `node updater.js` runs one update by hand.

## Live source review

1. Click **Open source project → Browse folders** and choose your video's main folder. VibeMotion finds Remotion and HyperFrames projects inside it, including nested folders such as `videos/short3`. One result is selected automatically; choose from the list if several are found, then click **Open live preview**. No path typing is needed. A folder-location field remains available as a fallback.
2. Play or scrub the composition directly from code. Linking, checkpointing, and previewing do not encode an MP4.
3. Use **Project actions → Refresh source** to capture changes made in the original folder. Unchanged source does not create duplicate versions.

   Automatic saves belong to the version being worked on. A new version number starts only after you leave notes or render, when you use **New version**, or when a save gets its own name. Earlier automatic saves stay in **Version history**. Check files (`qa/`, `.qc/`, `.tmp/`), logs and Markdown notes do not count as changes.
4. Use **Compare** to view two versions side by side, with synchronized playback, frame steps, seeking, and audio selection. A shorter version holds its last frame.
5. Click **Render video** only when ready. The app renders the chosen immutable version, one job at a time, and provides a download when finished. A failed render can be retried.

**Editor for cold opens** (HyperFrames films made with the `cold-open-code` skill). Open the video and click **Edit**: the whole screen becomes the editor. Everything is edited on the live preview and saved as a new version (⌘S), also into the project folder:

- Script on the left: drag across words to pick them, then drag them to another block or between two blocks, or press **New block** (Enter). Words that are not on screen are struck out; click one to show it. The link between two blocks joins them.
- On the video: click a text, drag it (snaps; Alt = free, Shift = one direction), pull a corner, double-click to type. Draw a box around several texts to pick them. Right-click for copy, paste and delete.
- Beside it: **Style**, **Layouts** (Online or Studio, by guest), **Motion** (every animation of the kit for coming in and going out, with speed, direction, blur, bounce and more) and **Sound**. Point at a choice to see or hear it; click to use it. With nothing picked: voice and music volume.
- Timeline: drag blocks, their ends, the handle between two blocks or single words; click a shot for its camera and dark sides, click a sound to change it. S splits at the playhead, Space plays, ⌘Z goes back.
- Changed sound effects are heard at once and built into the film on **Save**. The download button writes one file with every change before and after for Claude; the note button opens the notes at the current frame.

Smooth preview: every video layer keeps its last decoded frame on screen until the next one is ready, upcoming sequences mount one second early, and a version's images and fonts load before the preview reports ready, so cuts, seeks and the first frame never flash black (`VIBEMOTION_VIDEO_HOLD=0` turns the frame hold off for comparison). Previews only: final renders never use these shims.

When the library is on another drive than your home folder, the footage of opened previews is copied to this computer's own disk in the background (macOS `~/Library/Caches/VibeMotion`, Windows `%LOCALAPPDATA%\VibeMotion`), so a slow USB drive cannot stall playback. When the project folder itself is on this computer, its files are used at once. It uses at most 4 GB, keeps 8 GB free, removes the least recently used files first, and can be deleted at any time. `VIBEMOTION_MEDIA_CACHE=0` turns it off.

On a phone, previews play small copies of the footage (960 pixels on the long side at up to 0.5 Mb/s, WAV as AAC, transparent WebM stays transparent), made once with FFmpeg the first time a phone opens the video. After that first time, new footage gets its copies as soon as a version is saved. They sit in `Cache/Phone Copies/<Client>/<Project>/<Section>/<Video>/`, follow videos you rename or move, and are shared by all versions of a video. They use at most 3 GB: the ones played longest ago go first, and copies of deleted videos or copies unused for 30 days are removed. Settings shows their size and can clear them. Computers and final renders always use the full-size footage; without FFmpeg, phones do too. The last preview you closed stays loaded, so opening it again is instant.

HyperFrames films open on a phone in film order: sound and the first shots first, the rest while the film plays, with the progress on screen. The phone keeps the files in its browser cache, so a film opened before starts in about a second and a new version downloads only what changed. Remotion clips do the same, but their videos often run through the whole clip, so on a slow connection the first opening takes longer (about 17 seconds for a one-minute clip at 300 KB/s); after that they start in a few seconds and jumps are immediate.

Smart render: when a render starts, VibeMotion reads free CPU cores, free memory, macOS memory pressure and thermal limits (`node render-budget.js` prints the current reading) and runs as many parallel renderers as the Mac can spare. An idle Mac gets nearly every core; a busy or hot one gets fewer. Quality settings stay the project's own. Render progress (frames, encoding, time left) streams to the review page as it happens.

The home page offers **Open project folder** for Remotion/HyperFrames code and **Import video** for rendered MP4, MOV or WebM files. **Export notes** (beside Send to Claude) and **Export review for Claude** (for imported videos) save REVIEW.md, review.json, and frame images with your drawings to the reviews folder.

Scrubbing sends only the latest requested frame, waits for composition/media readiness, and settles the exact release frame before resuming playback. Immutable snapshot assets are browser-cached; comparison follows the actual player clock instead of repeatedly seeking against a wall clock.

Snapshots preserve source and assets using content hashes. Claude and MCP edits use separate work copies; earlier previews and the original source folder are preserved. Footage, images, sounds and fonts are stored once: previews play them straight from the saved file, and only code is unpacked. Claude and render work folders link to them (read-only) where the drive allows it and copy them otherwise. Images missing from a source project show labeled placeholders and a warning. Restore the original image and refresh the source to repair them. Existing uploaded-video projects, comments, reference images, sketches, and exports remain supported.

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

### Library folder

**Organize library** on the home page sorts videos into client, project and section folders. You check the list first; nothing moves until you confirm, and Settings can undo it until a version is added or deleted. Files are moved on the same drive and copied (the originals stay) to another drive. Settings also changes the library folder and, separately, the folders for finished renders and the cache.

```
VibeMotion Library/
  Clients/<Client>/<Project>/<Section>/<Video>/
    video.json       name, status and version order
    Versions/V01/    notes, references, uploaded video or code file list
    Renders/         finished videos
    Reviews/         exported notes
  Inbox/             videos without a client
  Deleted/           deleted videos, until you empty it
  System/            shared source files, cache, jobs, temporary files
```

Folders are the record. Client, project, section and video folders can be renamed or moved in Finder or Explorer; videos are recognized by the ID in `video.json`, so review links keep working. Code is stored once in `System/Source Files`; **Open this version's code** unpacks a version as normal files.

Claude can sort the library with `vibemotion_library`, `vibemotion_organize`, `vibemotion_folder` and, before setup, `vibemotion_plan_library`. No tool deletes videos.

**Copy last export** appears under the notes when nothing changed since the last export and copies the same message again.

### Before setup

- `projects/<version-id>/`: version metadata, comments, reference images, and source snapshot manifests.
- `projects/library.json`: project titles and ordered version membership.
- `source-objects/`: immutable, deduplicated source/assets. Back this up with `projects/`.
- `jobs/`: persistent revision/render job state.
- `runtime-cache/`: preview bundles, work copies, and Claude session references. Work copies of failed jobs stay here; those of completed jobs are removed.
  Unpacked preview copies are kept under 10 GB: shortly after startup and every 6 hours, the least recently opened ones are removed and rebuild when opened again. Copies used in the last 24 hours, copies that cannot be rebuilt, and agent/job work copies are kept. Create a file named `cleanup.off` in this folder to turn this off.
- `reviews/`: prior and newly exported review packages.
- `local-settings.json`: private local API settings, mode `0600`, excluded from Git and source snapshots.

`PORT` changes the starting port. `VIBEMOTION_DATA_DIR` selects another library root. `GROQ_API_KEY` and `OPENAI_API_KEY` can provide dictation keys through the environment. `VIBEMOTION_CHROME_PATH` selects Chrome for targeted screenshots; `VIBEMOTION_CLAUDE_BIN` selects an existing Claude Code binary. Uploads get a cover picture, and videos up to 10 minutes also get hover previews, when FFmpeg is installed. Automatic upload transcoding is off; `VIBEMOTION_AUTO_PROXY=1` explicitly restores the older proxy behavior. The app binds to loopback.

## Contributor checks

```sh
npm test
node --check server.js
node --check agent.js
for f in app/*.js; do node --input-type=module --check < "$f" || exit; done
```

Tests use temporary libraries and fake provider/agent responses. They cover legacy compatibility, isolated versions, snapshots, exact edits, restricted agent jobs, failed-revision recovery, private keys, and dictation routing. For preview/player changes also exercise real Remotion and HyperFrames sources in a browser. Real Claude editing and voice transcription require your own connected account/key.
