const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '../app/caption-templates.js')).href);
// Fake font: every character is half the font size wide, line box = font size.
const measure = (e) => ({ w: (e.case === 'upper' ? e.text.toUpperCase() : e.text).length * e.size * 0.5 + (e.box !== 'none' ? e.size * 0.9 : 0), h: e.size });
const words = 'they did a great job explaining the process'.split(' ').map((w, i) => ({ id: i, w, s: i * 0.4, e: i * 0.4 + 0.35 }));
const el = (id, role, a, z, text, extra = {}) => ({ id, role, text, words: [a, z], font: 'Inter Tight', weight: 400, size: 62, track: -0.04, color: 'white', case: 'none', box: 'none', anchor: 'center', x: 540, y: 1100, z: 0, ...extra });
const docOf = () => ({ version: 2, words: JSON.parse(JSON.stringify(words)), global: {}, blocks: [
  { id: '1', s: 0, e: 3.4, aroll: true, anim: 'up', track: 0, els: [
    el('top', 'lead', 0, 4, 'they did a great job'),
    el('hero', 'hero', 5, 5, 'explaining', { size: 150, color: 'gold', y: 1180 }),
    el('sub', 'lead', 6, 7, 'the process', { y: 1260 })] }] });

test('splitting "they did a great job | explaining the process" makes two captions at the word', async () => {
  const T = await load();
  const doc = docOf();
  const nb = T.splitBlock(doc, '1', 5);
  assert.equal(doc.blocks.length, 2);
  const [a, b] = doc.blocks;
  assert.deepEqual(a.els.map((e) => e.text), ['they did a great job']);
  assert.deepEqual(b.els.map((e) => e.text), ['explaining', 'the process']);
  assert.equal(a.e, words[5].s); assert.equal(b.s, words[5].s); assert.equal(b.e, 3.4); assert.equal(nb.id, '2');
  assert.equal(a.els[0].role, 'hero', 'a caption left without a keyword gets one');
  assert.throws(() => T.splitBlock(doc, '1', 0), /after its first word/);
});

test('splitting inside a line cuts the line on the word and keeps the editor casing', async () => {
  const T = await load();
  const doc = docOf();
  doc.blocks[0].els[0].text = 'THEY DID A GREAT JOB';
  T.splitBlock(doc, '1', 3);
  assert.deepEqual(doc.blocks[0].els.map((e) => [e.text, e.words]), [['THEY DID A', [0, 2]]]);
  assert.deepEqual(doc.blocks[1].els[0].text, 'GREAT JOB');
  assert.deepEqual(doc.blocks[1].els[0].words, [3, 4]);
});

test('merging puts the next caption back into this one', async () => {
  const T = await load();
  const doc = docOf();
  T.splitBlock(doc, '1', 5);
  T.mergeNext(doc, '1');
  assert.equal(doc.blocks.length, 1);
  assert.equal(doc.blocks[0].e, 3.4);
  assert.equal(doc.blocks[0].els.length, 3);
  assert.equal(new Set(doc.blocks[0].els.map((e) => e.id)).size, 3);
});

test('applying a template re-flows the lines around the keyword and keeps the block centred', async () => {
  const T = await load();
  const doc = docOf(), b = doc.blocks[0];
  T.applyTemplate(b, T.BUILTIN.find((t) => t.name === 'Gold stack'), measure);
  const [top, hero, sub] = T.readingOrder(b);
  const R = (e) => T.rect(e, measure);
  assert.equal(hero.size <= 150, true);
  assert.ok(Math.abs(R(top).l - R(hero).l) <= 1, 'line above starts on the keyword left edge');
  assert.ok(Math.abs(R(sub).r - R(hero).r) <= 1, 'line below ends on the keyword right edge');
  assert.ok(R(top).b <= R(hero).t, 'line above sits above the keyword');
  const box = T.blockBox(b, measure);
  assert.ok(Math.abs(box.c - 540) <= 1 && box.l >= 40 && box.r <= 1040);
  assert.equal(b.design.from, 'template:Gold stack');
  // a long keyword shrinks to fit the frame
  b.els[1].text = 'explainingexplainingexplaining';
  T.applyTemplate(b, T.BUILTIN[0], measure);
  assert.ok(T.blockBox(b, measure).w <= 980);
});

test('captured templates reproduce the layout they came from', async () => {
  const T = await load();
  const doc = docOf(), b = doc.blocks[0];
  T.applyTemplate(b, T.BUILTIN.find((t) => t.name === 'Caps + pill'), measure);
  const before = b.els.map((e) => [e.x, e.y, e.anchor]);
  const tpl = T.captureTemplate(b, 'mine', measure);
  b.els.forEach((e) => { e.x += 33; e.y -= 50; });
  T.applyTemplate(b, tpl, measure);
  assert.deepEqual(b.els.map((e) => [e.x, e.y + 0, e.anchor]).map((v, i) => [Math.abs(v[0] - before[i][0]) <= 1, v[2]]), before.map((v) => [true, v[2]]));
});

test('renaming a word updates the lines that show it, not hand-typed ones', async () => {
  const T = await load();
  const doc = docOf();
  doc.blocks[0].els[2].text = 'The Process';
  T.renameWord(doc, 7, 'progress');
  assert.equal(doc.blocks[0].els[2].text, 'The Progress');
  doc.blocks[0].els[2].textLocked = true;
  T.renameWord(doc, 7, 'project');
  assert.equal(doc.blocks[0].els[2].text, 'The Progress');
  assert.equal(doc.words[7].w, 'project');
});

test('a new caption from words goes on a free track', async () => {
  const T = await load();
  const doc = docOf();
  const nb = T.newBlock(doc, 2, 3);
  assert.equal(nb.track, 1); assert.equal(nb.els[0].text, 'a great');
  assert.equal(nb.id, '2');
});
