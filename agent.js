const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { randomUUID } = require('crypto');
const { writeJson, fail } = require('./library');
const { isMacExtra } = require('./source-projects');
const { saveRender } = require('./outputs');
const { captureRevisionFrames } = require('./preview-capture');
const { renderBudget } = require('./render-budget');
const { EventEmitter } = require('events');

const formatDuration = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; };

// One output line of a render CLI -> { progress 0..1, stage, frames } or null.
// Remotion: "@vm-progress {...}" from runtime/remotion-progress-hook.cjs, plus "Bundling 42%" before frames start.
// HyperFrames: "@hf-progress {...,"pct":47}".
function parseProgress(line, engine) {
  const vm = line.match(/@vm-progress (\{.*\})/);
  if (vm) {
    const p = JSON.parse(vm[1]);
    const encoding = p.rendered >= p.total && p.total > 0;
    return { progress: 0.05 + 0.95 * (p.progress || 0), framesDone: p.rendered, framesTotal: p.total,
      stage: encoding ? (p.stage === 'muxing' ? 'Finishing file' : `Encoding ${p.encoded}/${p.total}`) : `Rendering frame ${p.rendered} of ${p.total}` };
  }
  const bundling = engine === 'remotion' && line.match(/Bundling\s+(\d+)%/);
  if (bundling) return { progress: 0.05 * (+bundling[1] / 100), stage: `Preparing code ${bundling[1]}%` };
  const hf = line.match(/@hf-progress (\{.*\})/);
  if (hf) {
    const p = JSON.parse(hf[1]);
    const name = p.label || p.name || p.stage || 'Rendering';
    const counts = Number.isFinite(p.current) && Number.isFinite(p.total) ? ` ${p.current}/${p.total}` : '';
    return { progress: Math.min(1, (p.pct || 0) / 100), stage: `${String(name).replace(/^\w/, (c) => c.toUpperCase())}${counts}` };
  }
  return null;
}

