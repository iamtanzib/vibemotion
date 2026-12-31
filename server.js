// Vibemotion Review — local review server. No dependencies, no cloud.
// Storage locations are in storage.js; the library folder layout is in library.js.
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { pipeline } = require('stream');
const zlib = require('zlib');
const { createLibrary, writeJson, fail, cleanPlace } = require('./library');
const { createSourceProjects, inside, isMacExtra } = require('./source-projects');
const { createCaptions } = require('./captions');
const { createColdOpen } = require('./cold-open');
const { createSettings } = require('./settings');
const { createAgent } = require('./agent');
const { createClaudeSessions } = require('./claude-session');
const { installIntegration } = require('./integrations');
const { discoverProjects } = require('./project-discovery');
const { createFolderPicker } = require('./folder-picker');
const chooseFolder = createFolderPicker();
const { createFrameGrabber } = require('./preview-capture');
const { startAutoUpdate } = require('./updater');
const { createCacheCleaner } = require('./cache-cleaner');
const { createPhoneCopies, isPhone } = require('./phone-copies');
const { createStorage } = require('./storage');
const { createOrganizer, rollBack } = require('./organize');
const { exportFolder, lastExport, notesSignature, renderFile } = require('./outputs');

const ROOT = __dirname;
const APP_DIR = path.join(ROOT, 'app');
const DATA_DIR = process.env.VIBEMOTION_DATA_DIR || ROOT;
const savedSettings = (() => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'local-settings.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; return {}; } })();
const storage = createStorage(DATA_DIR, savedSettings);
const library = createLibrary(storage.projects, storage);
const previewWarnings = new Map();
const START_PORT = Number(process.env.PORT) || 4747;
const sources = createSourceProjects({ appDir: ROOT, library });
const captions = createCaptions({ library, sources });
const coldOpen = createColdOpen({ library, sources });
const settings = createSettings(DATA_DIR);
const agent = createAgent({ appDir: ROOT, library, sources, settings, getBaseUrl: () => `http://localhost:${server.address().port}` });
const frames = createFrameGrabber({ getBaseUrl: () => `http://localhost:${server.address().port}` });
const claude = createClaudeSessions({ library, sources, getBaseUrl: () => `http://localhost:${server.address().port}` });

// No revision or render is queued or running.
async function jobsIdle() {
  const dir = storage.jobs;
  const names = await fsp.readdir(dir).catch(() => []);
  for (const name of names) if (name.endsWith('.json') && !isMacExtra(name)) {
    const job = JSON.parse(await fsp.readFile(path.join(dir, name), 'utf8').catch(() => '{}'));
    if (['queued', 'running'].includes(job.status)) return false;
  }
  return true;
}
const cacheCleaner = createCacheCleaner({ library, sources, isIdle: jobsIdle });
const organizer = createOrganizer({ library, settings, sources, isIdle: jobsIdle });

if (!storage.organized) fs.mkdirSync(storage.projects, { recursive: true });

const HAS_FFMPEG = spawnSync('ffmpeg', ['-version']).status === 0;
const HAS_FFPROBE = spawnSync('ffprobe', ['-version']).status === 0;
const phoneCopies = createPhoneCopies({ library, sources, enabled: HAS_FFMPEG && HAS_FFPROBE });
const sendSaved = (res, version) => { send(res, 200, version); return phoneCopies.ahead(version.id).catch((e) => console.error('Phone copies:', e.message)); };
const tidyPhoneCopies = () => phoneCopies.tidy().catch((e) => console.error('Phone copies:', e.message));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.avif': 'image/avif',
};

const safeId = (s) => /^[a-z0-9-]{6,64}$/i.test(s || '') ? s : null;
const safeName = (s) => String(s || '').replace(/[^a-z0-9._-]+/gi, '_').replace(/^\.+/, '').slice(0, 120) || 'file';
// Open a folder or URL: Finder/browser on macOS, the original Explorer/cmd call on Windows.
const openWith = (t, winCmd, winArgs) => process.platform === 'win32' ? spawn(winCmd, winArgs, { detached: true, windowsHide: winCmd === 'cmd' }) : process.platform === 'darwin' ? spawn('open', [t], { detached: true }) : null;

function send(res, code, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}

function readBody(req, limit = 200 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(file) { return JSON.parse(await fsp.readFile(file, 'utf8')); }

function run(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => resolve({ code, out, err }));
    p.on('error', (e) => resolve({ code: -1, out, err: String(e) }));
  });
}

async function probe(file) {
  if (!HAS_FFPROBE) return null;
  const r = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=width,height,r_frame_rate,avg_frame_rate,codec_name:format=duration', '-of', 'json', file]);
  if (r.code !== 0) return null;
  try {
    const j = JSON.parse(r.out); const s = j.streams[0];
    const rate = (str) => { const [a, b] = String(str || '0/1').split('/').map(Number); return b ? a / b : a; };
    let fps = rate(s.avg_frame_rate) || rate(s.r_frame_rate) || 30;
    const r2 = rate(s.r_frame_rate);
    if (r2 && Math.abs(r2 - fps) < 0.05) fps = r2;
    return { width: s.width, height: s.height, fps: Math.round(fps * 1000) / 1000, duration: Number(j.format.duration) || 0, codec: s.codec_name };
  } catch { return null; }
}

