const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createLibrary, writeJson } = require('../library');
const { createSourceProjects } = require('../source-projects');
const { createAgent } = require('../agent');

test('source snapshots and exact edits preserve old previews without encoding videos', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-source-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'film'), dataDir = path.join(dir, 'data');
  await fs.mkdir(path.join(dataDir, 'projects'), { recursive: true }); await fs.mkdir(path.join(project, 'src'), { recursive: true });
  await fs.mkdir(path.join(project, 'public'), { recursive: true });
  await fs.symlink(path.resolve(__dirname, '../node_modules'), path.join(project, 'node_modules'), 'junction');
  const rootCode = `import React from 'react'; import {Composition, AbsoluteFill} from 'remotion'; const Film=()=> <AbsoluteFill style={{backgroundColor:'red'}}>Title</AbsoluteFill>; export const Root=()=> <Composition id="Film" component={Film} width={1920} height={1080} fps={30} durationInFrames={90}/>;`;
  await fs.writeFile(path.join(project, 'src/Root.tsx'), rootCode);
  await fs.writeFile(path.join(project, 'src/index.ts'), "import {registerRoot} from 'remotion'; import {Root} from './Root'; registerRoot(Root);");
  await fs.writeFile(path.join(project, 'remotion.config.ts'), 'export {};');
  await fs.writeFile(path.join(project, '.env'), 'NEVER_SNAPSHOT=secret');
  await fs.writeFile(path.join(project, 'public/asset.bin'), Buffer.alloc(1024, 42));
  const library = createLibrary(path.join(dataDir, 'projects'));
  const sources = createSourceProjects({ dataDir, appDir: path.resolve(__dirname, '..'), library });
  let first, second;
  await t.test('registration detects the composition and excludes secrets and dependencies', async () => {
    first = await sources.register({ path: project, name: 'Film' });
    assert.equal(first.source.engine, 'remotion'); assert.equal(first.source.compositionId, 'Film');
    const saved = await sources.manifest(first.id);
    assert.equal(saved.snapshot.files.some((f) => f.path.startsWith('node_modules') || f.path === '.env'), false);
    assert.equal((await sources.register({ path: project })).id, first.id);
  });
  await t.test('a code-only checkpoint preserves earlier source and deduplicates unchanged assets', async () => {
    const before = (await fs.readdir(path.join(dataDir, 'source-objects'))).length;
    await fs.writeFile(path.join(project, 'src/Root.tsx'), rootCode.replace("'red'", "'blue'"));
    second = await sources.checkpoint(first.id);
    assert.equal(second.versionNumber, 2);
    assert.match((await sources.readSourceFile(first.id, 'src/Root.tsx')).content, /'red'/);
    assert.match((await sources.readSourceFile(second.id, 'src/Root.tsx')).content, /'blue'/);
    assert.equal((await fs.readdir(path.join(dataDir, 'source-objects'))).length, before + 1);
    assert.equal((await sources.checkpoint(second.id)).id, second.id);
  });
  await t.test('materialized workspaces are independent of snapshot objects', async () => {
    const workspace = await sources.materialize(first.id);
    await fs.writeFile(path.join(workspace, 'src/Root.tsx'), 'changed work copy');
    assert.match((await sources.readSourceFile(first.id, 'src/Root.tsx')).content, /'red'/);
    assert.equal(await fs.readFile(path.join(project, 'src/Root.tsx'), 'utf8'), rootCode.replace("'red'", "'blue'"));
  });
  await t.test('exact MCP edits create a validated version and reject stale or ambiguous changes', async () => {
    const third = await sources.editSource(second.id, { edits: [{ path: 'src/Root.tsx', oldText: "'blue'", newText: "'green'" }] });
    assert.equal(third.versionNumber, 3);
    await assert.rejects(sources.editSource(second.id, { edits: [] }), /latest version/);
    await assert.rejects(sources.editSource(third.id, { edits: [{ path: 'src/Root.tsx', oldText: 'not present', newText: 'x' }] }), /match exactly once/);
    await assert.rejects(sources.readSourceFile(first.id, '../.env'), /Choose a text source/);
    await assert.rejects(sources.editSource(third.id, { edits: [{ path: 'src/Root.tsx', oldText: "'green'", newText: '><BROKEN' }] }));
    assert.equal(library.detail(await library.read(), first.id).versions.length, 3);
    second = third;
  });
  await t.test('automatic revisions use restricted tools, retain context, and checkpoint only valid code', async () => {
    let invalid = false; const launches = [];
    function fakeSpawn(command, args, options) {
      const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = () => child.emit('close', 1);
      setImmediate(async () => {
        if (args[0] === 'auth') { child.stdout.write('{"loggedIn":true,"authMethod":"claude.ai"}'); child.emit('close', 0); return; }
        try {
          launches.push(args); assert.ok(args.includes('--restricted')); assert.ok(args.includes('Read,Edit,Write,Glob,Grep')); assert.ok(!args.includes('Bash'));
          const file = path.join(options.cwd, 'src/Root.tsx');
          const code = await fs.readFile(file, 'utf8'); await fs.writeFile(file, invalid ? 'invalid TSX <<' : code.replace("'green'", "'purple'"));
          child.stdout.write(JSON.stringify({ result: 'Adjusted the requested scene.', session_id: 'session-test', usage: { input_tokens: 200, output_tokens: 30, cache_read_input_tokens: 150 } })); child.emit('close', 0);
        } catch (e) { child.stderr.write(e.message); child.emit('close', 1); }
      }); return child;
    }
    const agent = createAgent({ dataDir, appDir: path.resolve(__dirname, '..'), library, sources, settings: { read: async () => ({ model: 'sonnet' }) }, spawnProcess: fakeSpawn });
    async function note(id, text) { const meta = (await library.read()).versions.get(id); meta.comments.push({ id: text, text, f: 12, updatedAt: Date.now(), shapes: [], kind: 'fix' }); await writeJson(path.join(dataDir, 'projects', id, 'project.json'), meta); }
    async function done(id) {
      for (let i = 0; i < 60; i++) { const job = await agent.readJob(id); if (['completed', 'failed'].includes(job.status)) return job; await new Promise((r) => setTimeout(r, 100)); }
      throw new Error('Agent did not finish.');
    }
    await note(second.id, 'Make this purple'); const job = await agent.enqueue(second.id, { commentId: 'Make this purple' });
    assert.equal((await agent.enqueue(second.id, { commentId: 'Make this purple' })).id, job.id);
    const completed = await done(job.id); assert.equal(completed.status, 'completed', completed.message); assert.equal(completed.usage.output_tokens, 30);
    assert.equal(launches.length, 1); assert.match((await sources.readSourceFile(completed.resultVersionId, 'src/Root.tsx')).content, /'purple'/);
    assert.match((await sources.readSourceFile(second.id, 'src/Root.tsx')).content, /'green'/);
    assert.equal((await sources.checkpoint(first.id)).id, completed.resultVersionId, 'refreshing an unchanged original must not overwrite managed revisions');
    invalid = true; await note(completed.resultVersionId, 'Invalid change');
    const failed = await done((await agent.enqueue(completed.resultVersionId, { commentId: 'Invalid change' })).id);
    assert.equal(failed.status, 'failed'); assert.equal(library.detail(await library.read(), first.id).versions.length, 4);
    assert.equal((await fs.readdir(path.join(dataDir, 'projects'))).filter((name) => name.endsWith('.mp4')).length, 0);
  });
});
