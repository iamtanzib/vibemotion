// Caption templates and caption-document operations for the Captions tab. Pure functions: layout takes a `measure`
// function (element -> {w, h} in composition pixels), so the same code runs in the browser and in tests.
//
// A template is JSON: { name, anim?, bx? (block centre x, default 540), slots: [...in reading order, exactly one hero] }
//   hero slot: style keys + maxW (widest the main word may get before it shrinks, default 940)
//   line slot: style keys + to ("hero" | "prev": the line placed just before it, going outward from the hero)
//              + x: [myEdge, refEdge, px] with edges l|c|r, + y: [myEdge, refEdge, px] with edges t|m|b
//   style keys: font, weight, size, track (em), color (white|gold|navy|cream|#hex), case (none|upper|lower), italic, box (none|pill|bar)
// Built-ins: the approved 5280 Ad 2 devices and the minimal-short-form-editor caption devices (Stack, Pill, Bar, Big,
// bold line), each with its entrance. Applying one keeps the words and re-flows them; the editor adjusts after.
export const STYLE_KEYS = ['font', 'weight', 'size', 'track', 'color', 'case', 'italic', 'box'];
const LINE = { font: 'Inter Tight', weight: 400, size: 62, track: -0.04, color: 'white', case: 'none', italic: false, box: 'none' };
const GOLD = { font: 'Inter Tight', weight: 600, size: 150, track: -0.058, color: 'gold', case: 'none', box: 'none' };

export const BUILTIN = [
  { name: 'Line + keyword', anim: 'up', slots: [
    { role: 'lead', ...LINE, to: 'hero', x: ['l', 'l', 0], y: ['b', 't', -2] },
    { role: 'hero', ...GOLD, maxW: 900 }] },
  { name: 'Gold stack', anim: 'up', slots: [
    { role: 'lead', ...LINE, to: 'hero', x: ['l', 'l', 0], y: ['b', 't', -2] },
    { role: 'hero', ...GOLD, maxW: 900 },
    { role: 'lead', ...LINE, to: 'hero', x: ['r', 'r', 0], y: ['t', 'b', 2] }] },
  { name: 'Centred stack', anim: 'up', slots: [
    { role: 'lead', ...LINE, weight: 500, size: 58, track: -0.03, to: 'hero', x: ['c', 'c', 0], y: ['b', 't', -4] },
    { role: 'hero', ...GOLD, size: 160 },
    { role: 'lead', ...LINE, weight: 500, size: 58, track: -0.03, to: 'hero', x: ['c', 'c', 0], y: ['t', 'b', -4] }] },
  { name: 'Caps + pill', anim: 'up', slots: [
    { role: 'lead', ...LINE, weight: 600, size: 76, case: 'upper', to: 'prev', x: ['l', 'l', 0], y: ['b', 't', -20] },
    { role: 'lead', ...LINE, weight: 600, size: 76, case: 'upper', to: 'hero', x: ['r', 'l', -20], y: ['m', 'm', 0] },
    { role: 'hero', ...GOLD, weight: 600, size: 76, track: -0.04, color: 'navy', case: 'upper', box: 'pill' }] },
  { name: '! Bar !', anim: 'up', slots: [
    { role: 'lead', ...LINE, to: 'hero', x: ['c', 'c', 0], y: ['b', 't', -12] },
    { role: 'hero', ...GOLD, weight: 700, size: 104, track: -0.035, color: 'navy', case: 'upper', box: 'bar' },
    { role: 'lead', ...LINE, to: 'hero', x: ['c', 'c', 0], y: ['t', 'b', 14] }] },
  { name: 'Giant word', anim: 'up', slots: [
    { role: 'lead', ...LINE, to: 'hero', x: ['l', 'l', 4], y: ['b', 't', 6] },
    { role: 'hero', ...GOLD, size: 212, track: -0.065, maxW: 960 },
    { role: 'lead', ...LINE, size: 58, to: 'hero', x: ['r', 'r', -8], y: ['t', 'b', 0] }] },
  { name: 'Bold line', anim: 'up', slots: [
    { role: 'hero', ...LINE, weight: 700, size: 96, maxW: 960 }] },
  { name: 'Plain caption', anim: 'up', slots: [
    { role: 'hero', ...LINE, weight: 700, size: 72, maxW: 960 }] },
  { name: 'Slide-in keyword', anim: 'left', slots: [
    { role: 'lead', ...LINE, to: 'hero', x: ['l', 'l', 0], y: ['b', 't', -2] },
    { role: 'hero', ...GOLD, size: 140, maxW: 900 }] },
  { name: 'Left editorial', anim: 'up', slots: [
    { role: 'lead', ...LINE, size: 58, track: -0.03, to: 'hero', x: ['l', 'l', 6], y: ['b', 't', -4] },
    { role: 'hero', ...GOLD, weight: 700, track: -0.055 },
    { role: 'lead', ...LINE, size: 58, track: -0.03, to: 'hero', x: ['l', 'l', 6], y: ['t', 'b', -4] }] },
  { name: 'Serif italic', anim: 'fade', slots: [
    { role: 'lead', font: 'Inter', weight: 500, size: 40, track: 0.2, color: 'white', case: 'upper', box: 'none', to: 'hero', x: ['c', 'c', 0], y: ['b', 't', -14] },
    { role: 'hero', font: 'Instrument Serif', weight: 400, italic: true, size: 200, track: -0.02, color: 'gold', case: 'none', box: 'none' },
    { role: 'lead', font: 'Inter', weight: 500, size: 40, track: 0.2, color: 'white', case: 'upper', box: 'none', to: 'hero', x: ['c', 'c', 0], y: ['t', 'b', 10] }] },
];

