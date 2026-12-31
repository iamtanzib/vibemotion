const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const exists = (file) => fs.access(file).then(() => true, () => false);
const json = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
async function tree(root) {
  const files = {};
  async function visit(dir) { for (const e of await fs.readdir(dir, { withFileTypes: true })) { const file = path.join(dir, e.name); if (e.isDirectory()) await visit(file); else files[path.relative(root, file)] = await fs.readFile(file, 'utf8'); } }
  await visit(root); return files;
}

// Two uploads and one code project of the same clip, an unrelated upload, one old export, one finished render, cache and jobs.
async function fixture(t) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-org-'))), dir = path.join(base, 'app data'), source = path.join(base, 'source');
  const upload = (id, name, at, extra = {}) => ({ id, name, createdAt: at, updatedAt: at, status: 'ready', video: { source: 'source.mp4', playback: 'source.mp4', fps: 24, duration: 2 }, comments: [], ...extra });
  const code = (id, at) => ({ id, name: 'Code', createdAt: at, updatedAt: at, status: 'ready', comments: [], source: { engine: 'hyperframes', entry: 'index.html', sourceRoot: source, fingerprint: id }, video: { source: null, playback: null, fps: 30, width: 100, height: 100, duration: 3 } });
  const metas = [upload('upload-late', 'C1 render.mp4', 50), upload('upload-early', 'C1 (v1 preview).mp4', 10, { comments: [{ id: 'note', text: 'Bigger title', f: 3, createdAt: 11, updatedAt: 11 }] }), code('code-v1', 20), code('code-v2', 30), upload('other-video', 'Loose.mp4', 40)];
  const html = '<html><head></head><body data-composition-id="x" data-duration="3">1</body></html>', hash = require('node:crypto').createHash('sha256').update(html).digest('hex');
  for (const meta of metas) {
    const folder = path.join(dir, 'projects', meta.id); await fs.mkdir(path.join(folder, 'assets'), { recursive: true });
    await fs.writeFile(path.join(folder, 'project.json'), JSON.stringify(meta));
    if (meta.source) await fs.writeFile(path.join(folder, 'snapshot.json'), JSON.stringify({ files: [{ path: 'index.html', hash, size: html.length }], fingerprint: meta.id }));
    else await fs.writeFile(path.join(folder, 'source.mp4'), 'VIDEO-' + meta.id);
  }
  await fs.writeFile(path.join(dir, 'projects/code-v1/final.mp4'), 'RENDER');
  await fs.writeFile(path.join(dir, 'projects/library.json'), JSON.stringify({ schemaVersion: 1, projects: [{ id: 'code-v1', name: 'OC Emad C1 (v2)', createdAt: 20, versionIds: ['code-v1', 'code-v2'] }] }));
  const review = path.join(dir, 'reviews/c1-upload-early/v1-upload-early/2026-01-02_030405-abcdef'); await fs.mkdir(review, { recursive: true });
  await fs.writeFile(path.join(review, 'REVIEW.md'), '# Old'); await fs.writeFile(path.join(review, 'review.json'), JSON.stringify({ exportedAt: new Date(1000).toISOString(), version: { id: 'upload-early' }, comments: [{}] }));
  for (const [file, text] of [['source-objects/' + hash, html], ['runtime-cache/cleanup.off', ''], ['jobs/job-000001.json', JSON.stringify({ id: 'job-000001', projectId: 'code-v1', status: 'completed', createdAt: 1 })]]) { await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true }); await fs.writeFile(path.join(dir, file), text); }
  await fs.mkdir(source); await fs.writeFile(path.join(source, 'index.html'), html);

  let child, url, output = '';
  async function start() {
    const socket = net.createServer(); socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
    const port = socket.address().port; await new Promise((resolve) => socket.close(resolve));
    child = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: String(port), VIBEMOTION_DATA_DIR: dir, PATH: '', VIBEMOTION_AUTO_UPDATE: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    url = `http://127.0.0.1:${port}`; output = ''; child.stderr.on('data', (d) => { output += d; });
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (d) => { output += d; if (output.includes('running at')) resolve(); });
      child.once('exit', (c) => reject(new Error(`Server exited ${c}: ${output}`)));
    });
  }
  async function stop() { if (child?.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; } }
  t.after(async () => { await stop(); await fs.rm(base, { recursive: true, force: true }); });
  async function request(route, method = 'GET', body, status = 200, headers = {}) {
    const result = await fetch(url + route, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const value = await result.json(); assert.equal(result.status, status, JSON.stringify(value)); return value;
  }
  async function claude(name, args) {
    const mcp = spawn(process.execPath, [path.join(__dirname, '../mcp.js')], { env: { ...process.env, VIBEMOTION_DATA_DIR: dir }, stdio: ['pipe', 'pipe', 'ignore'] });
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) + '\n');
    let text = ''; for await (const d of mcp.stdout) { text += d; if (text.includes('\n')) break; } mcp.kill();
    const { result } = JSON.parse(text); return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
  }
  const root = path.join(base, 'VibeMotion Library'), clip = path.join(root, 'Clients/Open Commons/Emad/Clips/C1');
  const place = ['Open Commons', 'Emad', 'Clips'];
  const items = ['upload-late', 'upload-early', 'code-v1'].map((id) => ({ id, name: 'C1', place }));
  return { base, dir, root, clip, place, items, source, request, claude, start, stop, url: () => url };
}

