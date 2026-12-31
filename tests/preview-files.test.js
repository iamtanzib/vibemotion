const { test } = require('node:test');
const assert = require('node:assert/strict');

const answer = (text, status = 200) => new Response(text, { status, headers: { 'content-type': 'video/mp4' } });
const open = async (options) => new (await import('../app/preview-files.js')).PreviewFiles({ allowed: () => true, pause: async () => {}, ...options });
const settle = () => new Promise((r) => setTimeout(r, 10));

test('a phone gets files in order, three at a time, and a closed preview gives its place away', async () => {
  const asked = [], waiting = new Map();
  const files = await open({ load: (url, { signal }) => new Promise((done, fail) => { asked.push(url); waiting.set(url, () => done(answer(url))); signal.addEventListener('abort', () => fail(new Error('aborted'))); }) });
  const got = ['a', 'b', 'c', 'd'].map((url) => files.get(url));
  assert.deepEqual(asked, ['a', 'b', 'c']);
  waiting.get('b')(); assert.equal(await (await got[1]).text(), 'b'); await settle();
  assert.deepEqual(asked, ['a', 'b', 'c', 'd']);
  files.stop(); await settle();
  assert.equal(asked.length, 4, 'nothing is downloaded while the preview is closed');
  files.start(); await settle();
  assert.deepEqual(asked.slice(4).sort(), ['a', 'c', 'd'], 'the interrupted files come again');
  for (const url of ['a', 'c', 'd']) waiting.get(url)();
  assert.equal((await Promise.all(got)).length, 4);
});

test('a lost connection is tried again, a missing or foreign file is left to the preview', async () => {
  let tries = 0, bytes = 0;
  const files = await open({ allowed: (url) => url !== '/api/settings', onBytes: (n) => { bytes += n; }, load: async (url) => { if (url === 'gone') return answer('', 404); if (url === 'dead' || ++tries < 3) throw new TypeError('network'); return answer('film'); } });
  const blob = await files.get('film');
  assert.deepEqual([await blob.text(), blob.type, tries, bytes], ['film', 'video/mp4', 3, 4]);
  assert.equal(await files.get('gone'), null); assert.equal(await files.get('dead'), null); assert.equal(await files.get('/api/settings'), null);
});

test('footage too large for the memory of a phone is left to the preview', async () => {
  const files = await open({ load: async () => new Response('film', { headers: { 'content-length': '90000000' } }) });
  assert.equal(await files.get('film'), null);
});

test('a film starts once the rest arrives in time', async () => {
  const { keepsUp } = await import('../runtime/preview-warm.js');
  const rest = [{ start: 5, size: 300e3 }, { start: 10, size: 300e3 }];
  assert.equal(keepsUp(rest, 300e3), true); assert.equal(keepsUp(rest, 60e3), false); assert.equal(keepsUp([], 0), true);
});
