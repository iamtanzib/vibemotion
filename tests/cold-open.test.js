const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// The editor measures type with the skill's own layout engine, so these tests need the skill on this computer.
const SKILL = process.env.COLD_OPEN_SKILL || path.join(os.homedir(), '.claude/skills/cold-open-code');
const options = { skip: !fs.existsSync(path.join(SKILL, 'scripts/layout.mjs')) && 'the cold-open-code skill is not on this computer' };
const FILM = `<!doctype html>
<html lang="en">
  <head>
    <link rel="stylesheet" href="assets/kit.css" />
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="5" data-width="1920" data-height="1080" data-fps="24" data-episode="online">
      <div class="cam" id="s1"><video id="v-s1" class="clip" src="assets/footage/s1.mp4" muted playsinline preload="auto" data-start="0" data-duration="2" data-track-index="1"></video></div>
      <div class="cam" id="s2"><video id="v-s2" class="clip" src="assets/footage/s2.mp4" muted playsinline preload="auto" data-start="2" data-duration="2" data-track-index="1"></video></div>
      <section id="s1-beat" class="beat clip" data-as="t13" data-layout-allow-overlap data-start="0" data-duration="2" data-track-index="20">
        <div id="s1-you-don-t" class="ln reg" style="left: 1070.4px; top: 409.4px; font-size: 104.6px">you don’t</div>
        <div id="s1-need" class="ln semi" style="left: 1118.5px; top: 475.6px; font-size: 216px">NEED</div>
        <div id="s1-to-be" class="ln reg" style="left: 1625.8px; top: 575px; font-size: 97.8px">to be</div>
      </section>
      <audio id="voice" src="assets/sound/voice.wav" data-start="0" data-duration="5" data-track-index="90"></audio>
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true });
      const k = ColdOpenKit(tl, gsap, 24), { push, wide, glide, even } = k.EASE;
      k.cam("#s1", 0, 1.46, { s: 1.5 }, { s: 1 }, push, { blur: [8.6, 8] });
      // TYPE
      // [s1]
      k.lift("#s1-you-don-t", 0, { n: 11, blur: 5.8 });
      k.lift("#s1-need", 0.4167, { n: 11, blur: 5.8 });
      k.words("#s1-to-be", 0.9167, { n: 10 });
      // [/s1]
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;

async function load() {
  const layout = pathToFileURL(path.join(SKILL, 'scripts/layout.mjs')).href;
  const code = fs.readFileSync(path.join(__dirname, '../app/cold-open-doc.js'), 'utf8').replace("'/api/cold-open/kit/layout.mjs'", JSON.stringify(layout));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibemotion-cold-open-')), file = path.join(dir, 'doc.mjs');
  fs.writeFileSync(file, code.replace('./cold-open-motion.js', './cold-open-motion.mjs'));
  fs.copyFileSync(path.join(__dirname, '../app/cold-open-motion.js'), path.join(dir, 'cold-open-motion.mjs'));
  try {
    const D = await import(pathToFileURL(file).href), { inkFrom } = await import(layout);
    return { D, T: await import(pathToFileURL(path.join(dir, 'cold-open-motion.mjs')).href), ink: inkFrom(JSON.parse(fs.readFileSync(path.join(SKILL, 'assets/metrics.json'), 'utf8'))) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const texts = (doc) => doc.blocks.map((b) => b.lines.map((l) => l.text));

test('a film that was not edited is written back letter for letter', options, async () => {
  const { D, ink } = await load(), film = D.readFilm(FILM, ink);
  assert.deepEqual(texts(film.doc), [['you don’t', 'NEED', 'to be']]);
  assert.equal(film.doc.cams.length, 1);
  assert.equal(D.writeFilm(film, structuredClone(film.doc)), FILM);
});

test('text, design, grouping, camera and shade survive a save, and the rest of the page is untouched', options, async () => {
  const { D, ink } = await load(), film = D.readFilm(FILM, ink), doc = structuredClone(film.doc), [b] = doc.blocks;
  D.setText(film, b, b.lines[1], 'MUST'); D.setLook(film, b, b.lines[1], 'box'); b.lines[1].boxColor = '#0b0b0b'; b.lines[1].anim.o.sfx = 'shutter';
  const own = D.groupLines(film, doc, [b.lines[2].id]);
  D.setPose(doc.cams[0].to, { s: 1.3, x: 40 }); doc.shades.s1.left = true;
  const html = D.writeFilm(film, doc), again = D.readFilm(html, ink).doc;
  assert.deepEqual(texts(again), [['you don’t', 'MUST'], ['to be']]);
  assert.equal(own.lines[0].text, 'to be');
  const must = again.blocks[0].lines[1];
  assert.deepEqual([must.look, must.boxColor, must.anim.o.sfx], ['box', '#0b0b0b', 'shutter']);
  assert.ok(Math.abs(again.cams[0].to.x) <= 15.05, 'the camera never shows the edge of the footage');
  assert.equal(again.shades.s1.left, true);
  assert.ok(html.includes('<audio id="voice" src="assets/sound/voice.wav"'));
  assert.equal(D.writeFilm(D.readFilm(html, ink), again), html);
});

test('saving writes the film folder only while nobody else changed it, and keeps the version to compare with', async (t) => {
  const { createLibrary } = require('../library'), { createSourceProjects } = require('../source-projects'), { createColdOpen } = require('../cold-open');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibemotion-cold-open-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'film'), dataDir = path.join(dir, 'data'), page = path.join(project, 'index.html');
  fs.mkdirSync(path.join(dataDir, 'projects'), { recursive: true }); fs.mkdirSync(project); fs.writeFileSync(page, FILM);
  const library = createLibrary(path.join(dataDir, 'projects')), sources = createSourceProjects({ dataDir, appDir: path.resolve(__dirname, '..'), library }), tab = createColdOpen({ library, sources, skill: SKILL });
  const first = await sources.register({ path: project, name: 'Film' }), edited = FILM.replace('>NEED<', '>MUST<');

  const saved = await tab.save(first.id, { html: edited });
  assert.deepEqual([saved.wroteSource, saved.version.versionNumber, saved.sound], [true, 2, 'same']);
  assert.equal(fs.readFileSync(page, 'utf8'), edited);
  assert.equal((await tab.read(first.id)).html, FILM, 'the old version is unchanged');
  assert.equal((await tab.read(saved.version.id)).before, first.id);
  await assert.rejects(tab.save(first.id, { html: edited }), /latest version/);
  await assert.rejects(tab.save(saved.version.id, { html: '<p>no film</p>' }), /not a cold open/);

  const skill = path.join(dir, 'skill'), refs = path.join(skill, 'references'), other = () => createColdOpen({ library, sources, skill }).read(first.id);
  assert.deepEqual((await other()).bare, [], 'no skill is no reason to fail here');
  fs.mkdirSync(path.join(refs, 'layouts'), { recursive: true }); fs.writeFileSync(path.join(refs, 'layouts.json'), '[{"id":"n01"},{"id":"n13"}]'); fs.writeFileSync(path.join(refs, 'layouts/n01.jpg'), '');
  assert.deepEqual((await other()).bare, ['n13'], 'only layouts without a picture');

  fs.writeFileSync(page, `${edited}<!-- changed by Claude -->`);
  const third = await tab.save(saved.version.id, { html: edited.replace('>MUST<', '>HAVE<') });
  assert.equal(third.wroteSource, false); assert.match(third.reason, /changed since/);
  assert.match(fs.readFileSync(page, 'utf8'), /changed by Claude/);
  assert.match((await tab.read(third.version.id)).html, />HAVE</);
});

// The same film with the spoken words, so blocks can be cut and joined by word.
const SPOKEN = FILM.replace('      <section id="s1-beat"', `      <!-- TYPE.
           s1 0-2 single: You@0.10 don&#x27;t@0.20 need@0.50 to@1.00 be@1.20
           s2 2-4 split: like@2.10 a@2.40 scientist@2.60
      -->
      <section id="s1-beat"`);
const steady = (D, film, doc, ink) => { const html = D.writeFilm(film, doc), again = D.readFilm(html, ink); assert.deepEqual(texts(again.doc), texts(doc)); assert.equal(D.writeFilm(again, structuredClone(again.doc)), html); return again; };

test('a changed animation, a way out, a sound, opacity and turning are read back as they were written', options, async () => {
  const { D, T, ink } = await load(), film = D.readFilm(SPOKEN, ink), doc = structuredClone(film.doc), [b] = doc.blocks, [a, need, to] = b.lines;
  T.tweak(a, { blur: 12, by: 'word', st: 3 }); T.leaveAs(a, 'Rise'); D.setOp(a, 60); D.setTurn(a, 12); D.setShadow(a, 40); D.setGroup(a, 'g1');
  T.setSound(need, 'end_hit', -6); T.setSound(to, null); doc.mix.voice = -6; doc.shades.s1.right = true; doc.shades.s1.dark = 55;
  D.setEnter(film, b, to, 'Blue bar'); T.leaveAs(to, 'Fade'); D.setOp(to, 50); D.setTurn(to, -5);
  const again = steady(D, film, doc, ink), [x, y, z] = again.doc.blocks[0].lines;
  assert.deepEqual([T.nameOf(x), T.specOf(x).blur, T.specOf(x).by, T.outName(x), D.opOf(x), D.turnOf(x), D.shadowOf(x), D.groupOf(x)], ['Lift', 12, 'word', 'Rise', 60, 12, 40, 'g1']);
  assert.deepEqual([T.soundOf(y).name, T.soundOf(y).vol], ['End hit', -6]);
  assert.deepEqual([z.look, T.nameOf(z), T.outName(z), D.opOf(z), D.turnOf(z)], ['bluebox', 'Blue bar', 'Fade', 50, -5]);
  assert.deepEqual([again.doc.mix.voice, again.doc.shades.s1.dark], [-6, 55]);
  assert.match(again.html, /<audio id="snd-s1-need"[^>]*data-start="0\.4167"/, 'the hit of the sound lands with the click it replaces');
  // all of it taken back: the code of the editor goes too
  const back = structuredClone(again.doc); for (const l of back.blocks[0].lines) { l.exit = null; T.setSound(l, 'mouse_click', -11); if (l.look === 'plain') T.wear(l, l.anim.t, 'Lift', 40); }
  const clean = D.writeFilm(again, back); assert.doesNotMatch(clean, /vm-motion|snd-/);
});

test('words picked inside a line move, split and join blocks without losing one', options, async () => {
  const { D, ink } = await load(), film = D.readFilm(SPOKEN, ink), said = (d) => d.blocks.flatMap(D.wordsOf).sort((a, z) => a - z);
  const fresh = () => structuredClone(film.doc), all = said(film.doc); assert.deepEqual(all, [0, 1, 2, 3, 4]);
  let doc = fresh(); const x = doc.blocks[0].lines[2].x; D.loosen(film, doc, [4]);
  assert.deepEqual(texts(doc), [['you don’t', 'NEED', 'to', 'be']]); assert.equal(doc.blocks[0].lines[2].x, x);
  doc = fresh(); D.splitAt(film, doc, 3); assert.deepEqual(texts(doc), [['you don’t', 'NEED'], ['to be']]); assert.equal(doc.blocks[0].e, doc.blocks[1].s); steady(D, film, doc, ink);
  D.moveWords(film, doc, 3, 3, doc.blocks[0].key); assert.deepEqual(said(doc), all); assert.deepEqual(doc.blocks.map(D.wordsOf), [[0, 1, 2, 3], [4]]); assert.equal(doc.blocks[0].e, doc.blocks[1].s); steady(D, film, doc, ink);
  D.moveWords(film, doc, 4, 4, doc.blocks[0].key); assert.equal(doc.blocks.length, 1); assert.equal(doc.blocks[0].e, 48, 'the time of the empty block is not lost');
  doc = fresh(); D.splitAt(film, doc, 2); D.splitAt(film, doc, 3); D.blockFrom(film, doc, 1, 3); assert.deepEqual(doc.blocks.map(D.wordsOf), [[0], [1, 2, 3], [4]]); steady(D, film, doc, ink);
  doc = fresh(); const [id] = D.showWord(film, doc, 6, null); assert.deepEqual(D.lineOf(doc, id).l.w, [6]); steady(D, film, doc, ink);
  doc = fresh(); D.pasteLines(film, doc, doc.blocks[0].lines, 60); assert.equal(doc.blocks.length, 2); assert.deepEqual(said(doc), all, 'a word is only on screen once'); steady(D, film, doc, ink);
});

test('the kit and the code of the editor move a line the same way, and the sound builder can run it', options, async () => {
  const { D, T, ink } = await load(), vm = require('node:vm'), kit = fs.readFileSync(path.join(SKILL, 'assets/kit.js'), 'utf8');
  const near = (a, b, note) => { for (const k of ['x', 'y', 's', 'o', 'b']) assert.ok(Math.abs(a[k] - b[k]) < 0.06, `${note} ${k}: ${a[k]} is not ${b[k]}`); };
  // a page with one line of three words
  const element = (text) => { const css = {}, e = { textContent: text, style: { setProperty: (k, v) => { css[k] = v; }, getPropertyValue: (k) => css[k] ?? '' }, querySelectorAll: () => e.words || [], classList: { contains: () => true }, append() {} }; return e; };
  for (const [name, o] of [['rise', {}], ['lift', { n: 11, blur: 5.8 }], ['dash', { x: 60, n: 10, blur: 5.8, blurN: 7 }], ['soft', {}], ['slide', {}], ['pop', {}], ['words', { n: 20, y: 60, blur: 6 }]]) {
    const line = element('one two three'); line.words = ['one', 'two', 'three'].map(element); let draw;
    const document = { getElementById: () => ({ dataset: { duration: '4' } }), querySelectorAll: () => [line] }, box = vm.createContext({ window: {}, document, Math, parseFloat });
    vm.runInContext(kit, box); box.window.ColdOpenKit({ to() {} }, { registerPlugin: (p) => { draw = p.render; } }, 24)[name]('#a', 0, o);
    const l = { text: 'one two three', look: 'plain', anim: { fn: name, t: 0, o } }, m = T.specOf(l), list = m.by === 'word' ? line.words : [line];
    for (let f = 0; f < 24; f++) { draw((f + 0.5) / 96); list.forEach((e, i) => { const [, x, y, s] = e.style.transform.match(/translate\((.*?)px, (.*?)px\) scale\((.*?)\)/).map(Number), k = T.M.motion(m, f, i, list.length, 24); if (e.style.opacity > 0.001) near({ ...k, o: Math.min(1, k.o) }, { x, y, s, o: +e.style.opacity, b: parseFloat(e.style.getPropertyValue('--b')) }, `${name} frame ${f}`); }); }
  }
  const film = D.readFilm(SPOKEN, ink), doc = structuredClone(film.doc); T.tweak(doc.blocks[0].lines[0], { by: 'word', st: 3 }); T.leaveAs(doc.blocks[0].lines[1], 'Zoom');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vibemotion-film-'));
  try { fs.mkdirSync(path.join(dir, 'assets')); fs.writeFileSync(path.join(dir, 'assets/kit.js'), kit); fs.writeFileSync(path.join(dir, 'index.html'), D.writeFilm(film, doc)); const { read } = await import(pathToFileURL(path.join(SKILL, 'scripts/film.mjs')).href); assert.equal(read(dir).cues.filter((c) => c.kind === 'word').length, 3); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a camera move a block rides on leaves the film together with the block', options, async () => {
  const { D, ink } = await load(), ride = '      k.cam("#s1-beat", 0, 1.2, { s: 1, x: 7 }, { s: 1 }, push);\n';
  const film = D.readFilm(FILM.replace('      // TYPE\n', ride + '      // TYPE\n'), ink), doc = structuredClone(film.doc);
  assert.ok(D.writeFilm(film, structuredClone(doc)).includes('"#s1-beat"'));
  D.removeLines(doc, doc.blocks[0].lines.map((l) => l.id));
  const html = D.writeFilm(film, doc);
  assert.ok(!html.includes('s1-beat')); assert.ok(html.includes('k.cam("#s1", 0'));
});
