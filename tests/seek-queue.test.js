const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

test('rapid scrubbing keeps only the newest frame and ignores stale acknowledgements', async () => {
  const source = await fs.readFile(path.join(__dirname, '../app/seek-queue.js'), 'utf8');
  const { LatestSeekQueue } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const frames = new Map(), sent = [], completed = []; let id = 0, now = 0;
  const queue = new LatestSeekQueue({ send: (message) => sent.push(message), settled: (message) => completed.push(message),
    frame: (fn) => { frames.set(++id, fn); return id; }, cancelFrame: (key) => frames.delete(key), now: () => now, fps: () => 30 });
  const paint = () => { now += 34; const work = [...frames.values()]; frames.clear(); work.forEach((fn) => fn()); };
  try {
    for (let i = 0; i < 200; i++) queue.request(i / 30);
    paint(); assert.equal(sent.length, 1); assert.equal(sent[0].value, 199 / 30);
    for (let i = 200; i < 400; i++) queue.request(i / 30);
    paint(); assert.equal(sent.length, 1, 'no overlapping decoder seeks');
    assert.equal(queue.acknowledge({ requestId: -1, time: 0 }), false);
    queue.acknowledge({ requestId: sent[0].requestId, time: sent[0].value });
    assert.equal(completed.length, 0, 'intermediate replies must not move the visible playhead backwards');
    paint(); assert.equal(sent.length, 2); assert.equal(sent[1].value, 399 / 30);
    assert.equal(queue.acknowledge({ requestId: sent[0].requestId, time: 0 }), false);
    queue.acknowledge({ requestId: sent[1].requestId, time: sent[1].value });
    assert.equal(completed.length, 1); assert.equal(completed[0].time, 399 / 30); assert.equal(queue.busy, false);
    queue.request(399 / 30, true); paint();
    assert.equal(sent.length, 3, 'release settles the exact final frame even when the target is unchanged');
    queue.acknowledge({ requestId: sent[2].requestId, time: sent[2].value });
    queue.request(10); queue.destroy(); paint(); assert.equal(sent.length, 3, 'closed previews must not continue seeking');
  } finally { queue.destroy(); }
});

test('a source seek acknowledges a committed frame and drops superseded work', async (t) => {
  const source = await fs.readFile(path.join(__dirname, '../runtime/preview-seek.js'), 'utf8');
  const { createPreviewSeeker } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const originalFrame = global.requestAnimationFrame, originalCancel = global.cancelAnimationFrame;
  const frames = new Map(); let sequence = 0, time = 0;
  global.requestAnimationFrame = (fn) => { frames.set(++sequence, fn); return sequence; };
  global.cancelAnimationFrame = (id) => frames.delete(id);
  t.after(() => { global.requestAnimationFrame = originalFrame; global.cancelAnimationFrame = originalCancel; });
  const video = { seeking: true, readyState: 4, getClientRects: () => [1] }, sent = [];
  const seeker = createPreviewSeeker({ fps: 30, seek: (value) => { time = value; }, getTime: () => time,
    send: (message) => sent.push(message), getRoot: () => ({ querySelectorAll: () => [video] }) });
  const paint = async () => { const work = [...frames.values()]; frames.clear(); work.forEach((fn) => fn()); await Promise.resolve(); };
  try {
    seeker.request({ requestId: 1, value: 1 }); await paint();
    assert.equal(sent.length, 0, 'setting the timeline is not a completed seek');
    seeker.request({ requestId: 2, value: 2 }); await paint(); await paint(); await paint();
    assert.equal(sent.length, 0, 'wait for the media decoder to settle');
    video.seeking = false; await paint(); await paint();
    assert.deepEqual(sent.map((m) => [m.requestId, m.time, m.settled]), [[2, 2, true]]);
    seeker.request({ requestId: 3, value: 3 }); seeker.destroy(); await paint();
    assert.equal(sent.length, 1);
  } finally { seeker.destroy(); }
});
