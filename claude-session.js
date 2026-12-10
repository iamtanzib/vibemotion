// Hand revision notes to a new Claude Code session (desktop Code tab) that edits the
// original project folder, then snapshot the folder as a new version when it changes.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { fail } = require('./library');
const { captureRevisionFrames } = require('./preview-capture');

const IGNORED = /(^|[\\/])(node_modules|\.git|\.vibemotion|\.claude|\.cache|\.hyperframes|\.next|out|dist|build|renders|qc|\.brain)([\\/]|$)|\.DS_Store$/;
const MODEL_LABELS = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' };
const PROMPT_LIMIT = 14000; // the desktop deep link truncates prompts beyond ~14k chars

// Claude Code stores transcripts under ~/.claude/projects/<cwd with non-alphanumerics as '-'>.
const transcriptDir = (folder, home) => path.join(home, '.claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));

function modelLabel(id) {
  const m = String(id || '').match(/claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/);
  return m ? `${MODEL_LABELS[m[1]]} ${m[2]}${m[3] && m[3].length < 3 ? '.' + m[3] : ''}` : id || '';
}

// Most recent model used in a Claude Code session whose folder is the project or one of its parents.
async function detectModel(sourceRoot, home = os.homedir()) {
  let folder = sourceRoot;
  for (let depth = 0; depth < 6; depth++) {
    const dir = transcriptDir(folder, home);
    const files = await fsp.readdir(dir).catch(() => []);
    const stats = await Promise.all(files.filter((f) => f.endsWith('.jsonl')).map(async (f) => ({ f, t: (await fsp.stat(path.join(dir, f))).mtimeMs })));
    for (const { f } of stats.sort((a, b) => b.t - a.t).slice(0, 5)) {
      const handle = await fsp.open(path.join(dir, f), 'r');
      try {
        const { size } = await handle.stat(), length = Math.min(size, 1024 * 1024);
        const { buffer } = await handle.read(Buffer.alloc(length), 0, length, size - length);
        const ids = [...buffer.toString('utf8').matchAll(/"model":"(claude-[a-z0-9-]+)"/g)].map((x) => x[1]).filter((x) => !/haiku/.test(x));
        if (ids.length) return { id: ids.at(-1), label: modelLabel(ids.at(-1)), session: f.replace(/\.jsonl$/, ''), folder };
      } finally { await handle.close(); }
    }
    const parent = path.dirname(folder);
    if (parent === folder) break;
    folder = parent;
  }
  return null;
}

const fmt = (frame, fps) => `${(frame / fps).toFixed(2)}s`;
function describeShapes(shapes = []) {
  const p = (pt) => `(${(+pt[0]).toFixed(2)}, ${(+pt[1]).toFixed(2)})`;
  return shapes.slice(0, 12).map((s) => {
    const pts = s.points || s.pts || [];
    const where = s.type === 'text' ? `"${s.text}" at ${p(pts[0] || [0, 0])}` : pts.length > 2 ? `path from ${p(pts[0])} to ${p(pts.at(-1))}` : pts.length ? pts.map(p).join(' → ') : '';
    return `${s.type || s.tool || 'mark'} ${where}`.trim();
  }).join('; ');
}

function writeBrief({ meta, notes, keep, scene, frames, refs, relDir }) {
  const fps = meta.video.fps || 30;
  const lines = [`# VibeMotion revision — ${meta.projectName} (from V${meta.versionNumber})`, '',
    `Engine: ${meta.source.engine} · entry \`${meta.source.entry}\`${meta.source.compositionId ? ` · composition \`${meta.source.compositionId}\`` : ''} · ${meta.video.width}×${meta.video.height} @ ${fps} fps`,
    'Frames are zero-based. Drawing points are normalized 0..1 of the canvas (x right, y down).', '', '## Change only these'];
  notes.forEach((n, i) => {
    lines.push('', `${i + 1}. Frame ${n.f}${n.fOut != null ? `–${n.fOut}` : ''} (${fmt(n.f, fps)}${n.fOut != null ? `–${fmt(n.fOut, fps)}` : ''})${n.priority === 'must' ? ' · MUST FIX' : ''}`);
    if (n.text) lines.push(`   ${n.text.replace(/\n/g, '\n   ')}`);
    if (n.shapes?.length) lines.push(`   Marks on frame: ${describeShapes(n.shapes)}`);
    if (n.sketch) lines.push('   Includes a sketch (see sketch JSON in the brief folder).');
    for (const file of refs[n.id] || []) lines.push(`   Reference image: \`${file}\``);
    for (const shot of frames.filter((f) => f.noteId === n.id)) lines.push(`   Frame with marks: \`${shot.file}\``);
  });
  if (keep.length) { lines.push('', '## Keep exactly as is'); for (const k of keep) lines.push(`- Frame ${k.f} (${fmt(k.f, fps)}): ${k.text || 'keep this frame as is'}`); }
  if (scene?.scene) lines.push('', `## Scene hint\n${JSON.stringify(scene.scene)}`);
  if (scene?.candidateFiles?.length) lines.push('', '## Likely files (verify)', ...scene.candidateFiles.slice(0, 15).map((f) => `- \`${f}\``));
  lines.push('', '## Rules', '- Find the code for each frame/range and edit only that. Do not rewrite, reformat, or restyle other scenes.',
    '- Read only the files you need. Keep the change small.', '- Do not render or encode video. VibeMotion previews from code and saves a new version automatically when files change.',
    `- Brief folder: \`${relDir}\``);
  return lines.join('\n');
}

function openUrl(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url.replace(/&/g, '^&')]] : ['xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
}