const AF = { left: 0, center: 0.5, right: 1 }, EDGE = { l: 'left', c: 'center', r: 'right' };
export const rect = (e, measure) => { const { w, h } = measure(e), l = e.x - w * AF[e.anchor || 'center'], t = e.y - h / 2; return { l, c: l + w / 2, r: l + w, t, m: e.y, b: t + h, w, h }; };
export function blockBox(b, measure) {
  const rs = b.els.map((e) => rect(e, measure));
  const l = Math.min(...rs.map((r) => r.l)), r = Math.max(...rs.map((r) => r.r)), t = Math.min(...rs.map((r) => r.t)), bo = Math.max(...rs.map((r) => r.b));
  return { l, r, t, b: bo, w: r - l, h: bo - t, c: (l + r) / 2, m: (t + bo) / 2 };
}
export const readingOrder = (b) => b.els.map((e, i) => [e, i]).sort((a, c) => a[0].words[0] - c[0].words[0] || a[1] - c[1]).map((p) => p[0]);

function put(e, ref, X, Y, measure) {
  const R = rect(ref, measure), { h } = measure(e);
  e.anchor = EDGE[X[0]];
  e.x = Math.round(R[X[1]] + X[2]);
  const ey = R[Y[1]] + Y[2];
  e.y = Math.round(Y[0] === 't' ? ey + h / 2 : Y[0] === 'b' ? ey - h / 2 : ey);
}

