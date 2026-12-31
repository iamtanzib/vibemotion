const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLibrary } = require('../library');
const { createSourceProjects } = require('../source-projects');
const { createCacheCleaner, OFF_FILE } = require('../cache-cleaner');

const DAY = 24 * 60 * 60 * 1000;
const exists = (file) => fs.access(file).then(() => true, () => false);

async function setup(t, count) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-clean-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'film'), dataDir = path.join(dir, 'data');
  await fs.mkdir(path.join(dataDir, 'projects'), { recursive: true }); await fs.mkdir(project);
  const html = (n) => `<html><head></head><body data-composition-id="film" data-duration="3">${n}</body></html>`;
  await fs.writeFile(path.join(project, 'clip.mp4'), Buffer.alloc(2 * 1024 * 1024, 7));
  const library = createLibrary(path.join(dataDir, 'projects'));
  const open = () => createSourceProjects({ dataDir, appDir: path.resolve(__dirname, '..'), library });
  const first = open(), ids = [];
  for (let n = 0; n < count; n++) {
    await fs.writeFile(path.join(project, 'index.html'), html(n));
    const version = n ? await first.checkpoint(ids[0]) : await first.register({ path: project, name: 'Film' });
    ids.push(version.id); await first.build(version.id);
  }
  const copy = (id) => path.join(dataDir, 'runtime-cache', id);
  // Version 0 was opened longest ago. Birth times stay earlier than the use times, as in a real library.
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 100 * DAY);
  const used = (id, daysAgo) => fs.utimes(path.join(copy(id), 'workspace/.vm-ready'), new Date(now + (100 - daysAgo) * DAY), new Date(now + (100 - daysAgo) * DAY));
  for (const [n, id] of ids.entries()) await used(id, 50 - n);
  const sources = open(); // a fresh app run
  const cleaner = (options) => createCacheCleaner({ library, sources, limitBytes: 0, log() {}, ...options });
  return { dataDir, ids, copy, used, sources, cleaner, html };
}

test('cleanup removes the least recently opened copies first and they rebuild with history intact', async (t) => {
  const { dataDir, ids, copy, sources, cleaner, html } = await setup(t, 4);
  const objects = async () => (await fs.readdir(path.join(dataDir, 'source-objects'))).sort();
  const before = await objects();
  await fs.mkdir(path.join(dataDir, 'runtime-cache/agents/x/workspace'), { recursive: true });
  await fs.writeFile(path.join(dataDir, 'runtime-cache/agents/x/workspace/edit.txt'), 'unfinished');
  await fs.mkdir(path.join(dataDir, 'runtime-cache/trash-old'));
  await fs.writeFile(path.join(copy(ids[0]), 'workspace/._index.html'), 'written by macOS on exFAT drives');

  const plan = await cleaner().sweep({ dryRun: true });
  assert.deepEqual(plan.removed.map((r) => r.id), ids);
  assert.ok(plan.total < 1024 * 1024, 'preview copies hold no media');
  for (const id of ids) assert.ok(await exists(copy(id)), 'a dry run deletes nothing');

  await cleaner({ limitBytes: plan.total / 2 }).sweep();
  assert.deepEqual(await Promise.all(ids.map((id) => exists(copy(id)))), [false, false, true, true]);
  assert.deepEqual((await fs.readdir(path.join(dataDir, 'runtime-cache'))).filter((n) => n.startsWith('trash-')), []);
  assert.ok(await exists(path.join(dataDir, 'runtime-cache/agents/x/workspace/edit.txt')));
  assert.deepEqual(await objects(), before);

  const { workspace } = await sources.build(ids[0]);
  assert.equal(await fs.readFile(path.join(workspace, 'index.html'), 'utf8'), html(0));
  assert.equal(await exists(path.join(workspace, 'clip.mp4')), false, 'footage is played from the saved file, not copied');
});

test('cleanup keeps recent, edited, unrebuildable and busy copies', async (t) => {
  const { dataDir, ids, copy, sources, cleaner } = await setup(t, 5);
  const [opened, extra, edited, broken, normal] = ids;
  await sources.build(opened); // opening an old version makes it recent
  await fs.writeFile(path.join(copy(extra), 'workspace/my-notes.txt'), 'only here');
  await fs.utimes(path.join(copy(edited), 'workspace/index.html'), new Date(), new Date(Date.now()));
  const { snapshot } = await sources.manifest(broken);
  await fs.rm(path.join(dataDir, 'source-objects', snapshot.files.find((f) => f.path === 'index.html').hash));

  await cleaner({ isIdle: async () => false }).sweep();
  assert.ok(await exists(copy(normal)), 'nothing is removed while a job runs');
  await fs.writeFile(path.join(dataDir, 'runtime-cache', OFF_FILE), '');
  await cleaner().sweep();
  assert.ok(await exists(copy(normal)), 'cleanup.off turns cleanup off');
  await fs.rm(path.join(dataDir, 'runtime-cache', OFF_FILE));

  const result = await cleaner().sweep();
  assert.deepEqual(result.removed.map((r) => r.id), [normal]);
  assert.deepEqual(result.kept.sort(), [extra, edited, broken].sort());
  for (const id of [opened, extra, edited, broken]) assert.ok(await exists(copy(id)));
});

test('opening a version during its removal rebuilds it, and forced removal frees a deleted project', async (t) => {
  const { ids, copy, sources } = await setup(t, 1);
  const removal = sources.evict(ids[0], { unusedForMs: DAY });
  const [removed, built] = await Promise.all([removal, removal.then(() => sources.build(ids[0])), sources.build(ids[0])]);
  assert.equal(removed || await exists(built.workspace), true);
  assert.ok(await exists(path.join(built.workspace, 'index.html')));
  assert.equal(await sources.evict(ids[0], { unusedForMs: DAY }), false, 'just opened');
  assert.equal(await sources.evict(ids[0]), true);
  assert.equal(await exists(copy(ids[0])), false);
});
