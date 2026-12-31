// Cold open films (made with the cold-open-code skill): index.html read as blocks, lines, spoken words, cameras and shades, and
// written back. Only what changed is written; every other character of the file stays, so films finished by hand survive too.
// Pure functions without a page: the browser and the tests run the same code. Times are whole frames, places are 1920 x 1080 pixels.
//
// block { key, s, e, as, kind: beat | cap, lines }        a beat can be several <section>s in the file (his Difference words sit in their own)
// line  { id, text, face, look, x, y, px, ls, color, boxColor, air, w, anim: { fn, t, o }, exit, snd: { file, vol }, cue }   x, y = where the text box starts, without padding
// css of a line also holds what the kit has no word for: --op and --shadow in %, rotate, and --g, the group a line is picked with
import { typesetter, shown, cased, wordwise, bounds, FACES, TRACK } from '/api/cold-open/kit/layout.mjs';
import { MOTION_CODE, SOUNDS, wear, lengthOf } from './cold-open-motion.js';

export const W = 1920, H = 1080;
export const LOOKS = [['plain', 'Plain'], ['box', 'Box'], ['blue', 'Blue glow'], ['bluebox', 'Bar'], ['diff', 'Inverted'], ['money', 'Counter']];
const VOID = new Set('img br hr input meta link source'.split(' '));
const KNOWN = new Set(['ln', 'cap', 'move', 'at', 'clip', 'g', 'low', 'reg', 'semi', 'b', 'pf', 'glow', 'dark']);
const CSS = new Set(['left', 'top', 'font-size', 'font-weight', 'letter-spacing', 'color', 'padding', '--t', '--d']);
const decode = (t) => t.replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const encode = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const r1 = (v) => +v.toFixed(1), toDb = (v) => (v > 0 ? +(20 * Math.log10(v)).toFixed(1) : -60), fromDb = (v) => +Math.min(1, 10 ** (v / 20)).toFixed(4);
const clone = (v) => structuredClone(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- reading the file ----------
const blank = (s) => s.replace(/[^\n]/g, ' ');
function scan(html) {
  const out = [], open = [], clean = html.replace(/<!--[\s\S]*?-->/g, blank).replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2>)/g, (m, a, t, body, z) => a + blank(body) + z);
  for (const m of clean.matchAll(/<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi)) {
    const tag = m[2].toLowerCase(), end = m.index + m[0].length;
    if (m[1]) { const i = open.findLastIndex((e) => e.tag === tag); if (i >= 0) { open[i].close = m.index; open[i].end = end; open.length = i; } continue; }
    const a = Object.fromEntries([...m[3].matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)].map((x) => [x[1], decode(x[2] ?? x[3] ?? '')]));
    const css = Object.fromEntries((a.style || '').split(';').map((x) => x.split(/:(.*)/s).map((y) => y?.trim())).filter((x) => x[1]));
    const e = { tag, a, css, cls: (a.class || '').split(/\s+/).filter(Boolean), from: m.index, open: end, close: end, end, up: open.at(-1), kids: [] };
    e.up?.kids.push(e); out.push(e);
    if (!VOID.has(tag) && !m[3].endsWith('/')) open.push(e);
  }
  return out;
}
// Comments in a script, blanked. A quote inside a comment must not open a string, and // inside a string is no comment.
function code(js) {
  let out = '', q = null;
  for (let i = 0; i < js.length; i++) {
    const c = js[i];
    if (q) { out += c; if (c === '\\') out += js[++i] ?? ''; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; out += c; continue; }
    if (c === '/' && js[i + 1] === '/') { while (i < js.length && js[i] !== '\n') { out += ' '; i++; } out += js[i] ?? ''; continue; }
    if (c === '/' && js[i + 1] === '*') { const z = js.indexOf('*/', i + 2), to = z < 0 ? js.length : z + 2; out += blank(js.slice(i, to)); i = to - 1; continue; }
    out += c;
  }
  return out;
}
function argsAt(s, i) { // the top-level arguments of the call whose "(" is at i
  const out = []; let depth = 0, start = i + 1, q = null;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (q) { if (c === '\\') j++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (!--depth) { if (s.slice(start, j).trim()) out.push(s.slice(start, j).trim()); return { args: out, end: j + 1 }; } }
    else if (c === ',' && depth === 1) { out.push(s.slice(start, j).trim()); start = j + 1; }
  }
  return null;
}
// { n: 11, sfx: "" } -> object. Anything that is code and not plain values gives undefined.
function literal(src) {
  if (src === undefined) return {};
  try { return JSON.parse(src.replace(/'([^'"]*)'/g, '"$1"').replace(/([{,]\s*)([a-z]\w*)\s*:/gi, '$1"$2":').replace(/(^|[^\d\w.])\.(\d)/g, '$10.$2')); } catch { return undefined; }
}
const written = (v) => (Array.isArray(v) ? `[${v.map(written).join(', ')}]` : v && typeof v === 'object' ? `{ ${Object.entries(v).map(([k, x]) => `${k}: ${written(x)}`).join(', ')} }` : JSON.stringify(v));

export const plain = (t) => t.toLowerCase().replace(/(\d+(?:\.\d+)?)k\b/g, (_, n) => String(n * 1000)).replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}$%']/gu, '').replace(/^'+|'+$/g, '');
const LINE_CALLS = new Set(['motion', 'rise', 'slide', 'pop', 'open', 'lift', 'dash', 'soft', 'tint', 'fade', 'bounce', 'words', 'hop', 'flicker', 'sputter']);

export function readFilm(html, ink) {
  const els = scan(html), root = els.find((e) => e.a.id === 'root');
  if (!root || !/ColdOpenKit\(/.test(html)) throw new Error('This film was not made with the cold open kit.');
  const fps = +root.a['data-fps'] || 25, fr = (t) => Math.round(+t * fps), total = fr(root.a['data-duration']);
  const online = root.a['data-episode'] === 'online';
  const span = (e) => ({ s: fr(e.a['data-start']), e: fr(+e.a['data-start'] + +e.a['data-duration']) });
  const clipOf = (e) => { for (; e && e !== root; e = e.up) if (e.a['data-start'] !== undefined) return e; return null; };
  const shots = els.filter((e) => e.tag === 'video' && e.up?.cls.includes('cam')).map((e) => ({ id: e.up.a.id, ...span(e) })).sort((a, b) => a.s - b.s);
  const shotAt = (f) => shots.findLast((x) => x.s <= f) || shots[0];

  // Spoken words, from the comment new.py writes. Their seconds belong to voice.wav; the voice clips say where that is in the film.
  const voice = els.filter((e) => e.tag === 'audio' && /voice/.test(e.a.src || '')).map((e) => ({ s: +e.a['data-start'], n: +e.a['data-duration'], from: +(e.a['data-media-start'] || 0) }));
  const said = (t) => { const v = voice.find((x) => t >= x.from - 0.001 && t < x.from + x.n); return v ? v.s + t - v.from : null; };
  const words = [], note = html.match(/<!-- TYPE\.[\s\S]*?-->/)?.[0] || '';
  for (const [, id, , , kind, list] of note.matchAll(/^\s*(\S+) ([\d.]+)-([\d.]+) (\w+): (.*)$/gm)) {
    const shot = shots.find((x) => x.id === id); if (!shot) continue; shot.kind = kind;
    for (const m of list.matchAll(/(\S+)@([\d.]+)/g)) { const t = said(+m[2]); words.push({ i: words.length, w: decode(m[1]), t: t === null ? null : Math.max(shot.s, fr(t)), shot: id }); }
  }
  words.forEach((w, i) => { w.first = !i || /[.?!…]["”’']?$/.test(words[i - 1].w); w.end = Math.min(words[i + 1]?.shot === w.shot && words[i + 1].t !== null ? words[i + 1].t : shots.find((x) => x.id === w.shot).e, (w.t ?? 0) + Math.round(0.7 * fps)); });

  // The script: every call on the kit, with its place in the file.
  const tag = els.filter((e) => e.tag === 'script' && !e.a.src).at(-1), js = html.slice(tag.open, tag.close), bare = code(js), calls = [];
  for (const m of bare.matchAll(/\bk\.([a-z]\w*)\(/g)) {
    const found = argsAt(bare, m.index + m[0].length - 1); if (!found) continue;
    let end = found.end; if (bare[end] === ';') end++;
    const names = found.args.filter((x) => /^["']/.test(x)).map((x) => x.slice(1, -1)), rest = js.slice(end, (js.indexOf('\n', end) + 1 || js.length + 1) - 1);
    calls.push({ fn: m[1], args: found.args, ids: names.flatMap((x) => x.split(',')).map((x) => x.trim()).filter((x) => /^#[\w-]+$/.test(x)).map((x) => x.slice(1)), from: tag.open + m.index, end: tag.open + end, note: rest.match(/^\s*\/\/ #([\w-]+)\s*$/)?.[1] });
  }
  const src = { lines: {}, blocks: {}, cams: {}, shades: {}, calls: {}, sounds: {}, mix: { voice: [], music: [] }, tracks: new Set(els.map((e) => +e.a['data-track-index'])) };
  src.kit = tag.open + bare.search(/\bColdOpenKit\(/); const code0 = html.indexOf('// vm-motion:'), code1 = html.indexOf('// /vm-motion\n');
  src.code = code0 > 0 && code1 > code0 ? [html.lastIndexOf('\n', code0) + 1, html.indexOf('\n', code1) + 1] : null;
  const audio = els.filter((e) => e.tag === 'audio'), mix = { voice: 0, music: 0 }; src.audioEnd = audio.length ? audio.at(-1).end : root.close;
  for (const e of audio) {
    if (/^snd-/.test(e.a.id || '')) { src.sounds[e.a.id.slice(4)] = { at: [e.from, e.end], file: (e.a.src || '').replace(/^.*\/|\.\w+$/g, ''), vol: toDb(+(e.a['data-volume'] ?? 1)) }; continue; }
    const kind = ['voice', 'music'].find((k) => (e.a.src || '').split('/').pop().startsWith(k)); if (!kind) continue;
    if (!src.mix[kind].length) mix[kind] = toDb(+(e.a['data-volume'] ?? 1)); src.mix[kind].push([e.from, e.open]);
  }

  const boxStyle = els.find((e) => e.tag === 'style' && e.a.id === 'box-colors'), boxColors = Object.fromEntries([...(boxStyle ? html.slice(boxStyle.open, boxStyle.close) : '').matchAll(/#([\w-]+)::before \{ background: ([^;}]+?);? \}/g)].map((m) => [m[1], m[2]]));
  src.boxStyle = boxStyle && [boxStyle.from, boxStyle.end]; src.head = html.search(/<\/head>/i);

  const textOf = (e) => decode(html.slice(e.open, e.close).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ''));
  const pixels = (v, d) => (v === undefined ? d : parseFloat(v));
  function readLine(e, clip) {
    const l = { id: e.a.id, text: textOf(e), face: Object.keys(FACES).find((f) => FACES[f] && e.cls.includes(FACES[f])) ?? (e.cls.includes('cap') && e.css['font-weight'] !== '500' ? 'bold' : 'medium'), look: 'plain', x: 0, y: 0, px: 0, ls: null, color: e.css.color || (e.cls.includes('dark') ? 'dark' : null), cls: e.cls.filter((c) => !KNOWN.has(c)), css: ownCss(e.css), w: null, anim: null };
    if (e.kids.length && !e.cls.includes('money')) l.locked = 'It holds more than text.';
    const places = [[e.from, e.end]]; let bar = null;
    if (e.cls.includes('money')) {
      const num = e.kids.flatMap((k) => [k, ...k.kids]).find((k) => k.tag === 'span'), box = e.kids.find((k) => k.tag === 'i'), b = e.kids.find((k) => k.tag === 'b');
      Object.assign(l, { id: num.a.id, box: box.a.id, look: 'money', face: 'bold', text: textOf(num), px: pixels(b.css['font-size'], 170), cls: l.cls.filter((c) => c !== 'money'), boxColor: box.css.background }); l.css = ownCss(e.css, ['width', 'height']);
      const k = ink(l.text, l.face, l.px), p = 0.13 * l.px; l.x = r1(pixels(e.css.left, 0) - k.box[0] + p); l.y = r1(pixels(e.css.top, 0) + p - k.box[1] - k.base);
      l.fixed = [e.css.left, e.css.top, e.css.width, e.css.height].join();
    } else {
      l.ls = e.css['letter-spacing'] ? parseFloat(e.css['letter-spacing']) : null;
      if (e.cls.includes('cap')) {
        l.look = 'box'; l.px = pixels(e.css['font-size'], 64); l.boxColor = boxColors[l.id];
        const k = ink(l.text, l.face, l.px, l.ls ?? TRACK), at = e.cls.includes('at'), pad = at ? parseFloat((e.css.padding || '0 0 0 0').split(/\s+/)[3] ?? 0) : 7.5;
        l.x = r1(at ? pixels(e.css.left, 0) + pad : pixels(e.css.left, 960.5) - (k.width + 19.5) / 2 + pad); l.y = pixels(e.css.top, e.cls.includes('low') ? 770 : 502); l.air = r1(pad + (Number.isFinite(k.box[0]) && k.box[0] < 1e8 ? k.box[0] : 0));
      } else {
        l.x = pixels(e.css.left, 0); l.y = pixels(e.css.top, 0); l.px = pixels(e.css['font-size'], 60);
        const prev = e.up.kids[e.up.kids.indexOf(e) - 1];
        if (prev?.cls.includes('bar')) { bar = prev; l.look = 'bluebox'; l.bar = prev.a.id; l.boxColor = prev.css.background; places.push([prev.from, prev.end]); }
        else if (e.cls.includes('glow')) l.look = 'blue';
        else if (clip.cls.includes('diff')) l.look = 'diff';
      }
    }
    for (const k of ['boxColor', 'color']) if (l[k] === undefined) l[k] = null;
    if (e.a['data-w'] !== undefined) l.w = e.a['data-w'].split(' ').filter(Boolean).map(Number).filter((i) => words[i]);
    // Its calls. A line that shares a call with others, or is animated by hand-written code, can be restyled but not taken apart.
    const mine = calls.filter((c) => c.fn !== 'cam' && (c.ids.some((i) => i === l.id || i === l.bar || i === l.box) || c.note === l.id)), at = [];
    for (const c of mine) {
      const t = fr(c.args[c.fn === 'money' ? 2 : 1]), o = c.fn === 'money' ? {} : literal(c.args[2]);
      if (c.fn === 'cue') { l.cue = literal(c.args[1]); at.push([c.from, c.end]); }
      else if (c.fn === 'money') { l.anim = { fn: 'money', t, o: literal(c.args[3]) || {} }; at.push([c.from, c.end]); }
      else if (c.fn === 'leave' && c.ids.length === 1) { const x = literal(c.args[2]); if (!x) l.locked = 'Its animation is written by hand in the code.'; else { l.exit = x; at.push([c.from, c.end]); } }
      else if (c.fn === 'bar' && (bar || l.box)) { l.barAt = t; l.barO = o || {}; at.unshift([c.from, c.end]); }
      else if (LINE_CALLS.has(c.fn) && c.ids.length === 1 && Number.isFinite(t) && o && !l.anim) { l.anim = { fn: c.fn, t, o }; at.push([c.from, c.end]); }
      else l.locked = 'Its animation is written by hand in the code.';
    }
    if (l.barAt !== undefined && l.anim) { l.lead = l.anim.t - l.barAt; delete l.barAt; }
    if (calls.some((c) => c.fn === 'cam' && c.ids.includes(l.id))) l.locked = 'It rides on a camera move.';
    if (src.sounds[l.id]) l.snd = { file: src.sounds[l.id].file, vol: src.sounds[l.id].vol };
    src.lines[l.id] = { places, sec: clip.a.id }; src.calls[l.id] = at;
    return l;
  }

  const blocks = [], clips = new Map();
  for (const e of els) if (e.a.id !== undefined || e.cls.includes('money')) if ((e.cls.includes('ln') && !e.up?.cls.includes('ln')) || (e.cls.includes('cap') && !e.cls.includes('cu')) || e.cls.includes('money')) { const c = clipOf(e); if (c) clips.set(c, [...(clips.get(c) || []), e]); }
  for (const [c, list] of clips) {
    const lines = list.map((e) => readLine(e, c)), { s, e } = span(c), as = c.a['data-as'] || null, kind = list[0] === c ? 'cap' : 'beat', prev = blocks.at(-1);
    const sec = { id: c.a.id, diff: c.cls.includes('diff'), own: c.a['data-block'], track: +c.a['data-track-index'], from: c.from, open: c.open, close: c.close, end: c.end, lines: lines.map((l) => l.id) };
    if (prev && kind === 'beat' && prev.kind === 'beat' && prev.s === s && prev.e === e && prev.as === as && c.up === root && src.blocks[prev.key][0].own === sec.own) { prev.lines.push(...lines); src.blocks[prev.key].push(sec); continue; }
    blocks.push({ key: c.a.id, s, e, as, kind, lines }); src.blocks[c.a.id] = [sec];
  }

  const cams = calls.filter((c) => c.fn === 'cam').map((c, i) => {
    const from = literal(c.args[3]), to = c.args[4] === undefined ? undefined : literal(c.args[4]), o = literal(c.args[6]), key = 'cam' + i;
    src.cams[key] = [c.from, c.end];
    const cam = { key, ids: c.ids, t: fr(c.args[1]), n: +c.args[2] };
    if (c.ids.length !== 1 || !shots.some((x) => x.id === c.ids[0]) || !from?.s || !to?.s || !o || !Number.isFinite(cam.n)) return { ...cam, locked: true };
    const pose = (p) => ({ s: p.s, x: p.x ?? 0, y: p.y ?? 0 });
    return { ...cam, from: pose(from), to: pose(to), ease: (c.args[5] || 'push').replace(/^.*\./, ''), blur: o.blur || null };
  });
  src.eases = new Set((bare.match(/\{([^}]*)\}\s*=\s*k\.EASE/)?.[1] || '').split(',').map((x) => x.trim()).filter(Boolean));

  // The dark shades behind the type, per shot.
  const shades = Object.fromEntries(shots.map((x) => [x.id, { left: false, right: false, bottom: false, wall: false, dark: 100 }]));
  for (const e of els) if (e.cls.includes('shade')) {
    const c = clipOf(e), shot = c && shotAt(span(c).s), kind = ['left', 'right', 'bottom', 'wall'].find((k) => e.cls.includes(k)); if (!shot || !kind) continue;
    shades[shot.id][kind] = true; if (e.css.opacity !== undefined) shades[shot.id].dark = Math.round(+e.css.opacity * 100);
    (src.shades[shot.id + kind] ??= []).push({ ...(c.kids.length === 1 && c.kids[0] === e ? { at: [c.from, c.end] } : { at: [e.from, e.end], sec: c.a.id }), el: [e.from, e.open] });
  }

  const film = { html, fps, total, online, root, shots, words, shotAt, src, ink, ids: new Set(els.map((e) => e.a.id).filter(Boolean)), set: typesetter({ ink, online }), end: shots.at(-1)?.e ?? total };
  const doc = { blocks, cams, shades, mix };
  match(film, doc);
  for (const b of doc.blocks) for (const l of b.lines) if (!l.w?.length) l.w = null;
  film.doc = clone(doc);
  return film;
}

// Which spoken words a line shows: the longest run of the same words in its shot, else the word spoken when it comes in ("6" for "six").
function match(film, doc) {
  const used = new Set(doc.blocks.flatMap((b) => b.lines.flatMap((l) => l.w || [])));
  const lines = doc.blocks.flatMap((b) => b.lines.map((l) => ({ l, t: l.anim?.t ?? b.s }))).filter((x) => !x.l.w).sort((a, b) => a.t - b.t);
  for (const { l, t } of lines) {
    const shot = film.shotAt(t).id, list = film.words.filter((w) => w.shot === shot && w.t !== null && !used.has(w.i)), toks = tokens(l.text).map(plain); let best = null;
    for (let i = 0; i + toks.length <= list.length; i++) {
      const run = list.slice(i, i + toks.length), hits = run.filter((w, k) => plain(w.w) === toks[k]).length, near = Math.abs(run[0].t - t);
      if (hits * 2 >= toks.length && (!best || hits > best.hits || (hits === best.hits && near < best.near))) best = { hits, near, run };
    }
    if (!best) { const off = (w) => Math.abs(w.t - 2 - t), i = list.reduce((a, w, k) => (off(w) <= 5 && (a < 0 || off(w) < off(list[a])) ? k : a), -1); if (i >= 0 && i + toks.length <= list.length) best = { run: list.slice(i, i + toks.length) }; }
    if (best) { l.w = best.run.map((w) => w.i); l.w.forEach((i) => used.add(i)); }
  }
}

// What stands in the style of a line and is not a field of its own. The parts that writeFilm works out again are left out.
function ownCss(css, more = []) {
  const out = Object.fromEntries(Object.entries(css).filter(([k]) => !CSS.has(k) && !more.includes(k)));
  if (out['--op'] || out['--shadow']) { delete out.filter; delete out.opacity; }
  if (out.rotate) { delete out.translate; delete out['transform-origin']; }
  return out;
}
export const opOf = (l) => +(l.css['--op'] ?? 100), turnOf = (l) => parseFloat(l.css.rotate ?? 0), groupOf = (l) => l.css['--g'] || null;
export const shadowOf = (l) => +(l.css['--shadow'] ?? (['plain', 'blue', 'money'].includes(l.look) && l.color !== 'dark' ? 100 : 0));
const put1 = (l, k, v, plainValue) => { if (v === plainValue) delete l.css[k]; else l.css[k] = String(v); };
export const setOp = (l, v) => put1(l, '--op', Math.round(clamp(v, 0, 100)), 100);
export const setShadow = (l, v) => { delete l.css['--shadow']; put1(l, '--shadow', Math.round(clamp(v, 0, 100)), shadowOf(l)); };
export const setTurn = (l, v) => { const d = +clamp(v, -360, 360).toFixed(1); if (d) l.css.rotate = d + 'deg'; else delete l.css.rotate; };
export const setGroup = (l, g) => { if (g) l.css['--g'] = g; else delete l.css['--g']; };

// ---------- measuring ----------
export const tokens = (text) => text.split(/\s+/).filter(Boolean);
const track = (l) => l.ls ?? TRACK;
export function lineInk(film, l) {
  const k = film.ink(l.text, l.face, l.px, track(l));
  return k.box[0] > 1e8 ? { ...k, box: [0, -0.7 * l.px, Math.max(k.width, 0.4 * l.px), 0] } : k; // only signs that were never measured, or nothing at all
}
const airOf = (film, l) => (l.look === 'box' ? l.air ?? film.set.boxAir(l) : l.look === 'bluebox' || l.look === 'money' ? 0.13 * l.px : 0);
// The seen part of a line, box included, in film pixels.
export function lineBox(film, l) {
  const k = lineInk(film, l), a = airOf(film, l), base = l.y + k.base;
  return { l: l.x + k.box[0] - a, t: base + k.box[1] - a, r: l.x + k.box[2] + a, b: base + k.box[3] + a, base };
}
// The same after it was turned: the upright box around it.
export function seenBox(film, l) {
  const u = lineBox(film, l), d = (turnOf(l) * Math.PI) / 180; if (!d) return u;
  const cx = (u.l + u.r) / 2, cy = (u.t + u.b) / 2, w = (Math.abs((u.r - u.l) * Math.cos(d)) + Math.abs((u.b - u.t) * Math.sin(d))) / 2, h = (Math.abs((u.r - u.l) * Math.sin(d)) + Math.abs((u.b - u.t) * Math.cos(d))) / 2;
  return { l: cx - w, t: cy - h, r: cx + w, b: cy + h, base: null };
}
export function union(boxes) { const [l, t, r, b] = bounds(boxes.map((x) => [x.l, x.t, x.r, x.b])); return { l, t, r, b }; }
export const blockBox = (film, b) => union(b.lines.map((l) => lineBox(film, l)));
// Change a line and keep one point of it where it was: ax, ay from 0 (left, top) to 1 (right, bottom), ay "base" = the baseline.
export function reshape(film, l, fn, ax = 0.5, ay = 0.5) {
  const a = lineBox(film, l), px = l.px; fn(l);
  if (l.look === 'box' && l.air !== undefined && l.px !== px) l.air = r1((l.air * l.px) / px);
  const b = lineBox(film, l);
  l.x = r1(l.x + a.l + (a.r - a.l) * ax - (b.l + (b.r - b.l) * ax)); l.y = r1(l.y + (ay === 'base' ? a.base - b.base : a.t + (a.b - a.t) * ay - (b.t + (b.b - b.t) * ay)));
}
// Where typing should grow a line: from the edge it shares with another line of its block, else from its middle.
export function growsFrom(film, b, l) {
  const me = lineBox(film, l), rest = b.lines.filter((x) => x !== l).map((x) => lineBox(film, x));
  return rest.some((x) => Math.abs(x.l - me.l) < 14) ? 0 : rest.some((x) => Math.abs(x.r - me.r) < 14) ? 1 : 0.5;
}

// ---------- writing the file ----------
const px = (v) => r1(v) + 'px';
const time = (film, f) => String(+(f / film.fps).toFixed(4));
const clipAttrs = (film, x) => `data-start="${time(film, x.s)}" data-duration="${+(+time(film, x.e) - +time(film, x.s)).toFixed(4)}" data-track-index="${x.track}"`;
const inline = (o) => Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => `; ${k}: ${v}`).join('');
function extra(l, k, a) { // k = its ink, a = the air of its box
  const css = { ...l.css }, op = opOf(l) / 100, dark = shadowOf(l) / 100, turn = turnOf(l);
  if (css['--op'] || css['--shadow']) {
    const blur = 'blur(var(--b, 0px))', drop = dark ? `drop-shadow(5.3px 5.3px 7px rgba(0, 0, 0, ${dark})) ` : '';
    if (l.look === 'money') { css.opacity = op; css.filter = `drop-shadow(0 4px 8px rgba(8, 40, 105, ${+(0.7 * dark).toFixed(3)})) drop-shadow(0 0 24px rgba(14, 52, 135, ${+(0.7 * dark).toFixed(3)}))`; }
    else css.filter = (l.look === 'blue' ? `drop-shadow(0 0 5px rgba(24, 92, 255, 0.5)) drop-shadow(3px 3px 10px rgba(0, 16, 60, ${+(0.75 * dark).toFixed(3)})) drop-shadow(0 0 55px rgba(24, 96, 255, 0.85)) ${blur}` : drop + blur) + (op < 1 ? ` opacity(${op})` : '');
  }
  if (turn && l.look === 'bluebox') Object.assign(css, swing(k, a, turn), { 'transform-origin': `${px(k.box[0] - a)} ${px(k.base + (k.box[1] + k.box[3]) / 2)}` });
  else if (turn && l.look !== 'money' && l.look !== 'box') css['transform-origin'] = `${px((k.box[0] + k.box[2]) / 2)} ${px(k.base + (k.box[1] + k.box[3]) / 2)}`;
  return inline(css);
}
// A bar grows from its left edge, so it also turns around that edge: this puts its middle back.
const swing = (k, a, turn) => { const half = (k.box[2] - k.box[0]) / 2 + a, d = (turn * Math.PI) / 180; return { rotate: turn + 'deg', translate: `${px(half * (1 - Math.cos(d)))} ${px(-half * Math.sin(d))}` }; };
const colorCss = (l) => (l.color && l.color !== 'dark' ? `; color: ${l.color}` : '');
const wordsAttr = (l) => ` data-w="${(l.w || []).join(' ')}"`; // empty = this line shows no spoken word, so nobody has to guess

function lineHtml(film, l, clip = '') {
  const k = lineInk(film, l), [x0, y0, x1, y1] = k.box, a = airOf(film, l), t = encode(l.text), ls = l.ls !== null ? `; letter-spacing: ${l.ls}em` : '', face = FACES[l.face], back = l.boxColor ? `; background: ${l.boxColor}` : '';
  const rect = `left: ${px(l.x + x0 - a)}; top: ${px(l.y + k.base + y0 - a)}; width: ${px(x1 - x0 + 2 * a)}; height: ${px(y1 - y0 + 2 * a)}`;
  if (l.look === 'money') return `<div class="money"${wordsAttr(l)} style="${rect}${extra(l, k, a)}"><i id="${l.box}"${l.boxColor ? ` style="background: ${l.boxColor}"` : ''}></i><b style="font-size: ${px(l.px)}"><span id="${l.id}">${t}</span></b></div>`;
  if (l.look === 'box') {
    const cls = ['cap', !clip && 'move', 'at', face, ...l.cls, clip && 'clip'].filter(Boolean).join(' ');
    return `<div id="${l.id}" class="${cls}"${wordsAttr(l)} style="left: ${px(l.x - (a - x0))}; top: ${px(l.y)}; font-size: ${px(l.px)}${l.face === 'medium' ? '; font-weight: 500' : ''}${ls}; padding: 0 ${px(a + x1 - k.width)} 0 ${px(a - x0)}; --t: ${px(k.base + y0 - a + 2)}; --d: ${px(k.base + y1 + a - l.px)}${colorCss(l)}${extra(l, k, a)}"${clip && ' ' + clip}>${t}</div>`;
  }
  const cls = ['ln', face, l.look === 'blue' && 'glow', l.color === 'dark' && 'dark', ...l.cls].filter(Boolean).join(' ');
  const div = `<div id="${l.id}" class="${cls}"${wordsAttr(l)} style="left: ${px(l.x)}; top: ${px(l.y)}; font-size: ${px(l.px)}${ls}${colorCss(l)}${extra(l, k, a)}">${t}</div>`;
  return l.look === 'bluebox' ? `<i id="${l.bar}" class="bar" style="${rect}${back}${inline({ ...(turnOf(l) ? swing(k, a, turnOf(l)) : {}), opacity: opOf(l) < 100 ? opOf(l) / 100 : undefined })}"></i>\n        ${div}` : div;
}
function callsOf(film, l, b) {
  const t = (f) => time(film, f), opts = (o) => (Object.keys(o).length ? ', ' + written(o) : ''), out = [];
  const bar = l.look === 'money' ? l.box : l.look === 'bluebox' ? l.bar : null;
  if (l.anim?.fn === 'money') out.push(`k.money("#${l.box}", "#${l.id}", ${t(l.anim.t)}, ${written(l.anim.o)});`);
  else if (bar) out.push(`k.bar("#${bar}", ${t(l.anim.t - (l.lead ?? 1))}${opts(l.barO || {})});`);
  if (l.anim && l.anim.fn !== 'money') out.push(`k.${l.anim.fn}("#${l.id}", ${t(l.anim.t)}${opts(l.anim.o)});`);
  if (l.exit) for (const id of [bar, l.id]) if (id) out.push(`k.leave("#${id}", ${t(b.e)}${opts(l.exit)});`);
  return out;
}
const cueOf = (film, l, b) => (l.cue ? `k.cue(${time(film, l.anim?.t ?? b.s)}, ${written(l.cue)}); // #${l.id}` : null);
const allCalls = (film, l, b) => [...callsOf(film, l, b), cueOf(film, l, b)].filter(Boolean);
const isCap = (b, base) => (!base || base.kind === 'cap') && b.lines.length === 1 && b.lines[0].look === 'box' && !b.lines[0].anim && !b.lines[0].exit;

// A sound of its own starts so that its hit lands where the click of the kit would.
const soundStart = (b, l) => startOf(b, l) - (l.look === 'bluebox' || (l.look === 'money' && l.anim.fn !== 'money') ? l.lead ?? 1 : 0);
export const soundAt = (film, b, l) => { const s = SOUNDS.find((x) => x.file === l.snd?.file); return Math.max(0, soundStart(b, l) / film.fps - (s ? s.hit + s.f / film.fps : 0)); };
function soundHtml(film, l, f) {
  const s = SOUNDS.find((x) => x.file === l.snd.file) || { hit: 0, f: 0, len: 1 }, at = Math.max(0, f / film.fps - s.hit - s.f / film.fps), len = Math.min(s.len, film.total / film.fps - at);
  return `<audio id="snd-${l.id}" class="clip" src="assets/sfx/${l.snd.file}.wav" data-start="${+at.toFixed(4)}" data-duration="${+len.toFixed(4)}" data-track-index="" data-volume="${fromDb(l.snd.vol)}"></audio>`;
}

export function writeFilm(film, doc) {
  const { html, src } = film, base = film.doc, edits = [], put = (from, to, text) => edits.push({ from, to, text, n: edits.length });
  // A deletion takes the whole row of the file with it when nothing else stands there; its own remark at the end goes too.
  const drop = (from, to) => { const a = html.lastIndexOf('\n', from - 1) + 1, z = html.indexOf('\n', to), row = !html.slice(a, from).trim() && /^\s*(\/\/.*)?$/.test(html.slice(to, z)); put(row ? a : from, row ? z + 1 : to, ''); };
  const rowAt = (i) => html.lastIndexOf('\n', i - 1) + 1, rowAfter = (i) => html.indexOf('\n', i) + 1;
  const was = Object.fromEntries(base.blocks.map((b) => [b.key, b])), now = new Map(doc.blocks.map((b) => [b.key, b]));
  const wasLine = Object.fromEntries(base.blocks.flatMap((b) => b.lines.map((l) => [l.id, { l, b }]))), nowLine = new Map(doc.blocks.flatMap((b) => b.lines.map((l) => [l.id, { l, b }])));

  // 1. Which sections there will be, and on which track. Two clips on one track must not touch.
  const secs = [], kept = new Map(); // section id -> its plan
  for (const b of doc.blocks) {
    const b0 = was[b.key], cap = isCap(b, b0);
    if (cap) { const old = src.blocks[b.key]?.[0]; secs.push({ b, cap, id: b.key, s: b.s, e: b.e, track: old?.track, old, lines: b.lines, moved: !old || !same([b.s, b.e], [b0.s, b0.e]) }); continue; }
    const had = b0?.kind === 'cap' ? [] : src.blocks[b.key] || [], plan = [], fit = (l) => { const at = src.lines[l.id]?.sec, s = had.find((x) => x.id === at); return s && s.diff === (l.look === 'diff') ? s : null; }; // a caption box is its own clip, a block needs a section around it
    for (const old of had) { const lines = b.lines.filter((l) => fit(l) === old); if (lines.length) plan.push({ b, id: old.id, old, diff: old.diff, s: b.s, e: b.e, track: old.track, lines, moved: !same([b.s, b.e], [b0.s, b0.e]) }); }
    for (const l of b.lines) if (!plan.some((p) => p.lines.includes(l))) {
      const diff = l.look === 'diff'; let p = plan.findLast((x) => x.diff === diff);
      if (!p) plan.push((p = { b, id: null, diff, s: b.s, e: b.e, lines: [], moved: true }));
      p.lines.push(l);
    }
    secs.push(...plan);
  }
  const clash = (x) => secs.some((y) => y !== x && y.track === x.track && y.settled && y.s < x.e && y.e > x.s);
  for (const x of secs) if (!x.moved) x.settled = true;
  for (const x of secs) if (x.moved) { if (x.track === undefined || clash(x)) { x.track = 20; while (clash(x)) x.track++; } x.settled = true; }
  const ids = new Set([...film.ids, ...nowLine.keys()]); for (const x of secs) { if (x.id) kept.set(x.id, x); }
  for (const x of secs) if (!x.id) { x.id = !ids.has(x.b.key) ? x.b.key : freeId(ids, x.b.key.replace(/-\d+$/, '')); ids.add(x.id); kept.set(x.id, x); }

  // Sections with the same time are read as one block, so two blocks that share their time say whose they are.
  const tags = (b) => (b.as ? ` data-as="${b.as}"` : '') + (doc.blocks.some((o) => o !== b && o.s === b.s && o.e === b.e && o.as === b.as) ? ` data-block="${b.key}"` : '');

  // 2. Shot marks: type.mjs leaves a shot alone when it finds them, so new type in an empty shot brings its own.
  const added = {}; // shot id -> { html: [], js: [] }
  const add = (shot) => (added[shot] ??= { html: [], js: [] });
  const section = (x) => (x.cap ? `      ${lineHtml(film, x.lines[0], clipAttrs(film, x))}\n`
    : `      <section id="${x.id}" class="beat${x.diff ? ' diff' : ''} clip"${tags(x.b)} data-layout-allow-overlap ${clipAttrs(film, x)}>\n${x.lines.map((l) => `        ${lineHtml(film, l)}\n`).join('')}      </section>\n`);

  // 3. The sections of the file: keep, change, take away.
  for (const [key, list] of Object.entries(src.blocks)) {
    const b0 = was[key], mine = secs.filter((x) => x.b.key === key), first = rowAt(list[0].from), fresh = mine.filter((x) => !x.old);
    if (fresh.length) put(first, first, fresh.map(section).join(''));
    for (const old of list) {
      const x = mine.find((p) => p.old === old);
      if (!x) { drop(old.from, old.end); continue; }
      if (x.cap) { if (x.moved || !same(b0.lines, x.lines)) put(old.from, old.end, lineHtml(film, x.lines[0], clipAttrs(film, x))); continue; }
      if (x.moved || x.track !== old.track || b0.as !== x.b.as) {
        let t = html.slice(old.from, old.open).replace(/data-start="[^"]*"/, `data-start="${time(film, x.s)}"`).replace(/data-duration="[^"]*"/, `data-duration="${+(+time(film, x.e) - +time(film, x.s)).toFixed(4)}"`).replace(/data-track-index="[^"]*"/, `data-track-index="${x.track}"`);
        t = t.replace(/ data-(as|block)="[^"]*"/g, '').replace(/ data-start=/, `${tags(x.b)} data-start=`);
        put(old.from, old.open, t);
      }
      for (const id of old.lines) {
        const l = x.lines.find((y) => y.id === id), places = src.lines[id].places;
        if (!l) places.forEach((p) => drop(...p));
        else if (!same(l, wasLine[id].l)) { put(...places[0], lineHtml(film, l)); places.slice(1).forEach((p) => drop(...p)); }
      }
      const newcomers = x.lines.filter((l) => !old.lines.includes(l.id));
      if (newcomers.length) { const at = html.slice(rowAt(old.close), old.close).trim() ? old.close : rowAt(old.close); put(at, at, newcomers.map((l) => `        ${lineHtml(film, l)}\n`).join('')); }
    }
  }
  for (const x of secs) if (!src.blocks[x.b.key]) add(film.shotAt(x.b.s).id).html.push(section(x));

  // 4. The calls of every line.
  for (const [id, { l, b }] of Object.entries(wasLine)) {
    const at = src.calls[id], n = nowLine.get(id);
    if (!n) { at.forEach((p) => drop(...p)); continue; }
    const next = allCalls(film, n.l, n.b); if (n.l.locked || same(next, allCalls(film, l, b))) continue;
    at.forEach((p, i) => (next[i] ? put(...p, next[i].replace(/ \/\/ #.*$/, '')) : drop(...p)));
    if (next.length > at.length) { if (at.length) { const z = rowAfter(at.at(-1)[1]); put(z, z, next.slice(at.length).map((c) => `      ${c}\n`).join('')); } else add(film.shotAt(n.b.s).id).js.push(...next); }
  }
  for (const [id, { l, b }] of nowLine) if (!wasLine[id]) add(film.shotAt(b.s).id).js.push(...allCalls(film, l, b));

  const order = film.shots.map((x) => x.id), find = (s) => { const i = html.indexOf(s); return i < 0 ? -1 : rowAt(i); };
  for (const id of order) if (added[id]) {
    const { html: h, js } = added[id], open = find(`<!-- [${id}]`) >= 0, after = order.slice(order.indexOf(id) + 1).find((o) => find(`<!-- [${o}]`) >= 0);
    const lastSec = Math.max(...Object.values(src.blocks).flat().map((x) => x.end), -1), lastCall = Math.max(...Object.values(src.calls).flat().map((p) => p[1]), ...Object.values(src.cams).map((p) => p[1]));
    const marked = html.includes('<!-- /TYPE -->'), said = film.words.filter((w) => w.shot === id).map((w) => w.w).join(' ').replace(/--+/g, '-');
    const spot = (end, next, close, last) => (open ? find(end) : after && marked ? find(next) : marked ? find(close) : rowAfter(last));
    if (h.length) { const at = spot(`<!-- [/${id}] -->`, `<!-- [${after}]`, '<!-- /TYPE -->', lastSec); put(at, at, open || !marked ? h.join('') : `      <!-- [${id}] ${said} -->\n${h.join('')}      <!-- [/${id}] -->\n`); }
    if (js.length || (h.length && !open && marked)) { const at = spot(`// [/${id}]`, `// [${after}]`, '// /TYPE', lastCall), body = js.map((c) => `      ${c}\n`).join(''); put(at, at, open || !marked ? body : `      // [${id}]\n${body}      // [/${id}]\n`); }
  }

  // 5. Cameras.
  const ease = (e) => (src.eases.has(e) ? e : `k.EASE.${e}`), pose = (p) => written(Object.fromEntries(Object.entries({ s: +p.s.toFixed(3), x: +p.x.toFixed(3), y: +p.y.toFixed(3) }).filter(([k, v]) => k === 's' || v)));
  const cam = (c) => `k.cam("#${c.ids[0]}", ${time(film, c.t)}, ${+c.n.toFixed(4)}, ${pose(c.from)}, ${pose(c.to)}, ${ease(c.ease)}${c.blur ? `, { blur: ${written(c.blur)} }` : ''});`;
  const lastCam = Object.values(src.cams).at(-1);
  // A move that a block rides on goes with the block: the film stops at a call whose element is gone.
  const left = Object.values(src.blocks).flat().filter((x) => !kept.get(x.id)?.old), rode = (c) => c.ids.length > 0 && c.ids.every((id) => { const at = html.indexOf(`id="${id}"`); return left.some((x) => at > x.from && at < x.end); });
  for (const c of base.cams) { const n = doc.cams.find((x) => x.key === c.key); if (!n || rode(c)) drop(...src.cams[c.key]); else if (!same(n, c)) put(...src.cams[c.key], cam(n)); }
  // A second move of a shot has to stand after its first: the last call that has started wins.
  for (const c of doc.cams.filter((x) => !src.cams[x.key])) { const mate = base.cams.findLast((x) => x.ids.includes(c.ids[0]) && x.t <= c.t && doc.cams.some((y) => y.key === x.key)), at = rowAfter((mate ? src.cams[mate.key] : lastCam)?.[1] ?? html.indexOf('k.EASE')); put(at, at, `      ${cam(c)}\n`); }

  // 6. Shades. New ones go in front of the type, which is painted over them.
  // A shade inside a block goes with it: when the block is gone or moved in time, the shot gets a shade of its own.
  const gone = (s) => s.sec && !kept.get(s.sec)?.old, lost = (s) => gone(s) || (s.sec && kept.get(s.sec).moved), under = html.search(/ *<!-- TYPE/);
  for (const shot of film.shots) for (const kind of ['left', 'right', 'bottom', 'wall']) {
    const had = src.shades[shot.id + kind] || [], want = doc.shades[shot.id][kind];
    had.filter((s) => !gone(s) && (!want || lost(s))).forEach((s) => drop(...s.at));
    const dark = doc.shades[shot.id].dark ?? 100, dim = dark < 100 ? ` style="opacity: ${dark / 100}"` : '';
    if (want && dark !== (base.shades[shot.id].dark ?? 100)) for (const s of had) if (!lost(s)) put(...s.el, html.slice(...s.el).replace(/ style="[^"]*"/, '').replace(/>$/, `${dim}>`));
    if (want && had.every(lost)) {
      const at = under >= 0 ? under : rowAt(Object.values(src.blocks)[0]?.[0].from ?? html.indexOf('<audio')), id = freeId(ids, kind === 'bottom' ? `dark-${shot.id}` : `${shot.id}-shade`); ids.add(id);
      put(at, at, `      <section id="${id}" class="clip" ${clipAttrs(film, { s: shot.s, e: shot.e, track: kind === 'bottom' ? 2 : kind === 'wall' ? 4 : 3 })}><i class="shade ${kind === 'left' || kind === 'right' ? 'side ' : ''}${kind}"${dim}></i></section>\n`);
    }
  }

  // 7. Colours of white boxes: they are painted by ::before, which has no style attribute of its own.
  const colored = (d) => d.blocks.flatMap((b) => b.lines).filter((l) => l.look === 'box' && l.boxColor).map((l) => `#${l.id}::before { background: ${l.boxColor}; }`).join(' ');
  if (colored(doc) !== colored(base)) { const css = colored(doc) && `<style id="box-colors">${colored(doc)}</style>`; if (src.boxStyle) css ? put(...src.boxStyle, css) : drop(...src.boxStyle); else put(src.head, src.head, `  ${css}\n  `); }

  // 8. Sounds of single lines, and how loud the voice and the music are.
  const heard = (d) => Object.fromEntries(d.blocks.flatMap((b) => b.lines.filter((l) => l.snd).map((l) => [l.id, soundHtml(film, l, soundStart(b, l))]))), had = heard(base), want = heard(doc);
  for (const [id, s] of Object.entries(src.sounds)) { if (!want[id]) { if (wasLine[id]) drop(...s.at); } else if (want[id] !== had[id]) put(...s.at, want[id].replace('data-track-index=""', html.slice(...s.at).match(/data-track-index="[^"]*"/)[0])); }
  let free = 60; const nextTrack = () => { while (src.tracks.has(free) || secs.some((x) => x.track === free)) free++; return free++; };
  const made = Object.keys(want).filter((id) => !src.sounds[id]).map((id) => `      ${want[id].replace('data-track-index=""', `data-track-index="${nextTrack()}"`)}\n`).join('');
  if (made) { const z = rowAfter(src.audioEnd); put(z, z, made); }
  for (const kind of ['voice', 'music']) if (doc.mix && doc.mix[kind] !== base.mix[kind]) for (const at of src.mix[kind]) put(...at, html.slice(...at).replace(/ data-volume="[^"]*"|(?=>$)/, ` data-volume="${fromDb(doc.mix[kind])}"`));

  // 9. The code of k.motion and k.leave, in films that use them.
  const needs = (d) => d.blocks.some((b) => b.lines.some((l) => l.exit || l.anim?.fn === 'motion'));
  if (needs(doc) && !src.code) { const z = rowAt(src.kit); put(z, z, MOTION_CODE); } else if (src.code && needs(base) && !needs(doc)) put(...src.code, ''); else if (src.code && edits.length && html.slice(...src.code) !== MOTION_CODE) put(...src.code, MOTION_CODE);

  let out = '', at = 0;
  for (const e of edits.sort((a, b) => a.from - b.from || (a.to > a.from) - (b.to > b.from) || a.n - b.n)) { if (e.from < at) throw new Error('Two changes meet in the same place of the file.'); out += html.slice(at, e.from) + e.text; at = e.to; }
  return out + html.slice(at);
}

function freeId(ids, base) { if (!ids.has(base)) return base; let n = 2; while (ids.has(`${base}-${n}`)) n++; return `${base}-${n}`; }
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'sign';
function newId(film, doc, name) { const ids = new Set([...film.ids, ...doc.blocks.flatMap((b) => [b.key, ...b.lines.flatMap((l) => [l.id, l.bar, l.box])])]); return freeId(ids, name); }

// ---------- changes ----------
export const lineOf = (doc, id) => { for (const b of doc.blocks) { const l = b.lines.find((x) => x.id === id); if (l) return { b, l }; } return {}; };
const free = (l) => { if (l.locked) throw new Error(`“${l.text}” cannot be taken apart here. ${l.locked}`); return l; };
export const startOf = (b, l) => l.anim?.t ?? b.s;
export const reading = (b) => [...b.lines].sort((p, q) => (p.w && q.w ? p.w[0] - q.w[0] : 0) || startOf(b, p) - startOf(b, q));
export const spoken = (film, i) => shown(film.words[i].w, film.words[i].first);
// He lets a word appear two frames before it is heard, never before its cut.
export const onset = (film, i) => { const w = film.words[i]; return Math.max(film.shots.find((x) => x.id === w.shot).s, w.t - 2); };
const LIFT = { n: 11, blur: 5.8 }, DASH = { x: 60, n: 10, blur: 5.8, blurN: 7 };
export function entrances(film) {
  const hard = [['lift', 'Rise, hard', LIFT], ['dash', 'Slide in, hard', DASH]], gentle = [['rise', 'Rise', {}], ['slide', 'Slide in', {}]];
  return [...(film.online ? hard : gentle), ['words', 'Word by word, fade', { n: 12 }], ['words-slide', 'Word by word, slide', { n: 16, x: 42 }], ['bounce', 'Bounce', {}], ['hop', 'Hop, word by word', {}],
    ['cut', 'Just appears', { y: 0, n: 1 }], ...(film.online ? gentle : hard), ['soft', 'Soft rise', {}], ['pop', 'Pop up', {}], ['fade', 'Slow fade', {}], ['tint', 'Rise in blue', {}], ['flicker', 'Flicker, letters', {}], ['sputter', 'Flicker, lamp', {}]].map(([id, name, o]) => ({ id, name, o }));
}
export const entranceOf = (l) => (!l.anim ? 'none' : l.anim.fn === 'words' && Math.hypot(l.anim.o.x || 0, l.anim.o.y || 0) > 20 ? 'words-slide' : l.anim.fn === 'pop' && l.anim.o.y === 0 ? 'cut' : l.anim.fn);
export function setEntrance(film, b, l, id) {
  free(l); if (l.look === 'money' || id === 'motion') return; // a counter has its own, and one made by hand stays
  const { o } = entrances(film).find((x) => x.id === id), t = startOf(b, l), sfx = l.anim?.o.sfx;
  l.anim = { fn: id === 'words-slide' ? 'words' : id === 'cut' ? 'pop' : id, t, o: { ...o } };
  if (l.anim.fn === 'words') { const v = voiceOf(film, l); if (v) l.anim.o.n = v.len; }
  if (sfx !== undefined) l.anim.o.sfx = sfx;
  if (l.cue) { l.anim.o.sfx = l.cue; delete l.cue; }
}
const voiceOf = (film, l) => (l.w?.length > 1 && l.w.length === tokens(l.text).length ? wordwise(l.w.map((i) => onset(film, i) - onset(film, l.w[0]))) : null);
// Bring a line in on its first word.
export function sync(film, b, l) {
  if (!l.w?.length) return;
  if (!l.anim) { if (b.lines.length === 1) shiftStart(film, b, onset(film, l.w[0])); return; }
  const v = l.anim.fn === 'words' ? voiceOf(film, l) : null; if (v) l.anim.o = { ...l.anim.o, n: v.len };
  setLineStart(film, b, l, onset(film, l.w[0]) - Math.round(v?.lead ?? 0));
}
export function setLineStart(film, b, l, f) {
  f = clamp(Math.round(f), 0, b.e - 2);
  if (!l.anim) return shiftStart(film, b, f);
  l.anim.t = f; b.s = b.lines.length === 1 || b.lines.every((x) => startOf(b, x) >= f) ? f : Math.min(b.s, f);
}
const shiftStart = (film, b, f) => { b.s = clamp(Math.round(f), 0, b.e - 2); b.lines.forEach((l) => { if (l.anim && l.anim.t < b.s) l.anim.t = b.s; }); };
export const setBlockStart = (film, b, f) => shiftStart(film, b, f);
export const setBlockEnd = (film, b, f) => { b.e = clamp(Math.round(f), b.s + 2, film.end); b.lines.forEach((l) => { if (l.anim && l.anim.t > b.e - 2) l.anim.t = b.e - 2; }); };
export function moveBlock(film, b, s) { const d = clamp(Math.round(s), 0, film.end - (b.e - b.s)) - b.s; b.s += d; b.e += d; b.lines.forEach((l) => { if (l.anim) l.anim.t += d; }); }

// A counter counts to the number in its text.
const NUMBER = /^([^\d]*)(\d+)(\D*)$/;
const count = (l) => { const m = l.text.match(NUMBER); if (m) l.anim.o = { from: Math.round(m[2] * 0.9), to: +m[2], pre: m[1], post: m[3] }; return !!m; };
export function setText(film, b, l, text) {
  if (l.locked === 'It holds more than text.') free(l);
  const old = tokens(l.text).length;
  reshape(film, l, () => { l.text = text; }, growsFrom(film, b, l), 'base');
  if (l.look === 'money' && !count(l)) setLook(film, { lines: [l], s: b.s }, l, 'bluebox');
  if (!l.w || old !== l.w.length || tokens(text).length >= l.w.length) return;
  const left = tokens(text).map(plain), same0 = l.w.filter((i) => left.includes(plain(film.words[i].w))); l.w = same0.length === left.length ? same0 : l.w.slice(0, Math.max(1, left.length)); // the words that were taken out are no longer on screen
}
export function setFace(film, l, face) { if (l.look === 'money') return; reshape(film, l, () => { l.face = face; l.ls = face === 'playfair' ? -0.06 : l.ls === -0.06 ? null : l.ls; }, 0.5, 'base'); }
export function setLook(film, b, l, look) {
  free(l); if (l.look === look) return; const was = l.look, t = startOf(b, l);
  if (look === 'money' && !NUMBER.test(l.text)) throw new Error('A counter needs a number, like 100K or $50.');
  delete l.air; delete l.boxColor; l.boxColor = null; delete l.fixed; delete l.lead; delete l.barO; delete l.bar; delete l.box;
  l.look = look; if (['box', 'bluebox', 'money', 'blue'].includes(look)) l.color = null;
  if (look === 'bluebox') { l.bar = l.id + '-bar'; l.anim = { fn: 'words', t: Math.max(b.s + 1, t), o: { n: 18 } }; }
  else if (look === 'money') { l.box = l.id + '-box'; l.face = 'bold'; l.ls = null; l.anim = { fn: 'money', t, o: {} }; count(l); }
  else if (was === 'money' || was === 'bluebox') { l.anim = { fn: 'pop', t, o: {} }; setEntrance(film, b, l, entrances(film)[0].id); }
}

export function setCase(film, b, l, caps) {
  const t = tokens(l.text), paired = l.w?.length === t.length;
  setText(film, b, l, t.map((x, k) => (caps ? x.toUpperCase() : paired && plain(spoken(film, l.w[k])) === plain(x) ? cased(spoken(film, l.w[k]), false) : x.toLowerCase())).join(' '));
}
// Lines grow or shrink around one point of the frame. from = copies of the lines as they were.
export function scaleLines(film, lines, from, k, ax, ay) {
  lines.forEach((l, i) => {
    const a = lineBox(film, from[i]); Object.assign(l, clone(from[i])); l.px = r1(clamp(from[i].px * k, 12, 700)); if (l.air !== undefined) l.air = r1(from[i].air * k);
    const b = lineBox(film, l); l.x = r1(l.x + ax + (a.l - ax) * k - b.l); l.y = r1(l.y + ay + (a.t - ay) * k - b.t);
  });
}
// Look, size and entrance of one line, for others.
export const lookOf = (l) => clone({ face: l.face, look: l.look, px: l.px, ls: l.ls, color: l.color, boxColor: l.boxColor, air: l.air, cls: l.cls, css: l.css, enter: entranceOf(l), n: l.anim?.o.n });
export function applyLook(film, b, l, c) {
  if (c.look !== l.look && !(c.look === 'money' && !NUMBER.test(l.text))) setLook(film, b, l, c.look);
  reshape(film, l, () => { l.px = c.px; if (l.look !== 'money') { l.face = c.face; l.ls = c.ls; } if (l.look === 'box' && c.look === 'box') l.air = c.air; });
  if (l.look === c.look) { l.color = c.color; l.boxColor = c.boxColor; } l.cls = clone(c.cls); l.css = clone(c.css);
  if (!['money', 'bluebox'].includes(l.look) && entrances(film).some((x) => x.id === c.enter)) { setEntrance(film, b, l, c.enter); if (c.n && l.anim.fn !== 'words') l.anim.o.n = c.n; }
}

// ----- lines and blocks
export function removeLines(doc, list) { for (const id of list) { const { b, l } = lineOf(doc, id); if (!b) continue; free(l); b.lines = b.lines.filter((x) => x !== l); } doc.blocks = doc.blocks.filter((b) => b.lines.length); }
export function removeBlock(doc, key) { const b = doc.blocks.find((x) => x.key === key); b.lines.forEach(free); doc.blocks = doc.blocks.filter((x) => x !== b); }
const make = (film, doc, shot, text, more) => ({ id: doc && newId(film, doc, `${shot}-${slug(text)}`), text, face: 'semibold', look: 'plain', x: 0, y: 0, px: 120, ls: null, color: null, cls: [], css: {}, w: null, anim: null, boxColor: null, ...more });
function centre(film, lines, cx, cy) { const u = union(lines.map((l) => lineBox(film, l))), dx = cx - (u.l + u.r) / 2, dy = cy - (u.t + u.b) / 2; for (const l of lines) { l.x = r1(l.x + dx); l.y = r1(l.y + dy); } inside(film, lines); }
function inside(film, lines) { // never closer than 2.5 % to the edge, unless it is wider than that anyway
  const u = union(lines.map((l) => lineBox(film, l))), pull = (a, z, m, n) => (z - a > n - 2 * m ? (n - z - a) / 2 : a < m ? m - a : z > n - m ? n - m - z : 0), dx = pull(u.l, u.r, 48, W), dy = pull(u.t, u.b, 27, H);
  if (dx || dy) for (const l of lines) { l.x = r1(l.x + dx); l.y = r1(l.y + dy); }
}
const middle = (u) => [(u.l + u.r) / 2, (u.t + u.b) / 2];

// Cut a line into pieces at the given words (1 = before the second word). Every piece stays exactly where it stood and comes in on its own word.
export function splitLine(film, doc, id, cuts) {
  const { b, l } = lineOf(doc, id); free(l);
  if (l.look === 'money') throw new Error('A counter is one piece.');
  const parts = l.text.split(/(\s+)/), starts = []; let n = 0;
  parts.forEach((p, i) => { if (p.trim()) { if (n && cuts.includes(n)) starts.push(i); n++; } });
  if (!starts.length) throw new Error('This line has only one word.');
  const whole = clone(l), paired = l.w?.length === n, shot = film.shotAt(b.s).id, made = []; let taken = 0;
  [0, ...starts].forEach((from, k, all) => {
    const text = parts.slice(from, all[k + 1] ?? parts.length).join('').trimEnd(), size = tokens(text).length, w = paired ? whole.w.slice(taken, taken + size) : null, before = film.ink(parts.slice(0, from).join(''), whole.face, whole.px, track(whole)).width; taken += size;
    const piece = k ? { ...clone(whole), id: newId(film, doc, `${shot}-${slug(text)}`) } : l;
    Object.assign(piece, { text, w, x: r1(whole.x + (from ? before : 0)) }); if (piece.look === 'bluebox') piece.bar = piece.id + '-bar';
    if (k) { b.lines.splice(b.lines.indexOf(l) + k, 0, piece); made.push(piece); }
    if (piece.look !== 'bluebox') { const t = startOf(b, l), fn = entranceOf(whole); piece.anim ??= { fn: 'pop', t, o: {} }; setEntrance(film, b, piece, fn === 'none' || (fn.startsWith('words') && size === 1) ? entrances(film)[0].id : fn); }
    const first = w && onset(film, w[0]); if (first !== null) setLineStart(film, b, piece, first); else if (k) setLineStart(film, b, piece, startOf(b, whole) + 5 * k);
  });
  return made;
}
export const separate = (film, doc, id) => splitLine(film, doc, id, tokens(lineOf(doc, id).l.text).map((_, i) => i));

// Several lines become one, in the order they are spoken, with the look and place of the first.
export function joinLines(film, doc, list) {
  const all = doc.blocks.flatMap((b) => reading(b)).filter((l) => list.includes(l.id)); all.forEach(free);
  if (all.length < 2) throw new Error('Pick two lines or more. Shift-click adds a line.');
  if (all.some((l) => l.look === 'money')) throw new Error('A counter cannot be joined with other words.');
  all.sort((p, q) => (p.w && q.w ? p.w[0] - q.w[0] : startOf(lineOf(doc, p.id).b, p) - startOf(lineOf(doc, q.id).b, q)));
  const first = all[0], { b } = lineOf(doc, first.id), end = Math.max(...all.map((l) => lineOf(doc, l.id).b.e)), w = all.every((l) => l.w) ? all.flatMap((l) => l.w) : null;
  first.text = all.map((l) => l.text.trim()).join(' '); first.w = w; b.e = Math.max(b.e, end);
  for (const l of all.slice(1)) { const x = lineOf(doc, l.id).b; x.lines = x.lines.filter((y) => y !== l); }
  doc.blocks = doc.blocks.filter((x) => x.lines.length); inside(film, [first]);
  const v = voiceOf(film, first); if (v && v.even && w[0] !== undefined && onset(film, w.at(-1)) - onset(film, w[0]) > 14 && first.look !== 'bluebox') { setEntrance(film, b, first, 'words'); sync(film, b, first); }
  return first;
}
// Lines become a block of their own: they come and leave together.
export function groupLines(film, doc, list) {
  const picked = doc.blocks.flatMap((b) => b.lines.filter((l) => list.includes(l.id)).map((l) => ({ b, l }))); picked.forEach((p) => free(p.l));
  if (!picked.length) throw new Error('Pick one line or more first.');
  const s = Math.min(...picked.map((p) => startOf(p.b, p.l))), e = Math.max(...picked.map((p) => p.b.e)), lines = picked.map((p) => p.l);
  const whole = doc.blocks.find((b) => b.lines.length === lines.length && lines.every((l) => b.lines.includes(l))); if (whole) return whole;
  picked.forEach(({ b, l }) => { if (!l.anim) l.anim = { fn: 'pop', t: startOf(b, l), o: { y: 0, n: 1 } }; });
  for (const { b, l } of picked) b.lines = b.lines.filter((x) => x !== l);
  const nb = { key: newId(film, doc, `${film.shotAt(s).id}-beat`), s, e, as: null, kind: 'beat', lines };
  doc.blocks = doc.blocks.filter((b) => b.lines.length); doc.blocks.push(nb); order(doc); return nb;
}
const order = (doc) => doc.blocks.sort((a, b) => a.s - b.s);
// From this line on, a new block: the first part leaves when the second comes.
export function splitBlock(film, doc, key, id) {
  const b = doc.blocks.find((x) => x.key === key), all = reading(b), i = all.findIndex((l) => l.id === id); all.forEach(free);
  if (i < 1) throw new Error(all.length < 2 ? 'This block has one line. Split the line first.' : 'Pick the line the second block should start with, not the first one.');
  const move = all.slice(i), s = Math.max(b.s + 2, Math.min(...move.map((l) => startOf(b, l)))), nb = { key: newId(film, doc, key.replace(/-\d+$/, '')), s, e: b.e, as: null, kind: 'beat', lines: move };
  move.forEach((l) => { if (!l.anim) l.anim = { fn: 'pop', t: s, o: { y: 0, n: 1 } }; if (l.anim.t < s) l.anim.t = s; });
  b.lines = b.lines.filter((l) => !move.includes(l)); b.e = s; b.as = null; b.lines.forEach((l) => { if (l.anim && l.anim.t > b.e - 2) l.anim.t = Math.max(b.s, b.e - 2); });
  doc.blocks.push(nb); order(doc); return nb;
}
export function mergeNext(film, doc, key) {
  const b = doc.blocks.find((x) => x.key === key), n = order(doc) && doc.blocks[doc.blocks.indexOf(b) + 1]; if (!n) throw new Error('There is no block after this one.');
  return mergeBlocks(film, doc, b, n);
}
export function mergeBlocks(film, doc, b, n) {
  [...b.lines, ...n.lines].forEach(free);
  for (const x of [b, n]) for (const l of x.lines) l.anim ??= { fn: 'pop', t: x.s, o: { y: 0, n: 1 } };
  const u = blockBox(film, b), v = blockBox(film, n), c = middle(u); // two blocks that stood in the same place are stacked
  if (Math.min(u.r, v.r) > Math.max(u.l, v.l) && Math.min(u.b, v.b) > Math.max(u.t, v.t)) { const d = u.b + 22 - v.t; for (const l of n.lines) { l.y = r1(l.y + d); l.x = r1(l.x + c[0] - middle(v)[0]); } centre(film, [...b.lines, ...n.lines], ...c); }
  b.lines.push(...n.lines); b.s = Math.min(b.s, n.s); b.e = Math.max(b.e, n.e); b.as = null; b.kind = 'beat'; doc.blocks = doc.blocks.filter((x) => x !== n);
  return b;
}
export function duplicate(film, doc, key) {
  const b = doc.blocks.find((x) => x.key === key), n = clone(b); b.lines.forEach(free); n.key = newId(film, doc, key.replace(/-\d+$/, '')); n.lines = []; doc.blocks.push(n);
  for (const l of clone(b.lines)) { l.id = newId(film, doc, l.id.replace(/-\d+$/, '')); if (l.bar) l.bar = l.id + '-bar'; if (l.box) l.box = l.id + '-box'; l.y = r1(l.y + 40); l.w = null; n.lines.push(l); }
  order(doc); return n;
}

// ----- spoken words
export function owner(doc, i) { for (const b of doc.blocks) for (const l of b.lines) if (l.w?.includes(i)) return { b, l }; return null; }
function takeWord(film, doc, i) { // out of the line that shows it now
  const o = owner(doc, i); if (!o) return; const { b, l } = o, k = l.w.indexOf(i), t = tokens(l.text); free(l);
  if (l.w.length === 1) return removeLines(doc, [l.id]);
  const paired = t.length === l.w.length; l.w = l.w.filter((x) => x !== i); reshape(film, l, () => { l.text = paired ? t.filter((_, j) => j !== k).join(' ') : l.w.map((x) => spoken(film, x)).join(' '); }, k ? 0 : 1, 'base');
  if (!k) sync(film, b, l);
}
const isCaps = (t) => /\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t);
export function wordsToLine(film, doc, list, id) {
  const { l } = lineOf(doc, id); free(l); if (l.look === 'money') throw new Error('A counter shows only its number.');
  for (const i of list) if (!l.w?.includes(i)) takeWord(film, doc, i);
  const { b } = lineOf(doc, id), t = tokens(l.text), caps = isCaps(l.text), had = l.w || [], pairs = had.length === t.length ? had.map((i, k) => [i, t[k]]) : null, add = list.filter((i) => !had.includes(i)).map((i) => [i, cased(spoken(film, i), caps)]);
  const all = [...(pairs || []), ...add].sort((p, q) => p[0] - q[0]);
  reshape(film, l, () => { l.text = pairs ? all.map((p) => p[1]).join(' ') : [l.text, ...add.map((p) => p[1])].join(' '); }, growsFrom(film, b, l), 'base');
  l.w = [...had, ...add.map((p) => p[0])].sort((p, q) => p - q); inside(film, [l]);
  if (had[0] !== l.w[0] || l.anim?.fn === 'words') sync(film, b, l);
}
export function wordsToNewLine(film, doc, list, key) {
  list = [...list].sort((p, q) => p - q); list.forEach((i) => takeWord(film, doc, i));
  const b = doc.blocks.find((x) => x.key === key); if (!b) return wordsToBlock(film, doc, list).lines[0];
  return newLine(film, doc, key, list.map((i) => cased(spoken(film, i), false)).join(' '), list);
}
export function newLine(film, doc, key, text = 'text', list = []) {
  const b = doc.blocks.find((x) => x.key === key), u = blockBox(film, b), like = [...b.lines].sort((p, q) => p.px - q.px)[0];
  const l = make(film, doc, film.shotAt(b.s).id, text, { w: list.length ? list : null, face: like.look === 'box' || like.look === 'money' ? 'semibold' : like.face, px: Math.min(like.px, 130), color: like.color === 'dark' ? 'dark' : null, ls: like.face === 'playfair' ? -0.06 : null });
  l.y = u.b; const box = lineBox(film, l), last = !list.length || Math.max(...b.lines.map((x) => Math.max(...(x.w || [-1])))) < list[0]; // spoken later: under the block, earlier: over it
  l.x = r1((u.l + u.r) / 2 - (box.l + box.r) / 2); l.y = r1(last ? l.y + u.b + 24 - box.t : l.y + u.t - 24 - box.b);
  b.lines.push(l); b.kind = 'beat'; b.lines.forEach((x) => { x.anim ??= { fn: 'pop', t: b.s, o: { y: 0, n: 1 } }; }); b.as = null;
  if (list.length) b.e = Math.max(b.e, Math.min(film.end, onset(film, list[0]) + 12));
  setEntrance(film, b, l, entrances(film)[0].id); if (list.length) sync(film, b, l); else setLineStart(film, b, l, Math.min(b.e - 6, Math.max(...b.lines.map((x) => startOf(b, x))) + 4)); inside(film, b.lines); return l;
}
export function wordsToBlock(film, doc, list) {
  list = [...list].sort((p, q) => p - q); list.forEach((i) => takeWord(film, doc, i));
  const shot = film.shots.find((x) => x.id === film.words[list[0]].shot), t = onset(film, list[0]), near = doc.blocks.filter((b) => film.shotAt(b.s) === shot).sort((p, q) => Math.abs(p.s - t) - Math.abs(q.s - t))[0];
  const text = list.map((i) => cased(spoken(film, i), false)).join(' '), l = make(film, doc, shot.id, text, { w: list, face: film.online ? 'semibold' : 'bold', color: near?.lines.some((x) => x.color === 'dark') ? 'dark' : null });
  const next = doc.blocks.filter((b) => b.s > t).sort((p, q) => p.s - q.s)[0], b = { key: newId(film, doc, `${shot.id}-beat`), s: t, e: Math.max(t + 6, Math.min(next && next.s > film.words[list.at(-1)].t ? next.s : shot.e, shot.e)), as: null, kind: 'beat', lines: [l] };
  const wide = lineBox(film, l); if (wide.r - wide.l > 1100) l.px = r1((l.px * 1100) / (wide.r - wide.l));
  centre(film, [l], ...(near ? middle(blockBox(film, near)) : [960, 540])); doc.blocks.push(b); order(doc);
  setEntrance(film, b, l, entrances(film)[0].id); if (voiceOf(film, l)?.even && list.length > 2) { setEntrance(film, b, l, 'words'); } sync(film, b, l); return b;
}
export function hideWords(film, doc, list) { list.forEach((i) => takeWord(film, doc, i)); }
export function newText(film, doc, f, text = 'text') {
  const shot = film.shotAt(f), l = make(film, doc, shot.id, text, { face: film.online ? 'semibold' : 'bold', });
  const b = { key: newId(film, doc, `${shot.id}-beat`), s: clamp(f, shot.s, shot.e - 6), e: shot.e, as: null, kind: 'beat', lines: [l] }; centre(film, [l], 960, 540); doc.blocks.push(b); order(doc); setEntrance(film, b, l, entrances(film)[0].id); return l;
}

// ---------- the full editor: words are picked, not lines ----------
export const wordsOf = (b) => b.lines.flatMap((l) => l.w || []).sort((p, q) => p - q);
const paired = (l) => !!l.w?.length && l.w.length === tokens(l.text).length;
const still = (t, sfx = '') => ({ fn: 'pop', t, o: { y: 0, n: 1, sfx } }); // simply there, without a sound
const shift = (lines, dx, dy) => { for (const l of lines) { l.x = r1(l.x + dx); l.y = r1(l.y + dy); } };
const seen = (film, lines) => union(lines.map((l) => seenBox(film, l)));
// Cut lines so that the given words stand alone in theirs. Nothing moves and nothing new is heard. Lines whose text is not what is spoken stay whole.
export function loosen(film, doc, list) {
  for (const b of doc.blocks) for (const l of [...b.lines]) {
    if (!paired(l) || l.locked || l.look === 'money' || !l.w.some((i) => list.includes(i)) || l.w.every((i) => list.includes(i))) continue;
    const whole = clone(l), parts = whole.text.split(/(\s+)/), runs = [], size = whole.w.length; let n = 0;
    parts.forEach((p, i) => { if (!p.trim()) return; const on = list.includes(whole.w[n]); if (!runs.length || runs.at(-1).on !== on) runs.push({ on, i, a: n }); n++; });
    whole.anim ??= still(b.s, whole.cue); delete whole.cue; delete l.cue;
    runs.forEach((r, k) => {
      const z = runs[k + 1], text = parts.slice(r.i, z?.i ?? parts.length).join('').trimEnd(), w = whole.w.slice(r.a, z?.a ?? size), piece = k ? { ...clone(whole), id: newId(film, doc, `${film.shotAt(b.s).id}-${slug(text)}`) } : l;
      Object.assign(piece, clone({ ...whole, id: piece.id }), { text, w, x: r1(whole.x + (r.i ? film.ink(parts.slice(0, r.i).join(''), whole.face, whole.px, track(whole)).width : 0)) });
      if (piece.look === 'bluebox') piece.bar = piece.id + '-bar';
      const a = piece.anim, o = a.o, late = a.fn === 'words' ? ((o.n ?? 18) * r.a) / 2 / size : a.fn === 'hop' ? ((o.span ?? 15) * r.a) / size : a.fn === 'motion' && o.by === 'word' ? (o.st || 0) * r.a : 0;
      a.t = Math.min(b.e - 2, a.t + Math.round(late)); if (a.fn === 'hop') o.span = Math.max(1, Math.round(((o.span ?? 15) * w.length) / size));
      if (k) { delete piece.snd; if (!late || o.sfx !== undefined) o.sfx = ''; if (piece.look === 'bluebox') piece.barO = { ...piece.barO, sfx: '' }; b.lines.splice(b.lines.indexOf(l) + k, 0, piece); }
    });
    b.kind = 'beat';
  }
  return doc.blocks.flatMap((b) => b.lines.filter((l) => l.w?.some((i) => list.includes(i))).map((l) => l.id));
}
const spans = (doc) => new Map(doc.blocks.map((b) => [b.key, { s: b.s, e: b.e, first: wordsOf(b)[0] }]));
// A block begins with its first word. A block that touched it before still touches it.
function retime(film, doc, keys, was) {
  for (const key of keys) {
    const b = doc.blocks.find((x) => x.key === key), first = b && wordsOf(b)[0]; if (first === undefined) continue;
    const old = was.get(key), s = onset(film, first), last = wordsOf(b).at(-1);
    if (old && old.first !== first && s !== b.s) {
      for (const x of doc.blocks) { const before = was.get(x.key); if (x === b || !before) continue; if (Math.abs(before.e - old.s) <= 1 && x.s < s) x.e = Math.max(x.s + 4, s); else if (before.e <= old.s && x.e > s && x.s < s) x.e = s; }
      b.s = s; b.lines.forEach((l) => { if (l.anim && l.anim.t < s) l.anim.t = s; });
    }
    if (b.e < onset(film, last) + 6) b.e = Math.max(b.e, b.s + 4, Math.min(film.end, film.words[last].end, ...doc.blocks.filter((x) => x !== b && x.s >= b.e).map((x) => x.s)));
    b.lines.forEach((l) => { if (l.anim && l.anim.t > b.e - 2) l.anim.t = b.e - 2; });
  }
  order(doc);
}
// Put lines over or under the type of a block and keep the middle of it where it was.
function stack(film, b, lines, over) {
  lines.forEach((l) => { l.anim ??= still(b.s); }); b.lines.forEach((l) => { l.anim ??= still(b.s, l.cue); delete l.cue; });
  if (b.lines.length) { const u = seen(film, b.lines), v = seen(film, lines), c = middle(u); shift(lines, c[0] - middle(v)[0], over ? u.t - 22 - v.b : u.b + 22 - v.t); b.lines.push(...lines); b.kind = 'beat'; b.as = null; centre(film, b.lines, ...c); }
  else b.lines.push(...lines);
}
// A small word next to a small line that says the word before or after it becomes part of that line.
function glue(film, b, l) {
  if (!paired(l) || l.look !== 'plain') return null;
  const n = b.lines.find((x) => x !== l && !x.locked && x.look === 'plain' && paired(x) && x.px / l.px < 1.35 && l.px / x.px < 1.35 && (x.w.at(-1) + 1 === l.w[0] || l.w.at(-1) + 1 === x.w[0])); if (!n) return null;
  const front = l.w[0] < n.w[0]; reshape(film, n, () => { n.text = front ? `${l.text} ${n.text}` : `${n.text} ${l.text}`; }, growsFrom(film, b, n), 'base'); n.w = front ? [...l.w, ...n.w] : [...n.w, ...l.w];
  inside(film, [n]); if (front || n.anim?.fn === 'words') sync(film, b, n); return n;
}
function tidy(doc, was) { // a block that lost all its lines gives its time to the one it touched
  for (const b of doc.blocks.filter((x) => !x.lines.length)) { const p = doc.blocks.find((x) => x !== b && x.lines.length && Math.abs((was.get(x.key)?.e ?? -9) - (was.get(b.key)?.s ?? b.s)) <= 1); if (p) p.e = Math.max(p.e, b.e); }
  doc.blocks = doc.blocks.filter((b) => b.lines.length); order(doc);
}
export function sendWords(film, doc, list, key) {
  const was = spans(doc), ids = loosen(film, doc, list), to = doc.blocks.find((b) => b.key === key), from = [];
  ids.forEach((id) => free(lineOf(doc, id).l)); to.lines.forEach(free);
  const over = list[0] < (wordsOf(to).find((i) => !list.includes(i)) ?? -1), out = [];
  for (const b of doc.blocks) { if (b === to) continue; const lines = b.lines.filter((l) => ids.includes(l.id)); if (lines.length) { from.push({ b, lines }); b.lines = b.lines.filter((l) => !lines.includes(l)); } }
  for (const { b, lines } of over ? from.reverse() : from) {
    lines.forEach((l) => { l.anim ??= still(b.s); }); const joined = lines.length === 1 && glue(film, to, lines[0]);
    if (!joined) stack(film, to, lines, over);
    out.push(joined ? joined.id : lines.map((l) => l.id));
  }
  const keys = [...from.map((x) => x.b.key), key]; tidy(doc, was); retime(film, doc, keys, was); return out.flat();
}
// Speech runs in order: moving a word on takes the words after it along, moving it back takes the ones before.
export function moveWords(film, doc, lo, hi, key) {
  const to = doc.blocks.find((b) => b.key === key), has = wordsOf(to), all = doc.blocks.flatMap(wordsOf).sort((p, q) => p - q), later = has[0] > hi;
  const list = !has.length ? all.filter((i) => i >= lo && i <= hi) : later ? all.filter((i) => i >= lo && i < has[0]) : has.at(-1) < lo ? all.filter((i) => i <= hi && i > has.at(-1)) : all.filter((i) => i >= lo && i <= hi && !has.includes(i));
  return list.length ? sendWords(film, doc, list, key) : [];
}
export function moveLine(film, doc, id, key) { // text that nobody speaks
  const was = spans(doc), { b, l } = lineOf(doc, id), to = doc.blocks.find((x) => x.key === key); free(l); to.lines.forEach(free); if (b === to) return;
  b.lines = b.lines.filter((x) => x !== l); const d = l.anim ? l.anim.t - b.s : 0; if (l.anim) l.anim.t = clamp(to.s + d, to.s, to.e - 2); stack(film, to, [l], false); tidy(doc, was);
}
export function splitAt(film, doc, i) { // from this word on, a new block
  const b = owner(doc, i)?.b, after = b ? wordsOf(b).filter((x) => x >= i) : []; if (!after.length || after.length === wordsOf(b).length) return null;
  const loud = new Set(b.lines.map((l) => l.id)); loosen(film, doc, after); b.lines.forEach(free);
  const move = b.lines.filter((l) => l.w?.length && l.w[0] >= i), c = middle(seen(film, b.lines)), s = Math.max(b.s + 2, onset(film, i)), nb = { key: newId(film, doc, b.key.replace(/-\d+$/, '')), s, e: Math.max(b.e, s + 6), as: null, kind: 'beat', lines: move };
  b.lines.forEach((l) => { l.anim ??= still(b.s, l.cue); delete l.cue; }); move.forEach((l) => { l.anim.t = Math.max(s, l.anim.t); });
  const first = move.find((l) => l.w[0] === i); if (first && !loud.has(first.id)) { first.anim.t = s; if (first.anim.o.sfx === '') delete first.anim.o.sfx; if (first.barO?.sfx === '') delete first.barO.sfx; }
  b.lines = b.lines.filter((l) => !move.includes(l)); b.e = s; b.as = null; b.kind = 'beat'; b.lines.forEach((l) => { l.anim.t = Math.max(b.s, Math.min(l.anim.t, s - 2)); });
  doc.blocks.push(nb); order(doc); centre(film, b.lines, ...c); centre(film, nb.lines, ...c); return nb;
}
// The picked words, lo to hi, become one block, whatever blocks they come from.
export function blockFrom(film, doc, lo, hi) {
  let b = owner(doc, lo).b; const z = owner(doc, hi).b;
  if (b === z) { if (lo > wordsOf(b)[0]) return splitAt(film, doc, lo); const next = wordsOf(b).find((i) => i > hi); if (next !== undefined) splitAt(film, doc, next); return b; }
  if (lo > wordsOf(b)[0]) b = splitAt(film, doc, lo);
  const rest = wordsOf(owner(doc, hi).b).find((i) => i > hi); if (rest !== undefined) splitAt(film, doc, rest);
  for (let i = lo; i <= hi; i++) { const o = owner(doc, i)?.b; if (o && o !== b) b = mergeBlocks(film, doc, b, o); }
  return b;
}
const small = (film, b, i, text) => { const like = b.lines.filter((l) => l.look === 'plain' && !l.locked).sort((p, q) => p.px - q.px)[0]; return make(film, null, film.shotAt(b.s).id, text, { id: null, w: i === null ? null : [i], face: like && like.face !== 'playfair' ? like.face : film.online ? 'semibold' : 'bold', px: Math.min(like?.px ?? 110, 130), color: like?.color === 'dark' ? 'dark' : null }); };
// A spoken word that is not on screen comes back, in the block that is up when it is said, else in a block of its own.
export function showWord(film, doc, i, key) {
  const b = doc.blocks.find((x) => x.key === key); if (!b) return wordsToBlock(film, doc, [i]).lines.map((l) => l.id);
  b.lines.forEach(free); const was = spans(doc), l = small(film, b, i, cased(spoken(film, i), false)), over = i < (wordsOf(b)[0] ?? -1);
  l.id = newId(film, doc, `${film.shotAt(b.s).id}-${slug(l.text)}`); l.anim = { fn: 'pop', t: clamp(onset(film, i), 0, film.end - 2), o: {} }; setEntrance(film, b, l, entrances(film)[0].id);
  const n = glue(film, b, l); if (!n) stack(film, b, [l], over); retime(film, doc, [key], was); return [(n || l).id];
}
export function addText(film, doc, f, text = 'Your text') {
  const b = doc.blocks.findLast((x) => f >= x.s && f < x.e && !x.lines.some((l) => l.locked)); if (!b) return newText(film, doc, f, text).id;
  const l = small(film, b, null, text); l.id = newId(film, doc, `${film.shotAt(b.s).id}-${slug(text)}`); l.anim = { fn: 'pop', t: clamp(f, b.s, b.e - 2), o: {} };
  setEntrance(film, b, l, entrances(film)[0].id); stack(film, b, [l], false); return l.id;
}
// Copies of lines, for copy, paste and duplicate. A word is only on screen once, so a copy of a line that is still there is free text.
export function pasteLines(film, doc, lines, f, into) {
  let b = into ? doc.blocks.find((x) => x.key === into) : doc.blocks.findLast((x) => f >= x.s && f < x.e && !x.lines.some((l) => l.locked)); const shot = film.shotAt(f);
  const taken = new Set(doc.blocks.flatMap(wordsOf)), made = clone(lines), fresh = !b;
  if (fresh) { b = { key: newId(film, doc, `${shot.id}-beat`), s: clamp(f, shot.s, shot.e - 6), e: Math.min(shot.e, f + film.fps), as: null, kind: 'beat', lines: [] }; doc.blocks.push(b); }
  const was = spans(doc), groups = {}, first = Math.min(...lines.map((l) => l.anim?.t ?? f)), put = [];
  for (const l of made) {
    l.id = newId(film, { blocks: [...doc.blocks, { key: '', lines: put }] }, l.id.replace(/-\d+$/, '')); if (l.bar) l.bar = l.id + '-bar'; if (l.box) l.box = l.id + '-box'; delete l.locked;
    if (l.w?.some((i) => taken.has(i))) l.w = null; if (groupOf(l)) setGroup(l, (groups[groupOf(l)] ??= freshGroup(doc)));
    l.anim ??= still(f); l.anim.t = clamp(into ? l.anim.t : l.w ? onset(film, l.w[0]) : f + l.anim.t - first, b.s, b.e - 2); put.push(l);
  }
  if (fresh) b.lines.push(...put); else stack(film, b, put, false); retime(film, doc, [b.key], was); return put.map((l) => l.id);
}
export const freshGroup = (doc) => { const have = doc.blocks.flatMap((b) => b.lines.map(groupOf)); let n = 1; while (have.includes('g' + n)) n++; return 'g' + n; };
// Drag a block in time. The blocks beside it give way, unless they were on screen together before.
export function slideBlock(film, doc, key, s) {
  const b = doc.blocks.find((x) => x.key === key), was = spans(doc), old = was.get(key); moveBlock(film, b, s);
  for (const x of doc.blocks) { const o = was.get(x.key); if (x === b) continue; if (o.e <= old.s + 1 && x.e > b.s) { if (b.s < x.s + 4) moveBlock(film, b, x.s + 4); setBlockEnd(film, x, b.s); } if (o.s >= old.e - 1 && x.s < b.e) { if (b.e > x.e - 4) moveBlock(film, b, x.e - 4 - (b.e - b.s)); setBlockStart(film, x, b.e); } }
  order(doc);
}
export function trimBlock(film, doc, key, side, f) {
  const b = doc.blocks.find((x) => x.key === key), was = spans(doc), old = was.get(key), others = doc.blocks.filter((x) => x !== b);
  if (side === 's') setBlockStart(film, b, Math.max(f, ...others.filter((x) => was.get(x.key).e <= old.s).map((x) => x.e)));
  else setBlockEnd(film, b, Math.min(f, ...others.filter((x) => was.get(x.key).s >= old.e).map((x) => x.s)));
  order(doc);
}

// ----- where the picked lines stand
export function moveLines(lines, dx, dy) { shift(lines, dx, dy); }
// parts = the groups that move as one, to = the box they are lined up with
export function align(film, parts, to, side) {
  const at = (u) => ({ l: u.l, r: u.r, t: u.t, b: u.b, cx: (u.l + u.r) / 2, cy: (u.t + u.b) / 2 })[side], across = ['l', 'r', 'cx'].includes(side);
  for (const lines of parts) { const d = at(to) - at(seen(film, lines)); shift(lines, across ? d : 0, across ? 0 : d); }
}
export function spread(film, lines, axis) {
  const [a, z] = axis === 'x' ? ['l', 'r'] : ['t', 'b'], list = lines.map((l) => ({ l, u: seenBox(film, l) })).sort((p, q) => p.u[a] - q.u[a]); if (list.length < 3) return;
  const gap = (list.at(-1).u[z] - list[0].u[a] - list.reduce((n, x) => n + x.u[z] - x.u[a], 0)) / (list.length - 1); let pen = list[0].u[a];
  for (const { l, u } of list) { shift([l], axis === 'x' ? pen - u.l : 0, axis === 'y' ? pen - u.t : 0); pen += u[z] - u[a] + gap; }
}
// ----- how they come in
export function setEnter(film, b, l, name) {
  free(l); const t = startOf(b, l);
  if (name === 'Money' || name === 'Blue bar') { const look = name === 'Money' ? 'money' : 'bluebox'; if (l.look !== look) { setLook(film, b, l, look); if (name === 'Blue bar') l.face = 'semibold'; } if (look === 'money') { l.anim = { fn: 'money', t, o: {} }; count(l); delete l.barO; delete l.lead; return; } }
  if (l.look === 'money' && l.anim.fn === 'money') { l.barO = { n: 27 }; l.lead = 0; }
  wear(l, t, name, b.e - t);
}
export const landed = (b, l) => clamp(Math.ceil(startOf(b, l) + lengthOf(l)) + 1, b.s, b.e - 1); // the frame a line stands still
export const lateOf = (film, b, l) => startOf(b, l) - (l.w?.length ? onset(film, l.w[0]) : b.s);
export const setLate = (film, b, l, v) => setLineStart(film, b, l, (l.w?.length ? onset(film, l.w[0]) : b.s) + v);

// ----- his layouts
const ENTER = (film) => ({ rise: entrances(film)[0].id, slide: entrances(film)[1].id, pop: 'bounce', bounce: 'hop', words: 'words', cut: entrances(film)[0].id });
export const unitsOf = (q) => q.rows.flatMap((r) => r.units);
const flexible = (q) => q.rows.length === 1 && new Set(unitsOf(q).map((u) => [u.size, u.face, u.look].join())).size === 1; // one row of equal words takes any number of them
export const blockTokens = (film, b) => reading(b).flatMap((l) => { const t = tokens(l.text), paired = l.w?.length === t.length; return t.map((x, k) => ({ w: paired ? l.w[k] : null, line: l, text: paired && isCaps(x) ? (plain(spoken(film, l.w[k])) === plain(x) ? spoken(film, l.w[k]) : x) : x })); });
export const fitsLayout = (film, b, q) => flexible(q) || unitsOf(q).length <= blockTokens(film, b).length;
// Share the words out over the groups of the layout: lines stay together when there are as many, else by how long his own words are there.
function share(list, lines, units) {
  if (lines.length === units.length) return lines.map((l) => list.filter((t) => t.line === l));
  const len = (t) => t.length + 1, all = list.reduce((n, t) => n + len(t.text), 0), his = units.reduce((n, u) => n + len(u.text), 0), want = units.map((u) => (len(u.text) / his) * all), memo = new Map();
  const best = (i, k) => { // cheapest way to give the words from i on to the groups from k on
    if (k === units.length) return i === list.length ? [0] : [1e9]; const id = i * 99 + k; if (memo.has(id)) return memo.get(id); let out = [1e9], n = 0;
    for (let j = i + 1; j <= list.length - (units.length - k - 1); j++) { n += len(list[j - 1].text); const rest = best(j, k + 1), cost = (n - want[k]) ** 2 / want[k] + rest[0] + (j < list.length && list[j - 1].line === list[j]?.line ? 1.5 : 0); if (cost < out[0]) out = [cost, j, ...rest.slice(1)]; }
    memo.set(id, out); return out; };
  const cuts = [0, ...best(0, 0).slice(1)]; return units.map((_, k) => list.slice(cuts[k], cuts[k + 1]));
}
export function applyLayout(film, doc, key, q) {
  const b = doc.blocks.find((x) => x.key === key); b.lines.forEach(free);
  const list = blockTokens(film, b), old = reading(b), units = flexible(q) ? old.map(() => unitsOf(q)[0]) : unitsOf(q);
  if (list.length < units.length) throw new Error(`This layout needs ${units.length} words or more.`);
  const parts = share(list, old, units), dark = old.some((l) => l.color === 'dark'), [cx, cy] = middle(blockBox(film, b)), x = cx / 19.2, y = cy / 10.8; let n = 0;
  const rows = q.rows.map((r) => ({ align: r.align, dx: r.dx ?? 0, gap: r.gap, space: r.space, units: (flexible(q) ? units : r.units).map((u) => { const p = parts[n++]; return { ...u, part: p, text: p.map((t) => cased(t.text, u.caps)).join(' '), fixed: false, given: false }; }) }));
  const zone = x < 38 ? 'left' : x > 62 ? 'right' : y > 66 ? 'chest' : ['left', 'right', 'chest'].includes(q.zone) ? 'seam' : q.zone, box = film.set.fitter(rows, q.id).fit(zone, Math.min(95, 2 * Math.min(x - 2.5, 97.5 - x)));
  const ox = cx - (box[0] + box[2]) / 2, oy = cy - (box[1] + box[3]) / 2, enter = ENTER(film); b.lines = []; b.as = q.id; b.kind = 'beat';
  const ids = old.map((l) => l.id), split = [];
  for (const R of rows) for (const u of R.units) {
    const w = u.part.every((t) => t.w !== null) ? u.part.map((t) => t.w) : null, was = u.part[0].line, id = ids.includes(was.id) ? was.id : ids[0] ?? newId(film, doc, `${film.shotAt(b.s).id}-${slug(u.text)}`); if (ids.includes(id)) ids.splice(ids.indexOf(id), 1);
    const l = make(film, doc, '', u.text, { id, face: u.face, look: 'plain', px: r1(u.px), ls: u.face === 'playfair' ? -0.06 : null, w, x: r1(ox + R.x + u.x - u.ink.box[0]), y: r1(oy + R.y - u.ink.base), color: dark && u.look === 'plain' ? 'dark' : null });
    b.lines.push(l); const t = w ? onset(film, w[0]) : startOf({ s: b.s }, was); l.anim = { fn: 'pop', t: clamp(t, b.s, b.e - 2), o: {} };
    if (u.look === 'box') l.look = 'box'; else if (u.look === 'bluebox') setLook(film, b, l, NUMBER.test(l.text) && +l.text.match(NUMBER)[2] >= 100 ? 'money' : 'bluebox'); else l.look = u.look;
    if (u.look !== 'bluebox') { const v = voiceOf(film, l), long = v && onset(film, w.at(-1)) - onset(film, w[0]) > 14; setEntrance(film, b, l, u.enter === 'words' || (long && v.even && u.enter !== 'pop' && u.enter !== 'bounce') ? (u.size >= 11 && long ? 'words-slide' : 'words') : enter[u.enter]); if (long && !v.even && u.look === 'plain') split.push(l.id); }
    if (w) sync(film, b, l);
  }
  inside(film, b.lines); split.forEach((id) => separate(film, doc, id)); // he pauses inside the line: one line per word
  return b;
}

// ----- cameras
export const EASES = [['push', 'Push: fast, then settles'], ['even', 'Even: slow and steady'], ['glide', 'Glide: starts from rest'], ['into', 'Into: speeds up to the cut'], ['calm', 'Calm push'], ['dash', 'Dash']];
export const room = (s) => Math.max(0, (s - 1) * 50); // how far the picture can move before its edge shows, in % of the frame
export function setPose(p, change) { Object.assign(p, change); p.s = clamp(+p.s.toFixed(3), 1, 3); const m = room(p.s); p.x = r1(clamp(p.x, -m, m)); p.y = r1(clamp(p.y, -m, m)); for (const k of ['x', 'y']) if (Math.abs(p[k]) > m) p[k] = Math.sign(p[k]) * Math.floor(m * 10) / 10; }
export function changePose(doc, c, side, change) {
  const list = camsOf(doc, c.ids[0]).filter((x) => !x.locked), at = list.indexOf(c), mate = side === 'to' ? list[at + 1] : list[at - 1], other = side === 'to' ? 'from' : 'to', tied = mate && same(mate[other], c[side]);
  setPose(c[side], change); if (tied) mate[other] = { ...c[side] };
}
export const camsOf = (doc, shot) => doc.cams.filter((c) => c.ids.includes(shot)).sort((a, b) => a.t - b.t);
export function addCam(film, doc, shot) {
  const list = camsOf(doc, shot.id), last = list.at(-1), t = last ? Math.min(shot.e - 6, Math.max(last.t + Math.round(last.n * film.fps), Math.round((shot.s + shot.e) / 2))) : shot.s, from = last && !last.locked ? { ...last.to } : { s: 1, x: 0, y: 0 };
  if (last && t <= last.t) throw new Error('This shot is too short for another move.');
  const c = { key: `new${Date.now().toString(36)}${doc.cams.length}`, ids: [shot.id], t, n: +((shot.e - t) / film.fps).toFixed(2), from, to: { ...from }, ease: 'push', blur: null }; setPose(c.to, { s: from.s + 0.12 }); doc.cams.push(c); return c;
}

// ---------- the learning file: what the film was, what the editor made of it ----------
export function describe({ name, folder, version, before, film, doc, soundNames }) {
  const old = before.doc, pc = (v, n) => +((v / n) * 100).toFixed(1), sec = (f) => (f / film.fps).toFixed(2), sound = (l) => { if (l.snd) return `${l.snd.file} at ${l.snd.vol} dB`; const s = l.cue ?? l.anim?.o.sfx; return s === undefined ? 'auto' : s ? soundNames[s] || s : 'silent'; };
  const lineText = (b, l) => { const x = lineBox(film, l), at = startOf(b, l), v = l.w?.length ? at - film.words[l.w[0]].t : null; return `“${l.text}” ${l.face}${l.look !== 'plain' ? ' ' + l.look : ''}, ${pc(l.px, H)} % tall, centre ${pc((x.l + x.r) / 2, W)} / ${pc((x.t + x.b) / 2, H)} %, ${l.anim?.fn === 'motion' ? `${l.anim.o.as || 'own'}, changed by hand` : entranceOf(l)}${l.anim?.o.n ? ` ${l.anim.o.n} frames` : ''} at ${sec(at)} s${v === null ? '' : ` (${v > 0 ? '+' : ''}${v} frames from its word)`}${l.exit ? `, leaves with ${l.exit.as || 'its own move'}` : ''}, sound ${sound(l)}${l.color ? `, colour ${l.color}` : ''}${l.boxColor ? `, box ${l.boxColor}` : ''}`; };
  const blockText = (b) => { const u = blockBox(film, b); return [`- Block ${sec(b.s)}–${sec(b.e)} s, layout ${b.as || (b.kind === 'cap' ? 'small caption box' : 'free')}, ${pc(u.r - u.l, W)} x ${pc(u.b - u.t, H)} % of the frame, centre ${pc((u.l + u.r) / 2, W)} / ${pc((u.t + u.b) / 2, H)} %`, ...reading(b).map((l) => `  - ${lineText(b, l)}`)]; };
  const camText = (c) => (c.locked ? '- a move written in code' : `- ${sec(c.t)} s for ${c.n} s, ${c.ease}: zoom ${c.from.s} x ${c.from.x} y ${c.from.y} → zoom ${c.to.s} x ${c.to.x} y ${c.to.y}${c.blur ? ', out of a blur' : ''}`);
  const shade = (s) => { const on = Object.keys(s).filter((k) => s[k] === true); return on.length ? on.join(', ') + (s.dark < 100 ? ` at ${s.dark} %` : '') : 'none'; }, list = [], data = [];
  for (const shot of film.shots) {
    const pick = (d) => ({ blocks: d.blocks.filter((b) => film.shotAt(b.s) === shot), cams: camsOf(d, shot.id), shade: d.shades[shot.id] || {} }), a = pick(old), z = pick(doc), slim = (q) => q.blocks.map(({ key, ...b }) => ({ ...b, lines: b.lines.map(({ id, bar, box, fixed, ...l }) => l) }));
    const type = !same(slim(a), slim(z)), cam = !same(a.cams.map((c) => ({ ...c, key: 0 })), z.cams.map((c) => ({ ...c, key: 0 }))), dark = !same(a.shade, z.shade); if (!type && !cam && !dark) continue;
    list.push(`## ${shot.id} · ${sec(shot.s)}–${sec(shot.e)} s${shot.kind ? ' · ' + shot.kind : ''}`, '', `Said: ${film.words.filter((w) => w.shot === shot.id).map((w) => w.w).join(' ') || '(no word times)'}`, '');
    if (type) list.push('Type before:', ...(a.blocks.length ? a.blocks.flatMap(blockText) : ['- none']), '', 'Type after:', ...(z.blocks.length ? z.blocks.flatMap(blockText) : ['- none']), '');
    if (cam) list.push('Camera before:', ...(a.cams.length ? a.cams.map(camText) : ['- none']), 'Camera after:', ...(z.cams.length ? z.cams.map(camText) : ['- none']), '');
    if (dark) list.push(`Shade: ${shade(a.shade)} → ${shade(z.shade)}`, ''); data.push({ shot: shot.id, said: film.words.filter((w) => w.shot === shot.id).map((w) => w.w).join(' '), before: a, after: z });
  }
  const head = [`# What I changed by hand: ${name}`, '', `Cold open, ${film.online ? 'online' : 'studio'} episode, ${film.fps} fps. Before = ${version.before}, after = ${version.after}. Project folder: ${folder}`, '',
    '**For Claude.** The editor changed this film in the caption editor of VibeMotion and gives you this file to learn from. Compare before and after shot by shot and look for what repeats: size, place, words per block, which word is big, layout choice, entrance, timing against the voice, sound, camera framing, shade. Tell the editor which rules you see, with the shots that show them, and which changes look like a one-off for this film. Change the cold-open-code skill (`references/design.md`, layouts or scripts) only after the editor agrees. This film itself is already done; do not edit it.', '',
    'Sizes and places are % of the frame. “Frames from its word” is the entrance minus the moment the word is heard. y of a camera above 0 = the picture moves down.', '', `${data.length} of ${film.shots.length} shots changed.`, ''];
  return { count: data.length, md: [...head, ...list, '## Exact values', '', 'Times in frames, places in pixels of 1920 x 1080.', '', '```json', JSON.stringify(data), '```', ''].join('\n') };
}
