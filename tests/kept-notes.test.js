const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('notes written without a connection are added to what the computer has, and nothing there is lost', async () => {
  const { snapshot, changesSince, applyChanges } = await import(pathToFileURL(path.join(__dirname, '../app/kept-notes.js')));
  const note = (id, text, updatedAt = 1) => ({ id, text, updatedAt });
  const before = [note('a', 'A'), note('b', 'B'), note('c', 'C'), note('d', 'D')], saved = snapshot(before);
  assert.equal(changesSince(saved, before), null);
  const kept = JSON.parse(JSON.stringify(changesSince(saved, [note('a', 'A'), note('b', 'phone', 5), note('d', 'phone', 5), note('new', 'N', 5)])));
  assert.deepEqual([kept.changed.map((c) => c.id), kept.removed], [['b', 'd', 'new'], ['c']]);
  // Meanwhile on the computer: d was edited later, and a note was added.
  const merged = applyChanges([...before.slice(0, 3), note('d', 'computer', 9), note('mac', 'M', 6)], kept);
  assert.deepEqual(merged.map((c) => c.text), ['A', 'phone', 'computer', 'M', 'N']);
  assert.deepEqual(applyChanges(merged, kept), merged); // the save may have arrived although the phone never heard back
});