test('setup sorts everything into folders, and undo puts every file back', async (t) => {
  const f = await fixture(t), before = await tree(f.dir);
  await f.start();
  await f.request('/api/library/setup', 'POST', { root: f.root, items: f.items });
  // By date, but the newest version stays live code.
  assert.deepEqual((await json(path.join(f.clip, 'video.json'))).versionIds, ['upload-early', 'upload-late', 'code-v1', 'code-v2']);
  assert.equal(await fs.readFile(path.join(f.clip, 'Versions/V01/source.mp4'), 'utf8'), 'VIDEO-upload-early');
  assert.equal(await fs.readFile(path.join(f.clip, 'Renders/C1 V03.mp4'), 'utf8'), 'RENDER');
  assert.equal(await fs.readFile(path.join(f.clip, 'Reviews/V01 2026-01-02 03.04.05/REVIEW.md'), 'utf8'), '# Old');
  assert.ok(await exists(path.join(f.root, 'Inbox/Loose.mp4/Versions/V01/source.mp4')));
  assert.ok(await exists(path.join(f.root, 'System/Cache/cleanup.off')));
  assert.equal(await (await fetch(f.url() + '/media/code-v1/final.mp4')).text(), 'RENDER');
  assert.equal((await f.request('/api/projects/code-v2/source-file?path=index.html')).path, 'index.html');
  // The export made before this feature is found again, at its new path.
  assert.equal((await f.request('/api/projects/upload-early/last-export')).last.dir, path.join(f.clip, 'Reviews/V01 2026-01-02 03.04.05'));
  await f.stop(); await f.start();
  assert.equal((await f.request('/api/projects')).length, 2);
  await f.request('/api/projects/code-v1/organize', 'POST', { name: 'Renamed', place: ['Other'] }); // undo must follow moved videos
  await f.request('/api/library/undo', 'POST', {});
  const after = await tree(f.dir);
  for (const own of ['.server.json', 'local-settings.json', 'recent.json']) { delete after[own]; delete before[own]; }
  assert.deepEqual(after, before);
  assert.equal((await f.request('/api/projects')).length, 4);
});

test('an interrupted setup is put back on the next start', async (t) => {
  const f = await fixture(t), before = await tree(f.dir);
  const moves = [{ from: path.join(f.dir, 'projects/code-v1'), to: path.join(f.clip, 'Versions/V01') }, { from: path.join(f.clip, 'Versions/V01/final.mp4'), to: path.join(f.clip, 'Renders/C1 V01.mp4') }, { from: path.join(f.dir, 'jobs'), to: path.join(f.root, 'System/Jobs') }];
  await fs.writeFile(path.join(f.dir, '.library-migration.json'), JSON.stringify({ root: f.root, moves }));
  for (const m of moves.slice(0, 2)) { await fs.mkdir(path.dirname(m.to), { recursive: true }); await fs.rename(m.from, m.to); }
  await f.start();
  const after = await tree(f.dir); for (const k of Object.keys(after)) if (k.startsWith('.server.json')) delete after[k]; // the server may still be writing it
  assert.deepEqual(after, before);
  assert.equal((await f.request('/api/projects')).length, 4);
});

