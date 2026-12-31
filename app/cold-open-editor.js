// The editor for cold opens (films made with the cold-open-code skill): the script on the left, the video in the middle, the settings of
// whatever is picked on the right and the timeline below. cold-open-doc.js reads and writes the page of the film, cold-open-motion.js knows
// his animations, cold-open-sound.js plays it; this file is only the screen.
// Words are picked, not lines: E.doc is the film, E.view the same film with the picked words cut out of their lines. Nothing moves by that,
// and it only becomes part of the film with the first change.
import { esc, icon, loader, modal, toast, MOD } from './ui.js';
import * as T from './cold-open-motion.js';
import { filmSound } from './cold-open-sound.js';

const W = 1920, H = 1080, clone = (v) => structuredClone(v), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const FACE = [['regular', 'Regular'], ['medium', 'Medium'], ['semibold', 'SemiBold'], ['bold', 'Bold']], WEIGHT = { regular: 400, medium: 500, semibold: 600, bold: 700, playfair: 700 };
const STYLE = [['Plain', 'plain', 'semibold', false], ['White box', 'box', 'semibold', true], ['Blue bar', 'bluebox', 'semibold', true], ['Glow', 'blue', 'playfair', false], ['Difference', 'diff', 'bold', false], ['Serif', 'plain', 'playfair', false], ['Money', 'money', 'bold', null], ['Capitals', 'plain', 'semibold', true]];
const SWATCH = [['White', '#ffffff'], ['Black', '#0b0b0b'], ['Blue', '#2563eb'], ['Light blue', '#3f8ff7'], ['Yellow', '#f2c14e'], ['Red', '#f0384b']], BOX = { box: '#ffffff', bluebox: '#2563eb', money: '#3985f1' };
const EASE = { Sharp: 'push', Dash: 'dash', Glide: 'glide', Calm: 'calm', Soft: 'soft', Even: 'even' }, BLUR = [['None', 0], ['Soft', 2.9], ['Heavy', 8.6]];
const GUESTS = { Online: ['James', 'Nastia', 'Shawn'], Studio: ['Tushar', 'Munnawar'] }, FACE_NO = ['James', 'Nastia', 'Shawn', 'Tushar', 'Munnawar'], KIT = '/api/cold-open/kit/';
const D_ = { cut: 'M6 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3', cx: 'M12 3v18M6 7h12v3.5H6zM8 13.5h8V17H8z', cy: 'M3 12h18M7 6v12h3.5V6zM13.5 8v8H17V8z', l: 'M4 3v18M8 7h11v3.5H8zM8 13.5h7V17H8z', r: 'M20 3v18M16 7H5v3.5h11zM16 13.5H9V17h7z', t: 'M3 4h18M7 8v11h3.5V8zM13.5 8v7H17V8z', b: 'M3 20h18M7 16V5h3.5v11zM13.5 16V9H17v7z', dh: 'M4 4v16M20 4v16M9.5 8h5v8h-5z', dv: 'M4 4h16M4 20h16M8 9.5h8v5H8z', grid: 'M4 4h16v16H4zM4 9.5h16M4 14.5h16M9.5 4v16M14.5 4v16', magnet: 'M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4zM6 8h4M14 8h4', group: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z', ungroup: 'M4 4h7v7H4zM13 13h7v7h-7z', plus: 'M12 5v14M5 12h14', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', left: 'M19 12H5M11 6l-6 6 6 6', right: 'M5 12h14M13 6l6 6-6 6', merge: 'M4 6h16M4 18h16M12 9v6M9 12l3 3 3-3',
  size: 'M3 19L8.5 5 14 19M5 14.5h7M18.5 8v11M16 10.5L18.5 8 21 10.5M16 16.5l2.5 2.5 2.5-2.5', space: 'M4 4v16M20 4v16M8 12h8M10 9.5L7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5', scale: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7', rotate: 'M19 12a7 7 0 11-2.5-5.4M17 2.5v4.5h-4.5', shadow: 'M4 4h12v12H4zM8 20h12V8', opacity: 'M12 4a8 8 0 100 16zM12 4a8 8 0 010 16', vol: 'M4 9.5v5h4l5 4v-13l-5 4zM16.5 9a4 4 0 010 6', mute: 'M4 9.5v5h4l5 4v-13l-5 4zM16.5 9.5l5 5M21.5 9.5l-5 5', all: 'M5 12l4 4L19 6', air: 'M3 5h18v14H3zM8 9h8v6H8z', back: 'M15 5l-7 7 7 7', note: 'M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1h-7l-5 4v-4H5a1 1 0 01-1-1V6a1 1 0 011-1zM8 9h8M8 12h5', text: 'M4 7V5h11v2M9.5 5v13M7 18h5M18 13v7M14.5 16.5h7', join: 'M9 15l6-6M11 6l1-1a4.2 4.2 0 016 6l-1 1M13 18l-1 1a4.2 4.2 0 01-6-6l1-1',
  style: 'M4 7V5h16v2M12 5v14M9 19h6', layouts: 'M4 5h16v14H4zM4 12h9M13 5v14', motion: 'M4 17c3-11 8-11 9-3s4 4 7-6', sound: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4', film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 12h4M16 12h4', mic: 'M12 4a3 3 0 00-3 3v4a3 3 0 006 0V7a3 3 0 00-3-3zM6 11a6 6 0 0012 0M12 17v3', music: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM19 16a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z', centre: 'M12 3v5M12 16v5M3 12h5M16 12h5M12 12h.01', pin: 'M9 9L4 4M4 8V4h4M15 15l5 5M20 16v4h-4M10 12h4M12 10v4', pout: 'M4 4l6 6M10 6v4H6M20 20l-6-6M14 18v-4h4', hold: 'M5 5h14v14H5z' };
const svg = (d, s = 17, w = 1.8) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const PLAY = 'M8 4.5l12 7.5-12 7.5z', PAUSE = 'M7 5h3v14H7zM14 5h3v14h-3z';
const bars = (list, step, mid, h) => list.map((v, i) => { const k = Math.max(0.4, v * h); return `M${((i + 0.5) * step).toFixed(1)} ${(mid - k).toFixed(1)}V${(mid + k).toFixed(1)}`; }).join('');
const WAVE = Object.fromEntries(T.SOUNDS.map((s) => [s.file, bars(s.peaks.map((v) => v / 99), 4, 20, 17)])), LONG = Object.fromEntries(T.SOUNDS.map((s) => [s.file, s.len]));
const CURVE = Object.fromEntries(Object.keys(EASE).map((n) => [n, Array.from({ length: 21 }, (_, i) => `${i ? 'L' : 'M'}${(i * 1.6).toFixed(1)} ${(26 - 26 * T.EASE[n](i / 20)).toFixed(1)}`).join('')]));
const GRID = [...Array.from({ length: 15 }, (_, i) => `M${(i + 1) * 120} 0V1080`), ...Array.from({ length: 8 }, (_, i) => `M0 ${(i + 1) * 120}H1920`)].join('');
const pieces = (text, by) => (by === 'word' ? text.split(' ').map((w, i, a) => (i < a.length - 1 ? w + ' ' : w)) : by === 'letter' ? [...text] : [text]);
let ruler; const wide = (text) => { ruler ??= document.createElement('canvas').getContext('2d'); ruler.font = "600 13px 'DM Sans'"; return ruler.measureText(text).width; };

export function createColdOpenEditor(o) {
  const { id, media, api } = o, review = o.frame.closest('.review'), main = o.frame.closest('.review-main');
  let D = null; // cold-open-doc.js, loaded with the skill's own layout engine
  const NONE = { kind: 'text', ids: [], words: [] };
  const E = { film: null, doc: null, view: null, sel: NONE, ids: [], html: '', hist: [], fut: [], tab: 'Style', way: 'In', sfx: 'All', where: 'Online', guest: null, to: 'Video', grid: false, snap: true, zoom: 1, cam: 0, scale: 100, spot: null, clip: null, trial: null, run: null, carry: null, menu: null, lines: [], drag: false, edit: null, layouts: [], stills: {}, waves: {}, open: false, loading: false, saving: false, hold: false }; // hold: a saved selection waits for its frame
  const fps = () => E.film.fps, now = () => o.curFrame(), dirty = () => !!E.film && E.html !== E.film.html;
  const clock = (f) => { const n = Math.round((f / fps()) * 10); return `${Math.floor(n / 600)}:${String(Math.floor(n / 10) % 60).padStart(2, '0')}.${n % 10}`; };

  // ---------- places on the page: every part is drawn as text, what its buttons do is kept beside it by number ----------
  const el = (cls, host, first) => { const x = Object.assign(document.createElement('div'), { className: cls + ' hidden' }); if (first) host.prepend(x); else host.append(x); return x; };
  const head = el('co-head', main, true), script = el('co-script', main), panel = el('co-panel', o.panelHost), ov = el('co-ov', o.frame), deck = el('co-time', o.trackHost), float = el('co-float', main), parts = [head, script, panel, ov, deck, float];
  const acts = new Map(parts.map((p) => [p, []])); let into = acts.get(panel), hot = null, clicked = null;
  const on = (x) => `data-h="${into.push(typeof x === 'function' ? { click: x } : x) - 1}"`; // click, down, dbl, over, out, input, change, key, blur; name = the same choice after the part was drawn again
  const start = (part) => { into = acts.get(part); into.length = 0; };
  const find = (t, kind) => { for (let e = t.closest?.('[data-h]'); e; e = e.parentElement?.closest('[data-h]')) { const x = acts.get(parts.find((p) => p.contains(e)))?.[e.dataset.h]; if (x && (!kind || x[kind])) return [x, e]; } return []; };
  const run1 = (kind) => (ev) => { const [x, e] = find(ev.target, kind); if (x) x[kind](ev, e); };
  for (const p of parts) {
    p.addEventListener('click', (ev) => { const [x, e] = find(ev.target, 'click'); if (x) { clicked = x.name || null; x.click(ev, e); } });
    p.addEventListener('pointerdown', (ev) => { if (E.menu && !ev.target.closest('.co-menu')) { E.menu = null; drawFloat(); } if (!ev.button) run1('down')(ev); });
    for (const [type, kind] of [['dblclick', 'dbl'], ['input', 'input'], ['change', 'change'], ['keydown', 'key'], ['focusout', 'blur']]) p.addEventListener(type, run1(kind));
    p.addEventListener('pointerover', (ev) => { if (ev.pointerType === 'touch' || E.drag) return; const [x, e] = find(ev.target, 'over'); if (e === hot) return; leave(); if (!x || (x.name && x.name === clicked)) return; clicked = null; hot = e; hot.leave = x.out; x.over(ev, e); });
    p.addEventListener('pointerleave', () => leave());
    p.addEventListener('contextmenu', (ev) => { if (!E.doc || ev.target.matches('input')) return; ev.preventDefault(); ev.stopPropagation(); openMenu(ev); });
  }
  function leave() { const e = hot; hot = null; e?.leave?.(e); }

  // ---------- what is picked ----------
  const all = (doc = E.view) => doc.blocks.flatMap((b) => b.lines.map((l) => ({ b, l }))), mineOf = (doc) => { const got = all(doc).filter((x) => E.ids.includes(x.l.id)); return got.sort((p, q) => p.b.s - q.b.s || D.reading(p.b).indexOf(p.l) - D.reading(q.b).indexOf(q.l)); }, mine = () => mineOf(E.view);
  const inOrder = (doc = E.view) => [...doc.blocks].sort((a, b) => a.s - b.s), activeAt = (f) => inOrder().filter((b) => f >= b.s && f < b.e), here = () => activeAt(now()).at(-1);
  const picked = () => mine().flatMap((m) => m.l.w || []).sort((a, b) => a - b), shot = () => E.sel.kind === 'shot' && E.film.shots.find((s) => s.id === E.sel.id), heardLine = () => E.sel.kind === 'sound' && D.lineOf(E.view, E.sel.id).l;
  const camsOf = (s) => D.camsOf(E.view, s.id), cam = () => shot() && camsOf(shot())[Math.min(E.cam, camsOf(shot()).length - 1)];
  // Cut the picked words out of a copy of the film. Without a cut the copy is the film itself.
  function derive() {
    const s = E.sel; E.view = E.doc; E.ids = [];
    if (s.kind === 'text') { const there = new Set(all(E.doc).map((x) => x.l.id)); E.ids = s.ids.filter((x) => there.has(x)); if (s.words.length) { const v = clone(E.doc); const got = D.loosen(E.film, v, s.words); if (all(v).length !== there.size) E.view = v; E.ids = [...new Set([...E.ids, ...got])]; } }
    if ((s.kind === 'shot' && !shot()) || (s.kind === 'sound' && !heardLine())) E.sel = NONE;
    E.scale = 100; E.spot = null;
  }
  // The picked lines as they are in the film: whole lines by name, cut ones by their words.
  function raw(ids = E.ids) { const out = { kind: 'text', ids: [], words: [] }; for (const x of ids) { const v = D.lineOf(E.view, x).l, d = D.lineOf(E.doc, x).l; if (d && same(d.w, v?.w)) out.ids.push(x); else if (v?.w) out.words.push(...v.w); } return out; }
  function select(sel, { stay = false } = {}) { E.menu = null; E.sel = sel; derive(); if (sel.kind === 'text' && !stay) show(); drawAll(); }
  function pick(ids, add, how) {
    const list = all(), more = ids.flatMap((x) => { const g = D.groupOf(D.lineOf(E.view, x).l); return g ? list.filter((y) => D.groupOf(y.l) === g).map((y) => y.l.id) : [x]; }), had = add ? E.ids : [];
    select(raw(add && more.every((x) => had.includes(x)) ? had.filter((x) => !more.includes(x)) : [...new Set([...had, ...more])]), how);
  }
  function pickWords(list, add, how) {
    const had = add ? picked() : [], next = add && list.every((i) => had.includes(i)) ? had.filter((i) => !list.includes(i)) : [...new Set([...had, ...list])];
    select({ kind: 'text', ids: add ? mine().filter((m) => !m.l.w?.length).map((m) => m.l.id) : [], words: next }, how);
  }
  const jump = (f) => whenReady(() => o.gotoFrame(clamp(Math.round(f), 0, E.film.total - 1))); // a jump made while the preview is still loading waits for it
  const whenReady = (fn) => (media.readyState >= 2 ? fn() : media.addEventListener('loadeddata', () => setTimeout(fn), { once: true }));
  // Go there only when the picked text is not fully on screen yet.
  function show() { const f = E.run?.quiet ? E.run.back : now(), hold = mine(); if (!hold.length || o.playing() || hold.every((m) => f < m.b.e && f >= D.landed(m.b, m.l) - 1 && f >= m.b.s)) return; const b = hold.at(-1).b; jump(Math.max(...hold.filter((m) => m.b === b).map((m) => D.landed(m.b, m.l)))); }

  // ---------- history, live preview, unsaved work ----------
  const keep = () => JSON.stringify([E.doc, E.sel, E.cam]), restore = (s) => { [E.doc, E.sel, E.cam] = JSON.parse(s); derive(); };
  let queued = false, draftTimer = 0;
  // While a shot is set up its opening blur is left out, or there would be nothing to see.
  const shown = () => { if (E.trial) return E.trial; if (E.edit) { const d = clone(E.view); D.setOp(D.lineOf(d, E.edit).l, 0); return d; } return shot() && media.paused && E.doc.cams.some((c) => c.blur) ? { ...E.doc, cams: E.doc.cams.map((c) => (c.blur ? { ...c, blur: null } : c)) } : null; };
  function live() {
    if (queued) return; queued = true;
    requestAnimationFrame(() => {
      queued = false; if (!E.doc || !E.open) return;
      try { if (!E.trial) { E.html = D.writeFilm(E.film, E.doc); sound.set(E.html); } const x = shown(); media.setFilm(x ? D.writeFilm(E.film, x) : E.html); } catch (e) { toast(e.message, true); return; }
      if (!E.trial) { saveState(); clearTimeout(draftTimer); draftTimer = setTimeout(draft, 600); }
    });
  }
  const DRAFT = 'vm-cold-open-' + id;
  function draft() { try { if (dirty()) localStorage.setItem(DRAFT, JSON.stringify(E.doc)); else localStorage.removeItem(DRAFT); } catch { /* storage full or blocked: only the safety copy is missing */ } }
  // One change. fn changes the film and may return the ids to pick, { words } to pick, or a whole selection.
  function settle(got) { if (Array.isArray(got)) E.sel = { kind: 'text', ids: got, words: [] }; else if (got?.words) E.sel = { ...NONE, words: got.words }; else if (got?.kind) E.sel = got; else if (E.sel.kind === 'text') E.sel = { kind: 'text', ids: [...E.ids], words: [] }; }
  function edit(fn, { stay = true } = {}) {
    if (!E.doc) return false; tryOff(); E.menu = null; const was = keep();
    try { E.doc = clone(E.view); settle(fn(E.doc)); D.writeFilm(E.film, E.doc); } catch (e) { restore(was); toast(e.message, true); drawAll(); return false; }
    E.hist.push(was); if (E.hist.length > 300) E.hist.shift(); E.fut = []; derive(); live(); if (!stay) show(); drawAll(); return true;
  }
  // A change that is being dragged: every move starts from the film as it was, and all of it is one step back.
  function gesture() {
    const was = keep(), base = clone(E.view), ids = [...E.ids], spot = E.spot, scale = E.scale; let moved = false;
    return {
      go(fn) { const doc = clone(base); E.ids = [...ids]; let got; try { got = fn(doc); D.writeFilm(E.film, doc); } catch { return false; } E.doc = doc; settle(got); const s = E.scale; derive(); E.spot = spot; E.scale = s; moved = true; live(); return true; },
      end() { if (!moved) { E.scale = scale; return false; } E.hist.push(was); E.fut = []; const s = E.scale; derive(); E.scale = s; drawAll(); return true; },
    };
  }
  function travel(from, to) { if (!from.length) return; tryOff(); to.push(keep()); restore(from.pop()); live(); drawAll(); }
  const undo = () => travel(E.hist, E.fut), redo = () => travel(E.fut, E.hist);
  const lines = (doc) => mineOf(doc), each = (fn, how) => edit((d) => { lines(d).forEach(({ b, l }) => fn(l, b, d)); }, how);
  const loose = (l) => { if (l.locked) throw new Error(`“${l.text}”: ${l.locked} Leave a note for Claude to change it.`); }, standing = (b, l) => { l.anim ??= { fn: 'pop', t: b.s, o: { y: 0, n: 1, sfx: l.cue ?? '' } }; delete l.cue; };
  const follow = (ev, move, click, end) => { // a drag, or a click when the pointer did not move
    ev.preventDefault(); if (document.activeElement !== ov.querySelector('.co-type')) document.activeElement?.blur?.(); const x0 = ev.clientX, y0 = ev.clientY; let moved = false; E.drag = true; leave();
    const mv = (m) => { if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 3) return; moved = true; move(m.clientX - x0, m.clientY - y0, m); }, up = (m) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); E.drag = false; if (moved) end?.(m); else if (m.type === 'pointerup') click?.(m); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };

  // ---------- playing ----------
  const sound = filmSound({ id, media, onError: () => toast('Changed sound effects can be heard after you save.'), onWaves: () => { if (E.doc) drawDeck(); } });
  // The preview answers a little later than it is told, so a new start waits for the pause of the last one (E.next).
  function begin(r) { E.run = r.plain ? null : r; E.want = true; jump(r.from); media.play(); }
  function queue(r) { if (media.paused) begin(r); else { E.next = r; media.pause(); } }
  function play(from, to, { loop = false, quiet = false, back = E.run?.quiet ? E.run.back : now() } = {}) { queue({ from: Math.max(0, Math.round(from)), to: Math.min(E.film.total - 1, Math.round(to)), loop, quiet, back }); }
  function halt() { const r = E.next?.quiet ? E.next : E.run; E.run = E.next = null; E.want = false; media.pause(); return r; }
  const toggle = () => { if (o.playing() && !E.run?.quiet) return halt(); tryOff(); const f = E.run?.quiet ? E.run.back : now(); queue({ plain: true, from: f >= E.film.total - 3 ? 0 : f }); };
  // Pointing at a choice shows it on the video. Nothing is changed until it is clicked.
  let soon = 0;
  function tryOn(fn, span) {
    clearTimeout(soon); if (o.playing() && !E.run?.quiet) return;
    soon = setTimeout(() => { const d = clone(E.view); let at; try { at = fn(d); D.writeFilm(E.film, d); } catch { return; } const back = E.run?.quiet ? E.run.back : now(); E.trial = d; live(); drawOverlay(); const s = span?.(d); if (s) play(s[0], s[1], { loop: true, quiet: true, back }); else { E.run = { quiet: true, back, still: true }; if (Number.isFinite(at)) jump(at); } }, 70);
  }
  function tryOff() { clearTimeout(soon); if (!E.trial) return; E.trial = null; const r = halt(); if (r) jump(r.back); live(); if (E.doc) drawOverlay(); }
  const spanOf = (doc, way) => { const m = lines(doc)[0]; if (!m) return null; const { b, l } = m, s = D.startOf(b, l); return way === 'Out' ? [Math.max(b.s, b.e - T.lengthOf(l, T.outOf(l)) - 9), b.e] : [Math.max(b.s, s - 2), Math.min(b.e - 1, s + T.lengthOf(l) + 12)]; };
  const again = (way) => setTimeout(() => { const s = E.view && !(o.playing() && !E.run?.quiet) && spanOf(E.view, way); if (s) play(s[0], s[1], { quiet: true }); }, 60);

  // ---------- load, save, export ----------
  async function load() {
    E.loading = true; script.innerHTML = `<div class="co-wait">${loader('Loading the film')}</div>`; drawHead();
    try {
      const [r, metrics, layouts] = await Promise.all([api('GET', `/api/projects/${id}/cold-open`), api('GET', KIT + 'metrics.json'), api('GET', KIT + 'layouts.json')]);
      D = await import('./cold-open-doc.js'); const { inkFrom } = await import('/api/cold-open/kit/layout.mjs');
      E.saved = r; E.film = D.readFilm(r.html, inkFrom(metrics)); E.doc = clone(E.film.doc); E.html = r.html; E.layouts = layouts; E.bare = new Set(r.bare); E.hist = []; E.fut = []; E.where = E.film.online ? 'Online' : 'Studio';
    } catch (e) { toast(`This film cannot be edited here. ${e.message}`, true); if (E.open) o.onNote(); return; } finally { E.loading = false; }
    if (!E.open) return;
    E.zoom = clamp(((E.film.total / fps()) * 145) / Math.max(300, deck.clientWidth - 62), 1, 40); type(); sound.set(E.html, true); let old = null;
    try { const d = localStorage.getItem(DRAFT); if (d) { old = keep(); E.doc = { mix: clone(E.film.doc.mix), ...JSON.parse(d) }; D.writeFilm(E.film, E.doc); E.hist.push(old); toast('Your unsaved changes from last time are back.', false, { label: 'Discard them', run: () => { undo(); draft(); } }); } } catch { localStorage.removeItem(DRAFT); E.doc = clone(E.film.doc); E.hist = []; }
    try { const at = JSON.parse(sessionStorage.getItem('vm-cold-open-at') || 'null'); if (at?.id === id) { sessionStorage.removeItem('vm-cold-open-at'); Object.assign(E, at.view); E.hold = true; whenReady(() => { o.gotoFrame(at.frame); E.hold = false; }); } } catch { /* storage blocked */ }
    derive(); drawAll(); if (E.hist.length) live(); stills(); waves();
  }
  // His typefaces as the film has them, for the script, the tiles and typing on the video.
  async function type() {
    if (document.getElementById('co-fonts')) return; const at = `/preview/${id}/files/assets/`, css = await fetch(at + 'kit.css').then((r) => r.text()).catch(() => ''), rules = css.match(/@font-face \{[^}]*\}/g) || [];
    document.head.append(Object.assign(document.createElement('style'), { id: 'co-fonts', textContent: rules.join('\n').replace(/url\("(?!https?:)([^"]+)"\)/g, `url("${at}$1")`) })); await Promise.all(['400', '500', '600', '700'].map((w) => document.fonts.load(`${w} 20px 'DM Sans'`)).concat(document.fonts.load("italic 700 20px 'Playfair Display'"))).catch(() => {}); if (E.doc && E.open) drawDeck();
  }
  // One picture per shot, taken from its own footage.
  async function stills() {
    const page = new DOMParser().parseFromString(E.film.html, 'text/html'), v = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', playsInline: true }), c = document.createElement('canvas'); c.width = 480; c.height = 270;
    const wait = (e) => new Promise((ok, no) => { const t = setTimeout(no, 8000); v.addEventListener(e, () => { clearTimeout(t); ok(); }, { once: true }); v.addEventListener('error', no, { once: true }); });
    for (const s of E.film.shots) {
      if (!E.open && !E.film) break; const x = page.getElementById(s.id)?.querySelector('video'); if (!x) continue;
      try { const src = `/preview/${id}/files/${x.getAttribute('src')}`; if (!v.src.endsWith(src)) { const ready = wait('loadeddata'); v.src = src; await ready; } const there = wait('seeked'); v.currentTime = +(x.dataset.mediaStart || 0) + (s.e - s.s) / fps() / 2; await there; c.getContext('2d').drawImage(v, 0, 0, 480, 270); E.stills[s.id] = c.toDataURL('image/jpeg', 0.75); drawDeck(); if (shot() === s && !E.drag) drawPanel(); } catch { /* the shot keeps its plain tile */ }
    }
    v.removeAttribute('src'); v.load();
  }
  async function waves() { const n = clamp(Math.round((E.film.total / fps()) * 14), 200, 900); for (const kind of ['voice', 'music']) { E.waves[kind] = bars(await sound.peaks(kind, E.film.total / fps(), n), 4, 20, 19); E.waves.wide = n * 4; if (E.doc && !E.drag) drawDeck(); } }
  async function save() {
    if (!E.doc || !dirty() || E.saving) return;
    tryOff(); E.saving = true; saveState();
    try {
      E.html = D.writeFilm(E.film, E.doc); const r = await api('PUT', `/api/projects/${id}/cold-open`, { html: E.html }), v = `Saved as V${r.version.versionNumber}.`;
      localStorage.removeItem(DRAFT); clearTimeout(draftTimer);
      try { sessionStorage.setItem('vm-cold-open-at', JSON.stringify({ id: r.version.id, frame: E.run?.quiet ? E.run.back : now(), view: { sel: E.sel, tab: E.tab, way: E.way, cam: E.cam, zoom: E.zoom, to: E.to, snap: E.snap, grid: E.grid } })); } catch { /* storage blocked */ }
      if (r.reason) toast(`${v} ${r.reason}`, true); else if (r.sound === 'failed') toast(`${v} The sound effects could not be rebuilt, so the old ones still play.`, true); else toast(r.sound === 'new' ? `${v} Sound effects rebuilt.` : v);
      o.onSaved(r.version);
    } catch (e) { toast(e.message, true); } finally { E.saving = false; saveState(); }
  }
  function saveState() { const b = head.querySelector('[data-save]'); if (b) { b.disabled = !dirty() || E.saving; b.textContent = E.saving ? 'Saving…' : dirty() ? 'Save' : 'Saved'; } for (const [k, list] of [['undo', E.hist], ['redo', E.fut]]) { const x = deck.querySelector(`[data-tool=${k}]`); if (x) x.disabled = !list.length; } }
  // One readable file with everything that was changed by hand. The user gives it to Claude themself.
  async function exportEdits() {
    try {
      const detail = await api('GET', `/api/projects/${id}`), label = (v) => `V${v.number}${v.name ? ' · ' + v.name : ''}`, list = detail.versions.filter((v) => v.source), known = list.some((v) => v.id === E.saved.before), mineV = list.find((v) => v.id === id);
      const m = modal(`<div class="m-head">Export my changes for Claude</div><div class="m-body upload-body"><p class="confirm-text">One file with every change you made by hand, before and after. Give it to a Claude session when you want it to learn from this film.</p>
        <label class="field-label">Compare with<select name="v">${known ? '' : `<option value="${E.saved.before}">The version before my changes</option>`}${list.map((v) => `<option value="${v.id}" ${v.id === E.saved.before ? 'selected' : ''}>${esc(label(v))}</option>`).join('')}</select></label><div class="co-exported"></div></div>
        <div class="m-foot"><div class="spacer"></div><button class="btn" data-no>Close</button><button class="btn primary" data-yes>Export</button></div>`), $ = (s) => m.el.querySelector(s);
      $('[data-no]').onclick = m.close;
      $('[data-yes]').onclick = async () => {
        try {
          const from = $('select').value, old = from === id ? E.film : D.readFilm((await api('GET', `/api/projects/${from}/cold-open`)).html, E.film.ink), option = $('select').selectedOptions[0].textContent;
          const out = D.describe({ name: detail.projectName, folder: E.saved.folder, version: { before: option, after: (mineV ? label(mineV) : 'this version') + (dirty() ? ' with unsaved changes' : '') }, before: old, film: E.film, doc: E.doc, soundNames: Object.fromEntries(Object.entries(T.KINDS).map(([k, [file]]) => [k, T.SOUNDS.find((s) => s.file === file).name])) });
          if (!out.count) throw new Error('Nothing is different from that version. Pick an older one.');
          const { file } = await api('POST', `/api/projects/${id}/cold-open/export`, { md: out.md }), ask = `Check this file and learn from my caption changes: ${file}`;
          $('.co-exported').innerHTML = `<p>${out.count} ${out.count === 1 ? 'shot' : 'shots'} changed. Paste this into Claude:</p><code>${esc(ask)}</code>`;
          $('[data-yes]').textContent = 'Copy'; $('[data-yes]').onclick = () => navigator.clipboard.writeText(ask).then(() => toast('Copied. Paste it into a Claude session.'), (e) => toast(e.message, true));
        } catch (e) { toast(e.message, true); }
      };
    } catch (e) { toast(e.message, true); }
  }

  // ---------- what can be done with the picked text ----------
  const told = (doc, b, list) => D.reading(doc.blocks.find((x) => x.key === b.key)).filter((l) => !list || l.w?.some((i) => list.includes(i))).map((l) => l.id), GO = { stay: false };
  const parts1 = () => { const seen = {}, out = []; for (const m of mine()) { const g = D.groupOf(m.l) || m.l.id; if (!seen[g]) out.push((seen[g] = [])); seen[g].push(m.l.id); } return out; };
  const A = {
    fresh(lo, hi) { edit((d) => { const split = D.owner(d, lo).b === D.owner(d, hi).b, b = D.blockFrom(E.film, d, lo, hi); return b && told(d, b, split ? D.wordsOf(b) : null); }, GO); },
    freshNow() { const p = picked(), s = fresh(); if (s) A.fresh(p[0], p.at(-1)); },
    split() { const f = now(), b = here(); if (!b) return toast('There is no text at the playhead to split.'); const w = D.wordsOf(b).find((i, k) => k && E.film.words[i].t >= f - 2); if (w === undefined) return toast('Put the playhead between two words of a block first.'); edit((d) => { const n = D.splitAt(E.film, d, w); return n && told(d, n); }, GO); },
    send(lo, hi, key) { edit((d) => D.moveWords(E.film, d, lo, hi, key), GO); }, carry(x, key) { edit((d) => { D.moveLine(E.film, d, x, key); return [x]; }, GO); },
    hop(dir) { const m = mine(), list = inOrder(), to = list[list.indexOf(m[0].b) + dir], p = picked(); if (to) p.length ? A.send(p[0], p.at(-1), to.key) : A.carry(m[0].l.id, to.key); },
    join(a, b) { edit((d) => { const x = d.blocks.find((q) => q.key === a), y = d.blocks.find((q) => q.key === b); return told(d, D.mergeBlocks(E.film, d, x, y)); }, GO); },
    addText() { let x; if (edit((d) => { x = D.addText(E.film, d, now()); return [x]; }, GO)) setTimeout(() => write(x), 120); },
    remove() { if (heardLine()) return edit((d) => { T.setSound(D.lineOf(d, E.sel.id).l, null); return NONE; }); if (mine().length) edit((d) => { D.removeLines(d, E.ids); return []; }); },
    copy() { if (mine().length) { E.clip = clone(mine().map((m) => m.l)); E.menu = null; drawFloat(); } }, cut() { if (mine().length) { A.copy(); A.remove(); } },
    paste() { if (E.clip) edit((d) => D.pasteLines(E.film, d, E.clip, now()), GO); }, dup() { const m = mine(); if (m.length) edit((d) => D.pasteLines(E.film, d, m.map((x) => x.l), now(), m.at(-1).b.key), GO); },
    all() { const b = mine()[0]?.b || here(); if (b) pick(b.lines.map((l) => l.id)); },
    group() { const m = mine(); if (m.length < 2) return; edit((d) => { const g = D.groupOf(m[0].l), n = g && m.every((x) => D.groupOf(x.l) === g) ? null : D.freshGroup(d); lines(d).forEach(({ l }) => D.setGroup(l, n)); }); },
    centre() { edit((d) => { const list = lines(d).map((m) => m.l); D.align(E.film, [list], { l: 0, t: 0, r: W, b: H }, 'cx'); D.align(E.film, [list], { l: 0, t: 0, r: W, b: H }, 'cy'); }); },
    // Video = the frame with its safe edge, Block = the other texts beside it, Picked = the picked texts among themselves.
    align(side) { const groups = parts1(); edit((d) => { const m = lines(d), rest = m[0].b.lines.filter((l) => !E.ids.includes(l.id)), of = (ids) => ids.map((x) => D.lineOf(d, x).l), list = m.map((x) => x.l), box = (x) => D.union(x.map((l) => D.seenBox(E.film, l))); if (E.to === 'Video') D.align(E.film, [list], { l: 96, r: 1824, t: 64, b: 1016 }, side); else if (E.to === 'Block' && rest.length) D.align(E.film, [list], box(rest), side); else D.align(E.film, groups.map(of), box(list), side); }); },
    spread(axis) { if (mine().length < 3) return toast('Pick three texts or more to space them evenly.'); edit((d) => D.spread(E.film, lines(d).map((m) => m.l), axis) && undefined); },
    nudge(x, y) { each((l) => { D.moveLines([l], x, y); }); },
    drop() { select(NONE, { stay: true }); },
  };
  // The picked words could be a block of their own: true, or 'join' when they come from several blocks.
  function fresh() { const m = mine(), p = picked(); if (!p.length) return false; const one = m.every((x) => x.b === m[0].b); if (!one) return p.length > 1 ? 'join' : false; const w = D.wordsOf(m[0].b); return p[0] > w[0] || p.at(-1) < w.at(-1); }

  // ---------- top bar ----------
  function drawHead() {
    start(head); head.innerHTML = `<button class="co-round" aria-label="Back to the folder" title="Back to the folder" ${on(() => o.onBack())}>${svg(D_.back, 16, 2)}</button><h1>${esc(o.title)}</h1><span class="co-dim">Version ${o.version}</span><span class="spacer"></span>
      <button class="co-round" aria-label="Export my changes for Claude" title="Export my changes for Claude" ${on(() => E.film && exportEdits())}>${icon('export', 17)}</button><button class="co-round" aria-label="Note for Claude" title="Notes for Claude" ${on(() => { tryOff(); if (!media.paused) halt(); o.onNote(true); })}>${svg(D_.note)}</button><button class="co-save" data-save title="Save as a new version (${MOD}S)" ${on(save)}>Saved</button>`; saveState();
  }

  // ---------- script: sweep to pick words, drag the picked words to another block ----------
  const lit = (l) => E.ids.includes(l.id);
  function sweep(ev, from, click) { // like marking text in a document
    const near = (x, y) => { let best = null, far = 1e9; for (const n of script.querySelectorAll('[data-word]')) { const r = n.getBoundingClientRect(), k = Math.max(r.top - y, 0, y - r.bottom) * 6 + Math.max(r.left - x, 0, x - r.right); if (k < far) { far = k; best = +n.dataset.word; } } return best; };
    const first = from ?? near(ev.clientX, ev.clientY), owned = new Set(E.doc.blocks.flatMap(D.wordsOf)); let last = null; if (first === null) return follow(ev, () => {}, click);
    follow(ev, (dx, dy, m) => { edge(m); const x = near(m.clientX, m.clientY); if (x === null || x === last) return; last = x; E.sel = { ...NONE, words: E.film.words.map((w) => w.i).filter((i) => i >= Math.min(first, x) && i <= Math.max(first, x) && owned.has(i)) }; derive(); drawScript(); drawOverlay(); }, click, () => { E.anchor = first; show(); drawAll(); });
  }
  const edge = (m) => { const list = script.querySelector('.co-list'), r = list?.getBoundingClientRect(); if (!r) return; if (m.clientY > r.bottom - 28) list.scrollTop += 8; if (m.clientY < r.top + 28) list.scrollTop -= 8; };
  function carry(ev, b, load, click) {
    follow(ev, (dx, dy, m) => { edge(m); const at = document.elementFromPoint(m.clientX, m.clientY), gap = at?.closest('[data-gap]')?.dataset.gap, card = at?.closest('[data-card]')?.dataset.card, r = main.getBoundingClientRect(); E.carry = { ...load, from: b.key, x: m.clientX - r.left, y: m.clientY - r.top, over: gap !== undefined ? 'gap:' + gap : card || null }; drawScript(); drawFloat(); }, click, () => {
      const c = E.carry, list = inOrder(), k = list.findIndex((x) => x.key === b.key); E.carry = null; drawScript(); drawFloat(); if (!c?.over) return;
      if (!c.over.startsWith('gap:')) { if (c.over !== b.key) c.unit ? A.carry(c.unit, c.over) : A.send(c.lo, c.hi, c.over); return; }
      if (c.unit) return; const g = +c.over.slice(4), w = D.wordsOf(b); if (g === k && c.lo > w[0]) A.fresh(c.lo, w.at(-1)); else if (g === k - 1 && c.hi < w.at(-1)) A.fresh(w[0], c.hi);
    });
  }
  function drawScript() {
    if (!E.doc) return; const scroll = script.querySelector('.co-list')?.scrollTop || 0, B = inOrder(), words = E.film.words, m = mine(), blk = m[0]?.b, one = m.length && m.every((x) => x.b === blk), whole = one && m.length === blk.lines.length, p = picked(), can = fresh(), c = E.carry, own = c ? B.findIndex((b) => b.key === c.from) : -1; start(script);
    const has = new Map(E.view.blocks.flatMap((b) => b.lines.flatMap((l) => (l.w || []).map((i) => [i, b])))), lost = words.filter((w) => w.t !== null && !has.has(w.i)), inB = (w) => B.find((b) => w.t >= b.s - 2 && w.t < b.e);
    const gapOk = (g) => c && !c.unit && ((g === own && c.lo > D.wordsOf(B[own])[0]) || (g === own - 1 && c.hi < D.wordsOf(B[own]).at(-1)));
    const way = !c?.over ? 0 : c.over.startsWith('gap:') ? (+c.over.slice(4) >= own ? 1 : -1) : Math.sign(B.findIndex((b) => b.key === c.over) - own), coming = !c || c.unit ? null : D.wordsOf(B[own]).filter((i) => (way > 0 ? i >= c.lo : way < 0 ? i <= c.hi : i >= c.lo && i <= c.hi)); if (c) c.words = coming;
    const free = (w, key) => `<button class="co-w off" title="Not on screen. Click to show it" ${on({ down: (ev) => { ev.stopPropagation(); ev.preventDefault(); edit((d) => D.showWord(E.film, d, w.i, key), GO); } })}>${esc(w.w)}</button>`;
    let h = ''; const between = (a, z) => { const list = lost.filter((w) => !inB(w) && w.t >= a && w.t < z); return list.length ? `<div class="co-lost">${list.map((w) => free(w, null)).join('')}</div>` : ''; };
    h += between(-1, B[0]?.s ?? 1e9);
    B.forEach((b, k) => {
      const act = one && blk === b, list = D.reading(b), items = [...list.map((l) => ({ l, at: l.w?.[0] ?? 1e6 })), ...lost.filter((w) => inB(w) === b).map((w) => ({ free: w, at: w.i }))], flat = [];
      for (const x of items) { if (x.free) flat.push(x); else if (x.l.w?.length && x.l.w.length === D.tokens(x.l.text).length) { const t = D.tokens(x.l.text); x.l.w.forEach((i, q) => flat.push({ l: x.l, i, at: i, text: t[q] })); } else flat.push({ l: x.l, i: x.l.w?.[0], at: x.at, text: x.l.text }); }
      flat.sort((x, y) => x.at - y.at); const onAt = (x) => x && !x.free && (coming ? x.i !== undefined && coming.includes(x.i) : lit(x.l));
      const html = flat.map((x, q) => {
        if (x.free) return free(x.free, b.key); const hit = onAt(x), join = `${onAt(flat[q - 1]) ? ' jl' : ''}${onAt(flat[q + 1]) ? ' jr' : ''}`, l = x.l, i = x.i;
        if (i === undefined) return `<button class="co-w own${hit ? ' on' + join : ''}" title="Added text. Drag to another block" ${on({ down: (ev) => { ev.stopPropagation(); carry(ev, b, { unit: l.id, text: l.text }, () => pick([l.id], ev.shiftKey || ev.metaKey || ev.ctrlKey)); }, dbl: () => write(l.id) })}>${esc(x.text)}</button>`;
        const click = (ev) => { if (ev.shiftKey && E.anchor !== undefined) { const a = Math.min(E.anchor, i), z = Math.max(E.anchor, i); return pickWords(words.map((w) => w.i).filter((w) => w >= a && w <= z && has.has(w))); } E.anchor = i; if (D.groupOf(l)) return pick([l.id], ev.metaKey || ev.ctrlKey); pickWords([i], ev.metaKey || ev.ctrlKey); };
        return `<button class="co-w${hit ? ' on' + join : ''}" data-word="${i}" title="${hit ? 'Drag to another block' : 'Click, or drag across words'}" ${on({ dbl: () => { const d = all(E.doc).find((y) => y.l.w?.includes(i)); if (d) pick([d.l.id]); }, down: (ev) => { ev.stopPropagation(); if (hit && one && !whole && p.length && !ev.shiftKey) carry(ev, b, { lo: p[0], hi: p.at(-1) }, click); else sweep(ev, i, click); } })}>${esc(x.text)}</button>`;
      }).join('');
      const gapOn = gapOk(k - 1), aim = c?.over === b.key && c.from !== b.key, soft = can === 'join' && m.some((x) => x.b === b), last = m.at(-1)?.b === b, pickAll = (ev) => pick(b.lines.map((l) => l.id), ev?.shiftKey || ev?.metaKey), prev = B[k - 1];
      const open = !c && (act || (can === 'join' && last)), quiet = (d, tip, go) => `<button class="quiet" title="${tip}" aria-label="${tip}" ${on(go)}>${svg(d, 16, 2)}</button>`;
      h += `${k ? `<div class="co-gap${gapOn ? ' aim' + (c.over === 'gap:' + (k - 1) ? ' over' : '') : ''}" data-gap="${k - 1}">${gapOn ? 'New block' : `<button aria-label="Join with the block above" title="Join with the block above" ${on(() => A.join(prev.key, b.key))}>${svg(D_.join, 14, 1.9)}</button>`}</div>` : ''}
        <div class="co-card${aim ? ' aim' : act || soft ? ' act' : ''}" data-card="${b.key}" ${on({ down: (ev) => { if (!ev.target.closest('.co-acts')) sweep(ev, null, () => pickAll()); } })}><div class="co-card-top" title="Pick the whole block" ${on({ down: (ev) => { ev.stopPropagation(); ev.preventDefault(); pickAll(ev); } })}><span>Block ${k + 1}</span><span>${clock(b.s)} – ${clock(b.e)}</span></div><div class="co-words">${html}</div>
        ${open && (can || act) ? `<div class="co-acts">${can ? `<button class="main" title="Put these words in one block (Enter)" ${on(A.freshNow)}>${svg(can === 'join' ? D_.merge : D_.plus, 16, 2)}${can === 'join' ? 'Make one block' : 'New block'}</button>` : ''}${act && k ? quiet(D_.up, 'Move to the block above', () => A.hop(-1)) : ''}${act && k < B.length - 1 ? quiet(D_.down, 'Move to the block below', () => A.hop(1)) : ''}</div>` : ''}</div>`;
      h += between(b.e, B[k + 1]?.s ?? 1e9);
    });
    script.innerHTML = `<div class="co-script-top"><span>${c ? 'Drop it on a block, or between two' : !words.length ? 'This film was saved without its words' : p.length > 1 && !whole ? 'Now drag them, or use the buttons' : 'Drag across words to pick them'}</span><button class="co-sq" aria-label="Add text" title="Add text" ${on(A.addText)}>${svg(D_.text)}</button></div><div class="co-list">${h || '<p class="co-dim">No text yet.</p>'}</div>`;
    const box = script.querySelector('.co-list'); box.scrollTop = scroll; if (!E.drag && !c && E.shownFor !== String(E.ids)) { E.shownFor = String(E.ids); box.querySelector('.act')?.scrollIntoView({ block: 'nearest' }); }
  }

  // ---------- on the video ----------
  const K = () => o.frame.clientWidth / W, at = (u) => `left:${u.l / 19.2}%;top:${u.t / 10.8}%;width:${(u.r - u.l) / 19.2}%;height:${(u.b - u.t) / 10.8}%`;
  // shortcut: type that rides on a moving camera (the opening of one film) shows its frame where it stands without the move, upgrade when more films do this
  function drawOverlay() {
    if (!E.doc || E.edit) return; start(ov); const f = now(), busy = o.playing() || E.trial, list = activeAt(f).flatMap((b) => b.lines.filter((l) => f >= D.startOf(b, l)).map((l) => ({ b, l, u: D.seenBox(E.film, l) }))), sel = list.filter((x) => lit(x.l)), many = E.ids.length > 1;
    let h = E.grid || E.moving ? `<svg class="co-grid" aria-hidden="true" viewBox="0 0 1920 1080"><path d="${GRID}" stroke-opacity=".3" stroke-width="1.5"/><path d="M960 0V1080M0 540H1920" stroke-opacity=".6" stroke-width="2"/><path d="M96 64H1824V1016H96Z" stroke-opacity=".6" stroke-width="2" stroke-dasharray="10 10"/></svg>` : '';
    if (!busy) h += list.map(({ l, u }) => `<button class="co-hit" data-u="${l.id}" aria-label="${esc(l.text)}" style="${at(u)}" ${on({ down: (ev) => { ev.stopPropagation(); if (ev.shiftKey || ev.metaKey || ev.ctrlKey) { ev.preventDefault(); return pick([l.id], true, { stay: true }); } if (!lit(l)) pick([l.id], false, { stay: true }); drag(ev); }, dbl: () => write(l.id) })}></button>`).join('');
    h += E.lines.map((g) => { const a = g.a ?? 0; return `<i class="co-guide${g.on ? ' on' : ''} ${g.x !== undefined ? 'v' : 'h'}" style="${g.x !== undefined ? `left:${g.x / 19.2}%;top:${a / 10.8}%;height:${((g.z ?? H) - a) / 10.8}%` : `top:${g.y / 10.8}%;left:${a / 19.2}%;width:${((g.z ?? W) - a) / 19.2}%`}"></i>`; }).join('');
    if (sel.length && !busy && !E.moving) {
      const u = D.union(sel.map((x) => x.u)), room = D.union(activeAt(f).filter((b) => sel.some((x) => x.b === b)).flatMap((b) => b.lines.map((l) => D.seenBox(E.film, l)))), can = fresh(), g = D.groupOf(sel[0].l), q = (d, tip, go, text = '', cls = '') => `<button class="${cls}" title="${tip}" aria-label="${tip}" ${on(go)}>${svg(d)}${text}</button>`;
      h += `<div class="co-frame${Math.min(u.r - u.l, (u.b - u.t) * 2) * K() < 90 ? ' small' : ''}" style="${at(u)}">${[[0, 0], [100, 0], [100, 100], [0, 100]].map(([x, y]) => `<button aria-label="Resize" style="left:${x}%;top:${y}%;cursor:${x === y ? 'nwse' : 'nesw'}-resize" ${on({ down: (ev) => { ev.stopPropagation(); resize(ev, u); } })}></button>`).join('')}</div>
        <div class="co-quick" style="left:clamp(130px, ${(u.l + u.r) / 38.4}%, calc(100% - 130px));${room.t > 150 ? `top:${room.t / 10.8}%;translate:-50% calc(-100% - 14px)` : `top:${Math.min(room.b, 930) / 10.8}%;translate:-50% 14px`}" ${on({ down: (ev) => ev.stopPropagation() })}>${can ? q(can === 'join' ? D_.merge : D_.plus, 'Put these words in one block', A.freshNow, can === 'join' ? 'Make one block' : 'New block', 'main') : ''}${many ? q(g ? D_.ungroup : D_.group, g ? 'Ungroup' : 'Group: always pick these together', A.group) : ''}${q(D_.centre, 'Centre in the video', A.centre)}${q(D_.copy, 'Duplicate', A.dup)}${q(D_.trash, 'Delete', A.remove)}</div>`;
    }
    ov.innerHTML = h;
  }
  const point = () => { const r = o.frame.getBoundingClientRect(); return { r, per: W / r.width }; };
  function marquee(ev, query, done) { // a box drawn around texts picks them
    const x0 = ev.clientX, y0 = ev.clientY, add = ev.shiftKey, r0 = main.getBoundingClientRect(); let hit = [];
    follow(ev, (dx, dy) => { const a = { l: Math.min(x0, x0 + dx), t: Math.min(y0, y0 + dy), r: Math.max(x0, x0 + dx), b: Math.max(y0, y0 + dy) }; hit = [...main.querySelectorAll(query)].filter((n) => { const r = n.getBoundingClientRect(); return r.right > a.l && r.left < a.r && r.bottom > a.t && r.top < a.b; }).map((n) => n.dataset.u); E.marq = { l: a.l - r0.left, t: a.t - r0.top, w: a.r - a.l, h: a.b - a.t }; drawFloat(); }, done, () => { E.marq = null; drawFloat(); hit = [...new Set(hit)]; pick(hit, add); });
  }
  ov.addEventListener('pointerdown', (ev) => { if (ev.button || !E.doc || ev.defaultPrevented || ev.target !== ov) return; ev.stopPropagation(); if (E.edit) return; if (o.playing()) return toggle(); marquee(ev, '.co-hit', A.drop); });
  o.frame.parentElement.addEventListener('pointerdown', (ev) => { if (E.open && E.doc && ev.target === o.frame.parentElement) { ev.preventDefault(); A.drop(); } });
  function resize(ev, u) {
    const { r, per } = point(), cx = r.left + (u.l + u.r) / 2 / per, cy = r.top + (u.t + u.b) / 2 / per, d0 = Math.max(4, Math.hypot(ev.clientX - cx, ev.clientY - cy)), g = gesture(), s0 = E.scale;
    follow(ev, (dx, dy, m) => { const k = clamp(Math.hypot(m.clientX - cx, m.clientY - cy) / d0, 0.05, 12); E.scale = s0 * k; g.go((d) => grow(d, k)); drawOverlay(); }, null, () => g.end());
  }
  const grow = (d, k) => { const list = lines(d).map((m) => m.l), u = D.union(list.map((l) => D.seenBox(E.film, l))); D.scaleLines(E.film, list, clone(list), k, (u.l + u.r) / 2, (u.t + u.b) / 2); };
  // Snap to the middle and the safe edge of the frame, and to the edges, middles, baselines and gaps of the other texts on screen.
  function drag(ev) {
    const f = now(), on1 = activeAt(f).flatMap((b) => b.lines.filter((l) => f >= D.startOf(b, l))).map((l) => ({ id: l.id, ...D.seenBox(E.film, l) })), me = on1.filter((r) => E.ids.includes(r.id)), rest = on1.filter((r) => !E.ids.includes(r.id)); if (!me.length) return; const box = D.union(me), { per } = point(), g = gesture(), mid = (r) => ({ x: (r.l + r.r) / 2, y: (r.t + r.b) / 2 }), c = mid(box);
    const base = new Set(me.map((r) => Math.round(r.base))).size === 1 ? me[0].base : null, lead = [...rest].sort((a, z) => z.b - z.t - (a.b - a.t))[0], xs = [{ at: 960, k: 'c' }, { at: 96, k: 'l' }, { at: 1824, k: 'r' }], ys = [{ at: 540, k: 'c' }, { at: 64, k: 't' }, { at: 1016, k: 'b' }];
    for (const r of rest) { const q = mid(r); xs.push({ at: r.l, k: 'l', r }, { at: r.r, k: 'r', r }, { at: q.x, k: 'c', r }, { at: r.r + 26, k: 'l', r }, { at: r.l - 26, k: 'r', r }); ys.push({ at: r.t, k: 't', r }, { at: q.y, k: 'c', r }, { at: r.b + 20, k: 't', r }, { at: r.t - 20, k: 'b', r }); if (r.base !== null) ys.push({ at: r.base, k: 'base', r }); }
    if (E.grid) for (let i = 1; i < 32; i++) { xs.push({ at: i * 60, k: 'l', far: 1 }); if (i < 18) ys.push({ at: i * 60, k: base === null ? 'b' : 'base', far: 1 }); }
    const snap = (list, val, d) => list.reduce((a, q) => { const v = val[q.k]; if (v === undefined || v === null) return a; const off = q.at - (v + d), k = Math.abs(off) + (q.far ? 4 : 0); return k < 13 && (!a || k < a.k) ? { k, off, q } : a; }, null);
    follow(ev, (dx, dy, m) => {
      let X = dx * per, Y = dy * per; if (m.shiftKey) { if (Math.abs(X) > Math.abs(Y)) Y = 0; else X = 0; } const free = m.metaKey || m.altKey || !E.snap, sx = !free && snap(xs, { l: box.l, r: box.r, c: c.x }, X), sy = !free && snap(ys, { t: box.t, b: box.b, c: c.y, base }, Y); if (sx) X += sx.off; if (sy) Y += sy.off;
      E.lines = lead ? [{ x: lead.l }, { x: lead.r }, { y: lead.t }, { y: lead.base ?? lead.b }] : []; if (sx) E.lines.push({ x: sx.q.at, on: 1, a: sx.q.r ? Math.min(sx.q.r.t, box.t + Y) - 30 : 0, z: sx.q.r ? Math.max(sx.q.r.b, box.b + Y) + 30 : H }); if (sy) E.lines.push({ y: sy.q.at, on: 1, a: sy.q.r ? Math.min(sy.q.r.l, box.l + X) - 40 : 0, z: sy.q.r ? Math.max(sy.q.r.r, box.r + X) + 40 : W });
      E.moving = true; g.go((d) => D.moveLines(lines(d).map((x) => x.l), X, Y)); drawOverlay();
    }, null, () => { E.lines = []; E.moving = false; g.end(); });
  }
  // Typing on the video, in the place of the text itself.
  function write(x) {
    const { b, l } = D.lineOf(E.view, x); if (!l || E.edit) return; if (l.locked === 'It holds more than text.') return toast(l.locked, true); tryOff(); if (o.playing()) halt(); if (!lit(l)) pick([x], false, { stay: true }); const f = now(); if (f < D.startOf(b, l) || f >= b.e) jump(D.landed(b, l));
    const line = D.lineOf(E.view, x).l, k = K(), ink = D.lineInk(E.film, line); E.edit = x; live();
    const t = Object.assign(document.createElement('span'), { className: 'co-type', contentEditable: 'plaintext-only', textContent: line.text, spellcheck: false }); t.setAttribute('role', 'textbox'); t.setAttribute('aria-label', 'Text'); t.style.cssText = `font: ${line.face === 'playfair' ? 'italic ' : ''}${WEIGHT[line.face]} ${line.px * k}px/1 ${line.face === 'playfair' ? "'Playfair Display'" : "'DM Sans'"}; letter-spacing: ${line.look === 'money' ? -0.075 : line.ls ?? -0.085}em; color: ${line.look === 'box' && !line.color ? '#0b0b0b' : line.color === 'dark' ? '#0b0b0b' : line.color || (line.look === 'blue' ? '#3f8ff7' : '#fff')}; ${line.look === 'box' ? `background: ${line.boxColor || '#fff'};` : ''} left: ${line.x * k}px; top: 0`;
    ov.replaceChildren(t); const mark = document.createElement('i'); mark.style.cssText = 'display:inline-block;width:0;height:0'; t.append(mark); const base = mark.getBoundingClientRect().bottom - t.getBoundingClientRect().top; mark.remove(); t.style.top = (line.y + ink.base) * k - base + 'px'; t.focus(); getSelection().selectAllChildren(t);
    const done = (keepIt) => { if (E.edit !== x) return; const s = t.textContent.replace(/\s+/g, ' ').trim(); E.edit = null; t.remove(); if (!keepIt || s === line.text) { live(); return drawAll(); } if (!s) return edit((d) => { D.removeLines(d, [x]); return []; }); if (!edit((d) => { const y = D.lineOf(d, x); D.setText(E.film, y.b, y.l, s); return [x]; })) live(); };
    t.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); done(ev.key === 'Enter'); } }); t.addEventListener('pointerdown', (ev) => ev.stopPropagation()); t.addEventListener('blur', () => done(true));
  }

  // ---------- floating things: the words being carried, the picking box, the menu ----------
  function drawFloat() {
    start(float); const c = E.carry, q = E.marq, m = E.menu;
    float.innerHTML = `${c ? `<div class="co-carry" style="left:${c.x + 10}px;top:${c.y + 8}px">${esc(c.words ? c.words.map((i) => E.film.words[i].w).join(' ') : c.text)}</div>` : ''}${q ? `<div class="co-marq" style="left:${q.l}px;top:${q.t}px;width:${q.w}px;height:${q.h}px"></div>` : ''}${m ? `<div class="co-menu" role="menu" style="left:${m.x}px;top:${m.y}px">${[...(fresh() ? [['New block', 'Enter', A.freshNow]] : []), ['Cut', MOD + 'X', A.cut], ['Copy', MOD + 'C', A.copy], ['Paste', MOD + 'V', A.paste], ['Duplicate', MOD + 'D', A.dup], ['Pick the whole block', MOD + 'A', A.all], ['Delete', '⌫', A.remove]].map(([t, k, go]) => `<button role="menuitem" ${on(() => { E.menu = null; drawFloat(); go(); })}><span>${t}</span><span>${k}</span></button>`).join('')}</div>` : ''}`;
  }
  function openMenu(ev) {
    if (!ev.target.closest('.co-script, .co-ov, .co-time')) return; const hit = ev.target.closest('[data-u],[data-word]'), x = hit?.dataset.u, w = hit?.dataset.word;
    if (w !== undefined) { if (!picked().includes(+w)) pickWords([+w]); } else if (x && !E.ids.includes(x)) pick([x], false, { stay: true });
    const r = main.getBoundingClientRect(); E.menu = { x: Math.min(ev.clientX - r.left, r.width - 230), y: Math.min(ev.clientY - r.top, r.height - 280) }; drawFloat();
  }

  // ---------- settings ----------
  // One number: drag it sideways, type it, or use the arrow keys. go(film, value) puts it in.
  let field = null;
  function num({ label = '', tip, value, step = 1, unit = '', dec = 0, d = null, go, after, span = 6 }) {
    const text = (v) => Number(v).toFixed(dec && v % 1 ? dec : 0) + unit, set = (v) => edit((x) => go(x, v)) && after?.();
    const h = on({ down: (ev, e) => { if (document.activeElement === e) return; const g = gesture(); follow(ev, (dx, dy, m) => { const v = value + dx * step * (m.shiftKey ? 10 : 1), r = 10 ** dec; const x = Math.round(v * r) / r; if (g.go((q) => go(q, x))) { const y = e.closest('.co-panel') && e; if (y) y.value = text(x); drawOverlay(); drawDeck(); } }, () => { e.focus(); e.select(); }, () => { if (g.end()) after?.(); }); },
      change: (ev, e) => { const v = parseFloat(e.value); if (Number.isFinite(v) && text(v) !== text(value)) set(v); else e.value = text(value); }, key: (ev, e) => { if (ev.key === 'Enter') { e.blur(); return; } if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return; ev.preventDefault(); field = tip; set(value + (ev.key === 'ArrowUp' ? 1 : -1) * step * (ev.shiftKey ? 10 : 1)); } });
    const input = `<input class="co-in" data-n="${esc(tip)}" aria-label="${esc(tip)}" value="${text(value)}" ${h}>`; return span ? `<label class="co-num s${span}" title="${esc(tip)}. Drag sideways or type">${d ? svg(d) : ''}${label ? `<span>${label}</span>` : ''}${input}</label>` : input;
  }
  const grid = (html, title = '') => `<div class="co-sec">${title ? `<h3>${title}</h3>` : ''}<div class="co-g">${html}</div></div>`;
  const seg = (list, value, go) => `<div class="co-seg s12">${list.map((n) => { const [k, t] = [].concat(n), v = t ?? k; return `<button aria-pressed="${k === value}" ${on(() => go(k))}>${v}</button>`; }).join('')}</div>`;
  const tile = (name, isOn, go, d, span = 4, tip = name) => `<button class="co-tile s${span}" aria-pressed="${!!isOn}" title="${esc(tip)}" aria-label="${esc(tip)}" ${on(go)}>${d ? svg(d, 18) : ''}${name}</button>`, ico = (tip, isOn, go, d, span = 2) => tile('', isOn, go, d, span, tip);
  const curves = (value, go) => Object.keys(EASE).map((n) => `<button class="co-tile curve s2" aria-pressed="${value === n}" title="${n}" aria-label="${n}" ${on(() => go(n))}><svg aria-hidden="true" width="34" height="28" viewBox="-2 -2 36 30" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${CURVE[n]}"/></svg></button>`).join('');
  const swatches = (value, go, label) => `<div class="co-colors s12">${SWATCH.map(([n, c]) => `<button aria-pressed="${value === c}" aria-label="${label}: ${n}" title="${n}" style="background:${c}" ${on(() => edit((d) => go(d, c)))}></button>`).join('')}<input type="color" aria-label="${label}: any colour" title="Any colour" value="${/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffcc00'}" ${(() => { let g = null; return on({ input: (ev, e) => { g ??= gesture(); g.go((d) => go(d, e.value)); }, change: () => { g?.end(); g = null; } }); })()}></div>`;
  const select1 = (label, value, options, go, span = 6) => `<select class="s${span}" aria-label="${label}" ${on({ change: (ev, e) => go(e.value) })}>${options.map(([k, t]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const kinds = [...new Set(T.SOUNDS.map((s) => s.group))];
  function waveTiles(l, go) {
    const cur = T.soundOf(l);
    return grid(seg(['All', ...kinds], E.sfx, (k) => { sound.quiet(); E.sfx = k; drawPanel(); })) + kinds.filter((g) => E.sfx === 'All' || g === E.sfx).map((g) => grid(T.SOUNDS.filter((s) => s.group === g).map((s) => `<button class="co-wave s6" aria-pressed="${cur.file === s.file}" title="${s.name}, ${s.len} seconds" ${on({ name: 'snd' + s.file, click: () => { go(s.file, cur.file ? cur.vol : -11); sound.listen(s.file, cur.file ? cur.vol : -11, panel.querySelector(`[data-file="${s.file}"]`)); }, over: (ev, e) => { if (!o.playing() || E.run?.quiet) sound.listen(s.file, cur.file ? cur.vol : -11, e, 90); }, out: () => sound.quiet() })} data-file="${s.file}"><span>${s.name}</span><svg aria-hidden="true" viewBox="0 0 136 40" preserveAspectRatio="none"><path d="${WAVE[s.file]}"/></svg><i data-sweep></i></button>`).join(''), E.sfx === 'All' ? g : '')).join('');
  }
  const colorOf = (l) => (l.color === 'dark' ? '#0b0b0b' : l.color || (l.look === 'box' ? '#0b0b0b' : l.look === 'blue' ? '#3f8ff7' : '#ffffff')).toLowerCase(), caps = (l) => l.text !== l.text.toLowerCase() && l.text === l.text.toUpperCase();
  const colorSet = (l, c) => { l.color = l.look === 'box' ? (c === '#0b0b0b' ? null : c) : c === '#ffffff' ? null : c === '#0b0b0b' && l.look === 'plain' ? 'dark' : c; };
  const isStyle = (l, [, look, face, up]) => l.look === look && (look === 'money' || (l.face === face && caps(l) === up)) && (look !== 'plain' || !l.color);
  function dress(d, s) { for (const { b, l } of lines(d)) { const [, look, face, up] = s; if (l.look !== look) loose(l); D.setLook(E.film, b, l, look); if (look !== 'money') { D.setFace(E.film, l, face); if (caps(l) !== up) D.setCase(E.film, b, l, up); l.color = null; } } }
  function styleTab(m, l0) {
    const box = D.union(m.map((x) => D.seenBox(E.film, x.l))), cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2, money = l0.look === 'money', each1 = (fn) => (d, v) => lines(d).forEach(({ b, l }) => fn(l, v, b)); E.spot ??= [cx, cy];
    return grid(STYLE.filter((s) => s[1] !== 'money' || m.every((x) => /\d/.test(x.l.text))).map((s) => `<button class="co-look s6 look-${s[1]}${s[2] === 'playfair' ? ' serif' : ''}" aria-pressed="${m.every((x) => isStyle(x.l, s))}" ${on({ name: 'st' + s[0], click: () => edit((d) => dress(d, s)), over: () => tryOn((d) => { dress(d, s); return Math.max(...lines(d).filter((x) => x.b === lines(d).at(-1).b).map((x) => D.landed(x.b, x.l))); }), out: tryOff })}><b>${s[3] ? s[0].toUpperCase() : s[0]}</b></button>`).join(''))
      + grid((money ? '' : select1('Font', l0.face === 'playfair' ? 'playfair' : 'dm', [['dm', 'DM Sans'], ['playfair', 'Playfair Display']], (v) => each((l) => D.setFace(E.film, l, v === 'playfair' ? 'playfair' : 'semibold'))) + (l0.face === 'playfair' ? select1('Weight', 'x', [['x', 'Bold italic']], () => {}) : select1('Weight', l0.face, FACE, (v) => each((l) => D.setFace(E.film, l, v)))))
        + num({ tip: 'Size', value: l0.px, d: D_.size, go: each1((l, v, b) => { v = clamp(v, 10, 700); D.reshape(E.film, l, () => { l.px = v; }, D.growsFrom(E.film, b, l), 'base'); }) }) + (money ? '' : num({ tip: 'Letter spacing', value: Math.round((l0.ls ?? -0.085) * 1000), d: D_.space, go: each1((l, v) => D.reshape(E.film, l, () => { l.ls = clamp(v, -200, 400) / 1000; }, 0.5, 'base')) }))
        + num({ tip: 'Shadow', value: D.shadowOf(l0), unit: '%', d: D_.shadow, go: each1((l, v) => D.setShadow(l, v)) }) + num({ tip: 'Opacity', value: D.opOf(l0), unit: '%', d: D_.opacity, go: each1((l, v) => D.setOp(l, v)) }) + (l0.look === 'box' ? num({ tip: 'Air around the text', value: Math.round(l0.air ?? E.film.set.boxAir(l0)), d: D_.air, span: 12, go: each1((l, v) => { if (l.look === 'box') l.air = clamp(v, 0, 200); }) }) : '')
        + (['plain', 'box', 'bluebox'].includes(l0.look) ? swatches(colorOf(l0), each1(colorSet), 'Text colour') : '') + (money ? '' : tile('Aa', !caps(l0), () => each((l, b) => D.setCase(E.film, b, l, false)), null, 6, 'As spoken') + tile('AA', caps(l0), () => each((l, b) => D.setCase(E.film, b, l, true)), null, 6, 'Capitals')), 'Text')
      + (BOX[l0.look] ? grid(swatches((l0.boxColor || BOX[l0.look]).toLowerCase(), each1((l, c) => { if (BOX[l.look]) l.boxColor = c === BOX[l.look] ? null : c; }), 'Box colour'), 'Box') : '')
      + grid(seg(['Video', 'Block', 'Picked'], E.to, (k) => { E.to = k; drawPanel(); }) + [['Left', 'l'], ['Centre', 'cx'], ['Right', 'r'], ['Top', 't'], ['Middle', 'cy'], ['Bottom', 'b']].map(([t, k]) => ico(t, false, () => A.align(k), D_[k])).join('') + ico('Same space between, across (3 or more)', false, () => A.spread('x'), D_.dh, 3) + ico('Same space between, down (3 or more)', false, () => A.spread('y'), D_.dv, 3) + ico('Show the grid', E.grid, () => { E.grid = !E.grid; drawPanel(); drawOverlay(); }, D_.grid, 3) + ico('Snap to other texts', E.snap, () => { E.snap = !E.snap; drawPanel(); }, D_.magnet, 3)
        + num({ label: 'X', tip: 'Across', value: Math.round(cx), go: (d, v) => D.moveLines(lines(d).map((x) => x.l), v - cx, 0) }) + num({ label: 'Y', tip: 'Down', value: Math.round(cy), go: (d, v) => D.moveLines(lines(d).map((x) => x.l), 0, v - cy) }) + (() => { const s0 = E.scale; return num({ tip: 'Scale', value: Math.round(s0), unit: '%', d: D_.scale, step: 0.5, go: (d, v) => { v = clamp(v, 5, 1200); grow(d, v / s0); E.scaleNext = E.scale = v; }, after: () => { E.scale = E.scaleNext; drawPanel(); } }); })() + num({ tip: 'Rotate', value: D.turnOf(l0), unit: '°', step: 0.5, dec: 1, d: D_.rotate, go: each1((l, v) => D.setTurn(l, v)) }), 'Align to');
  }
  // ----- layouts
  function layoutTab(blk) {
    const n = D.blockTokens(E.film, blk).length, fits = (q) => D.fitsLayout(E.film, blk, q), size = (q) => D.unitsOf(q).reduce((a, u) => a + u.text.split(/\s+/).length, 0);
    const list = E.layouts.filter((q) => (E.guest ? q.from === E.guest : GUESTS[E.where].includes(q.from))).map((q, i) => ({ q, i, off: !fits(q), far: Math.abs(size(q) - n) })).sort((a, b) => a.off - b.off || !!E.bare.has(a.q.id) - !!E.bare.has(b.q.id) || a.far - b.far || a.i - b.i);
    const face = (g) => `<button class="co-face" aria-pressed="${E.guest === g}" aria-label="${g || 'Everyone'}" title="${g || 'Everyone'}" ${on(() => { E.guest = g; drawPanel(true); })}>${g ? `<span>${g.slice(0, 2)}</span><img src="${KIT}faces.jpg" alt="" draggable="false" style="left:-${FACE_NO.indexOf(g) * 100}%">` : 'All'}</button>`;
    const wear = (q) => (d) => D.applyLayout(E.film, d, blk.key, q);
    return grid(seg(['Online', 'Studio'], E.where, (k) => { E.where = k; E.guest = null; drawPanel(true); }) + `<div class="co-faces s12">${[null, ...GUESTS[E.where]].map(face).join('')}</div>`)
      + grid(list.map(({ q, off }) => `<button class="co-pic s6" aria-pressed="${blk.as === q.id}" ${off ? 'aria-disabled="true"' : ''} title="${off ? `Needs ${D.unitsOf(q).length} words or more` : esc(`${q.from}: ${D.unitsOf(q).map((u) => u.text).join(' ')}`)}" ${on({ name: 'lay' + q.id, click: () => { if (!off) edit((d) => told(d, wear(q)(d)), GO); }, over: () => { if (!off) tryOn((d) => { const b = wear(q)(d), f = E.run?.quiet ? E.run.back : now(); return Math.max(f >= b.s && f < b.e ? f : 0, ...b.lines.map((l) => D.landed(b, l))); }); }, out: tryOff })}><span class="co-words2">${q.rows.map((r) => `<span class="${r.align}">${r.units.map((u) => `<i class="look-${u.look}${u.face === 'playfair' ? ' serif' : ''}" style="font-size:${clamp(u.size * 0.8, 7, 22)}px">${esc(u.caps ? u.text.toUpperCase() : u.text)}</i>`).join('')}</span>`).join('')}</span>${E.bare.has(q.id) ? '' : `<img src="${KIT}layouts/${q.id}.jpg" alt="" loading="lazy" draggable="false" data-pic="${q.id}">`}</button>`).join(''));
  }
  panel.addEventListener('error', (ev) => { if (ev.target.tagName !== 'IMG') return; if (ev.target.dataset.pic) E.bare.add(ev.target.dataset.pic); ev.target.remove(); }, true); // a few layouts have no picture: their words stand there instead
  // ----- how it moves
  const demos = {}, small = (v) => `${(v * 0.2).toFixed(1)}px`, soft = (v) => `${(v * 0.32).toFixed(1)}px`;
  function demo(e, name, once) {
    const x = demos[name]; if (!x || !e) return; const list = [...e.querySelectorAll('[data-p]')], frames = (fn) => Array.from({ length: x.total + 1 }, (_, f) => fn(f)), how = { duration: (x.total / 24) * 1000, ...(once === undefined ? { iterations: Infinity } : { delay: once }) }; calm(e);
    list.forEach((p, i) => p.animate(frames((f) => { const g = E.way === 'Out' ? Math.max(0, x.total - 4 - f) : f, a = T.M.motion(x.m, g + 0.001, E.way === 'Out' ? list.length - 1 - i : i, list.length, 24); return { transform: `translate(${small(a.x)}, ${small(a.y)}) scale(${a.s})`, opacity: clamp(a.o, 0, 1), filter: `blur(${soft(a.b)})`, color: a.tint > 0.02 ? `color-mix(in srgb, rgb(${T.M.blue(x.m)}) ${a.tint * 100}%, #fff)` : '#fff' }; }), how));
    if (x.wipe) e.querySelector('[data-box]').animate(frames((f) => ({ backgroundSize: `${T.EASE.Glide(f / x.wipe) * 100}% 100%` })), how);
  }
  const calm = (e) => e.querySelectorAll('[data-p], [data-box]').forEach((p) => p.getAnimations().forEach((a) => a.cancel()));
  let paraded = null, was = {};
  function motionTab(m, l0) {
    const out = E.way === 'Out', cur = out ? T.outName(l0) : T.nameOf(l0), a0 = out ? T.outOf(l0) : T.specOf(l0), still0 = out ? !l0.exit : cur === 'None', long = m.flatMap((x) => x.l.text.split(/\s+/)).filter((w) => w.length <= (out ? 8 : 6)).sort((a, b) => b.length - a.length)[0] || 'text', way = E.way, money = m.every((x) => /\d/.test(x.l.text));
    const wear = (name) => (d) => { for (const { b, l } of lines(d)) { loose(l); if (out) { if (T.OUT[name]) standing(b, l); T.leaveAs(l, name); } else { standing(b, l); D.setEnter(E.film, b, l, name); } } };
    const put = (change) => (d) => { for (const { b, l } of lines(d)) { loose(l); standing(b, l); if (out) T.tweakOut(l, change); else T.tweak(l, change, D.startOf(b, l)); } }, set = (change) => { if (edit(put(change))) again(way); };
    const tiles = (out ? Object.keys(T.OUT) : T.IN.filter((n) => n !== 'Money' || money)).map((name) => {
      const isOn = cur === name, a = isOn ? a0 : out ? { ...T.MOVE, n: 1, ...T.OUT[name] } : T.specOfName(name, 2), word = a.count ? '$50' : a.by === 'word' ? 'so good' : long, list = pieces(word, a.by), c = list.length, wipe = out ? 0 : name === 'Blue bar' ? 18 : name === 'Money' ? 27 : 0; demos[name] = { m: a, wipe, total: Math.ceil(Math.max(wipe, T.M.length(a, c))) + 16 };
      const ghost = (q) => `<span class="co-ghost" style="transform:translate(${small(a.x * q)}, ${small(a.y * q)}) scale(${1 + (a.s / 100 - 1) * q});opacity:${q > 0.6 ? 0.18 : 0.34};${a.blur > 1 ? `filter:blur(${soft(a.blur * q)});` : ''}${a.tint ? `color:rgb(${T.M.blue(a)})` : ''}">${esc(word)}</span>`;
      return `<button class="co-anim ${out ? 's4 tall' : 's3'}" data-demo="${name}" aria-pressed="${isOn}" ${on({ name: way + name, click: () => { if (edit(wear(name))) again(way); }, over: (ev, e) => { demo(e, name); tryOn(wear(name), (d) => spanOf(d, way)); }, out: (e) => { calm(e); tryOff(); } })}><span class="co-stage" style="font-size:${out ? 21 : word.length > 6 ? 16 : 18}px">${!wipe && (a.x || a.y || a.s !== 100) ? ghost(0.9) + ghost(0.45) : ''}<span data-box ${wipe ? `class="${name === 'Money' ? 'money' : 'bar'}"` : ''}>${list.map((s, i) => `<span data-p style="${a.flick ? `opacity:${[1, 0.2, 0.75, 0.1, 1, 0.5, 0.9][i % 7]}` : (name === 'Fade' && a.by === 'line') || (a.by !== 'line' && i > c / 2) ? 'opacity:.4' : ''}">${esc(s)}</span>`).join('')}</span></span>${name}</button>`;
    }).join('');
    let h = grid(seg([['In', 'Comes in'], ['Out', 'Goes out']], way, (k) => { E.way = k; drawPanel(true); })) + grid(tiles);
    const n1 = (label, tip, k, step, [lo, hi], unit = '', dec = 0, span = 6) => num({ label, tip, value: +a0[k].toFixed(1), step, unit, dec, span, go: (d, v) => put({ [k]: clamp(v, lo, hi) })(d), after: () => again(way) });
    // A switch, a slider and a number for one thing. off = the value that means it is not there.
    const bar = (label, tip, k, [lo, hi, step], { unit = '', off, first, min = lo, max = hi, drag = step, also = {}, back = {}, plain = false } = {}) => {
      const v = a0[k], isOn = off === undefined || v !== off, key = way + k; let g = null;
      return `<div class="co-bar s12${isOn ? ' on' : ''}" title="${tip}">${off === undefined ? `<span class="k">${label}</span>` : `<button role="switch" aria-checked="${isOn}" aria-label="${label}" ${on(() => { if (isOn) { was[key] = { [k]: v, ...Object.fromEntries(Object.keys(also).map((x) => [x, a0[x]])) }; set({ [k]: off, ...back }); } else { if (k === 'bounce') was[way + 'len'] = a0.n; set({ ...also, [k]: first, ...was[key] }); } })}><span><i></i></span>${label}</button>`}${isOn && !plain ? `<input type="range" aria-label="${tip}" min="${lo}" max="${hi}" step="${step}" value="${clamp(v, lo, hi)}" ${on({ input: (ev, e) => { g ??= gesture(); g.go(put({ [k]: +e.value })); const y = e.parentElement.querySelector('.co-in'); if (y) y.value = e.value + unit; }, change: () => { const did = g?.end(); g = null; if (did) again(way); } })}>${n1('', tip, k, drag, [min, max], unit, step < 1 ? 1 : 0, 0)}` : ''}</div>`;
    };
    if (!still0 && !a0.flick) {
      const far = Math.round(Math.hypot(a0.x, a0.y)) || 85, dir = (tip, d, x, y) => ico(tip, Math.sign(a0.x) === x && Math.sign(a0.y) === y, () => set({ x: x * far, y: y * far }), d, 3), from = out ? 'To the' : 'From the';
      const pad = { down: (ev, e) => { const r = e.getBoundingClientRect(), g = gesture(), dot = e.querySelector('.to'), line = e.querySelector('.way'), one = (p, lo, size) => { const d = ((p - lo) / size - 0.5) * 640; return Math.abs(d) < 14 ? 0 : Math.round(clamp(d, -300, 300)); }, go = (q) => { const x = one(q.clientX, r.left, r.width), y = one(q.clientY, r.top, r.height); g.go(put({ x, y })); dot.style.cssText = `left:${50 + x / 6.4}%;top:${50 + y / 6.4}%;opacity:1`; line.setAttribute('d', `M80 80L${80 + x / 4} ${80 + y / 4}`); }; follow(ev, (dx, dy, q) => go(q), (q) => { go(q); g.end(); again(way); }, () => { g.end(); again(way); }); } };
      h += grid(`<div class="co-pad s6${out ? ' short' : ''}" title="Drag to set where the text ${out ? 'goes' : 'comes from'}" ${on(pad)}><svg aria-hidden="true" viewBox="0 0 160 160" preserveAspectRatio="none"><path d="M80 0V160M0 80H160" stroke="#2F2F33" vector-effect="non-scaling-stroke"/><path class="way" d="M80 80L${80 + clamp(a0.x, -300, 300) / 4} ${80 + clamp(a0.y, -300, 300) / 4}" stroke="#4C63FF" stroke-width="2" stroke-dasharray="4 5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg><b>Aa</b><b class="to" style="left:${clamp(50 + a0.x / 6.4, 4, 96)}%;top:${clamp(50 + a0.y / 6.4, 4, 96)}%;opacity:${a0.x || a0.y ? 1 : 0}">Aa</b></div>`
        + dir(`${from} left`, D_.left, -1, 0) + dir(`${from} right`, D_.right, 1, 0) + dir(`${from} top`, D_.up, 0, -1) + dir(`${from} bottom`, D_.down, 0, 1) + n1('Frames', 'How long it takes', 'n', 0.2, [1, 90]) + (out ? '' : num({ label: 'Late', tip: 'Frames after the voice (minus = before)', value: Math.round(D.lateOf(E.film, m[0].b, l0)), step: 0.1, go: (d, v) => lines(d).forEach(({ b, l }) => { loose(l); standing(b, l); D.setLate(E.film, b, l, Math.round(clamp(v, -48, 48))); }), after: () => again(way) }))
        + bar('X', 'Across, in pixels', 'x', [-300, 300, 1], { min: -W, max: W }) + bar('Y', 'Down, in pixels', 'y', [-300, 300, 1], { min: -H, max: H }), out ? 'Goes to' : 'Comes from')
        + grid(bar('Blur', 'How much blur', 'blur', [0, 40, 0.5], { off: 0, first: 6, max: 100, drag: 0.1 }) + bar('Bounce', 'How far it bounces', 'bounce', [0, 100, 1], { unit: '%', off: 0, first: 35, also: { n: Math.max(20, a0.n) }, back: { n: was[way + 'len'] ?? 10, ring: 0 }, drag: 0.5 }) + bar('Fade', 'How many frames it fades', 'fade', [0, 30, 1], { off: 0, first: 6, max: 90, drag: 0.1 }) + bar('Zoom', out ? 'Size at the end' : 'Size at the start', 's', [0, 200, 1], { unit: '%', off: 100, first: 60, max: 400, drag: 0.5 }) + bar(out ? 'Blue end' : 'Blue start', out ? 'Turns blue as it goes' : 'Starts blue', 'tint', [0, 1, 1], { off: 0, first: 1, plain: true }), 'Add')
        + (l0.look === 'money' ? '' : grid(seg([['line', 'Line'], ['word', 'Words'], ['letter', 'Letters']], a0.by, (by) => set({ by, st: by === 'line' ? 0 : by === 'word' ? 4 : 1, lag: 0 })) + (a0.by === 'line' ? '' : bar('Gap', 'Frames between one and the next', 'st', [0, 12, 0.5], { max: 30, drag: 0.05 })), 'Moves as')) + (a0.bounce ? '' : grid(curves(a0.ease, (ease) => set({ ease })), 'Speed'));
    } else if (!still0) h += grid(n1('Frames', 'How long it takes', 'n', 0.2, [3, 90], '', 0, 12));
    return h + grid(tile('Use on every text', false, () => edit((d) => {
      if (!out && ['Money', 'Blue bar'].includes(cur)) throw new Error(`${cur} belongs to one text. Pick another animation to use it everywhere.`);
      for (const { b, l } of all(d)) { if (l.locked || (l.look === 'money' && !out) || l.id === l0.id) continue; if (out) { if (l0.exit) standing(b, l); l.exit = clone(l0.exit || null); continue; } standing(b, l); if (T.IN.includes(cur)) D.setEnter(E.film, b, l, cur); if (l0.anim?.fn === 'motion') T.tweak(l, a0, D.startOf(b, l)); }
    }), D_.all, 12));
  }
  const soundTab = (l0, go) => grid(tile('No sound', !T.soundOf(l0).file, () => go(null, -11), D_.mute, 6) + num({ tip: 'Volume', value: T.soundOf(l0).vol, unit: ' dB', dec: 1, step: 0.5, d: D_.vol, go: (d, v) => { const x = heardLine() ? [D.lineOf(d, E.sel.id).l] : lines(d).map((q) => q.l); x.forEach((l) => { const s = T.soundOf(l); if (s.file) { loose(l); T.setSound(l, s.file, +clamp(v, -60, 0).toFixed(1)); } }); if (E.sel.kind === 'sound') return E.sel; }, after: () => { const s = T.soundOf(heardLine() || mine()[0].l); sound.listen(s.file, s.vol); } })) + waveTiles(l0, go);
  // ----- a shot: camera and shade
  const camCss = (p) => `transform:translate(${p.x}%, ${p.y}%) scale(${p.s})`, poseAt = (c, q) => (c && !c.locked ? { s: c.from.s + (c.to.s - c.from.s) * q, x: c.from.x + (c.to.x - c.from.x) * q, y: c.from.y + (c.to.y - c.from.y) * q } : { s: 1, x: 0, y: 0 });
  function shotPanel(s) {
    const list = camsOf(s), c = cam(), k = c ? list.indexOf(c) : 0, dark = E.view.shades[s.id], pic = E.stills[s.id], img = (p) => (pic ? `<img src="${pic}" alt="" draggable="false" style="${camCss(p)}">` : ''), next = list[k + 1], ends = c && !c.locked ? [c.t, Math.max(c.t, Math.min(s.e, next?.t ?? s.e, c.t + Math.round(c.n * fps())) - 1)] : [s.s, s.e - 1];
    const the = (d) => { const got = D.camsOf(d, s.id); if (got[k]) return got[k]; const x = D.addCam(E.film, d, s); x.from = { s: 1, x: 0, y: 0 }; x.to = { s: 1, x: 0, y: 0 }; return x; }, pose = (side, change) => (d) => { D.changePose(d, the(d), side, change(the(d)[side])); }, replay = () => play(s.s, s.e - 1, { quiet: true });
    const view = (side, i) => `<button class="co-pic s6 cam" title="Drag the picture to move the camera" aria-label="Camera at the ${i ? 'end' : 'start'}" ${on({ down: (ev, e) => { const r = e.getBoundingClientRect(), g = gesture(), p = c ? c[side] : { s: 1, x: 0, y: 0 }; jump(ends[i]); follow(ev, (dx, dy) => { g.go(pose(side, () => ({ x: p.x + (dx / r.width) * 100, y: p.y + (dy / r.height) * 100 }))); const im = e.querySelector('img'); if (im && cam()) im.style.cssText = camCss(cam()[side]); }, () => {}, () => g.end()); } })}>${img(poseAt(c, i))}<span class="tag">${i ? 'End' : 'Start'}</span></button>`;
    const zoom = (side, i) => num({ tip: i ? 'Zoom at the end' : 'Zoom at the start', value: Math.round((c ? c[side].s : 1) * 1000) / 10, unit: '%', dec: 1, step: 0.25, d: D_.scale, go: (d, v) => pose(side, () => ({ s: clamp(v, 100, 300) / 100 }))(d), after: () => jump(ends[i]) });
    const move = (name, a, b, d) => tile(name, false, () => { if (edit((x) => { const q = the(x), low = Math.max(1, Math.min(q.from.s, q.to.s)), z = { ...q.from }; D.changePose(x, q, 'to', { ...z, s: low + b }); D.changePose(x, q, 'from', { ...z, s: low + a }); })) replay(); }, d);
    const kindsOf = [['left', 'Left'], ['right', 'Right'], ['bottom', 'Bottom'], ...(E.film.online && !dark.wall ? [] : [['wall', 'Wall']])], any = kindsOf.some(([x]) => dark[x]);
    const cams = (list.length > 1 ? grid(seg(list.map((x, i) => [i, `Move ${i + 1}`]), k, (i) => { E.cam = i; jump(list[i].t); drawAll(); })) : '');
    return cams + (c?.locked ? '<p class="co-hint">This camera move is written by hand in the code. Leave a note for Claude to change it.</p>' : grid(view('from', 0) + view('to', 1) + zoom('from', 0) + zoom('to', 1)) + grid(move('Push in', 0, 0.12, D_.pin) + move('Pull out', 0.12, 0, D_.pout) + move('Hold', 0, 0, D_.hold), 'Camera')
        + grid(curves(Object.keys(EASE).find((n) => EASE[n] === (c?.ease === 'wide' ? 'push' : c?.ease)), (n) => { if (edit((d) => { the(d).ease = EASE[n]; })) replay(); }), 'Speed'))
      + grid(kindsOf.map(([x, t]) => `<button class="co-pic ${kindsOf.length === 4 ? 's3' : 's4'} dark" aria-pressed="${dark[x]}" title="${t}" aria-label="Darken: ${t}" ${on(() => edit((d) => { d.shades[s.id][x] = !d.shades[s.id][x]; }))}>${img(poseAt(c, 0.5))}<i class="${x}"></i></button>`).join('') + (any ? num({ tip: 'How dark', value: dark.dark, unit: '%', step: 0.5, d: D_.shadow, span: 12, go: (d, v) => { d.shades[s.id].dark = Math.round(clamp(v, 0, 100)); } }) : ''), 'Darken a side')
      + (c && !c.locked ? grid(num({ label: 'Starts', tip: 'Frames into the shot when the move starts', value: c.t - s.s, step: 0.2, go: (d, v) => { const x = the(d), low = k ? list[k - 1].t + 2 : s.s; x.t = Math.round(clamp(s.s + v, low, (next?.t ?? s.e) - 2)); } }) + num({ label: 'Lasts', tip: 'How many frames the move takes', value: Math.round(c.n * fps()), step: 0.3, go: (d, v) => { the(d).n = +(Math.max(1, Math.round(v)) / fps()).toFixed(3); } })
        + seg(BLUR.map(([t, v]) => [v, t]), BLUR.reduce((a, [, v]) => (Math.abs(v - (c.blur?.[0] ?? 0)) < Math.abs(a - (c.blur?.[0] ?? 0)) ? v : a), 0), (v) => { if (edit((d) => { const x = the(d); x.blur = +v ? [+v, x.blur?.[1] ?? 8] : null; })) replay(); }).replace('co-seg', 'co-seg blur') + tile('Another move', false, () => { if (edit((d) => { D.addCam(E.film, d, s); })) { E.cam = camsOf(s).length - 1; drawAll(); } }, D_.plus, 6) + tile('Delete move', false, () => { if (edit((d) => { d.cams = d.cams.filter((x) => x.key !== c.key); })) { E.cam = 0; drawAll(); } }, D_.trash, 6), 'Time and opening blur') : '');
  }
  function drawPanel(top) {
    if (!E.doc) return; const m = mine(), l0 = m[0]?.l, s = shot(), h1 = heardLine(), keepAt = top ? 0 : panel.querySelector('.co-body')?.scrollTop || 0; hot = null; start(panel); let title = '', body = '';
    if (m.length) body = E.tab === 'Style' ? styleTab(m, l0) : E.tab === 'Layouts' ? layoutTab(m[0].b) : E.tab === 'Motion' ? motionTab(m, l0) : soundTab(l0, (file, vol) => each((l) => { loose(l); T.setSound(l, file, vol); }));
    else if (s) { title = `Shot ${E.film.shots.indexOf(s) + 1}`; body = shotPanel(s); }
    else if (h1) { title = `Sound on “${esc(h1.text)}”`; body = soundTab(h1, (file, vol) => edit((d) => { const l = D.lineOf(d, h1.id).l; loose(l); T.setSound(l, file, vol); return file ? E.sel : NONE; })); }
    else { title = 'Whole video'; const mix = (k) => (d, v) => { d.mix[k] = +clamp(v, -60, 0).toFixed(1); }; body = grid(num({ label: 'Voice', tip: 'Voice volume', value: E.view.mix.voice, unit: ' dB', dec: 1, step: 0.5, d: D_.mic, span: 12, go: mix('voice') }) + num({ label: 'Music', tip: 'Music volume', value: E.view.mix.music, unit: ' dB', dec: 1, step: 0.5, d: D_.music, span: 12, go: mix('music') })) + '<p class="co-hint">Pick words in the script or on the video to change them. Click a shot in the timeline for its camera.</p>'; }
    panel.innerHTML = `${m.length ? `<div class="co-tabs">${[['Style', D_.style], ['Layouts', D_.layouts], ['Motion', D_.motion], ['Sound', D_.sound]].map(([t, d]) => `<button aria-pressed="${t === E.tab}" ${on(() => { E.tab = t; drawPanel(true); })}>${svg(d, 19)}${t}</button>`).join('')}</div>` : `<h2>${title}</h2>`}<div class="co-body">${body}</div>`;
    panel.querySelector('.co-body').scrollTop = keepAt; if (field) { const f = [...panel.querySelectorAll('.co-in')].find((x) => x.dataset.n === field); field = null; f?.focus(); f?.select(); }
    const show1 = m.length && E.tab === 'Motion' ? E.way : null; if (show1 !== paraded) { paraded = show1; if (show1) panel.querySelectorAll('[data-demo]').forEach((e, i) => demo(e, e.dataset.demo, 120 + i * 45)); } // opening the tab plays every animation once, one after the other
  }

  // ---------- timeline ----------
  const pct = (f) => (f / E.film.total) * 100, span = (s, e) => `left:${pct(s)}%;width:calc(${pct(e - s)}% - 4px)`;
  function drawDeck() {
    if (!E.doc) return; const old = deck.querySelector('.co-scroll'), scroll = old?.scrollLeft || 0, F = E.film, B = inOrder(), wideAll = Math.max(300, (old?.clientWidth || 1200) * E.zoom), per = F.total / wideAll, ends = [], lane = new Map(), m = mine(); start(deck);
    for (const b of B) { let k = ends.findIndex((e) => e <= b.s); if (k < 0) k = ends.length; ends[k] = b.e; lane.set(b, k); } const size = new Map(); { let run = [], end = -1; const close = () => { const n = 1 + Math.max(0, ...run.map((b) => lane.get(b))); run.forEach((b) => size.set(b, 44 / n)); run = []; }; for (const b of B) { if (b.s >= end) close(); run.push(b); end = Math.max(end, b.e); } close(); } // only blocks that overlap share the height
    const top = (b) => 26 + lane.get(b) * size.get(b);
    const laneAt = (ev) => { const r = deck.querySelector('.co-lane').getBoundingClientRect(); return clamp(((ev.clientX - r.left) / r.width) * F.total, 0, F.total - 1); };
    const tool = (k, d, tip, go) => `<button data-tool="${k}" aria-label="${tip}" title="${tip}" ${on(go)}>${svg(d)}</button>`, step = [1, 2, 5, 10, 20].find((s) => (s * fps()) / per > 46) || 30;
    const blocks = B.map((b) => {
      const name = D.reading(b).map((l) => l.text).join(' '), isOn = m.some((x) => x.b === b), slide = (side) => (ev) => { ev.stopPropagation(); const f0 = side === 'e' ? b.e : b.s; if (!side) pick(b.lines.map((l) => l.id), ev.shiftKey); const g = gesture(), marks = [...F.words.filter((w) => w.t !== null).map((w) => D.onset(F, w.i)), ...F.shots.flatMap((s) => [s.s, s.e]), now()]; follow(ev, (dx, dy, q) => { let f = f0 + dx * per; if (!q.altKey) { const n = marks.reduce((a, x) => (Math.abs(x - f) < Math.abs(a - f) ? x : a), 1e9); if (Math.abs(n - f) < 6 * per) f = n; } f = Math.round(f); g.go((d) => { side ? D.trimBlock(F, d, b.key, side, f) : D.slideBlock(F, d, b.key, f); }); drawDeck(); drawOverlay(); }, () => { if (side) pick(b.lines.map((l) => l.id)); }, () => g.end()); };
      return `<div class="co-block${isOn ? ' on' : ''}" title="${esc(name)}. Drag to move it in time" style="${span(b.s, b.e)};top:${top(b)}px;height:${size.get(b)}px" ${on({ down: slide('') })}><i class="l" title="Drag to change when it comes in" ${on({ down: slide('s') })}></i><i class="r" title="Drag to change when it goes" ${on({ down: slide('e') })}></i></div>`;
    }).join('');
    const chips = B.flatMap((b) => {
      const list = D.reading(b).flatMap((l) => { const t = D.tokens(l.text); return l.w?.length === t.length ? l.w.map((i, k) => ({ l, i, text: t[k], at: Math.max(b.s, D.startOf(b, l), F.words[i].t - 2) })) : [{ l, text: l.text, at: D.startOf(b, l) }]; }).sort((p, q) => p.at - q.at), tall = size.get(b), full = list.reduce((a, q) => a + wide(q.text) + 11, 0) * per, fit = Math.min(1, (b.e - b.s - 6 * per) / full), need = list.map((q) => (wide(q.text) + 11) * per * fit), x = list.map((q) => Math.max(b.s, q.at)); for (let q = 1; q < x.length; q++) x[q] = Math.max(x[q], x[q - 1] + need[q - 1]); let end = b.e - 4 * per; for (let q = x.length - 1; q >= 0; q--) { x[q] = Math.max(b.s + per, Math.min(x[q], end - need[q])); end = x[q]; }
      return list.map((c, q) => `<button class="co-chip${lit(c.l) ? ' on' : ''}" data-u="${c.l.id}" ${c.i === undefined ? '' : `data-word="${c.i}"`} title="${esc(c.text)}" style="left:${pct(x[q])}%;width:${Math.max(4, Math.min((x[q + 1] ?? b.e) - x[q], need[q] * 1.2) / per - 2)}px;top:${top(b) + (tall - Math.min(28, tall - 4)) / 2}px;height:${Math.min(28, tall - 4)}px;line-height:${Math.min(28, tall - 4)}px;${fit < 1 ? `font-size:${Math.max(9, 13 * fit).toFixed(1)}px;padding:0 1px 0 3px` : ''}" ${on({ down: (ev) => { ev.stopPropagation(); const g = gesture(); let last = b.key; follow(ev, (dx, dy, e) => { const f = laneAt(e), to = B.find((y) => f >= y.s && f < y.e); if (!to || to.key === last) return; if (g.go((d) => { if (to.key === b.key) return c.i === undefined ? [c.l.id] : { words: [c.i] }; if (c.i !== undefined) return D.moveWords(F, d, c.i, c.i, to.key); D.moveLine(F, d, c.l.id, to.key); return [c.l.id]; })) { last = to.key; drawDeck(); drawScript(); } }, () => { if (c.i === undefined || D.groupOf(c.l)) return pick([c.l.id], ev.shiftKey || ev.metaKey); E.anchor = c.i; pickWords([c.i], ev.shiftKey || ev.metaKey); }, () => g.end()); }, dbl: () => write(c.l.id) })}>${esc(c.text)}</button>`);
    }).join('');
    const joints = B.slice(1).map((n) => ({ n, p: B.findLast((x) => x !== n && Math.abs(x.e - n.s) <= 1 && lane.get(x) === lane.get(n)) })).filter((j) => j.p && D.wordsOf(j.p).length && D.wordsOf(j.n).length).map(({ n, p }) => `<button class="co-joint" aria-label="Drag to move words between these blocks" title="Drag to move words between these blocks" style="left:${pct(n.s)}%;top:${top(n)}px;height:${size.get(n)}px" ${on({ down: (ev) => { ev.stopPropagation(); const list = [...D.wordsOf(p), ...D.wordsOf(n)].sort((a, q) => a - q), g = gesture(); let last = null; follow(ev, (dx, dy, e) => { const f = laneAt(e), cut = clamp(list.reduce((a, i, q) => (Math.abs(F.words[i].t - f) < Math.abs(F.words[list[a]].t - f) ? q : a), 0), 1, list.length - 1); if (cut === last) return; last = cut; g.go((d) => { const toN = list.slice(cut).filter((i) => D.wordsOf(d.blocks.find((x) => x.key === p.key)).includes(i)), toP = list.slice(0, cut).filter((i) => D.wordsOf(d.blocks.find((x) => x.key === n.key)).includes(i)); return toN.length ? D.sendWords(F, d, toN, n.key) : toP.length ? D.sendWords(F, d, toP, p.key) : []; }); drawDeck(); drawScript(); }, null, () => { g.end(); show(); }); } })}><i></i></button>`).join('');
    const cues = E.view.blocks.flatMap((b) => b.lines.map((l) => ({ l, s: D.startOf(b, l), snd: T.soundOf(l) }))).filter((c) => c.snd.file).sort((a, b) => a.s - b.s), full = E.waves.wide || 100, strip = shot();
    const hits = cues.map((c, i) => { const next = cues[i + 1]?.s ?? F.total; return `<button class="co-cue${E.sel.kind === 'sound' && E.sel.id === c.l.id ? ' on' : ''}" title="${c.snd.name}" aria-label="${c.snd.name} on ${esc(c.l.text)}" style="left:${pct(c.s)}%;width:max(14px, calc(${pct(Math.min(next - c.s, Math.max(0.24, LONG[c.snd.file] || 0.3) * fps()))}% - 3px))" ${on({ down: (ev) => { ev.preventDefault(); ev.stopPropagation(); if (!o.playing()) sound.listen(c.snd.file, c.snd.vol); select({ kind: 'sound', id: c.l.id }); jump(c.s + 1); } })}><svg aria-hidden="true" viewBox="0 0 136 40" preserveAspectRatio="none"><path d="${WAVE[c.snd.file] || ''}" vector-effect="non-scaling-stroke"/></svg></button>`; }).join('');
    const wave = (k, cls) => `<svg class="${cls}" aria-hidden="true" viewBox="0 0 ${full} 40" preserveAspectRatio="none"><path d="${E.waves[k] || ''}" vector-effect="non-scaling-stroke"/></svg>`, most = Math.max(4, Math.ceil(F.total / fps() / 2));
    deck.innerHTML = `<div class="co-tools"><div>${tool('undo', D_.undo, `Undo (${MOD}Z)`, undo)}${tool('redo', D_.redo, 'Redo', redo)}${tool('split', D_.cut, 'Split the block at the playhead (S)', A.split)}${tool('del', D_.trash, 'Delete', A.remove)}</div>
      <div class="co-clock"><span data-now>${clock(now())}</span><button class="co-play" ${on(toggle)}></button><span class="co-dim">${clock(F.total)}</span></div>
      <div class="end">${tool('mute', sound.muted ? D_.mute : D_.vol, sound.muted ? 'Sound on (M)' : 'Sound off (M)', hush)}<label title="Zoom the timeline">${svg('M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20 20', 16)}<input type="range" aria-label="Zoom the timeline" min="1" max="${most}" step="0.1" value="${E.zoom}" ${on({ input: (ev, e) => zoomTo(+e.value), change: () => drawDeck() })}></label></div></div>
      <div class="co-tl"><div class="co-names">${[['Text', D_.style, 39], ['Video', D_.film, 94], ['Sounds', D_.sound, 141], ['Voice', D_.mic, 176], ['Music', D_.music, 205]].map(([t, d, y]) => `<span title="${t}" style="top:${y}px">${svg(d)}</span>`).join('')}</div><div class="co-scroll"><div class="co-lane" style="width:${E.zoom * 100}%" ${on({ down: (ev) => { if (!media.paused) halt(); marquee(ev, '.co-chip', () => { jump(laneAt(ev)); if (E.ids.length || E.sel.kind !== 'text') A.drop(); }); } })}>
      <div class="co-ruler" ${on({ down: (ev) => { ev.stopPropagation(); if (!media.paused) halt(); jump(laneAt(ev)); follow(ev, (dx, dy, e) => jump(laneAt(e))); } })}>${Array.from({ length: Math.ceil(F.total / fps() / step) }, (_, i) => `<span style="left:${pct(i * step * fps())}%">${i * step >= 60 ? `${Math.floor((i * step) / 60)}:${String((i * step) % 60).padStart(2, '0')}` : i * step + 's'}</span>`).join('')}</div>
      ${blocks}${chips}${joints}${F.shots.map((s, i) => `<button class="co-shot${s === strip ? ' on' : ''}" title="Shot ${i + 1}: camera and shade" aria-label="Shot ${i + 1}" style="${span(s.s, s.e)};${E.stills[s.id] ? `background-image:url(${E.stills[s.id]})` : ''}" ${on({ down: (ev) => { ev.preventDefault(); ev.stopPropagation(); if (!media.paused) halt(); const f = now(); E.cam = 0; select({ kind: 'shot', id: s.id }); live(); if (f < s.s || f >= s.e) jump(Math.min(s.e - 1, s.s + Math.round(0.6 * fps()))); } })}></button>`).join('')}${hits}${wave('voice', 'co-voice')}${wave('music', 'co-music')}<div class="co-headline"><span></span></div></div></div></div>`;
    deck.querySelector('.co-scroll').scrollLeft = scroll; lastF = -1; tick(); playState(); saveState();
  }
  function zoomTo(z) { const s = deck.querySelector('.co-scroll'), x = pct(now()) / 100, off = x * s.scrollWidth - s.scrollLeft; E.zoom = z; deck.querySelector('.co-lane').style.width = z * 100 + '%'; s.scrollLeft = x * s.scrollWidth - clamp(off, 0, s.clientWidth); }
  const hush = () => { sound.muted = !sound.muted; drawDeck(); };
  let lastF = -1;
  function tick() { const f = now(); if (f === lastF) return; lastF = f; const h = deck.querySelector('.co-headline'); if (!h) return; h.style.left = pct(f) + '%'; h.firstChild.textContent = clock(f); const x = (h.parentElement.clientWidth * pct(f)) / 100, half = h.firstChild.offsetWidth / 2; h.firstChild.style.translate = `${-clamp(half, half + Math.max(0, x + half - h.parentElement.clientWidth), Math.max(half, 0)) + Math.max(0, half - x)}px 0`; deck.querySelector('[data-now]').textContent = clock(f); }
  function playState() { const b = deck.querySelector('.co-play'), on1 = o.playing() && !E.run?.quiet; if (!b) return; b.ariaLabel = b.title = on1 ? 'Pause (Space)' : 'Play (Space)'; b.innerHTML = `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="${on1 ? PAUSE : PLAY}"/></svg>`; }
  function followHead(near) { const s = deck.querySelector('.co-scroll'); if (!s || E.drag) return; const x = (s.scrollWidth * pct(now())) / 100; if (x < s.scrollLeft + near || x > s.scrollLeft + s.clientWidth - near) s.scrollLeft = x - s.clientWidth / 3; }
  function drawAll() { drawHead(); drawScript(); drawPanel(); drawDeck(); drawOverlay(); drawFloat(); }

  // ---------- keys ----------
  function onKey(e) {
    if (!E.open || !E.doc) return false; const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), range = e.target.type === 'range', hit = (fn) => { e.preventDefault(); fn(); return true; };
    if (mod && key === 's') return hit(() => { document.activeElement?.blur?.(); save(); });
    if (E.edit) return true; if ((/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !range) || (range && e.key.startsWith('Arrow'))) return true;
    if (mod) { const f = { x: A.cut, c: A.copy, v: A.paste, d: A.dup, g: A.group, a: A.all, y: redo, z: e.shiftKey ? redo : undo }[key]; return f ? hit(f) : false; }
    if (e.altKey) return false; const m = mine().length;
    if (e.key.startsWith('Arrow') && m) { const d = e.shiftKey ? 10 : 1, [x, y] = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key]; return hit(() => A.nudge(x, y)); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return hit(() => jump(now() + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1)));
    if (key === 'enter' && e.target.closest?.('button') && !e.target.closest('.co-w, .co-hit')) return true; // the button in focus does its own thing
    const f = { ' ': toggle, k: toggle, enter: () => (fresh() ? A.freshNow() : m === 1 && write(E.ids[0])), s: A.split, backspace: A.remove, delete: A.remove, m: hush, escape: () => { if (E.menu) { E.menu = null; drawFloat(); } else A.drop(); }, home: () => jump(0), end: () => jump(E.film.total - 1) }[key];
    return f ? hit(f) : e.key.length === 1; // the letters of the notes screen do nothing here
  }

  // ---------- life cycle ----------
  let mutedBefore = false;
  const onPlay = () => { if (!E.open || !E.doc) return; if (!E.run?.quiet && E.want) { sound.start(); if (shot()) live(); } playState(); drawOverlay(); };
  function onPause(ev) {
    sound.stop(); if (!E.open || !E.doc) return; if (E.next) { const r = E.next; E.next = null; return begin(r); }
    const r = E.run; if (r && !r.still) { if (!r.done && ev?.type !== 'ended') return; E.run = null; if (r.quiet && !E.trial) jump(r.back); } // a pause nobody asked for is the late answer to an earlier one
    E.want = false; playState(); if (shot()) live(); drawOverlay();
  }
  const onReady = () => { if (E.open) media.muted = true; if (E.doc && (dirty() || E.trial)) live(); }, onFilm = (e) => { if (e.detail && E.open) toast(`The preview could not show this: ${e.detail}`, true); }, onSize = () => { if (E.open && E.doc) drawDeck(); };
  const wired = [[media, 'play', onPlay], [media, 'pause', onPause], [media, 'ended', onPause], [media, 'loadeddata', onReady], [media, 'film', onFilm], [window, 'resize', onSize]]; wired.forEach(([t, k, fn]) => t.addEventListener(k, fn));
  return {
    async open() { if (E.open) return; E.open = true; review.classList.add('co-on'); parts.forEach((x) => x.classList.remove('hidden')); mutedBefore = media.muted; media.muted = true; o.fit(); if (!E.doc && !E.loading) await load(); else if (E.doc) { drawAll(); live(); } if (E.doc && E.open) followHead(40); },
    close() { if (!E.open) return; tryOff(); E.open = false; E.edit = null; review.classList.remove('co-on'); parts.forEach((x) => x.classList.add('hidden')); sound.stop(); sound.quiet(); media.muted = mutedBefore; if (E.doc) { media.setFilm(E.html); draft(); } o.fit(); },
    onFrame() {
      if (!E.open || !E.doc || E.hold) return; const f = now(); if (f === lastF) return; tick(); const r = E.run;
      if (o.playing()) { if (!r?.quiet) { sound.follow(); followHead(40); } if (r && !r.still && f >= r.to && !E.next && !r.done) { if (r.loop) E.next = r; else r.done = true; media.pause(); } return; }
      if (!E.drag && !E.trial) followHead(0); if (!E.moving) drawOverlay();
    },
    onLayout() { if (E.open && E.doc && !E.edit) drawOverlay(); },
    onKey, dirty, discard() { clearTimeout(draftTimer); localStorage.removeItem(DRAFT); },
    destroy() { clearTimeout(draftTimer); clearTimeout(soon); E.open = false; review.classList.remove('co-on'); wired.forEach(([t, k, fn]) => t.removeEventListener(k, fn)); sound.destroy(); media.muted = mutedBefore; parts.forEach((x) => x.remove()); },
  };
}
