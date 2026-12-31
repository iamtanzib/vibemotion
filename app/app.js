// VibeMotion — local review for motion graphics made with code.
import { DrawSurface, buildToolbar, toolHotkey } from './draw.js';
import { buildExport, fmtTime, renderSketch, sketchSize } from './export.js';
import { openPreview } from './live-media.js';
import { openCompare } from './compare.js';
import { openConnections, wireDictation, openSourceProject } from './connections.js';
import { createCaptionEditor } from './captions.js';
import { createColdOpenEditor } from './cold-open-editor.js';
import { renderLibrary, STAGES, folderHash, store, fetchLibrary, rail, openSearch } from './library.js';
import { groupPins } from './pins.js';
import { NOTES, DRAFT, snapshot, changesSince, applyChanges, readKept, keep, keptIds } from './kept-notes.js';
import { $, MOD, esc, icon, loader, toast, modal, menu, confirmBox, swap } from './ui.js';

const root = $('#root');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
const PHONE = matchMedia('(max-width: 560px)'); // the phone layout in style.css
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
const fmtEta = (ms) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${String(Math.floor(s / 60) % 60).padStart(2, '0')}m`; };

async function okJson(r) {
  if (!r.ok) { let m; try { m = (await r.json()).error; } catch { /* not json */ } throw new Error(m || `${r.status} ${r.statusText}`); }
  return r.json();
}
const api = (method, url, body, signal) => fetch(url, {
  method, signal, body: body === undefined ? undefined : JSON.stringify(body),
  headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
}).then(okJson);

function lightbox(src) {
  const m = modal(`<div class="m-body lightbox"><img src="${esc(src)}" alt=""></div><div class="m-foot"><div class="spacer"></div><button class="btn" data-close>Close</button></div>`);
  m.el.querySelector('[data-close]').onclick = m.close;
  const onKey = (e) => { if (e.key === 'Escape') { m.close(); document.removeEventListener('keydown', onKey, true); } };
  document.addEventListener('keydown', onKey, true);
}

// Shared upload transport for new projects and revisions.
function uploadVideo(file, url, onProgress = () => {}, place = []) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    if (place.length) xhr.setRequestHeader('X-Place', encodeURIComponent(JSON.stringify(place)));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100)); };
    xhr.onload = () => {
      try {
        const result = JSON.parse(xhr.responseText);
        if (xhr.status !== 200) throw new Error(result.error || 'Upload failed.');
        resolve(result);
      } catch (e) { reject(e); }
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check that the server is running.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(file);
  });
}
const isVideo = (file) => file && (file.type.startsWith('video/') || VIDEO_EXT.test(file.name));

function openStacking(source, target, onDone) {
  const m = modal(`<div class="m-head">Stack versions</div><div class="m-body upload-body">
    <p>Add <strong>${esc(source.name)}</strong> as V${target.versionCount + 1}${source.versionCount > 1 ? ' and up' : ''} of <strong>${esc(target.name)}</strong>?</p>
    <p class="muted">All ${source.versionCount} version${source.versionCount === 1 ? '' : 's'} and their reviews move into this project. The separate project card goes away. Exports and renders move with it.</p>
    <div class="form-error" role="alert"></div>
    </div><div class="m-foot"><button class="btn" data-cancel>Cancel</button><div class="spacer"></div><button class="btn primary" data-stack>Stack versions</button></div>`);
  m.el.querySelector('[data-cancel]').onclick = m.close;
  const button = m.el.querySelector('[data-stack]');
  button.onclick = async () => {
    button.disabled = true;
    try {
      await api('POST', `/api/projects/${target.id}/versions/import`, { projectIds: [source.id], order: 'append' });
      m.close(); toast('Versions stacked. All reviews preserved.'); onDone();
    } catch (e) { m.el.querySelector('.form-error').textContent = e.message; button.disabled = false; }
  };
}

const services = { api, esc, modal, toast };

// ---------------- Router ----------------
let cleanup = null, routeEpoch = 0, shown = null; // shown: { depth, projectId } of the page on screen
const thumbOf = (projectId) => {
  const el = root.querySelector(`.vcard[data-id="${CSS.escape(projectId || '')}"] .vthumb`), r = el?.getBoundingClientRect();
  return r && r.bottom > 0 && r.top < innerHeight ? el : null;
};
async function route() {
  const epoch = ++routeEpoch, id = location.hash.match(/^#\/p\/([a-z0-9-]+)/i)?.[1];
  document.body.classList.add('routing');
  let p = null;
  try {
    // Data first, then the page: the old screen stays until the new one can be drawn whole.
    [p] = await Promise.all([id && api('GET', `/api/projects/${id}`), store.loaded ? null : fetchLibrary(api).catch((e) => { if (id) throw e; })]);
  } catch (e) {
    if (epoch !== routeEpoch) return;
    document.body.classList.remove('routing'); toast(e.message, true);
    if (id && location.hash !== '#/') location.hash = '#/'; return;
  }
  if (epoch !== routeEpoch) return;
  const depth = p ? 9 : location.hash.split('/').filter((s) => s && s !== '#').length;
  const type = !shown ? 'first' : shown.depth === 9 && depth === 9 ? 'same' : depth === shown.depth ? 'same' : depth > shown.depth ? 'in' : 'out';
  const from = p && shown?.depth < 9 ? thumbOf(p.projectId) : null, back = !p && shown?.depth === 9 ? shown.projectId : null;
  if (from) from.style.viewTransitionName = 'stage'; // the thumbnail grows into the player
  let target = null;
  const draw = () => {
    if (epoch !== routeEpoch) { if (from) from.style.viewTransitionName = ''; return; }
    document.body.classList.remove('routing');
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    document.querySelectorAll('.modal-back').forEach((m) => m.remove());
    if (p) openReview(p); else cleanup = renderLibrary({ root, services, uploadVideo, isVideo, openStacking });
    shown = { depth, projectId: p?.projectId };
    if (back && (target = thumbOf(back))) target.style.viewTransitionName = 'stage';
  };
  if (type === 'first') { draw(); finishBoot(); return; }
  await swap(draw, type);
  if (target) target.style.viewTransitionName = '';
}
window.addEventListener('hashchange', route);

// Notes a closed page could not deliver. The open video delivers its own.
let sendingKept = false;
async function sendKept() {
  if (sendingKept) return; sendingKept = true;
  for (const id of keptIds()) {
    const open = () => location.hash.startsWith(`#/p/${id}`), kept = readKept(NOTES + id); if (open() || !kept) continue;
    try {
      const p = await api('GET', `/api/projects/${id}`); if (open()) continue;
      await api('PUT', `/api/projects/${id}`, { comments: applyChanges(p.comments || [], kept) });
      if (JSON.stringify(readKept(NOTES + id)) === JSON.stringify(kept)) keep(NOTES + id, null);
      toast(`Your notes for ${p.projectName} V${p.versionNumber} are now saved.`);
    } catch { /* still no connection: tried again when the app is next opened or shown */ }
  }
  sendingKept = false;
}
sendKept();
window.addEventListener('online', sendKept);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sendKept(); });

// The opening screen never holds back a page that is ready: it ends with its first sweep, or at once on a reload.
function finishBoot() {
  const boot = $('#boot'); if (!boot) return;
  try { sessionStorage.setItem('vm-booted', '1'); } catch { /* storage blocked */ }
  if (boot.classList.contains('quick')) { boot.remove(); return; }
  setTimeout(() => { boot.classList.add('done'); setTimeout(() => boot.remove(), 200); }, Math.max(0, 700 - performance.now()));
}