// Still pictures of an uploaded video: the card cover, and 100 small frames for hover previews. No video is encoded.
async function addPictures(dir, meta) {
  const src = path.join(dir, meta.video.playback), dur = meta.video.duration || 1, th = 160;
  await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(Math.min(1, dur / 3)), '-i', src,
    '-frames:v', '1', '-vf', 'scale=-2:360', '-q:v', '4', path.join(dir, 'thumb.jpg')]);
  if (fs.existsSync(path.join(dir, 'thumb.jpg'))) meta.thumb = 'thumb.jpg';
  if (dur > 600) return; // shortcut: reads every frame, so long videos get only a cover; sample keyframes if they need hover previews
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', src,
    '-vf', `fps=${(100 / dur).toFixed(5)},scale=-2:${th},tile=10x10`, '-frames:v', '1', '-q:v', '5', path.join(dir, 'sprite.jpg')]);
  if (r.code === 0) meta.video.sprite = { file: 'sprite.jpg', cols: 10, rows: 10, count: 100, th };
}

// Build a scrub-friendly proxy: H.264, keyframe every 10 frames, fast decode, faststart.
async function processProject(id) {
  const dir = await library.dirOf(id); // a video that is processing cannot be moved or renamed
  const meta = await readJson(path.join(dir, 'project.json'));
  const originalFps = meta.video.fps;
  const src = path.join(dir, meta.video.source);
  try {
    const info = await probe(src);
    if (info) Object.assign(meta.video, info);
    if (HAS_FFMPEG && process.env.VIBEMOTION_AUTO_PROXY === '1') {
      const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-map', '0:v:0', '-map', '0:a:0?',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-tune', 'fastdecode',
        '-g', '10', '-keyint_min', '10', '-sc_threshold', '0', '-pix_fmt', 'yuv420p',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-fps_mode', 'passthrough',
        '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', path.join(dir, 'proxy.mp4')]);
      if (r.code === 0) meta.video.playback = 'proxy.mp4';
      else { meta.video.playback = meta.video.source; meta.video.warning = 'Proxy failed: ' + r.err.split('\n').slice(-3).join(' '); }
    } else {
      meta.video.playback = meta.video.source;
    }
    if (HAS_FFMPEG) await addPictures(dir, meta);
    meta.status = 'ready';
  } catch (e) {
    meta.status = 'ready';
    meta.video.playback = meta.video.source;
    meta.video.warning = String(e.message || e);
  }
  // Keep comments the client may have saved meanwhile.
  await library.exclusive(async () => {
    // A project may have been deleted while FFmpeg was running.
    if (!fs.existsSync(path.join(dir, 'project.json'))) return;
    const current = await readJson(path.join(dir, 'project.json'));
    meta.comments = current.comments || [];
    meta.name = current.name;
    if (current.video.fps !== originalFps) meta.video.fps = current.video.fps;
    await writeJson(path.join(dir, 'project.json'), meta);
  });
}

