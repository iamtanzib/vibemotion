const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { createHash, randomUUID } = require('crypto');
const { createReadStream } = require('fs');
const { writeJson, fail } = require('./library');

const excluded = new Set(['node_modules', '.git', '.claude', '.codex', '.ssh', '.aws', '.next', '.cache', '.hyperframes', '.vibemotion', '.remotion', 'out', 'dist', 'build', 'renders', 'runtime-cache', 'source-objects', 'qc', '.brain']); // qc, .brain: editor-brain QC frames and delivery records, not source
const isSecret = (name) => /^\.env(?:\.|$)/.test(name) || /^(?:local-settings|credentials|auth)\.json$/.test(name) || /\.(?:pem|key)$/.test(name);
const inside = (root, file) => file === root || file.startsWith(root + path.sep);
const digest = async (file) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};

function createSourceProjects({ dataDir, appDir, library }) {
  const projectsDir = path.join(dataDir, 'projects');
  const objectsDir = path.join(dataDir, 'source-objects');
  const cacheDir = path.join(dataDir, 'runtime-cache');
  const builds = new Map();
  const hashCache = new Map(); // 'path|size|mtime' -> sha256
  async function snapshot(root) {
    root = await fsp.realpath(root);
    await fsp.mkdir(objectsDir, { recursive: true });
    const files = [];
    async function visit(dir) {
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (excluded.has(entry.name) || isSecret(entry.name) || ['.DS_Store', '.vm-ready', '.npmrc', '.netrc', '.pypirc', '.claude.json'].includes(entry.name)) continue;
        if (entry.isSymbolicLink()) continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { await visit(file); continue; }
        if (!entry.isFile()) continue;
        // Unchanged files (same path, size and modified time) reuse their hash: big footage is hashed once per run.
        const before = await fsp.stat(file), key = `${file}|${before.size}|${before.mtimeMs}`;
        const hash = hashCache.get(key) || await digest(file), after = await fsp.stat(file);
        if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw fail('Source changed while saving. Try again.', 409);
        hashCache.set(key, hash);
        const object = path.join(objectsDir, hash);
        try { await fsp.copyFile(file, object, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE); }
        catch (e) { if (e.code !== 'EEXIST') throw e; }
        files.push({ path: path.relative(root, file).split(path.sep).join('/'), hash, size: before.size });
      }
    }
    await visit(root);
    if (!files.length) throw fail('No project source files found.');
    const fingerprint = createHash('sha256').update(JSON.stringify(files)).digest('hex');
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
  async function addVersion(source, captured, name, parentId) {
    return library.exclusive(async () => {
      const data = await library.read();
      const project = parentId ? library.groupFor(data, parentId) : null;
      const previous = project && data.versions.get(project.versionIds.at(-1));
      if (previous?.source?.fingerprint === captured.fingerprint) return library.detail(data, previous.id);
      const id = randomUUID(), now = Date.now(), folder = path.join(projectsDir, id);
      await fsp.mkdir(path.join(folder, 'assets'), { recursive: true });
      const meta = { id, name: name || 'Source checkpoint', createdAt: now, updatedAt: now, status: 'ready', comments: [],
        source: { ...source, fingerprint: captured.fingerprint },
        video: { source: null, playback: null, fps: source.fps || previous?.video.fps || 30, width: source.width || previous?.video.width || 1920, height: source.height || previous?.video.height || 1080, duration: source.duration || previous?.video.duration || 0 } };
      await writeJson(path.join(folder, 'snapshot.json'), captured);
      await writeJson(path.join(folder, 'project.json'), meta);
      if (project) project.versionIds.push(id);
      else data.projects.push({ id, name: name || path.basename(source.sourceRoot), createdAt: now, versionIds: [id] });
      data.versions.set(id, meta);
      await library.save(data);
      return library.detail(data, id);
    });
  }
  async function register(input) {
    const source = await detect(input);
    const data = await library.read();
    const found = data.projects.find((p) => p.versionIds.some((id) => data.versions.get(id).source?.sourceRoot === source.sourceRoot));
    if (found && !input.projectId) return library.detail(data, found.versionIds.at(-1));
    const captured = await snapshot(source.sourceRoot);
    source.originFingerprint = captured.fingerprint;
    return addVersion(source, captured, input.name || path.basename(source.sourceRoot), input.projectId || found?.id);
  }
  async function checkpoint(id, input = {}) {
    const data = await library.read(), meta = library.detail(data, id);
    if (!meta.source) throw fail('This project is an uploaded video. Link a source project first.');
    const members = library.groupFor(data, id).versionIds.map((versionId) => data.versions.get(versionId)).filter((v) => v.source?.sourceRoot === meta.source.sourceRoot);
    const latest = members.at(-1), captured = await snapshot(meta.source.sourceRoot);
    const origin = latest.source.originFingerprint || members[0].source.fingerprint;
    if (captured.fingerprint === origin) return library.detail(data, latest.id);
    return addVersion({ ...latest.source, originFingerprint: captured.fingerprint }, captured, input.name || 'Source updated', meta.projectId);
  }
  async function manifest(id) {
    const data = await library.read();
    const meta = data.versions.get(id);
    if (!meta?.source) throw fail('Source version not found.', 404);
    return { meta, snapshot: JSON.parse(await fsp.readFile(path.join(projectsDir, id, 'snapshot.json'), 'utf8')) };
  }
  async function materialize(id, destination) {
    const { meta, snapshot: saved } = await manifest(id);
    const dir = destination || path.join(cacheDir, id, 'workspace');
    if (!destination && fs.existsSync(path.join(dir, '.vm-ready'))) return dir;
    await fsp.mkdir(dir, { recursive: true });
    for (const file of saved.files) {
      const target = path.resolve(dir, file.path);
      if (!inside(dir, target) || !/^[a-f0-9]{64}$/.test(file.hash)) throw fail('Invalid snapshot file.', 500);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.copyFile(path.join(objectsDir, file.hash), target, fs.constants.COPYFILE_FICLONE);
    }
    const deps = path.join(meta.source.sourceRoot, 'node_modules');
    if (fs.existsSync(deps) && !fs.existsSync(path.join(dir, 'node_modules'))) await fsp.symlink(deps, path.join(dir, 'node_modules'), 'junction');
    await fsp.writeFile(path.join(dir, '.vm-ready'), saved.fingerprint);
    return dir;
  }
  async function build(id) {
    if (builds.has(id)) return builds.get(id);
    const promise = (async () => {
      const { meta, snapshot: saved } = await manifest(id), workspace = await materialize(id);
      const output = path.join(cacheDir, id, 'preview.js');
      if (meta.source.engine === 'hyperframes') return { workspace, meta, output: null, files: new Set(saved.files.map((f) => f.path)), entries: saved.files.map(({ path: file, size }) => ({ path: file, size })) };
      if (!fs.existsSync(path.join(meta.source.sourceRoot, 'node_modules'))) throw fail('Install this project’s dependencies first: run npm install in its source folder.', 409);
      const modules = path.join(appDir, 'node_modules');
      const aliases = {
        react: path.join(modules, 'react'), 'react-dom': path.join(modules, 'react-dom'),
        '@remotion/player': path.join(modules, '@remotion/player'), '@remotion/browser-bundler': path.join(modules, '@remotion/browser-bundler'),
        '@remotion/browser-bundler/runtime': path.join(modules, '@remotion/browser-bundler/dist/runtime.js'),
      };
      await require('esbuild').build({ entryPoints: [path.join(appDir, 'runtime/remotion-preview.tsx')], bundle: true, format: 'iife', platform: 'browser',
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
      return { workspace, meta, output, files: new Set(saved.files.map((f) => f.path)), entries: saved.files.map(({ path: file, size }) => ({ path: file, size })) };
    })().catch((e) => { builds.delete(id); throw e; });
    builds.set(id, promise); return promise;
  }
  async function validate(workspace, source) {
    if (source.engine === 'remotion') {
      await require('esbuild').build({ entryPoints: [path.join(workspace, source.entry)], bundle: true, write: false, platform: 'browser', jsx: 'automatic',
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
    return { path: name, content: await fsp.readFile(path.join(objectsDir, file.hash), 'utf8') };
  }
  async function editSource(id, input) {
    const meta = library.detail(await library.read(), id);
    if (!meta.source) throw fail('This is not a source project.');
    if (meta.versions.at(-1).id !== id) throw fail('Open the latest version before applying edits.', 409);
    if (!Array.isArray(input.edits) || !input.edits.length || input.edits.length > 30) throw fail('Provide between 1 and 30 exact source replacements.');
    const workspace = await materialize(id, path.join(cacheDir, 'mcp-edits', randomUUID()));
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
  }
  async function sceneContext(id, frame) {
    const { meta, snapshot: saved } = await manifest(id);
    const candidates = saved.files.filter((f) => /(?:scene|clip|composition|root|index|theme|standard|agents|claude)/i.test(f.path) && /\.(?:tsx?|jsx?|html|json|md)$/.test(f.path)).map((f) => f.path);
    let scenes = [];
    const sceneFile = saved.files.find((f) => /scenes\.json$/.test(f.path));
    if (sceneFile) {
      try { const value = JSON.parse(await fsp.readFile(path.join(objectsDir, sceneFile.hash), 'utf8')); if (Array.isArray(value)) scenes = value; } catch { /* optional context */ }
    }
    const scene = scenes.filter((s) => Number(s.from) <= frame).at(-1);
    return { engine: meta.source.engine, entry: meta.source.entry, compositionId: meta.source.compositionId, frame, fps: meta.video.fps, scene: scene || null, candidateFiles: candidates.slice(0, 30) };
  }
  return { snapshot, register, checkpoint, addVersion, manifest, materialize, build, validate, readSourceFile, editSource, sceneContext, cacheDir };
}

module.exports = { createSourceProjects, inside, isSecret };
