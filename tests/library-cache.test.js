const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLibrary, writeJson } = require('../library');

test('cached library reads see saves and deletes, and never leak unsaved edits', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-cache-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'project-one', 'project.json');
  await fs.mkdir(path.dirname(file));
  const meta = { id: 'project-one', name: 'One', createdAt: 1, video: {}, comments: [] };
  await writeJson(file, meta);
  const library = createLibrary(dir);
  const comments = async () => (await library.read()).versions.get('project-one')?.comments;
  (await library.read()).versions.get('project-one').comments.push('unsaved');
  assert.deepEqual(await comments(), []);
  await writeJson(file, { ...meta, comments: ['saved'] });
  assert.deepEqual(await comments(), ['saved']);
  await fs.rm(path.dirname(file), { recursive: true });
  assert.equal(await comments(), undefined);
});