// A browser downloads only six files at once from one address, and a paused video keeps its download open. Compositions
// with six clips left none for their audio, so previews waited until the player gave up. Short answers free the line.
const MEDIA_PART = 1024 * 1024, PHONE_PART = 256 * 1024; // a phone copy needs less for the same seconds of video, and opens sooner
function serveFile(req, res, file, immutable = false, name = file, part = MEDIA_PART) {
  fs.stat(file, (err, st) => {
    if (res.destroyed || res.writableEnded) return;
    if (err || !st.isFile()) return send(res, 404, { error: 'Not found' });
    const stream = (options) => {
      if (res.destroyed || res.writableEnded) return;
      const input = fs.createReadStream(file, options);
      try { pipeline(input, res, () => {}); }
      catch { input.destroy(); if (!res.destroyed) res.destroy(); }
    };
    const type = MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range, etag = `W/"${st.size}-${st.mtimeMs}"`, gzip = /javascript|css|json|svg|font\/[ot]tf/.test(type) && isPhone(req.headers['user-agent']) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (!range && !immutable) { // unchanged code is not sent again
      res.setHeader('ETag', etag);
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, { 'Cache-Control': 'no-cache' }); return res.end(); }
    }
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : st.size - 1;
      if (m && !m[1] && m[2]) { start = st.size - parseInt(m[2], 10); end = st.size - 1; }
      if (start >= st.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end();
      }
      end = Math.min(end, st.size - 1);
      if (immutable && m && m[1] && !m[2] && /^(?:video|audio)\//.test(type)) end = Math.min(end, start + part - 1); // the browser asks for the rest itself
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`,
        'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      stream({ start, end });
    } else if (gzip) { // the player code alone is about 1 MB
      res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip', 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      pipeline(fs.createReadStream(file), zlib.createGzip(), res, () => {});
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      stream();
    }
  });
}

// Footage already copied to this computer's disk plays from there; otherwise the library's drive serves it.
function serveSaved(req, res, hash, name) {
  const fast = sources.mediaCache.fileFor(hash);
  if (fast && fs.existsSync(fast)) return serveFile(req, res, fast, true, name);
  if (fast) sources.mediaCache.forget(hash);
  res.on('close', sources.mediaCache.slowRead());
  return serveFile(req, res, path.join(storage.objects, hash), true, name);
}

async function readRecent() { return readJson(storage.recent).catch(() => ({})); }
async function listProjects() {
  const [data, recent] = await Promise.all([library.read(), readRecent()]);
  return data.projects.map((project) => ({ ...library.summary(data, project), openedAt: recent[project.id] || 0 }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

async function uploadVersion(req, parentId) {
  // Validate the destination before accepting a potentially large upload.
  if (parentId) library.groupFor(await library.read(), parentId);
  const name = String(req.headers['x-filename'] ? decodeURIComponent(req.headers['x-filename']) : 'video.mp4').slice(0, 240);
  const ext = path.extname(name).toLowerCase();
  if (!['.mp4', '.mov', '.webm', '.m4v', '.mkv', '.avi'].includes(ext)) throw fail('Choose a supported video file.');
  const id = Date.now().toString(36) + '-' + require('crypto').randomBytes(5).toString('hex');
  const place = parentId ? undefined : cleanPlace(req.headers['x-place'] ? JSON.parse(decodeURIComponent(req.headers['x-place'])) : []);
  const dir = await library.stage(id), source = 'source' + ext;
  try {
    await new Promise((resolve, reject) => pipeline(req, fs.createWriteStream(path.join(dir, source)), (err) => err ? reject(err) : resolve()));
    if (!fs.statSync(path.join(dir, source)).size) throw fail('The uploaded video is empty.');
    return await library.exclusive(async () => {
      const data = await library.read();
      const project = parentId ? library.groupFor(data, parentId) : { id, name, createdAt: Date.now(), versionIds: [], ...(storage.organized ? { place } : {}) };
      const meta = { id, name, createdAt: Date.now(), updatedAt: Date.now(), status: 'processing',
        video: { source, playback: null, width: 0, height: 0, fps: 30, duration: 0 }, comments: [] };
      project.versionIds.push(id);
      if (!parentId) data.projects.push(project);
      data.versions.set(id, meta);
      await writeJson(path.join(dir, 'project.json'), meta);
      await library.save(data);
      processProject(id).catch((e) => console.error('process', e));
      return library.detail(data, id);
    });
  } catch (e) { await library.unstage(id); throw e; }
}

async function importVersions(id, incoming) {
  if (!Array.isArray(incoming.projectIds) || !incoming.projectIds.length || incoming.projectIds.some((v) => !safeId(v))) {
    throw fail('Select projects to group.');
  }
  return library.exclusive(async () => {
    const data = await library.read(), target = library.groupFor(data, id);
    const sources = [...new Set(incoming.projectIds)].map((sourceId) => library.groupFor(data, sourceId));
    if (sources.some((p) => p.id === target.id)) throw fail('A project cannot be added to itself.');
    if (storage.organized) library.requireSettled(data, [target, ...sources]);
    const ids = [...new Set([...target.versionIds, ...sources.flatMap((p) => p.versionIds)])];
    // Existing uploads become versions in their original upload order.
    target.versionIds = incoming.order === 'append' ? ids : ids.sort((a, b) => data.versions.get(a).createdAt - data.versions.get(b).createdAt || a.localeCompare(b));
    const sourceIds = new Set(sources.map((p) => p.id));
    data.projects = data.projects.filter((p) => !sourceIds.has(p.id));
    if (typeof incoming.name === 'string' && incoming.name.trim()) target.name = incoming.name.trim().slice(0, 120);
    await library.save(data);
    return library.detail(data, target.versionIds.at(-1));
  });
}

const showFolder = (target) => { openWith(target, 'explorer', [target]); return { ok: true, path: target }; };
async function reveal(id, what) {
  const meta = library.detail(await library.read(), id);
  if (what === 'code') {
    if (!meta.source) throw fail('This version is a video file without code.');
    // shortcut: these copies stay until someone deletes them; add them to cache-cleaner.js if they grow large.
    // A separate copy: edits here never change a saved version.
    const dir = path.join(storage.cache, 'opened-code', meta.id);
    if (!fs.existsSync(path.join(dir, '.vm-ready'))) await sources.materialize(meta.id, dir, { ownFiles: true });
    return showFolder(dir);
  }
  if (what === 'render') return showFolder(path.dirname(await renderFile({ library, id: meta.id })));
  return showFolder(storage.organized ? await library.homeOf(meta.projectId) : await library.dirOf(meta.id));
}

async function libraryApi(req, res, parts) {
  const body = req.method === 'GET' ? {} : JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString('utf8') || '{}');
  const route = req.method + ' ' + parts.slice(2).join('/'), planFile = path.join(DATA_DIR, 'library-plan.json');
  const state = async () => {
    const base = { organized: storage.organized, root: storage.root, suggestedRoot: path.join(path.dirname(path.resolve(DATA_DIR)), 'VibeMotion Library'), rendersDir: storage.rendersDir, cacheDir: storage.cache, customCache: !!storage.customCache, folders: [] };
    try { base.folders = (await library.read()).folders; } catch (e) { if (e.status !== 503) throw e; base.error = e.message; }
    if (!base.error) base.phoneCopies = await phoneCopies.summary();
    if (storage.organized) base.canUndo = !!await organizer.undoInfo();
    else base.plan = (await readJson(planFile).catch(() => ({}))).items || [];
    return base;
  };
  if (route === 'GET ') return send(res, 200, await state());
  if (route === 'GET task') return send(res, 200, organizer.task || {});
  if (route === 'PUT plan') {
    if (storage.organized) throw fail('The library is already organized. Use vibemotion_organize to move videos.', 409);
    if (!Array.isArray(body.items) || body.items.length > 2000) throw fail('The plan must be a list of projects.');
    const known = new Set((await library.read()).projects.map((p) => p.id));
    const items = body.items.map((i) => { if (!known.has(i?.id)) throw fail(`Unknown project ID: ${i?.id}`); return { id: i.id, name: String(i.name || '').slice(0, 120), place: cleanPlace(i.place) }; });
    await writeJson(planFile, { items }); return send(res, 200, { ok: true, items: items.length });
  }
  if (route === 'POST setup') { const result = await organizer.setUp(body); await fsp.rm(planFile, { force: true }); return send(res, 200, { ...result, ...await state() }); }
  if (route === 'POST undo') return send(res, 200, { ...await organizer.undo(), ...await state() });
  if (route === 'PUT locations') {
    let result = {};
    if (body.libraryDir) result = await organizer.setLibrary(body.libraryDir);
    else if (body.rendersDir !== undefined) result = await organizer.setRenders(body.rendersDir);
    else if (body.cacheDir !== undefined) result = await organizer.setCache(body.cacheDir);
    return send(res, 200, { ...result, ...await state() });
  }
  if (route === 'POST browse') { const folder = await chooseFolder('Choose where VibeMotion saves its files'); return send(res, 200, folder ? { path: body.kind === 'library' ? await organizer.target(folder) : folder } : { cancelled: true }); }
  if (route === 'POST folders') return send(res, 200, { place: await library.createFolder(body.place) });
  if (route === 'POST folders/move') { send(res, 200, { place: await library.moveFolder(body.from, body.to) }); return tidyPhoneCopies(); }
  if (route === 'POST folders/remove') { await library.removeFolder(body.place); return send(res, 200, { ok: true }); }
  if (route === 'POST phone-copies/clear') { await phoneCopies.clear(); return send(res, 200, await state()); }
  if (route === 'POST reveal') {
    storage.check();
    const place = cleanPlace(body.place), target = body.what === 'cache' ? storage.cache : body.what === 'phone' ? storage.phoneCopies : place.length ? library.placeDir(place) : storage.root;
    if (!fs.existsSync(target)) throw fail('Folder not found.', 404);
    return send(res, 200, showFolder(target));
  }
  return send(res, 404, { error: 'Unknown API route' });
}

async function writeExport(id, body) {
  const meta = library.detail(await library.read(), id);
  const dir = await exportFolder({ library, meta }), versionDir = await library.dirOf(id);
  await fsp.mkdir(dir, { recursive: true });
  for (const [rel, b64] of Object.entries(body.images || {})) {
    const clean = rel.split('/').map(safeName).join(path.sep);
    const target = path.join(dir, clean);
    if (!target.startsWith(dir)) continue;
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, Buffer.from(String(b64).replace(/^data:[^,]+,/, ''), 'base64'));
  }
  // Copy pasted reference images.
  for (const [rel, asset] of Object.entries(body.assets || {})) {
    const from = path.join(versionDir, 'assets', safeName(asset));
    const target = path.join(dir, rel.split('/').map(safeName).join(path.sep));
    if (!target.startsWith(dir) || !fs.existsSync(from)) continue;
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(from, target);
  }
  await fsp.writeFile(path.join(dir, 'REVIEW.md'), String(body.md || ''));
  await writeJson(path.join(dir, 'review.json'), { ...body.json, signature: notesSignature(meta) });
  return dir;
}

// A change must come from this app's own page: http here, or https when the phone opens it through Tailscale.
const fromThisApp = (req) => !req.headers.origin || [`http://${req.headers.host}`, `https://${req.headers.host}`].includes(req.headers.origin);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);
    const parts = p.split('/').filter(Boolean);

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      if (!fromThisApp(req)) return send(res, 403, { error: 'Only this app can make changes to the local library.' });
    }

    if (parts[0] === 'runtime' && parts[1] === 'hyperframes-runtime.js') { res.setHeader('Access-Control-Allow-Origin', '*'); return serveFile(req, res, path.join(ROOT, 'node_modules/hyperframes/dist/hyperframe.runtime.iife.js')); }
    if (parts[0] === 'runtime' && parts[1] === 'hyperframes-player.js') { res.setHeader('Access-Control-Allow-Origin', '*'); return serveFile(req, res, path.join(ROOT, 'node_modules/hyperframes/dist/hyperframes-player.global.js')); }
    if (parts[0] === 'runtime' && ['hyperframes-bridge.js', 'preview-seek.js', 'preview-warm.js', 'cold-open-live.js'].includes(parts[1])) { res.setHeader('Access-Control-Allow-Origin', '*'); return serveFile(req, res, path.join(ROOT, 'runtime', parts[1])); }
    if (parts[0] === 'capture' && safeId(parts[1])) {
      const channel = url.searchParams.get('channel');
      if (!/^[a-z0-9-]{6,64}$/i.test(channel || '')) throw fail('Invalid capture channel.');
      return send(res, 200, `<!doctype html><html><head><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;overflow:hidden;background:#08080a}</style></head><body><iframe id="preview" sandbox="allow-scripts" allow="autoplay" src="/preview/${parts[1]}/?channel=${channel}"></iframe><script>window.addEventListener('message',event=>{if(event.source===window&&event.origin===location.origin&&event.data?.channel==='${channel}'&&event.data.command)document.getElementById('preview').contentWindow.postMessage(event.data,'*')});</script></body></html>`, 'text/html; charset=utf-8');
    }
    // The same file has one address in all versions, so a phone downloads only what a new version changed.
    const footage = parts[0] === 'footage' && /^([a-f0-9]{64})(-small\d+)?(\.[a-z0-9]+)$/.exec(parts[1] || '');
    if (footage && /^(?:video|audio|image|font)\//.test(MIME[footage[3]])) {
      res.setHeader('Access-Control-Allow-Origin', '*'); // a preview is sent here too, and its sandbox has no origin
      const small = footage[2] && await phoneCopies.made(footage[1]);
      if (footage[2]) return small ? serveFile(req, res, small, true) : send(res, 404, { error: 'Not found' });
      return serveSaved(req, res, footage[1], 'file' + footage[3]);
    }
    if (parts[0] === 'preview' && safeId(parts[1])) {
      const id = parts[1];
      res.setHeader('Access-Control-Allow-Origin', '*');
      const built = await sources.build(id);
      if (parts[2] === 'preview.js') return serveFile(req, res, built.output);
      if (parts[2] === 'assets.json') return send(res, 200, { files: isPhone(req.headers['user-agent']) ? await phoneCopies.addresses(built) : built.entries });
      if (parts[2] === 'files') {
        const rel = parts.slice(3).join('/');
        if (!built.files.has(rel)) {
          if (!previewWarnings.has(id)) previewWarnings.set(id, new Set()); previewWarnings.get(id).add(rel);
          if (/\.(?:png|jpe?g|webp|gif|svg)$/i.test(rel)) {
            const label = rel.replace(/[<>&\"']/g, '').slice(-90);
            return send(res, 200, `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><rect width="640" height="640" fill="#263141"/><rect x="12" y="12" width="616" height="616" fill="none" stroke="#a9b9cc" stroke-dasharray="12 12"/><text x="320" y="290" text-anchor="middle" font-family="sans-serif" font-size="30" fill="#fff">Missing source image</text><text x="320" y="340" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#cad4df">${label}</text></svg>`, 'image/svg+xml');
          }
          return send(res, 404, { error: 'Snapshot asset not found: ' + rel });
        }
        const hash = built.files.get(rel), file = path.join(storage.objects, hash); // the saved file itself, not a copy
        if (built.meta.source.engine === 'hyperframes' && rel === built.meta.source.entry) {
          const html = (await fsp.readFile(file, 'utf8')).replace(/<head([^>]*)>/i, '<head$1><script>window.__timelines=window.__timelines||{};</script>');
          return send(res, 200, html, 'text/html; charset=utf-8');
        }
        const small = isPhone(req.headers['user-agent']) && await phoneCopies.fileFor({ hash, path: rel }, id);
        // A whole copy comes from its lasting address, so the phone does not download it again next time. Players ask for parts.
        if (small && !req.headers.range) { res.writeHead(302, { Location: phoneCopies.address(hash, small), 'Cache-Control': 'no-cache' }); return res.end(); }
        if (small) return serveFile(req, res, small, true, small, PHONE_PART);
        return serveSaved(req, res, hash, rel);
      }
      const channel = /^[a-z0-9-]{6,64}$/i.test(url.searchParams.get('channel') || '') ? url.searchParams.get('channel') : id;
      const bootstrap = JSON.stringify({ channel, compositionId: built.meta.source.compositionId, sourcePath: `/preview/${id}/files/${built.meta.source.entry}`, fps: built.meta.source.fps || 30 }).replace(/</g, '\\u003c');
      // The page builds its own addresses, so previews work over http on this computer and https from the phone.
      const script = `<script>window.__VM=${bootstrap};__VM.parentOrigin=location.origin;__VM.sourceUrl=location.origin+__VM.sourcePath;window.remotion_staticBase='/preview/${id}/files/public';window.addEventListener('error',e=>!e.message.startsWith('ResizeObserver loop')&&parent.postMessage({channel:window.__VM.channel,type:'vm:error',message:e.message},window.__VM.parentOrigin));</script>`;
      if (built.meta.source.engine === 'hyperframes') {
        return send(res, 200, `<!doctype html><html><head><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#08080a}hyperframes-player{display:block;width:100%;height:100%}</style>${script}<script src="/runtime/hyperframes-player.js"></script></head><body><hyperframes-player assets-loading-ui="none" runtime-src="/runtime/hyperframes-runtime.js"></hyperframes-player><script type="module" crossorigin="anonymous" src="/runtime/hyperframes-bridge.js"></script></body></html>`, 'text/html; charset=utf-8');
      }
      return send(res, 200, `<!doctype html><html><head><style>html,body,#preview{margin:0;width:100%;height:100%;overflow:hidden;background:#08080a;color:#eee;font:14px system-ui}</style>${script}</head><body><div id="preview"></div><script crossorigin="anonymous" src="/preview/${id}/preview.js"></script></body></html>`, 'text/html; charset=utf-8');
    }

    if (parts[0] === 'api') {
      // Other websites open in the same browser must not be able to change anything here.
      if (req.method !== 'GET' && !fromThisApp(req)) return send(res, 403, { error: 'Forbidden' });
      if (parts[1] === 'library') return await libraryApi(req, res, parts);
      if (p === '/api/settings' && req.method === 'GET') return send(res, 200, await settings.publicState());
      if (p === '/api/settings' && req.method === 'PUT') return send(res, 200, await settings.save(JSON.parse((await readBody(req)).toString('utf8'))));
      if (p === '/api/claude/status' && req.method === 'GET') return send(res, 200, await agent.status());
      if (p === '/api/claude/login' && req.method === 'POST') return send(res, 200, await agent.login());
      if (p === '/api/integrations/install' && req.method === 'POST') {
        const input = JSON.parse((await readBody(req)).toString('utf8'));
        return send(res, 200, await installIntegration(input.kind, { appDir: ROOT, baseUrl: `http://localhost:${server.address().port}`, binary: agent.binary }));
      }
      if (p === '/api/source-projects/browse' && req.method === 'POST') {
        const folder = await chooseFolder();
        return send(res, 200, folder ? await discoverProjects(folder) : { cancelled: true });
      }
      if (p === '/api/source-projects/discover' && req.method === 'POST') {
        const input = JSON.parse((await readBody(req, 8192)).toString('utf8'));
        return send(res, 200, await discoverProjects(input.path));
      }
      if (p === '/api/source-projects' && req.method === 'POST') return sendSaved(res, await sources.register(JSON.parse((await readBody(req)).toString('utf8'))));
      if (p === '/api/dictate' && req.method === 'POST') return send(res, 200, await settings.transcribe(await readBody(req, 25 * 1024 * 1024), req.headers['content-type'] || '', req.headers['x-provider']));
      if (parts[1] === 'jobs' && safeId(parts[2])) {
        if (parts.length === 3 && req.method === 'GET') return send(res, 200, await agent.readJob(parts[2]));
        if (parts[3] === 'retry' && req.method === 'POST') return send(res, 200, await agent.retry(parts[2]));
        if (parts[3] === 'cancel' && req.method === 'POST') return send(res, 200, await agent.cancel(parts[2]));
      }

      if (p === '/api/info') return send(res, 200, { app: 'vibemotion', version: '0.2.0', ffmpeg: HAS_FFMPEG, ffprobe: HAS_FFPROBE });
      if (p === '/api/projects' && req.method === 'GET') return send(res, 200, await listProjects());
      if (parts[1] === 'cold-open' && parts[2] === 'kit' && req.method === 'GET') return serveFile(req, res, coldOpen.kitFile(parts.slice(3).join('/')), false, p.replace(/\.mjs$/, '.js'));
      if (p === '/api/caption-templates' && req.method === 'GET') return send(res, 200, await captions.readTemplates());
      if (p === '/api/caption-templates' && req.method === 'PUT') return send(res, 200, await captions.saveTemplates(JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString('utf8'))));

      if (p === '/api/projects' && req.method === 'POST') return send(res, 200, await uploadVersion(req));

      const id = safeId(parts[2]);
      if (parts[1] === 'projects' && id) {
        library.groupFor(await library.read(), id);
        if (parts.length === 3 && req.method === 'GET') {
          const meta = library.detail(await library.read(), id);
          return send(res, 200, meta.video.source ? { ...meta, videoPath: path.join(await library.dirOf(meta.id), meta.video.source) } : meta);
        }
        if (parts[3] === 'organize' && req.method === 'POST') { send(res, 200, await library.organize(id, JSON.parse((await readBody(req)).toString('utf8')))); return tidyPhoneCopies(); }
        if (parts[3] === 'phone-copies' && req.method === 'POST') return send(res, 200, isPhone(req.headers['user-agent']) ? await phoneCopies.prepare(id) : { ready: true });
        if (parts[3] === 'opened' && req.method === 'POST') {
          const projectId = library.groupFor(await library.read(), id).id;
          await library.exclusive(async () => {
            const recent = Object.entries({ ...await readRecent(), [projectId]: Date.now() }).sort((a, b) => b[1] - a[1]).slice(0, 200);
            await writeJson(storage.recent, Object.fromEntries(recent));
          });
          return send(res, 200, { ok: true });
        }
        if (parts[3] === 'last-export' && req.method === 'GET') return send(res, 200, { last: await lastExport({ library, meta: library.detail(await library.read(), id) }) });
        if (parts[3] === 'reveal' && req.method === 'POST') return send(res, 200, await reveal(id, JSON.parse((await readBody(req)).toString('utf8') || '{}').what));
        if (parts[3] === 'versions' && parts.length === 4 && req.method === 'POST') {
          return send(res, 200, await uploadVersion(req, id));
        }
        if (parts[3] === 'versions' && parts[4] === 'import' && parts.length === 5 && req.method === 'POST') {
          return send(res, 200, await importVersions(id, JSON.parse((await readBody(req)).toString('utf8'))));
        }
        if (parts[3] === 'frame' && req.method === 'GET') {
          // One frame of a source version as a JPEG, for review exports (no video is encoded).
          const meta = library.detail(await library.read(), id);
          if (!meta.source) throw fail('Only source projects need frame capture.');
          const f = Math.max(0, Math.floor(Number(url.searchParams.get('f')) || 0));
          return send(res, 200, Buffer.from(await frames.grab(meta, f)), 'image/jpeg');
        }
        if (parts[3] === 'preview-warnings' && req.method === 'GET') return send(res, 200, { missing: [...(previewWarnings.get(id) || [])] });
        if (parts[3] === 'captions' && req.method === 'GET') return send(res, 200, await captions.read(id));
        if (parts[3] === 'captions' && req.method === 'PUT') {
          if ((await agent.list(id)).some((j) => j.status === 'running')) throw fail('Wait for the current job to finish.', 409);
          return send(res, 200, await captions.save(id, JSON.parse((await readBody(req, 16 * 1024 * 1024)).toString('utf8'))));
        }
        if (parts[3] === 'cold-open' && req.method === 'GET') return send(res, 200, await coldOpen.read(id));
        if (parts[3] === 'cold-open' && parts[4] === 'sound' && req.method === 'POST') { const wav = await coldOpen.hear(id, JSON.parse((await readBody(req, 16 * 1024 * 1024)).toString('utf8'))); res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length, 'Cache-Control': 'no-store' }); return res.end(wav); }
        if (parts[3] === 'cold-open' && parts[4] === 'export' && req.method === 'POST') return send(res, 200, await coldOpen.exportEdits(id, JSON.parse((await readBody(req, 16 * 1024 * 1024)).toString('utf8'))));
        if (parts[3] === 'cold-open' && req.method === 'PUT') {
          if ((await agent.list(id)).some((j) => j.status === 'running')) throw fail('Wait for the current job to finish.', 409);
          return send(res, 200, await coldOpen.save(id, JSON.parse((await readBody(req, 16 * 1024 * 1024)).toString('utf8'))));
        }
        if (parts[3] === 'source-file' && req.method === 'GET') return send(res, 200, await sources.readSourceFile(id, url.searchParams.get('path')));
        if (parts[3] === 'source-edits' && req.method === 'POST') {
          if ((await agent.list(id)).some((j) => j.status === 'running')) throw fail('Wait for the current job to finish.', 409);
          return send(res, 200, await sources.editSource(id, JSON.parse((await readBody(req)).toString('utf8'))));
        }
        if (parts[3] === 'checkpoint' && req.method === 'POST') return sendSaved(res, await sources.checkpoint(id, JSON.parse((await readBody(req)).toString('utf8') || '{}')));
        if (parts[3] === 'send-to-claude' && req.method === 'POST') return send(res, 200, await claude.send(id, JSON.parse((await readBody(req)).toString('utf8') || '{}')));
        if (parts[3] === 'live' && req.method === 'GET') return send(res, 200, await claude.state(id));
        if (parts[3] === 'events' && req.method === 'GET') {
          // Server-sent events: render progress reaches the page the moment the renderer reports it.
          const projectId = library.groupFor(await library.read(), id).id;
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write('retry: 1000\n\n');
          const onJob = (job) => { if (job.projectId !== projectId || res.writableEnded) return; const { packet, ...slim } = job; res.write(`event: job\ndata: ${JSON.stringify(slim)}\n\n`); };
          for (const job of agent.live.values()) onJob(job);
          const ping = setInterval(() => res.write(': ping\n\n'), 15000);
          agent.events.on('job', onJob);
          req.on('close', () => { clearInterval(ping); agent.events.off('job', onJob); });
          return;
        }
        if (parts[3] === 'claude-model' && req.method === 'GET') return send(res, 200, await claude.model(id));
        if (parts[3] === 'revisions' && req.method === 'GET') return send(res, 200, await agent.list(id));
        if (parts[3] === 'revisions' && req.method === 'POST') return send(res, 200, await agent.enqueue(id, JSON.parse((await readBody(req)).toString('utf8'))));
        if (parts[3] === 'context' && req.method === 'GET') {
          const meta = library.detail(await library.read(), id);
          return send(res, 200, await agent.context(id, meta.comments.filter((c) => c.kind !== 'keep')));
        }
        if (parts[3] === 'finalize' && req.method === 'POST') {
          const input = JSON.parse((await readBody(req)).toString('utf8') || '{}');
          if (input.render !== true) throw fail('Confirm Finalize & Render to create a video file.');
          if (previewWarnings.get(id)?.size) throw fail('Restore the missing source assets and refresh source before finalizing.', 409);
          return send(res, 200, await agent.finalize(id));
        }
        if (parts.length === 3 && req.method === 'PUT') {
          const incoming = JSON.parse((await readBody(req)).toString('utf8'));
          const updatedAt = await library.exclusive(async () => {
            const data = await library.read(), project = library.groupFor(data, id);
            const meta = data.versions.get(id);
            if (!meta) throw fail('Version not found.', 404);
            if (Array.isArray(incoming.comments)) { meta.comments = incoming.comments; if (meta.comments.length) meta.reviewed = true; } // reviewed: its version number stays if the notes are deleted
            if (incoming.previewMetadata && meta.source) {
              const v = incoming.previewMetadata;
              if (['fps','width','height','duration'].every((k) => Number.isFinite(v[k]) && v[k] > 0) && v.fps <= 240 && v.width <= 16384 && v.height <= 16384) Object.assign(meta.video, v);
            }
            if (incoming.fps && Number(incoming.fps) > 0) meta.video.fps = Number(incoming.fps);
            meta.updatedAt = Date.now();
            await writeJson(path.join(await library.dirOf(id), 'project.json'), meta);
            const name = incoming.projectName || incoming.name;
            if (typeof name === 'string' && name.trim() && name.trim() !== project.name) {
              if (storage.organized) library.requireSettled(data, [project]);
              project.name = name.trim().slice(0, 120);
              await library.save(data);
            }
            return meta.updatedAt;
          });
          return send(res, 200, { ok: true, updatedAt });
        }
        if (parts.length === 3 && req.method === 'DELETE') {
          const removed = await library.exclusive(async () => {
            const data = await library.read(), project = library.groupFor(data, id);
            if (project.versionIds.some((v) => data.versions.get(v).status === 'processing')) throw fail('Wait for video processing to finish before deleting this project.', 409);
            // An organized library moves the video to its Deleted folder when saved.
            if (!storage.organized) for (const versionId of project.versionIds) await fsp.rm(await library.dirOf(versionId), { recursive: true, force: true });
            data.projects = data.projects.filter((p) => p.id !== project.id);
            await library.save(data);
            return project.versionIds;
          });
          send(res, 200, { ok: true });
          for (const versionId of removed) await sources.evict(versionId).catch((e) => console.error('Preview cleanup:', e.message));
          return tidyPhoneCopies();
        }
        if (parts[3] === 'assets' && req.method === 'POST') {
          const buf = await readBody(req, 30 * 1024 * 1024);
          const type = String(req.headers['content-type'] || 'image/png');
          const ext = type.includes('jpeg') ? '.jpg' : type.includes('webp') ? '.webp' : type.includes('gif') ? '.gif' : '.png';
          const name = 'ref-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + ext;
          await fsp.writeFile(path.join(await library.dirOf(id), 'assets', name), buf);
          return send(res, 200, { name });
        }
        if (parts[3] === 'export' && req.method === 'POST') {
          const body = JSON.parse((await readBody(req)).toString('utf8'));
          const dir = await writeExport(id, body);
          return send(res, 200, { ok: true, dir });
        }
        if (parts[3] === 'open-folder' && req.method === 'POST') {
          const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
          const root = storage.organized ? storage.root : storage.reviews, target = path.resolve(String(body.dir || root));
          if (inside(root, target)) openWith(target, 'explorer', [target]);
          return send(res, 200, { ok: true });
        }
      }
      return send(res, 404, { error: 'Unknown API route' });
    }

    if (parts[0] === 'media' && safeId(parts[1]) && parts[2]) {
      const sub = parts.slice(2).map(safeName).join(path.sep);
      const dir = await library.dirOf(parts[1]), file = sub === 'final.mp4' ? await renderFile({ library, id: parts[1] }) : path.join(dir, sub);
      if (sub !== 'final.mp4' && !inside(dir, file)) return send(res, 403, { error: 'Forbidden' });
      return serveFile(req, res, file);
    }

    const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
    const file = path.join(APP_DIR, rel);
    if (!inside(APP_DIR, file)) return send(res, 403, { error: 'Forbidden' });
    return serveFile(req, res, file);
  } catch (e) {
    console.error(e);
    if (!res.headersSent && !res.destroyed) send(res, e.status || (e instanceof SyntaxError ? 400 : 500), { error: String(e.message || e) });
  }
});

