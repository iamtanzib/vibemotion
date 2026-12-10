// Captions tab: edit the project's caption document (src/captions.json) on top of the live composition.
// Words: fix text, re-time on the word row. Captions: move / trim on the caption track, split at a word, merge, new
// caption from selected words, two tracks. Lines: text, style, layer order, entrance; drag and resize on the frame.
// Templates re-flow a caption. Every change shows live in the preview (no rebuild); Save makes a new version and
// writes src/captions.json back to the project folder.
import { BUILTIN, STYLE_KEYS, applyTemplate, captureTemplate, mergeNext, newBlock, readingOrder, renameWord, splitBlock, wordsText } from './caption-templates.js';

const FONTS = ['Inter Tight', 'Inter', 'Instrument Serif'];
const WEIGHTS = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold']];
const ANIMS = [['up', 'Rise up'], ['left', 'Slide from right'], ['right', 'Slide from left'], ['down', 'Drop down'], ['fade', 'Soft fade']];
const SWATCH = { white: '#FFFFFF', gold: 'linear-gradient(160deg,#F8E2BC,#E8C38B 50%,#C29256)', navy: '#233D48', cream: '#F6EBE2' };
const ZOOMS = [1, 2, 4, 8, 16];
const clone = (v) => JSON.parse(JSON.stringify(v));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r3 = (v) => Math.round(v * 1000) / 1000;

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
    doc: null, base: '', hist: [], fut: [], block: null, el: null, word: null, wordEnd: null, ink: [], zoom: 2, loading: false, open: false, saving: false, templates: [],
  };
  const fps = () => o.fps();
  const dur = () => o.duration();
  const B = () => E.doc && E.doc.blocks.find((b) => b.id === E.block);
  const EL = () => B() && B().els.find((e) => e.id === E.el);
  const dirty = () => !!E.doc && JSON.stringify(E.doc) !== E.base;

  // ---------- DOM ----------
  const panel = document.createElement('div'); panel.className = 'cap-panel hidden';
  o.panelHost.appendChild(panel);
  const ov = document.createElement('div'); ov.className = 'cap-ov hidden';
  o.frame.appendChild(ov);
  const tl = document.createElement('div'); tl.className = 'cap-tl hidden';
  tl.innerHTML = `<div class="cap-tl-bar"><span class="cap-tl-title">Captions</span><span class="dim" id="capTlHint">Drag a caption to move it, its edges to trim · drag word edges to re-time</span><div class="spacer"></div>
    <div class="seg small" id="capZoom">${ZOOMS.map((z) => `<button data-z="${z}" class="${z === E.zoom ? 'on' : ''}">${z}×</button>`).join('')}</div></div>
    <div class="cap-tl-scroll" id="capScroll"><div class="cap-tl-inner" id="capInner"><div class="cap-row" data-track="0"></div><div class="cap-row" data-track="1"></div><div class="cap-words" id="capWords"></div><div class="cap-head" id="capHead"></div></div></div>`;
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
    const ask = async () => { const ink = await media.ink(); E.ink = Array.isArray(ink) ? ink : []; drawOverlay(); };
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
    E.loading = true; panel.innerHTML = '<div class="cap-empty"><div class="spinner"></div>Loading captions…</div>';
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
    b.disabled = !dirty() || E.saving; b.textContent = E.saving ? 'Saving…' : dirty() ? 'Save captions' : 'Saved';
    const u = panel.querySelector('#capUndo'), r = panel.querySelector('#capRedo');
    if (u) u.disabled = !E.hist.length; if (r) r.disabled = !E.fut.length;
  }

  // ---------- selection ----------
  const frameOf = (t) => Math.round(t * fps());
  const activeAt = (f) => E.doc.blocks.filter((b) => f >= frameOf(b.s) && f < frameOf(b.e));
  function selectAtPlayhead() {
    const here = activeAt(o.curFrame());
    if (!here.some((b) => b.id === E.block)) { E.block = here[0]?.id ?? null; E.el = null; }
  }
  const landed = (b) => Math.min(frameOf(b.e) - 1, frameOf(Math.max(...b.els.map((e) => E.doc.words[e.words[0]].s))) + Math.round(0.9 * fps()));
  function pickBlock(bid, seek = true) {
    E.block = bid; E.el = null;
    if (seek) { const b = B(); if (b && !activeAt(o.curFrame()).includes(b)) o.gotoFrame(Math.max(frameOf(b.s), landed(b))); }
    drawPanel(); drawTrack(); refreshInk();
  }
  function pickEl(eid) { E.el = eid; drawPanel(); drawOverlay(); }

  // ---------- panel ----------
  const opt = (v, t, cur) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`;
  const seg = (k, opts, v) => `<div class="seg small cap-seg">${opts.map(([val, label]) => `<button data-set="${k}" data-val="${esc(val)}" class="${String(v) === String(val) ? 'on' : ''}">${esc(label)}</button>`).join('')}</div>`;
  function drawPanel() {
    if (!E.doc) return;
    const b = B(), e = EL();
    let h = `<div class="cap-bar"><button class="icon-btn" id="capUndo" title="Undo (${o.mod}+Z)">${icon('undo', 16)}</button><button class="icon-btn" id="capRedo" title="Redo (${o.mod}+Shift+Z)">${icon('redo', 16)}</button>
      <span class="dim">${E.doc.blocks.length} captions</span><div class="spacer"></div><button class="btn sm primary" id="capSave">Saved</button></div><div class="cap-body">`;
    h += wordsSection(b);
    if (!b) h += `<div class="cap-sec"><p class="muted">No caption at the playhead. Click one on the caption track, or select words above and press <b>New caption</b>.</p></div>`;
    else {
      const fr = (t) => (t * fps()).toFixed(0);
      h += `<div class="cap-sec"><div class="cap-h"><span class="chip">Caption ${esc(b.id)}</span><span class="dim">${b.s.toFixed(2)}–${b.e.toFixed(2)} s · f${fr(b.s)}–${fr(b.e)}</span></div>
        <div class="cap-grid2"><label>Start <input type="number" step="0.001" data-b="s" value="${r3(b.s)}"></label><label>End <input type="number" step="0.001" data-b="e" value="${r3(b.e)}"></label></div>
        <div class="cap-row-btns"><button class="btn sm" data-act="startHere">Start at playhead</button><button class="btn sm" data-act="endHere">End at playhead</button></div>
        <div class="cap-grid2"><label>Entrance <select data-b="anim">${ANIMS.map(([v, t]) => opt(v, t, b.anim === 'flick' ? 'up' : b.anim)).join('')}</select></label>
          <label>Track <select data-b="track">${[0, 1, 2].map((t) => opt(t, 'Track ' + (t + 1), b.track || 0)).join('')}</select></label></div>
        ${seg('aroll', [[true, 'A-roll'], [false, 'B-roll']], b.aroll)}
        <div class="cap-row-btns"><button class="btn sm" data-act="split" ${E.word == null ? 'disabled title="Select the first word of the new caption in Words"' : ''}>Split at word</button><button class="btn sm" data-act="merge">Merge with next</button><button class="btn sm" data-act="dup">Duplicate</button><button class="btn sm danger" data-act="del">Delete</button></div></div>`;
      h += `<div class="cap-sec"><div class="cap-h"><b>Layers</b><span class="dim">top first</span><div class="spacer"></div><button class="link" data-act="addLine">+ Line</button></div><div class="cap-layers">
        ${[...b.els].sort((x, y) => y.z - x.z).map((x) => `<div class="cap-layer ${x.id === E.el ? 'on' : ''}" data-el="${esc(x.id)}"><span class="cap-role ${x.role}">${x.role === 'hero' ? 'Key' : 'Line'}</span><span class="cap-lt">${esc(x.text)}</span>
          <button class="icon-btn sm" data-z="up" data-el="${esc(x.id)}" title="Bring forward">↑</button><button class="icon-btn sm" data-z="down" data-el="${esc(x.id)}" title="Send backward">↓</button></div>`).join('')}</div></div>`;
      if (e) h += elementSection(e, b);
      h += templatesSection();
    }
    h += '</div>';
    panel.innerHTML = h;
    updateSaveState();
    const sel = panel.querySelector('.cap-word.sel'); if (sel) sel.scrollIntoView({ block: 'nearest' });
  }
  function wordsSection(b) {
    const W = E.doc.words, f = o.curFrame() / fps();
    // the words around the selected caption (or the playhead): 40 before and after
    const centre = b ? b.els.reduce((a, x) => Math.min(a, x.words[0]), 1e9) : W.findIndex((w) => w.e >= f);
    const from = Math.max(0, (centre < 0 ? W.length : centre) - 40), to = Math.min(W.length, from + 100);
    const inB = (i) => b && b.els.some((x) => i >= x.words[0] && i <= x.words[1]);
    const a = E.word, z = E.wordEnd ?? E.word;
    let h = `<div class="cap-sec"><div class="cap-h"><b>Words</b><span class="dim">click · shift-click a range · double-click to fix</span></div><div class="cap-words-list">`;
    for (let i = from; i < to; i++) h += `<span class="cap-word ${inB(i) ? 'inb' : ''} ${a != null && i >= Math.min(a, z) && i <= Math.max(a, z) ? 'sel' : ''}" data-w="${i}">${esc(W[i].w)}</span>`;
    h += '</div>';
    if (a != null) {
      const w = W[a];
      h += `<div class="cap-word-edit"><input class="cap-wtext" id="capWText" value="${esc(w.w)}" spellcheck="false" title="Fix the word: every line showing it follows">
        <label>In <input type="number" step="0.001" data-w-time="s" value="${r3(w.s)}"></label><label>Out <input type="number" step="0.001" data-w-time="e" value="${r3(w.e)}"></label>
        <span class="cap-nudge"><button class="btn sm" data-wn="-1" title="Word 1 frame earlier">−1f</button><button class="btn sm" data-wn="1" title="Word 1 frame later">+1f</button></span>
        <button class="btn sm" data-act="newFromWords">New caption</button></div>`;
    }
    return h + '</div>';
  }
  function elementSection(e, b) {
    const custom = !SWATCH[e.color];
    return `<div class="cap-sec"><div class="cap-h"><span class="chip">${e.role === 'hero' ? 'Keyword' : 'Line'}</span>${seg('role', [['hero', 'Keyword'], ['lead', 'Line']], e.role)}<div class="spacer"></div><button class="link" data-act="delLine">Delete line</button></div>
      <input class="cap-text" id="capText" value="${esc(e.text)}" spellcheck="false">
      <div class="dim cap-small">${e.textLocked ? 'Typed by hand: word fixes do not change it. <button class="link" data-act="unlock">Use the spoken words</button>' : `Shows words ${e.words[0]}–${e.words[1]}: “${esc(wordsText(E.doc, e.words[0], e.words[1]))}”`}</div>
      <div class="cap-grid2"><label>From word <input type="number" data-e="w0" value="${e.words[0]}" min="0" max="${E.doc.words.length - 1}"></label><label>To word <input type="number" data-e="w1" value="${e.words[1]}" min="0" max="${E.doc.words.length - 1}"></label></div>
      <div class="cap-grid2"><label>Font <select data-e="font">${[...new Set([...FONTS, e.font])].map((f) => opt(f, f, e.font)).join('')}</select></label>
        <label>Weight <select data-e="weight">${WEIGHTS.map(([w, t]) => opt(w, t, e.weight)).join('')}</select></label></div>
      <div class="cap-slider"><span>Size</span><input type="range" min="20" max="320" data-e="size" value="${e.size}"><input type="number" data-e="size" value="${e.size}"></div>
      <div class="cap-slider"><span>Tracking</span><input type="range" min="-0.1" max="0.3" step="0.005" data-e="track" value="${e.track}"><input type="number" step="0.005" data-e="track" value="${e.track}"></div>
      <div class="cap-colors">${Object.entries(SWATCH).map(([k, v]) => `<button data-col="${k}" class="${e.color === k ? 'on' : ''}" style="background:${v}" title="${k}"></button>`).join('')}
        ${custom ? `<button data-col="${esc(e.color)}" class="on" style="background:${esc(e.color)}"></button>` : ''}<label title="Custom colour"><input type="color" id="capCustom" value="${/^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#ffffff'}"></label></div>
      ${seg('case', [['none', 'Aa'], ['upper', 'AA'], ['lower', 'aa']], e.case)} ${seg('box', [['none', 'No box'], ['pill', 'Pill'], ['bar', 'Bar']], e.box)}
      ${seg('anchor', [['left', 'Left edge'], ['center', 'Centre'], ['right', 'Right edge']], e.anchor)}
      <div class="cap-grid2"><label>X <input type="number" data-e="x" value="${Math.round(e.x)}"></label><label>Y <input type="number" data-e="y" value="${Math.round(e.y)}"></label></div>
      <div class="cap-row-btns"><button class="btn sm" data-act="centre">Centre block</button><button class="btn sm" data-act="styleAll">Same style on all ${e.role === 'hero' ? 'keywords' : 'lines'}</button></div>
      <div class="cap-grid2"><label>Entrance <select data-e="animType">${opt('', 'Caption default', '')}${ANIMS.map(([v, t]) => opt(v, t, e.anim?.type || '')).join('')}</select></label>
        <label>Delay (frames) <input type="number" data-e="delay" value="${e.anim?.delay || 0}"></label></div></div>`;
  }
  function templatesSection() {
    const all = [...BUILTIN.map((t) => ({ ...t, builtin: true })), ...E.templates];
    return `<div class="cap-sec"><div class="cap-h"><b>Templates</b><span class="dim">re-flow this caption</span><div class="spacer"></div><button class="link" data-act="saveTpl">Save as template</button></div>
      <div class="cap-tpls">${all.map((t, i) => `<button class="cap-tpl" data-tpl="${i}" title="${esc(t.name)}">${tplThumb(t)}<span>${esc(t.name)}</span>${t.builtin ? '' : `<i class="cap-tpl-del" data-tpl-del="${i - BUILTIN.length}" title="Delete template">×</i>`}</button>`).join('')}</div></div>`;
  }
  // tiny schematic of a template: slots as bars in reading order, keyword gold
  function tplThumb(t) {
    return `<span class="cap-thumb">${t.slots.map((s) => `<i style="height:${Math.max(3, Math.round(s.size / 22))}px;width:${s.role === 'hero' ? 80 : 46}%;align-self:${s.x?.[0] === 'l' ? 'flex-start' : s.x?.[0] === 'r' ? 'flex-end' : 'center'};background:${s.box !== 'none' && s.box ? '#E8C38B' : s.color === 'gold' ? '#E8C38B' : s.color === 'navy' ? '#233D48' : '#EDEDED'}"></i>`).join('')}</span>`;
  }

  // ---------- panel events ----------
  panel.addEventListener('click', (ev) => {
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
    const z = t.closest('[data-z]');
    if (z) { const b = B(), order = [...b.els].sort((x, y) => x.z - y.z), k = order.findIndex((x) => x.id === z.dataset.el), j = k + (z.dataset.z === 'up' ? 1 : -1);
      if (j >= 0 && j < order.length) edit(() => { [order[k], order[j]] = [order[j], order[k]]; order.forEach((x, i) => (x.z = i)); }); return; }
    const layer = t.closest('[data-el]'); if (layer && !t.closest('button')) return pickEl(layer.dataset.el);
    const s = t.closest('[data-set]');
    if (s) {
      const k = s.dataset.set, v = s.dataset.val;
      if (k === 'aroll') return edit(() => (B().aroll = v === 'true'));
      return edit(() => { EL()[k] = v; });
    }
    const col = t.closest('[data-col]'); if (col) return edit(() => (EL().color = col.dataset.col));
    const tp = t.closest('[data-tpl-del]');
    if (tp) { ev.stopPropagation(); const i = +tp.dataset.tplDel; const list = E.templates.filter((_, j) => j !== i); return saveTemplates(list); }
    const tb = t.closest('[data-tpl]');
    if (tb) { const all = [...BUILTIN, ...E.templates]; return edit(() => applyTemplate(B(), all[+tb.dataset.tpl], measure)); }
    const a = t.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act, b = B(), now = o.curFrame() / fps();
    if (act === 'startHere') edit(() => { if (now >= b.e) throw new Error('The playhead is after this caption\'s end.'); b.s = r3(now); });
    if (act === 'endHere') edit(() => { if (now <= b.s) throw new Error('The playhead is before this caption\'s start.'); b.e = r3(now); });
    if (act === 'split') edit(() => { const nb = splitBlock(E.doc, b.id, Math.min(E.word, E.wordEnd ?? E.word)); E.block = nb.id; E.el = null; });
    if (act === 'merge') edit(() => mergeNext(E.doc, b.id));
    if (act === 'dup') edit(() => { const nb = clone(b); nb.id = String(1 + Math.max(0, ...E.doc.blocks.map((x) => parseInt(x.id, 10) || 0))); nb.track = (b.track || 0) === 0 ? 1 : 0; E.doc.blocks.push(nb); E.block = nb.id; });
    if (act === 'del') { if (confirm(`Delete caption ${b.id}?`)) edit(() => { E.doc.blocks = E.doc.blocks.filter((x) => x !== b); E.block = null; E.el = null; }); }
    if (act === 'addLine') edit(() => { const ids = new Set(b.els.map((x) => x.id)); let n = 1; while (ids.has('line' + n)) n++; const w0 = b.els[0].words;
      b.els.push({ id: 'line' + n, role: 'lead', text: 'new line', textLocked: true, words: [...w0], font: 'Inter Tight', weight: 400, size: 62, track: -0.04, color: 'white', case: 'none', box: 'none', anchor: 'center', x: 540, y: (b.aroll ? 1135 : 960) + 120, z: b.els.length });
      E.el = 'line' + n; });
    if (act === 'delLine') edit(() => { if (b.els.length < 2) throw new Error('A caption needs at least one line. Delete the caption instead.'); b.els = b.els.filter((x) => x.id !== E.el); E.el = null; });
    if (act === 'unlock') edit(() => { const e = EL(); e.textLocked = false; e.text = wordsText(E.doc, e.words[0], e.words[1]); });
    if (act === 'centre') edit(() => { const xs = b.els.map((e) => { const { w } = measure(e); const l = e.x - w * { left: 0, center: 0.5, right: 1 }[e.anchor]; return [l, l + w]; });
      const dx = 540 - (Math.min(...xs.map((v) => v[0])) + Math.max(...xs.map((v) => v[1]))) / 2; b.els.forEach((e) => (e.x = Math.round(e.x + dx))); });
    if (act === 'styleAll') { const e = EL(); const n = E.doc.blocks.reduce((k, x) => k + x.els.filter((y) => y.role === e.role && y.box === e.box).length, 0);
      if (confirm(`Copy this font, weight, size, tracking, colour and case to all ${n} ${e.role === 'hero' ? 'keywords' : 'lines'} with the same box?`))
        edit(() => E.doc.blocks.forEach((x) => x.els.forEach((y) => { if (y !== e && y.role === e.role && y.box === e.box) ['font', 'weight', 'size', 'track', 'color', 'case', 'italic'].forEach((k) => (y[k] = e[k])); }))); }
    if (act === 'newFromWords') edit(() => { const a0 = Math.min(E.word, E.wordEnd ?? E.word), z0 = Math.max(E.word, E.wordEnd ?? E.word); const nb = newBlock(E.doc, a0, z0, b ? b.aroll : true); E.block = nb.id; E.el = nb.els[0].id; });
    if (act === 'saveTpl') { const name = prompt('Template name'); if (name) { try { saveTemplates([...E.templates, captureTemplate(b, name, measure)]); } catch (e) { toast(e.message, true); } } }
  });
  async function saveTemplates(list) { try { E.templates = await api('PUT', '/api/caption-templates', list); drawPanel(); toast('Templates saved.'); } catch (e) { toast(e.message, true); } }

  // number / text / select inputs: live while typing, one undo step per field focus
  let fieldPushed = null;
  panel.addEventListener('focusin', (ev) => { if (ev.target.matches('input,select')) fieldPushed = null; });
  panel.addEventListener('input', (ev) => onField(ev.target, false));
  panel.addEventListener('change', (ev) => onField(ev.target, true));
  function onField(t, done) {
    if (t.id === 'capCustom') { if (done) edit(() => (EL().color = t.value)); return; }
    if (t.id === 'capWText') { if (done) edit(() => renameWord(E.doc, E.word, t.value.trim() || E.doc.words[E.word].w)); return; }
    if (t.id === 'capText') { stepEdit(() => { const e = EL(); e.text = t.value; e.textLocked = true; }); if (done) drawPanel(); return; }
    const b = B(), e = EL();
    if (t.dataset.wTime) { if (!done) return; const i = E.word, W = E.doc.words, v = +t.value, k = t.dataset.wTime;
      return edit(() => { if (!Number.isFinite(v)) throw new Error('Enter a time in seconds.'); W[i][k] = r3(v); if (W[i].e < W[i].s) throw new Error('A word must end after it starts.'); if ((W[i - 1] && W[i].s < W[i - 1].s) || (W[i + 1] && W[i].s > W[i + 1].s)) throw new Error('Words must stay in order.'); }); }
    if (t.dataset.b) {
      const k = t.dataset.b, v = t.value;
      if (k === 'anim' || k === 'track') return edit(() => (b[k] = k === 'track' ? +v : v));
      if (!done) return; return edit(() => { const n = +v; if (!Number.isFinite(n)) throw new Error('Enter a time.'); b[k] = r3(n); if (b.s >= b.e) throw new Error('A caption must end after it starts.'); });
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
      if (done) drawPanel();
    }
  }
  // continuous edits (typing, sliders): one undo step per field focus, redraw only the frame
  function stepEdit(fn) { if (fieldPushed !== document.activeElement) { push(); fieldPushed = document.activeElement; } fn(); live(); updateSaveState(); drawOverlay(); }
  panel.addEventListener('dblclick', (ev) => { if (ev.target.closest('[data-w]')) { const i = panel.querySelector('#capWText'); if (i) { i.focus(); i.select(); } } });
  panel.addEventListener('click', (ev) => { const n = ev.target.closest('[data-wn]'); if (!n) return;
    const i = E.word, W = E.doc.words, d = +n.dataset.wn / fps();
    edit(() => { const s = r3(W[i].s + d), e = r3(W[i].e + d); if ((W[i - 1] && s < W[i - 1].s) || (W[i + 1] && s > W[i + 1].s) || s < 0) throw new Error('Words must stay in order.'); W[i].s = s; W[i].e = e; }); });

  // ---------- frame overlay: ink boxes, drag to move, corner to resize ----------
  function drawOverlay() {
    if (!E.open || !E.doc) { ov.innerHTML = ''; return; }
    const k = o.frame.clientWidth / o.compWidth();
    ov.innerHTML = E.ink.map((x) => {
      const [bid, eid] = x.id.split('/'); const on = bid === E.block && eid === E.el;
      return `<div class="cap-box ${on ? 'on' : ''} ${bid === E.block ? 'inb' : ''}" data-ink="${esc(x.id)}" style="left:${x.l * k}px;top:${x.t * k}px;width:${(x.r - x.l) * k}px;height:${(x.b - x.t) * k}px">${on ? '<i class="cap-handle" data-handle="1"></i>' : ''}</div>`;
    }).join('');
  }
  ov.addEventListener('pointerdown', (ev) => {
    const box = ev.target.closest('[data-ink]');
    if (!box) { if (E.el) { E.el = null; drawPanel(); drawOverlay(); } return; }
    ev.preventDefault(); ev.stopPropagation();
    const [bid, eid] = box.dataset.ink.split('/');
    if (bid !== E.block || eid !== E.el) { E.block = bid; E.el = eid; drawPanel(); drawTrack(); }
    const e = EL(); if (!e) return;
    const k = o.frame.clientWidth / o.compWidth(), x0 = ev.clientX, y0 = ev.clientY, start = { x: e.x, y: e.y, size: e.size }, resize = !!ev.target.closest('[data-handle]');
    const ink = E.ink.find((x) => x.id === box.dataset.ink), w0 = ink ? ink.r - ink.l : measure(e).w;
    push();
    const boxEl = ov.querySelector(`[data-ink="${CSS.escape(box.dataset.ink)}"]`);
    const move = (m) => {
      const dx = (m.clientX - x0) / k, dy = (m.clientY - y0) / k;
      if (resize) { e.size = Math.round(clamp(start.size * (w0 + dx * (e.anchor === 'center' ? 2 : 1)) / w0, 12, 400)); }
      else { e.x = Math.round(start.x + dx); e.y = Math.round(start.y + dy); if (m.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) e.y = start.y; else e.x = start.x; } }
      if (!resize && boxEl) boxEl.style.transform = `translate(${(e.x - start.x) * k}px, ${(e.y - start.y) * k}px)`;
      live(); syncFields();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (e.x === start.x && e.y === start.y && e.size === start.size) E.hist.pop(); updateSaveState(); refreshInk(); drawPanel(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
  function syncFields() { const e = EL(); if (!e) return; for (const k of ['x', 'y', 'size']) panel.querySelectorAll(`[data-e="${k}"]`).forEach((x) => (x.value = Math.round(e[k]))); }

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
        const hero = b.els.find((e) => e.role === 'hero') || b.els[0];
        return `<div class="cap-blk ${b.id === E.block ? 'on' : ''} ${b.aroll ? '' : 'broll'}" data-blk="${esc(b.id)}" style="left:${pct(b.s)}%;width:${pct(b.e - b.s)}%" title="${esc(b.els.map((e) => e.text).join(' / '))}"><i class="cap-edge l" data-edge="s"></i><span>${esc(hero.text)}</span><i class="cap-edge r" data-edge="e"></i></div>`;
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
      const move = (m) => {
        const d = (m.clientX - x0) * sp; if (Math.abs(m.clientX - x0) > 2) moved = true; if (!moved) return;
        if (edge === 's') b.s = r3(clamp(snap(s0 + d, list, m), 0, b.e - 0.1));
        else if (edge === 'e') b.e = r3(clamp(snap(e0 + d, list, m), b.s + 0.1, dur()));
        else { let ns = snap(s0 + d, list, m); const ne = snap(e0 + d, list, m); if (Math.abs(ne - (e0 + d)) < Math.abs(ns - (s0 + d))) ns = ne - (e0 - s0); ns = clamp(ns, 0, dur() - (e0 - s0)); b.s = r3(ns); b.e = r3(ns + e0 - s0); }
        live(); drawTrack(); updateSaveState();
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        if (!moved) { E.hist.pop(); pickBlock(b.id); return; }
        const overlap = E.doc.blocks.find((x) => x !== b && (x.track || 0) === (b.track || 0) && x.s < b.e - 1e-6 && x.e > b.s + 1e-6);
        if (overlap) { toast(`Caption ${b.id} now overlaps caption ${overlap.id} on the same track: move one to track 2 or trim it before saving.`, true); }
        E.block = b.id; drawPanel(); drawTrack(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      return;
    }
    if (word) {
      ev.preventDefault();
      const i = +word.dataset.tw, W = E.doc.words, w = W[i], edge = ev.target.closest('[data-wedge]')?.dataset.wedge, s0 = w.s, e0 = w.e;
      let moved = false; push();
      const move = (m) => {
        const d = (m.clientX - x0) * sp; if (Math.abs(m.clientX - x0) > 2) moved = true; if (!moved || !edge) return;
        if (edge === 's') w.s = r3(clamp(s0 + d, W[i - 1] ? W[i - 1].s : 0, w.e - 0.01));
        else w.e = r3(clamp(e0 + d, w.s + 0.01, W[i + 1] ? Math.max(W[i + 1].e, w.s + 0.01) : dur()));
        live(); drawTrack(); updateSaveState();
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
      drawHead(); if (!o.playing()) { const before = E.block; selectAtPlayhead(); if (before !== E.block) { drawPanel(); drawTrack(); } refreshInk(); } else { E.ink = []; drawOverlay(); followHead(); }
    },
    onLayout() { if (E.open && E.doc && dur() !== drawnDur) drawTrack(); drawOverlay(); },
    onKey, dirty, discard() { E.doc = null; E.base = ''; media.setCaptions(null); },
    destroy() { clearTimeout(inkTimer); clearTimeout(inkLate); panel.remove(); ov.remove(); tl.remove(); },
  };
}
