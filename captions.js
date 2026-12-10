// Captions tab API: read and save a source project's caption document (src/captions.json, format v2), and keep the
// caption templates library. A save makes a new immutable version (like every other source edit) and also writes the
// file back to the original project folder, but only when that folder's copy is still the one the edit started from.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { createHash } = require('crypto');
const { writeJson, fail } = require('./library');

const CAPTION_PATHS = ['src/captions.json', 'captions.json'];
const ANIMS = new Set(['up', 'down', 'left', 'right', 'fade', 'flick']);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// The same rules as the skill's captions_doc.py validate(): a bad document never becomes a version.
function validateDoc(doc) {
  const P = [];
  if (!doc || doc.version !== 2) return ['Caption document must be version 2.'];
  const W = Array.isArray(doc.words) ? doc.words : [];
  if (!W.length) P.push('The document has no words.');
  W.forEach((w, i) => { if (w.id !== i || typeof w.w !== 'string' || !num(w.s) || !num(w.e) || w.e < w.s) P.push(`Word ${i} is invalid.`); });
  if (!Array.isArray(doc.blocks)) return [...P, 'The document has no blocks.'];
  const ids = new Set();
  for (const b of doc.blocks) {
    const tag = `Caption ${b && b.id}`;
    if (!b || typeof b.id !== 'string' || ids.has(b.id)) { P.push(`${tag}: missing or duplicate id.`); continue; }
    ids.add(b.id);
    if (!num(b.s) || !num(b.e) || b.s >= b.e) P.push(`${tag}: start must be before end.`);
    if (!ANIMS.has(b.anim)) P.push(`${tag}: unknown entrance.`);
    if (!Array.isArray(b.els) || !b.els.length) { P.push(`${tag}: no text.`); continue; }
    const eids = new Set();
    for (const e of b.els) {
      if (typeof e.id !== 'string' || eids.has(e.id)) P.push(`${tag}: missing or duplicate line id.`);
      eids.add(e.id);
      if (typeof e.text !== 'string' || !e.text.trim()) P.push(`${tag}/${e.id}: empty text.`);
      if (!Array.isArray(e.words) || e.words.length !== 2 || !(e.words[0] >= 0 && e.words[0] <= e.words[1] && e.words[1] < W.length)) P.push(`${tag}/${e.id}: words out of range.`);
      for (const k of ['weight', 'size', 'track', 'x', 'y', 'z']) if (!num(e[k])) P.push(`${tag}/${e.id}: ${k} must be a number.`);
      for (const k of ['font', 'color']) if (typeof e[k] !== 'string' || !e[k]) P.push(`${tag}/${e.id}: ${k} missing.`);
      if (!['left', 'center', 'right'].includes(e.anchor)) P.push(`${tag}/${e.id}: bad anchor.`);
      if (!['none', 'pill', 'bar'].includes(e.box)) P.push(`${tag}/${e.id}: bad box.`);
      if (!['none', 'upper', 'lower'].includes(e.case)) P.push(`${tag}/${e.id}: bad case.`);
      if (e.anim && e.anim.type && !ANIMS.has(e.anim.type)) P.push(`${tag}/${e.id}: unknown entrance.`);
    }
  }
  const last = new Map();
  for (const b of [...doc.blocks].filter((b) => b && num(b.s)).sort((a, b) => a.s - b.s)) {
    const t = b.track || 0, prev = last.get(t);
    if (prev && b.s < prev.e - 1e-6) P.push(`Captions ${prev.id} and ${b.id} overlap on the same track.`);
    last.set(t, b);
  }
  return P;
}

function createCaptions({ dataDir, library, sources }) {
  const objectsDir = path.join(dataDir, 'source-objects');
  const templatesFile = path.join(dataDir, 'caption-templates.json');

  async function locate(id) {
    const { meta, snapshot } = await sources.manifest(id);
    const file = CAPTION_PATHS.map((p) => snapshot.files.find((f) => f.path === p)).find(Boolean);
    return { meta, snapshot, file };
  }
  async function read(id) {
    const { file } = await locate(id);
    if (!file) throw fail('This project has no src/captions.json. Caption editing needs a project built with the caption renderer.', 404);
    const text = await fsp.readFile(path.join(objectsDir, file.hash), 'utf8');
    return { path: file.path, hash: file.hash, doc: JSON.parse(text) };
  }
  async function save(id, input) {
    const doc = input && input.doc;
    const problems = validateDoc(doc);
    if (problems.length) throw fail(problems.slice(0, 6).join(' '), 400);
    const data = await library.read(), detail = library.detail(data, id);
    if (detail.versions.at(-1).id !== id) throw fail('Open the latest version before saving captions.', 409);
    const { meta, snapshot, file } = await locate(id);
    if (!file) throw fail('This project has no src/captions.json.', 404);
    const text = JSON.stringify(doc, null, 1) + '\n', name = String(input.name || 'Captions edited').slice(0, 80);
    // Write back to the project folder only if nobody changed its captions since this version; the version is then
    // that folder's checkpoint (the folder watcher would make the same one).
    const target = path.join(meta.source.sourceRoot, file.path);
    let reason = '';
    try {
      if (sha(await fsp.readFile(target)) === file.hash) {
        await fsp.writeFile(target, text);
        const version = await sources.checkpoint(id, { name });
        return { version, wroteSource: true, reason };
      }
      reason = 'The project folder\'s captions.json changed since this version; it was not overwritten.';
    } catch (e) { reason = reason || 'Could not write the project folder: ' + e.message; }
    // Otherwise: this version's files with the new captions.json. Only a JSON file changes, so no rebuild is needed.
    const hash = sha(Buffer.from(text));
    await fsp.mkdir(objectsDir, { recursive: true });
    await fsp.writeFile(path.join(objectsDir, hash), text, { flag: 'wx' }).catch((e) => { if (e.code !== 'EEXIST') throw e; });
    const files = snapshot.files.map((f) => (f.path === file.path ? { path: f.path, hash, size: Buffer.byteLength(text) } : f));
    const fingerprint = createHash('sha256').update(JSON.stringify(files)).digest('hex');
    const version = await sources.addVersion({ ...meta.source }, { files, fingerprint }, name, detail.projectId);
    return { version, wroteSource: false, reason };
  }
  async function readTemplates() {
    try { const t = JSON.parse(await fsp.readFile(templatesFile, 'utf8')); return Array.isArray(t) ? t : []; } catch { return []; }
  }
  async function saveTemplates(list) {
    if (!Array.isArray(list) || list.length > 500) throw fail('Templates must be a list.');
    const ok = list.filter((t) => t && typeof t.name === 'string' && Array.isArray(t.slots) && t.slots.filter((s) => s && s.role === 'hero').length === 1);
    await writeJson(templatesFile, ok);
    return ok;
  }
  return { read, save, readTemplates, saveTemplates };
}

module.exports = { createCaptions, validateDoc };
