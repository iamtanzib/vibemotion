// Sets up, moves and opens library folders. The first setup sorts existing projects into Clients/ and can be undone.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { randomUUID } = require('crypto');
const { MARKER } = require('./storage');
const { writeJson, fail, cleanPlace, folderName, freeName, versionFolder, numberVersions, saveFolders } = require('./library');
const { copyChecked } = require('./move-file');
const { findExports, renderName } = require('./outputs');

const README = `# VibeMotion Library

Clients/<Client>/<Project>/<Section>/<Video>/
  video.json      name, status and version order (managed by VibeMotion)
  Versions/V01/   notes, reference images and the uploaded video, or the list of code files (snapshot.json)
  Renders/        finished videos
  Reviews/        exported notes: open REVIEW.md
Inbox/            videos without a client yet
Deleted/          videos deleted in VibeMotion; empty it whenever you like
System/           shared source files, cache, jobs and temporary files; do not edit

Rename or move client, project, section and video folders freely, here or in VibeMotion.
Do not rename anything inside a video folder.
Code is stored once in "System/Source Files" and shared by all versions. To get a version's code as normal files, open it in
VibeMotion and choose "Open code in Finder".

Agents: use the vibemotion MCP tools (vibemotion_library, vibemotion_organize) instead of moving files yourself.
`;
const journalFile = (dataDir) => path.join(dataDir, '.library-migration.json');
const isEmpty = async (dir) => (await fsp.readdir(dir).catch((e) => { if (e.code === 'ENOENT') return []; throw e; })).every((n) => n === '.DS_Store');
const isLibrary = (dir) => fs.existsSync(path.join(dir, MARKER));
const inside = (root, file) => { const rel = path.relative(root, file); return !rel || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
async function existingParent(dir) { while (!fs.existsSync(dir)) dir = path.dirname(dir); return dir; }
const sameDisk = async (a, b) => (await fsp.stat(await existingParent(a))).dev === (await fsp.stat(await existingParent(b))).dev;
const PREVIEW_COPY = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// A setup that was cut off is put back before anything reads the library.
async function rollBack(dataDir, current = '') {
  let journal;
  try { journal = JSON.parse(await fsp.readFile(journalFile(dataDir), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
  const finished = journal.undo ? !current : current === journal.root;
  if (finished) { await fsp.rm(journalFile(dataDir)); return false; }
  if (!journal.copied) for (const { from, to } of [...journal.moves].reverse()) {
    if (fs.existsSync(to) && !fs.existsSync(from)) { await fsp.mkdir(path.dirname(from), { recursive: true }); await fsp.rename(to, from); }
  }
  // The folder was empty before setup, so what is left was written by setup.
  if (!journal.undo && fs.existsSync(journal.root)) await fsp.rename(journal.root, `${journal.root} (cancelled ${Date.now()})`);
  await fsp.rm(journalFile(dataDir));
  return true;
}

function createOrganizer({ library, settings, sources, isIdle }) {
  const { storage } = library, { dataDir } = storage;
  let task = null;

  async function target(input) {
    if (typeof input !== 'string' || !path.isAbsolute(input)) throw fail('Choose a folder.');
    const chosen = path.resolve(input);
    if (/^\/Volumes\/[^/]+/.test(chosen) && !fs.existsSync(chosen.match(/^\/Volumes\/[^/]+/)[0])) throw fail('That drive is not connected.', 404);
    // A folder with other things in it gets its own subfolder.
    const root = isLibrary(chosen) || await isEmpty(chosen) ? chosen : path.join(chosen, 'VibeMotion Library');
    if (!isLibrary(root) && !await isEmpty(root)) throw fail(`${root} already has other files in it. Choose an empty folder.`, 409);
    for (const dir of [storage.projects, storage.objects, storage.cache, storage.reviews, storage.jobs]) if (inside(dir, root)) throw fail('Choose a folder outside VibeMotion’s own data.');
    return root;
  }
  async function idle(data) {
    if (library.saving) throw fail('Wait until the current upload or version is saved.', 409);
    if (!await isIdle()) throw fail('Wait for the running revision or render to finish.', 409);
    if ([...data.versions.values()].some((v) => v.status === 'processing')) throw fail('Wait for video processing to finish.', 409);
  }
  async function switchTo(change) {
    const next = { ...await settings.locations(), ...change };
    await settings.saveLocations(next); storage.use(next); sources.reset();
  }
  async function skeleton(root) {
    for (const dir of ['Clients', 'Inbox', 'System/Temp']) await fsp.mkdir(path.join(root, dir), { recursive: true });
    await fsp.writeFile(path.join(root, 'README.md'), README);
  }
  const run = (label, work) => {
    if (task) throw fail(`Wait: ${task.label}.`, 409);
    task = { label, done: 0, total: 0 };
    return library.exclusive(async () => { storage.lock = label; try { return await work(); } finally { storage.lock = ''; } }).finally(() => { task = null; });
  };

  // items: [{ id, place: [client, project, section], name }]. Items with the same place and name become versions of one video.
  function group(data, items) {
    const byId = new Map((Array.isArray(items) ? items : []).map((i) => [i.id, i])), groups = new Map();
    for (const project of data.projects) {
      const item = byId.get(project.id) || {}, place = cleanPlace(item.place), name = String(item.name || project.name).trim().slice(0, 120);
      const key = place.length ? [...place, folderName(name)].join('\0').toLowerCase() : project.id;
      if (!groups.has(key)) groups.set(key, { place, name, members: [] });
      groups.get(key).members.push(project);
    }
    for (const g of groups.values()) {
      g.members.sort((a, b) => a.createdAt - b.createdAt);
      // The newest version must be live code if there is any, or Claude could not revise the video.
      const live = g.members.findLastIndex((p) => data.versions.get(p.versionIds.at(-1)).source);
      if (live >= 0) g.members.push(...g.members.splice(live, 1));
      const main = g.members.at(-1);
      Object.assign(g, { id: main.id, createdAt: g.members[0].createdAt, stage: '', versionIds: g.members.flatMap((p) => p.versionIds) });
    }
    return [...groups.values()];
  }

  async function setUp({ root: input, items }) {
    if (storage.organized) throw fail('Your library is already organized.', 409);
    const root = await target(input);
    if (isLibrary(root)) return run('Opening library', () => switchTo({ libraryDir: root }));
    return run('Organizing your library', async () => {
      const data = await library.read(); await idle(data);
      const move = await sameDisk(dataDir, root), created = [], moves = [], taken = new Map(), sys = (...p) => path.join(root, 'System', ...p);
      // Names are planned in memory, so nothing changes on disk until the full list of moves is saved.
      const free = (dir, name) => { const used = taken.get(dir) || taken.set(dir, new Set()).get(dir); let next = name; for (let n = 2; used.has(next.toLowerCase()); n++) next = name.replace(/(\.mp4)?$/, ` (${n})$1`); used.add(next.toLowerCase()); return next; };
      const homes = new Map();
      for (const g of group(data, items)) {
        const parent = g.place.length ? path.join(root, 'Clients', ...g.place) : path.join(root, 'Inbox'), folder = free(parent, folderName(g.name) || 'Untitled'), dir = path.join(parent, folder), renders = {};
        const numbered = { versionIds: g.versionIds, renders: Object.fromEntries(g.versionIds.map((id) => [id, fs.existsSync(path.join(storage.projects, id, 'final.mp4'))])) };
        const folders = saveFolders(numbered, data.versions), versions = numberVersions(numbered, data.versions);
        for (const id of g.versionIds) {
          const to = path.join(dir, 'Versions', folders.get(id)), from = path.join(storage.projects, id), number = versions.find((v) => v.saves.includes(id)).number;
          moves.push({ kind: 'version', id, from, to }); homes.set(id, { dir, number });
          if (fs.existsSync(path.join(from, 'final.mp4'))) {
            const name = free(path.join(dir, 'Renders'), renderName(g, number)); renders[id] = `Renders/${name}`;
            moves.push({ kind: 'render', id, from: path.join(move ? to : from, 'final.mp4'), to: path.join(dir, 'Renders', name) });
          }
        }
        created.push({ dir, info: { schemaVersion: 1, id: g.id, name: g.name, folder, createdAt: g.createdAt, stage: '', versionIds: g.versionIds, renders } });
      }
      for (const found of await findExports(storage.reviews, 3)) {
        if (found.dir === storage.reviews) continue;
        const home = homes.get(found.versionId), stamp = path.basename(found.dir).replace(/-[0-9a-f]{6}$/, '').replace(/^(\d{4}-\d\d-\d\d)_(\d\d)(\d\d)(\d\d)$/, '$1 $2.$3.$4');
        const parent = home ? path.join(home.dir, 'Reviews') : sys('Unmatched Reviews');
        moves.push({ kind: 'review', id: home ? found.versionId : undefined, from: found.dir, to: path.join(parent, free(parent, home ? `${versionFolder(home.number)} ${stamp}` : `${path.basename(path.dirname(found.dir))} ${stamp}`)) });
      }
      const system = [[storage.objects, sys('Source Files')], [storage.jobs, sys('Jobs')], [storage.templates, sys('caption-templates.json')], [storage.recent, sys('recent.json')]];
      if (!storage.customCache && move) system.push([storage.cache, sys('Cache')]);
      for (const [from, to] of system) if (fs.existsSync(from)) moves.push({ kind: 'system', from, to });

      task.total = moves.length;
      const journal = { schemaVersion: 1, root, copied: !move, at: Date.now(), moves };
      await writeJson(journalFile(dataDir), journal);
      try {
        await skeleton(root);
        for (const m of moves) {
          await fsp.mkdir(path.dirname(m.to), { recursive: true });
          if (move) await fsp.rename(m.from, m.to); else await copyChecked(m.from, m.to);
          task.done++;
        }
        for (const { dir, info } of created) await writeJson(path.join(dir, 'video.json'), info);
        if (!move) await keepCleanupChoice(storage.cache, sys('Cache'));
        await writeJson(sys('setup.json'), { ...journal, versionIds: [...data.versions.keys()].sort() });
        await writeJson(path.join(root, MARKER), { format: 'vibemotion-library/1', id: randomUUID(), createdAt: Date.now() });
        await switchTo({ libraryDir: root });
      } catch (e) { await rollBack(dataDir); throw e; }
      await fsp.rm(journalFile(dataDir));
      return { root, videos: created.length, versions: data.versions.size, copied: !move };
    });
  }
  const keepCleanupChoice = async (from, to) => { if (fs.existsSync(path.join(from, 'cleanup.off'))) { await fsp.mkdir(to, { recursive: true }); await fsp.writeFile(path.join(to, 'cleanup.off'), ''); } };

  async function undoInfo() {
    if (!storage.organized) return null;
    try { return JSON.parse(await fsp.readFile(path.join(storage.root, 'System', 'setup.json'), 'utf8')); } catch { return null; }
  }
  const undo = () => run('Undoing setup', async () => {
    const setup = await undoInfo(), data = await library.read(), root = storage.root;
    if (!setup) throw fail('There is no setup to undo.', 409);
    await idle(data);
    if ([...data.versions.keys()].sort().join() !== setup.versionIds.join()) throw fail('Versions were added or deleted since setup, so it can no longer be undone.', 409);
    if (!setup.copied && root !== setup.root) throw fail('The library folder was moved since setup, so it can no longer be undone.', 409);
    if (!setup.copied) {
      const moves = [];
      for (const m of setup.moves) {
        if (m.kind === 'system' && m.to.endsWith('Cache') && fs.existsSync(m.from)) continue; // rebuildable
        if (m.kind === 'system') { moves.push({ from: m.to, to: m.from }); continue; }
        const project = m.id && library.groupFor(data, m.id), home = project && await library.homeOf(project.id);
        if (m.kind === 'version') moves.push({ from: await library.dirOf(m.id), to: m.from });
        // The original place of a render is its version folder, which goes back after it.
        else if (m.kind === 'render') { if (project.renders[m.id]) moves.push({ from: path.resolve(home, project.renders[m.id]), to: path.join(await library.dirOf(m.id), 'final.mp4') }); }
        else moves.push({ from: home ? path.join(home, 'Reviews', path.basename(m.to)) : m.to, to: m.from });
      }
      task.total = moves.length;
      const taken = moves.find((m) => fs.existsSync(m.from) && !/final\.mp4$/.test(m.to) && fs.existsSync(m.to));
      if (taken) throw fail(`${taken.to} exists again, so setup cannot be undone automatically.`, 409);
      moves.sort((a, b) => (/final\.mp4$/.test(a.to) ? 0 : 1) - (/final\.mp4$/.test(b.to) ? 0 : 1));
      await writeJson(journalFile(dataDir), { schemaVersion: 1, undo: true, moves });
      try {
        for (const m of moves) {
          if (fs.existsSync(m.from)) { await fsp.mkdir(path.dirname(m.to), { recursive: true }); await fsp.rename(m.from, m.to); }
          task.done++;
        }
        await switchTo({ libraryDir: '' });
      } catch (e) { await rollBack(dataDir, root); throw e; }
      await fsp.rm(journalFile(dataDir));
    } else await switchTo({ libraryDir: '' });
    const aside = `${root} (undone ${new Date().toISOString().slice(0, 10)} ${Date.now() % 100000})`;
    await fsp.rename(root, aside);
    return { aside, copied: setup.copied };
  });

  // Moves the whole library, or opens the one already in the chosen folder.
  async function setLibrary(input) {
    if (!storage.organized) return setUp({ root: input });
    const root = await target(input), old = storage.root;
    if (root === old) return { root };
    if (isLibrary(root)) return run('Opening library', async () => { if (!await isIdle()) throw fail('Wait for the running revision or render to finish.', 409); await switchTo({ libraryDir: root }); return { root, opened: true }; });
    if (inside(old, root)) throw fail('Choose a folder outside the current library.');
    return run('Moving your library', async () => {
      await idle(await library.read());
      if (await sameDisk(old, root)) {
        await fsp.rm(path.join(root, '.DS_Store'), { force: true }); if (fs.existsSync(root)) await fsp.rmdir(root);
        await fsp.mkdir(path.dirname(root), { recursive: true }); await fsp.rename(old, root);
        await switchTo({ libraryDir: root }); return { root };
      }
      // Preview copies rebuild themselves. The marker goes last, so a half-finished copy is never taken for a library.
      const skip = (rel) => rel === MARKER || (rel.startsWith(path.join('System', 'Cache') + path.sep) && PREVIEW_COPY.test(path.basename(rel)) && rel.split(path.sep).length === 3);
      await fsp.mkdir(root, { recursive: true });
      const names = (await fsp.readdir(old)).filter((n) => n !== MARKER && n !== '.DS_Store'); task.total = names.length;
      for (const name of names) { await copyChecked(path.join(old, name), path.join(root, name), (rel) => skip(path.join(name, rel))); task.done++; }
      await fsp.copyFile(path.join(old, MARKER), path.join(root, MARKER));
      await switchTo({ libraryDir: root });
      return { root, keptOld: old };
    });
  }
  async function setCache(input) {
    const old = storage.cache;
    const next = input ? path.join(path.resolve(input), path.basename(input) === 'VibeMotion Cache' ? '' : 'VibeMotion Cache') : '';
    if (next && !path.isAbsolute(input)) throw fail('Choose a folder.');
    if (next && !fs.existsSync(path.resolve(input))) throw fail('That folder was not found.', 404);
    if (next === storage.customCache) return {};
    return run('Changing the cache folder', async () => {
      if (!await isIdle()) throw fail('Wait for the running revision or render to finish.', 409);
      if (next) await fsp.mkdir(next, { recursive: true });
      await switchTo({ cacheDir: next });
      await keepCleanupChoice(old, storage.cache);
      return { keptOld: fs.existsSync(old) ? old : '' };
    });
  }
  async function setRenders(input) {
    if (input && (!path.isAbsolute(input) || !fs.existsSync(input))) throw fail('That folder was not found.', 404);
    await switchTo({ rendersDir: input ? path.resolve(input) : '' }); return {};
  }
  return { setUp, undo, undoInfo, setLibrary, setCache, setRenders, get task() { return task; }, target };
}
module.exports = { createOrganizer, rollBack, isLibrary };