// ---------------- Review ----------------
function openReview(p) {
  const id = p.id;
  p.place ||= []; p.comments ||= [];
  let onComputer = snapshot(p.comments);
  const kept = readKept(NOTES + id), unfinished = readKept(DRAFT + id); if (kept) p.comments = applyChanges(p.comments, kept);
  document.title = `${p.projectName} · V${p.versionNumber} · Review`;
  const known = store.projects.find((x) => x.id === p.projectId); if (known) known.openedAt = Date.now();

  const newDraft = () => ({ f: null, fOut: null, tag: '', priority: '', kind: 'fix', shapes: [], sketch: null, refs: [] });
  const S = {
    p, fps: p.video.fps || 30, dur: 0, total: 1, vw: p.video.width || 1920, vh: p.video.height || 1080,
    uiTime: 0, lastMedia: 0, lastF: -1, playing: false, drawMode: false, activeId: null, filter: 'all',
    draft: newDraft(), editingId: null, dirty: false, saveT: null, uploading: 0, dead: false, scrubbing: false,
    sprite: null, trackW: 0, thumbCache: new Map(),
  };
  const fpsOpts = [...new Set([...FPS_OPTIONS, S.fps])].sort((a, b) => a - b);
  let capEditor = null; // Captions tab, created on first open

  const versionChips = p.versions.map((v) => `<button class="vchip ${v.number === p.versionNumber ? 'on' : ''}" data-version="${v.id}" title="${esc(v.name)} · ${new Date(v.createdAt).toLocaleString()}">V${v.number}${v.number === p.versions.length ? '<small>latest</small>' : ''}</button>`).join('');
  root.innerHTML = `
  <div class="review">${rail(p.place)}<div class="review-main">
    <header class="topbar">
      <button class="icon-btn" id="back" title="Back" aria-label="Back to folder">${icon('back', 18)}</button>
      <div class="crumbs"><span class="crumb-links">${p.place.length ? p.place.map((s, i) => `<a href="${folderHash(p.place.slice(0, i + 1))}">${esc(s)}</a>`).join(icon('fwd', 11)) : '<a href="#/">Library</a>'}</span><input class="pname" id="pname" value="${esc(p.projectName)}" spellcheck="false" title="Rename project" aria-label="Project name"></div>
      <nav class="versions" aria-label="Versions"><div class="vchips" id="versions">${versionChips}</div>
        ${p.versions.length > 1 ? `<button class="vlink" id="compareBtn" title="Compare two versions">${icon('compare', 15)}<span>Compare</span></button>` : ''}</nav>
      <div class="spacer"></div>
      <span class="live-state ${p.source ? 'on' : ''}" title="${p.source ? 'Plays from ' + esc(p.source.engine) + ' code. New code updates this version; a new one starts after you leave notes or render.' : 'A finished video file'}"><span class="dot"></span>${p.source ? 'Live code' : 'Video file'}</span>
      <span class="saved" id="saved">Saved</span>
      <select class="stage-select hidden" id="stageSelect" aria-label="Status">${Object.entries(STAGES).map(([k, v]) => `<option value="${k}" ${k === p.stage ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <details class="project-actions"><summary class="icon-btn" title="More" aria-label="More options">${icon('more', 18)}</summary><div class="project-menu">
        <button class="menu-item" id="historyBtn">${icon('history', 16)} Version history</button>
        ${p.source ? `<button class="menu-item" id="checkpointBtn">${icon('stack', 16)} Save code as new version</button>` : `<button class="menu-item" id="linkReviewSource">${icon('link', 16)} Link source folder</button><button class="menu-item" id="newVersionBtn">${icon('upload', 16)} Upload new version</button>`}
        <hr>
        <button class="menu-item" id="exportBtn">${icon('export', 16)} Export review for Claude</button>
        <button class="menu-item hidden" data-last-export></button>
        ${p.source ? `<button class="menu-item" id="contextBtn">${icon('copy', 16)} Copy revision context</button>` : ''}
        <button class="menu-item" data-reveal="video">${icon('folder', 16)} Show in folder</button>
        ${p.source ? `<button class="menu-item" data-reveal="code">${icon('code', 16)} Open this version's code</button>` : ''}
        <hr>
        <label class="menu-item fps">Frame rate <select id="fps">${fpsOpts.map((f) => `<option value="${f}" ${f === S.fps ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
      </div></details>
      ${p.source ? `<button class="btn" id="finalizeBtn">${icon('export', 16)}<span>Render video</span></button>` : ''}
      <input type="file" id="versionFile" accept="video/*,.mov,.mkv,.m4v" hidden>
    </header>
    <div class="banner warn hidden" id="previewWarnings" role="status"></div>
    <div class="review-body">
      <section class="viewer">
        <div class="stage" id="stage">
          <div class="frame" id="frame"><video id="video" preload="auto" playsinline disablepictureinpicture class="${p.source ? 'hidden' : ''}"></video>${p.source ? '<iframe id="sourcePreview" class="source-preview" sandbox="allow-scripts" title="Live composition preview" allow="autoplay"></iframe>' : ''}<canvas id="overlay"></canvas></div>
          <div class="flash" id="flash" aria-hidden="true"></div>
          <div class="drawbar hidden" id="drawbar"></div>
          <div class="stage-msg hidden" id="stageMsg"></div>
        </div>
        <div class="deck">
          <div class="transport">
            <button class="play" id="playBtn" title="Play / pause (Space)" aria-label="Play">${icon('play', 20, true)}</button>
            <div class="steps"><button class="sq" id="prevF" title="Previous frame (←)" aria-label="Previous frame">${icon('back', 14)}</button><button class="sq" id="nextF" title="Next frame (→)" aria-label="Next frame">${icon('fwd', 14)}</button></div>
            <div class="tc"><span id="tcNow">00:00.00</span><span class="dur">/ <span id="tcDur">00:00.00</span></span><span class="fr">frame <span id="frNow">0</span></span></div>
            <div class="spacer"></div>
            <div class="seg" id="rate" role="group" aria-label="Playback speed">${[0.5, 1, 2].map((r) => `<button data-rate="${r}" class="${r === 1 ? 'on' : ''}">${r}×</button>`).join('')}</div>
            <button class="icon-btn" id="loopBtn" title="Loop" aria-label="Loop">${icon('loop', 18)}</button>
            <div class="vol"><input type="range" id="vol" min="0" max="1" step="0.01" value="1" aria-label="Volume"><button class="icon-btn" id="muteBtn" title="Mute (M)" aria-label="Mute">${icon('vol', 18)}</button></div>
          </div>
          <div class="timeline" id="timeline">
            <div class="tl-marks" id="tlMarks"></div>
            <div class="tl-track" id="track">
              <div class="tl-ruler" id="tlRuler"></div>
              <div class="tl-rail"><div class="tl-prog" id="tlProg"></div></div>
              <div class="tl-range hidden" id="tlRange"></div>
              <div class="tl-head" id="tlHead"></div>
            </div>
            <div class="tl-hover hidden" id="tlHover"><div class="tl-thumb" id="tlThumb"></div><span id="tlHoverTime"></span></div>
          </div>
          <button id="notesBtn" aria-label="Show notes" aria-expanded="false">${icon('notes', 20)}<span></span></button>
        </div>
      </section>
      <aside class="panel" id="panel">
        <div class="panel-resizer" id="resizer" title="Drag to resize · double-click to reset"></div>
        <div class="panel-head">
          ${p.source ? '<div class="seg panel-tabs" id="panelTabs"><button data-tab="notes" class="on">Notes</button><button data-tab="captions">' + (p.source.engine === 'hyperframes' ? 'Edit' : 'Captions') + '</button></div>' : '<h2>Notes</h2>'}<span class="count" id="count"></span>
          <div class="spacer"></div>
          <div class="seg small" id="filters"><button data-f="all" class="on">All</button><button data-f="fix">Change</button><button data-f="keep">Keep</button></div>
        </div>
        <div class="status-card hidden" id="agentStrip" role="status"></div>
        <div class="list" id="list"></div>
        <div class="note-bar"><div class="composer" id="composer">
          <div class="editing hidden" id="editingBar"><span id="editingText"></span><button class="link" id="cancelEdit">Cancel</button></div>
          <div class="box">
            <div class="c-row">
              <button class="stamp" id="tcChip"></button>
              <button class="ghost-chip" id="inBtn" title="Start the note at this frame (I)">Set start</button>
              <button class="ghost-chip" id="outBtn" title="End the note at this frame (O)">Set end</button>
              <button class="icon-btn" id="closeNote" title="Close" aria-label="Close the note box">${icon('x', 18)}</button>
            </div>
            <div class="input-wrap">
              <textarea id="ctext" rows="2" placeholder="${p.source ? 'What should change here? Type or tap the mic…' : 'What do you think of this frame?'}"></textarea>
              <div class="live-words hidden" id="liveWords" aria-live="polite"></div>
            </div>
            <div class="attach" id="attach"></div>
            <div class="c-row tools">
              <button class="tool" id="drawBtn" title="Draw on this frame (D)" aria-label="Draw on frame">${icon('pen', 16)}</button>
              <button class="tool" id="sketchBtn" title="Sketch pad (S)" aria-label="Sketch pad">${icon('sketch', 16)}</button>
              <button class="tool" id="imgBtn" title="Attach image (or paste with ${MOD}+V)" aria-label="Attach image">${icon('image', 16)}</button>
              <button class="tool text" id="keepBtn" title="Mark as something to keep unchanged">${icon('check', 14)} Keep</button>
              <input type="file" id="imgInput" accept="image/*" multiple hidden>
              <div class="spacer"></div>
              <span class="mic-state" id="micState"></span>
              <button class="mic" id="dictateBtn" title="Dictate" aria-label="Start dictation">${icon('mic', 17)}</button>
              <button class="add" id="postBtn" title="Add note (Enter)">Add</button>
            </div>
          </div>
        </div>
        ${p.source ? `<div class="send-bar">
          <div class="send-row">
            <button class="send" id="sendBtn" disabled><span>Send to Claude</span>${icon('arrow', 16)}</button>
            <button class="btn export-notes" id="exportNotesBtn" title="Export notes: save all notes, drawings and frame images as a review folder (REVIEW.md + review.json)">${icon('export', 15)} <span>Export<i class="wide"> notes</i></span></button>
          </div>
          <button class="last-export hidden" data-last-export></button>
          <p class="send-hint" id="sendHint"></p>
        </div></div>` : `<div class="send-bar">
          <button class="send" id="exportNotesBtn" title="Export review: save all notes, drawings and frame images as a review folder (REVIEW.md + review.json)"><span>Export<i class="wide"> review for Claude</i></span>${icon('export', 16)}</button>
          <button class="last-export hidden" data-last-export></button>
          <p class="send-hint">Saves every note with its frame and marks to a folder. Paste the path into Claude.</p>
        </div></div>`}
      </aside>
    </div>
  </div></div>`;

  const video = p.source ? openPreview($('#sourcePreview'), id) : $('#video'), stage = $('#stage'), frame = $('#frame'), stageMsg = $('#stageMsg');
  const track = $('#track'), tlHead = $('#tlHead'), tlProg = $('#tlProg'), tlMarks = $('#tlMarks'), tlRange = $('#tlRange');
  const tlHover = $('#tlHover'), tlThumb = $('#tlThumb'), tlHoverTime = $('#tlHoverTime'), timeline = $('#timeline');
  const ctext = $('#ctext'), list = $('#list'), tcNow = $('#tcNow'), frNow = $('#frNow');
  const dictation = wireDictation($('#dictateBtn'), ctext, { toast, live: $('#liveWords'), state: $('#micState') });

  // ---------- frames & time ----------
  const frameOf = (t) => clamp(Math.floor(t * S.fps + 0.01), 0, S.total - 1);
  const timeOfFrame = (f) => Math.max(0, Math.min(S.dur - 0.0005, (f + 0.5) / S.fps));
  const curFrame = () => frameOf(S.uiTime);
  const fmtF = (f) => fmtTime(f / S.fps);

  // Seek coalescing: only one seek in flight; the newest target wins. Keeps scrubbing smooth.
  const seek = { busy: false, target: null, at: 0 };
  function requestSeek(t) {
    if (!S.dur) return;
    t = clamp(t, 0, S.dur);
    S.uiTime = t;
    if (p.source) { video.currentTime = t; updateTime(); return; }
    seek.target = t;
    if (seek.busy && performance.now() - seek.at > 1000) seek.busy = false; // watchdog
    if (!seek.busy) runSeek();
    updateTime();
  }
  function runSeek() {
    if (seek.target == null) return;
    const t = seek.target; seek.target = null;
    if (Math.abs(video.currentTime - t) < 1e-6) {
      if (seek.resume) { seek.resume = false; video.play().catch(() => {}); }
      updateTime(true); return;
    }
    seek.busy = true; seek.at = performance.now();
    video.currentTime = t;
  }
  video.addEventListener('seeked', () => {
    if (p.source) { if (!S.scrubbing) S.uiTime = video.currentTime; S.lastMedia = video.currentTime; updateTime(true); return; }
    seek.busy = false;
    if (seek.target != null) runSeek();
    else { if (seek.resume) { seek.resume = false; video.play().catch(() => {}); } if (video.paused) S.uiTime = video.currentTime; updateTime(true); }
  });
  const gotoFrame = (f) => requestSeek(timeOfFrame(clamp(Math.round(f), 0, S.total - 1)));

  function updateTime(force = false) {
    const r = S.dur ? clamp(S.uiTime / S.dur, 0, 1) : 0;
    // Transforms only: this runs on every frame of playback and must not cause a layout.
    tlHead.style.transform = `translateX(${r * S.trackW}px)`;
    tlProg.style.transform = `scaleX(${r})`;
    const f = curFrame();
    if (f !== S.lastF || force) {
      S.lastF = f;
      tcNow.textContent = fmtF(f);
      frNow.textContent = String(f);
      overlay.render();
      capEditor?.onFrame();
      if (S.draft.f == null && (force || !S.playing || f % 6 === 0)) renderChip(); // five times a second is enough while playing
    }
  }

  // Frame-accurate clock during playback.
  if ('requestVideoFrameCallback' in video) {
    const onVF = (now, md) => {
      if (S.dead) return;
      S.lastMedia = md.mediaTime; S.lastVF = performance.now();
      if (!video.paused && seek.target == null && !seek.busy) { S.uiTime = md.mediaTime; updateTime(); }
      video.requestVideoFrameCallback(onVF);
    };
    video.requestVideoFrameCallback(onVF);
  } else {
    const loop = () => { if (S.dead) return; if (!video.paused) { S.lastMedia = S.uiTime = video.currentTime; updateTime(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  // Fallback clock if frame callbacks stall (background tab, odd drivers).
  video.addEventListener('timeupdate', () => {
    if (!video.paused && !seek.busy && seek.target == null && performance.now() - (S.lastVF || 0) > 300) {
      S.lastMedia = S.uiTime = video.currentTime; updateTime();
    }
  });
  video.addEventListener('play', () => { S.playing = true; $('#playBtn').innerHTML = icon('pause', 20, true); $('#playBtn').setAttribute('aria-label', 'Pause'); overlay.render(); });
  video.addEventListener('pause', () => {
    S.playing = false; $('#playBtn').innerHTML = icon('play', 20, true); $('#playBtn').setAttribute('aria-label', 'Play');
    // Snap to the exact frame on screen so frame numbers and marks line up.
    if (!p.source && !S.scrubbing && seek.target == null && !seek.busy && S.dur) gotoFrame(frameOf(S.lastMedia || video.currentTime));
    else updateTime(true);
  });
  video.addEventListener('ended', () => { S.uiTime = S.dur; updateTime(true); });

  function togglePlay() {
    if (!S.dur) return;
    if (video.paused) {
      if (S.drawMode) setDrawMode(false);
      if (curFrame() >= S.total - 1) { gotoFrame(0); }
      video.play().catch((e) => { if (e.name !== 'AbortError') toast('Playback failed: ' + e.message, true); }); // AbortError: a scrub or pause cut the play request short, not a failure
    } else video.pause();
  }
  function step(n) { if (!video.paused) video.pause(); gotoFrame(curFrame() + n); }

  // ---------- layout ----------
  const overlay = new DrawSurface($('#overlay'), {
    getShapes: overlayShapes,
    setShapes: (s) => { S.draft.shapes = s; if (S.draft.f == null) S.draft.f = curFrame(); },
    onChange: () => { renderAttach(); renderChip(); },
  });
  const drawToolbar = buildToolbar($('#drawbar'), overlay, { onDone: () => setDrawMode(false) });

  function overlayShapes() {
    if (S.drawMode) return S.draft.shapes;
    if (S.playing || !S.dur) return [];
    const f = curFrame();
    if (S.draft.shapes.length && S.draft.f === f) return S.draft.shapes;
    const act = S.p.comments.find((c) => c.id === S.activeId);
    if (act && act.f === f && act.shapes?.length) return act.shapes;
    const c = S.p.comments.find((x) => x.f === f && x.shapes?.length && x.id !== S.editingId);
    return c ? c.shapes : [];
  }

  function layout() {
    const r = stage.getBoundingClientRect();
    // While drawing, reserve room for the toolbar so it never covers the frame.
    const pad = PHONE.matches ? 0 : 16, top = S.drawMode ? $('#drawbar').offsetHeight + 20 : pad;
    stage.style.paddingTop = (top - pad) + 'px';
    const aw = Math.max(50, r.width - pad * 2), ah = Math.max(50, r.height - top - pad);
    const ar = S.vw / S.vh || 16 / 9;
    stage.style.setProperty('--ar', ar.toFixed(4)); // phones size the stage to the clip's shape
    let w = aw, h = aw / ar;
    if (h > ah) { h = ah; w = ah * ar; }
    frame.style.width = Math.round(w) + 'px'; frame.style.height = Math.round(h) + 'px';
    overlay.resize(Math.round(w), Math.round(h));
    capEditor?.onLayout();
  }
  function renderRuler() {
    const w = track.clientWidth; if (!S.dur || !w) return;
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s / S.dur * w >= 64) || 1200, pct = (t) => t / S.dur * 100;
    let h = '';
    for (let i = 0; i * step / 5 < S.dur; i++) { const t = i * step / 5, major = i % 5 === 0; h += `<i class="${major ? 'major' : ''}" style="left:${pct(t)}%">${major && pct(t) < 97 ? (step < 1 ? t.toFixed(1) + 's' : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`) : ''}</i>`; }
    $('#tlRuler').innerHTML = h;
  }
  const ro = new ResizeObserver((entries) => { if (entries.some((e) => e.target === stage)) layout(); if (entries.some((e) => e.target === track)) { S.trackW = track.clientWidth; renderRuler(); renderMarks(); updateTime(); } });
  ro.observe(stage); ro.observe(track);

  // Resizable comments panel (width remembered per browser).
  const body = $('.review-body');
  const setPanelW = (w) => { body.style.setProperty('--panel-w', Math.round(clamp(w, 300, Math.max(320, window.innerWidth * 0.6))) + 'px'); };
  try { const w = parseFloat(localStorage.getItem('vr-panel-w')); if (w > 0) setPanelW(w); } catch { /* storage blocked */ }
  const resizer = $('#resizer');
  resizer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { resizer.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    resizer.classList.add('active');
    const move = (ev) => setPanelW(window.innerWidth - ev.clientX);
    const up = () => {
      resizer.classList.remove('active');
      resizer.removeEventListener('pointermove', move); resizer.removeEventListener('pointerup', up); resizer.removeEventListener('pointercancel', up);
      try { localStorage.setItem('vr-panel-w', String(parseFloat(body.style.getPropertyValue('--panel-w')) || 380)); } catch { /* ignore */ }
    };
    resizer.addEventListener('pointermove', move); resizer.addEventListener('pointerup', up); resizer.addEventListener('pointercancel', up);
  });
  resizer.addEventListener('dblclick', () => { body.style.removeProperty('--panel-w'); try { localStorage.removeItem('vr-panel-w'); } catch { /* ignore */ } });

  function showMsg(html) { if (html) stageMsg.innerHTML = html; stageMsg.classList.toggle('hidden', !html); } // keeps the old message while it fades

  // ---------- video load ----------
  function initVideo() {
    const v = S.p.video;
    if (p.source) { showMsg(loader('Building the live preview')); video.src = 'source'; return; }
    if (!v.playback) { showMsg('<div>Video has no playable file.</div>'); return; }
    if (v.warning) toast(v.warning, true);
    showMsg(loader('Loading video'));
    video.src = `/media/${id}/${v.playback}`;
    showSprite();
  }
  function showSprite() {
    const { sprite } = S.p.video; if (!sprite) return;
    const img = new Image();
    img.onload = () => { if (S.dead) return; S.sprite = { ...sprite, img, tw: img.naturalWidth / sprite.cols, th: img.naturalHeight / sprite.rows }; };
    img.src = `/media/${id}/${sprite.file}`;
  }
  video.addEventListener('preparing', ({ detail: { done, total } }) => showMsg(loader('Making small copies for your phone', `${done} of ${total}. Only the first time.`)));
  video.addEventListener('loading', ({ detail }) => showMsg(loader('Loading the video', `${detail}%`)));
  video.addEventListener('loadedmetadata', () => {
    if (p.source && video.fps) { S.fps = video.fps; syncFpsSelect(); S.p.video = { ...S.p.video, fps: video.fps, width: video.videoWidth, height: video.videoHeight, duration: video.duration }; api('PUT', `/api/projects/${id}`, { previewMetadata: S.p.video }).catch(() => {}); }
    S.dur = video.duration || S.p.video.duration || 0;
    const wasWide = S.vw > S.vh;
    S.vw = video.videoWidth || S.vw; S.vh = video.videoHeight || S.vh;
    if (S.vw > S.vh !== wasWide) showNotes(S.vw > S.vh);
    S.total = Math.max(1, Math.round(S.dur * S.fps));
    $('#tcDur').textContent = fmtTime(S.dur);
    layout(); renderRuler(); renderMarks(); renderList(); renderComposer();
    let restore = 0; try { restore = Number(sessionStorage.getItem('vm-preview-time-' + id) || 0); sessionStorage.removeItem('vm-preview-time-' + id); } catch {}
    if (!p.source || restore > 0) gotoFrame(frameOf(restore));
  });
  video.addEventListener('loadeddata', () => { showMsg(''); if (p.source) showSprite(); });
  video.addEventListener('error', () => {
    if (S.dead || !video.getAttribute('src')) return;
    if (p.source) { showMsg(`<div><b>Preview needs attention</b><br><span class="muted">${esc(video.errorMessage || 'The source project could not be loaded.')}</span></div>`); return; }
    showMsg(`<div><b>This video can't play in Chrome.</b><br><span class="muted">Re-render it as MP4 (H.264), or install FFmpeg so the app can convert it automatically.</span></div>`);
  });

  async function waitReady() {
    showMsg(loader('Preparing a smooth-scrub copy', 'One-time step. Usually a few seconds.'));
    while (!S.dead) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const q = await api('GET', `/api/projects/${id}`);
        if (S.dead) return;
        if (q.status === 'ready') { S.p.video = q.video; S.p.thumb = q.thumb; S.fps = S.p.video.fps || S.fps; syncFpsSelect(); initVideo(); return; }
      } catch { /* keep waiting */ }
    }
  }
  function syncFpsSelect() {
    const sel = $('#fps');
    if (![...sel.options].some((o) => +o.value === S.fps)) sel.insertAdjacentHTML('beforeend', `<option value="${S.fps}">${S.fps}</option>`);
    sel.value = String(S.fps);
  }
  if (p.status === 'processing') waitReady(); else initVideo();

  // ---------- saving ----------
  const lastExport = root.querySelectorAll('[data-last-export]'); // under the send button, and in the menu on phones
  function setSaved(t, warn = false) { if (S.dead) return; const el = $('#saved'); if (el) { el.textContent = t; el.classList.toggle('warn', warn); } }
  const keepNotes = () => keep(NOTES + id, changesSince(onComputer, S.p.comments));
  function save() { S.dirty = true; keepNotes(); lastExport.forEach((b) => b.classList.add('hidden')); setSaved('Saving…'); clearTimeout(S.saveT); S.saveT = setTimeout(flush, 350); }
  let saving = Promise.resolve();
  function flush() {
    clearTimeout(S.saveT);
    saving = saving.then(async () => {
      if (!S.dirty) return true;
      S.dirty = false; S.saving = true;
      const renamed = S.renamed, sent = snapshot(S.p.comments); S.renamed = false;
      try {
        await api('PUT', `/api/projects/${id}`, { comments: S.p.comments, projectName: renamed ? S.p.projectName : undefined, fps: S.fps }, AbortSignal.timeout(15000));
        onComputer = sent; keepNotes();
        if (S.offline) { S.offline = false; if (!S.dead) toast('Connected again. Your notes are saved.'); }
        if (!S.dirty) { setSaved('Saved'); loadLastExport(); }
        return true;
      } catch (e) {
        S.dirty = true; S.renamed ||= renamed; setSaved('Not saved, retrying…', true);
        if (!S.offline && !S.dead && PHONE.matches) toast(keepNotes() ? 'No connection. Your notes are kept on this phone and saved later.' : 'No connection. Keep this page open until your notes are saved.', true);
        S.offline = true;
        if (!S.dead) S.saveT = setTimeout(flush, 2000);
        return false;
      } finally { S.saving = false; }
    });
    return saving;
  }

  // ---------- comments ----------
  const sorted = () => [...S.p.comments].sort((a, b) => a.f - b.f || a.createdAt - b.createdAt);
  const cls = (c) => c.kind === 'keep' ? 'keep' : (c.priority || '');
  const draftDirty = () => !!(ctext.value.trim() || S.draft.shapes.length || S.draft.sketch || S.draft.refs.length);

  // The note being written, in case the phone closes the page.
  const keepDraft = () => { if (!S.dead) keep(DRAFT + id, draftDirty() ? { text: ctext.value, draft: S.draft, editingId: S.editingId } : null); };

  function sketchThumb(sk, key) {
    const k = key + JSON.stringify(sk).length + ':' + sk.shapes.length + sk.bg + sk.aspect;
    if (!S.thumbCache.has(k)) S.thumbCache.set(k, renderSketch(sk, 160).toDataURL('image/png'));
    return S.thumbCache.get(k);
  }

  function renderList() {
    const all = sorted();
    const nums = new Map(all.map((c, i) => [c.id, i + 1]));
    const f = S.filter;
    const vis = all.filter((c) => f === 'all' || (f === 'keep' ? c.kind === 'keep' : c.kind !== 'keep'));
    $('#count').textContent = $('#notesBtn span').textContent = all.length ? String(all.length) : '';
    renderSend();
    list.innerHTML = vis.length ? vis.map((c) => {
      const n = nums.get(c.id);
      const status = c.kind === 'keep' ? '<span class="state keep">Keep as is</span>' : c.sentAt ? `<span class="state sent">${icon('check', 12)} Sent</span>` : p.source ? '<span class="state new">Not sent yet</span>' : '';
      return `<article class="c-item ${c.id === S.activeId ? 'active' : ''} ${c.kind === 'keep' ? 'keep' : ''} ${c.id === S.freshId ? 'fresh' : ''}" data-id="${c.id}">
        <span class="num ${cls(c)}">${n}</span>
        <div class="bubble">
          <div class="c-top">
            <button class="c-time" data-act="seek" title="Go to frame ${c.f}">${fmtF(c.f)}${c.fOut != null ? ` → ${fmtF(c.fOut)}` : ''}</button>
            ${c.fOut == null ? `<span class="dim">· frame ${c.f}</span>` : ''}
            ${c.kind !== 'keep' && c.priority === 'must' ? '<span class="state must">Must fix</span>' : ''}
            <div class="c-actions">
              <button class="icon-btn" data-act="edit" title="Edit" aria-label="Edit note">${icon('edit', 13)}</button>
              <button class="icon-btn" data-act="del" title="Delete" aria-label="Delete note">${icon('trash', 13)}</button>
            </div>
            ${status}
          </div>
          ${c.text ? `<p class="c-text">${esc(c.text)}</p>` : ''}
          ${(c.shapes?.length || c.sketch || c.refs?.length) ? `<div class="c-media">
            ${c.shapes?.length ? `<span class="mark-chip">${icon('pen', 12)} ${c.shapes.length} mark${c.shapes.length === 1 ? '' : 's'} on frame</span>` : ''}
            ${c.sketch ? `<img class="media-thumb" data-act="sketch" src="${sketchThumb(c.sketch, c.id)}" title="Sketch" alt="sketch">` : ''}
            ${(c.refs || []).map((r) => `<img class="media-thumb" data-act="ref" data-src="/media/${id}/assets/${esc(r)}" src="/media/${id}/assets/${esc(r)}" alt="reference">`).join('')}
          </div>` : ''}
        </div>
      </article>`;
    }).join('') : `<div class="list-empty">${all.length ? 'Nothing in this filter.' : `<span class="empty-icon">${icon('pen', 22)}</span><strong>No notes yet</strong><p>Pause on a frame, then type, dictate or draw what should change.</p>${p.source ? '<small>Send all notes to Claude in one go. Only the code for those frames changes.</small>' : ''}`}</div>`;
  }

  function renderMarks() {
    if (!S.dur) return;
    const all = sorted();
    const nums = new Map(all.map((c, i) => [c.id, i + 1]));
    const pct = (c) => ((c.f + 0.5) / S.total) * 100;
    const range = (c) => c.fOut != null ? `<div class="tl-mark-range ${cls(c)}" style="left:${pct(c)}%;width:${((c.fOut - c.f) / S.total) * 100}%"></div>` : '';
    if (PHONE.matches) {
      tlMarks.innerHTML = all.filter((c) => c.id === S.activeId).map(range).join('') + groupPins(all.map(pct), track.clientWidth).map(({ x, from, to }) => {
        const notes = all.slice(from, to + 1), on = notes.find((c) => c.id === S.activeId), kind = notes.every((c) => c.kind === 'keep') ? 'keep' : notes.some((c) => cls(c) === 'must') ? 'must' : '';
        return `<button class="tl-mark ${kind} ${on ? 'active' : ''}" data-id="${(on || notes[0]).id}" data-ids="${notes.map((c) => c.id).join(' ')}" style="left:${x}px" aria-label="Note ${from + 1}${to > from ? ` to ${to + 1}` : ''}">${from + 1}${to > from ? `–${to + 1}` : ''}</button>`;
      }).join('');
    } else tlMarks.innerHTML = all.map((c) => {
      return `${range(c)}<div class="tl-mark ${cls(c)} ${c.id === S.activeId ? 'active' : ''}" data-id="${c.id}" style="left:${pct(c)}%" title="#${nums.get(c.id)} ${fmtF(c.f)} ${esc((c.text || '').slice(0, 60))}">${nums.get(c.id)}</div>`;
    }).join('');
    const d = S.draft;
    if (d.f != null && d.fOut != null) {
      tlRange.classList.remove('hidden');
      tlRange.style.left = ((d.f + 0.5) / S.total) * 100 + '%';
      tlRange.style.width = ((d.fOut - d.f) / S.total) * 100 + '%';
    } else tlRange.classList.add('hidden');
  }

  function select(c) {
    S.activeId = c.id;
    if (!video.paused) video.pause();
    gotoFrame(c.f);
    renderList(); renderMarks(); overlay.render();
  }

  list.addEventListener('click', (e) => {
    const item = e.target.closest('.c-item'); if (!item) return;
    const c = S.p.comments.find((x) => x.id === item.dataset.id); if (!c) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'edit') return startEdit(c);
    if (act === 'del') return removeComment(c);
    if (act === 'ref') { select(c); return lightbox(e.target.dataset.src); }
    if (act === 'sketch') { select(c); return lightbox(renderSketch(c.sketch, 1200).toDataURL('image/png')); }
    select(c);
  });
  tlMarks.addEventListener('click', (e) => {
    const m = e.target.closest('.tl-mark'); if (!m) return;
    const ids = (m.dataset.ids || m.dataset.id).split(' '), next = ids[(ids.indexOf(S.activeId) + 1) % ids.length]; // a pin for several notes steps through them
    const c = S.p.comments.find((x) => x.id === next);
    if (c) { showNotes(true); select(c); list.querySelector(`[data-id="${c.id}"]`)?.scrollIntoView(PHONE.matches ? { block: 'start' } : { block: 'nearest', behavior: 'smooth' }); }
  });
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    S.filter = b.dataset.f;
    $('#filters').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderList();
  });

  // Phones: the video has the screen; the notes are a panel that slides up under a smaller video (a tap or a swipe). Wide clips start with it open, they are small either way.
  function showNotes(on) {
    $('.review-main').classList.toggle('notes-open', on);
    $('#notesBtn').setAttribute('aria-expanded', on);
    if (on) list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }
  $('#notesBtn').onclick = () => showNotes(!$('.review-main').classList.contains('notes-open'));
  let swipe = null;
  root.querySelectorAll('.stage, .panel-head, .note-bar').forEach((el) => {
    el.addEventListener('touchstart', (e) => { swipe = PHONE.matches && e.touches.length === 1 && !S.drawMode && !$('.composing') && !(visualViewport?.scale > 1.01) ? e.touches[0] : null; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (!swipe) return;
      const t = e.changedTouches[0], dx = t.clientX - swipe.clientX, dy = t.clientY - swipe.clientY; swipe = null;
      if (Math.abs(dy) > 45 && Math.abs(dy) > Math.abs(dx) * 1.5 && !$('.cap-panel:not(.hidden)')) showNotes(dy < 0);
    });
  });

  function removeComment(c) {
    const n = sorted().findIndex((x) => x.id === c.id) + 1;
    S.p.comments = S.p.comments.filter((x) => x.id !== c.id);
    if (S.editingId === c.id) resetDraft();
    if (S.activeId === c.id) S.activeId = null;
    const redraw = () => { save(); renderList(); renderMarks(); overlay.render(); };
    redraw();
    toast(`Note ${n} deleted`, false, { label: 'Undo', run: () => { if (S.dead) { toast('This version was closed, so the note could not be put back.', true); return; } S.p.comments.push(c); redraw(); } });
  }

  const DISCARD = { action: 'Discard', danger: true };
  async function startEdit(c) {
    if (S.editingId !== c.id && draftDirty() && !await confirmBox('Discard the note you are writing?', DISCARD)) return;
    setDrawMode(false);
    S.editingId = c.id; S.activeId = c.id;
    S.draft = { f: c.f, fOut: c.fOut ?? null, tag: c.tag || '', priority: c.priority || '', kind: c.kind || 'fix',
      shapes: JSON.parse(JSON.stringify(c.shapes || [])), sketch: c.sketch ? JSON.parse(JSON.stringify(c.sketch)) : null, refs: [...(c.refs || [])] };
    ctext.value = c.text || '';
    overlay.undoStack = [];
    if (!video.paused) video.pause();
    gotoFrame(c.f);
    renderComposer(); renderList(); renderMarks();
    ctext.focus();
  }

  // Phones: the note box is one line until a note is being written. Then it has the screen together with the video and timeline.
  function setComposing(on) {
    $('.review-main').classList.toggle('composing', on);
    if (!PHONE.matches) return;
    ctext.placeholder = on ? 'What should change here?' : 'Add a note…';
    if (!on) ctext.blur();
  }
  // The frame a phone note was started on stays its frame while the playhead moves on to find the end.
  function pinOnPhone() { if (PHONE.matches && S.dur && S.draft.f == null) { S.draft.f = curFrame(); renderChip(); } }

  function resetDraft() {
    S.draft = newDraft(); S.editingId = null; ctext.value = '';
    overlay.undoStack = [];
    setDrawMode(false); setComposing(false);
    renderComposer(); renderMarks(); overlay.render();
  }

  async function post() {
    const d = S.draft;
    const text = ctext.value.trim();
    if (S.uploading) { toast('Wait for the image to finish uploading.'); return; }
    if (!text && !d.shapes.length && !d.sketch && !d.refs.length) { toast('Write a note, draw, or add a sketch first.'); ctext.focus(); return; }
    if (!S.dur) { toast('Video is not loaded yet.'); return; }
    const f = d.f ?? curFrame();
    const now = Date.now();
    const old = S.editingId && S.p.comments.find((x) => x.id === S.editingId);
    const c = {
      id: old ? old.id : uid(), f, fOut: d.fOut != null && d.fOut > f ? d.fOut : null, text,
      tag: d.tag || null, kind: d.kind, priority: d.kind === 'keep' ? null : (d.priority || null),
      shapes: d.shapes, sketch: d.sketch, refs: d.refs, createdAt: old ? old.createdAt : now, updatedAt: now,
    };
    if (old) S.p.comments = S.p.comments.map((x) => (x.id === old.id ? c : x));
    else S.p.comments.push(c);
    S.activeId = c.id; S.freshId = old ? null : c.id;
    resetDraft();
    save(); renderList(); S.freshId = null; renderMarks(); overlay.render();
    list.querySelector(`[data-id="${c.id}"]`)?.scrollIntoView({ block: PHONE.matches ? 'start' : 'nearest' });
    toast(old ? 'Note updated' : 'Note added');
    renderSend();
  }

  // ---------- send to Claude ----------
  const unsent = () => S.p.comments.filter((c) => c.kind !== 'keep' && !c.sentAt);
  let claudeModel = null;
  function renderSend() {
    const btn = $('#sendBtn'); if (!btn) return;
    const n = unsent().length;
    btn.disabled = !n || S.sending;
    btn.querySelector('span').innerHTML = S.sending ? 'Opening<i class="wide"> Claude</i>…' : n ? `Send ${n}<i class="wide"> new note${n === 1 ? '' : 's'} to Claude</i>` : 'Send to Claude';
    $('#sendHint').innerHTML = n
      ? `Opens a new Claude Code session in <b>${esc(p.source.sourceRoot.split(/[\\/]/).pop())}</b>${claudeModel ? ` · built with ${esc(claudeModel.label)}` : ''}`
      : 'Add notes on the frames you want changed, then send them together.';
  }
  async function sendToClaude() {
    const notes = unsent(); if (!notes.length || S.sending) return;
    if (draftDirty()) { toast('Add or clear the note you are writing first.'); ctext.focus(); return; }
    S.sending = true; renderSend();
    try {
      if (!await flush()) throw new Error('Notes could not be saved. Try again.');
      const result = await api('POST', `/api/projects/${id}/send-to-claude`, { commentIds: notes.map((c) => c.id) });
      const now = Date.now();
      notes.forEach((c) => { c.sentAt = now; });
      save(); renderList();
      S.sent = { sentAt: now, model: result.model }; renderLive();
      toast('Claude Code opened with your notes. Press Enter there to start.');
    } catch (e) { toast(e.message, true); }
    finally { S.sending = false; renderSend(); }
  }
  if ($('#sendBtn')) {
    $('#sendBtn').onclick = sendToClaude;
    api('GET', `/api/projects/${id}/claude-model`).then((r) => { claudeModel = r.model; renderSend(); }).catch(() => {});
  }

  // ---------- composer ----------
  function renderChip() {
    const d = S.draft, chip = $('#tcChip');
    if (!chip) return;
    const locked = d.f != null;
    const f = locked ? d.f : (S.dur ? curFrame() : 0);
    let t = fmtF(f);
    if (d.fOut != null) t = `${fmtF(f)} → ${fmtF(d.fOut)}`;
    chip.innerHTML = `<span>@ ${t}</span>${locked ? icon('x', 11) : ''}`;
    chip.classList.toggle('locked', locked);
    chip.title = locked ? 'Pinned time. Click to unpin and follow the playhead.' : 'Comment pins to the current frame. Click to pin now.';
  }

  function renderAttach() {
    const d = S.draft, el = $('#attach');
    const parts = [];
    if (d.shapes.length || d.sketch || d.refs.length || S.uploading) setComposing(true);
    if (d.shapes.length) parts.push(`<span class="att mark-chip" title="Click to edit drawing" data-a="draw">${icon('pen', 12)} ${d.shapes.length} mark${d.shapes.length === 1 ? '' : 's'} at ${fmtF(d.f ?? 0)}<button class="x" data-rm="shapes" title="Remove drawing" aria-label="Remove drawing">${icon('x', 10)}</button></span>`);
    if (d.sketch) parts.push(`<span class="att"><img class="media-thumb" data-a="sketch" src="${sketchThumb(d.sketch, 'draft')}" title="Click to edit sketch"><button class="x" data-rm="sketch" title="Remove sketch" aria-label="Remove sketch">${icon('x', 10)}</button></span>`);
    d.refs.forEach((r, i) => parts.push(`<span class="att"><img class="media-thumb" data-a="ref" data-src="/media/${id}/assets/${esc(r)}" src="/media/${id}/assets/${esc(r)}"><button class="x" data-rm="ref" data-i="${i}" title="Remove image" aria-label="Remove image">${icon('x', 10)}</button></span>`));
    if (S.uploading) parts.push('<span class="mark-chip">Uploading…</span>');
    el.innerHTML = parts.join('');
    keepDraft();
  }
  $('#attach').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    const d = S.draft;
    if (rm) {
      if (rm.dataset.rm === 'shapes') { overlay.snapshot(); d.shapes = []; overlay.render(); }
      if (rm.dataset.rm === 'sketch') d.sketch = null;
      if (rm.dataset.rm === 'ref') d.refs.splice(+rm.dataset.i, 1);
      renderAttach(); renderChip(); return;
    }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'draw') setDrawMode(true);
    if (a === 'sketch') editSketch();
    if (a === 'ref') lightbox(e.target.dataset.src);
  });

  function renderComposer() {
    const d = S.draft;
    $('#editingBar').classList.toggle('hidden', !S.editingId);
    if (S.editingId) $('#editingText').textContent = `Editing comment #${sorted().findIndex((x) => x.id === S.editingId) + 1}`;
    $('#postBtn').textContent = S.editingId ? 'Save' : 'Add';
    const kb = $('#keepBtn');
    kb.classList.toggle('keep-on', d.kind === 'keep');
    renderChip(); renderAttach();
  }

  $('#tcChip').onclick = () => {
    const d = S.draft;
    if (d.f == null) { d.f = curFrame(); }
    else if (d.fOut != null) d.fOut = null;
    else if (d.shapes.length) { toast('Drawing is tied to this frame. Remove it to unpin.'); }
    else d.f = null;
    renderChip(); renderMarks(); renderAttach();
  };
  function setIn() {
    if (!S.dur) return;
    const d = S.draft;
    const f = curFrame();
    if (d.shapes.length && d.f != null && d.f !== f) toast('Drawing moved to the new in point.');
    d.f = f;
    if (d.fOut != null && d.fOut <= f) d.fOut = null;
    renderChip(); renderMarks(); renderAttach(); overlay.render();
  }
  function setOut() {
    if (!S.dur) return;
    const d = S.draft, f = curFrame();
    if (d.f == null) { toast('Set the start first, then move to the end and set it.'); return; }
    if (f <= d.f) { toast('Move past the start first, then set the end.'); return; }
    d.fOut = f;
    renderChip(); renderMarks(); keepDraft();
  }
  $('#inBtn').onclick = setIn;
  $('#outBtn').onclick = setOut;
  $('#keepBtn').onclick = () => { S.draft.kind = S.draft.kind === 'keep' ? 'fix' : 'keep'; renderComposer(); };
  $('#postBtn').onclick = post;
  $('#cancelEdit').onclick = () => resetDraft();
  $('#closeNote').onclick = async () => { if (!draftDirty() || await confirmBox('Discard the note you are writing?', DISCARD)) resetDraft(); };
  ctext.addEventListener('focus', () => { if (!video.paused) video.pause(); setComposing(true); });
  ctext.addEventListener('input', () => { setComposing(true); if (ctext.value.trim()) pinOnPhone(); keepDraft(); });
  $('#dictateBtn').addEventListener('click', () => { if (!PHONE.matches) return; if (!video.paused) video.pause(); setComposing(true); pinOnPhone(); });
  // A tap on a button keeps the keyboard: the page would otherwise move under the finger and the tap would miss.
  for (const el of [$('#composer'), $('.transport')]) el.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  ctext.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); post(); }
    if (e.key === 'Escape') { e.preventDefault(); ctext.blur(); }
  });

  function setDrawMode(on) {
    if (on === S.drawMode) return;
    if (on) {
      if (!S.dur) { toast('Video is not loaded yet.'); return; }
      if (!video.paused) video.pause();
      if (S.draft.f == null) S.draft.f = curFrame();
      else if (curFrame() !== S.draft.f) gotoFrame(S.draft.f);
    }
    S.drawMode = on;
    overlay.setEnabled(on);
    $('#drawbar').classList.toggle('hidden', !on);
    frame.classList.toggle('drawing', on);
    $('#drawBtn').classList.toggle('on', on);
    $('.review-main').classList.toggle('drawing', on);
    if (PHONE.matches) { if (on) { setComposing(true); ctext.blur(); } else if (!draftDirty() && !S.editingId && S.draft.f != null) resetDraft(); } // nothing was drawn
    layout(); renderChip(); renderAttach();
  }
  $('#drawBtn').onclick = () => setDrawMode(!S.drawMode);

  // ---------- sketch pad ----------
  function editSketch() {
    openSketch(S.draft.sketch, S.vw / S.vh, (sk) => { S.draft.sketch = sk; renderAttach(); });
  }
  $('#sketchBtn').onclick = editSketch;

  // ---------- reference images ----------
  async function addRefs(files) {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return false;
    const d = S.draft;
    S.uploading++; renderAttach();
    try {
      for (const f of imgs) {
        if (f.size > 25 * 1024 * 1024) { toast(`${f.name || 'Image'} is over 25 MB, skipped.`, true); continue; }
        const r = await fetch(`/api/projects/${id}/assets`, { method: 'POST', body: f, headers: { 'Content-Type': f.type } });
        d.refs.push((await okJson(r)).name);
      }
    } catch (e) { toast('Image upload failed: ' + e.message, true); }
    finally { S.uploading--; if (!S.dead) renderAttach(); }
    return true;
  }
  $('#imgBtn').onclick = () => $('#imgInput').click();
  $('#imgInput').onchange = (e) => { addRefs(e.target.files); e.target.value = ''; };
  const onPaste = (e) => {
    if (document.querySelector('.modal-back')) return;
    const files = [...(e.clipboardData?.files || [])];
    if (files.some((f) => f.type.startsWith('image/'))) { e.preventDefault(); addRefs(files); toast('Image attached to your comment'); }
  };
  document.addEventListener('paste', onPaste);
  const panel = $('#panel');
  panel.addEventListener('dragover', (e) => { e.preventDefault(); });
  panel.addEventListener('drop', (e) => { e.preventDefault(); addRefs(e.dataTransfer.files); });
  const stopDrop = (e) => { e.preventDefault(); };
  window.addEventListener('dragover', stopDrop); window.addEventListener('drop', stopDrop);

  // ---------- transport ----------
  $('#playBtn').onclick = togglePlay;
  // Click for one frame, hold to keep going.
  for (const [button, n] of [[$('#prevF'), -1], [$('#nextF'), 1]]) {
    let wait = 0, repeat = 0;
    const stop = () => { clearTimeout(wait); clearInterval(repeat); };
    button.onpointerdown = (e) => { if (e.button !== 0) return; stop(); step(n); wait = setTimeout(() => { repeat = setInterval(() => (S.dead ? stop() : step(n)), 60); }, 350); };
    button.onpointerup = button.onpointerleave = button.onpointercancel = stop;
    button.onclick = (e) => { if (e.detail === 0) step(n); }; // keyboard and screen readers
  }
  $('#rate').onclick = (e) => {
    const b = e.target.closest('[data-rate]'); if (!b) return;
    video.playbackRate = +b.dataset.rate;
    $('#rate').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('#loopBtn').onclick = () => { video.loop = !video.loop; $('#loopBtn').classList.toggle('on', video.loop); };
  let vol = 1;
  try { vol = clamp(parseFloat(localStorage.getItem('vr-vol') ?? '1'), 0, 1); video.muted = localStorage.getItem('vr-muted') === '1'; } catch { /* storage blocked */ }
  if (Number.isNaN(vol)) vol = 1;
  video.volume = vol; $('#vol').value = vol;
  const syncMute = () => { $('#muteBtn').innerHTML = icon(video.muted || video.volume === 0 ? 'mute' : 'vol', 18); try { localStorage.setItem('vr-muted', video.muted ? '1' : '0'); localStorage.setItem('vr-vol', String(video.volume)); } catch { /* ignore */ } };
  $('#muteBtn').onclick = () => { video.muted = !video.muted; syncMute(); };
  $('#vol').oninput = (e) => { video.volume = +e.target.value; if (video.volume > 0) video.muted = false; syncMute(); };
  syncMute();
  // Click the picture to play or pause. Hold it to run at double speed.
  const flash = (html) => { const el = $('#flash'); el.innerHTML = html; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); };
  const openedAt = performance.now(); // the second click of a fast double click on a card lands here and is not for the player
  const onPicture = (e) => !S.drawMode && performance.now() - openedAt > 450 && (e.target === video || e.target === stage || e.target === frame);
  let fast = null;
  const endFast = () => { if (!fast) return; clearTimeout(fast.timer); if (fast.on) { video.playbackRate = fast.rate; if (fast.paused) video.pause(); stage.classList.remove('fast'); } const was = fast.on; fast = null; return was; };
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !onPicture(e) || !S.dur) return;
    fast = { on: false, rate: video.playbackRate, paused: video.paused };
    fast.timer = setTimeout(() => { fast.on = true; stage.classList.add('fast'); video.playbackRate = 2; if (video.paused) video.play().catch(() => {}); }, 350);
  });
  let heldFast = false;
  const releaseFast = () => { heldFast = !!endFast(); };
  window.addEventListener('pointerup', releaseFast); window.addEventListener('pointercancel', releaseFast);
  stage.addEventListener('click', (e) => { if (heldFast) { heldFast = false; return; } if (onPicture(e)) { flash(icon(video.paused ? 'play' : 'pause', 30, true)); togglePlay(); } });

  // ---------- timeline scrubbing ----------
  let scrubRect = null, pointerFrame = 0, pointerEvent = null;
  const ratioOf = (e) => { const r = scrubRect || track.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const scrubTo = (e) => gotoFrame(Math.floor(ratioOf(e) * S.total));
  let wasPlaying = false;
  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !S.dur) return;
    e.preventDefault();
    try { track.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    S.scrubbing = true; scrubRect = track.getBoundingClientRect();
    if (p.source) video.scrubbing = true;
    wasPlaying = !video.paused;
    if (wasPlaying) video.pause();
    if (S.drawMode) setDrawMode(false);
    scrubTo(e);
  });
  track.addEventListener('pointermove', (e) => {
    if (S.scrubbing && !(e.buttons & 1)) endScrub(e); // the release was missed: without this the playhead sticks to the pointer and the sound stays off
    pointerEvent = e;
    if (!pointerFrame) pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0; if (S.dead || !pointerEvent) return;
      hoverAt(pointerEvent); if (S.scrubbing) scrubTo(pointerEvent);
    });
  });
  const endScrub = (e) => {
    if (!S.scrubbing) return;
    cancelAnimationFrame(pointerFrame); pointerFrame = 0; pointerEvent = null;
    if (e.type === 'pointerup') scrubTo(e);
    S.scrubbing = false; scrubRect = null;
    if (p.source) video.scrubbing = false;
    if (wasPlaying) {
      if (!p.source && (seek.busy || seek.target != null)) seek.resume = true;
      else video.play().catch(() => {});
    }
    const r = track.getBoundingClientRect();
    if (e.clientY < r.top - 4 || e.clientY > r.bottom + 4) tlHover.classList.add('hidden');
  };
  track.addEventListener('pointerup', endScrub);
  track.addEventListener('pointercancel', endScrub);
  track.addEventListener('lostpointercapture', endScrub);
  track.addEventListener('pointerleave', () => { if (!S.scrubbing) tlHover.classList.add('hidden'); });

  function hoverAt(e) {
    if (!S.dur) return;
    const r = ratioOf(e), f = Math.floor(r * S.total);
    tlHoverTime.textContent = `${fmtF(Math.min(f, S.total - 1))} · F${Math.min(f, S.total - 1)}`;
    const sp = S.sprite;
    if (sp) {
      const s = 160 / Math.max(sp.tw, sp.th);
      const idx = Math.min(sp.count - 1, Math.floor(r * sp.count));
      const col = idx % sp.cols, row = Math.floor(idx / sp.cols);
      Object.assign(tlThumb.style, {
        width: sp.tw * s + 'px', height: sp.th * s + 'px', backgroundImage: `url('${sp.img.src}')`,
        backgroundSize: `${sp.img.naturalWidth * s}px ${sp.img.naturalHeight * s}px`,
        backgroundPosition: `-${col * sp.tw * s}px -${row * sp.th * s}px`, display: 'block',
      });
    } else tlThumb.style.display = 'none';
    tlHover.classList.remove('hidden');
    const tr = timeline.getBoundingClientRect();
    const w = tlHover.offsetWidth;
    tlHover.style.left = clamp(e.clientX - tr.left, w / 2 + 2, tr.width - w / 2 - 2) + 'px';
  }

  // ---------- header ----------
  $('#back').onclick = () => navigate(p.place.length ? folderHash(p.place) : '#/');
  const follow = (e) => { const a = e.target.closest('a'); if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); navigate(a.getAttribute('href')); } };
  $('.crumb-links').onclick = follow; $('.rail').onclick = follow;
  const search = () => openSearch(navigate, [{ label: 'Compare versions', icon: 'compare', run: () => $('#compareBtn')?.click() }, { label: 'Keyboard shortcuts', icon: 'help', run: showHelp }, { label: 'Settings', icon: 'gear', run: () => $('#settingsBtn').click() }].filter((a) => a.icon !== 'compare' || p.versions.length > 1));
  $('#searchBtn').onclick = search;
  $('#stageSelect').classList.toggle('hidden', !store.library.organized);
  $('#stageSelect').onchange = async (e) => { try { await api('POST', `/api/projects/${id}/organize`, { stage: e.target.value }); p.stage = e.target.value; if (known) known.stage = p.stage; toast('Status saved'); } catch (err) { e.target.value = p.stage; toast(err.message, true); } };
  root.querySelectorAll('[data-reveal]').forEach((b) => { b.onclick = async () => { if (b.dataset.reveal === 'code') toast('Preparing the code folder…'); try { await api('POST', `/api/projects/${id}/reveal`, { what: b.dataset.reveal }); } catch (err) { toast(err.message, true); } }; });
  api('POST', `/api/projects/${id}/opened`, {}).catch(() => {});
  $('#pname').onchange = (e) => {
    const v = e.target.value.trim();
    if (!v) { e.target.value = S.p.projectName; return; }
    S.p.projectName = v; S.renamed = true; document.title = `${v} · V${p.versionNumber} · Review`; save();
  };
  $('#pname').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
  async function canLeave() {
    if (S.versionUploading || S.uploading) { toast('Wait for the upload to finish.'); return false; }
    if (draftDirty() && !await confirmBox('Discard the note you are writing?', { ...DISCARD, text: 'It has not been added yet.' })) return false;
    keep(DRAFT + id, null);
    if (capEditor?.dirty() && !S.capSaved && !await confirmBox('Discard your caption changes?', { ...DISCARD, text: 'They have not been saved as a version.' })) return false;
    if (!await flush()) { toast('Your review could not be saved. Try again before switching versions.', true); return false; }
    if (capEditor?.dirty() && !S.capSaved) capEditor.discard?.();
    return !S.dead;
  }
  async function navigate(hash) { if (await canLeave()) location.hash = hash; }
  $('#versions').onclick = async (e) => {
    const b = e.target.closest('[data-version]'); if (!b || b.dataset.version === id) return;
    if (await canLeave()) location.hash = `#/p/${b.dataset.version}`;
  };
  { const strip = $('#versions'), on = strip.querySelector('.on'); if (on) strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2; }
  $('#historyBtn').onclick = () => {
    const m = modal(`<div class="m-head">Version history <div class="spacer"></div><span class="muted">${p.versions.length} versions</span></div>
      <div class="m-body history-body"><p class="muted">${esc(S.p.projectName)} · Each version keeps its own feedback.</p>
      <div class="history-list">${[...p.versions].reverse().map((v) => `<button class="history-item ${v.id === id ? 'current' : ''}" data-version="${v.id}"><span class="version-pill">V${v.number}</span><span class="history-detail"><strong>${esc(v.name)}</strong><small>${new Date(v.createdAt).toLocaleString()} · ${v.id === id ? S.p.comments.length : v.comments} comment${(v.id === id ? S.p.comments.length : v.comments) === 1 ? '' : 's'}${v.status === 'processing' ? ' · Preparing…' : ''}</small></span><span class="history-state">${v.id === id ? 'Viewing' : v.number === p.versions.length ? 'Latest' : 'Open'}</span></button>`).join('')}</div>
      ${p.earlierSaves?.length ? `<details class="history-saves"><summary>${p.earlierSaves.length} earlier automatic save${p.earlierSaves.length === 1 ? '' : 's'} of V${p.versionNumber}</summary><div class="history-list">${[...p.earlierSaves].reverse().map((v) => `<button class="history-item" data-version="${v.id}"><span class="history-detail"><strong>${new Date(v.createdAt).toLocaleString()}</strong></span><span class="history-state">Open</span></button>`).join('')}</div></details>` : ''}
      </div><div class="m-foot"><button class="btn" data-close>Close</button><div class="spacer"></div><button class="btn primary" data-new>${icon('plus', 15)} New version</button></div>`);
    m.el.querySelector('[data-close]').onclick = m.close;
    m.el.querySelector('[data-new]').onclick = () => { m.close(); $('#versionFile').click(); };
    m.el.querySelectorAll('[data-version]').forEach((button) => { button.onclick = async () => { if (button.dataset.version !== id && await canLeave()) { m.close(); location.hash = `#/p/${button.dataset.version}`; } }; });
  };
  if ($('#newVersionBtn')) $('#newVersionBtn').onclick = () => $('#versionFile').click();
  $('#versionFile').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    if (!isVideo(file)) { toast('Choose a video file.', true); return; }
    if (!await canLeave()) return;
    const button = $('#newVersionBtn');
    S.versionUploading = true; button.disabled = true;
    video.pause();
    const progress = modal(`<div class="m-head">Uploading new version</div><div class="m-body upload-body"><div class="upload-filename">${esc(file.name)}</div>${loader()}<p class="muted" role="status" data-progress>Uploading…</p></div>`, 'uploading-modal');
    try {
      const version = await uploadVideo(file, `/api/projects/${id}/versions`, (percent) => {
        const text = percent === 100 ? 'Preparing version…' : `Uploading ${percent}%`;
        button.textContent = text; progress.el.querySelector('[data-progress]').textContent = text;
      });
      if (!S.dead) location.hash = `#/p/${version.id}`;
    } catch (err) { if (!S.dead) toast(err.message, true); }
    finally { progress.close(); S.versionUploading = false; button.disabled = false; button.textContent = 'Upload new version'; }
  };
  $('#fps').onchange = (e) => {
    const nf = +e.target.value, of = S.fps;
    if (!(nf > 0) || nf === of) return;
    const conv = (f) => (f == null ? f : Math.round((f * nf) / of));
    S.p.comments.forEach((c) => { c.f = conv(c.f); c.fOut = conv(c.fOut); });
    S.draft.f = conv(S.draft.f); S.draft.fOut = conv(S.draft.fOut);
    const t = S.uiTime;
    S.fps = nf; S.total = Math.max(1, Math.round(S.dur * nf));
    save(); renderList(); renderMarks(); renderComposer();
    if (S.dur) gotoFrame(Math.floor(t * nf + 0.01));
    toast(`Frame rate set to ${nf} fps`);
  };
  const compare = (otherId) => { video.pause(); openCompare({ ...S.p, place: p.place }, id, { ...services, go: navigate }, otherId).catch((e) => toast(e.message, true)); };
  const showFolder = (versionId) => api('POST', `/api/projects/${versionId}/reveal`, { what: 'video' }).catch((e) => toast(e.message, true));
  const writeNote = (f) => { if (p.source) setTab('notes'); gotoFrame(f); S.draft.f = f; renderChip(); renderAttach(); ctext.focus(); };

  // Right-click: a version, a note, the timeline, or the video itself.
  const onContext = (e) => {
    const at = { x: e.clientX, y: e.clientY }, chip = e.target.closest('[data-version]'), mark = e.target.closest('.c-item, .tl-mark'), v = chip && p.versions.find((x) => x.id === chip.dataset.version);
    if (v) return menu(at, [
      ...(v.id === id ? [] : [{ label: 'Open', icon: 'play', run: () => navigate(`#/p/${v.id}`) }, { label: `Compare with V${p.versionNumber}`, icon: 'compare', run: () => compare(v.id) }]),
      { label: 'Show in folder', icon: 'folder', run: () => showFolder(v.id) }], { title: `V${v.number} · ${v.name}`, mark: chip });
    const c = mark && S.p.comments.find((x) => x.id === mark.dataset.id);
    if (c) return menu(at, [
      { label: 'Go to this frame', icon: 'play', run: () => select(c) }, { label: 'Edit note', icon: 'edit', run: () => startEdit(c) }, '-',
      { label: 'Delete note', icon: 'trash', danger: true, run: () => removeComment(c) }], { title: fmtF(c.f), mark });
    const f = e.target.closest('#track') && S.dur ? Math.min(S.total - 1, Math.floor(ratioOf(e) * S.total)) : curFrame(), onTrack = f !== curFrame();
    menu(at, [
      onTrack ? { label: 'Go to this frame', icon: 'play', run: () => gotoFrame(f) } : { label: video.paused ? 'Play' : 'Pause', icon: video.paused ? 'play' : 'pause', key: 'Space', run: togglePlay },
      { label: 'Add a note here', icon: 'pen', run: () => writeNote(f) },
      ...(onTrack ? [] : [{ label: 'Draw on this frame', icon: 'sketch', key: 'D', run: () => { if (p.source) setTab('notes'); setDrawMode(true); } }]), '-',
      ...(p.versions.length > 1 ? [{ label: 'Compare versions', icon: 'compare', run: () => compare() }] : []),
      { label: 'Version history', icon: 'history', run: () => $('#historyBtn').click() },
      { label: 'Show in folder', icon: 'folder', run: () => showFolder(id) }], { title: onTrack ? fmtF(f) : S.p.projectName });
  };
  root.addEventListener('contextmenu', onContext);
  $('#helpBtn').onclick = showHelp;
  $('#exportBtn').onclick = doExport;
  $('#exportNotesBtn').onclick = doExport;
  if ($('#contextBtn')) $('#contextBtn').onclick = copyContext;
  if ($('#compareBtn')) $('#compareBtn').onclick = () => compare();
  $('#settingsBtn').onclick = () => openConnections(services).catch((e) => toast(e.message, true));
  const actions = $('.project-actions');
  const closeActions = (e) => { if (!actions.contains(e.target)) actions.open = false; };
  document.addEventListener('pointerdown', closeActions);
  actions.addEventListener('click', (e) => { if (e.target.closest('button')) actions.open = false; });
  actions.addEventListener('keydown', (e) => { if (e.key === 'Escape') { actions.open = false; actions.querySelector('summary').focus(); e.stopPropagation(); } });
  if ($('#linkReviewSource')) $('#linkReviewSource').onclick = () => openSourceProject(services, p.projectId);
  if ($('#checkpointBtn')) $('#checkpointBtn').onclick = async () => { if (!await canLeave()) return; try { const next = await api('POST', `/api/projects/${id}/checkpoint`, { name: 'Saved version' }); if (next.id !== id) location.hash = `#/p/${next.id}`; else if (next.versionNumber !== p.versionNumber) route(); else toast(`V${p.versionNumber} already has the latest code.`); } catch (e) { toast(e.message, true); } };
  if ($('#finalizeBtn')) $('#finalizeBtn').onclick = async () => {
    if (!await canLeave() || !await confirmBox(`Render V${p.versionNumber} to a video file?`, { text: 'This saved version is encoded on this computer. You can keep working while it runs.', action: 'Render video' })) return;
    try { await api('POST', `/api/projects/${id}/finalize`, { render: true }); refreshJobs(); } catch (e) { toast(e.message, true); }
  };

  let jobTimer;
  function renderLive(job) {
    const strip = $('#agentStrip'); if (!strip) return;
    let html = '', kind = '';
    const card = (ic, title, text, actions = '') => `<span class="sc-icon">${icon(ic, 14)}</span><div class="sc-text"><strong>${title}</strong> ${text}${actions ? `<div class="sc-actions">${actions}</div>` : ''}</div>`;
    if (job && job.type === 'render') {
      kind = job.status === 'failed' ? 'err' : job.status === 'completed' ? 'ok' : 'busy';
      const active = ['queued', 'running'].includes(job.status);
      const pct = Math.round((job.progress || 0) * 100);
      const eta = job.etaMs > 0 ? ` · ${fmtEta(job.etaMs)} left` : '';
      // Many updates a second: move the bar in place so the Cancel button stays clickable.
      const meterEl = strip.querySelector(`.render-meter[data-job="${job.id}"]`);
      if (active && meterEl && strip.dataset.status === job.status) {
        meterEl.firstElementChild.style.width = pct + '%'; meterEl.setAttribute('aria-valuenow', String(pct));
        strip.querySelector('.render-line').innerHTML = `<b>${pct}%</b> · ${esc(job.stage || 'Starting')}${eta}`;
        strip.querySelector('.render-note').textContent = job.message || 'Only this version is encoded.';
        return;
      }
      strip.dataset.status = job.status;
      const meter = active ? `<div class="render-meter" data-job="${job.id}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div style="width:${pct}%"></div></div>
        <div class="render-line"><b>${pct}%</b> · ${esc(job.status === 'queued' ? 'Waiting to start' : job.stage || 'Starting')}${eta}</div>` : '';
      html = card(job.status === 'completed' ? 'check' : 'export', job.status === 'completed' ? 'Video rendered.' : job.status === 'failed' ? 'Render failed.' : 'Rendering video…', meter + `<span class="render-note">${esc(job.message || (job.status === 'completed' ? '' : 'Only this version is encoded.'))}</span>`,
        `${job.output ? `<a class="btn sm primary" href="${job.output}" download>Download</a>` : ''}${['failed', 'interrupted'].includes(job.status) ? `<button class="btn sm" data-retry="${job.id}">Retry</button>` : ''}${['queued', 'running'].includes(job.status) ? `<button class="btn sm" data-cancel-job="${job.id}">Cancel</button>` : ''}`);
    } else if (S.newer) {
      kind = 'ok';
      const same = S.newer.number === p.versionNumber;
      html = card('check', same ? `V${S.newer.number} has newer code.` : `V${S.newer.number} is ready.`, same ? '' : 'The code changed since this version.', `<button class="btn sm primary" data-result="${S.newer.id}">${same ? 'Open the latest code' : `Open V${S.newer.number}`}</button>`);
    } else if (S.sent && Date.now() - S.sent.sentAt < 60 * 60 * 1000) {
      kind = 'busy';
      html = card('loop', 'Claude is on it.', `Your notes are in a new Claude Code session${S.sent.model ? ` (${esc(S.sent.model.label)})` : ''}. Press Enter there to start; the new version opens here by itself.`, '<button class="btn sm" data-dismiss>Hide</button>');
    }
    strip.className = `status-card ${kind}`;
    strip.classList.toggle('hidden', !html);
    strip.innerHTML = html;
    strip.querySelector('[data-result]')?.addEventListener('click', (e) => navigate(`#/p/${e.target.closest('[data-result]').dataset.result}`));
    strip.querySelector('[data-dismiss]')?.addEventListener('click', () => { S.sent = null; renderLive(); });
    strip.querySelector('[data-retry]')?.addEventListener('click', async (e) => { try { await api('POST', `/api/jobs/${e.target.dataset.retry}/retry`, {}); refreshJobs(); } catch (err) { toast(err.message, true); } });
    strip.querySelector('[data-cancel-job]')?.addEventListener('click', async (e) => { try { await api('POST', `/api/jobs/${e.target.dataset.cancelJob}/cancel`, {}); refreshJobs(); } catch (err) { toast(err.message, true); } });
  }
  // Live render progress: the server pushes every renderer update; polling below remains the fallback.
  let jobEvents = null, liveRender = null;
  function listenJobs() {
    if (!p.source || S.dead || jobEvents) return;
    jobEvents = new EventSource(`/api/projects/${id}/events`);
    jobEvents.addEventListener('job', (e) => {
      if (S.dead) return;
      const job = JSON.parse(e.data);
      if (job.type !== 'render' || job.baseVersionId !== id) return;
      const finished = liveRender && ['queued', 'running'].includes(liveRender.status) && !['queued', 'running'].includes(job.status);
      liveRender = job; renderLive(job);
      if (finished) refreshJobs();
    });
  }
  async function refreshJobs() {
    clearTimeout(jobTimer); if (S.dead || !p.source || document.hidden) return; // a tab in the background checks again when it is shown
    try {
      const [jobs, warnings, live] = await Promise.all([api('GET', `/api/projects/${id}/revisions`), api('GET', `/api/projects/${id}/preview-warnings`), api('GET', `/api/projects/${id}/live`)]); if (S.dead) return;
      const warning = $('#previewWarnings'); warning.classList.toggle('hidden', !warnings.missing.length); warning.textContent = warnings.missing.length ? 'Missing source asset: ' + warnings.missing.join(', ') + '. A placeholder is shown. Restore the file and the preview updates.' : '';
      const finalizeButton = $('#finalizeBtn'); if (finalizeButton) { finalizeButton.disabled = !!warnings.missing.length; finalizeButton.title = warnings.missing.length ? 'Restore missing source assets before rendering.' : 'Render this version to a video file.'; }
      if (live.sent && live.sent.baseVersionId === id && !S.sent && Date.now() - live.sent.sentAt < 60 * 60 * 1000) S.sent = { sentAt: live.sent.sentAt, model: live.sent.model };
      if (live.latestVersionId !== id && S.p.versions.at(-1).id === id) {
        // A newer version appeared while viewing the latest one: follow it unless the user is mid-note.
        const fresh = await api('GET', `/api/projects/${live.latestVersionId}`); if (S.dead) return;
        if (!draftDirty() && !S.editingId && !S.dirty && !S.saving && !S.uploading && !S.drawMode) {
          try { sessionStorage.setItem('vm-preview-time-' + fresh.id, String(S.uiTime)); } catch {}
          toast(fresh.versionNumber === p.versionNumber ? `V${fresh.versionNumber} updated to the latest code.` : `Code changed — opened V${fresh.versionNumber}.`);
          video.pause(); location.hash = `#/p/${fresh.id}`; return;
        }
        S.newer = { id: fresh.id, number: fresh.versionNumber, name: fresh.name };
      }
      let render = jobs.find((j) => j.type === 'render' && j.baseVersionId === id);
      // A pushed update can be newer than this poll; never move the bar backwards.
      if (render && liveRender && liveRender.id === render.id && (liveRender.updatedAt || 0) > (render.updatedAt || 0)) render = liveRender;
      renderLive(render && (['queued', 'running', 'failed'].includes(render.status) || render.output) ? render : null);
    } catch (e) { if (!S.dead) console.warn(e); }
    if (!S.dead) jobTimer = setTimeout(refreshJobs, 2000);
  }
  // The browser allows six connections per address, shared by all tabs: background tabs give theirs back, or notes cannot save.
  const onVisible = () => { if (document.hidden) { jobEvents?.close(); jobEvents = null; } else { refreshJobs(); listenJobs(); } };
  if (p.source) { onVisible(); document.addEventListener('visibilitychange', onVisible); }

  // ---------- export ----------
  async function copyContext() {
    if (!await flush()) { toast('Save your revision notes first.', true); return; }
    try { const packet = await api('GET', `/api/projects/${id}/context`); const text = JSON.stringify(packet, null, 2); const m = modal(`<div class="m-head">Targeted revision context</div><div class="m-body connections-body"><p class="muted">Frame/range notes and source locations, with no video export.</p><pre class="context-packet">${esc(text)}</pre></div><div class="m-foot"><button class="btn" data-close>Close</button><div class="spacer"></div><button class="btn primary" data-copy>Copy context</button></div>`); m.el.querySelector('[data-close]').onclick = m.close; m.el.querySelector('[data-copy]').onclick = () => navigator.clipboard.writeText(text).then(() => toast('Revision context copied.')).catch((e) => toast(e.message, true)); } catch (e) { toast(e.message, true); }
  }

  const exportMessage = (dir) => `Review ready: ${dir}/REVIEW.md`;
  // Notes unchanged since the last export: offer the same message again instead of a second export.
  async function loadLastExport() {
    const { last } = await api('GET', `/api/projects/${id}/last-export`).catch(() => ({}));
    if (S.dead) return;
    lastExport.forEach((button) => {
      button.classList.toggle('hidden', !last || S.dirty);
      if (!last) return;
      button.innerHTML = `${icon('copy', 14)} Copy last export <small>${esc(new Date(last.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</small>`;
      button.title = 'No notes changed since this export. Copies the same message again.';
      button.onclick = async () => { try { await navigator.clipboard.writeText(exportMessage(last.dir)); toast('Copied. Paste it into Claude.'); } catch { toast('Copy failed. Click the page, then try again.', true); } };
    });
  }
  loadLastExport();

  // Reserves the clipboard while the tap still counts: browsers refuse it by the time a long export has finished.
  function copyLater(text) {
    try { return navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]).then(() => true, () => false); } catch { return Promise.resolve(false); }
  }

  async function doExport() {
    if (!S.dur) { toast('Video is not loaded yet.'); return; }
    if (draftDirty() && !await confirmBox('Export without the note you are writing?', { text: 'It has not been added, so it will not be in the export.', action: 'Export' })) return;
    if (!S.p.comments.length && !await confirmBox('Export without any notes?', { action: 'Export' })) return;
    const message = Promise.withResolvers(), copied = copyLater(message.promise); message.promise.catch(() => {});
    setDrawMode(false);
    if (!await flush()) { message.reject(); toast('Save failed. Try exporting again after your review is saved.', true); return; }
    const m = modal(`<div class="m-head">Exporting review</div><div class="m-body" style="width:440px;max-width:90vw">${loader()}<div id="expText" style="text-align:center" class="muted">Preparing…</div></div>`);
    try {
      // Code projects have no video file: the server captures the few frames that carry drawings.
      const grabFrame = p.source ? async (f) => {
        const r = await fetch(`/api/projects/${id}/frame?f=${f}`);
        if (!r.ok) { let m; try { m = (await r.json()).error; } catch { /* not json */ } throw new Error(m || 'Frame capture failed.'); }
        return createImageBitmap(await r.blob());
      } : null;
      const pkg = await buildExport({
        project: S.p, comments: sorted(), fps: S.fps, src: p.source ? null : video.currentSrc, vw: S.vw, vh: S.vh, grabFrame, duration: S.dur,
        onProgress: (i, n) => { const t = m.el.querySelector('#expText'); if (t) t.textContent = `Capturing frame ${i} of ${n}…`; },
      });
      m.el.querySelector('#expText').textContent = 'Saving files…';
      const res = await api('POST', `/api/projects/${id}/export`, pkg);
      const msg = exportMessage(res.dir); loadLastExport();
      m.el.querySelector('.modal').innerHTML = `
        <div class="m-head">${icon('check', 16)} Export ready</div>
        <div class="m-body" style="width:560px;max-width:90vw">
          <div class="muted">Saved ${S.p.comments.length} note${S.p.comments.length === 1 ? '' : 's'}${S.p.comments.some((c) => c.shapes?.length) && !pkg.frameWarning ? ' with frame images' : ''} to:</div>
          ${pkg.frameWarning ? `<div class="muted">Frame images were skipped: ${esc(pkg.frameWarning)}</div>` : ''}
          <div class="export-path">${esc(res.dir)}</div>
          <div class="muted">Paste this into Claude:</div>
          <div class="export-path">${esc(msg)}</div>
        </div>
        <div class="m-foot"><button class="btn" data-a="open">Open folder</button><div class="spacer"></div><button class="btn" data-a="close">Close</button><button class="btn primary" data-a="copy">Copy message</button></div>`;
      const copy = async (quiet) => { try { await navigator.clipboard.writeText(msg); toast('Copied. Paste it into Claude.'); } catch { toast(quiet ? 'Exported. Tap Copy message to copy it.' : 'Copy failed. Select the text and copy it.', !quiet); } };
      message.resolve(msg);
      copied.then((ok) => (ok ? toast('Copied. Paste it into Claude.') : copy(true)));
      m.el.onclick = (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'copy') copy();
        if (a === 'close') m.close();
        if (a === 'open') api('POST', `/api/projects/${id}/open-folder`, { dir: res.dir }).catch(() => {});
      };
    } catch (e) {
      message.reject(); m.close();
      toast('Export failed: ' + e.message, true);
    }
  }

  function showHelp() {
    const row = (k, d) => `<div>${k.map((x) => `<kbd>${x}</kbd>`).join(' ')}</div><div>${d}</div>`;
    const m = modal(`<div class="m-head">Keyboard shortcuts</div><div class="m-body"><div class="keys">
      <h4>Everywhere</h4>
      ${row([MOD, 'K'], 'Search videos, folders and actions')}${row(['Hold card'], 'Select videos in the library')}
      <h4>Playback</h4>
      ${row(['Space'], 'Play / pause')}${row(['←', '→'], 'Previous / next frame')}${row(['Shift', '←/→'], 'Jump 10 frames')}
      ${row(['J', 'L'], 'Back / forward 1 second')}${row(['Hold picture'], 'Play at double speed')}${row(['Home', 'End'], 'Start / end')}${row(['M'], 'Mute')}
      <h4>Comments</h4>
      ${row(['C'], 'Write a note (pauses)')}${row(['R'], 'Start / stop dictation')}${row(['Enter'], 'Add note')}${row(['Shift', 'Enter'], 'New line')}
      ${row(['I', 'O'], 'Set range in / out')}${row([MOD, 'V'], 'Paste a reference image')}${row(['Esc'], 'Leave text box / exit drawing')}
      <h4>Captions</h4>
      ${row(['Double-click'], 'Type on the video')}${row(['←', '→', '↑', '↓'], 'Move the selected lines (Shift: 10 pixels)')}${row(['PgUp', 'PgDn'], 'Previous / next block or shot')}
      ${row(['Delete'], 'Delete the selected lines')}${row([MOD, 'Z'], 'Undo')}${row([MOD, 'S'], 'Save as a new version')}
      <h4>Drawing</h4>
      ${row(['D'], 'Draw on the current frame')}${row(['S'], 'Open sketch pad')}
      ${row(['V'], 'Select & move a mark (drag it)')}${row(['Delete'], 'Delete selected mark')}
      ${row(['P', 'A', 'R', 'E'], 'Pen, arrow, box, circle')}${row(['M', 'T', 'X'], 'Motion path, text, eraser')}${row([MOD, 'Z'], 'Undo')}
    </div></div><div class="m-foot"><div class="spacer"></div><button class="btn" data-close>Close</button></div>`);
    m.el.querySelector('[data-close]').onclick = m.close;
    const k = (e) => { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); m.close(); document.removeEventListener('keydown', k, true); } };
    document.addEventListener('keydown', k, true);
  }

  // ---------- keyboard ----------
  const onKey = (e) => {
    if (document.querySelector('.modal-back')) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); search(); return; }
    if (capEditor?.onKey(e)) return;
    const t = e.target;
    const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
    if (typing) { if (e.key === 'Escape') t.blur(); return; }
    if (S.drawMode) {
      if (e.key === 'Escape') { setDrawMode(false); return; }
      if (toolHotkey(e, overlay, drawToolbar)) return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const fps1 = Math.round(S.fps);
    switch (k) {
      case ' ': case 'k': e.preventDefault(); togglePlay(); break;
      case 'ArrowLeft': case ',': e.preventDefault(); step(e.shiftKey ? -10 : -1); break;
      case 'ArrowRight': case '.': e.preventDefault(); step(e.shiftKey ? 10 : 1); break;
      case 'j': step(-fps1); break;
      case 'l': step(fps1); break;
      case 'Home': e.preventDefault(); step(-S.total); break;
      case 'End': e.preventDefault(); step(S.total); break;
      case 'i': setIn(); break;
      case 'o': setOut(); break;
      case 'c': case 'Enter': e.preventDefault(); ctext.focus(); break;
      case 'd': setDrawMode(!S.drawMode); break;
      case 'r': e.preventDefault(); dictation.toggle(); break;
      case 's': e.preventDefault(); editSketch(); break;
      case 'm': $('#muteBtn').click(); break;
      case '?': showHelp(); break;
      case 'Escape': if (S.activeId) { S.activeId = null; renderList(); renderMarks(); overlay.render(); } break;
      default: return;
    }
  };
  document.addEventListener('keydown', onKey);
  const onUnload = (e) => {
    if (S.dirty) flush();
    if (S.dirty || S.saving || S.versionUploading || S.uploading || draftDirty() || capEditor?.dirty()) { e.preventDefault(); e.returnValue = ''; }
  };
  window.addEventListener('beforeunload', onUnload);

  cleanup = () => {
    S.dead = true;
    capEditor?.destroy();
    clearTimeout(jobTimer); jobEvents?.close(); cancelAnimationFrame(pointerFrame); dictation.destroy(); if (video.park) video.park();
    flush();
    ro.disconnect();
    document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('paste', onPaste);
    window.removeEventListener('beforeunload', onUnload);
    window.removeEventListener('dragover', stopDrop); window.removeEventListener('drop', stopDrop);
    endFast(); window.removeEventListener('pointerup', releaseFast); window.removeEventListener('pointercancel', releaseFast);
    document.removeEventListener('pointerdown', closeActions); root.removeEventListener('contextmenu', onContext);
    video.pause(); video.removeAttribute('src'); video.load();
  };

  // ---------- captions tab ----------
  const notesParts = () => ['#list', '#composer', '.send-bar', '#filters', '#count', '#notesBtn', '#agentStrip'].map((q) => $(q)).filter(Boolean);
  async function setTab(tab) {
    $('#panelTabs')?.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    try { sessionStorage.setItem('vm-panel-tab', tab); } catch { /* storage blocked */ }
    if (tab === 'captions') {
      showNotes(true);
      if (!capEditor) capEditor = (p.source.engine === 'hyperframes' ? createColdOpenEditor : createCaptionEditor)({ id, media: video, api, toast, esc, icon, mod: MOD,
        panelHost: $('#panel'), frame, trackHost: $('.deck'), fps: () => S.fps, duration: () => S.dur, curFrame, gotoFrame,
        playing: () => S.playing, compWidth: () => video.videoWidth || S.vw,
        title: p.projectName, version: p.versionNumber, fit: layout, onBack: () => $('#back').click(), onNote: (write) => { if (write) writeNote(curFrame()); else setTab('notes'); },
        onSaved: (v) => { S.capSaved = true; location.hash = `#/p/${v.id}`; } });
      notesParts().forEach((el) => el.classList.add('cap-hide'));
      await capEditor.open();
    } else {
      capEditor?.close();
      notesParts().forEach((el) => el.classList.remove('cap-hide'));
    }
  }
  $('#panelTabs')?.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
  showNotes(S.vw > S.vh);
  if (p.source) { let t = 'notes'; try { t = sessionStorage.getItem('vm-panel-tab') || 'notes'; } catch { /* storage blocked */ } if (t === 'captions') setTab('captions'); }

  setComposing(false);
  if (unfinished) {
    S.draft = { ...newDraft(), ...unfinished.draft }; ctext.value = unfinished.text;
    if (S.p.comments.some((c) => c.id === unfinished.editingId)) S.editingId = unfinished.editingId;
    if (S.draft.f != null) try { sessionStorage.setItem('vm-preview-time-' + id, String((S.draft.f + 0.5) / S.fps)); } catch { /* storage blocked */ } // opens on its frame
    setComposing(true); toast('The note you were writing is back.');
  }
  renderList(); renderComposer(); layout();
  if (kept) save();
}

