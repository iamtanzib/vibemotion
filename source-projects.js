const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { createHash, randomUUID } = require('crypto');
const { createReadStream } = require('fs');
const { writeJson, fail, cleanPlace, isAutoName } = require('./library');
const { createMediaCache } = require('./media-cache');

const excluded = new Set(['node_modules', '.git', '.claude', '.codex', '.ssh', '.aws', '.next', '.cache', '.hyperframes', '.vibemotion', '.remotion', 'out', 'dist', 'build', 'renders', 'runtime-cache', 'source-objects', 'qc', '.qc', 'qa', '.brain', '.tmp', '.thumbnails', '.waveform-cache', '.transcode-cache']); // qc, qa, .brain: check frames and delivery records; .tmp and the caches: working files of tools. None are source
// Files that never reach the picture. Changing only these does not save the project again.
const NOT_FILM = /\.(?:md|log|patch|diff|py|pyc|sh|tmp|bak)$/i;
const PREVIEW_ASSET = /\.(?:png|jpe?g|webp|gif|svg|avif|woff2?|ttf|otf|mp4|webm|mov|m4v|mp3|wav|m4a|aac|ogg)$/i;
const isSecret = (name) => /^\.env(?:\.|$)/.test(name) || /^(?:local-settings|credentials|auth)\.json$/.test(name) || /\.(?:pem|key)$/.test(name);
const isMacExtra = (name) => name.startsWith('._'); // macOS writes one next to every file on exFAT drives
const inside = (root, file) => file === root || file.startsWith(root + path.sep);
const digest = async (file) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};

const fingerprintOf = (files) => createHash('sha256').update(JSON.stringify(files)).digest('hex');
const isLeftOut = (file) => file.split('/').some((part) => excluded.has(part)); // saved before its folder was left out
const filmOf = (files) => fingerprintOf(files.filter((f) => !NOT_FILM.test(f.path) && !isLeftOut(f.path)));

