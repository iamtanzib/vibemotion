// Projects, their versions and where they sit on disk.
// Organized library: folders are the record. Clients/<Client>/<Project>/<Section>/<Video>/video.json + Versions/V01…
// Original layout (before setup): projects/<version id>/ plus projects/library.json.
const fs = require('fs').promises;
const path = require('path');
const { randomUUID } = require('crypto');
const { promisify } = require('util');
const zlib = require('zlib');
const { createStorage } = require('./storage');

const gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);
const validId = (id) => typeof id === 'string' && /^[a-z0-9-]{6,64}$/i.test(id);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const exists = (file) => fs.lstat(file).then(() => true, () => false);
const same = (a, b) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase(); // Mac and Windows disks ignore case
const STAGES = ['', 'in-progress', 'in-review', 'approved', 'delivered'];
const versionFolder = (n) => 'V' + String(n).padStart(2, '0');

// Code is saved every time a project folder changes, but a new version number starts only when the work moves on:
// after a save that was reviewed or rendered, or at a save with its own name. The saves in between belong to one version.
const AUTO_NAMES = new Set(['Source updated', 'Source revision', 'Source checkpoint', 'Claude revision']);
const isAutoName = (name) => !name || AUTO_NAMES.has(name);
// [{ id: newest save, number, name, saves: [every save, oldest first] }]
function numberVersions(project, versions) {
  const groups = [];
  let closed = true;
  for (const id of project.versionIds) {
    const save = versions.get(id);
    if (closed || !save.source || !isAutoName(save.name)) groups.push({ number: groups.length + 1, name: save.name, saves: [] });
    const group = groups.at(-1);
    group.id = id; group.saves.push(id);
    closed = !save.source || save.reviewed || !!save.comments?.length || !!save.finalizedAt || !!project.renders?.[id];
  }
  return groups;
}
// Folder name of every save: V03 is what the app shows as V3; its earlier saves are V03 save 1, V03 save 2…
const saveFolders = (project, versions) => new Map(numberVersions(project, versions).flatMap((g) =>
  g.saves.map((id, i) => [id, versionFolder(g.number) + (id === g.id ? '' : ` save ${i + 1}`)])));

async function writeJson(file, value) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    await fs.rename(tmp, file);
  } finally { await fs.rm(tmp, { force: true }); }
}

