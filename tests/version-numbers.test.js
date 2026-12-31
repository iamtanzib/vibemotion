const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLibrary, numberVersions, saveFolders } = require('../library');
const { createSourceProjects } = require('../source-projects');
const { createMediaCache } = require('../media-cache');

const save = (id, extra = {}) => ({ id, name: 'Source updated', source: {}, comments: [], ...extra });
const number = (saves, renders) => {
  const project = { versionIds: saves.map((s) => s.id), renders }, versions = new Map(saves.map((s) => [s.id, s]));
  return { groups: numberVersions(project, versions).map((g) => g.saves.join('')), folders: [...saveFolders(project, versions).values()] };
};

test('a new version starts after a review, a render, an upload or at a named save', () => {
  assert.deepEqual(number([save('a', { name: 'Clip' }), save('b'), save('c')]).groups, ['abc']);
  assert.deepEqual(number([save('a', { comments: [{}] }), save('b'), save('c')]).groups, ['a', 'bc']);
  assert.deepEqual(number([save('a', { reviewed: true }), save('b')]).groups, ['a', 'b'], 'deleted notes keep the number');
  assert.deepEqual(number([save('a'), save('b'), save('c')], { b: 'Renders/x.mp4' }).groups, ['ab', 'c']);
  assert.deepEqual(number([save('a'), save('b', { name: 'Round 2' }), save('c', { name: 'Claude revision' })]).groups, ['a', 'bc']);
  assert.deepEqual(number([save('a', { source: null }), save('b', { source: null }), save('c')]).groups, ['a', 'b', 'c']);
  assert.deepEqual(number([save('a'), save('b', { comments: [{}] }), save('c')]).folders, ['V01 save 1', 'V01', 'V02']);
});

async function project(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-numbers-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const film = path.join(dir, 'film'), objects = path.join(dir, 'source-objects'); await fs.mkdir(film); await fs.mkdir(path.join(dir, 'projects'));
  const html = (n) => fs.writeFile(path.join(film, 'index.html'), `<html data-composition-id="x" data-duration="1">${n}</html>`); await html(0);
  const library = createLibrary(path.join(dir, 'projects')), sources = createSourceProjects({ appDir: path.resolve(__dirname, '..'), library });
  return { dir, film, objects, html, library, sources, first: await sources.register({ path: film, name: 'Film' }) };
}

test('check files and handoff notes neither save a version nor fill the disk', async (t) => {
  const { film, objects, html, library, sources, first } = await project(t), stored = async () => (await fs.readdir(objects)).length, before = await stored();
  await fs.mkdir(path.join(film, 'qa')); await fs.writeFile(path.join(film, 'qa/sheet.jpg'), 'frame'); await fs.writeFile(path.join(film, 'HANDOFF.md'), 'done');
  assert.equal((await sources.checkpoint(first.id)).id, first.id); assert.equal(await stored(), before);
  await html(1);
  const next = await sources.checkpoint(first.id); assert.notEqual(next.id, first.id);
  assert.deepEqual((await sources.manifest(next.id)).snapshot.files.map((f) => f.path), ['HANDOFF.md', 'index.html']);
  // An edit made on a copy is the newest save: the unchanged project folder must not replace it.
  const edited = await sources.editSource(next.id, { edits: [{ path: 'index.html', oldText: '>1<', newText: '>2<' }] });
  await fs.writeFile(path.join(film, 'HANDOFF.md'), 'more');
  assert.equal((await sources.checkpoint(edited.id)).id, edited.id); assert.equal((await sources.checkpoint(edited.id, { name: 'Named' })).id, edited.id);
  assert.equal(library.detail(await library.read(), first.id).versions.length, 1);
});

