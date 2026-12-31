// Preview footage, copied once to this computer's own disk. A library on a USB drive can be too slow to play from:
// every cut and every scrub waits for the drive. Files are stored by content, so all versions of a video share one copy.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { createHash, randomUUID } = require('crypto');

const LIMIT_BYTES = 4 * 1024 ** 3, KEEP_FREE_BYTES = 8 * 1024 ** 3, MIN_BYTES = 16 * 1024;

function defaultDir(home = os.homedir()) {
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Caches', 'VibeMotion', 'media');
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'VibeMotion', 'media');
  return path.join(process.env.XDG_CACHE_HOME || path.join(home, '.cache'), 'VibeMotion', 'media');
}

function createMediaCache({ storage, dir = defaultDir(), limitBytes = LIMIT_BYTES, keepFreeBytes = KEEP_FREE_BYTES, sameDisk, log = console.log }) {
  const ready = new Map(); // hash -> size, for files that are complete
  let queue = [], working = null, reading = 0, loaded = null;

  const load = () => loaded ||= (async () => {
    await fsp.mkdir(dir, { recursive: true });
    for (const name of await fsp.readdir(dir)) {
      if (/^[a-f0-9]{64}$/.test(name)) ready.set(name, (await fsp.stat(path.join(dir, name))).size);
      else if (name.endsWith('.part')) await fsp.rm(path.join(dir, name), { force: true }); // copy cut off by a shutdown
    }
  })();
  // Useful only when the library is on another disk than the user's home folder.
  async function wanted() {
    if (process.env.VIBEMOTION_MEDIA_CACHE === '0') return false;
    if (sameDisk !== undefined) return !sameDisk;
    try { return (await fsp.stat(storage.objects)).dev !== (await fsp.stat(os.homedir())).dev; } catch { return false; }
  }
  async function makeRoom(size) {
    const free = await fsp.statfs(dir).then((s) => s.bavail * s.bsize, () => 0);
    let used = [...ready.values()].reduce((a, b) => a + b, 0), spare = free - keepFreeBytes;
    const files = await Promise.all([...ready].map(async ([hash, bytes]) => ({ hash, bytes, at: (await fsp.stat(path.join(dir, hash)).catch(() => ({ mtimeMs: 0 }))).mtimeMs })));
    for (const old of files.sort((a, b) => a.at - b.at)) {
      if (used + size <= limitBytes && size <= spare) break;
      ready.delete(old.hash); await fsp.rm(path.join(dir, old.hash), { force: true }); used -= old.bytes; spare += old.bytes;
    }
    return used + size <= limitBytes && size <= spare;
  }
  async function copy({ hash, size }) {
    if (ready.has(hash) || !await makeRoom(size)) return;
    const part = path.join(dir, `${hash}.${randomUUID()}.part`);
    try {
      const out = await fsp.open(part, 'w');
      let bytes = 0;
      try {
        for await (const chunk of fs.createReadStream(path.join(storage.objects, hash), { highWaterMark: 1024 * 1024 })) {
          await out.write(chunk); bytes += chunk.length;
          for (let i = 0; reading && i < 100; i++) await new Promise((r) => setTimeout(r, 20)); // a player waiting for the drive goes first
        }
      } finally { await out.close(); }
      if (bytes !== size) return;
      await fsp.rename(part, path.join(dir, hash)); ready.set(hash, size);
    } finally { await fsp.rm(part, { force: true }); }
  }
  // The project folder is often on this computer already. Its file is used when the content is exactly the saved one.
  async function copyNear({ hash, size, near }) {
    if (ready.has(hash)) return true;
    const stat = near && await fsp.stat(near).catch(() => null);
    if (stat?.size !== size || stat.dev !== (await fsp.stat(dir)).dev || !await makeRoom(size)) return false;
    const part = path.join(dir, `${hash}.${randomUUID()}.part`);
    try {
      await fsp.copyFile(near, part, fs.constants.COPYFILE_FICLONE);
      const sum = createHash('sha256'); for await (const chunk of fs.createReadStream(part, { highWaterMark: 1024 * 1024 })) sum.update(chunk);
      if (sum.digest('hex') !== hash) return false;
      await fsp.rename(part, path.join(dir, hash)); ready.set(hash, size); return true;
    } catch { return false; } finally { await fsp.rm(part, { force: true }); }
  }
  async function work() {
    while (queue.length) { const file = queue.shift(); try { await copy(file); } catch (e) { queue = []; log('  Footage cache: ' + e.message); } }
  }
  // Called when a preview opens. Files that are on this computer are ready when it returns; the rest is copied in the
  // background from the library's drive. The newest request goes first; footage of previews opened earlier waits.
  async function prepare(files) {
    if (!await wanted()) return;
    await load();
    const now = new Date(), next = files.filter((f) => f.size >= MIN_BYTES && f.size <= limitBytes / 2);
    for (const f of next) if (ready.has(f.hash)) await fsp.utimes(path.join(dir, f.hash), now, now).catch(() => ready.delete(f.hash));
    const far = []; for (const f of next) if (!await copyNear(f)) far.push(f);
    const hashes = new Set(next.map((f) => f.hash));
    queue = [...new Map(far.map((f) => [f.hash, f])).values(), ...queue.filter((f) => !hashes.has(f.hash))].slice(0, 200);
    working ||= work().finally(() => { working = null; });
  }
  const fileFor = (hash) => (ready.has(hash) ? path.join(dir, hash) : null);
  const forget = (hash) => ready.delete(hash);
  // Marks a read from the slow drive, so copying in the background waits for it.
  const slowRead = () => { reading++; let done = false; return () => { if (!done) { done = true; reading--; } }; };
  return { prepare, fileFor, forget, slowRead, idle: async () => { while (working) await working; } };
}

module.exports = { createMediaCache, defaultDir };