// ---------------- Sketch pad modal ----------------
function openSketch(initial, videoAspect, onSave) {
  const sk = initial ? JSON.parse(JSON.stringify(initial)) : { aspect: videoAspect || 1, ratio: 'video', bg: 'white', shapes: [] };
  const startJson = JSON.stringify(sk);
  const ratios = [['video', 'Video', videoAspect || 1], ['wide', '16:9', 16 / 9], ['square', '1:1', 1], ['tall', '4:5', 4 / 5]];
  const bgs = [['white', 'White'], ['sticky', 'Sticky note'], ['grid', 'Grid'], ['dark', 'Dark']];
  const m = modal(`
    <div class="m-head">${icon('sketch', 16)} Sketch pad
      <div class="spacer"></div>
      <span class="muted" style="font-weight:400">Shape</span>
      <div class="seg" id="skRatio">${ratios.map(([k, l]) => `<button data-r="${k}">${l}</button>`).join('')}</div>
      <span class="muted" style="font-weight:400">Paper</span>
      <div class="seg" id="skBg">${bgs.map(([k, l]) => `<button data-b="${k}">${l}</button>`).join('')}</div>
    </div>
    <div class="sk-stage" id="skStage"><div class="sk-wrap" id="skWrap"><canvas id="skCanvas"></canvas></div></div>
    <div class="m-foot"><div class="sk-toolbar" id="skTools"></div><div class="spacer"></div>
      <button class="btn" data-a="cancel">Cancel</button><button class="btn primary" data-a="save">Save sketch</button></div>`, 'sketch-modal');
  const el = m.el;
  const surface = new DrawSurface(el.querySelector('#skCanvas'), {
    getShapes: () => sk.shapes, setShapes: (s) => { sk.shapes = s; }, background: () => sk.bg,
  });
  surface.color = sk.bg === 'dark' ? '#ffffff' : '#111111';
  surface.size = 4;
  surface.setEnabled(true);
  const tb = buildToolbar(el.querySelector('#skTools'), surface);
  const stageEl = el.querySelector('#skStage'), wrap = el.querySelector('#skWrap');
  function fit() {
    const r = stageEl.getBoundingClientRect();
    const [w, h] = sketchSize(sk.aspect, 10000);
    const s = Math.min((r.width - 28) / w, (r.height - 28) / h);
    const W = Math.max(50, Math.floor(w * s)), H = Math.max(50, Math.floor(h * s));
    wrap.style.width = W + 'px'; wrap.style.height = H + 'px';
    surface.resize(W, H);
  }
  const syncSeg = () => {
    el.querySelectorAll('[data-r]').forEach((b) => b.classList.toggle('on', b.dataset.r === (sk.ratio || 'video')));
    el.querySelectorAll('[data-b]').forEach((b) => b.classList.toggle('on', b.dataset.b === sk.bg));
  };
  el.querySelector('#skRatio').onclick = (e) => {
    const b = e.target.closest('[data-r]'); if (!b) return;
    if (sk.shapes.length) { toast('Clear the sketch to change its shape.'); return; }
    const r = ratios.find((x) => x[0] === b.dataset.r);
    sk.ratio = r[0]; sk.aspect = r[2]; syncSeg(); fit();
  };
  el.querySelector('#skBg').onclick = (e) => {
    const b = e.target.closest('[data-b]'); if (!b) return;
    sk.bg = b.dataset.b;
    if (sk.bg === 'dark' && surface.color === '#111111') surface.color = '#ffffff';
    if (sk.bg !== 'dark' && surface.color === '#ffffff') surface.color = '#111111';
    tb.sync(); syncSeg(); surface.render();
  };
  const ro = new ResizeObserver(fit); ro.observe(stageEl);
  const close = () => { ro.disconnect(); document.removeEventListener('keydown', onKey, true); m.close(); };
  const cancel = async () => { if (JSON.stringify(sk) !== startJson && !await confirmBox('Discard changes to this sketch?', { action: 'Discard', danger: true })) return; close(); };
  const onKey = (e) => {
    const t = e.target;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.closest?.('.confirm-modal')) return;
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); cancel(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); save(); return; }
    toolHotkey(e, surface, tb);
  };
  const save = () => { surface.commitText(); onSave(sk.shapes.length ? sk : null); close(); };
  document.addEventListener('keydown', onKey, true);
  el.querySelector('[data-a="cancel"]').onclick = cancel;
  el.querySelector('[data-a="save"]').onclick = save;
  syncSeg(); fit();
}

route();
