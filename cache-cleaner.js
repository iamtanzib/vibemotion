// Keeps the unpacked preview copies in runtime-cache under a size limit, least recently opened first.
// Only copies that can be rebuilt from projects/ and source-objects/ are removed. Agent and job work copies are never touched.
const fs = require('fs').promises;
const path = require('path');

const LIMIT_BYTES = 10 * 1024 ** 3;
const RECENT_MS = 24 * 60 * 60 * 1000;
const OFF_FILE = 'cleanup.off'; // create this file in runtime-cache to turn automatic cleanup off
const VERSION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function createCacheCleaner({ library, sources, isIdle = async () => true, limitBytes = LIMIT_BYTES, log = console.log }) {
  const { storage } = library; // locations can change while running
  let sweeping = null;

  // Bytes only this copy uses (hard-linked media also belongs to source-objects), and every file for the safety check.
  async function inspect(id) {
    const root = path.join(storage.cache, id), files = [];
    let bytes = 0;
    async function visit(dir) {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { await visit(file); continue; }
        if (!entry.isFile()) continue;
        const stat = await fs.lstat(file);
        if (stat.nlink === 1) bytes += stat.size;
        files.push({ path: path.relative(root, file).split(path.sep).join('/'), size: stat.size, mtimeMs: stat.mtimeMs, linked: stat.nlink > 1 });
      }
    }
    await visit(root);
    const ready = await fs.stat(path.join(root, 'workspace', '.vm-ready')).catch(() => null);
    return { id, bytes, files, ready };
  }

  // True only when the copy holds nothing of its own and every saved file needed to rebuild it is present.
  async function rebuildable({ id, files, ready }, objects) {
    if (!ready) return false;
    let saved;
    try {
      JSON.parse(await fs.readFile(path.join(await library.dirOf(id), 'project.json'), 'utf8'));
      saved = new Map(JSON.parse(await fs.readFile(path.join(await library.dirOf(id), 'snapshot.json'), 'utf8')).files.map((f) => ['workspace/' + f.path, f]));
    } catch { return false; }
    for (const { hash, size } of saved.values()) {
      if (!objects.has(hash)) objects.set(hash, await fs.stat(path.join(storage.objects, hash)).then((s) => s.size, () => -1));
      if (objects.get(hash) !== size) return false;
    }
    return files.every((file) => {
      if (['preview.js', 'workspace/.vm-ready'].includes(file.path) || /^(?:\.DS_Store$|\._)/.test(path.posix.basename(file.path))) return true;
      return saved.get(file.path)?.size === file.size && (file.linked || file.mtimeMs <= ready.birthtimeMs + 2000);
    });
  }

  async function run({ dryRun = false } = {}) {
    const result = { total: 0, freed: 0, removed: [], kept: [] };
    const names = await fs.readdir(storage.cache).catch((e) => { if (e.code === 'ENOENT') return []; throw e; });
    if (!dryRun) {
      if (names.includes(OFF_FILE)) return result;
      // Finish removals that a shutdown interrupted.
      for (const name of names) if (name.startsWith('trash-')) await fs.rm(path.join(storage.cache, name), { recursive: true, force: true });
    }
    const copies = [];
    for (const id of names) if (VERSION_ID.test(id)) {
      const copy = await inspect(id).catch(() => null); // changed while scanning: look again next time
      if (copy) { copies.push(copy); result.total += copy.bytes; }
    }
    const objects = new Map(), usedAt = (copy) => copy.ready?.mtimeMs ?? Infinity;
    for (const copy of copies.sort((a, b) => (usedAt(a) < usedAt(b) ? -1 : 1))) {
      if (result.total - result.freed <= limitBytes) break;
      if (!copy.bytes || Date.now() - usedAt(copy) < RECENT_MS) continue;
      if (!await rebuildable(copy, objects)) { result.kept.push(copy.id); continue; }
      if (!dryRun) {
        if (!await isIdle()) break;
        if (!await sources.evict(copy.id, { unusedForMs: RECENT_MS })) continue;
      }
      result.freed += copy.bytes; result.removed.push({ id: copy.id, bytes: copy.bytes, usedAt: usedAt(copy) });
    }
    if (!dryRun && result.removed.length) log(`  Cleaned ${result.removed.length} old preview copies (${(result.freed / 1024 ** 3).toFixed(1)} GB). They rebuild when opened.`);
    return result;
  }
  const sweep = (options) => sweeping ||= run(options).finally(() => { sweeping = null; });

  function start({ delayMs = 2 * 60 * 1000, intervalMs = 6 * 60 * 60 * 1000 } = {}) {
    const tick = () => sweep().catch((e) => log('  Cache cleanup: ' + e.message));
    setTimeout(tick, delayMs).unref();
    setInterval(tick, intervalMs).unref();
  }
  return { sweep, start };
}

module.exports = { createCacheCleaner, OFF_FILE };
