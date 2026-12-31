const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createLibrary } = require('../library');
const { createSourceProjects } = require('../source-projects');
const { createCaptions, validateDoc } = require('../captions');

const doc = () => ({
  version: 2,
  words: [{ id: 0, w: 'they', s: 0.1, e: 0.3 }, { id: 1, w: 'did', s: 0.3, e: 0.5 }, { id: 2, w: 'explaining', s: 0.6, e: 1.1 }],
  global: { goldTop: '#F8E2BC', gold: '#E8C38B', goldDeep: '#C29256', boxTop: '#F8E2BC', box: '#E8C38B', boxDeep: '#D2A468', shadow: 0.6, glow: 1, sheen: 0.3 },
  blocks: [{ id: '1', s: 0, e: 1.5, aroll: true, anim: 'up', track: 0, els: [
    { id: 'top', role: 'lead', text: 'they did', words: [0, 1], font: 'Inter Tight', weight: 400, size: 62, track: -0.04, color: 'white', case: 'none', box: 'none', anchor: 'left', x: 100, y: 1100, z: 0 },
    { id: 'hero', role: 'hero', text: 'explaining', words: [2, 2], font: 'Inter Tight', weight: 600, size: 150, track: -0.058, color: 'gold', case: 'none', box: 'none', anchor: 'center', x: 540, y: 1180, z: 1 }] }],
});

test('caption documents are validated before they can become a version', () => {
  assert.deepEqual(validateDoc(doc()), []);
  const bad = doc(); bad.blocks[0].els[0].words = [0, 9];
  assert.match(validateDoc(bad).join(' '), /words out of range/);
  const overlap = doc(); overlap.blocks.push({ ...JSON.parse(JSON.stringify(overlap.blocks[0])), id: '2', s: 1, e: 2 });
  assert.match(validateDoc(overlap).join(' '), /overlap on the same track/);
  overlap.blocks[1].track = 1;
  assert.deepEqual(validateDoc(overlap), []);
  assert.match(validateDoc({ version: 1 }).join(' '), /version 2/);
});

test('saving captions makes a new version and writes back only an unchanged project file', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-captions-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'reel'), dataDir = path.join(dir, 'data');
  await fs.mkdir(path.join(dataDir, 'projects'), { recursive: true }); await fs.mkdir(path.join(project, 'src'), { recursive: true });
  await fs.symlink(path.resolve(__dirname, '../node_modules'), path.join(project, 'node_modules'), 'junction');
  await fs.writeFile(path.join(project, 'src/Root.tsx'), `import React from 'react'; import {Composition, AbsoluteFill} from 'remotion'; import C from './captions.json'; const Film=()=> <AbsoluteFill>{(C as any).blocks.length}</AbsoluteFill>; export const Root=()=> <Composition id="Film" component={Film} width={1080} height={1920} fps={30} durationInFrames={60}/>;`);
  await fs.writeFile(path.join(project, 'src/index.ts'), "import {registerRoot} from 'remotion'; import {Root} from './Root'; registerRoot(Root);");
  await fs.writeFile(path.join(project, 'remotion.config.ts'), 'export {};');
  await fs.writeFile(path.join(project, 'src/captions.json'), JSON.stringify(doc()));
  const library = createLibrary(path.join(dataDir, 'projects'));
  const sources = createSourceProjects({ dataDir, appDir: path.resolve(__dirname, '..'), library });
  const captions = createCaptions({ dataDir, library, sources });
  const first = await sources.register({ path: project, name: 'Reel' });

  const read = await captions.read(first.id);
  assert.equal(read.path, 'src/captions.json'); assert.equal(read.doc.blocks.length, 1);

  const edited = read.doc; edited.blocks[0].els[1].size = 170;
  const saved = await captions.save(first.id, { doc: edited });
  assert.equal(saved.wroteSource, true);
  assert.equal(saved.version.versionNumber, 2);
  assert.equal((await captions.read(saved.version.id)).doc.blocks[0].els[1].size, 170);
  assert.equal((await captions.read(first.id)).doc.blocks[0].els[1].size, 150, 'the old version is unchanged');
  assert.equal(JSON.parse(await fs.readFile(path.join(project, 'src/captions.json'), 'utf8')).blocks[0].els[1].size, 170);
  assert.equal((await sources.checkpoint(saved.version.id)).id, saved.version.id, 'write-back does not create a duplicate version');

  await assert.rejects(captions.save(first.id, { doc: edited }), /latest version/);
  await assert.rejects(captions.save(saved.version.id, { doc: { version: 2, words: [], blocks: [] } }), /no words/);

  // Someone (Claude, or the editor in code) changed the project file meanwhile: the version is saved, the file is kept.
  await fs.writeFile(path.join(project, 'src/captions.json'), JSON.stringify({ ...doc(), note: 'changed elsewhere' }));
  const again = (await captions.read(saved.version.id)).doc; again.blocks[0].anim = 'left';
  const third = await captions.save(saved.version.id, { doc: again });
  assert.equal(third.wroteSource, false); assert.match(third.reason, /changed since/);
  assert.equal(JSON.parse(await fs.readFile(path.join(project, 'src/captions.json'), 'utf8')).note, 'changed elsewhere');
  assert.equal((await captions.read(third.version.id)).doc.blocks[0].anim, 'left');
});

test('caption templates keep only well-formed entries', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-tpl-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const captions = createCaptions({ library: { storage: require('../storage').createStorage(dir) }, sources: null });
  assert.deepEqual(await captions.readTemplates(), []);
  const kept = await captions.saveTemplates([{ name: 'Mine', slots: [{ role: 'hero', size: 150 }] }, { name: 'No hero', slots: [] }]);
  assert.deepEqual(kept.map((x) => x.name), ['Mine']);
  assert.deepEqual((await captions.readTemplates()).map((x) => x.name), ['Mine']);
});