test('a failed setup leaves the original library working', async (t) => {
  const f = await fixture(t), before = await tree(f.dir);
  await fs.chmod(path.join(f.dir, 'source-objects'), 0o500); await fs.mkdir(f.root); await fs.writeFile(path.join(f.root, 'mine.txt'), 'keep');
  await f.start();
  // One folder cannot be moved: everything already moved goes back.
  await f.request('/api/library/setup', 'POST', { root: path.join(f.base, 'Blocked'), items: f.items }, 500);
  assert.equal(await exists(path.join(f.dir, '.library-migration.json')), false);
  assert.equal((await f.request('/api/projects')).length, 4);
  await fs.chmod(path.join(f.dir, 'source-objects'), 0o755);
  // The chosen folder has other files, so a subfolder is used and those files are left alone.
  const result = await f.request('/api/library/setup', 'POST', { root: f.root, items: [] });
  assert.equal(result.root, path.join(f.root, 'VibeMotion Library'));
  assert.equal(await fs.readFile(path.join(f.root, 'mine.txt'), 'utf8'), 'keep');
  await f.request('/api/library/undo', 'POST', {});
  await f.request('/api/library/setup', 'POST', { root: f.root, items: [{ id: 'code-v1', place: ['', 'no client'] }] }, 400);
  await f.request('/api/library/setup', 'POST', { root: path.join(f.dir, 'projects', 'x') }, 400);
  const after = await tree(f.dir); for (const own of ['.server.json', 'local-settings.json']) delete after[own];
  assert.deepEqual(after, before);
});

test('videos and folders can be moved, renamed, stacked and deleted without losing files', async (t) => {
  const f = await fixture(t); await f.start();
  await f.request('/api/library/setup', 'POST', { root: f.root, items: f.items });
  const video = (name) => path.join(f.root, 'Clients/Open Commons/Emad/Clips', name);
  await f.request('/api/projects/other-video/organize', 'POST', { place: f.place, name: 'C2: "Best" / cut', stage: 'approved' });
  assert.ok(await exists(path.join(video('C2- -Best- - cut'), 'Versions/V01/source.mp4')));
  assert.equal((await f.request('/api/projects/other-video')).stage, 'approved');
  // A second video with the same name keeps its own folder.
  await f.request('/api/projects/other-video/organize', 'POST', { name: 'C1' });
  assert.ok(await exists(video('C1 (2)')));
  assert.equal((await f.request('/api/projects/other-video')).projectName, 'C1');
  // Renamed and moved by hand in Finder.
  await fs.rename(video('C1 (2)'), path.join(f.root, 'Clients/Open Commons/Emad/Hand named'));
  const moved = await f.request('/api/projects/other-video'); assert.equal(moved.projectName, 'Hand named'); assert.deepEqual(moved.place, ['Open Commons', 'Emad']);
  // A copy made in Finder must not break the library.
  await fs.cp(f.clip, video('C1 copy'), { recursive: true });
  assert.equal((await f.request('/api/projects')).length, 2);
  await fs.rm(video('C1 copy'), { recursive: true });
  // Folder operations.
  await f.request('/api/library/folders', 'POST', { place: ['Diksha', 'James Episode', 'Intro'] });
  await f.request('/api/library/folders/move', 'POST', { from: ['Open Commons', 'Emad'], to: ['Diksha', 'Emad'] });
  await f.request('/api/library/folders/move', 'POST', { from: ['Diksha', 'Emad'], to: ['Diksha', 'James Episode'] }, 409);
  assert.deepEqual((await f.request('/api/projects/code-v2')).place, ['Diksha', 'Emad', 'Clips']);
  await f.request('/api/library/folders/remove', 'POST', { place: ['Diksha', 'Emad'] }, 409);
  await f.request('/api/library/folders/remove', 'POST', { place: ['Diksha', 'James Episode'] });
  for (const bad of [['..', 'x'], ['a', 'b', 'c', 'd'], 'Diksha', [{}]]) await f.request('/api/library/folders', 'POST', { place: bad }, 400);
  await f.request('/api/library/folders/remove', 'POST', { place: ['Diksha'] }, 409);
  // Stacking keeps the review and render folders, and puts versions in upload order.
  const stacked = await f.request('/api/projects/other-video/versions/import', 'POST', { projectIds: ['code-v1'] });
  assert.deepEqual(stacked.versions.map((v) => v.id), ['upload-early', 'code-v1', 'code-v2', 'other-video', 'upload-late']);
  const home = path.join(f.root, 'Clients/Diksha/Emad/Hand named');
  assert.equal(await fs.readFile(path.join(home, 'Versions/V04/source.mp4'), 'utf8'), 'VIDEO-other-video');
  assert.deepEqual((await fs.readdir(path.join(home, 'Versions'))).sort(), ['V01', 'V02', 'V03', 'V04', 'V05']);
  assert.equal(await (await fetch(f.url() + '/media/code-v1/final.mp4')).text(), 'RENDER');
  assert.ok((await f.request('/api/projects/upload-early/last-export')).last);
  // Uploading straight into a section, then deleting: the files stay recoverable.
  const added = await f.request('/api/projects', 'POST', 'NEW', 200, { 'X-Filename': 'Clip 9.mp4', 'X-Place': encodeURIComponent(JSON.stringify(['Diksha', 'Emad', 'Clips'])) });
  assert.ok(await exists(path.join(f.root, 'Clients/Diksha/Emad/Clips/Clip 9.mp4/Versions/V01/source.mp4')));
  while ((await f.request(`/api/projects/${added.id}`)).status !== 'ready') await new Promise((r) => setTimeout(r, 10));
  await f.request(`/api/projects/${added.id}`, 'DELETE');
  assert.equal((await fs.readdir(path.join(f.root, 'Deleted'))).length, 1);
  assert.deepEqual(await fs.readdir(path.join(f.root, 'System/Temp')), []);
  await f.request('/api/library/undo', 'POST', {});
});