function createSourceProjects({ appDir, library, mediaCache = createMediaCache({ storage: library.storage }) }) {
  const { storage } = library;
  const builds = new Map();
  const building = new Set(), evicting = new Map(), usedAt = new Map(); // usedAt: version id -> last use saved to disk
  const MAX_BUILDS = 40;
  const hashCache = new Map(); // project file -> { size, mtimeMs, hash }
  async function snapshot(root) {
    storage.checkWrite(); storage.writers++;
    try { return await store(await scan(root)); } finally { storage.writers--; }
  }
  // Reads the project without saving anything, so an unchanged project leaves nothing behind.
  async function scan(root) {
    root = await fsp.realpath(root);
    const files = [], work = root.startsWith(await fsp.realpath(storage.cache).catch(() => storage.cache) + path.sep); // a temporary copy: do not remember its files
    async function visit(dir) {
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (excluded.has(entry.name) || isSecret(entry.name) || isMacExtra(entry.name) || ['.DS_Store', '.vm-ready', '.npmrc', '.netrc', '.pypirc', '.claude.json'].includes(entry.name)) continue;
        if (entry.isSymbolicLink()) continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { await visit(file); continue; }
        if (!entry.isFile()) continue;
        // Unchanged files (same path, size and modified time) reuse their hash: big footage is hashed once per run.
        const before = await fsp.stat(file), known = hashCache.get(file);
        const hash = known?.size === before.size && known.mtimeMs === before.mtimeMs ? known.hash : await digest(file);
        await unchanged(file, before);
        if (!work) hashCache.set(file, { size: before.size, mtimeMs: before.mtimeMs, hash });
        files.push({ path: path.relative(root, file).split(path.sep).join('/'), hash, size: before.size });
      }
    }
    await visit(root);
    if (!files.length) throw fail('No project source files found.');
    return { root, files, fingerprint: fingerprintOf(files) };
  }
  async function unchanged(file, before) {
    const after = await fsp.stat(file).catch(() => null);
    if (after?.size !== before.size || after.mtimeMs !== before.mtimeMs) throw fail('Source changed while saving. Try again.', 409);
  }
  // Each file is copied under a temporary name first: a copy cut off by a shutdown must never pass as the saved file.
  async function store({ root, files, fingerprint }) {
    await fsp.mkdir(storage.objects, { recursive: true });
    for (const { path: name, hash, size } of files) {
      const object = path.join(storage.objects, hash);
      if ((await fsp.stat(object).catch(() => null))?.size === size) continue;
      const file = path.join(root, name), part = path.join(storage.objects, `.part-${randomUUID()}`);
      const before = await fsp.stat(file).catch(() => null), known = hashCache.get(file);
      try {
        if (before?.size !== size || (known && known.mtimeMs !== before.mtimeMs)) throw fail('Source changed while saving. Try again.', 409);
        await fsp.copyFile(file, part, fs.constants.COPYFILE_FICLONE);
        await unchanged(file, before);
        await fsp.rename(part, object);
      } finally { await fsp.rm(part, { force: true }); }
    }
    return { files, fingerprint };
  }
  async function detect(input) {
    if (typeof input.path !== 'string' || !path.isAbsolute(input.path)) throw fail('Choose an absolute project folder path.');
    const root = await fsp.realpath(input.path).catch(() => { throw fail('Project folder not found.', 404); });
    const exists = (name) => fs.existsSync(path.join(root, name));
    let engine = input.engine;
    if (!engine || engine === 'auto') engine = exists('remotion.config.ts') || exists('remotion.config.js') ? 'remotion' : 'hyperframes';
    if (!['remotion', 'hyperframes'].includes(engine)) throw fail('Unsupported preview engine.');
    const entry = input.entry || (engine === 'remotion' ? ['src/index.ts', 'src/index.tsx', 'src/index.js', 'src/index.jsx'].find(exists) : 'index.html');
    if (!entry || !inside(root, path.resolve(root, entry)) || !exists(entry)) throw fail('Project entry file not found.');
    let compositionId = input.compositionId || '';
    if (engine === 'remotion' && !compositionId) {
      for (const candidate of ['src/Root.tsx', 'src/Root.jsx']) {
        if (exists(candidate)) compositionId = (await fsp.readFile(path.join(root, candidate), 'utf8')).match(/<Composition[\s\S]*?\bid=["']([^"']+)/)?.[1] || '';
      }
      if (!compositionId) throw fail('Enter the Remotion composition ID.');
    }
    let dimensions = {};
    if (engine === 'hyperframes') {
      const html = await fsp.readFile(path.join(root, entry), 'utf8');
      for (const field of ['fps','width','height','duration']) { const value = html.match(new RegExp('data-' + field + '=\"([0-9.]+)')); if (value) dimensions[field] = Number(value[1]); }
    }
    return { engine, entry, compositionId, sourceRoot: root, ...dimensions };
  }
  async function addVersion(source, captured, name, parentId, place) {
    return library.exclusive(async () => {
      const data = await library.read();
      const project = parentId ? library.groupFor(data, parentId) : null;
      const previous = project && data.versions.get(project.versionIds.at(-1));
      if (previous?.source?.fingerprint === captured.fingerprint) {
        // The folder watcher saved this code first: a save with its own name still makes it a version.
        if (!isAutoName(name) && isAutoName(previous.name)) {
          previous.name = name; previous.updatedAt = Date.now();
          await writeJson(path.join(await library.dirOf(previous.id), 'project.json'), previous);
          await library.save(data);
        }
        return library.detail(data, previous.id);
      }
      if (!captured.files.every((f) => fs.existsSync(path.join(storage.objects, f.hash)))) throw fail('The library moved while this version was being saved. Save it again.', 409);
      const id = randomUUID(), now = Date.now(), folder = await library.stage(id);
      const meta = { id, name: name || 'Source checkpoint', createdAt: now, updatedAt: now, status: 'ready', comments: [],
        source: { ...source, fingerprint: captured.fingerprint },
        video: { source: null, playback: null, fps: source.fps || previous?.video.fps || 30, width: source.width || previous?.video.width || 1920, height: source.height || previous?.video.height || 1080, duration: source.duration || previous?.video.duration || 0 } };
      await writeJson(path.join(folder, 'snapshot.json'), captured);
      await writeJson(path.join(folder, 'project.json'), meta);
      if (project) project.versionIds.push(id);
      else data.projects.push({ id, name: name || path.basename(source.sourceRoot), createdAt: now, versionIds: [id], ...(library.storage.organized ? { place: place || [] } : {}) });
      data.versions.set(id, meta);
      await library.save(data);
      return library.detail(data, id);
    });
  }
  async function register(input) {
    const place = cleanPlace(input.place);
    const source = await detect(input);
    const data = await library.read();
    const found = data.projects.find((p) => p.versionIds.some((id) => data.versions.get(id).source?.sourceRoot === source.sourceRoot));
    if (found && !input.projectId) return library.detail(data, found.versionIds.at(-1));
    const captured = await snapshot(source.sourceRoot);
    source.originFingerprint = captured.fingerprint; source.originFilm = filmOf(captured.files);
    return addVersion(source, captured, input.name || path.basename(source.sourceRoot), input.projectId || found?.id, place);
  }
  async function checkpoint(id, input = {}) {
    const data = await library.read(), meta = library.detail(data, id);
    if (!meta.source) throw fail('This project is an uploaded video. Link a source project first.');
    const members = library.groupFor(data, id).versionIds.map((versionId) => data.versions.get(versionId)).filter((v) => v.source?.sourceRoot === meta.source.sourceRoot);
    const latest = members.at(-1), named = !isAutoName(input.name);
    storage.checkWrite(); storage.writers++;
    try {
      const found = await scan(meta.source.sourceRoot);
      // The project folder as it was last saved. The newest save can hold something else: an edited copy made by Claude or the Captions tab.
      const origin = latest.source.originFingerprint || members[0].source.fingerprint;
      const saved = members.findLast((v) => v.source.fingerprint === origin) || latest;
      const film = filmOf(found.files), before = latest.source.originFilm || filmOf((await manifest(saved.id)).snapshot.files);
      // Notes, logs and check scripts may have changed, the film did not. They are saved together with its next change.
      if (film === before && (!named || latest.source.fingerprint !== origin)) return library.detail(data, latest.id);
      return await addVersion({ ...latest.source, originFingerprint: found.fingerprint, originFilm: film }, await store(found), input.name || 'Source updated', meta.projectId);
    } finally { storage.writers--; }
  }
  async function manifest(id) {
    const data = await library.read();
    const meta = data.versions.get(id);
    if (!meta?.source) throw fail('Source version not found.', 404);
    return { meta, snapshot: JSON.parse(await fsp.readFile(path.join(await library.dirOf(id), 'snapshot.json'), 'utf8')) };
  }
  // ownFiles: a folder the user edits freely gets real copies of everything.
  async function materialize(id, destination, { ownFiles = false } = {}) {
    const { meta, snapshot: saved } = await manifest(id);
    const dir = destination || path.join(storage.cache, id, 'workspace');
    if (!destination && fs.existsSync(path.join(dir, '.vm-ready'))) return dir;
    await fsp.mkdir(dir, { recursive: true });
    for (const file of saved.files) {
      if (!destination && isLeftOut(file.path)) continue;
      const target = path.resolve(dir, file.path);
      if (!inside(dir, target) || !/^[a-f0-9]{64}$/.test(file.hash)) throw fail('Invalid snapshot file.', 500);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      const object = path.join(storage.objects, file.hash);
      const media = PREVIEW_ASSET.test(file.path) && !/\.svg$/i.test(file.path); // SVG is text: Claude may edit it
      if (media && !destination) continue; // the server plays it from the saved file, so a preview copy holds only code
      // Claude and render work folders need every file. Media is hard-linked where the drive allows it (exFAT does not).
      // The object is made read-only first, so a write through the link fails instead of changing saved history.
      if (media && !ownFiles) {
        await fsp.rm(target, { force: true });
        try { await fsp.chmod(object, 0o444); await fsp.link(object, target); continue; } catch { /* other volume or no link support: copy */ }
      }
      await fsp.copyFile(object, target, fs.constants.COPYFILE_FICLONE);
      await fsp.chmod(target, 0o644); // the copy of a read-only object is read-only too
    }
    const deps = path.join(meta.source.sourceRoot, 'node_modules');
    if (fs.existsSync(deps) && !fs.existsSync(path.join(dir, 'node_modules'))) await fsp.symlink(deps, path.join(dir, 'node_modules'), 'junction');
    await fsp.writeFile(path.join(dir, '.vm-ready'), saved.fingerprint);
    return dir;
  }
  // The .vm-ready modified time records when a preview copy was last used, so cleanup removes the oldest first.
  async function touch(id) {
    const now = Date.now();
    if (now - (usedAt.get(id) || 0) < 10 * 60 * 1000) return;
    usedAt.set(id, now);
    await fsp.utimes(path.join(storage.cache, id, 'workspace', '.vm-ready'), new Date(now), new Date(now)).catch(() => usedAt.delete(id));
  }
  // Removes one rebuildable preview copy. Returns false if it is building or was used within unusedForMs.
  async function evict(id, { unusedForMs = 0 } = {}) {
    if (!unusedForMs) await builds.get(id)?.catch(() => {}); // its project was deleted: let a running build finish first
    const dir = path.join(storage.cache, id), trash = path.join(storage.cache, 'trash-' + randomUUID());
    const ready = await fsp.stat(path.join(dir, 'workspace', '.vm-ready')).catch(() => null);
    if (building.has(id) || evicting.has(id) || Date.now() - Math.max(ready?.mtimeMs || 0, usedAt.get(id) || 0) < unusedForMs) return false;
    // Renamed first: a half-deleted copy must never look ready.
    const moved = fsp.rename(dir, trash).then(() => true, (e) => { if (e.code === 'ENOENT') return false; throw e; });
    builds.delete(id); usedAt.delete(id);
    evicting.set(id, moved.catch(() => {})); // build() waits for this, then unpacks again
    try { if (!await moved) return false; } finally { evicting.delete(id); }
    await fsp.rm(trash, { recursive: true, force: true });
    return true;
  }
  async function build(id) {
    await evicting.get(id);
    if (builds.has(id)) {
      const built = builds.get(id); builds.delete(id); builds.set(id, built); // most recently used last
      await touch(id); return built;
    }
    building.add(id);
    const promise = (async () => {
      const { meta, snapshot: saved } = await manifest(id), workspace = await materialize(id);
      const output = path.join(storage.cache, id, 'preview.js'), used = saved.files.filter((f) => !isLeftOut(f.path));
      // What the film can load: a Remotion project serves public/, a HyperFrames project its whole folder.
      const assets = used.filter((f) => PREVIEW_ASSET.test(f.path) && !/(?:^|\/)\./.test(f.path) && !/^(?:tools|work|log)\//.test(f.path) && (meta.source.engine !== 'remotion' || f.path.startsWith('public/')));
      const built = { workspace, meta, output, assets, files: new Map(used.map((f) => [f.path, f.hash])), entries: assets.map(({ path: file, size }) => ({ path: file, size })) };
      if (meta.source.engine === 'hyperframes') return { ...built, output: null };
      if (!fs.existsSync(path.join(meta.source.sourceRoot, 'node_modules'))) throw fail('Install this project’s dependencies first: run npm install in its source folder.', 409);
      const modules = path.join(appDir, 'node_modules');
      const aliases = {
        react: path.join(modules, 'react'), 'react-dom': path.join(modules, 'react-dom'),
        '@remotion/player': path.join(modules, '@remotion/player'), '@remotion/browser-bundler': path.join(modules, '@remotion/browser-bundler'),
        '@remotion/browser-bundler/runtime': path.join(modules, '@remotion/browser-bundler/dist/runtime.js'),
      };
      const key = await previewKey(meta.source);
      if (await firstLine(output) === key) return built; // built before by this version of the app
      await bundle({ banner: { js: key }, entryPoints: [path.join(appDir, 'runtime/remotion-preview.tsx')], bundle: true, format: 'iife', platform: 'browser',
        outfile: output, jsx: 'automatic', minify: true, sourcemap: false, alias: aliases, nodePaths: [path.join(workspace, 'node_modules'), modules],
        define: { 'process.env.NODE_ENV': '"production"' },
        plugins: [{ name: 'project-entry', setup(build) { build.onResolve({ filter: /^vibemotion-project-entry$/ }, () => ({ path: path.join(workspace, meta.source.entry) })); } },
          // One copy of remotion for everything. The project's own files get the preview shim (runtime/remotion-shim.jsx),
          // which holds the last decoded video frame so cuts and seeks never flash black. Final renders never use it.
          { name: 'remotion-preview', setup(build) {
            const shim = path.join(appDir, 'runtime', 'remotion-shim.jsx');
            const real = (args) => build.resolve('remotion', { kind: args.kind, resolveDir: appDir, pluginData: { real: true } });
            build.onResolve({ filter: /^vibemotion-real-remotion$/ }, real);
            build.onResolve({ filter: /^remotion$/ }, (args) => {
              if (args.pluginData?.real) return undefined;
              const projectFile = args.importer && !args.importer.includes(`${path.sep}node_modules${path.sep}`) && !args.importer.startsWith(path.join(appDir, 'runtime') + path.sep);
              return projectFile && process.env.VIBEMOTION_VIDEO_HOLD !== '0' ? { path: shim } : real(args);
            });
          } }],
      });
      return built;
    })().catch((e) => { builds.delete(id); throw e; }).finally(() => building.delete(id));
    builds.set(id, promise);
    for (const old of builds.keys()) { if (builds.size <= MAX_BUILDS) break; if (!building.has(old)) builds.delete(old); }
    const built = await promise; await touch(id);
    // After the build, so it does not compete with it for a slow drive.
    const root = built.meta.source.sourceRoot;
    await mediaCache.prepare(built.assets.map((f) => ({ ...f, near: path.join(root, f.path) }))).catch((e) => console.error('Footage cache:', e.message));
    return built;
  }
  // The helper process esbuild starts stays open: starting it again reads 10 MB from the library drive (10 s on a slow USB HDD).
  const bundle = (options) => require('esbuild').build(options);
  // Starts esbuild and reads the player code, so the first preview does not wait for a slow drive.
  async function warm() {
    const modules = path.join(appDir, 'node_modules');
    await bundle({ stdin: { contents: "import 'react-dom/client'; import 'remotion'; import '@remotion/player'; import '@remotion/browser-bundler/runtime';", resolveDir: appDir }, bundle: true, write: false, format: 'iife', platform: 'browser', minify: true, nodePaths: [modules], logLevel: 'silent' });
  }
  // A helper whose drive was disconnected never answers and uses several CPU cores: stop it, the next build starts a new one.
  // The empty build reads nothing from the drive.
  async function checkHelper() {
    const stuck = setTimeout(() => require('esbuild').stop(), 60 * 1000); stuck.unref();
    try { await bundle({ stdin: { contents: '' }, write: false, logLevel: 'silent' }); } finally { clearTimeout(stuck); }
  }
  // Changes when the app's preview code or the project's installed packages change, so an old bundle is never reused.
  async function previewKey(source) {
    const runtime = path.join(appDir, 'runtime'), names = (await fsp.readdir(runtime)).sort();
    const stamps = [...names.map((n) => path.join(runtime, n)), path.join(appDir, 'package-lock.json'), path.join(source.sourceRoot, 'node_modules', '.package-lock.json'), path.join(source.sourceRoot, 'package.json')];
    const state = await Promise.all(stamps.map((f) => fsp.stat(f).then((s) => `${f}|${s.size}|${s.mtimeMs}`, () => f)));
    return `/*vm ${createHash('sha256').update(JSON.stringify([state, process.env.VIBEMOTION_VIDEO_HOLD || ''])).digest('hex')}*/`;
  }
  async function firstLine(file) {
    const handle = await fsp.open(file, 'r').catch(() => null);
    if (!handle) return '';
    try { const { buffer, bytesRead } = await handle.read(Buffer.alloc(200), 0, 200, 0); return buffer.toString('utf8', 0, bytesRead).split('\n')[0]; } finally { await handle.close(); }
  }
  async function validate(workspace, source) {
    if (source.engine === 'remotion') {
      await bundle({ entryPoints: [path.join(workspace, source.entry)], bundle: true, write: false, platform: 'browser', jsx: 'automatic',
        nodePaths: [path.join(source.sourceRoot, 'node_modules'), path.join(appDir, 'node_modules')], logLevel: 'silent' });
    } else {
      const html = await fsp.readFile(path.join(workspace, source.entry), 'utf8');
      if (!/data-composition-id/.test(html) || !/data-duration/.test(html)) throw fail('The HyperFrames entry is missing composition metadata.');
    }
  }
  async function readSourceFile(id, name) {
    const { snapshot: saved } = await manifest(id);
    const file = saved.files.find((f) => f.path === name);
    if (!file || file.size > 256 * 1024 || !/\.(?:tsx?|jsx?|html|css|json|md|txt)$/.test(file.path)) throw fail('Choose a text source file under 256 KB.', 400);
    return { path: name, content: await fsp.readFile(path.join(storage.objects, file.hash), 'utf8') };
  }
  async function editSource(id, input) {
    const meta = library.detail(await library.read(), id);
    if (!meta.source) throw fail('This is not a source project.');
    if (meta.versions.at(-1).id !== id) throw fail('Open the latest version before applying edits.', 409);
    if (!Array.isArray(input.edits) || !input.edits.length || input.edits.length > 30) throw fail('Provide between 1 and 30 exact source replacements.');
    const workspace = path.join(storage.cache, 'mcp-edits', randomUUID());
    try {
      await materialize(id, workspace);
      for (const edit of input.edits) {
        if (typeof edit.path !== 'string' || typeof edit.oldText !== 'string' || !edit.oldText || typeof edit.newText !== 'string') throw fail('Each edit needs a path, nonempty oldText, and newText.');
        await readSourceFile(id, edit.path);
        const target = path.resolve(workspace, edit.path);
        if (!inside(workspace, target)) throw fail('Invalid source path.');
        const original = await fsp.readFile(target, 'utf8');
        if (original.split(edit.oldText).length !== 2) throw fail(`The replacement must match exactly once in ${edit.path}.`, 409);
        await fsp.writeFile(target, original.replace(edit.oldText, edit.newText));
      }
      await validate(workspace, meta.source);
      return addVersion(meta.source, await snapshot(workspace), input.name || 'Source revision', meta.projectId);
    } finally { await fsp.rm(workspace, { recursive: true, force: true }).catch(() => {}); } // the saved version holds the result
  }
  // The save location changed: preview copies are found or built again in the new place.
  function reset() { builds.clear(); usedAt.clear(); }
  async function sceneContext(id, frame) {
    const { meta, snapshot: saved } = await manifest(id);
    const candidates = saved.files.filter((f) => /(?:scene|clip|composition|root|index|theme|standard|agents|claude)/i.test(f.path) && /\.(?:tsx?|jsx?|html|json|md)$/.test(f.path)).map((f) => f.path);
    let scenes = [];
    const sceneFile = saved.files.find((f) => /scenes\.json$/.test(f.path));
    if (sceneFile) {
      try { const value = JSON.parse(await fsp.readFile(path.join(storage.objects, sceneFile.hash), 'utf8')); if (Array.isArray(value)) scenes = value; } catch { /* optional context */ }
    }
    const scene = scenes.filter((s) => Number(s.from) <= frame).at(-1);
    return { engine: meta.source.engine, entry: meta.source.entry, compositionId: meta.source.compositionId, frame, fps: meta.video.fps, scene: scene || null, candidateFiles: candidates.slice(0, 30) };
  }
  return { snapshot, register, checkpoint, addVersion, manifest, materialize, build, warm, checkHelper, validate, readSourceFile, editSource, sceneContext, evict, reset, mediaCache, get cacheDir() { return storage.cache; } };
}

module.exports = { createSourceProjects, inside, isSecret, isMacExtra };
