// Small copies of preview footage, played only by phones: six 10 Mb/s videos at once are too much for a phone and its connection.
// Cache/Phone Copies/<Client>/<Project>/<Section>/<Video>/<file> <hash>.mp4, plus index.json. The saved footage, the computer's
// previews and final renders never use them. Each file is made once by content, so all versions of a video share it, and
// everything here can be deleted at any time: the next phone preview makes it again.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { writeJson, folderName, removeEmpty } = require('./library');

const RECIPE = 2; // raise it when the encoder settings change: older copies are then replaced
const LIMIT_BYTES = 3e9, KEEP_FREE_BYTES = 1024 ** 3, UNUSED_MS = 30 * 24 * 60 * 60 * 1000, IN_USE_MS = 60 * 60 * 1000;
const VIDEO = /\.(?:mp4|mov|m4v|webm)$/i, SOUND = /\.wav$/i, CODE = /\.(?:tsx?|jsx?|html|css|json)$/i;
const OURS = / [0-9a-f]{8}\.(?:mp4|m4a|webm)$/, CLEAR = /\.webm$/i;
const LONG_SIDE = 960, SMALL_ENOUGH = 0.9e6; // pixels; bits per second

const SMALLER = `scale='if(gte(iw,ih),min(${LONG_SIDE},iw),-2)':'if(gte(iw,ih),-2,min(${LONG_SIDE},ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2`;

const isPhone = (userAgent) => /Android|iPhone|iPad|Mobile/i.test(userAgent || '');

function exec(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').at(-1) || `${command} stopped with code ${code}`))));
  });
}