test('last export is offered only while the notes are unchanged', async (t) => {
  const f = await fixture(t); await f.start();
  const id = 'upload-early', last = async () => (await f.request(`/api/projects/${id}/last-export`)).last;
  const { comments } = await f.request(`/api/projects/${id}`), put = (c) => f.request(`/api/projects/${id}`, 'PUT', { comments: c });
  assert.ok((await last()).dir.endsWith('2026-01-02_030405-abcdef'));
  await put([...comments, { id: 'second', text: 'New', f: 9, createdAt: Date.now(), updatedAt: Date.now() }]);
  assert.equal(await last(), null);
  const { comments: two } = await f.request(`/api/projects/${id}`);
  const { dir } = await f.request(`/api/projects/${id}/export`, 'POST', { md: '# R', json: { exportedAt: new Date().toISOString(), version: { id }, comments: two } });
  assert.equal((await last()).dir, dir);
  await put(two.map((c) => ({ ...c, sentAt: 5 }))); assert.equal((await last()).dir, dir); // sending is not a change
  await put(two.map((c) => ({ ...c, text: c.text + '!' }))); assert.equal(await last(), null);
  await put(two); assert.equal((await last()).dir, dir); // changed back
  await fs.rm(dir, { recursive: true }); assert.equal(await last(), null);
});

test('Claude tools sort videos, reuse folder names and never delete', async (t) => {
  const f = await fixture(t); await f.start();
  assert.equal((await f.claude('vibemotion_library', {})).organized, false);
  assert.equal((await f.claude('vibemotion_plan_library', { items: [{ projectId: 'other-video', client: 'Diksha', project: 'James Episode', section: 'Clips', name: 'Clip 1' }] })).items, 1);
  assert.deepEqual((await f.request('/api/library')).plan[0].place, ['Diksha', 'James Episode', 'Clips']);
  await f.request('/api/library/setup', 'POST', { root: f.root, items: (await f.request('/api/library')).plan });
  assert.match((await f.claude('vibemotion_organize', { projectId: 'upload-late', client: 'Diksha', project: 'James' })).error, /"James Episode" does/);
  await f.claude('vibemotion_organize', { projectId: 'upload-late', client: 'Diksha', project: 'James Episode', section: 'Clips', name: 'Clip 2', status: 'in-review' });
  const found = await f.claude('vibemotion_library', { client: 'diksha' });
  assert.deepEqual(found.videos.map((v) => [v.name, v.location, v.status]).sort(), [['Clip 1', 'Diksha > James Episode > Clips', ''], ['Clip 2', 'Diksha > James Episode > Clips', 'in-review']]);
  const source = path.join(f.base, 'second'); await fs.cp(f.source, source, { recursive: true });
  const registered = await f.claude('vibemotion_register_project', { path: source, name: 'Clip 3', client: 'Diksha', project: 'James Episode', section: 'Clips' });
  assert.deepEqual(registered.place, ['Diksha', 'James Episode', 'Clips']);
  await fs.writeFile(path.join(source, 'index.html'), '<html><head></head><body data-composition-id="x" data-duration="4">2</body></html>');
  const saved = await f.claude('vibemotion_checkpoint', { projectId: registered.id }), versions = path.join(f.root, 'Clients/Diksha/James Episode/Clips/Clip 3/Versions');
  assert.equal(saved.versionNumber, 1); assert.deepEqual((await fs.readdir(versions)).sort(), ['V01', 'V01 save 1']);
  const named = await f.claude('vibemotion_checkpoint', { projectId: registered.id, name: 'Round 2' });
  assert.equal(named.id, saved.id); assert.equal(named.versionNumber, 2, 'naming the newest save makes it a version');
  assert.deepEqual((await fs.readdir(versions)).sort(), ['V01', 'V02']);
  assert.ok(!(await f.claude('vibemotion_delete', {})).ok);
});