// Re-flow a block into a template. The block keeps its words and texts; lines map to slots outward from the keyword.
// A block without a keyword gets one: its longest line. Returns the block (mutated).
export function applyTemplate(b, t, measure, { aroll = b.aroll } = {}) {
  let order = readingOrder(b);
  if (!order.some((e) => e.role === 'hero')) order.reduce((a, e) => (e.text.length > a.text.length ? e : a)).role = 'hero';
  order = readingOrder(b);
  const hi = order.findIndex((e) => e.role === 'hero'), th = t.slots.findIndex((s) => s.role === 'hero');
  if (th < 0) throw new Error('A template needs one main word slot.');
  const hero = order[hi], before = order.slice(0, hi).reverse(), after = order.slice(hi + 1);
  const tB = t.slots.slice(0, th).reverse(), tA = t.slots.slice(th + 1);
  const y0 = b.els.every((e) => Number.isFinite(e.x)) ? blockBox(b, measure).m : (aroll ? 1135 : 960);
  let k = 1, bb;
  for (let pass = 0; pass < 4; pass++) {
    const pick = (s) => { const o = {}; STYLE_KEYS.forEach((key) => (o[key] = s[key] ?? LINE[key])); o.size = Math.round(o.size * k); return o; };
    const hs = t.slots[th];
    Object.assign(hero, pick(hs), { anchor: 'center', x: 0, y: 0 });
    const hw = measure(hero).w, maxW = hs.maxW || 940;
    if (hw > maxW) hero.size = Math.floor(hero.size * maxW / hw);
    const place = (els, slots, up) => {
      let prev = hero, last = null;
      els.forEach((e, i) => {
        const s = slots[i];
        if (s) { Object.assign(e, pick(s)); put(e, s.to === 'prev' ? prev : hero, s.x, s.y, measure); last = s; }
        else { // more lines than the template has: stack them past the last one, same alignment
          Object.assign(e, pick(last || slots[slots.length - 1] || LINE));
          const a = prev === hero ? 'c' : prev.anchor[0], gap = Math.round(0.12 * e.size);
          put(e, prev, [a, a, 0], up ? ['b', 't', -gap] : ['t', 'b', gap], measure);
        }
        prev = e;
      });
    };
    place(before, tB, true); place(after, tA, false);
    bb = blockBox(b, measure);
    if (bb.w <= 980) break;
    k *= 975 / bb.w;
  }
  let dx = (t.bx ?? 540) - bb.c, dy = y0 - bb.m;
  if (bb.l + dx < 40) dx = 40 - bb.l; else if (bb.r + dx > 1040) dx = 1040 - bb.r;
  if (bb.t + dy < 80) dy = 80 - bb.t; else if (bb.b + dy > 1840) dy = 1840 - bb.b;
  b.els.forEach((e) => { e.x = Math.round(e.x + dx); e.y = Math.round(e.y + dy); });
  // stacking follows reading order, keyword in the middle: lines added later stay on top of it
  readingOrder(b).forEach((e, i) => (e.z = i));
  if (t.anim) b.anim = t.anim;
  b.design = { ...(b.design || {}), from: 'template:' + t.name };
  return b;
}

// Describe a designed block as a template: each line tied to the keyword or to its neighbour, whichever is closer.
export function captureTemplate(b, name, measure) {
  const order = readingOrder(b), hi = order.findIndex((e) => e.role === 'hero');
  if (hi < 0) throw new Error('Mark one line as the main word first.');
  const style = (e) => Object.fromEntries(STYLE_KEYS.map((k) => [k, e[k] ?? LINE[k]]));
  const best = (a, c, edges) => { let o = null; edges.forEach((m) => edges.forEach((r) => { const d = a[m] - c[r]; if (!o || Math.abs(d) < Math.abs(o[2]) - 0.5) o = [m, r, Math.round(d)]; })); return o; };
  const rel = (e, ref) => { const a = rect(e, measure), c = rect(ref, measure); return { x: best(a, c, ['l', 'c', 'r']), y: best(a, c, ['t', 'm', 'b']) }; };
  const cost = (r) => Math.abs(r.x[2]) + Math.abs(r.y[2]);
  const slots = order.map((e, j) => {
    if (j === hi) return { role: 'hero', ...style(e), maxW: 940 };
    const prev = j < hi ? order[j + 1] : order[j - 1];
    const rh = rel(e, order[hi]), rp = prev.role === 'hero' ? null : rel(e, prev);
    const use = rp && cost(rp) + 1 < cost(rh) ? { to: 'prev', ...rp } : { to: 'hero', ...rh };
    return { role: 'lead', ...style(e), ...use };
  });
  return { name: String(name).slice(0, 60), anim: b.anim, bx: Math.round(blockBox(b, measure).c), slots };
}

// ---------- document operations ----------
const clean = (w) => w.replace(/[,.!?;:"]+$/g, '').replace(/^["]+/, '');
export const wordsText = (doc, a, z) => doc.words.slice(a, z + 1).map((w) => clean(w.w)).join(' ');

// Text of an element after its words changed: keep the editor's own casing word by word when the counts match.
export function retext(doc, e, a, z) {
  const toks = e.text.split(' '), n = e.words[1] - e.words[0] + 1;
  if (toks.length === n) return toks.slice(a - e.words[0], z - e.words[0] + 1).join(' ');
  return wordsText(doc, a, z);
}

export const nextId = (doc) => String(1 + Math.max(0, ...doc.blocks.map((b) => parseInt(b.id, 10)).filter(Number.isFinite)));