function createPhoneCopies({ library, sources, enabled = true, limitBytes = LIMIT_BYTES, keepFreeBytes = KEEP_FREE_BYTES, log = console.log }) {
  const { storage } = library;
  const root = () => storage.phoneCopies, indexFile = () => path.join(root(), 'index.json');
  // hash -> { file, size, project, used }. file is relative to the folder; an empty one means the saved footage is light enough.
  let files = new Map(), loadedFrom = '', saving = null, pending = Promise.resolve();
  const making = new Map(), failed = new Set(), parts = new Set(), plans = new Map();
  const inOrder = (work) => { const next = pending.then(work); pending = next.catch(() => {}); return next; };

  async function load() {
    storage.check();
    if (loadedFrom === root()) return;
    const from = root(), saved = await fsp.readFile(path.join(from, 'index.json'), 'utf8').then(JSON.parse).catch(() => ({}));
    if (loadedFrom === from) return;
    files = new Map(saved.recipe === RECIPE ? Object.entries(saved.files || {}) : []); loadedFrom = from;
  }
  async function saveIndex() {
    clearTimeout(saving); saving = null;
    if (loadedFrom !== root()) return; // the library moved: its index moved with it
    await fsp.mkdir(root(), { recursive: true });
    await writeJson(indexFile(), { recipe: RECIPE, files: Object.fromEntries(files) });
  }
  function use(entry) {
    entry.used = Date.now();
    saving ??= setTimeout(() => inOrder(saveIndex).catch((e) => log('  Phone copies: ' + e.message)), 5000).unref();
  }

  const folderOf = (project) => path.join(...(project.place?.length ? project.place : ['Inbox']), folderName(project.name) || 'Untitled');
  async function place(id) { const project = library.groupFor(await library.read(), id); return { project: project.id, folder: folderOf(project) }; }

  // ---------- making ----------
  // WebM stays WebM, because it can be transparent. ProRes stays as it is: H.264 has no transparency.
  async function inspect(source, name) {
    const info = JSON.parse(await exec('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name:stream_tags=alpha_mode:format=duration,bit_rate', '-of', 'json', source]));
    const video = info.streams.find((s) => s.codec_type === 'video'), duration = Number(info.format.duration) || 0;
    const heavy = duration > 0 && (Number(info.format.bit_rate) > SMALL_ENOUGH || SOUND.test(name));
    const codec = video?.codec_name, tags = Object.entries(video?.tags || {});
    return { duration, codec, clear: tags.some(([key, value]) => /^alpha_mode$/i.test(key) && value === '1'), worth: heavy && (SOUND.test(name) ? !video : (CLEAR.test(name) ? ['vp8', 'vp9'] : ['h264', 'hevc']).includes(codec)) };
  }
  function encode(source, target, name, { codec, clear }) {
    if (CLEAR.test(name)) return exec('ffmpeg', ['-v', 'error', '-y', '-c:v', codec === 'vp9' ? 'libvpx-vp9' : 'libvpx', '-i', source, '-map', '0:v:0', '-map', '0:a:0?', '-vf', SMALLER, // only these decoders read the transparency
      '-c:v', 'libvpx-vp9', '-pix_fmt', clear ? 'yuva420p' : 'yuv420p', '-auto-alt-ref', '0', '-crf', '40', '-b:v', '500k', '-g', '48', '-row-mt', '1', '-cpu-used', '4', '-fps_mode', 'passthrough', '-c:a', 'libopus', '-b:a', '64k', target]);
    const picture = ['-map', '0:v:0', '-map', '0:a:0?', '-vf', SMALLER,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '32', '-maxrate', '500k', '-bufsize', '1000k', '-g', '48', '-pix_fmt', 'yuv420p', '-fps_mode', 'passthrough', '-c:a', 'aac', '-b:a', '64k'];
    return exec('ffmpeg', ['-v', 'error', '-y', '-i', source, ...(SOUND.test(name) ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '96k'] : picture), '-movflags', '+faststart', target]);
  }
  let running = 0; const waiting = [];
  async function turn(work) { // two at a time: more only makes each one slower
    if (running >= 2) await new Promise((r) => waiting.push(r)); else running++;
    try { return await work(); } finally { if (waiting.length) waiting.shift()(); else running--; }
  }
  async function make({ hash, path: name }, id) {
    const source = path.join(storage.objects, hash), { size } = await fsp.stat(source), info = await inspect(source, name), { duration, worth } = info;
    const keep = async (entry) => inOrder(async () => { files.set(hash, entry); await saveIndex(); return entry; });
    if (!worth) return keep({ file: '', size: 0, project: '', used: Date.now() });
    const base = root(), ext = SOUND.test(name) ? '.m4a' : CLEAR.test(name) ? '.webm' : '.mp4', part = path.join(base, `.part-${randomUUID()}${ext}`);
    await fsp.mkdir(base, { recursive: true });
    const disk = await fsp.statfs(base);
    if (disk.bavail * disk.bsize < keepFreeBytes) throw new Error('the drive is almost full, so the phone plays the full-size footage.');
    parts.add(path.basename(part));
    try {
      await encode(source, part, name, info);
      const made = (await fsp.stat(part)).size, copy = await inspect(part, name);
      if (Math.abs(copy.duration - duration) > 0.25) throw new Error(`the copy of ${name} has another length, so it is not used.`);
      if (made > size * 0.8) return await keep({ file: '', size: 0, project: '', used: Date.now() });
      const home = await place(id), stem = folderName(path.basename(name, path.extname(name))) || 'footage';
      const file = path.join(home.folder, `${stem} ${hash.slice(0, 8)}${ext}`);
      if (base !== root()) throw new Error('the library moved while a copy was being made.');
      return await inOrder(async () => {
        await fsp.mkdir(path.join(base, home.folder), { recursive: true });
        await fsp.rename(part, path.join(base, file));
        const entry = { file, size: made, project: home.project, used: Date.now() };
        files.set(hash, entry); await shrink(); await saveIndex();
        return entry;
      });
    } finally { await fsp.rm(part, { force: true }); parts.delete(path.basename(part)); }
  }
  // One answer per file for as long as the app runs: a player must never get two different files behind one address.
  async function ensure(asset, id) {
    await load();
    const known = files.get(asset.hash);
    if (known && (!known.file || fs.existsSync(path.join(root(), known.file)))) return known;
    if (failed.has(asset.hash)) return null;
    if (!making.has(asset.hash)) making.set(asset.hash, turn(() => make(asset, id)).catch((e) => { failed.add(asset.hash); log('  Phone copies: ' + e.message); return null; }).finally(() => making.delete(asset.hash)));
    return making.get(asset.hash);
  }

  // The footage this version's code names. Names put together in code are not found here; those copies are made when played.
  async function planFor(id) {
    if (plans.has(id)) return plans.get(id);
    const { assets, files: all } = await sources.build(id);
    const media = assets.filter((f) => VIDEO.test(f.path) || SOUND.test(f.path)), code = [];
    for (const [name, hash] of all) if (CODE.test(name)) {
      const file = path.join(storage.objects, hash);
      if ((await fsp.stat(file).catch(() => null))?.size < 2 * 1024 * 1024) code.push(await fsp.readFile(file, 'utf8'));
    }
    const plan = [...new Map(media.filter((f) => code.some((text) => text.includes(path.posix.basename(f.path)))).map((f) => [f.hash, f])).values()];
    plans.set(id, plan); if (plans.size > 50) plans.delete(plans.keys().next().value);
    return plan;
  }
  // Starts what is missing and says how far it is. The phone asks again until it is ready.
  async function prepare(id) {
    if (!enabled) return { ready: true };
    await load();
    const plan = await planFor(id), settled = (f) => !making.has(f.hash) && (failed.has(f.hash) || files.has(f.hash));
    for (const asset of plan) ensure(asset, id).then((entry) => entry && use(entry)).catch((e) => log('  Phone copies: ' + e.message));
    await new Promise((r) => setTimeout(r, 0));
    const done = plan.filter(settled).length;
    return { ready: done === plan.length, done, total: plan.length };
  }
  // After a save, so the phone does not wait for new footage. Only for people who open videos on a phone.
  async function ahead(id) { if (!enabled) return; await load(); if (files.size) await prepare(id); }
  // The small copy to play in place of a saved file, or null to play the saved file itself.
  async function fileFor(asset, id) {
    if (!enabled || !(VIDEO.test(asset.path) || SOUND.test(asset.path))) return null;
    const entry = await ensure(asset, id);
    if (!entry?.file) return null;
    use(entry);
    return path.join(root(), entry.file);
  }
  const address = (hash, file) => `/footage/${hash}-small${RECIPE}${path.extname(file)}`; // a new recipe gets new addresses: phones keep files for a year
  // The film's files for a phone, with the size it will download. Without an address (no copy could be made) the preview's own one is used.
  async function addresses({ entries, files: hashes }) {
    await load();
    return entries.map((f) => {
      const hash = hashes.get(f.path), entry = files.get(hash);
      if (!entry && enabled && (VIDEO.test(f.path) || SOUND.test(f.path))) return f;
      return { ...f, size: entry?.file ? entry.size : f.size, url: entry?.file ? address(hash, entry.file) : `/footage/${hash}${path.extname(f.path).toLowerCase()}` };
    });
  }
  async function made(hash) {
    await load(); const entry = files.get(hash), file = entry?.file && path.join(root(), entry.file);
    if (!file || !fs.existsSync(file)) return null;
    use(entry); return file;
  }

  // ---------- storage ----------
  const total = () => [...files.values()].reduce((sum, f) => sum + f.size, 0);
  async function drop(hash) { const entry = files.get(hash); files.delete(hash); if (entry?.file) await fsp.rm(path.join(root(), entry.file), { force: true }); }
  async function shrink() {
    for (const [hash, entry] of [...files].filter(([, f]) => f.file).sort((a, b) => a[1].used - b[1].used)) {
      if (total() <= limitBytes || Date.now() - entry.used < IN_USE_MS) return;
      await drop(hash);
    }
  }
  // Keeps the folders like the library: follows renamed and moved videos, and removes copies of deleted videos, copies no phone
  // played for a month, and leftovers of an interrupted run.
  const tidy = () => inOrder(async () => {
    await load();
    if (!fs.existsSync(root())) return;
    const homes = new Map((await library.read()).projects.map((p) => [p.id, folderOf(p)]));
    for (const [hash, entry] of [...files]) {
      if (Date.now() - entry.used > UNUSED_MS || (entry.file && !homes.has(entry.project)) || (entry.file && !fs.existsSync(path.join(root(), entry.file)))) { await drop(hash); continue; }
      const file = entry.file && path.join(homes.get(entry.project), path.basename(entry.file));
      if (file === entry.file) continue;
      await fsp.mkdir(path.join(root(), path.dirname(file)), { recursive: true });
      fs.renameSync(path.join(root(), entry.file), path.join(root(), file)); entry.file = file; // together, so a phone that is playing finds it
    }
    const known = new Set([...files.values()].map((f) => f.file));
    for (const found of await fsp.readdir(root(), { recursive: true })) {
      const name = path.basename(found);
      if ((OURS.test(name) && !known.has(found)) || (name.startsWith('.part-') && !parts.has(name))) await fsp.rm(path.join(root(), found), { force: true });
    }
    await shrink(); await saveIndex(); await removeEmpty(root());
  });
  const clear = () => inOrder(async () => { await load(); for (const hash of [...files.keys()]) await drop(hash); failed.clear(); if (fs.existsSync(root())) { await saveIndex(); await removeEmpty(root()); } });
  async function summary() { await load(); return { files: [...files.values()].filter((f) => f.file).length, bytes: total(), limitBytes }; }
  function start({ delayMs = 3 * 60 * 1000, intervalMs = 6 * 60 * 60 * 1000 } = {}) {
    const tick = () => tidy().catch((e) => log('  Phone copies: ' + e.message));
    setTimeout(tick, delayMs).unref(); setInterval(tick, intervalMs).unref();
  }
  return { prepare, ahead, fileFor, address, addresses, made, tidy, clear, summary, start };
}

module.exports = { createPhoneCopies, isPhone };
