// Finished files: rendered videos and exported reviews, and where each one is now.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { createHash, randomBytes } = require('crypto');
const { writeJson, folderName, freeName, versionFolder, numberVersions } = require('./library');
const { moveFile } = require('./move-file');

const pad = (n) => String(n).padStart(2, '0');
const slug = (s) => String(s || 'review').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'review';

// Everything a reviewer can change in the notes. Bookkeeping such as "sent to Claude" does not count as a change.
const notesSignature = (meta) => createHash('sha256').update(JSON.stringify([meta.video?.fps, ...(meta.comments || []).map((c) =>
  [c.id, c.f, c.fOut ?? null, c.text || '', c.tag || null, c.kind || null, c.priority || null, c.shapes || [], c.sketch || null, c.refs || []]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1))])).digest('hex');

async function exportFolder({ library, meta, now = new Date() }) {
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad);
  if (!library.storage.organized) {
    return path.join(library.storage.reviews, slug(meta.projectName) + '-' + meta.projectId, 'v' + meta.versionNumber + '-' + meta.id, `${day}_${time.join('')}-${randomBytes(3).toString('hex')}`);
  }
  const dir = path.join(await library.homeOf(meta.projectId), 'Reviews');
  await fsp.mkdir(dir, { recursive: true });
  return path.join(dir, await freeName(dir, `${versionFolder(meta.versionNumber)} ${day} ${time.join('.')}`));
}

const parsed = new Map(); // exports never change once written
async function readExport(dir) {
  const file = path.join(dir, 'review.json');
  try {
    const key = `${file}|${(await fsp.stat(file)).mtimeMs}`;
    if (!parsed.has(key)) {
      const r = JSON.parse(await fsp.readFile(file, 'utf8'));
      parsed.set(key, { versionId: r.version?.id || r.project?.id, at: Date.parse(r.exportedAt) || 0, notes: (r.comments || []).length, signature: r.signature });
    }
    return { dir, ...parsed.get(key) };
  } catch (e) { if (['ENOENT', 'ENOTDIR'].includes(e.code) || e instanceof SyntaxError) return null; throw e; }
}
async function findExports(root, depth) {
  const own = await readExport(root);
  if (own) return [own];
  if (!depth) return [];
  const entries = await fsp.readdir(root, { withFileTypes: true }).catch(() => []);
  return (await Promise.all(entries.filter((e) => e.isDirectory()).map((e) => findExports(path.join(root, e.name), depth - 1)))).flat();
}
// The newest export of this version, only if no note changed since. Exports from before signatures compare count and dates.
async function lastExport({ library, meta }) {
  const root = library.storage.organized ? path.join(await library.homeOf(meta.projectId), 'Reviews') : library.storage.reviews;
  const last = (await findExports(root, 3)).filter((e) => e.versionId === meta.id).sort((a, b) => b.at - a.at)[0];
  if (!last || !last.notes || !fs.existsSync(path.join(last.dir, 'REVIEW.md'))) return null;
  const comments = meta.comments || [];
  const unchanged = last.signature ? last.signature === notesSignature(meta)
    : comments.length === last.notes && comments.every((c) => (c.updatedAt || c.createdAt || Infinity) <= last.at);
  return unchanged ? { dir: last.dir, at: last.at, notes: last.notes } : null;
}

const renderName = (project, number) => `${folderName(project.name.replace(/\.(mp4|mov|webm|m4v|mkv|avi)$/i, '')) || 'Video'} ${versionFolder(number)}.mp4`;
async function saveRender({ library, id, file }) {
  if (!library.storage.organized) { const target = path.join(await library.dirOf(id), 'final.mp4'); await moveFile(file, target); return target; }
  return library.exclusive(async () => {
    const data = await library.read(), project = library.groupFor(data, id), home = await library.homeOf(project.id), { rendersDir } = library.storage;
    if (rendersDir && !fs.existsSync(rendersDir)) throw new Error(`Renders folder not found: ${rendersDir}. The finished video is kept at ${file}.`);
    const dir = rendersDir ? path.join(rendersDir, ...(project.place.length ? project.place : ['Inbox'])) : path.join(home, 'Renders');
    await fsp.mkdir(dir, { recursive: true });
    const name = await freeName(dir, renderName(project, numberVersions(project, data.versions).find((g) => g.saves.includes(id)).number)), target = path.join(dir, name);
    await moveFile(file, target);
    project.renders[id] = rendersDir ? target : `Renders/${name}`;
    await library.save(data);
    return target;
  });
}
async function renderFile({ library, id }) {
  if (!library.storage.organized) return path.join(await library.dirOf(id), 'final.mp4');
  const project = library.groupFor(await library.read(), id), file = project.renders[id];
  return file ? path.resolve(await library.homeOf(project.id), file) : path.join(await library.dirOf(id), 'final.mp4');
}

module.exports = { notesSignature, exportFolder, findExports, lastExport, saveRender, renderFile, renderName };