function createClaudeSessions({ library, sources, getBaseUrl, dataDir, home = os.homedir(), open = openUrl, capture = captureRevisionFrames }) {
  const watchers = new Map(); // sourceRoot -> { watcher, timer, projectId }
  const pending = new Map(); // projectId -> { sentAt, baseVersionId, model }

  async function latestOf(id) {
    const data = await library.read();
    const meta = library.detail(data, id);
    if (!meta.source) throw fail('Open the project from its source folder to send revisions to Claude.', 409);
    return meta;
  }

  async function settle(projectId) {
    const data = await library.read(), project = data.projects.find((p) => p.id === projectId);
    if (!project) return;
    const latestId = project.versionIds.at(-1);
    const sent = pending.get(projectId);
    const next = await sources.checkpoint(latestId, { name: sent ? 'Claude revision' : 'Source updated' }).catch((e) => { console.error('Auto-checkpoint:', e.message); return null; });
    if (next && next.id !== latestId && sent) sent.resultVersionId = next.id;
  }

  function watch(meta) {
    const root = meta.source.sourceRoot;
    if (watchers.has(root) || !fs.existsSync(root)) return;
    let watcher;
    try { watcher = fs.watch(root, { recursive: true }); } catch (e) { console.error('Watch failed:', e.message); return; }
    const entry = { watcher, timer: null, projectId: meta.projectId };
    watcher.on('change', (_, file) => {
      if (file && IGNORED.test(String(file))) return;
      clearTimeout(entry.timer);
      // Wait for a quiet period so a multi-file edit becomes one version.
      entry.timer = setTimeout(() => settle(entry.projectId), 2500);
    });
    watcher.on('error', () => { watchers.delete(root); });
    watchers.set(root, entry);
  }

  async function send(id, input = {}) {
    const meta = await latestOf(id);
    if (meta.versions.at(-1).id !== id) throw fail('Open the latest version before sending notes to Claude.', 409);
    const ids = new Set(Array.isArray(input.commentIds) ? input.commentIds : []);
    const notes = meta.comments.filter((c) => c.kind !== 'keep' && (!ids.size || ids.has(c.id)));
    if (!notes.length) throw fail('Add a note to send.');
    if (notes.length > 30) throw fail('Send at most 30 notes at a time.');
    const root = meta.source.sourceRoot;
    if (!fs.existsSync(root)) throw fail('The original project folder was not found. Reopen it from its source folder.', 404);
    // Capture any edits made before the send so Claude's work becomes its own version.
    await sources.checkpoint(id, { name: 'Source updated' }).catch(() => {});
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const relDir = `.vibemotion/revisions/${stamp}`, dir = path.join(root, relDir);
    await fsp.mkdir(dir, { recursive: true });
    const refs = {};
    for (const n of notes) for (const [i, ref] of (n.refs || []).entries()) {
      const name = `ref-${n.id.replace(/[^a-z0-9-]/gi, '')}-${i}${path.extname(ref)}`;
      await fsp.copyFile(path.join(dataDir, 'projects', id, 'assets', path.basename(ref)), path.join(dir, name)).then(() => { (refs[n.id] ||= []).push(`${relDir}/${name}`); }, () => {});
    }
    for (const n of notes) if (n.sketch) await fsp.writeFile(path.join(dir, `sketch-${n.id.replace(/[^a-z0-9-]/gi, '')}.json`), JSON.stringify(n.sketch));
    let frames = [];
    const marked = notes.filter((n) => n.shapes?.length).map((n) => ({ id: n.id, frame: n.f, shapes: n.shapes, tag: n.tag }));
    if (marked.length) {
      try { frames = (await capture({ baseUrl: getBaseUrl(), version: meta, notes: marked, directory: dir })).map((c) => ({ noteId: c.noteId, file: `${relDir}/${path.basename(c.file)}` })); }
      catch { frames = []; }
    }
    const scene = await sources.sceneContext(id, notes[0].f).catch(() => null);
    const brief = writeBrief({ meta, notes, keep: meta.comments.filter((c) => c.kind === 'keep'), scene, frames, refs, relDir });
    const briefFile = `${relDir}/REVISION.md`;
    await fsp.writeFile(path.join(root, briefFile), brief);
    const model = await detectModel(root, home).catch(() => null);
    const prompt = `Apply the VibeMotion revision notes in ${briefFile} to this motion graphics project. Edit only the code those frames need and leave every other scene untouched. Don't render video; VibeMotion previews the code and saves a new version automatically.`;
    const url = `claude://code/new?folder=${encodeURIComponent(root)}&q=${encodeURIComponent(prompt.slice(0, PROMPT_LIMIT))}`;
    pending.set(meta.projectId, { sentAt: Date.now(), baseVersionId: id, model, briefFile, noteIds: notes.map((n) => n.id) });
    watch(meta);
    if (input.open !== false) open(url);
    return { url, briefFile, folder: root, model, prompt, notes: notes.length };
  }

  async function state(id) {
    const meta = await latestOf(id);
    watch(meta);
    const sent = pending.get(meta.projectId) || null;
    return { latestVersionId: meta.versions.at(-1).id, versionCount: meta.versions.length, watching: watchers.has(meta.source.sourceRoot), sent };
  }

  async function model(id) { const meta = await latestOf(id); return { model: await detectModel(meta.source.sourceRoot, home) }; }
  function close() { for (const w of watchers.values()) { clearTimeout(w.timer); w.watcher.close(); } watchers.clear(); }
  return { send, state, model, close, settle };
}

module.exports = { createClaudeSessions, detectModel, modelLabel, writeBrief, transcriptDir };
