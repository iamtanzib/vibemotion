const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createClaudeSessions, detectModel, modelLabel, transcriptDir } = require('../claude-session');

test('modelLabel reads Claude model ids', () => {
  assert.strictEqual(modelLabel('claude-opus-5-5'), 'Opus 5.5');
  assert.strictEqual(modelLabel('claude-sonnet-4-20250514'), 'Sonnet 4');
});

test('detectModel finds the latest model from a parent folder transcript', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-home-'));
  const parent = path.join(home, 'work'), project = path.join(parent, 'videos', 'short 3');
  fs.mkdirSync(project, { recursive: true });
  const dir = transcriptDir(parent, home); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 's1.jsonl'), '{"message":{"model":"claude-sonnet-5-5"}}\n{"message":{"model":"claude-opus-5-5"}}\n');
  const found = await detectModel(project, home);
  assert.strictEqual(found.id, 'claude-opus-5-5');
  assert.strictEqual(found.label, 'Opus 5.5');
  assert.strictEqual(await detectModel(path.join(home, 'elsewhere'), path.join(home, 'nohome')), null);
});

test('send writes a brief into the project folder and opens a Code-tab deep link', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-src-'));
  const meta = { id: 'ver-0001', projectId: 'proj-0001', projectName: 'Demo', versionNumber: 2, versions: [{ id: 'ver-0001' }],
    source: { engine: 'hyperframes', entry: 'index.html', sourceRoot: root }, video: { fps: 30, width: 1080, height: 1920 },
    comments: [
      { id: 'n1', f: 30, fOut: 60, text: 'Slow the title', kind: 'fix', shapes: [] },
      { id: 'n2', f: 90, text: 'Keep this', kind: 'keep' },
      { id: 'n3', f: 120, text: 'Not selected', kind: 'fix' },
    ] };
  const library = { read: async () => ({}), detail: () => meta };
  let checkpoints = 0;
  const sources = { checkpoint: async () => { checkpoints++; return meta; }, sceneContext: async () => ({ candidateFiles: ['index.html'] }) };
  let opened;
  const sessions = createClaudeSessions({ library, sources, dataDir: root, home: root, getBaseUrl: () => 'http://x', open: (u) => { opened = u; }, capture: async () => [] });
  try {
    const result = await sessions.send('ver-0001', { commentIds: ['n1'] });
    assert.strictEqual(result.notes, 1);
    assert.ok(opened.startsWith('claude://code/new?folder=' + encodeURIComponent(root)));
    assert.ok(decodeURIComponent(opened).includes(result.briefFile));
    const brief = fs.readFileSync(path.join(root, result.briefFile), 'utf8');
    assert.match(brief, /Frame 30–60/);
    assert.match(brief, /Slow the title/);
    assert.match(brief, /Keep exactly as is[\s\S]*Keep this/);
    assert.doesNotMatch(brief, /Not selected/);
    assert.strictEqual(checkpoints, 1);
    const state = await sessions.state('ver-0001');
    assert.strictEqual(state.sent.baseVersionId, 'ver-0001');
    await assert.rejects(sessions.send('ver-0001', { commentIds: ['n2'] }), /Add a note/);
  } finally { sessions.close(); }
});