test('a disconnected library is reported and never recreated, and locations can change', async (t) => {
  const f = await fixture(t); await f.start();
  await f.request('/api/library/setup', 'POST', { root: f.root, items: f.items });
  const away = f.root + ' away'; await fs.rename(f.root, away);
  await f.request('/api/projects', 'GET', undefined, 503);
  assert.match((await f.request('/api/library')).error, /Reconnect/);
  await f.stop(); await f.start();
  assert.equal(await exists(f.root), false);
  await f.request('/api/library/locations', 'PUT', { libraryDir: away });
  assert.equal((await f.request('/api/projects')).length, 2);
  const next = path.join(f.base, 'new place'); await fs.mkdir(next);
  await f.request('/api/library/locations', 'PUT', { libraryDir: next });
  assert.equal(await exists(away), false); assert.equal((await f.request('/api/projects')).length, 2);
  const cache = path.join(f.base, 'fast disk'); await fs.mkdir(cache);
  const state = await f.request('/api/library/locations', 'PUT', { cacheDir: cache });
  assert.equal(state.cacheDir, path.join(cache, 'VibeMotion Cache')); assert.ok(await exists(path.join(cache, 'VibeMotion Cache/cleanup.off')));
  await f.request('/api/library/setup', 'POST', { root: f.root }, 409);
  await f.request('/api/library/undo', 'POST', {}, 409);
  await f.request('/api/projects/code-v1/organize', 'POST', { name: 'x' }, 403, { Origin: 'https://example.com' });
  await f.request('/api/library/undo', 'POST', {}, 409, { Origin: f.url().replace('http:', 'https:') });
  const page = await (await fetch(f.url() + '/preview/code-v2/?channel=phone-check')).text();
  assert.match(page, /__VM\.parentOrigin=location\.origin/, 'the preview page takes its address from where it was opened, so https from the phone works');
  assert.doesNotMatch(page, /"(sourceUrl|parentOrigin)":"http/);
});

test('renders land in the video folder or the chosen renders folder, named after the video', async (t) => {
  const { createStorage, MARKER } = require('../storage'), { createLibrary } = require('../library'), { saveRender, renderFile } = require('../outputs');
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-render-')); t.after(() => fs.rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'Lib'), storage = createStorage(base, { libraryDir: root }), library = createLibrary(storage.projects, storage);
  await fs.mkdir(root); await fs.writeFile(path.join(root, MARKER), '{}');
  const dir = await library.stage('version-1');
  assert.equal(library.saving, true);
  await fs.writeFile(path.join(dir, 'project.json'), JSON.stringify({ id: 'version-1', name: 'x', createdAt: 1, video: {} }));
  await library.save({ projects: [{ id: 'version-1', name: 'Clip 1.mp4', createdAt: 1, versionIds: ['version-1'], place: ['A', 'B', 'Clips'] }], versions: new Map([['version-1', { video: {} }]]) });
  assert.equal(library.saving, false);
  const render = async (text) => { const file = path.join(base, 'out.mp4'); await fs.writeFile(file, text); return saveRender({ library, id: 'version-1', file }); };
  assert.equal(await render('one'), path.join(root, 'Clients/A/B/Clips/Clip 1.mp4/Renders/Clip 1 V01.mp4'));
  const outside = path.join(base, 'Renders'); await fs.mkdir(outside); storage.use({ libraryDir: root, rendersDir: outside });
  assert.equal(await render('two'), path.join(outside, 'A/B/Clips/Clip 1 V01.mp4'));
  assert.equal(await render('three'), path.join(outside, 'A/B/Clips/Clip 1 V01 (2).mp4')); // earlier renders are never overwritten
  assert.equal(await fs.readFile(await renderFile({ library, id: 'version-1' }), 'utf8'), 'three');
  storage.lock = 'Moving'; await assert.rejects(library.stage('version-2'), /Moving/);
});