// A name that is a valid folder on macOS and Windows.
function folderName(input) {
  let name = String(input ?? '').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/\s+/g, ' ').slice(0, 100).replace(/^[.\s]+|[.\s]+$/g, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) name += '_';
  return name;
}
// [client, project, section]; an empty list means Inbox.
function cleanPlace(input) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > 3 || input.some((s) => s != null && typeof s !== 'string')) throw fail('A location is a client, a project and a section.');
  const parts = input.map(folderName);
  while (parts.length && !parts.at(-1)) parts.pop();
  if (parts.some((p) => !p)) throw fail('Choose the client and project before the section.');
  return parts;
}
async function freeName(dir, name, own) {
  const ext = path.extname(name).match(/^\.(mp4|mov|webm)$/i)?.[0] || '', stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${stem} (${n})${ext}`, target = path.join(dir, candidate);
    if ((own && same(own, target)) || !await exists(target)) return candidate;
  }
}
// Removes a folder tree only if it holds nothing but empty folders.
async function removeEmpty(dir) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory()) await removeEmpty(path.join(dir, entry.name));
    else if (entry.name === '.DS_Store' || entry.name.startsWith('._')) await fs.rm(path.join(dir, entry.name), { force: true });
  }
  return fs.rmdir(dir).then(() => true, () => false);
}

function createLibrary(directory, storage = createStorage(path.dirname(directory))) {
  const indexFile = path.join(directory, 'library.json');
  let pending = Promise.resolve();
  function exclusive(action) {
    const next = pending.then(action);
    pending = next.catch(() => {});
    return next;
  }
  // Every request reads the whole library, so unchanged files come from memory (slow disks took seconds per request).
  // Text is cached, not objects: callers modify the metadata they get back.
  const cache = new Map();
  // The same texts in one small file, so the first read after a start does not open about 1,000 files on a slow drive.
  // Every entry is still compared with the real file's date and size, so an old or missing index is harmless.
  const indexCache = () => path.join(storage.cache, 'library-index.json.gz');
  let loaded = null, saving = null;
  async function loadIndex() {
    try { for (const [file, hit] of JSON.parse(await gunzip(await fs.readFile(indexCache())))) if (typeof hit?.text === 'string' && !cache.has(file)) cache.set(file, hit); }
    catch (e) { if (e.code !== 'ENOENT') console.error('Library index:', e.message); }
  }
  async function saveIndex() {
    const file = indexCache(), tmp = `${file}.${randomUUID()}.tmp`;
    try { await fs.writeFile(tmp, await gzip(JSON.stringify([...cache])), { mode: 0o600 }); await fs.rename(tmp, file); }
    catch (e) { if (e.code !== 'ENOENT') console.error('Library index:', e.message); }
    finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
  }
  async function readCached(file) {
    await (loaded ??= loadIndex());
    try {
      const { mtimeMs, size, ino } = await fs.stat(file), key = `${mtimeMs}:${size}:${ino}`;
      let hit = cache.get(file);
      if (hit?.key !== key) {
        cache.set(file, hit = { key, text: await fs.readFile(file, 'utf8') });
        saving ??= setTimeout(() => { saving = null; saveIndex(); }, 15000).unref();
      }
      return JSON.parse(hit.text);
    } catch (e) { cache.delete(file); if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e; return null; }
  }
  let dirs = new Map(), homes = new Map(); // organized: version id -> folder, project id -> { dir, info }
  const staged = new Map(); // new versions that are not part of a project yet

  // ---------- organized library ----------
  const placeDir = (place) => (place.length ? path.join(storage.clients, ...place) : storage.inbox);
  async function scan() {
    storage.check();
    const videos = [], folders = [];
    async function visit(dir, place, depth) {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch((e) => { if (e.code === 'ENOENT') return []; throw e; });
      if (entries.some((e) => e.isFile() && e.name === 'video.json')) { videos.push({ dir, place: place.slice(0, -1) }); return; }
      if (place.length && place.length <= 3) folders.push(place);
      if (depth) await Promise.all(entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => visit(path.join(dir, e.name), [...place, e.name.normalize('NFC')], depth - 1)));
    }
    const inbox = await fs.readdir(storage.inbox, { withFileTypes: true }).catch(() => []);
    await Promise.all([visit(storage.clients, [], 4), ...inbox.filter((e) => e.isDirectory()).map(async (e) => {
      const dir = path.join(storage.inbox, e.name);
      if (await exists(path.join(dir, 'video.json'))) videos.push({ dir, place: [] });
    })]);
    const order = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    return { videos: videos.sort((a, b) => order(a.dir, b.dir)), folders: folders.sort((a, b) => order(a.join('\0'), b.join('\0'))) };
  }
  async function readOrganized() {
    const { videos, folders } = await scan(), versions = new Map(), projects = [], nextDirs = new Map(), nextHomes = new Map();
    const loaded = await Promise.all(videos.map(async (video) => {
      const info = await readCached(path.join(video.dir, 'video.json'));
      const names = (await fs.readdir(path.join(video.dir, 'Versions'), { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => path.join(video.dir, 'Versions', e.name));
      return { ...video, info, found: await Promise.all(names.map(async (dir) => ({ dir, meta: await readCached(path.join(dir, 'project.json')) }))) };
    }));
    for (const { dir, place, info, found } of loaded) {
      if (!info || !validId(info.id) || nextHomes.has(info.id)) continue; // a second copy made in Finder: the first one counts
      const mine = new Map();
      for (const { dir: folder, meta } of found) if (meta && validId(meta.id) && meta.video && !versions.has(meta.id)) { versions.set(meta.id, meta); nextDirs.set(meta.id, folder); mine.set(meta.id, meta); }
      const listed = (Array.isArray(info.versionIds) ? info.versionIds : []).filter((id) => mine.has(id));
      const extra = [...mine.values()].filter((m) => !listed.includes(m.id)).sort((a, b) => a.createdAt - b.createdAt).map((m) => m.id);
      nextHomes.set(info.id, { dir, info });
      if (!mine.size) continue;
      const base = path.basename(dir).normalize('NFC');
      projects.push({ id: info.id, name: info.folder && !same(info.folder, base) ? base : info.name, createdAt: info.createdAt, // renamed in Finder: use that name
        versionIds: [...new Set([...listed, ...extra])], place, stage: STAGES.includes(info.stage) ? info.stage : '', renders: { ...info.renders } });
    }
    dirs = nextDirs; homes = nextHomes;
    return { projects, versions, folders };
  }
  async function saveOrganized(data) {
    const before = new Map(homes);
    for (const project of data.projects) {
      const old = homes.get(project.id), place = cleanPlace(project.place), parent = placeDir(place), current = old?.dir;
      let dir = current;
      if (!current || !same(path.dirname(current), parent) || project.name !== old.info.name) {
        await fs.mkdir(parent, { recursive: true });
        dir = path.join(parent, await freeName(parent, folderName(project.name) || 'Untitled', current));
        if (current && current !== dir) {
          await fs.rename(current, dir);
          for (const id of dirs.keys()) if (dirs.get(id).startsWith(current + path.sep)) dirs.set(id, dir + dirs.get(id).slice(current.length));
        }
      }
      const versionsDir = path.join(dir, 'Versions');
      await fs.mkdir(versionsDir, { recursive: true });
      // Two steps, so versions can swap numbers. An interrupted save is repaired by the next read: every folder knows its version id.
      const moves = [...saveFolders(project, data.versions)].map(([id, name]) => ({ id, from: staged.get(id) || dirs.get(id), to: path.join(versionsDir, name) })).filter((m) => m.from !== m.to);
      for (const m of moves) { const hold = path.join(versionsDir, '.moving-' + m.id); if (m.from !== hold) await fs.rename(m.from, hold); dirs.set(m.id, hold); staged.delete(m.id); m.hold = hold; }
      for (const m of moves) { const to = path.join(versionsDir, await freeName(versionsDir, path.basename(m.to))); await fs.rename(m.hold, to); dirs.set(m.id, to); }
      homes.set(project.id, { dir, info: old?.info || {} });
    }
    const kept = new Set(data.projects.map((p) => p.id));
    for (const [id, { dir, info }] of before) if (!kept.has(id)) {
      const target = data.projects.find((p) => (info.versionIds || []).some((v) => p.versionIds.includes(v)));
      if (target) await absorb(dir, info, target); // stacked into another video
      await fs.rm(path.join(dir, 'video.json'), { force: true });
      if (!await removeEmpty(dir)) {
        await writeJson(path.join(dir, 'video.json'), info); // still holds something: keep it whole and recoverable
        await fs.mkdir(storage.deleted, { recursive: true });
        await fs.rename(dir, path.join(storage.deleted, await freeName(storage.deleted, `${path.basename(dir)} ${new Date().toISOString().slice(0, 10)}`)));
      }
      homes.delete(id);
    }
    for (const project of data.projects) {
      const { dir, info } = homes.get(project.id);
      const next = { schemaVersion: 1, id: project.id, name: project.name, folder: path.basename(dir), createdAt: project.createdAt, stage: project.stage || '', versionIds: project.versionIds, renders: project.renders || {} };
      if (JSON.stringify(next) !== JSON.stringify(info)) { await writeJson(path.join(dir, 'video.json'), next); homes.set(project.id, { dir, info: next }); }
    }
  }
  async function absorb(dir, info, target) {
    const into = homes.get(target.id).dir;
    for (const kind of ['Renders', 'Reviews']) for (const name of await fs.readdir(path.join(dir, kind)).catch(() => [])) {
      if (name === '.DS_Store' || name.startsWith('._')) continue;
      await fs.mkdir(path.join(into, kind), { recursive: true });
      const next = await freeName(path.join(into, kind), name);
      await fs.rename(path.join(dir, kind, name), path.join(into, kind, next));
      for (const [id, file] of Object.entries(info.renders || {})) if (file === `${kind}/${name}`) (target.renders ||= {})[id] = `${kind}/${next}`;
    }
    for (const [id, file] of Object.entries(info.renders || {})) if (path.isAbsolute(file)) (target.renders ||= {})[id] = file;
  }

  // ---------- original layout ----------
  async function readOriginal() {
    let index;
    try { index = JSON.parse(await fs.readFile(indexFile, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; index = { schemaVersion: 1, projects: [] }; }
    if (index.schemaVersion !== 1 || !Array.isArray(index.projects)) throw fail('Unsupported project library format.', 500);
    const versions = new Map();
    const entries = (await fs.readdir(directory, { withFileTypes: true })).filter((e) => e.isDirectory() && validId(e.name));
    const metas = await Promise.all(entries.map((e) => readCached(path.join(directory, e.name, 'project.json'))));
    for (const [i, meta] of metas.entries()) if (meta?.id === entries[i].name && meta.video) versions.set(meta.id, meta);
    const assigned = new Set();
    const projects = index.projects.map((project) => {
      if (!validId(project.id) || !Array.isArray(project.versionIds)) throw fail('Invalid project library.', 500);
      const versionIds = project.versionIds.filter((id) => versions.has(id));
      for (const id of versionIds) {
        if (assigned.has(id)) throw fail('A version belongs to multiple projects.', 500);
        assigned.add(id);
      }
      return { ...project, versionIds };
    }).filter((project) => project.versionIds.length);
    for (const [id, meta] of versions) {
      if (!assigned.has(id)) projects.push({ id, name: meta.name, createdAt: meta.createdAt, versionIds: [id] });
    }
    return { projects, versions, folders: [] };
  }

  const read = () => (storage.organized ? readOrganized() : readOriginal());
  async function save(library) {
    if (storage.organized) return saveOrganized(library);
    await writeJson(indexFile, { schemaVersion: 1, projects: library.projects });
    for (const project of library.projects) for (const id of project.versionIds) staged.delete(id);
  }

  // Folder for a version that is being created. Saving a project that lists its id moves it into place.
  async function stage(id) {
    storage.checkWrite();
    const dir = storage.organized ? path.join(storage.temp, id) : path.join(directory, id);
    await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
    staged.set(id, dir);
    return dir;
  }
  async function unstage(id) {
    const dir = staged.get(id);
    staged.delete(id);
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
  // Folder of a version right now. It can change when a video is moved or renamed, so look it up each time.
  async function dirOf(id) {
    if (!validId(id)) throw fail('Version not found.', 404);
    if (!storage.organized) return path.join(directory, id);
    const known = staged.get(id) || dirs.get(id);
    if (known && await exists(path.join(known, 'project.json'))) return known;
    await readOrganized();
    if (!dirs.has(id)) throw fail('Version not found.', 404);
    return dirs.get(id);
  }
  async function homeOf(projectId) {
    if (!homes.has(projectId)) await readOrganized();
    if (!homes.has(projectId)) throw fail('Project not found.', 404);
    return homes.get(projectId).dir;
  }

  function groupFor(library, id) {
    const project = library.projects.find((p) => p.id === id || p.versionIds.includes(id));
    if (!project) throw fail('Project not found.', 404);
    return project;
  }
  function detail(library, id) {
    const project = groupFor(library, id);
    const meta = library.versions.get(id) || library.versions.get(project.versionIds.at(-1));
    const groups = numberVersions(project, library.versions), mine = groups.find((g) => g.saves.includes(meta.id));
    return {
      ...meta, projectId: project.id, projectName: project.name, place: project.place || [], stage: project.stage || '',
      versionNumber: mine.number,
      // Automatic saves this version went through before its newest one, for the history dialog.
      earlierSaves: mine.saves.slice(0, -1).map((saveId) => ({ id: saveId, createdAt: library.versions.get(saveId).createdAt })),
      versions: groups.map(({ id: versionId, number, name, saves }) => {
        const version = library.versions.get(versionId);
        return { id: versionId, number, name, saves: saves.length, createdAt: version.createdAt,
          source: version.source ? { engine: version.source.engine } : null, status: version.status, comments: (version.comments || []).length, thumb: version.thumb, sprite: version.video?.sprite };
      }),
    };
  }
  function summary(library, project) {
    const members = project.versionIds.map((id) => library.versions.get(id));
    const latest = members.at(-1), pictured = members.findLast((m) => m.thumb);
    return { id: project.id, name: project.name, createdAt: project.createdAt, place: project.place || [], stage: project.stage || '',
      updatedAt: Math.max(...members.map((m) => m.updatedAt || m.createdAt)),
      latestVersionId: latest.id, mediaId: (pictured || latest).id, versionCount: numberVersions(project, library.versions).length,
      status: members.some((m) => m.status === 'processing') ? 'processing' : latest.status,
      thumb: pictured?.thumb, video: latest.video, source: latest.source ? { engine: latest.source.engine } : null,
      comments: members.reduce((n, m) => n + (m.comments || []).length, 0) };
  }

  // ---------- organizing ----------
  const requireOrganized = () => { if (!storage.organized) throw fail('Set up your library folder first: open VibeMotion and choose Organize library.', 409); };
  const requireSettled = (data, projects) => { if (projects.some((p) => p.versionIds.some((v) => data.versions.get(v).status === 'processing'))) throw fail('Wait for video processing to finish before moving it.', 409); };
  const organize = (id, change) => exclusive(async () => {
    requireOrganized();
    const data = await read(), project = groupFor(data, id);
    if (change.stage !== undefined) { if (!STAGES.includes(change.stage)) throw fail('Choose a supported status.'); project.stage = change.stage; }
    if (change.name !== undefined || change.place !== undefined) requireSettled(data, [project]);
    if (change.name !== undefined) { const name = String(change.name).trim().slice(0, 120); if (!folderName(name)) throw fail('Enter a name.'); project.name = name; }
    if (change.place !== undefined) project.place = cleanPlace(change.place);
    await save(data);
    return summary(data, project);
  });
  const createFolder = (input) => exclusive(async () => {
    requireOrganized(); storage.check();
    const place = cleanPlace(input); if (!place.length) throw fail('Enter a folder name.');
    await fs.mkdir(placeDir(place), { recursive: true });
    return place;
  });
  const moveFolder = (fromInput, toInput) => exclusive(async () => {
    requireOrganized();
    const from = cleanPlace(fromInput), to = cleanPlace(toInput), data = await read();
    if (!from.length || from.length !== to.length) throw fail('A folder can only move to the same level: clients, projects or sections.');
    const source = placeDir(from), target = placeDir(to);
    if (!data.folders.some((f) => f.length === from.length && f.every((s, i) => same(s, from[i])))) throw fail('Folder not found.', 404);
    if (!same(source, target) && await exists(target)) throw fail(`“${to.at(-1)}” already exists there.`, 409);
    requireSettled(data, data.projects.filter((p) => from.every((s, i) => same(s, p.place[i] || ''))));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.rename(source, target);
    return to;
  });
  const removeFolder = (input) => exclusive(async () => {
    requireOrganized();
    const place = cleanPlace(input), data = await read();
    if (!place.length) throw fail('Choose a folder.');
    if (data.projects.some((p) => place.every((s, i) => same(s, p.place[i] || '')))) throw fail('Move or delete the videos in this folder first.', 409);
    if (!await exists(placeDir(place))) throw fail('Folder not found.', 404);
    if (!await removeEmpty(placeDir(place))) throw fail('This folder holds other files. Open it in Finder to check them.', 409);
  });
  return { exclusive, read, save, groupFor, detail, summary, stage, unstage, dirOf, homeOf, placeDir, organize, requireSettled, createFolder, moveFolder, removeFolder, storage, get saving() { return staged.size > 0 || storage.writers > 0; } };
}

module.exports = { createLibrary, writeJson, fail, cleanPlace, folderName, freeName, removeEmpty, same, versionFolder, numberVersions, saveFolders, isAutoName, STAGES };
