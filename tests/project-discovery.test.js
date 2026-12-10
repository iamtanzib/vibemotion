const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { discoverProjects } = require('../project-discovery');
const { createFolderPicker } = require('../folder-picker');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-discovery-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const write = async (name, content) => { const target = path.join(root, name); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, content); };
  return { root, write };
}

test('a parent folder finds a nested HyperFrames project without copying or changing files', async (t) => {
  const { root, write } = await fixture(t);
  const html = '<div data-composition-id="main" data-duration="8"></div>';
  await write('videos/short3/index.html', html); await write('voice.mp3', 'audio');
  const result = await discoverProjects(root);
  assert.equal(result.projects.length, 1); assert.equal(result.projects[0].engine, 'hyperframes');
  assert.equal(result.projects[0].path, await fs.realpath(path.join(root, 'videos/short3'))); assert.equal(result.projects[0].relativePath, path.join('videos', 'short3'));
  assert.equal(await fs.readFile(path.join(root, 'videos/short3/index.html'), 'utf8'), html);
  assert.deepEqual((await fs.readdir(root)).sort(), ['videos', 'voice.mp3']);
  assert.equal((await discoverProjects(`'${path.join(root, 'videos/short3/index.html')}'`)).projects[0].relativePath, '.');
});

test('discovery lists multiple projects and Remotion compositions while ignoring ordinary websites', async (t) => {
  const { root, write } = await fixture(t);
  await write('film/package.json', JSON.stringify({ dependencies: { remotion: '4' } }));
  await write('film/src/index.ts', 'registerRoot(Root);');
  await write('film/src/Root.tsx', '<Composition\n id="Intro" durationInFrames={30}/><Composition id="Final" durationInFrames={60}/>');
  await write('web/index.html', '<html>A normal website</html>');
  await write('motion/index.html', '<script>window.__timelines={}</script>');
  const result = await discoverProjects(root);
  assert.deepEqual(result.projects.map((p) => p.engine), ['remotion', 'hyperframes']);
  assert.deepEqual(result.projects[0].compositions, ['Intro', 'Final']);
  assert.equal(result.projects[0].compositionId, 'Intro');
});

test('discovery skips dependencies, private folders, asset copies, and symlinks, and reports scan limits', async (t) => {
  const { root, write } = await fixture(t);
  for (const dir of ['node_modules/demo', '.private', 'assets/demo', 'renders/demo']) await write(`${dir}/index.html`, '<div data-composition-id="ignored"></div>');
  await write('deep/inside/index.html', '<div data-composition-id="main"></div>');
  await fs.symlink(root, path.join(root, 'loop'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await discoverProjects(root)).projects.length, 1);
  const shallow = await discoverProjects(root, { maxDepth: 1 });
  assert.equal(shallow.projects.length, 0); assert.equal(shallow.truncated, true);
  assert.equal((await discoverProjects(root, { maxDirectories: 1 })).truncated, true);
  await assert.rejects(discoverProjects('relative/folder'), /Browse/);
  await assert.rejects(discoverProjects(path.join(root, 'missing')), /could not be found/);
});

test('native picker handles spaces, cancellation, and unavailable dialogs without using a shell', async () => {
  const calls = [];
  const choose = createFolderPicker({ platform: 'darwin', run: async (...args) => { calls.push(args); return { stdout: '/Users/you/My Video/\n' }; } });
  assert.equal(await choose(), '/Users/you/My Video/'); assert.equal(calls[0][0], 'osascript');
  assert.equal(calls[0][1][0], '-e'); assert.match(calls[0][1][1], /choose folder/);
  const cancel = createFolderPicker({ platform: 'darwin', run: async () => { throw Object.assign(new Error('cancelled'), { stderr: 'User canceled. (-128)' }); } });
  assert.equal(await cancel(), null);
  const unavailable = createFolderPicker({ platform: 'linux', run: async () => { throw Object.assign(new Error('not found'), { code: 'ENOENT' }); } });
  await assert.rejects(unavailable(), /Enter a folder location/);
});

test('native picker prevents stacked dialogs and can reopen after cancellation', async () => {
  let finish;
  const choose = createFolderPicker({ platform: 'win32', run: () => new Promise((resolve) => { finish = resolve; }) });
  const first = choose(); await assert.rejects(choose(), { status: 409 }); finish({ stdout: '' });
  assert.equal(await first, null);
  const second = choose(); finish({ stdout: 'C:\\Videos\\My Film' }); assert.equal(await second, 'C:\\Videos\\My Film');
});
