const { test } = require('node:test');
const assert = require('node:assert/strict');
const { budget, freeBytes } = require('../render-budget');
const { parseProgress } = require('../agent');

test('an idle Mac renders with nearly every core', () => {
  const b = budget({ cores: 12, load1: 0.5, free: 20e9 });
  assert.equal(b.concurrency, 10);
  assert.match(b.reason, /cores free/);
});

test('a busy, low-memory, pressured or hot Mac gets fewer renderers but never fewer than two', () => {
  assert.equal(budget({ cores: 12, load1: 9, free: 20e9 }).concurrency, 2);
  assert.equal(budget({ cores: 12, load1: 0, free: 1.8e9 }).concurrency, 4);
  assert.equal(budget({ cores: 12, load1: 0, free: 20e9, pressure: 2 }).concurrency, 6);
  assert.equal(budget({ cores: 12, load1: 0, free: 20e9, pressure: 4 }).concurrency, 2);
  assert.equal(budget({ cores: 12, load1: 0, free: 20e9, speed: 50 }).concurrency, 5);
  assert.equal(budget({ cores: 2, load1: 2, free: 0 }).concurrency, 2);
});

test('4K frames budget more memory per renderer', () => {
  assert.ok(budget({ cores: 16, load1: 0, free: 8e9, pixels: 3840 * 2160 }).concurrency < budget({ cores: 16, load1: 0, free: 8e9 }).concurrency);
});

test('vm_stat pages count as free memory', () => {
  const sample = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: 1000.\nPages inactive: 500.\nPages speculative: 100.\nPages purgeable: 400.\n';
  assert.equal(freeBytes(sample), 2000 * 16384);
});

test('render output lines become live progress', () => {
  const r = parseProgress('@vm-progress {"progress":0.5,"rendered":300,"encoded":290,"total":600,"stage":"encoding"}', 'remotion');
  assert.equal(r.framesDone, 300); assert.match(r.stage, /Rendering frame 300 of 600/); assert.ok(r.progress > 0.5 && r.progress < 0.6);
  assert.match(parseProgress('@vm-progress {"progress":0.99,"rendered":600,"encoded":580,"total":600,"stage":"encoding"}', 'remotion').stage, /Encoding 580\/600/);
  const bundling = parseProgress('Bundling 40%', 'remotion');
  assert.equal(bundling.stage, 'Preparing code 40%'); assert.ok(Math.abs(bundling.progress - 0.02) < 1e-9);
  const hf = parseProgress('@hf-progress {"stage":"capture","current":10,"total":40,"pct":25}', 'hyperframes');
  assert.equal(hf.progress, 0.25); assert.equal(hf.stage, 'Capture 10/40');
  assert.equal(parseProgress('Rendering frames done', 'remotion'), null);
});