test('a source copy cut off by a shutdown is saved again', async (t) => {
  const { film, objects, html, sources, first } = await project(t);
  await fs.writeFile(path.join(film, 'clip.mp4'), 'whole file');
  const next = await sources.checkpoint(first.id), { hash } = (await sources.manifest(next.id)).snapshot.files.find((f) => f.path === 'clip.mp4');
  await fs.chmod(path.join(objects, hash), 0o644); await fs.writeFile(path.join(objects, hash), 'who');
  await html(5); await sources.checkpoint(first.id);
  assert.equal(await fs.readFile(path.join(objects, hash), 'utf8'), 'whole file');
  assert.deepEqual((await fs.readdir(objects)).filter((n) => n.startsWith('.part')), []);
});

test('footage is copied to the fast disk once, within its limit, and never half-copied', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-media-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const objects = path.join(dir, 'objects'), cache = path.join(dir, 'cache'); await fs.mkdir(objects); await fs.mkdir(cache);
  const size = 300 * 1024, files = ['a', 'b', 'c'].map((c) => ({ hash: c.repeat(64), size }));
  for (const f of files) await fs.writeFile(path.join(objects, f.hash), Buffer.alloc(size, f.hash[0]));
  await fs.writeFile(path.join(cache, 'x.part'), 'cut off');
  const make = (extra) => createMediaCache({ storage: { objects }, dir: cache, sameDisk: false, keepFreeBytes: 0, limitBytes: size * 2.5, log() {}, ...extra });
  const media = make();
  await media.prepare([files[0], { hash: 'd'.repeat(64), size: 10 }]); await media.idle();
  await fs.utimes(media.fileFor(files[0].hash), new Date(1), new Date(1));
  await media.prepare([files[1]]); await media.idle(); await media.prepare([files[2]]); await media.idle();
  assert.equal(media.fileFor(files[0].hash), null, 'the least recently used file makes room');
  assert.deepEqual((await fs.readdir(cache)).sort(), [files[1].hash, files[2].hash]);
  const again = make(); await again.prepare([]); assert.ok(again.fileFor(files[2].hash), 'kept after a restart');
  await fs.writeFile(path.join(objects, files[0].hash), 'short'); await again.prepare([files[0]]); await again.idle();
  assert.equal(again.fileFor(files[0].hash), null, 'a wrong size is not used');
  // The project folder on this computer is used at once, but only when its content is exactly the saved one.
  const film = path.join(dir, 'film.mp4'), near = [{ ...files[1], hash: require('node:crypto').createHash('sha256').update(Buffer.alloc(size, 'n')).digest('hex'), near: film }];
  await fs.writeFile(film, Buffer.alloc(size, 'x')); await again.prepare(near); await again.idle(); assert.equal(again.fileFor(near[0].hash), null);
  await fs.writeFile(film, Buffer.alloc(size, 'n')); await again.prepare(near); assert.ok(again.fileFor(near[0].hash));
  const same = make({ sameDisk: true, dir: path.join(dir, 'unused') }); await same.prepare(files); assert.equal(same.fileFor(files[1].hash), null);
});

test('the library index saves reads after a restart and never hides a newer file', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-index-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const { gzipSync } = require('node:zlib'), dir = path.join(root, 'projects'), file = path.join(dir, 'project-one', 'project.json'), index = path.join(root, 'runtime-cache', 'library-index.json.gz');
  await fs.mkdir(path.dirname(file), { recursive: true }); await fs.mkdir(path.dirname(index));
  const text = (name) => JSON.stringify({ id: 'project-one', name, createdAt: 1, video: {}, comments: [] });
  await fs.writeFile(file, text('Disk'));
  const { mtimeMs, size, ino } = await fs.stat(file), name = async () => (await createLibrary(dir).read()).versions.get('project-one').name;
  const saved = (key) => fs.writeFile(index, gzipSync(JSON.stringify([[file, { key, text: text('Index') }]])));
  await saved(`${mtimeMs}:${size}:${ino}`); assert.equal(await name(), 'Index'); // used without opening the file
  await saved(`${mtimeMs - 1}:${size}:${ino}`); assert.equal(await name(), 'Disk'); // the file is newer
  await fs.writeFile(index, 'broken'); assert.equal(await name(), 'Disk');
});
