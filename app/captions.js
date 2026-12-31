// Captions tab: edit the project's caption document (src/captions.json) on top of the live composition.
// The panel has two states. Caption: what is on screen (its lines), timing, animation, split / merge / duplicate / delete.
// Line (picked in the list or on the video): text, font, size, colour, shape, alignment; rarely used fields sit under
// "More options". On the video: drag a line to move it (snaps to the centre and to the other lines), drag a corner to
// resize, double-click to edit the text. Every change shows live in the preview (no rebuild); Save makes a new version
// and writes src/captions.json back to the project folder.
import { confirmBox, promptBox, loader } from './ui.js';
import { BUILTIN, applyTemplate, captureTemplate, mergeNext, newBlock, readingOrder, renameWord, splitBlock, wordsText } from './caption-templates.js';

const FONTS = ['Inter Tight', 'Inter', 'Instrument Serif'];
const WEIGHTS = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold']];
const ANIMS = [['up', 'Rise up'], ['left', 'Slide in from right'], ['right', 'Slide in from left'], ['down', 'Drop down'], ['fade', 'Fade in']];
const SWATCH = { white: ['#FFFFFF', 'White'], gold: ['linear-gradient(160deg,#F8E2BC,#E8C38B 50%,#C29256)', 'Gold'], navy: ['#233D48', 'Navy'], cream: ['#F6EBE2', 'Cream'] };
const ZOOMS = [1, 2, 4, 8, 16];
const SNAP = 8; // composition pixels
const clone = (v) => JSON.parse(JSON.stringify(v));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
const ts = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
const svg = (d, s = 15) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const I = {
  prev: 'M15 6l-6 6 6 6', next: 'M9 6l6 6-6 6', x: 'M6 6l12 12M18 6L6 18',
  alignL: 'M4 6h16M4 12h10M4 18h13', alignC: 'M4 6h16M7 12h10M5 18h14', alignR: 'M4 6h16M10 12h10M7 18h13',
  split: 'M12 3v18M5 8l-3 4 3 4M19 8l3 4-3 4', merge: 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4', copy: 'M8 8h12v12H8zM4 16V4h12',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', start: 'M6 4v16M10 12h10M16 8l4 4-4 4', end: 'M18 4v16M4 12h10M8 8l-4 4 4 4',
  plus: 'M12 5v14M5 12h14', centre: 'M12 3v18M7 8h10v8H7z',
};

let fontsReady = null;
function loadFonts() {
  if (fontsReady) return fontsReady;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Inter+Tight:ital,wght@0,300..800;1,300..800&family=Inter:wght@300..800&family=Instrument+Serif:ital@0;1&display=swap';
  document.head.appendChild(link);
  fontsReady = new Promise((res) => { link.onload = res; link.onerror = res; setTimeout(res, 4000); })
    .then(() => Promise.all(['300', '400', '500', '600', '700', '800'].map((w) => document.fonts.load(`${w} 40px "Inter Tight"`).catch(() => {}))));
  return fontsReady;
}