function createAgent({ appDir, library, sources, settings, getBaseUrl, spawnProcess = spawn }) {
  const { storage } = library;
  const active = new Map();
  const events = new EventEmitter(); events.setMaxListeners(100); // live job updates for the review page (server-sent events)
  const live = new Map(); // job id -> latest in-memory state of a running job (progress lands here many times a second)
  const stopProcess = (child) => {
    if (!child) return;
    if (process.platform !== 'win32' && child.pid) { try { process.kill(-child.pid, 'SIGTERM'); return; } catch {} }
    if (process.platform === 'win32' && child.pid) { spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }); return; }
    child.kill();
  };
  const claudePackage = path.join(appDir, 'node_modules', '@anthropic-ai', 'claude-code');
  const binary = process.env.VIBEMOTION_CLAUDE_BIN || path.join(claudePackage, JSON.parse(fs.readFileSync(path.join(claudePackage, 'package.json'), 'utf8')).bin.claude);
  let timer, working = false;
  const readJob = async (id) => {
    if (!/^[\w-]{6,64}$/.test(id)) throw fail('Invalid job ID.');
    return JSON.parse(await fsp.readFile(path.join(storage.jobs, id + '.json'), 'utf8').catch(() => { throw fail('Job not found.', 404); }));
  };
  const saveJob = async (job) => { storage.checkWrite(); await fsp.mkdir(storage.jobs, { recursive: true }); job.updatedAt = Date.now(); await writeJson(path.join(storage.jobs, job.id + '.json'), job); events.emit('job', job); };
  // Progress updates go to listeners at once and to disk at most once a second.
  let progressSave = 0;
  const pushProgress = (job) => {
    job.updatedAt = Date.now(); live.set(job.id, job); events.emit('job', job);
    if (Date.now() - progressSave > 1000) { progressSave = Date.now(); writeJson(path.join(storage.jobs, job.id + '.json'), job).catch(() => {}); }
  };
  async function status() {
    return new Promise((resolve) => {
      const child = spawnProcess(binary, ['auth', 'status'], { windowsHide: true });
      let output = ''; const timer = setTimeout(() => { child.kill(); resolve({ installed: true, loggedIn: false, message: 'Claude Code status timed out.' }); }, 10000);
      child.stdout?.on('data', (d) => { output += d; }); child.stderr?.on('data', () => {});
      child.on('error', () => { clearTimeout(timer); resolve({ installed: false, loggedIn: false, message: 'Install dependencies with npm install.' }); });
      child.on('close', () => { clearTimeout(timer); let state = {}; try { state = JSON.parse(output); } catch {} resolve({ installed: true, loggedIn: !!state.loggedIn, authMethod: state.authMethod || 'none' }); });
    });
  }
  async function login() {
    const child = spawnProcess(binary, ['auth', 'login'], { windowsHide: true });
    // Anthropic owns the login flow and credential storage. Never read its tokens.
    child.stdout?.on('data', () => {}); child.stderr?.on('data', () => {});
    child.on('error', () => {}); child.on('close', () => schedule());
    return { started: true, message: 'Complete Claude Code’s login in your browser, then check connection.' };
  }
  async function list(id) {
    const project = library.groupFor(await library.read(), id);
    storage.check(); await fsp.mkdir(storage.jobs, { recursive: true });
    const result = [];
    for (const name of await fsp.readdir(storage.jobs)) if (name.endsWith('.json') && !isMacExtra(name)) {
      const job = JSON.parse(await fsp.readFile(path.join(storage.jobs, name), 'utf8'));
      if (job.projectId === project.id) result.push(live.get(job.id) || job);
    }
    return result.sort((a, b) => b.createdAt - a.createdAt);
  }
  async function context(id, comments) {
    const meta = library.detail(await library.read(), id), dir = await library.dirOf(id);
    if (!meta.source) throw fail('Link a Remotion or HyperFrames source folder to apply code revisions.', 409);
    return { project: meta.projectName, engine: meta.source.engine, versionId: id, versionNumber: meta.versionNumber,
      previewOnly: true, coordinates: 'Frames are zero-based. Drawing points are normalized 0..1 relative to the source canvas.', canvas: { width: meta.video.width, height: meta.video.height }, sceneContext: await sources.sceneContext(id, comments[0]?.f || 0),
      revisions: comments.map((c) => ({ id: c.id, frame: c.f, frameOut: c.fOut, seconds: c.f / meta.video.fps,
        text: c.text, tag: c.tag, priority: c.priority, shapes: c.shapes, sketch: c.sketch,
        references: (c.refs || []).map((ref) => path.join(dir, 'assets', path.basename(ref))) })),
      keep: meta.comments.filter((c) => c.kind === 'keep').map((c) => ({ frame: c.f, text: c.text })) };
  }
  async function enqueue(id, input) {
    const meta = library.detail(await library.read(), id);
    const ids = Array.isArray(input.commentIds) ? input.commentIds : [input.commentId];
    const notes = ids.map((noteId) => meta.comments.find((c) => c.id === noteId)).filter((c) => c && c.kind !== 'keep');
    if (!notes.length) throw fail('No revision notes selected.');
    if (notes.length > 20 || notes.some((c) => String(c.text || '').length > 12000)) throw fail('Send at most 20 notes per revision, each under 12,000 characters.');
    if (meta.id !== meta.versions.at(-1).id) throw fail('This is an earlier version. Open the latest version before sending a code revision.', 409);
    const packet = await context(id, notes);
    if (Buffer.byteLength(JSON.stringify(packet)) > 96000) throw fail('This revision packet is large. Send fewer notes or simplify the drawing before applying it.');
    const existing = await list(id);
    const signature = notes.map((c) => `${c.id}:${c.updatedAt}`).join('|');
    const duplicate = existing.find((j) => j.signature === signature && j.baseVersionId === id && j.status !== 'cancelled');
    if (duplicate) return duplicate;
    const queued = existing.find((j) => j.type === 'revision' && j.baseVersionId === id && j.status === 'queued');
    if (queued) {
      const combined = new Map([...queued.packet.revisions, ...packet.revisions].map((n) => [n.id, n]));
      if (combined.size > 20 || Buffer.byteLength(JSON.stringify([...combined.values()])) > 90000) throw fail('The queued revision is full. Wait for it to finish before sending more notes.', 409);
      queued.packet.revisions = [...combined.values()]; queued.signature += '|' + signature; await saveJob(queued); schedule(); return queued;
    }
    const job = { id: randomUUID(), projectId: meta.projectId, baseVersionId: id, type: 'revision', status: 'queued', createdAt: Date.now(), signature, packet };
    await saveJob(job); schedule(); return job;
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(runNext, 1200); timer.unref?.(); }
  async function execute(command, args, cwd, job, { onLine, timeoutMs = 20 * 60 * 1000, env = {} } = {}) {
    return new Promise((resolve, reject) => {
      const child = spawnProcess(command, args, { cwd, windowsHide: true, detached: process.platform !== 'win32', env: { ...process.env, CLAUDECODE: undefined, ...env } });
      active.set(job.id, child); let out = '', err = '';
      const timeout = setTimeout(() => { stopProcess(child); reject(new Error(`The task exceeded ${Math.round(timeoutMs / 60000)} minutes. Its work files have been kept.`)); }, timeoutMs);
      const partial = { out: '', err: '' };
      const lines = (key, d) => { if (!onLine) return; const text = partial[key] + d; const parts = text.split(/[\r\n]+/); partial[key] = parts.pop(); for (const line of parts) if (line.trim()) { try { onLine(line); } catch { /* progress must never fail a job */ } } };
      child.stdout?.on('data', (d) => { lines('out', d); if (onLine) { out = (out + d).slice(-200000); return; } out += d; if (out.length > 10_000_000) { stopProcess(child); reject(new Error('Agent output exceeded the limit.')); } });
      child.stderr?.on('data', (d) => { lines('err', d); err = (err + d).slice(-12000); });
      child.on('error', (e) => { clearTimeout(timeout); active.delete(job.id); reject(e); });
      child.on('close', (code) => { clearTimeout(timeout); active.delete(job.id); if (code !== 0) reject(new Error((err || out || `Process exited ${code}`).slice(-4000))); else resolve({ out, err }); });
    });
  }
  async function runNext() {
    if (working) return;
    working = true;
    let job;
    try {
      storage.check(); await fsp.mkdir(storage.jobs, { recursive: true });
      const jobs = await Promise.all((await fsp.readdir(storage.jobs)).filter((f) => f.endsWith('.json') && !isMacExtra(f)).map(async (f) => JSON.parse(await fsp.readFile(path.join(storage.jobs, f), 'utf8'))));
      job = jobs.filter((j) => j.status === 'queued').sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!job) return;
      if (job.type === 'revision' && !(await status()).loggedIn) { job.status = 'needs_connection'; job.message = 'Sign in to Claude Code in Connections, then retry this revision.'; await saveJob(job); return; }
      if ((await readJob(job.id)).status !== 'queued') return;
      job.status = 'running'; await saveJob(job);
      const data = await library.read(), project = library.groupFor(data, job.projectId);
      const base = job.type === 'render' ? data.versions.get(job.baseVersionId) : data.versions.get(project.versionIds.at(-1));
      job.attempt = (job.attempt || 0) + 1;
      let destination = path.join(sources.cacheDir, 'jobs', job.id, `attempt-${job.attempt}`, 'workspace');
      if (job.type === 'revision') {
        const agentDir = path.join(sources.cacheDir, 'agents', project.id);
        destination = path.join(agentDir, 'workspace');
        await fsp.mkdir(agentDir, { recursive: true });
        if (fs.existsSync(destination)) {
          const previous = await fsp.readFile(path.join(agentDir, 'last-job.json'), 'utf8').then((t) => readJob(JSON.parse(t).id)).catch(() => null);
          // The code of a completed revision is already saved as a version. Only unfinished work is worth keeping.
          if (previous?.status === 'completed') await fsp.rm(destination, { recursive: true, force: true });
          else {
            const archived = path.join(agentDir, 'history', String(Date.now()));
            await fsp.mkdir(path.dirname(archived), { recursive: true }); await fsp.rename(destination, archived);
            if (previous) { previous.workspace = archived; await saveJob(previous); }
          }
        }
        await writeJson(path.join(agentDir, 'last-job.json'), { id: job.id });
      }
      const workspace = await sources.materialize(base.id, destination);
      job.workspace = workspace; await saveJob(job);
      if (job.type === 'revision') {
        const config = await settings.read();
        const packet = JSON.parse(JSON.stringify(job.packet));
        const contextDir = path.join(workspace, '.vibemotion'); await fsp.mkdir(contextDir, { recursive: true });
        for (const note of packet.revisions) {
          const refs = [];
          for (let i = 0; i < (note.references || []).length; i++) {
            const source = path.join(await library.dirOf(job.baseVersionId), 'assets', path.basename(note.references[i])), target = path.join(contextDir, `ref-${note.id.replace(/[^a-z0-9-]/gi, '')}-${i}` + path.extname(source));
            await fsp.copyFile(source, target); refs.push(target);
          }
          note.references = refs;
        }
        try { packet.previewFrames = await captureRevisionFrames({ baseUrl: getBaseUrl?.(), version: data.versions.get(job.baseVersionId), notes: packet.revisions, directory: contextDir }); }
        catch { packet.previewFrames = []; job.captureNotice = 'Frame capture was unavailable; revision text, drawings, and references are still included.'; }
        const instruction = 'Revise this motion graphics project. Apply only the requested changes and necessary dependent fixes. Preserve KEEP notes and unrelated scenes. Use the frame/range and scene map to locate code; the map is a hint, verify it. Inspect relevant local project guidance. Do not render or encode videos, run commands, add dependencies, or fetch assets. Work in the provided workspace. Return a concise summary of files and scenes changed. The app will validate and snapshot your changes.\nRevision packet:\n' + JSON.stringify(packet);
        const args = ['-p', '--output-format', 'json', '--restricted', '--tools', 'Read,Edit,Write,Glob,Grep', '--allowedTools', 'Read,Edit,Write,Glob,Grep', '--permission-mode', 'acceptEdits', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--model', config.model, '--effort', 'medium', '--max-turns', '12'];
        const sessionFile = path.join(sources.cacheDir, `session-${project.id}.json`);
        try { const session = JSON.parse(await fsp.readFile(sessionFile, 'utf8')); if (session.id) args.push('--resume', session.id); } catch {}
        args.push(instruction);
        const result = await execute(binary, args, workspace, job);
        const reply = JSON.parse(result.out);
        if ((await readJob(job.id)).status === 'cancelled') return;
        if (reply.is_error) throw new Error(reply.result || 'Claude could not complete this revision.');
        if (reply.permission_denials?.length) throw new Error('Claude requested a tool outside the editing scope. Review the preserved work files before retrying.');
        // Validate before making a broken revision the latest version.
        await sources.validate(workspace, base.source);
        const captured = await sources.snapshot(workspace);
        const previewSource = { ...base.source };
        const version = await sources.addVersion(previewSource, captured, 'Claude revision', project.id);
        try { await sources.build(version.id); }
        catch (e) { job.message = 'Code changed, but preview compilation failed: ' + e.message; job.resultVersionId = version.id; throw e; }
        job.resultVersionId = version.id; job.summary = version.id === base.id ? 'Claude finished without changing project files. ' + (reply.result || '') : (reply.result || 'Revision applied.');
        job.usage = reply.usage || null; job.estimatedApiCost = reply.total_cost_usd ?? null;
        if (reply.session_id) await writeJson(sessionFile, { id: reply.session_id });
      } else {
        // Rendered in the cache, then moved into place: the video may be moved or renamed while this runs.
        const output = path.join(storage.cache, 'jobs', job.id, `attempt-${job.attempt}`, 'final.mp4');
        // Smart render: parallelism follows what this Mac can spare right now; quality settings stay the project's own.
        const budget = renderBudget({ width: base.video?.width, height: base.video?.height });
        job.budget = budget; job.progress = 0; job.startedAt = Date.now(); job.stage = 'Preparing';
        job.message = `Using ${budget.concurrency} parallel renderers (${budget.reason}).`; await saveJob(job);
        const onLine = (line) => {
          const update = parseProgress(line, base.source.engine);
          if (!update) return;
          Object.assign(job, update);
          if (job.progress > 0.02 && job.progress < 1) {
            const elapsed = Date.now() - job.startedAt;
            job.etaMs = Math.max(0, Math.round(elapsed / job.progress - elapsed));
          }
          pushProgress(job);
        };
        // nice keeps the Mac responsive for other apps without slowing the render when the Mac is otherwise idle.
        const niced = (args) => process.platform === 'win32' ? [process.execPath, args] : ['/usr/bin/nice', ['-n', '5', process.execPath, ...args]];
        const renderTimeout = 8 * 60 * 60 * 1000;
        if (base.source.engine === 'remotion') {
          const pkg = require.resolve('@remotion/cli/package.json', { paths: [base.source.sourceRoot] });
          const cli = path.join(path.dirname(pkg), 'remotion-cli.js');
          const [cmd, args] = niced(['-r', path.join(appDir, 'runtime', 'remotion-progress-hook.cjs'), cli, 'render', base.source.entry, base.source.compositionId, output, '--overwrite', `--concurrency=${budget.concurrency}`]);
          await execute(cmd, args, workspace, job, { onLine, timeoutMs: renderTimeout });
        } else {
          const cli = path.join(appDir, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
          const [cmd, args] = niced([cli, 'render', '--quality', 'delivery', '--workers', String(budget.workers), '--output', output]);
          await execute(cmd, args, workspace, job, { onLine, timeoutMs: renderTimeout, env: { HYPERFRAMES_NO_UPDATE_CHECK: '1', FORCE_COLOR: '0' } });
        }
        if (!(await fsp.stat(output)).size) throw new Error('The render output is empty.');
        job.file = await saveRender({ library, id: base.id, file: output });
        await fsp.rm(path.dirname(output), { recursive: true, force: true }).catch(() => {}); delete job.workspace; // the video is saved; a failed render keeps its work copy
        job.progress = 1; job.stage = 'Done'; delete job.etaMs; job.renderMs = Date.now() - job.startedAt;
        job.output = `/media/${base.id}/final.mp4`; job.summary = 'Final video rendered.'; job.message = `Rendered in ${formatDuration(job.renderMs)} with ${budget.concurrency} parallel renderers.`;
      }
      if ((await readJob(job.id)).status !== 'cancelled') { job.status = 'completed'; await saveJob(job); }
    } catch (e) {
      if (job && (await readJob(job.id)).status !== 'cancelled') { job.status = 'failed'; job.message = e.message; await saveJob(job); }
    } finally { working = false; if (job) { live.delete(job.id); schedule(); } }
  }
  async function finalize(id) {
    const meta = library.detail(await library.read(), id);
    if (!meta.source) throw fail('Only source projects need a final render.');
    const jobs = await list(id);
    if (jobs.some((j) => ['queued', 'running'].includes(j.status))) throw fail('Wait for the current revision or render to finish.', 409);
    const job = { id: randomUUID(), type: 'render', status: 'queued', projectId: meta.projectId, baseVersionId: id, createdAt: Date.now() };
    await library.exclusive(async () => { const data = await library.read(), current = data.versions.get(id); current.finalizedAt = Date.now(); await writeJson(path.join(await library.dirOf(id), 'project.json'), current); });
    await saveJob(job); schedule(); return job;
  }
  async function retry(id) { const job = await readJob(id); if (!['failed', 'needs_connection', 'interrupted'].includes(job.status)) throw fail('This job cannot be retried.'); job.status = 'queued'; delete job.message; await saveJob(job); schedule(); return job; }
  async function cancel(id) { const job = await readJob(id); if (!['queued', 'running', 'needs_connection'].includes(job.status)) throw fail('This job is already finished.'); job.status = 'cancelled'; const running = live.get(id); if (running) running.status = 'cancelled'; await saveJob(job); stopProcess(active.get(id)); return job; }
  async function recover() {
    storage.check(); await fsp.mkdir(storage.jobs, { recursive: true });
    for (const name of await fsp.readdir(storage.jobs)) if (name.endsWith('.json') && !isMacExtra(name)) {
      const job = JSON.parse(await fsp.readFile(path.join(storage.jobs, name), 'utf8'));
      if (job.status === 'running') { job.status = 'interrupted'; job.message = 'The app stopped during this job. Retry when ready.'; await saveJob(job); }
    }
    schedule();
  }
  return { status, login, enqueue, list, context, readJob, retry, cancel, finalize, recover, binary, events, live };
}
module.exports = { createAgent, parseProgress };
