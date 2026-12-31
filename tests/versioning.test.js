const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

test('project versioning preserves legacy data, isolates reviews, and survives restart', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-test-'));
  let child, base;
  async function start() {
    const socket = net.createServer(); socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
    const port = socket.address().port; await new Promise((resolve) => socket.close(resolve));
    child = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
      // Exercise the supported no-FFmpeg fallback, independent of the developer's tools.
      env: { ...process.env, PORT: String(port), VIBEMOTION_DATA_DIR: dir, PATH: '' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    base = `http://127.0.0.1:${port}`;
    let output = '';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server did not start: ' + output)), 5000);
      child.stdout.on('data', (data) => { output += data; if (output.includes('running at')) { clearTimeout(timer); resolve(); } });
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited: ${code}`)); });
    });
  }
  async function stop() { if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; } }
  t.after(async () => { await stop(); await fs.rm(dir, { recursive: true, force: true }); });
  async function request(route, method = 'GET', body, status = 200, headers = {}) {
    const result = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const value = await result.json(); assert.equal(result.status, status, JSON.stringify(value)); return value;
  }
  async function upload(route, name, data = 'VIDEO') {
    const result = await fetch(base + route, { method: 'POST', headers: { 'X-Filename': encodeURIComponent(name) }, body: data });
    const value = await result.json(); assert.equal(result.status, 200, JSON.stringify(value)); return value;
  }
  async function ready(id) {
    for (let i = 0; i < 50; i++) {
      const version = await request(`/api/projects/${id}`); if (version.status === 'ready') return version;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Version did not become ready');
  }
  const first = { id: 'legacy-first', name: 'Film_v1.mp4', createdAt: 1, updatedAt: 1, status: 'ready',
    video: { source: 'source.mp4', playback: 'source.mp4', fps: 24, duration: 2 },
    comments: [{ id: 'original', text: 'Original note', f: 12, shapes: [], refs: ['ref.png'] }] };
  const second = { ...first, id: 'legacy-second', name: 'Film_v2.mp4', createdAt: 2, updatedAt: 2,
    comments: [{ id: 'newer', text: 'Second cut note', f: 24, shapes: [] }] };
  for (const meta of [first, second]) {
    const folder = path.join(dir, 'projects', meta.id); await fs.mkdir(path.join(folder, 'assets'), { recursive: true });
    await fs.writeFile(path.join(folder, 'project.json'), JSON.stringify(meta));
    await fs.writeFile(path.join(folder, 'source.mp4'), meta.id);
    await fs.writeFile(path.join(folder, 'assets/ref.png'), 'REFERENCE-' + meta.id);
  }
  await start();

  await t.test('legacy uploads load without modifying their files', async () => {
    const list = await request('/api/projects'); assert.equal(list.length, 2); assert.equal(list[0].versionCount, 1);
    assert.equal(await fs.readFile(path.join(dir, 'projects/legacy-first/project.json'), 'utf8'), JSON.stringify(first));
    await assert.rejects(fs.access(path.join(dir, 'projects/library.json')), { code: 'ENOENT' });
  });
  await t.test('aborted media requests do not stop the server', async () => {
    await Promise.all(Array.from({ length: 25 }, async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2);
      try { const response = await fetch(base + '/media/legacy-first/source.mp4', { signal: controller.signal }); await response.arrayBuffer(); }
      catch (e) { assert.ok(e.name === 'AbortError' || e.cause?.code === 'UND_ERR_ABORTED'); }
      finally { clearTimeout(timer); }
    }));
    assert.equal((await request('/api/projects')).length, 2);
  });
  await t.test('grouping preserves comments, references, links, and chronological order', async () => {
    const result = await request('/api/projects/legacy-second/versions/import', 'POST', { projectIds: ['legacy-first'], name: 'Film' });
    assert.equal(result.projectName, 'Film'); assert.deepEqual(result.versions.map((v) => v.id), [first.id, second.id]);
    assert.equal((await request('/api/projects')).length, 1);
    const old = await request('/api/projects/legacy-first'); assert.deepEqual(old.comments, first.comments); assert.equal(old.versionNumber, 1);
    assert.equal(await (await fetch(base + '/media/legacy-first/assets/ref.png')).text(), 'REFERENCE-legacy-first');
    assert.equal(await (await fetch(base + '/media/legacy-second/source.mp4', { headers: { Range: 'bytes=0-5' } })).text(), 'legacy');
    assert.equal(await fs.readFile(path.join(dir, 'projects/legacy-first/project.json'), 'utf8'), JSON.stringify(first));
  });
  let third;
  await t.test('revision uploads append and start with an empty independent review', async () => {
    third = await upload('/api/projects/legacy-first/versions', 'Film_v3.mp4');
    assert.equal(third.versionNumber, 3); assert.deepEqual(third.comments, []); assert.equal(third.projectName, 'Film');
    assert.equal((await ready(third.id)).video.playback, 'source.mp4');
    await request(`/api/projects/${third.id}`, 'PUT', { comments: [{ id: 'third-note', text: 'Only V3' }], fps: 60, projectName: 'Renamed Film' });
    assert.deepEqual((await request('/api/projects/legacy-first')).comments, first.comments);
    assert.equal((await request('/api/projects/legacy-first')).video.fps, 24);
    assert.equal((await request('/api/projects/legacy-first')).projectName, 'Renamed Film');
    const list = await request('/api/projects'); assert.equal(list[0].versionCount, 3); assert.equal(list[0].latestVersionId, third.id); assert.equal(list[0].comments, 3);
  });
  await t.test('invalid merges and failed uploads leave existing projects unchanged', async () => {
    const before = await fs.readFile(path.join(dir, 'projects/library.json'), 'utf8');
    await request('/api/projects/legacy-first/versions/import', 'POST', { projectIds: ['legacy-second'] }, 400);
    await request('/api/projects/legacy-first/versions/import', 'POST', { projectIds: ['missing-project'] }, 404);
    await request('/api/projects/legacy-first/versions/import', 'POST', { projectIds: '../escape' }, 400);
    assert.equal(await fs.readFile(path.join(dir, 'projects/library.json'), 'utf8'), before);
    for (const [name, body] of [['bad.txt', 'data'], ['empty.mp4', '']]) {
      const result = await fetch(base + '/api/projects/legacy-first/versions', { method: 'POST', headers: { 'X-Filename': name }, body });
      assert.equal(result.status, 400);
    }
    const folders = (await fs.readdir(path.join(dir, 'projects'), { withFileTypes: true })).filter((entry) => entry.isDirectory());
    assert.equal(folders.length, 3);
  });
  await t.test('simultaneous uploads keep unique ordered versions', async () => {
    const versions = await Promise.all([upload('/api/projects/legacy-first/versions', 'parallel-a.mp4'), upload('/api/projects/legacy-first/versions', 'parallel-b.mp4')]);
    assert.notEqual(versions[0].id, versions[1].id);
    await Promise.all(versions.map((v) => ready(v.id)));
    const result = await request('/api/projects/legacy-first'); assert.equal(result.versions.length, 5);
    assert.deepEqual(result.versions.map((v) => v.number), [1, 2, 3, 4, 5]);
  });
  await t.test('stacking appends an entire project, even when its uploads are older', async () => {
    const target = await upload('/api/projects', 'Separate.mp4'); await ready(target.id);
    const result = await request(`/api/projects/${target.id}/versions/import`, 'POST', { projectIds: ['legacy-second'], order: 'append' });
    assert.equal(result.versions[0].id, target.id); assert.equal(result.versions[1].id, first.id);
    assert.equal((await request('/api/projects/legacy-first')).versionNumber, 2);
    assert.equal((await request('/api/projects')).length, 1);
  });
  let exportDir;
  await t.test('exports are separated by version and preserve attached references', async () => {
    const pkg = { md: '# Review', json: { format: 'vibemotion-review/1' }, assets: { 'refs/01_a.png': 'ref.png' }, images: { 'sketches/01.png': Buffer.from('SKETCH').toString('base64') } };
    const a = await request('/api/projects/legacy-first/export', 'POST', pkg);
    const b = await request('/api/projects/legacy-second/export', 'POST', pkg);
    const c = await request('/api/projects/legacy-first/export', 'POST', pkg);
    assert.notEqual(a.dir, b.dir); assert.notEqual(a.dir, c.dir); assert.match(a.dir, /v2-legacy-first/);
    assert.equal(await fs.readFile(path.join(a.dir, 'refs/01_a.png'), 'utf8'), 'REFERENCE-legacy-first');
    assert.equal(await fs.readFile(path.join(a.dir, 'sketches/01.png'), 'utf8'), 'SKETCH'); exportDir = a.dir;
  });
  await t.test('membership and reviews survive restarting the server', async () => {
    await stop(); await start();
    assert.equal((await request('/api/projects')).length, 1);
    assert.equal((await request('/api/projects/legacy-first')).versions.length, 6);
    assert.deepEqual((await request('/api/projects/legacy-first')).comments, first.comments);
  });
  await t.test('deleting a project removes all versions and keeps exports', async () => {
    await request('/api/projects/legacy-first', 'DELETE'); assert.deepEqual(await request('/api/projects'), []);
    await request('/api/projects/legacy-second', 'GET', undefined, 404);
    assert.equal(await fs.readFile(path.join(exportDir, 'REVIEW.md'), 'utf8'), '# Review');
  });

  await t.test('preview footage is answered in short parts', async () => {
    // Preview footage goes out in short parts, so six clips never keep the audio waiting for a free connection.
    const film = path.join(dir, 'film'), size = 1024 * 1024 + 10; await fs.mkdir(film);
    await fs.writeFile(path.join(film, 'index.html'), '<html><head></head><body><div data-composition-id="main" data-width="100" data-height="100" data-duration="1"></div></body></html>');
    await fs.writeFile(path.join(film, 'clip.mp4'), Buffer.alloc(size, 7));
    const code = await request('/api/source-projects', 'POST', { path: film, engine: 'hyperframes', name: 'Film' });
    const part = async (range) => { const r = await fetch(`${base}/preview/${code.id}/files/clip.mp4`, { headers: { Range: range } }); return [r.status, r.headers.get('content-range'), (await r.arrayBuffer()).byteLength]; };
    assert.deepEqual(await part('bytes=0-'), [206, `bytes 0-1048575/${size}`, 1048576]);
    assert.deepEqual(await part('bytes=1048576-'), [206, `bytes 1048576-${size - 1}/${size}`, 10]);
    assert.deepEqual(await part(`bytes=0-${size - 1}`), [206, `bytes 0-${size - 1}/${size}`, size]);
  });
});