// Split a block at word w: lines before w stay, lines from w on move to a new block that starts on w.
export function splitBlock(doc, blockId, w) {
  const b = doc.blocks.find((x) => x.id === blockId);
  if (!b) throw new Error('Caption not found.');
  const first = Math.min(...b.els.map((e) => e.words[0])), last = Math.max(...b.els.map((e) => e.words[1]));
  if (!(w > first && w <= last)) throw new Error('Pick a word inside this caption, after its first word.');
  const t = doc.words[w].s;
  if (!(t > b.s && t < b.e)) throw new Error('That word is outside the caption\'s time.');
  const keep = [], move = [];
  for (const e of b.els) {
    if (e.words[1] < w) keep.push(e);
    else if (e.words[0] >= w) move.push(e);
    else {
      const right = { ...JSON.parse(JSON.stringify(e)), id: e.id + '2', words: [w, e.words[1]], text: e.textLocked ? e.text : retext(doc, e, w, e.words[1]) };
      if (!e.textLocked) e.text = retext(doc, e, e.words[0], w - 1);
      e.words = [e.words[0], w - 1];
      keep.push(e); move.push(right);
    }
  }
  const nb = { ...JSON.parse(JSON.stringify({ ...b, els: [] })), id: nextId(doc), s: t, els: move };
  b.els = keep; b.e = t;
  for (const part of [b, nb]) if (!part.els.some((e) => e.role === 'hero')) part.els.reduce((a, e) => (e.text.length > a.text.length ? e : a)).role = 'hero';
  doc.blocks.splice(doc.blocks.indexOf(b) + 1, 0, nb);
  return nb;
}

// Merge a block with the next one on its track: one caption from the first start to the second end.
export function mergeNext(doc, blockId) {
  const b = doc.blocks.find((x) => x.id === blockId);
  const n = doc.blocks.filter((x) => (x.track || 0) === (b.track || 0) && x.s >= b.e - 1e-6).sort((x, y) => x.s - y.s)[0];
  if (!n) throw new Error('No caption after this one on its track.');
  const ids = new Set(b.els.map((e) => e.id));
  for (const e of n.els) { let id = e.id; while (ids.has(id)) id += '2'; ids.add(id); b.els.push({ ...e, id, z: e.z + b.els.length, role: 'lead' }); }
  b.e = n.e;
  doc.blocks.splice(doc.blocks.indexOf(n), 1);
  return b;
}

// A new caption from words a..z: one line, on track 0 if free, else track 1.
export function newBlock(doc, a, z, aroll = true) {
  const s = doc.words[a].s, e = Math.max(doc.words[z].e + 0.3, s + 0.5);
  const busy = (track) => doc.blocks.some((x) => (x.track || 0) === track && x.s < e - 1e-6 && x.e > s + 1e-6);
  const track = busy(0) ? (busy(1) ? 2 : 1) : 0;
  const nb = { id: nextId(doc), s, e, aroll, anim: 'up', track, els: [{ id: 'hero', role: 'hero', text: wordsText(doc, a, z), words: [a, z], ...LINE, weight: 700, size: 72, anchor: 'center', x: 540, y: aroll ? 1135 : 960, z: 0 }] };
  doc.blocks.push(nb); doc.blocks.sort((x, y) => x.s - y.s);
  return nb;
}

// A word's text changed: every line showing it follows, unless its text was typed by hand.
export function renameWord(doc, id, text) {
  doc.words[id].w = text;
  for (const b of doc.blocks) for (const e of b.els) {
    if (e.textLocked || id < e.words[0] || id > e.words[1]) continue;
    const toks = e.text.split(' '), n = e.words[1] - e.words[0] + 1;
    if (toks.length === n) {
      // keep how the line showed the word: ALL CAPS stays caps, a capitalised word stays capitalised
      const k = id - e.words[0], was = toks[k] || '', nw = clean(text);
      const caps = was.length > 1 && was === was.toUpperCase() && was !== was.toLowerCase();
      const cap = was[0] && was[0] !== was[0].toLowerCase();
      toks[k] = caps ? nw.toUpperCase() : cap ? nw.charAt(0).toUpperCase() + nw.slice(1) : nw;
      e.text = toks.join(' ');
    } else e.text = wordsText(doc, e.words[0], e.words[1]);
  }
}
