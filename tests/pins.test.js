const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('phone timeline pins never overlap, stay on the timeline and keep every note', async () => {
  const { groupPins } = await import(pathToFileURL(path.join(__dirname, '../app/pins.js')));
  assert.deepEqual(groupPins([], 320), []);
  assert.deepEqual(groupPins([0, 1, 50, 100], 320), [{ x: 26, from: 0, to: 1 }, { x: 160, from: 2, to: 2 }, { x: 294, from: 3, to: 3 }]);
  const pins = groupPins(Array.from({ length: 55 }, (_, i) => (i * i) / 30), 320);
  assert.equal(pins[0].from, 0); assert.equal(pins.at(-1).to, 54);
  pins.forEach((p, i) => { assert.ok(p.x >= 26 && p.x <= 294); if (i) { assert.ok(p.x - pins[i - 1].x >= 52); assert.equal(p.from, pins[i - 1].to + 1); } });
});
