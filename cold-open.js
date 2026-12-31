// Captions tab for cold opens (HyperFrames films made with the cold-open-code skill). The page of the film, index.html, is the
// document: the tab reads it, changes it and sends the whole page back. The skill itself brings the letter sizes and the layouts.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { writeJson, fail } = require('./library');
const { exportFolder } = require('./outputs');

const run = promisify(execFile), PAGE = 'index.html', NAME = 'Captions edited';
const sha = (text) => createHash('sha256').update(text).digest('hex');
const isColdOpen = (html) => /id="root"/.test(html) && /ColdOpenKit\(/.test(html);
// What the sound is made from. Places, looks and cameras are not heard.
const heard = (html) => html.replace(/^.*\bk\.cam\(.*$/gm, '').replace(/ (style|class|data-w|data-as|data-block)="[^"]*"/g, '');

function createColdOpen({ library, sources, skill = process.env.COLD_OPEN_SKILL || path.join(os.homedir(), '.claude/skills/cold-open-code') }) {
  const { storage } = library;

  // The few files of the skill the page may load.
  function kitFile(name) {
    const file = { 'layout.mjs': 'scripts/layout.mjs', 'metrics.json': 'assets/metrics.json', 'layouts.json': 'references/layouts.json', 'faces.jpg': 'references/faces.jpg' }[name] || (/^layouts\/[\w-]+\.jpg$/.test(name) ? `references/${name}` : null);
    if (!file || !fs.existsSync(path.join(skill, file))) throw fail(file ? `The cold-open-code skill is missing or too old: ${path.join(skill, file)} was not found.` : 'Not found', 404);
    return path.join(skill, file);
  }
  // Layouts the skill has no picture of, so the page does not ask for them.
  const bare = () => {
    try { return JSON.parse(fs.readFileSync(path.join(skill, 'references/layouts.json'), 'utf8')).map((q) => q.id).filter((x) => !fs.existsSync(path.join(skill, `references/layouts/${x}.jpg`))); }
    catch { return []; } // no skill or an old one: loading the kit says so
  };
  async function page(id) {
    const { meta, snapshot } = await sources.manifest(id), file = snapshot.files.find((f) => f.path === PAGE);
    const html = file && await fsp.readFile(path.join(storage.objects, file.hash), 'utf8');
    if (!html || !isColdOpen(html)) throw fail('This film was not made with the cold open kit, so its type cannot be edited here.', 404);
    return { meta, snapshot, file, html };
  }
  // before = the newest version that was not saved in this tab: what the exported file compares with.
  async function read(id) {
    const { meta, html } = await page(id), data = await library.read(), ids = library.groupFor(data, id).versionIds, here = ids.slice(0, ids.indexOf(id) + 1);
    return { html, folder: meta.source.sourceRoot, before: here.findLast((v) => !data.versions.get(v).byHand) || here[0], byHand: !!meta.byHand, bare: bare() };
  }
  const link = (from, to) => fsp.symlink(from, to, 'junction').catch(() => fsp.cp(from, to, { recursive: true })); // Windows allows links to folders only
  // sfx.wav and music.wav for this page. Built in a folder of its own, so a failure leaves the project as it was.
  async function sound(root, html, use = async (dir) => { for (const name of ['sfx.wav', 'music.wav']) await fsp.copyFile(path.join(dir, name), path.join(root, 'assets/sound', name)); }) {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'vibemotion-sound-')), made = ['sfx.wav', 'music.wav'];
    try {
      await fsp.mkdir(path.join(tmp, 'assets/sound'), { recursive: true });
      for (const name of await fsp.readdir(path.join(root, 'assets'))) if (name !== 'sound') await link(path.join(root, 'assets', name), path.join(tmp, 'assets', name));
      for (const name of await fsp.readdir(path.join(root, 'assets/sound'))) if (!made.includes(name)) await link(path.join(root, 'assets/sound', name), path.join(tmp, 'assets/sound', name));
      await fsp.writeFile(path.join(tmp, PAGE), html);
      await run(process.execPath, [path.join(skill, 'scripts/sound.mjs'), tmp], { timeout: 180000, maxBuffer: 1 << 24 });
      return await use(path.join(tmp, 'assets/sound'));
    } finally { await fsp.rm(tmp, { recursive: true, force: true }); }
  }
  function checked(input) { const html = input?.html; if (typeof html !== 'string' || html.length > 4e6 || !isColdOpen(html)) throw fail('This is not a cold open page.'); return html; }
  // The sound effects of a page that is not saved, to hear them in the editor. Nothing in the project changes.
  let building = Promise.resolve();
  async function hear(id, input) {
    const html = checked(input), { meta } = await page(id), job = building.then(() => sound(meta.source.sourceRoot, html, (dir) => fsp.readFile(path.join(dir, 'sfx.wav'))));
    building = job.catch(() => {}); return job.catch((e) => { console.error('Cold open sound:', e.stderr || e.message); throw fail('The sound effects of this film could not be built.'); });
  }
  async function save(id, input) {
    const html = checked(input);
    const detail = library.detail(await library.read(), id);
    if (detail.versions.at(-1).id !== id) throw fail('Open the latest version before saving captions.', 409);
    const { meta, snapshot, file, html: before } = await page(id), root = meta.source.sourceRoot, target = path.join(root, PAGE);
    if (html === before) return { version: detail, wroteSource: true, reason: '', sound: 'same' };
    // Saves in this tab that follow each other are one version, like the automatic ones.
    const name = detail.versions.at(-1).name === NAME ? undefined : NAME;
    let reason = '', heardAs = 'same', version;
    const folder = await fsp.readFile(target, 'utf8').catch(() => null);
    if (folder !== null && sha(folder) === file.hash) {
      if (heard(html) !== heard(before) && fs.existsSync(path.join(root, 'assets/sound/sfx.wav'))) heardAs = await sound(root, html).then(() => 'new', (e) => { console.error('Cold open sound:', e.stderr || e.message); return 'failed'; });
      const wav = path.join(root, 'assets/sound/sfx.wav'), age = (f) => fsp.stat(f).then((x) => x.mtimeMs, () => 0), fits = heardAs === 'new' || (heardAs === 'same' && await age(wav) >= await age(target));
      await fsp.writeFile(target, html);
      if (fits) await fsp.utimes(wav, new Date(), new Date()).catch(() => {}); // the skill's check takes a sound older than the page for an outdated one
      version = await sources.checkpoint(id, { name });
    } else {
      reason = folder === null ? 'The project folder could not be read.' : 'The project folder was changed since this version; it was not overwritten.';
      const hash = sha(html);
      await fsp.mkdir(storage.objects, { recursive: true });
      await fsp.writeFile(path.join(storage.objects, hash), html, { flag: 'wx' }).catch((e) => { if (e.code !== 'EEXIST') throw e; });
      const files = snapshot.files.map((f) => (f.path === PAGE ? { path: PAGE, hash, size: Buffer.byteLength(html) } : f));
      version = await sources.addVersion({ ...meta.source }, { files, fingerprint: sha(JSON.stringify(files)) }, name || 'Source updated', detail.projectId);
      if (heard(html) !== heard(before)) heardAs = 'old';
    }
    await library.exclusive(async () => {
      const saved = (await library.read()).versions.get(version.id); saved.byHand = true;
      await writeJson(path.join(await library.dirOf(version.id), 'project.json'), saved);
    });
    return { version, wroteSource: !reason, reason, sound: heardAs };
  }
  // The file the user gives to Claude by hand. Nothing is learned from it on its own.
  async function exportEdits(id, input) {
    if (typeof input?.md !== 'string' || !input.md) throw fail('There is nothing to export.');
    const file = `${await exportFolder({ library, meta: library.detail(await library.read(), id) })} caption edits.md`;
    await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, input.md);
    return { file };
  }
  return { kitFile, read, save, hear, exportEdits };
}

module.exports = { createColdOpen };