function listen(port, tries = 0) {
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && tries < 10) listen(port + 1, tries + 1);
    else { console.error(e); process.exit(1); }
  });
  server.listen(port, '127.0.0.1');
}
server.once('listening', () => {
  const url = `http://localhost:${server.address().port}`;
  console.log(`\n  Vibemotion Review running at ${url}`);
  console.log(`  Everything is saved in ${storage.root}`);
  console.log('  Live source previews do not render videos. Finalize & Render creates the final file.');
  writeJson(path.join(DATA_DIR, '.server.json'), { url, pid: process.pid }).catch((e) => console.error('Local connection metadata:', e.message));
  agent.recover().catch((e) => console.error('Job recovery:', e.message));
  startAutoUpdate({ isIdle: jobsIdle });
  cacheCleaner.start();
  phoneCopies.start();
  // After the library, because both read the same drive and the home screen comes first.
  library.read().then(() => sources.warm()).catch((e) => console.error('Preview warm-up:', e.message));
  setInterval(() => sources.checkHelper().catch((e) => console.error('Preview helper:', e.message)), 10 * 60 * 1000).unref();
  if (process.argv.includes('--open')) openWith(url, 'cmd', ['/c', 'start', '', url]);
});
rollBack(DATA_DIR, storage.organized ? storage.root : '').then((undone) => { if (undone) console.log('  An interrupted library setup was put back.'); listen(START_PORT); })
  .catch((e) => { console.error('Library setup was interrupted and could not be put back:', e.message); process.exit(1); });
