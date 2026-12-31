const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createLibrary, writeJson } = require('../library');
const { createStorage, MARKER } = require('../storage');
const { createSourceProjects } = require('../source-projects');
const { createPhoneCopies, isPhone } = require('../phone-copies');

const ffmpeg = (...args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]); assert.equal(r.status, 0, String(r.stderr)); };
const probe = (file) => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-count_packets', '-show_entries', 'stream=codec_name,width,height,nb_read_packets', '-of', 'json', file]).stdout).streams;
const DAY = 24 * 60 * 60 * 1000;

async function setup(t, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-phone-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'Library'), film = path.join(dir, 'film');
  await fs.mkdir(path.join(root, 'System'), { recursive: true }); await fs.mkdir(path.join(film, 'assets'), { recursive: true });
  await writeJson(path.join(root, MARKER), {});
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=24:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '12M', '-pix_fmt', 'yuv420p', path.join(film, 'assets/host.mp4'));
  ffmpeg('-f', 'lavfi', '-i', 'sine=d=2', '-ar', '48000', '-ac', '2', path.join(film, 'assets/voice.wav'));
  ffmpeg('-f', 'lavfi', '-i', 'color=red:s=320x240:r=24:d=2', path.join(film, 'assets/light.mp4'));
  await fs.copyFile(path.join(film, 'assets/host.mp4'), path.join(film, 'assets/unused.mp4')); await fs.appendFile(path.join(film, 'assets/unused.mp4'), 'x');
  await fs.writeFile(path.join(film, 'index.html'), '<html><head></head><body data-composition-id="film" data-duration="2"><video src="assets/host.mp4"></video><video src="assets/light.mp4"></video><audio src="assets/voice.wav"></audio></body></html>');
  const storage = createStorage(dir, { libraryDir: root }), library = createLibrary(storage.projects, storage);
  const sources = createSourceProjects({ appDir: path.resolve(__dirname, '..'), library });
  const version = await sources.register({ path: film, name: 'Clip 2', place: ['Diksha', 'Shawn', 'Clips'] });
  const open = (more) => createPhoneCopies({ library, sources, keepFreeBytes: 0, log() {}, ...options, ...more });
  const hashOf = new Map((await sources.manifest(version.id)).snapshot.files.map((f) => [f.path, f.hash]));
  const asset = (name) => ({ path: name, hash: hashOf.get(name) });
  const list = async () => (await fs.readdir(storage.phoneCopies, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.relative(storage.phoneCopies, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort();
  return { film, storage, library, sources, version, open, asset, list };
}
async function ready(phone, id) { for (let n = 0; n < 200; n++) { const state = await phone.prepare(id); if (state.ready) return state; await new Promise((r) => setTimeout(r, 50)); } throw new Error('never ready'); }

test('a phone gets small copies in the folders of the library; the saved footage stays as it is', async (t) => {
  const { storage, library, sources, version, open, asset, list } = await setup(t);
  const early = open(); await early.ahead(version.id); assert.equal((await early.summary()).files, 0, 'nothing is made until a phone opens a video');
  const phone = open(), saved = path.join(storage.objects, asset('assets/host.mp4').hash), before = await fs.readFile(saved);
  assert.equal((await phone.prepare(version.id)).ready, false);
  assert.deepEqual(await ready(phone, version.id), { ready: true, done: 3, total: 3 }, 'footage the code does not name is left out');
  const short = (name) => asset(name).hash.slice(0, 8);
  assert.deepEqual(await list(), [`Diksha/Shawn/Clips/Clip 2/host ${short('assets/host.mp4')}.mp4`, `Diksha/Shawn/Clips/Clip 2/voice ${short('assets/voice.wav')}.m4a`, 'index.json']);
  const small = await phone.fileFor(asset('assets/host.mp4'), version.id);
  const [video] = probe(small); assert.deepEqual([video.codec_name, video.width, video.height, video.nb_read_packets], ['h264', 540, 960, '48'], 'every frame is still there');
  assert.ok((await fs.stat(small)).size < before.length / 2);
  assert.deepEqual(await fs.readFile(saved), before);
  assert.equal(await phone.fileFor(asset('assets/light.mp4'), version.id), null, 'light footage plays as saved');
  const listed = new Map((await phone.addresses(await sources.build(version.id))).map((f) => [f.path, f])), hash = (name) => asset(name).hash;
  assert.deepEqual([listed.get('assets/host.mp4').url, listed.get('assets/host.mp4').size], [`/footage/${hash('assets/host.mp4')}-small2.mp4`, (await fs.stat(small)).size]);
  assert.equal(listed.get('assets/voice.wav').url, `/footage/${hash('assets/voice.wav')}-small2.m4a`);
  assert.equal(listed.get('assets/light.mp4').url, `/footage/${hash('assets/light.mp4')}.mp4`);
  assert.equal(listed.get('assets/unused.mp4').url, undefined, 'no copy yet: its address could get another file later');
  assert.equal(await phone.made(hash('assets/host.mp4')), small); assert.equal(await phone.made(hash('assets/light.mp4')), null);

  await library.organize(version.id, { name: 'Clip 2 final', place: ['Diksha', 'Shawn'] });
  await phone.tidy();
  assert.equal((await list())[0], `Diksha/Shawn/Clip 2 final/host ${short('assets/host.mp4')}.mp4`);
  assert.deepEqual((await fs.readdir(path.join(storage.phoneCopies, 'Diksha/Shawn'))), ['Clip 2 final'], 'no empty folders stay behind');
  const again = open(); // a new run of the app uses the same copies
  assert.equal((await again.prepare(version.id)).ready, true);
  assert.equal((await again.summary()).files, 2);
});

test('copies of deleted videos, unused copies, leftovers and copies over the limit are removed', async (t) => {
  const { storage, library, version, open, asset, list } = await setup(t);
  const phone = open(); await ready(phone, version.id);
  await fs.writeFile(path.join(storage.phoneCopies, '.part-old.mp4'), 'cut off'); await fs.writeFile(path.join(storage.phoneCopies, 'lost 0123abcd.mp4'), 'not in the index');
  await fs.writeFile(path.join(storage.phoneCopies, 'mine.txt'), 'a note of the user');
  await phone.tidy();
  assert.equal((await list()).length, 4); assert.ok((await list()).includes('mine.txt'));

  const now = Date.now(), clock = t.mock.method(Date, 'now', () => now + 2 * DAY);
  await phone.fileFor(asset('assets/voice.wav'), version.id);
  const tight = (await phone.summary()).bytes - 1;
  await phone.tidy();
  const limited = open({ limitBytes: tight }); await limited.tidy();
  assert.deepEqual((await list()).map((f) => path.extname(f)), ['.m4a', '.json', '.txt'], 'the copy played longest ago goes first');
  clock.mock.mockImplementation(() => now + 40 * DAY);
  await limited.tidy(); assert.equal((await limited.summary()).files, 0);
  clock.mock.restore();

  await ready(limited, version.id);
  await library.exclusive(async () => { const data = await library.read(); data.projects = []; await library.save(data); });
  await limited.tidy(); assert.deepEqual(await list(), ['index.json', 'mine.txt']);
});

test('transparent footage stays transparent in its small copy', async (t) => {
  const { film: other, sources, open } = await setup(t), film = path.join(path.dirname(other), 'cut'); await fs.mkdir(path.join(film, 'assets'), { recursive: true });
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=24:d=1', '-vf', "format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lt(X,W/2),0,255)'", '-c:v', 'libvpx-vp9', '-auto-alt-ref', '0', '-b:v', '8M', '-deadline', 'realtime', '-cpu-used', '8', path.join(film, 'assets/cut.webm'));
  await fs.writeFile(path.join(film, 'index.html'), '<html><head></head><body data-composition-id="film" data-duration="1"><video src="assets/cut.webm"></video></body></html>');
  const version = await sources.register({ path: film, name: 'Cut', place: ['Diksha'] }), phone = open(); await ready(phone, version.id);
  const cut = (await sources.manifest(version.id)).snapshot.files.find((f) => f.path === 'assets/cut.webm'), small = await phone.fileFor(cut, version.id);
  assert.equal(path.extname(small), '.webm'); assert.ok((await fs.stat(small)).size < cut.size / 2);
  const alpha = spawnSync('ffmpeg', ['-v', 'error', '-c:v', 'libvpx-vp9', '-i', small, '-frames:v', '1', '-vf', 'alphaextract,scale=2:1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-']).stdout;
  assert.ok(alpha[0] < 20 && alpha[1] > 235, `see-through on the left only: ${[...alpha]}`);
});

test('a phone plays the saved footage when no copy can be made', async (t) => {
  const { version, open, asset, list } = await setup(t);
  const full = open({ keepFreeBytes: Number.MAX_SAFE_INTEGER });
  await ready(full, version.id);
  assert.equal(await full.fileFor(asset('assets/host.mp4'), version.id), null);
  assert.deepEqual((await list()).filter((f) => f !== 'index.json'), []);
  assert.deepEqual(await open({ enabled: false }).prepare(version.id), { ready: true });
  assert.ok(isPhone('Mozilla/5.0 (Linux; Android 15; TECNO KM8) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36'));
  assert.ok(!isPhone('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0 Safari/537.36'));
});
