// VibeMotion — local review for motion graphics made with code.
import { DrawSurface, buildToolbar, toolHotkey } from './draw.js';
import { buildExport, fmtTime, renderSketch, sketchSize } from './export.js';
import { LiveMedia } from './live-media.js';
import { openCompare } from './compare.js';
import { openConnections, wireDictation, openSourceProject } from './connections.js';
import { createCaptionEditor } from './captions.js';

const $ = (s, el = document) => el.querySelector(s);
const root = $('#root');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const TAGS = ['Timing', 'Motion', 'Text', 'Color', 'Layout', 'Audio', 'Cut', 'Other'];
const FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
const MOD = /Mac/.test(navigator.userAgent) ? '⌘' : 'Ctrl';

const P = {
  play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  prev: 'M6 5v14M18 6l-9 6 9 6z', next: 'M18 5v14M6 6l9 6-9 6z',
  vol: 'M4 9v6h4l5 4V5L8 9H4zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11', mute: 'M4 9v6h4l5 4V5L8 9H4zM17 9l5 6M22 9l-5 6',
  loop: 'M17 2l3 3-3 3M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 01-4 4H4',
  pen: 'M3 21l3.5-1 11-11-2.5-2.5-11 11L3 21zM15 5l2.5 2.5 1.5-1.5L16.5 3.5 15 5z',
  sketch: 'M4 4h12l4 4v12H4zM16 4v4h4M8 15c2-3 4 1 6-2', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z', back: 'M15 6l-6 6 6 6', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  check: 'M5 12l5 5 9-10', fwd: 'M9 6l6 6-6 6', arrow: 'M5 12h14M13 6l6 6-6 6', compare: 'M3 5h8v14H3zM13 5h8v14h-8z', folder: 'M3 18V6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z', gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12h2M3 12h2M12 3v2M12 19v2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-3.5-3.5', more: 'M5 12h.01M12 12h.01M19 12h.01',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11', redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13',
  mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3', send: 'M4 12l16-8-6 16-2-7-8-1z', export: 'M12 4v12M7 11l5 5 5-5M4 20h16', x: 'M6 6l12 12M18 6L6 18',
};
const fmtEta = (ms) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${String(Math.floor(s / 60) % 60).padStart(2, '0')}m`; };
const icon = (n, s = 18, fill = false) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n]}"/></svg>`;

function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), err ? 5000 : 2600);
}

async function okJson(r) {
  if (!r.ok) { let m; try { m = (await r.json()).error; } catch { /* not json */ } throw new Error(m || `${r.status} ${r.statusText}`); }
  return r.json();
}
const api = (method, url, body) => fetch(url, {
  method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
}).then(okJson);

function modal(html, cls = '') {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  document.body.appendChild(back);
  const previousFocus = document.activeElement;
  const locked = cls.includes('sketch') || cls.includes('uploading');
  const close = () => { back.remove(); if (previousFocus?.isConnected) previousFocus.focus(); };
  const dialog = back.querySelector('.modal');
  dialog.setAttribute('aria-label', back.querySelector('.m-head')?.textContent.trim() || 'Dialog');
  dialog.focus();
  back.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !locked) { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') {
      const items = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), [href]')];
      const first = items[0], last = items.at(-1);
      if (!first) { e.preventDefault(); return; }
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { e.preventDefault(); first.focus(); }
    }
  });
  back.addEventListener('pointerdown', (e) => { if (e.target === back && !locked) close(); });
  return { el: back, close };
}

function lightbox(src) {
  const m = modal(`<div class="m-body lightbox"><img src="${esc(src)}" alt=""></div><div class="m-foot"><div class="spacer"></div><button class="btn" data-close>Close</button></div>`);
  m.el.querySelector('[data-close]').onclick = m.close;
  const onKey = (e) => { if (e.key === 'Escape') { m.close(); document.removeEventListener('keydown', onKey, true); } };
  document.addEventListener('keydown', onKey, true);
}

// Shared upload transport for new projects and revisions.
function uploadVideo(file, url, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name));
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
    <p class="muted">All ${source.versionCount} version${source.versionCount === 1 ? '' : 's'} and their reviews move into this project. The separate project card goes away. Existing exports are kept.</p>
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

function openGrouping(projects, onDone) {
  if (projects.length < 2) { toast('Upload at least two videos to group existing projects.'); return; }
  const m = modal(`<div class="m-head">Group existing uploads</div>
    <div class="m-body group-body">
      <p class="muted">Bring revisions into one project. Every video's comments, drawings, and references stay with its version.</p>
      <label class="field-label">Keep in project<select id="groupTarget">${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <label class="field-label">Project name<input id="groupName" maxlength="120" value="${esc(projects[0].name)}"></label>
      <div class="field-label">Add projects as versions</div>
      <div class="group-list">${projects.map((p) => `<label class="group-option"><input type="checkbox" value="${p.id}" name="source"><span><strong>${esc(p.name)}</strong><small>${p.source ? esc(p.source.engine) + ' · Live · ' : ''}${p.versionCount} version${p.versionCount === 1 ? '' : 's'} · ${p.comments} comment${p.comments === 1 ? '' : 's'}</small></span></label>`).join('')}</div>
      <p class="muted" id="groupHint">Versions will be ordered by original upload date. Existing exports are kept.</p>
      <div class="form-error" id="groupError" role="alert"></div>
    </div><div class="m-foot"><button class="btn" data-cancel>Cancel</button><div class="spacer"></div><button class="btn primary" id="groupSubmit" disabled>Group versions</button></div>`);
  const target = m.el.querySelector('#groupTarget'), name = m.el.querySelector('#groupName');
  const boxes = [...m.el.querySelectorAll('[name="source"]')], submit = m.el.querySelector('#groupSubmit');
  let busy = false;
  const sync = () => {
    boxes.forEach((box) => { box.disabled = box.value === target.value; if (box.disabled) box.checked = false; box.closest('label').classList.toggle('unavailable', box.disabled); });
    submit.disabled = busy || !name.value.trim() || !boxes.some((box) => box.checked);
  };
  target.onchange = () => { name.value = projects.find((p) => p.id === target.value).name; sync(); };
  boxes.forEach((box) => { box.onchange = sync; }); name.oninput = sync;
  m.el.querySelector('[data-cancel]').onclick = () => { if (!busy) m.close(); };
  submit.onclick = async () => {
    busy = true; sync(); submit.textContent = 'Grouping…';
    try {
      await api('POST', `/api/projects/${target.value}/versions/import`, { projectIds: boxes.filter((box) => box.checked).map((box) => box.value), name: name.value.trim() });
      m.close(); toast('Versions grouped. All reviews preserved.'); onDone();
    } catch (e) { m.el.querySelector('#groupError').textContent = e.message; }
    finally { busy = false; submit.textContent = 'Group versions'; sync(); }
  };
  sync();
}