// Layout size of a line as the renderer draws it (line-height 1, padding of pills/bars), in composition pixels.
let meas = null;
function measure(e) {
  if (!meas) { meas = document.createElement('span'); meas.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;white-space:nowrap;line-height:1'; document.body.appendChild(meas); }
  Object.assign(meas.style, { fontFamily: `"${e.font}"`, fontWeight: String(e.weight), fontSize: e.size + 'px', letterSpacing: e.track + 'em', fontStyle: e.italic ? 'italic' : 'normal',
    textTransform: e.case === 'upper' ? 'uppercase' : e.case === 'lower' ? 'lowercase' : 'none',
    padding: e.box === 'pill' ? '0.1em 0.45em 0.14em' : e.box === 'bar' ? '0.12em 0.36em 0.16em' : '0' });
  meas.textContent = e.text;
  const r = meas.getBoundingClientRect();
  return { w: r.width, h: Math.max(r.height, e.size) };
}

export function createCaptionEditor(o) {
  const { id, media, api, toast, esc, icon } = o;
  const E = {
    doc: null, base: '', hist: [], fut: [], block: null, el: null, word: null, wordEnd: null, ink: [], zoom: 4, loading: false, open: false, saving: false, templates: [],
    more: false, // "More options" open state survives redraws
  };
  const fps = () => o.fps();
  const dur = () => o.duration();
  const B = () => E.doc && E.doc.blocks.find((b) => b.id === E.block);
  const EL = () => B() && B().els.find((e) => e.id === E.el);
  const dirty = () => !!E.doc && JSON.stringify(E.doc) !== E.base;
  const sorted = () => [...E.doc.blocks].sort((a, b) => a.s - b.s || (a.track || 0) - (b.track || 0));

  // ---------- DOM ----------
  const panel = document.createElement('div'); panel.className = 'cap-panel hidden';
  o.panelHost.appendChild(panel);
  const ov = document.createElement('div'); ov.className = 'cap-ov hidden';
  o.frame.appendChild(ov);
  const tl = document.createElement('div'); tl.className = 'cap-tl hidden';
  tl.innerHTML = `<div class="cap-tl-bar"><span class="cap-tl-title">Captions</span><span class="dim">Drag a caption to move it · drag its ends to trim · click to select</span><div class="spacer"></div>
    <span class="dim">Zoom</span><div class="seg small" id="capZoom">${ZOOMS.map((z) => `<button data-z="${z}" class="${z === E.zoom ? 'on' : ''}">${z}×</button>`).join('')}</div></div>
    <div class="cap-tl-scroll" id="capScroll"><div class="cap-tl-inner" id="capInner"><div class="cap-row" data-track="0"></div><div class="cap-row" data-track="1"></div><div class="cap-words" id="capWords" title="Spoken words: drag a word's edge to re-time it"></div><div class="cap-head" id="capHead"></div></div></div>`;
  o.trackHost.appendChild(tl);
  const inner = tl.querySelector('#capInner'), scroll = tl.querySelector('#capScroll');

  // ---------- history & live preview ----------
  const push = () => { E.hist.push(JSON.stringify(E.doc)); if (E.hist.length > 200) E.hist.shift(); E.fut = []; };
  let liveQueued = false;
  function live() {
    if (liveQueued) return; liveQueued = true;
    requestAnimationFrame(() => { liveQueued = false; if (!E.doc) return; media.setCaptions(E.doc); refreshInk(); });
  }
  let inkTimer = null;
  // The preview answers after it has painted the frame; right after a seek it can still be settling, so ask again shortly after.
  let inkLate = null;
  function refreshInk(delay = 40) {
    clearTimeout(inkTimer); clearTimeout(inkLate);
    const ask = async () => { const ink = await media.ink(); E.ink = Array.isArray(ink) ? ink : []; if (!drag) drawOverlay(); };
    inkTimer = setTimeout(ask, delay); inkLate = setTimeout(ask, delay + 400);
  }
  media.addEventListener('seeked', () => { if (E.open) refreshInk(60); });
  function changed(redraw = 'all') { live(); updateSaveState(); if (redraw === 'all') { drawPanel(); drawTrack(); } else if (redraw === 'track') drawTrack(); }
  function edit(fn, redraw) { push(); try { fn(); } catch (e) { E.hist.pop(); toast(e.message, true); return; } changed(redraw); }
  function undo() { if (!E.hist.length) return; E.fut.push(JSON.stringify(E.doc)); E.doc = JSON.parse(E.hist.pop()); fixSel(); changed(); }
  function redo() { if (!E.fut.length) return; E.hist.push(JSON.stringify(E.doc)); E.doc = JSON.parse(E.fut.pop()); fixSel(); changed(); }
  function fixSel() { if (!B()) { E.block = null; E.el = null; } else if (!EL()) E.el = null; }

  // ---------- load / save ----------
  async function load() {
    E.loading = true; panel.innerHTML = '<div class="cap-empty">' + loader('Loading captions') + '</div>';
    try {
      const [r, tpl] = await Promise.all([api('GET', `/api/projects/${id}/captions`), api('GET', '/api/caption-templates').catch(() => [])]);
      await loadFonts();
      E.doc = r.doc; E.base = JSON.stringify(r.doc); E.templates = tpl; E.hist = []; E.fut = [];
      selectAtPlayhead();
    } catch (e) {
      E.doc = null;
      panel.innerHTML = `<div class="cap-empty"><b>No caption file in this version.</b><p class="muted">${esc(e.message)}</p></div>`;
      return;
    } finally { E.loading = false; }
    drawPanel(); drawTrack(); live();
  }
  async function save() {
    if (!dirty() || E.saving) return;
    E.saving = true; updateSaveState();
    try {
      const r = await api('PUT', `/api/projects/${id}/captions`, { doc: E.doc, name: 'Captions edited' });
      E.base = JSON.stringify(E.doc);
      toast(r.wroteSource ? `Saved as V${r.version.versionNumber}. The project's captions.json is updated.` : `Saved as V${r.version.versionNumber}. ${r.reason}`, !r.wroteSource);
      o.onSaved(r.version);
    } catch (e) { toast(e.message, true); } finally { E.saving = false; updateSaveState(); }
  }
  function updateSaveState() {
    const b = panel.querySelector('#capSave'); if (!b) return;
    b.disabled = !dirty() || E.saving; b.textContent = E.saving ? 'Saving…' : dirty() ? 'Save' : 'Saved';
    b.classList.toggle('primary', dirty());
    const u = panel.querySelector('#capUndo'), r = panel.querySelector('#capRedo');
    if (u) u.disabled = !E.hist.length; if (r) r.disabled = !E.fut.length;
  }

  // ---------- selection ----------
  const frameOf = (t) => Math.round(t * fps());
  const activeAt = (f) => E.doc.blocks.filter((b) => f >= frameOf(b.s) && f < frameOf(b.e));
  function selectAtPlayhead() {
    const here = activeAt(o.curFrame());
    if (!here.some((b) => b.id === E.block)) { E.block = here[0]?.id ?? null; E.el = null; E.word = null; E.wordEnd = null; }
  }
  const landed = (b) => Math.min(frameOf(b.e) - 1, frameOf(Math.max(...b.els.map((e) => E.doc.words[e.words[0]].s))) + Math.round(0.9 * fps()));
  function pickBlock(bid, seek = true) {
    E.block = bid; E.el = null; E.word = null; E.wordEnd = null;
    if (seek) { const b = B(); if (b && !activeAt(o.curFrame()).includes(b)) o.gotoFrame(Math.max(frameOf(b.s), landed(b))); }
    drawPanel(); drawTrack(); refreshInk(); followBlock();
  }
  function pickEl(eid) { E.el = eid; drawPanel(); drawOverlay(); }
  const wordRange = (b) => [Math.min(...b.els.map((e) => e.words[0])), Math.max(...b.els.map((e) => e.words[1]))];

  // ---------- panel ----------
  const opt = (v, t, cur) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`;
  const seg = (k, opts, v) => `<div class="cap-seg">${opts.map(([val, label, title]) => `<button data-set="${k}" data-val="${esc(val)}" class="${String(v) === String(val) ? 'on' : ''}" ${title ? `title="${esc(title)}"` : ''}>${label}</button>`).join('')}</div>`;
  const btn = (act, ic, label, extra = '') => `<button class="cap-btn" data-act="${act}" ${extra}>${svg(I[ic])}<span>${label}</span></button>`;
  function drawPanel() {
    if (!E.doc) return;
    const keepScroll = panel.querySelector('.cap-body')?.scrollTop || 0;
    const b = B(), e = EL(), list = sorted(), k = b ? list.indexOf(b) : -1;
    let h = `<div class="cap-bar">
      <div class="cap-nav"><button class="icon-btn" data-act="prevCap" title="Previous caption (PgUp)">${svg(I.prev, 16)}</button>
        <span>${b ? `Caption <b>${k + 1}</b> of ${list.length}` : `${list.length} captions`}</span>
        <button class="icon-btn" data-act="nextCap" title="Next caption (PgDn)">${svg(I.next, 16)}</button></div>
      <div class="spacer"></div>
      <button class="icon-btn" id="capUndo" title="Undo (${o.mod}+Z)">${icon('undo', 16)}</button><button class="icon-btn" id="capRedo" title="Redo (${o.mod}+Shift+Z)">${icon('redo', 16)}</button>
      <button class="btn sm" id="capSave" title="Save as a new version (${o.mod}+S)">Saved</button></div><div class="cap-body">`;
    if (!b) h += emptySection() + wordsSection(null);
    else if (e) h += lineSection(e, b);
    else h += captionSection(b) + wordsSection(b) + templatesSection();
    h += '</div>';
    panel.innerHTML = h;
    panel.querySelector('.cap-body').scrollTop = keepScroll;
    updateSaveState();
  }
  function emptySection() {
    const t = o.curFrame() / fps(), next = sorted().find((x) => x.s > t);
    return `<div class="cap-card cap-empty-card"><b>No caption at this moment</b><p>Click a caption on the track below, or jump to the next one.</p>
      ${next ? `<button class="btn sm" data-act="nextCap">Go to next caption</button>` : ''}</div>`;
  }
  function captionSection(b) {
    const lines = readingOrder(b);
    return `<div class="cap-card">
      <div class="cap-label">On screen <span class="dim">· click a line to style it</span></div>
      <div class="cap-lines">${lines.map((x) => `<button class="cap-line" data-el="${esc(x.id)}"><span class="cap-badge ${x.role === 'hero' ? 'hero' : ''}">${x.role === 'hero' ? 'Main' : 'Line'}</span><span class="cap-lt">${esc(x.text)}</span>${svg(I.next, 14)}</button>`).join('')}</div>
      <button class="cap-add" data-act="addLine">${svg(I.plus, 14)} Add a line</button></div>
    <div class="cap-card">
      <div class="cap-label">Timing</div>
      <div class="cap-time">
        <label><span>Starts</span><input type="number" step="0.01" data-b="s" value="${r3(b.s)}"><button class="icon-btn sm" data-act="startHere" title="Start at the playhead">${svg(I.start, 14)}</button></label>
        <label><span>Ends</span><input type="number" step="0.01" data-b="e" value="${r3(b.e)}"><button class="icon-btn sm" data-act="endHere" title="End at the playhead">${svg(I.end, 14)}</button></label>
      </div>
      <div class="cap-label">Animation</div>
      <select data-b="anim">${ANIMS.map(([v, t]) => opt(v, t, b.anim === 'flick' ? 'up' : b.anim)).join('')}</select>
      <div class="cap-actions">${btn('split', 'split', 'Split here', `title="Split this caption at the playhead (or at the selected word)"`)}${btn('merge', 'merge', 'Merge with next')}${btn('dup', 'copy', 'Duplicate')}${btn('del', 'trash', 'Delete', 'data-danger="1"')}</div>
      ${moreBlock(`<div class="cap-label">Track</div>${seg('track', [[0, 'Main'], [1, 'Second']], Math.min(1, b.track || 0))}
        <div class="cap-label">Sits over</div>${seg('aroll', [[true, 'Talking head'], [false, 'B-roll']], b.aroll)}`)}</div>`;
  }
  function wordsSection(b) {
    const W = E.doc.words, f = o.curFrame() / fps();
    let from, to;
    if (b) [from, to] = wordRange(b), to++;
    else { const c = Math.max(0, W.findIndex((w) => w.e >= f)); from = Math.max(0, c - 12); to = Math.min(W.length, c + 24); }
    const a = E.word, z = E.wordEnd ?? E.word, range = a != null && z !== a;
    let h = `<div class="cap-card"><div class="cap-label">${b ? 'Spoken words' : 'Words here'} <span class="dim">· click to jump · double-click to fix a typo</span></div><div class="cap-words-list">`;
    for (let i = from; i < to; i++) h += `<span class="cap-word ${a != null && i >= Math.min(a, z) && i <= Math.max(a, z) ? 'sel' : ''}" data-w="${i}">${esc(W[i].w)}</span>`;
    h += '</div>';
    if (a != null && !range) {
      const w = W[a];
      h += `<div class="cap-word-edit"><input class="cap-input" id="capWText" value="${esc(w.w)}" spellcheck="false" title="Fix the word: every line showing it follows">
        <span class="cap-nudge" title="Move this word's timing"><button class="btn sm" data-wn="-1">−1 frame</button><button class="btn sm" data-wn="1">+1 frame</button></span></div>`;
    }
    if (a != null) h += `<button class="btn sm cap-wide" data-act="newFromWords">${range ? 'Make a new caption from these words' : 'Make a new caption from this word'}</button>`;
    else if (!b) h += '<p class="cap-hint">Click a word, shift-click another to pick a range, then make a caption from it.</p>';
    return h + '</div>';
  }
  function lineSection(e, b) {
    const custom = !SWATCH[e.color];
    const what = e.role === 'hero' ? 'main word' : 'line';
    return `<div class="cap-card">
      <div class="cap-line-head"><button class="icon-btn" data-act="back" title="Back to the caption (Esc)">${svg(I.prev, 16)}</button>
        <span class="cap-badge ${e.role === 'hero' ? 'hero' : ''}">${e.role === 'hero' ? 'Main' : 'Line'}</span><span class="dim">in caption ${esc(b.id)}</span>
        <div class="spacer"></div><button class="icon-btn" data-act="delLine" title="Delete this line">${svg(I.trash, 15)}</button></div>
      <input class="cap-input big" id="capText" value="${esc(e.text)}" spellcheck="false" placeholder="Text">
      ${e.textLocked ? `<p class="cap-hint">Typed by hand. <button class="link" data-act="unlock">Use the spoken words again</button></p>` : ''}
    </div>
    <div class="cap-card">
      <div class="cap-label">Font</div>
      <div class="cap-two"><select data-e="font">${[...new Set([...FONTS, e.font])].map((f) => opt(f, f, e.font)).join('')}</select>
        <select data-e="weight">${WEIGHTS.map(([w, t]) => opt(w, t, e.weight)).join('')}</select></div>
      <div class="cap-label">Size</div>
      <div class="cap-slider"><input type="range" min="20" max="320" data-e="size" value="${e.size}"><input type="number" data-e="size" value="${e.size}"></div>
      <div class="cap-label">Colour</div>
      <div class="cap-colors">${Object.entries(SWATCH).map(([k, [v, n]]) => `<button data-col="${k}" class="${e.color === k ? 'on' : ''}" style="background:${v}" title="${n}"></button>`).join('')}
        ${custom ? `<button data-col="${esc(e.color)}" class="on" style="background:${esc(e.color)}"></button>` : ''}<label class="cap-custom" title="Pick any colour"><input type="color" id="capCustom" value="${/^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#ffffff'}"></label></div>
      <div class="cap-label">Background</div>
      ${seg('box', [['none', 'None'], ['pill', 'Pill'], ['bar', 'Box']], e.box)}
      <div class="cap-label">Letters</div>
      ${seg('case', [['none', 'Aa', 'As typed'], ['upper', 'AA', 'All caps'], ['lower', 'aa', 'Lower case']], e.case)}
    </div>
    <div class="cap-card">
      <div class="cap-label">Position <span class="dim">· drag it on the video, or use the arrow keys</span></div>
      <div class="cap-two">${seg('anchor', [['left', svg(I.alignL), 'Align left'], ['center', svg(I.alignC), 'Align centre'], ['right', svg(I.alignR), 'Align right']], e.anchor)}
        <button class="btn sm" data-act="centre" title="Move the whole caption to the middle of the frame">${svg(I.centre, 14)} Centre caption</button></div>
      <button class="btn sm cap-wide" data-act="styleAll">Use this look on every ${what}</button>
      ${moreBlock(`<div class="cap-two"><label class="cap-field"><span>X</span><input type="number" data-e="x" value="${Math.round(e.x)}"></label><label class="cap-field"><span>Y</span><input type="number" data-e="y" value="${Math.round(e.y)}"></label></div>
        <div class="cap-label">Letter spacing</div>
        <div class="cap-slider"><input type="range" min="-0.1" max="0.3" step="0.005" data-e="track" value="${e.track}"><input type="number" step="0.005" data-e="track" value="${e.track}"></div>
        <div class="cap-label">This line is the</div>${seg('role', [['hero', 'Main word'], ['lead', 'Supporting line']], e.role)}
        <div class="cap-label">Own animation</div>
        <div class="cap-two"><select data-e="animType">${opt('', 'Same as caption', '')}${ANIMS.map(([v, t]) => opt(v, t, e.anim?.type || '')).join('')}</select>
          <label class="cap-field"><span>Delay (frames)</span><input type="number" data-e="delay" value="${e.anim?.delay || 0}"></label></div>
        <div class="cap-label">Shows spoken words</div>
        <div class="cap-two"><label class="cap-field"><span>From #</span><input type="number" data-e="w0" value="${e.words[0]}" min="0" max="${E.doc.words.length - 1}"></label><label class="cap-field"><span>To #</span><input type="number" data-e="w1" value="${e.words[1]}" min="0" max="${E.doc.words.length - 1}"></label></div>
        <p class="cap-hint">“${esc(wordsText(E.doc, e.words[0], e.words[1]))}”</p>`)}
    </div>`;
  }
  const moreBlock = (body) => `<details class="cap-more" ${E.more ? 'open' : ''}><summary>More options</summary><div class="cap-more-body">${body}</div></details>`;
  function templatesSection() {
    const all = [...BUILTIN.map((t) => ({ ...t, builtin: true })), ...E.templates];
    return `<div class="cap-card"><div class="cap-label">Layouts <span class="dim">· re-flow this caption</span><div class="spacer"></div><button class="link" data-act="saveTpl">Save current</button></div>
      <div class="cap-tpls">${all.map((t, i) => `<button class="cap-tpl" data-tpl="${i}" title="${esc(t.name)}">${tplThumb(t)}<span>${esc(t.name)}</span>${t.builtin ? '' : `<i class="cap-tpl-del" data-tpl-del="${i - BUILTIN.length}" title="Delete layout">×</i>`}</button>`).join('')}</div></div>`;
  }
  // tiny schematic of a template: slots as bars in reading order, keyword gold
  function tplThumb(t) {
    return `<span class="cap-thumb">${t.slots.map((s) => `<i style="height:${Math.max(3, Math.round(s.size / 22))}px;width:${s.role === 'hero' ? 80 : 46}%;align-self:${s.x?.[0] === 'l' ? 'flex-start' : s.x?.[0] === 'r' ? 'flex-end' : 'center'};background:${s.box !== 'none' && s.box ? '#E8C38B' : s.color === 'gold' ? '#E8C38B' : s.color === 'navy' ? '#233D48' : '#EDEDED'}"></i>`).join('')}</span>`;
  }

  // ---------- panel events ----------
  panel.addEventListener('toggle', (ev) => { if (ev.target.matches?.('.cap-more')) E.more = ev.target.open; }, true);
  function stepCaption(d) {
    const list = sorted(); if (!list.length) return;
    const b = B(), t = o.curFrame() / fps();
    const k = b ? list.indexOf(b) + d : d > 0 ? list.findIndex((x) => x.s > t) : list.findLastIndex((x) => x.e <= t);
    if (k >= 0 && k < list.length) pickBlock(list[k].id);
  }
  function splitWord(b) {
    const [first, last] = wordRange(b), W = E.doc.words;
    if (E.word != null && E.word > first && E.word <= last) return E.word;
    const now = o.curFrame() / fps();
    for (let i = first + 1; i <= last; i++) if (W[i].s >= now - 0.5 / fps()) return i;
    throw new Error('Move the playhead to the word where the new caption should start.');
  }
  panel.addEventListener('click', async (ev) => {
    const t = ev.target;
    if (t.closest('#capSave')) return save();
    if (t.closest('#capUndo')) return undo();
    if (t.closest('#capRedo')) return redo();
    const wd = t.closest('[data-w]');
    if (wd) {
      const i = +wd.dataset.w;
      if (ev.shiftKey && E.word != null) E.wordEnd = i; else { E.word = i; E.wordEnd = null; o.gotoFrame(frameOf(E.doc.words[i].s)); }
      drawPanel(); drawTrack(); return;
    }
    const line = t.closest('[data-el]'); if (line) return pickEl(line.dataset.el);
    const s = t.closest('[data-set]');
    if (s) {
      const k = s.dataset.set, v = s.dataset.val;
      if (k === 'aroll') return edit(() => (B().aroll = v === 'true'));
      if (k === 'track') return edit(() => (B().track = +v));
      return edit(() => { EL()[k] = v; });
    }
    const col = t.closest('[data-col]'); if (col) return edit(() => (EL().color = col.dataset.col));
    const tp = t.closest('[data-tpl-del]');
    if (tp) { ev.stopPropagation(); const i = +tp.dataset.tplDel; const list = E.templates.filter((_, j) => j !== i); return saveTemplates(list); }
    const tb = t.closest('[data-tpl]');
    if (tb) { const all = [...BUILTIN, ...E.templates]; return edit(() => applyTemplate(B(), all[+tb.dataset.tpl], measure)); }
    const nudge = t.closest('[data-wn]');
    if (nudge) {
      const i = E.word, W = E.doc.words, d = +nudge.dataset.wn / fps();
      return edit(() => { const s0 = r3(W[i].s + d), e0 = r3(W[i].e + d); if ((W[i - 1] && s0 < W[i - 1].s) || (W[i + 1] && s0 > W[i + 1].s) || s0 < 0) throw new Error('Words must stay in order.'); W[i].s = s0; W[i].e = e0; });
    }
    const a = t.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act, b = B(), now = o.curFrame() / fps();
    if (act === 'prevCap') return stepCaption(-1);
    if (act === 'nextCap') return stepCaption(1);
    if (act === 'back') { E.el = null; drawPanel(); drawOverlay(); return; }
    if (act === 'startHere') edit(() => { if (now >= b.e) throw new Error('The playhead is after this caption\'s end.'); b.s = r3(now); });
    if (act === 'endHere') edit(() => { if (now <= b.s) throw new Error('The playhead is before this caption\'s start.'); b.e = r3(now); });
    if (act === 'split') edit(() => { const nb = splitBlock(E.doc, b.id, splitWord(b)); E.block = nb.id; E.el = null; E.word = null; E.wordEnd = null; });
    if (act === 'merge') edit(() => mergeNext(E.doc, b.id));
    if (act === 'dup') edit(() => { const nb = clone(b); nb.id = String(1 + Math.max(0, ...E.doc.blocks.map((x) => parseInt(x.id, 10) || 0))); nb.track = (b.track || 0) === 0 ? 1 : 0; E.doc.blocks.push(nb); E.block = nb.id; });
    if (act === 'del') { if (await confirmBox('Delete this caption?', { text: 'You can undo it.', action: 'Delete', danger: true })) edit(() => { E.doc.blocks = E.doc.blocks.filter((x) => x !== b); E.block = null; E.el = null; }); }
    if (act === 'addLine') edit(() => { const ids = new Set(b.els.map((x) => x.id)); let n = 1; while (ids.has('line' + n)) n++; const w0 = b.els[0].words;
      const low = Math.max(...b.els.map((x) => x.y + x.size / 2));
      b.els.push({ id: 'line' + n, role: 'lead', text: 'new line', textLocked: true, words: [...w0], font: 'Inter Tight', weight: 400, size: 62, track: -0.04, color: 'white', case: 'none', box: 'none', anchor: 'center', x: 540, y: Math.round(low + 50), z: b.els.length });
      E.el = 'line' + n; });
    if (act === 'delLine') edit(() => { if (b.els.length < 2) throw new Error('A caption needs at least one line. Delete the caption instead.'); b.els = b.els.filter((x) => x.id !== E.el); E.el = null; });
    if (act === 'unlock') edit(() => { const e = EL(); e.textLocked = false; e.text = wordsText(E.doc, e.words[0], e.words[1]); });
    if (act === 'centre') edit(() => { const xs = b.els.map((e) => { const { w } = measure(e); const l = e.x - w * { left: 0, center: 0.5, right: 1 }[e.anchor]; return [l, l + w]; });
      const dx = 540 - (Math.min(...xs.map((v) => v[0])) + Math.max(...xs.map((v) => v[1]))) / 2; b.els.forEach((e) => (e.x = Math.round(e.x + dx))); });
    if (act === 'styleAll') { const e = EL(); const n = E.doc.blocks.reduce((k, x) => k + x.els.filter((y) => y !== e && y.role === e.role && y.box === e.box).length, 0);
      if (await confirmBox(`Copy this style to the other ${n} ${e.role === 'hero' ? 'main words' : 'lines'}?`, { text: 'Font, weight, size, letter spacing, colour and letter case.', action: 'Copy style' }))
        edit(() => E.doc.blocks.forEach((x) => x.els.forEach((y) => { if (y !== e && y.role === e.role && y.box === e.box) ['font', 'weight', 'size', 'track', 'color', 'case', 'italic'].forEach((k) => (y[k] = e[k])); }))); }
    if (act === 'newFromWords') edit(() => { const a0 = Math.min(E.word, E.wordEnd ?? E.word), z0 = Math.max(E.word, E.wordEnd ?? E.word); const nb = newBlock(E.doc, a0, z0, b ? b.aroll : true); E.block = nb.id; E.el = null; E.word = null; E.wordEnd = null; });
    if (act === 'saveTpl') { const name = await promptBox('Name this layout'); if (name) { try { saveTemplates([...E.templates, captureTemplate(b, name, measure)]); } catch (e) { toast(e.message, true); } } }
  });
  async function saveTemplates(list) { try { E.templates = await api('PUT', '/api/caption-templates', list); drawPanel(); toast('Layouts saved.'); } catch (e) { toast(e.message, true); } }

  // number / text / select inputs: live while typing, one undo step per field focus
  let fieldPushed = null;
  panel.addEventListener('focusin', (ev) => { if (ev.target.matches('input,select')) fieldPushed = null; });
  panel.addEventListener('input', (ev) => onField(ev.target, false));
  panel.addEventListener('change', (ev) => onField(ev.target, true));
  panel.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('input:not([type=range])')) ev.target.blur(); });
  function onField(t, done) {
    if (t.id === 'capCustom') { if (done) edit(() => (EL().color = t.value)); return; }
    if (t.id === 'capWText') { if (done) edit(() => renameWord(E.doc, E.word, t.value.trim() || E.doc.words[E.word].w)); return; }
    if (t.id === 'capText') { stepEdit(() => { const e = EL(); e.text = t.value; e.textLocked = true; }); if (done) drawPanel(); return; }
    const b = B(), e = EL();
    if (t.dataset.b) {
      const k = t.dataset.b, v = t.value;
      if (k === 'anim') return edit(() => (b.anim = v));
      if (!done) return; return edit(() => { const n = +v; if (!Number.isFinite(n)) throw new Error('Enter a time in seconds.'); b[k] = r3(n); if (b.s >= b.e) throw new Error('A caption must end after it starts.'); });
    }
    if (t.dataset.e && e) {
      const k = t.dataset.e, v = t.value;
      if (k === 'font') return edit(() => (e.font = v));
      if (k === 'weight') return edit(() => (e.weight = +v));
      if (k === 'animType') return edit(() => { e.anim = { ...(e.anim || {}) }; if (v) e.anim.type = v; else delete e.anim.type; });
      if (k === 'delay') { if (done) edit(() => { e.anim = { ...(e.anim || {}), delay: Math.max(0, Math.round(+v || 0)) }; }); return; }
      if (k === 'w0' || k === 'w1') { if (!done) return; return edit(() => { const n = Math.round(+v), w = [...e.words]; w[k === 'w0' ? 0 : 1] = n;
        if (!(w[0] >= 0 && w[0] <= w[1] && w[1] < E.doc.words.length)) throw new Error('Word range out of order or out of the transcript.'); e.words = w; if (!e.textLocked) e.text = wordsText(E.doc, w[0], w[1]); }); }
      const n = +v; if (!Number.isFinite(n)) return;
      stepEdit(() => { e[k] = n; });
      panel.querySelectorAll(`[data-e="${k}"]`).forEach((x) => { if (x !== t) x.value = n; });
    }
  }
  // continuous edits (typing, sliders): one undo step per field focus, redraw only the frame
  function stepEdit(fn) { if (fieldPushed !== document.activeElement) { push(); fieldPushed = document.activeElement; } fn(); live(); updateSaveState(); }
  panel.addEventListener('dblclick', (ev) => { if (ev.target.closest('[data-w]')) { const i = panel.querySelector('#capWText'); if (i) { i.focus(); i.select(); } } });

  // ---------- frame overlay: boxes, drag to move (snaps), corners to resize, double-click to edit text ----------
  let drag = null;
  const scaleK = () => o.frame.clientWidth / o.compWidth();
  function drawOverlay(guides = []) {
    if (!E.open || !E.doc) { ov.innerHTML = ''; return; }
    const k = scaleK();
    ov.innerHTML = E.ink.map((x) => {
      const [bid, eid] = x.id.split('/'); const on = bid === E.block && eid === E.el;
      const el = on ? EL() : null;
      return `<div class="cap-box ${on ? 'on' : ''} ${bid === E.block ? 'inb' : ''}" data-ink="${esc(x.id)}" style="left:${x.l * k}px;top:${x.t * k}px;width:${(x.r - x.l) * k}px;height:${(x.b - x.t) * k}px">${on
        ? ['tl', 'tr', 'bl', 'br'].map((c) => `<i class="cap-handle ${c}" data-handle="${c}"></i>`).join('') + `<span class="cap-tag">${el ? `${el.size}px · ${esc(el.font)}` : ''}</span>` : ''}</div>`;
    }).join('') + guides.map((g) => g.x != null ? `<i class="cap-guide v" style="left:${g.x * k}px"></i>` : `<i class="cap-guide h" style="top:${g.y * k}px"></i>`).join('');
  }
  // Snap the moving box (composition px) to the frame centre and to the other lines of the same caption.
  function snapMove(box, dx, dy, self, free) {
    if (free) return { dx, dy, guides: [] };
    const bid = self.split('/')[0], others = E.ink.filter((x) => x.id !== self && x.id.startsWith(bid + '/'));
    const W = o.compWidth(), H = W * (o.frame.clientHeight / o.frame.clientWidth);
    const l = box.l + dx, r = box.r + dx, c = (l + r) / 2, t = box.t + dy, bm = box.b + dy, m = (t + bm) / 2;
    const xs = [[c, W / 2], ...others.flatMap((x) => [[l, x.l], [r, x.r], [c, (x.l + x.r) / 2]])];
    const ys = [[m, H / 2], ...others.flatMap((x) => [[m, (x.t + x.b) / 2]])];
    const best = (pairs) => pairs.reduce((a, [mine, to]) => (Math.abs(to - mine) < SNAP && (!a || Math.abs(to - mine) < Math.abs(a.d)) ? { d: to - mine, at: to } : a), null);
    const bx = best(xs), by = best(ys), guides = [];
    if (bx) { dx += bx.d; guides.push({ x: bx.at }); }
    if (by) { dy += by.d; guides.push({ y: by.at }); }
    return { dx, dy, guides };
  }
  ov.addEventListener('pointerdown', (ev) => {
    const box = ev.target.closest('[data-ink]');
    if (!box) { if (E.el) { E.el = null; drawPanel(); drawOverlay(); } return; }
    ev.preventDefault(); ev.stopPropagation();
    const [bid, eid] = box.dataset.ink.split('/');
    if (bid !== E.block || eid !== E.el) { E.block = bid; E.el = eid; drawPanel(); drawTrack(); drawOverlay(); }
    const e = EL(); if (!e) return;
    const k = scaleK(), x0 = ev.clientX, y0 = ev.clientY, start = { x: e.x, y: e.y, size: e.size }, corner = ev.target.closest('[data-handle]')?.dataset.handle;
    const ink = E.ink.find((x) => x.id === box.dataset.ink) || { l: e.x, r: e.x + measure(e).w, t: e.y, b: e.y };
    const w0 = Math.max(1, ink.r - ink.l);
    const boxEl = ov.querySelector(`[data-ink="${CSS.escape(box.dataset.ink)}"]`);
    push(); drag = { moved: false, box: { ...ink } };
    const move = (m) => {
      let dx = (m.clientX - x0) / k, dy = (m.clientY - y0) / k;
      if (!drag.moved && Math.hypot(dx, dy) * k < 3) return; drag.moved = true;
      if (corner) {
        const side = corner[1] === 'l' ? -1 : 1;
        const w = clamp(w0 + side * dx * (e.anchor === 'center' ? 2 : 1), w0 * 0.15, w0 * 8);
        e.size = Math.round(clamp(start.size * w / w0, 12, 400));
        const grew = w0 * (e.size / start.size) - w0; // keep the opposite edge where it was
        e.x = Math.round(e.anchor === 'left' && side < 0 ? start.x - grew : e.anchor === 'right' && side > 0 ? start.x + grew : start.x);
        const nl = e.anchor === 'center' ? ink.l - grew / 2 : side < 0 ? ink.l - grew : ink.l, sy = e.size / start.size, cy = (ink.t + ink.b) / 2, hh = (ink.b - ink.t) * sy / 2;
        drag.box = { l: nl, r: nl + w0 + grew, t: cy - hh, b: cy + hh };
        if (boxEl) Object.assign(boxEl.style, { left: nl * k + 'px', width: (w0 + grew) * k + 'px', top: (cy - hh) * k + 'px', height: hh * 2 * k + 'px' });
        const tag = boxEl?.querySelector('.cap-tag'); if (tag) tag.textContent = `${e.size}px · ${e.font}`;
      } else {
        if (m.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        const s = snapMove(ink, dx, dy, box.dataset.ink, m.altKey);
        e.x = Math.round(start.x + s.dx); e.y = Math.round(start.y + s.dy);
        drag.box = { l: ink.l + s.dx, r: ink.r + s.dx, t: ink.t + s.dy, b: ink.b + s.dy };
        if (boxEl) boxEl.style.transform = `translate(${s.dx * k}px, ${s.dy * k}px)`;
        ov.querySelectorAll('.cap-guide').forEach((g) => g.remove());
        if (s.guides.length) ov.insertAdjacentHTML('beforeend', s.guides.map((g) => g.x != null ? `<i class="cap-guide v" style="left:${g.x * k}px"></i>` : `<i class="cap-guide h" style="top:${g.y * k}px"></i>`).join(''));
      }
      live(); syncFields();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      const moved = drag.moved, at = E.ink.find((x) => x.id === box.dataset.ink); if (moved && at) Object.assign(at, drag.box); drag = null; // draw it where it was dropped until the new measurement arrives
      if (!moved || (e.x === start.x && e.y === start.y && e.size === start.size)) E.hist.pop();
      updateSaveState(); refreshInk(0); drawOverlay(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
  ov.addEventListener('dblclick', (ev) => { if (!ev.target.closest('[data-ink]')) return; const i = panel.querySelector('#capText'); if (i) { i.focus(); i.select(); } });
  function syncFields() { const e = EL(); if (!e) return; for (const k of ['x', 'y', 'size']) panel.querySelectorAll(`[data-e="${k}"]`).forEach((x) => { if (x !== document.activeElement) x.value = Math.round(e[k]); }); }

  // ---------- caption track + word row ----------
  const pct = (t) => (dur() ? (t / dur()) * 100 : 0);
  let drawnDur = 0; // the track is drawn in % of the duration, which arrives after the preview loads
  function drawTrack() {
    if (!E.doc) return;
    drawnDur = dur();
    inner.style.width = (E.zoom * 100) + '%';
    for (const row of inner.querySelectorAll('.cap-row')) {
      const track = +row.dataset.track;
      row.innerHTML = E.doc.blocks.filter((b) => (b.track || 0) === track || (track === 1 && (b.track || 0) > 1)).map((b) => {
        const text = readingOrder(b).map((e) => e.text).join(' ');
        return `<div class="cap-blk ${b.id === E.block ? 'on' : ''} ${b.aroll ? '' : 'broll'}" data-blk="${esc(b.id)}" style="left:${pct(b.s)}%;width:${pct(b.e - b.s)}%" title="${esc(text)} · ${b.s.toFixed(2)}–${b.e.toFixed(2)} s"><i class="cap-edge l" data-edge="s"></i><span>${esc(text)}</span><i class="cap-edge r" data-edge="e"></i></div>`;
      }).join('');
    }
    const a = E.word, z = E.wordEnd ?? E.word;
    tl.querySelector('#capWords').innerHTML = E.doc.words.map((w) => `<div class="cap-w ${a != null && w.id >= Math.min(a, z) && w.id <= Math.max(a, z) ? 'sel' : ''}" data-tw="${w.id}" style="left:${pct(w.s)}%;width:${pct(Math.max(w.e - w.s, 0.02))}%" title="${esc(w.w)} ${w.s.toFixed(3)}–${w.e.toFixed(3)}"><i class="cap-edge l" data-wedge="s"></i><span>${esc(w.w)}</span><i class="cap-edge r" data-wedge="e"></i></div>`).join('');
    drawHead();
  }
  function drawHead() { const h = tl.querySelector('#capHead'); if (h) h.style.left = pct(o.curFrame() / fps()) + '%'; }
  function followHead() {
    const x = inner.clientWidth * pct(o.curFrame() / fps()) / 100;
    if (x < scroll.scrollLeft + 40 || x > scroll.scrollLeft + scroll.clientWidth - 40) scroll.scrollLeft = x - scroll.clientWidth / 2;
  }
  function followBlock() {
    const b = B(); if (!b) return;
    const l = inner.clientWidth * pct(b.s) / 100, r = inner.clientWidth * pct(b.e) / 100;
    if (l < scroll.scrollLeft || r > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = (l + r) / 2 - scroll.clientWidth / 2;
  }
  tl.querySelector('#capZoom').addEventListener('click', (ev) => { const b = ev.target.closest('[data-z]'); if (!b) return; E.zoom = +b.dataset.z;
    tl.querySelectorAll('#capZoom button').forEach((x) => x.classList.toggle('on', x === b)); drawTrack(); followHead(); });
  // snap targets: word starts/ends, cuts, other captions' edges
  function snaps(except) {
    const t = [...E.doc.words.flatMap((w) => [w.s, w.e]), ...(E.doc.cuts || [])];
    E.doc.blocks.forEach((b) => { if (b.id !== except) t.push(b.s, b.e); });
    return t;
  }
  const secPerPx = () => dur() / inner.clientWidth;
  function snap(t, list, ev) { if (ev.altKey) return t; const tol = 7 * secPerPx(); let best = t, d = tol; for (const s of list) { if (Math.abs(s - t) < d) { d = Math.abs(s - t); best = s; } } return best; }
  inner.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    const blk = ev.target.closest('[data-blk]'), word = ev.target.closest('[data-tw]');
    const x0 = ev.clientX, sp = secPerPx();
    if (blk) {
      ev.preventDefault();
      const b = E.doc.blocks.find((x) => x.id === blk.dataset.blk), edge = ev.target.closest('[data-edge]')?.dataset.edge, s0 = b.s, e0 = b.e, list = snaps(b.id);
      let moved = false; push();
      if (b.id !== E.block) { E.block = b.id; E.el = null; blk.parentElement.parentElement.querySelectorAll('.cap-blk.on').forEach((x) => x.classList.remove('on')); blk.classList.add('on'); }
      const move = (m) => {
        const d = (m.clientX - x0) * sp; if (Math.abs(m.clientX - x0) > 3) moved = true; if (!moved) return;
        if (edge === 's') b.s = r3(clamp(snap(s0 + d, list, m), 0, b.e - 0.1));
        else if (edge === 'e') b.e = r3(clamp(snap(e0 + d, list, m), b.s + 0.1, dur()));
        else { let ns = snap(s0 + d, list, m); const ne = snap(e0 + d, list, m); if (Math.abs(ne - (e0 + d)) < Math.abs(ns - (s0 + d))) ns = ne - (e0 - s0); ns = clamp(ns, 0, dur() - (e0 - s0)); b.s = r3(ns); b.e = r3(ns + e0 - s0); }
        // move only this card while dragging; the full redraw waits for release
        blk.style.left = pct(b.s) + '%'; blk.style.width = pct(b.e - b.s) + '%';
        live(); updateSaveState();
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        if (!moved) { E.hist.pop(); pickBlock(b.id); return; }
        const overlap = E.doc.blocks.find((x) => x !== b && (x.track || 0) === (b.track || 0) && x.s < b.e - 1e-6 && x.e > b.s + 1e-6);
        if (overlap) toast('This caption now overlaps another one on the same track. Trim one, or move it to the second track (More options).', true);
        drawPanel(); drawTrack(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      return;
    }
    if (word) {
      ev.preventDefault();
      const i = +word.dataset.tw, W = E.doc.words, w = W[i], edge = ev.target.closest('[data-wedge]')?.dataset.wedge, s0 = w.s, e0 = w.e;
      let moved = false; push();
      const move = (m) => {
        const d = (m.clientX - x0) * sp; if (Math.abs(m.clientX - x0) > 3) moved = true; if (!moved || !edge) return;
        if (edge === 's') w.s = r3(clamp(s0 + d, W[i - 1] ? W[i - 1].s : 0, w.e - 0.01));
        else w.e = r3(clamp(e0 + d, w.s + 0.01, W[i + 1] ? Math.max(W[i + 1].e, w.s + 0.01) : dur()));
        word.style.left = pct(w.s) + '%'; word.style.width = pct(Math.max(w.e - w.s, 0.02)) + '%';
        live(); updateSaveState();
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        if (!moved || !edge) { E.hist.pop(); if (ev.shiftKey && E.word != null) E.wordEnd = i; else { E.word = i; E.wordEnd = null; } o.gotoFrame(frameOf(w.s)); }
        drawPanel(); drawTrack(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      return;
    }
    // empty track: seek
    const r = inner.getBoundingClientRect();
    o.gotoFrame(Math.round(clamp((ev.clientX - r.left) / r.width, 0, 1) * dur() * fps()));
  });

  // ---------- keyboard (first refusal while open) ----------
  function onKey(e) {
    if (!E.open || !E.doc) return false;
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return true; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return true; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return true; }
    if (typing) return false;
    if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); stepCaption(e.key === 'PageUp' ? -1 : 1); return true; }
    const el = EL();
    if (el && e.key.startsWith('Arrow')) {
      e.preventDefault(); const d = e.shiftKey ? 10 : 1;
      edit(() => { if (e.key === 'ArrowLeft') el.x -= d; if (e.key === 'ArrowRight') el.x += d; if (e.key === 'ArrowUp') el.y -= d; if (e.key === 'ArrowDown') el.y += d; }, 'none');
      syncFields(); return true;
    }
    if (e.key === 'Escape' && (E.el || E.word != null)) { E.el = null; E.word = null; E.wordEnd = null; drawPanel(); drawOverlay(); drawTrack(); return true; }
    return false;
  }

  // ---------- life cycle ----------
  let lastF = -1;
  return {
    async open() { E.open = true; panel.classList.remove('hidden'); ov.classList.remove('hidden'); tl.classList.remove('hidden'); if (!E.doc && !E.loading) await load(); else { live(); drawPanel(); drawTrack(); } followHead(); },
    close() { E.open = false; panel.classList.add('hidden'); ov.classList.add('hidden'); tl.classList.add('hidden'); ov.innerHTML = ''; },
    onFrame() {
      if (!E.open || !E.doc) return;
      if (dur() !== drawnDur) drawTrack(); const f = o.curFrame(); if (f === lastF) return; lastF = f;
      drawHead();
      if (o.playing()) { if (E.ink.length) { E.ink = []; drawOverlay(); } followHead(); return; }
      const before = E.block; selectAtPlayhead();
      if (before !== E.block) { drawPanel(); drawTrack(); }
      refreshInk();
    },
    onLayout() { if (E.open && E.doc && dur() !== drawnDur) drawTrack(); drawOverlay(); },
    onKey, dirty, discard() { E.doc = null; E.base = ''; media.setCaptions(null); },
    destroy() { clearTimeout(inkTimer); clearTimeout(inkLate); panel.remove(); ov.remove(); tl.remove(); },
  };
}