const services = { api, esc, modal, toast };

// ---------------- Router ----------------
let cleanup = null, routeEpoch = 0;
function route() {
  const epoch = ++routeEpoch;
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  document.querySelectorAll('.modal-back').forEach((m) => m.remove());
  const m = location.hash.match(/^#\/p\/([a-z0-9-]+)/i);
  if (m) {
    root.innerHTML = '<div class="route-loading"><div class="spinner"></div><span class="muted">Opening project…</span></div>';
    openReview(m[1], epoch);
  } else renderHome();
}
window.addEventListener('hashchange', route);

// ---------------- Home ----------------
function renderHome() {
  document.title = 'Vibemotion Review';
  root.innerHTML = `
  <div class="home">
    <header class="topbar"><span class="logo">${icon('play', 13, true)}</span><span class="brand">VibeMotion</span><div class="spacer"></div><button class="btn ghost" id="connectionsBtn">${icon('gear', 16)} Settings</button></header>
    <main class="home-body">
      <section class="hero">
        <div><h1>Watch your code play.<br>Tell Claude what to change.</h1>
        <p>Open a Remotion or HyperFrames folder. It plays instantly, no rendering. Pin notes to frames, send them to Claude, and only those parts of the code change. Have a rendered MP4 instead? Import it and review it the same way.</p></div>
        <div class="hero-actions">
          <button class="btn primary xl" id="linkSourceBtn">${icon('folder', 18)} Open project folder<small>Remotion or HyperFrames code</small></button>
          <button class="btn xl" id="importVideoBtn">${icon('upload', 18)} Import video<small>MP4, MOV or WebM</small></button>
        </div>
      </section>
      <div class="library-heading"><h2>Recent</h2><div class="spacer"></div><button class="btn ghost sm" id="groupBtn">Group uploads</button><label class="search">${icon('search', 15)}<input id="search" placeholder="Search projects" aria-label="Search projects"></label></div>
      <div class="grid" id="grid"></div>
      <div class="dropzone" id="drop" role="button" tabindex="0">
        <span>Only have a rendered video? Drop an MP4, MOV or WebM anywhere on this page, or <u>choose a file</u>.</span>
        <div class="progress hidden" id="prog"><div></div></div>
        <span class="muted hidden" id="progText"></span>
        <input type="file" id="file" accept="video/*,.mov,.mkv,.m4v" hidden>
      </div>
      <span class="hidden" id="info"></span>
    </main>
  </div>`;
  const drop = $('#drop'), input = $('#file');
  let busy = false, pollT = null, dead = false, projects = [];
  $('#connectionsBtn').onclick = () => openConnections(services).catch((e) => toast(e.message, true));
  $('#linkSourceBtn').onclick = () => openSourceProject(services);
  $('#importVideoBtn').onclick = () => { if (!busy) input.click(); };
  $('#groupBtn').onclick = () => openGrouping(projects, load);
  drop.onclick = (e) => { if (e.target !== input && !busy) input.click(); };
  input.onchange = () => { if (input.files[0]) chooseUpload(input.files[0]); input.value = ''; };
  const over = (e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); drop.classList.add('over'); };
  const leave = () => drop.classList.remove('over');
  const dropped = (e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); leave(); const f = e.dataTransfer.files[0]; if (f) chooseUpload(f); };
  window.addEventListener('dragover', over); window.addEventListener('dragleave', leave); window.addEventListener('drop', dropped);
  cleanup = () => { dead = true; clearTimeout(pollT); window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', dropped); };

  

  async function load() {
    clearTimeout(pollT);
    let list;
    try { list = await api('GET', '/api/projects'); } catch (e) { toast('Server not reachable. Is the review server running?', true); return; }
    if (dead) return;
    projects = list;
    const grid = $('#grid');
    const q = ($('#search')?.value || '').trim().toLowerCase();
    const shown = list.filter((p) => !q || p.name.toLowerCase().includes(q));
    grid.innerHTML = shown.length ? shown.map((p) => `
      <div class="card" data-id="${p.id}" draggable="true" role="button" tabindex="0" aria-label="${esc(p.name)}, ${p.versionCount} versions">
        <div class="thumb ${p.source ? 'code' : ''}" style="${p.thumb ? `background-image:url('/media/${p.mediaId}/${p.thumb}?v=${p.updatedAt || 0}')` : ''}">${p.status === 'processing' ? '<div class="thumb-msg"><div class="spinner"></div>Preparing…</div>' : (p.thumb ? '' : p.source ? '<span class="code-mark">{ }</span>' : icon('play', 26))}
          <span class="badge">${p.source ? 'V' + p.versionCount : 'MP4'}</span>
          <button class="icon-btn del" data-del="${p.id}" title="Delete project" aria-label="Delete project">${icon('trash', 15)}</button>
        </div>
        <div class="meta"><div class="name" title="${esc(p.name)}">${esc(p.name)}</div>
        <div class="sub">${p.source ? esc(p.source.engine) : 'Video file'} · ${p.comments} note${p.comments === 1 ? '' : 's'}${p.video && p.video.duration ? ` · ${fmtTime(p.video.duration).replace(/\.\d+$/, '')}` : ''}</div></div>
      </div>`).join('') : '<div class="empty"><strong>No projects yet</strong><span>Click <b>Open project folder</b> for a Remotion or HyperFrames video, or <b>Import video</b> to review an MP4.</span></div>';
    if ($('#search') && !$('#search').oninput) $('#search').oninput = () => load();
    grid.onclick = async (e) => {
      const del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        const name = list.find((p) => p.id === del.dataset.del)?.name;
        if (!confirm(`Delete "${name}" and all its versions and comments? Exports in the reviews folder are kept.`)) return;
        try { await api('DELETE', `/api/projects/${del.dataset.del}`); load(); } catch (err) { toast(err.message, true); }
        return;
      }
      const card = e.target.closest('.card');
      if (card) location.hash = `#/p/${list.find((p) => p.id === card.dataset.id).latestVersionId}`;
    };
    const dragType = 'application/x-vibemotion-project';
    grid.ondragstart = (e) => {
      const card = e.target.closest('.card'); if (!card || busy) { e.preventDefault(); return; }
      e.dataTransfer.setData(dragType, card.dataset.id); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging');
    };
    const clearDrag = () => { grid.querySelectorAll('.dragging, .stack-target').forEach((c) => c.classList.remove('dragging', 'stack-target')); leave(); };
    grid.ondragend = clearDrag;
    grid.ondragover = (e) => {
      const card = e.target.closest('.card');
      if (!card || card.classList.contains('dragging') || busy || ![...e.dataTransfer.types].some((t) => t === dragType || t === 'Files')) return;
      e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes('Files') ? 'copy' : 'move'; card.classList.add('stack-target');
    };
    grid.ondragleave = (e) => { const card = e.target.closest('.card'); if (card && !card.contains(e.relatedTarget)) card.classList.remove('stack-target'); };
    grid.ondrop = (e) => {
      const card = e.target.closest('.card'); if (!card || busy) return;
      e.preventDefault(); e.stopPropagation(); clearDrag();
      const target = list.find((p) => p.id === card.dataset.id);
      const source = list.find((p) => p.id === e.dataTransfer.getData(dragType));
      if (source && source.id !== target.id) { openStacking(source, target, load); return; }
      const file = e.dataTransfer.files[0];
      if (file) { if (isVideo(file)) upload(file, target.id); else toast('Choose a video file.', true); }
    };
    grid.onkeydown = (e) => { if (e.target.matches('.card') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.target.click(); } };
    if (list.some((p) => p.status === 'processing')) pollT = setTimeout(load, 1500);
  }
  load();

  function chooseUpload(file) {
    if (busy) return;
    if (!isVideo(file)) { toast('That is not a video file.', true); return; }
    if (!projects.length) { upload(file); return; }
    const m = modal(`<div class="m-head">Upload video</div><div class="m-body upload-body">
      <div class="upload-filename">${esc(file.name)}</div>
      <label class="field-label">Add to<select id="uploadTarget"><option value="">New project</option>${projects.map((p) => `<option value="${p.id}">${esc(p.name)} · V${p.versionCount + 1}</option>`).join('')}</select></label>
      <p class="muted">Choose an existing project to keep revisions together. Each version has its own review.</p>
    </div><div class="m-foot"><button class="btn" data-cancel>Cancel</button><div class="spacer"></div><button class="btn primary" data-upload>Upload video</button></div>`);
    m.el.querySelector('[data-cancel]').onclick = m.close;
    m.el.querySelector('[data-upload]').onclick = () => { const target = m.el.querySelector('#uploadTarget').value; m.close(); upload(file, target); };
  }

  async function upload(file, targetId) {
    if (busy) return;
    busy = true;
    const prog = $('#prog'), bar = prog.firstElementChild, txt = $('#progText');
    prog.classList.remove('hidden'); txt.classList.remove('hidden'); txt.textContent = 'Uploading…';
    try {
      const p = await uploadVideo(file, targetId ? `/api/projects/${targetId}/versions` : '/api/projects', (percent) => {
        bar.style.width = percent + '%'; txt.textContent = percent === 100 ? 'Preparing version…' : `Uploading ${percent}%`;
      });
      if (!dead) location.hash = `#/p/${p.id}`;
    } catch (e) { if (!dead) toast(e.message, true); }
    finally { busy = false; prog.classList.add('hidden'); txt.classList.add('hidden'); }
  }

}

// ---------------- Review ----------------
async function openReview(id, epoch) {
  let p;
  try { p = await api('GET', `/api/projects/${id}`); } catch (e) { if (epoch === routeEpoch) { toast(e.message, true); location.hash = '#/'; } return; }
  if (epoch !== routeEpoch) return;
  document.title = `${p.projectName} · V${p.versionNumber} · Review`;

  const reviewOpenedAt = Date.now();
  const newDraft = () => ({ f: null, fOut: null, tag: '', priority: '', kind: 'fix', shapes: [], sketch: null, refs: [] });
  const S = {
    p, fps: p.video.fps || 30, dur: 0, total: 1, vw: p.video.width || 1920, vh: p.video.height || 1080,
    uiTime: 0, lastMedia: 0, lastF: -1, playing: false, drawMode: false, activeId: null, filter: 'all',
    draft: newDraft(), editingId: null, dirty: false, saveT: null, uploading: 0, dead: false, scrubbing: false,
    sprite: null, thumbCache: new Map(),
  };
  const fpsOpts = [...new Set([...FPS_OPTIONS, S.fps])].sort((a, b) => a - b);
  let capEditor = null; // Captions tab, created on first open

  const versionChips = p.versions.map((v) => `<button class="vchip ${v.id === id ? 'on' : ''}" data-version="${v.id}" title="${esc(v.name)} · ${new Date(v.createdAt).toLocaleString()}">V${v.number}${v.number === p.versions.length ? '<small>latest</small>' : ''}</button>`).join('');
  root.innerHTML = `
  <div class="review">
    <header class="topbar">
      <button class="logo" id="back" title="All projects" aria-label="All projects">${icon('play', 13, true)}</button>
      <div class="crumbs"><span>Projects</span><input class="pname" id="pname" value="${esc(p.projectName)}" spellcheck="false" title="Rename project" aria-label="Project name"></div>
      <nav class="versions" aria-label="Versions"><div class="vchips" id="versions">${versionChips}</div>
        ${p.versions.length > 1 ? `<span class="vsep"></span><button class="vlink" id="compareBtn">${icon('compare', 14)} Compare</button>` : ''}</nav>
      <div class="spacer"></div>
      <span class="saved" id="saved">Saved</span>
      <span class="live-state ${p.source ? 'on' : ''}"><span class="dot"></span>${p.source ? 'Live from code · ' + esc(p.source.engine) : 'Video file'}</span>
      <details class="project-actions"><summary class="icon-btn" title="More" aria-label="More options">${icon('more', 18)}</summary><div class="project-menu">
        <button class="menu-item" id="historyBtn">Version history</button>
        ${p.source ? '<button class="menu-item" id="checkpointBtn">Save code as new version</button>' : '<button class="menu-item" id="linkReviewSource">Link source folder</button><button class="menu-item" id="newVersionBtn">Upload new version</button>'}
        <button class="menu-item" id="exportBtn">Export review for Claude</button>
        ${p.source ? '<button class="menu-item" id="contextBtn">Copy revision context</button>' : ''}
        <button class="menu-item" id="settingsBtn">Settings</button>
        <button class="menu-item" id="helpBtn">Keyboard shortcuts</button>
        <label class="menu-item fps">Frame rate <select id="fps">${fpsOpts.map((f) => `<option value="${f}" ${f === S.fps ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
      </div></details>
      ${p.source ? `<button class="btn" id="finalizeBtn">${icon('export', 15)} Render video</button>` : ''}
      <input type="file" id="versionFile" accept="video/*,.mov,.mkv,.m4v" hidden>
    </header>
    <div class="banner warn hidden" id="previewWarnings" role="status"></div>
    <div class="review-body">
      <section class="viewer">
        <div class="stage" id="stage">
          <div class="frame" id="frame"><video id="video" preload="auto" playsinline disablepictureinpicture class="${p.source ? 'hidden' : ''}"></video>${p.source ? '<iframe id="sourcePreview" class="source-preview" sandbox="allow-scripts" title="Live composition preview" allow="autoplay"></iframe>' : ''}<canvas id="overlay"></canvas></div>
          <div class="drawbar hidden" id="drawbar"></div>
          <div class="stage-msg hidden" id="stageMsg"></div>
        </div>
        <div class="deck">
          <div class="transport">
            <button class="play" id="playBtn" title="Play / pause (Space)" aria-label="Play">${icon('play', 18, true)}</button>
            <div class="steps"><button class="sq" id="prevF" title="Previous frame (←)" aria-label="Previous frame">${icon('back', 14)}</button><button class="sq" id="nextF" title="Next frame (→)" aria-label="Next frame">${icon('fwd', 14)}</button></div>
            <div class="tc"><span id="tcNow">00:00.00</span><span class="dur">/ <span id="tcDur">00:00.00</span></span><span class="fr">frame <span id="frNow">0</span></span></div>
            <div class="spacer"></div>
            <div class="seg" id="rate" role="group" aria-label="Playback speed">${[0.5, 1, 2].map((r) => `<button data-rate="${r}" class="${r === 1 ? 'on' : ''}">${r}×</button>`).join('')}</div>
            <button class="icon-btn" id="loopBtn" title="Loop" aria-label="Loop">${icon('loop', 16)}</button>
            <button class="icon-btn" id="muteBtn" title="Mute (M)" aria-label="Mute">${icon('vol', 16)}</button>
            <input type="range" id="vol" min="0" max="1" step="0.01" value="1" title="Volume" aria-label="Volume">
          </div>
          <div class="timeline" id="timeline">
            <div class="tl-marks" id="tlMarks"></div>
            <div class="tl-track" id="track">
              <div class="tl-rail"><div class="tl-prog" id="tlProg"></div></div>
              <div class="tl-range hidden" id="tlRange"></div>
              <div class="tl-head" id="tlHead"></div>
            </div>
            <div class="tl-hover hidden" id="tlHover"><div class="tl-thumb" id="tlThumb"></div><span id="tlHoverTime"></span></div>
          </div>
        </div>
      </section>
      <aside class="panel" id="panel">
        <div class="panel-resizer" id="resizer" title="Drag to resize · double-click to reset"></div>
        <div class="panel-head">
          ${p.source ? '<div class="seg panel-tabs" id="panelTabs"><button data-tab="notes" class="on">Notes</button><button data-tab="captions">Captions</button></div>' : '<h2>Notes</h2>'}<span class="count" id="count"></span>
          <div class="spacer"></div>
          <div class="seg small" id="filters"><button data-f="all" class="on">All</button><button data-f="fix">Change</button><button data-f="keep">Keep</button></div>
        </div>
        <div class="status-card hidden" id="agentStrip" role="status"></div>
        <div class="list" id="list"></div>
        <div class="composer" id="composer">
          <div class="editing hidden" id="editingBar"><span id="editingText"></span><button class="link" id="cancelEdit">Cancel</button></div>
          <div class="box">
            <div class="c-row">
              <button class="stamp" id="tcChip"></button>
              <button class="ghost-chip" id="inBtn" title="Start the note at this frame (I)">set start</button>
              <button class="ghost-chip" id="outBtn" title="End the note at this frame (O)">+ end point</button>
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
            <button class="btn export-notes" id="exportNotesBtn" title="Export notes: save all notes, drawings and frame images as a review folder (REVIEW.md + review.json)">${icon('export', 15)} Export notes</button>
          </div>
          <p class="send-hint" id="sendHint"></p>
        </div>` : `<div class="send-bar">
          <button class="send" id="exportNotesBtn" title="Export review: save all notes, drawings and frame images as a review folder (REVIEW.md + review.json)"><span>Export review for Claude</span>${icon('export', 16)}</button>
          <p class="send-hint">Saves every note with its frame and marks to a folder. Paste the path into Claude.</p>
        </div>`}
      </aside>
    </div>
  </div>`;

  const video = p.source ? new LiveMedia($('#sourcePreview'), id) : $('#video'), stage = $('#stage'), frame = $('#frame'), stageMsg = $('#stageMsg');
  const track = $('#track'), tlHead = $('#tlHead'), tlProg = $('#tlProg'), tlMarks = $('#tlMarks'), tlRange = $('#tlRange');
  const tlHover = $('#tlHover'), tlThumb = $('#tlThumb'), tlHoverTime = $('#tlHoverTime'), timeline = $('#timeline');
  const ctext = $('#ctext'), list = $('#list');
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
    tlHead.style.left = (r * 100) + '%';
    tlProg.style.width = (r * 100) + '%';
    const f = curFrame();
    if (f !== S.lastF || force) {
      S.lastF = f;
      $('#tcNow').textContent = fmtF(f);
      $('#frNow').textContent = String(f);
      overlay.render();
      capEditor?.onFrame();
      if (S.draft.f == null) renderChip();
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
  video.addEventListener('play', () => { S.playing = true; $('#playBtn').innerHTML = icon('pause', 18, true); overlay.render(); });
  video.addEventListener('pause', () => {
    S.playing = false; $('#playBtn').innerHTML = icon('play', 18, true);
    // Snap to the exact frame on screen so frame numbers and marks line up.
    if (!p.source && !S.scrubbing && seek.target == null && !seek.busy && S.dur) gotoFrame(frameOf(S.lastMedia || video.currentTime));
    else overlay.render();
  });
  video.addEventListener('ended', () => { S.uiTime = S.dur; updateTime(true); });

  function togglePlay() {
    if (!S.dur) return;
    if (video.paused) {
      if (S.drawMode) setDrawMode(false);
      if (curFrame() >= S.total - 1) { gotoFrame(0); }
      video.play().catch((e) => toast('Playback failed: ' + e.message, true));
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
    const top = S.drawMode ? $('#drawbar').offsetHeight + 20 : 16;
    stage.style.paddingTop = (top - 16) + 'px';
    const pad = 16, aw = Math.max(50, r.width - pad * 2), ah = Math.max(50, r.height - top - pad);
    const ar = S.vw / S.vh || 16 / 9;
    let w = aw, h = aw / ar;
    if (h > ah) { h = ah; w = ah * ar; }
    frame.style.width = Math.round(w) + 'px'; frame.style.height = Math.round(h) + 'px';
    overlay.resize(Math.round(w), Math.round(h));
    capEditor?.onLayout();
  }
  const ro = new ResizeObserver(() => layout());
  ro.observe(stage);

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

  function showMsg(html) { stageMsg.innerHTML = html; stageMsg.classList.toggle('hidden', !html); }

  // ---------- video load ----------
  function initVideo() {
    const v = S.p.video;
    if (p.source) { showMsg('<div><div class="spinner"></div>Preparing live code preview…</div>'); video.src = 'source'; return; }
    if (!v.playback) { showMsg('<div>Video has no playable file.</div>'); return; }
    if (v.warning) toast(v.warning, true);
    showMsg('<div><div class="spinner"></div>Loading video…</div>');
    video.src = `/media/${id}/${v.playback}`;
    if (v.sprite) {
      const img = new Image();
      img.onload = () => { S.sprite = { ...v.sprite, img, tw: img.naturalWidth / v.sprite.cols, th: img.naturalHeight / v.sprite.rows }; };
      img.src = `/media/${id}/${v.sprite.file}`;
    }
  }
  video.addEventListener('loadedmetadata', () => {
    if (p.source && video.fps) { S.fps = video.fps; syncFpsSelect(); S.p.video = { ...S.p.video, fps: video.fps, width: video.videoWidth, height: video.videoHeight, duration: video.duration }; api('PUT', `/api/projects/${id}`, { previewMetadata: S.p.video }).catch(() => {}); }
    S.dur = video.duration || S.p.video.duration || 0;
    S.vw = video.videoWidth || S.vw; S.vh = video.videoHeight || S.vh;
    S.total = Math.max(1, Math.round(S.dur * S.fps));
    $('#tcDur').textContent = fmtTime(S.dur);
    layout(); renderMarks(); renderList(); renderComposer();
    let restore = 0; try { restore = Number(sessionStorage.getItem('vm-preview-time-' + id) || 0); sessionStorage.removeItem('vm-preview-time-' + id); } catch {}
    if (!p.source || restore > 0) gotoFrame(frameOf(restore));
  });
  video.addEventListener('loadeddata', () => showMsg(''));
  video.addEventListener('error', () => {
    if (S.dead || !video.getAttribute('src')) return;
    if (p.source) { showMsg(`<div><b>Preview needs attention</b><br><span class="muted">${esc(video.errorMessage || 'The source project could not be loaded.')}</span></div>`); return; }
    showMsg(`<div><b>This video can't play in Chrome.</b><br><span class="muted">Re-render it as MP4 (H.264), or install FFmpeg so the app can convert it automatically.</span></div>`);
  });

  async function waitReady() {
    showMsg('<div><div class="spinner"></div>Preparing a smooth-scrub copy of the video…<br><span class="muted">One-time step. Usually a few seconds.</span></div>');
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
  function setSaved(t, warn = false) { if (S.dead) return; const el = $('#saved'); if (el) { el.textContent = t; el.classList.toggle('warn', warn); } }
  function save() { S.dirty = true; setSaved('Saving…'); clearTimeout(S.saveT); S.saveT = setTimeout(flush, 350); }
  let saving = Promise.resolve();
  function flush() {
    clearTimeout(S.saveT);
    saving = saving.then(async () => {
      if (!S.dirty) return true;
      S.dirty = false; S.saving = true;
      try {
        await api('PUT', `/api/projects/${id}`, { comments: S.p.comments, projectName: S.p.projectName, fps: S.fps });
        if (!S.dirty) setSaved('Saved');
        return true;
      } catch (e) {
        S.dirty = true; setSaved('Not saved, retrying…', true);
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
    $('#count').textContent = all.length ? String(all.length) : '';
    renderSend();
    list.innerHTML = vis.length ? vis.map((c) => {
      const n = nums.get(c.id);
      const status = c.kind === 'keep' ? '<span class="state keep">Keep as is</span>' : c.sentAt ? `<span class="state sent">${icon('check', 12)} Sent</span>` : p.source ? '<span class="state new">Not sent yet</span>' : '';
      return `<article class="c-item ${c.id === S.activeId ? 'active' : ''} ${c.kind === 'keep' ? 'keep' : ''}" data-id="${c.id}">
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
    tlMarks.innerHTML = all.map((c) => {
      const left = ((c.f + 0.5) / S.total) * 100;
      const range = c.fOut != null ? `<div class="tl-mark-range ${cls(c)}" style="left:${left}%;width:${((c.fOut - c.f) / S.total) * 100}%"></div>` : '';
      return `${range}<div class="tl-mark ${cls(c)} ${c.id === S.activeId ? 'active' : ''}" data-id="${c.id}" style="left:${left}%" title="#${nums.get(c.id)} ${fmtF(c.f)} ${esc((c.text || '').slice(0, 60))}">${nums.get(c.id)}</div>`;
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
    const c = S.p.comments.find((x) => x.id === m.dataset.id);
    if (c) { select(c); list.querySelector(`[data-id="${c.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  });
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    S.filter = b.dataset.f;
    $('#filters').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderList();
  });

  function removeComment(c) {
    const n = sorted().findIndex((x) => x.id === c.id) + 1;
    if (!confirm(`Delete comment #${n}?`)) return;
    S.p.comments = S.p.comments.filter((x) => x.id !== c.id);
    if (S.editingId === c.id) resetDraft();
    if (S.activeId === c.id) S.activeId = null;
    save(); renderList(); renderMarks(); overlay.render();
  }

  function startEdit(c) {
    if (S.editingId !== c.id && draftDirty() && !confirm('Discard the comment you are writing?')) return;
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

  function resetDraft() {
    S.draft = newDraft(); S.editingId = null; ctext.value = '';
    overlay.undoStack = [];
    setDrawMode(false);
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
    S.activeId = c.id;
    resetDraft();
    save(); renderList(); renderMarks(); overlay.render();
    list.querySelector(`[data-id="${c.id}"]`)?.scrollIntoView({ block: 'nearest' });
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
    btn.querySelector('span').textContent = S.sending ? 'Opening Claude…' : n ? `Send ${n} new note${n === 1 ? '' : 's'} to Claude` : 'Send to Claude';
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
    if (d.shapes.length) parts.push(`<span class="att mark-chip" title="Click to edit drawing" data-a="draw">${icon('pen', 12)} ${d.shapes.length} mark${d.shapes.length === 1 ? '' : 's'} at ${fmtF(d.f ?? 0)}<button class="x" data-rm="shapes" title="Remove drawing">✕</button></span>`);
    if (d.sketch) parts.push(`<span class="att"><img class="media-thumb" data-a="sketch" src="${sketchThumb(d.sketch, 'draft')}" title="Click to edit sketch"><button class="x" data-rm="sketch" title="Remove sketch">✕</button></span>`);
    d.refs.forEach((r, i) => parts.push(`<span class="att"><img class="media-thumb" data-a="ref" data-src="/media/${id}/assets/${esc(r)}" src="/media/${id}/assets/${esc(r)}"><button class="x" data-rm="ref" data-i="${i}" title="Remove image">✕</button></span>`));
    if (S.uploading) parts.push('<span class="mark-chip"><span class="spinner" style="width:12px;height:12px;border-width:2px;margin:0"></span> Uploading…</span>');
    el.innerHTML = parts.join('');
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
    if (d.f == null) { toast('Set an in point first (I), then move and press O.'); return; }
    if (f <= d.f) { toast('Out point must be after the in point.'); return; }
    d.fOut = f;
    renderChip(); renderMarks();
  }
  $('#inBtn').onclick = setIn;
  $('#outBtn').onclick = setOut;
  $('#keepBtn').onclick = () => { S.draft.kind = S.draft.kind === 'keep' ? 'fix' : 'keep'; renderComposer(); };
  $('#postBtn').onclick = post;
  $('#cancelEdit').onclick = () => resetDraft();
  ctext.addEventListener('focus', () => { if (!video.paused) video.pause(); });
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
  $('#prevF').onclick = () => step(-1);
  $('#nextF').onclick = () => step(1);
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
  stage.addEventListener('click', (e) => { if (!S.drawMode && (e.target === video || e.target === stage)) togglePlay(); });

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
  track.addEventListener('pointerleave', () => { if (!S.scrubbing) tlHover.classList.add('hidden'); });

  function hoverAt(e) {
    if (!S.dur) return;
    const r = ratioOf(e), f = Math.floor(r * S.total);
    tlHoverTime.textContent = `${fmtF(Math.min(f, S.total - 1))} · F${Math.min(f, S.total - 1)}`;
    const sp = S.sprite;
    if (sp) {
      const s = 130 / Math.max(sp.tw, sp.th);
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
  $('#back').onclick = () => navigate('#/');
  $('#pname').onchange = (e) => {
    const v = e.target.value.trim();
    if (!v) { e.target.value = S.p.projectName; return; }
    S.p.projectName = v; document.title = `${v} · V${p.versionNumber} · Review`; save();
  };
  $('#pname').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
  async function canLeave() {
    if (S.versionUploading || S.uploading) { toast('Wait for the upload to finish.'); return false; }
    if (draftDirty() && !confirm('You have an unposted comment. Discard it and continue?')) return false;
    if (capEditor?.dirty() && !S.capSaved && !confirm('You have unsaved caption changes. Discard them and continue?')) return false;
    if (!await flush()) { toast('Your review could not be saved. Try again before switching versions.', true); return false; }
    return !S.dead;
  }
  async function navigate(hash) { if (await canLeave()) location.hash = hash; }
  $('#versions').onclick = async (e) => {
    const b = e.target.closest('[data-version]'); if (!b || b.dataset.version === id) return;
    if (await canLeave()) location.hash = `#/p/${b.dataset.version}`;
  };
  $('#versions').querySelector('.on')?.scrollIntoView({ inline: 'nearest' });
  $('#historyBtn').onclick = () => {
    const m = modal(`<div class="m-head">Version history <div class="spacer"></div><span class="muted">${p.versions.length} versions</span></div>
      <div class="m-body history-body"><p class="muted">${esc(S.p.projectName)} · Each version keeps its own feedback.</p>
      <div class="history-list">${[...p.versions].reverse().map((v) => `<button class="history-item ${v.id === id ? 'current' : ''}" data-version="${v.id}"><span class="version-pill">V${v.number}</span><span class="history-detail"><strong>${esc(v.name)}</strong><small>${new Date(v.createdAt).toLocaleString()} · ${v.id === id ? S.p.comments.length : v.comments} comment${(v.id === id ? S.p.comments.length : v.comments) === 1 ? '' : 's'}${v.status === 'processing' ? ' · Preparing…' : ''}</small></span><span class="history-state">${v.id === id ? 'Viewing' : v.number === p.versions.length ? 'Latest' : 'Open'}</span></button>`).join('')}</div>
      </div><div class="m-foot"><button class="btn" data-close>Close</button><div class="spacer"></div><button class="btn primary" data-new>+ New version</button></div>`);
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
    const progress = modal(`<div class="m-head">Uploading new version</div><div class="m-body upload-body"><div class="upload-filename">${esc(file.name)}</div><div class="spinner"></div><p class="muted" role="status" data-progress>Uploading…</p></div>`, 'uploading-modal');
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
  $('#helpBtn').onclick = showHelp;
  $('#exportBtn').onclick = doExport;
  $('#exportNotesBtn').onclick = doExport;
  if ($('#contextBtn')) $('#contextBtn').onclick = copyContext;
  if ($('#compareBtn')) $('#compareBtn').onclick = () => { video.pause(); openCompare(S.p, id, services).catch((e) => toast(e.message, true)); };
  $('#settingsBtn').onclick = () => openConnections(services).catch((e) => toast(e.message, true));
  const actions = $('.project-actions');
  actions.addEventListener('click', (e) => { if (e.target.closest('button')) actions.open = false; });
  actions.addEventListener('keydown', (e) => { if (e.key === 'Escape') { actions.open = false; actions.querySelector('summary').focus(); e.stopPropagation(); } });
  if ($('#linkReviewSource')) $('#linkReviewSource').onclick = () => openSourceProject(services, p.projectId);
  if ($('#checkpointBtn')) $('#checkpointBtn').onclick = async () => { if (!await canLeave()) return; try { const next = await api('POST', `/api/projects/${id}/checkpoint`, {}); if (next.id === id) toast('No source changes since this checkpoint.'); else location.hash = `#/p/${next.id}`; } catch (e) { toast(e.message, true); } };
  if ($('#finalizeBtn')) $('#finalizeBtn').onclick = async () => {
    if (!await canLeave() || !confirm('Finalize this saved version and render a video file? This is the only action that starts video encoding.')) return;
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
      html = card('check', `V${S.newer.number} is ready.`, 'The code changed since this version.', `<button class="btn sm primary" data-result="${S.newer.id}">Open V${S.newer.number}</button>`);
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
    clearTimeout(jobTimer); if (S.dead || !p.source) return;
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
          toast(`Code changed — opened V${fresh.versionNumber}.`);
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
  if (p.source) { refreshJobs(); listenJobs(); }

  // ---------- export ----------
  async function copyContext() {
    if (!await flush()) { toast('Save your revision notes first.', true); return; }
    try { const packet = await api('GET', `/api/projects/${id}/context`); const text = JSON.stringify(packet, null, 2); const m = modal(`<div class="m-head">Targeted revision context</div><div class="m-body connections-body"><p class="muted">Frame/range notes and source locations, with no video export.</p><pre class="context-packet">${esc(text)}</pre></div><div class="m-foot"><button class="btn" data-close>Close</button><div class="spacer"></div><button class="btn primary" data-copy>Copy context</button></div>`); m.el.querySelector('[data-close]').onclick = m.close; m.el.querySelector('[data-copy]').onclick = () => navigator.clipboard.writeText(text).then(() => toast('Revision context copied.')).catch((e) => toast(e.message, true)); } catch (e) { toast(e.message, true); }
  }

  async function doExport() {
    if (!S.dur) { toast('Video is not loaded yet.'); return; }
    if (draftDirty() && !confirm('You have an unposted comment. It will NOT be in the export. Continue?')) return;
    if (!S.p.comments.length && !confirm('No comments yet. Export anyway?')) return;
    setDrawMode(false);
    if (!await flush()) { toast('Save failed. Try exporting again after your review is saved.', true); return; }
    const m = modal(`<div class="m-head">Exporting review</div><div class="m-body" style="width:440px;max-width:90vw"><div class="spinner"></div><div id="expText" style="text-align:center" class="muted">Preparing…</div></div>`);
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
      const msg = `Review ready: ${res.dir}/REVIEW.md`;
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
      const copy = async (quiet) => { try { await navigator.clipboard.writeText(msg); toast('Copied. Paste it into Claude.'); } catch { if (!quiet) toast('Copy failed. Select the text and press ' + MOD + '+C.', true); } };
      copy(true);
      m.el.onclick = (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'copy') copy();
        if (a === 'close') m.close();
        if (a === 'open') api('POST', `/api/projects/${id}/open-folder`, { dir: res.dir }).catch(() => {});
      };
    } catch (e) {
      m.close();
      toast('Export failed: ' + e.message, true);
    }
  }

  function showHelp() {
    const row = (k, d) => `<div>${k.map((x) => `<kbd>${x}</kbd>`).join(' ')}</div><div>${d}</div>`;
    const m = modal(`<div class="m-head">Keyboard shortcuts</div><div class="m-body"><div class="keys">
      <h4>Playback</h4>
      ${row(['Space'], 'Play / pause')}${row(['←', '→'], 'Previous / next frame')}${row(['Shift', '←/→'], 'Jump 10 frames')}
      ${row(['J', 'L'], 'Back / forward 1 second')}${row(['Home', 'End'], 'Start / end')}${row(['M'], 'Mute')}
      <h4>Comments</h4>
      ${row(['C'], 'Write a note (pauses)')}${row(['R'], 'Start / stop dictation')}${row(['Enter'], 'Add note')}${row(['Shift', 'Enter'], 'New line')}
      ${row(['I', 'O'], 'Set range in / out')}${row([MOD, 'V'], 'Paste a reference image')}${row(['Esc'], 'Leave text box / exit drawing')}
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
    clearTimeout(jobTimer); jobEvents?.close(); cancelAnimationFrame(pointerFrame); dictation.destroy(); if (video.destroy) video.destroy();
    flush();
    ro.disconnect();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('paste', onPaste);
    window.removeEventListener('beforeunload', onUnload);
    window.removeEventListener('dragover', stopDrop); window.removeEventListener('drop', stopDrop);
    video.pause(); video.removeAttribute('src'); video.load();
  };

  // ---------- captions tab ----------
  const notesParts = () => ['#list', '#composer', '.send-bar', '#filters', '#count', '#agentStrip'].map((q) => $(q)).filter(Boolean);
  async function setTab(tab) {
    $('#panelTabs')?.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    try { sessionStorage.setItem('vm-panel-tab', tab); } catch { /* storage blocked */ }
    if (tab === 'captions') {
      if (!capEditor) capEditor = createCaptionEditor({ id, media: video, api, toast, esc, icon, mod: MOD,
        panelHost: $('#panel'), frame, trackHost: $('.deck'), fps: () => S.fps, duration: () => S.dur, curFrame, gotoFrame,
        playing: () => S.playing, compWidth: () => video.videoWidth || S.vw,
        onSaved: (v) => { S.capSaved = true; location.hash = `#/p/${v.id}`; } });
      notesParts().forEach((el) => el.classList.add('cap-hide'));
      await capEditor.open();
    } else {
      capEditor?.close();
      notesParts().forEach((el) => el.classList.remove('cap-hide'));
    }
  }
  $('#panelTabs')?.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
  if (p.source) { let t = 'notes'; try { t = sessionStorage.getItem('vm-panel-tab') || 'notes'; } catch { /* storage blocked */ } if (t === 'captions') setTab('captions'); }

  renderList(); renderComposer(); layout();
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
  const cancel = () => { if (JSON.stringify(sk) !== startJson && !confirm('Discard changes to this sketch?')) return; close(); };
  const onKey = (e) => {
    const t = e.target;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') return;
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
