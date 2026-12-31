// How type comes in and goes out in a cold open, and what is heard with it. His own animations stay calls on the cold open kit
// (k.lift, k.words ...); one that was changed by hand, and every way of going out, is written as k.motion and k.leave. The code of those
// two (motionKit) is copied into the page of the film, so the film plays and renders without VibeMotion.

// Runs in the film, in the editor and, without a page, in the skill's sound.mjs. It must not use anything from outside itself, and no
// single letter "k." call: the editor looks for those in the script of a film.
export function motionKit(root) {
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const bez = (x1, y1, x2, y2) => {
    const c = (a, b, s) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
    return (x) => { if (x <= 0) return 0; if (x >= 1) return 1; let lo = 0, hi = 1, s = x; for (let i = 0; i < 30; i++) { s = (lo + hi) / 2; if (c(x1, x2, s) < x) lo = s; else hi = s; } return c(y1, y2, s); };
  };
  const late = bez(1, 0, 1, 0.5);
  const EASE = { Sharp: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 3 * x ** (2 / 3) - 2 * x), Dash: bez(0.107, 0, 0, 1), Glide: bez(0.333, 0, 0, 1), Calm: bez(0.3, 0, 0.1, 1), Soft: bez(1 / 3, 0, 2 / 3, 1), Even: clamp, Words: (x) => 1 - late(1 - x) };
  // x, y in 1080p pixels, n and fade in frames, s = size at the start in %, by = line, word or letter, st = frames from one piece to the next,
  // lag = frames before the first, be and bn = curve and length of the blur, tint 1 = blue for 7 frames, 2 = blue until it stands.
  const MOVE = { x: 0, y: 0, n: 8, fade: 0, blur: 0, s: 100, ease: 'Sharp', by: 'line', st: 0, lag: 0, bounce: 0, ring: 0, flick: 0, tint: 0, bn: 0, be: 'Soft', count: 0 };
  const SIGN = [0.9, 0.2, 0, 0.75, 0, 1, 1, 0.25, 1, 1, 1, 0.5, 1];
  const LAMP = [[0, 1], [4.32, 1], [4.59, 0], [4.86, 0.93], [5.13, 0], [5.4, 1], [16.19, 1], [16.46, 0.37], [16.73, 0.62], [17, 1]], LAST = [[0, 1], [5.67, 1], [6.88, 0.05], [8.1, 1]];
  const key = (f, list) => { for (let i = 1; i < list.length; i++) if (f < list[i][0]) return list[i - 1][1] + ((list[i][1] - list[i - 1][1]) * (f - list[i - 1][0])) / (list[i][0] - list[i - 1][0]); return list[list.length - 1][1]; };
  const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  // past the end and back, smaller each time, at rest on the last frame
  const spring = (p, amount) => { if (p >= 1) return 0; if (p < 0.14) return 1 - p / 0.14; const r = (p - 0.14) / 0.86; return (-amount / 100) * Math.sin(2.6 * Math.PI * r) * Math.exp(-2.15 * r) * (1 - r ** 4); };
  const hop = (p, amount) => { const s = Math.max(0, p) * 0.6, m = p >= 1 ? 0 : Math.cos(4 * Math.PI * s) / Math.exp(7 * s); return s > 0.125 ? (m * amount) / 17 : m; };
  const punch = (f, fps) => { const r = (f - 30) / fps; return f < 21 ? 1 : f < 25.5 ? 1 + (0.123 * (f - 21)) / 4.5 : f < 30 ? 1.123 - (0.123 * (f - 25.5)) / 4.5 : 1 - (0.034 * Math.sin(4 * Math.PI * r)) / Math.exp(4 * r); };
  const counted = (text, f) => text.replace(/\d+/, (d) => { const a = Math.round(d * 0.9); return Math.round(a + (d - a) * EASE.Soft((f - 3) / 23)); });
  // Where one piece is f frames after the text started. Going out runs the same backwards.
  const motion = (m, f, i, c, fps) => {
    const at = { x: 0, y: 0, s: 1, b: 0, o: 1, tint: 0 };
    if (m.flick === 2) return { ...at, o: f < 0 ? 0 : SIGN[Math.min(12, Math.floor((f * 13) / m.n + 0.001))] };
    if (m.flick) {
      const F = (f * 17) / m.n; if (F < 0) return { ...at, o: 0 }; let rank = 0; for (let j = 0; j < c; j++) if (hash(j + 10) < hash(i + 10)) rank++;
      const a = clamp(F / 2.85), b = key(F, LAST); return { ...at, o: key(F, LAMP) * (1 - clamp(Math.min(Math.max(a, b) * c, rank + 1) - Math.max(Math.min(a, b) * c, rank))) };
    }
    const g = f - m.lag - (m.by === 'line' ? 0 : i * m.st); if (g < 0) return { ...at, o: 0 };
    const E = EASE[m.ease], q = m.bounce ? (m.ring ? hop : spring)(g / m.n, m.bounce) : 1 - E(g / m.n);
    return { x: m.x * q, y: m.y * q, s: Math.max(0, 1 + (m.s / 100 - 1) * q) * (m.count ? punch(f, fps) : 1), b: m.blur * (1 - EASE[m.be](g / (m.bn || m.n * 0.7))), o: m.fade ? (m.bounce ? EASE.Even : E)(g / m.fade) : 1, tint: !m.tint ? 0 : m.tint === 2 ? 1 - E(g / m.n) : 1 - EASE.Soft(g / 7) };
  };
  const length = (m, c) => Math.max(m.count ? 44 : 0, m.lag + Math.max(m.n, m.fade) + (m.by === 'line' || m.flick ? 0 : m.st * (c - 1)));
  const blue = (m) => (m.tint === 2 ? '37 99 235' : '0 121 255');

  // In the film: the kit gets two more calls. They are drawn after the kit's own, in the same step of the timeline.
  function wrap() {
    const Kit = root.ColdOpenKit.plain || root.ColdOpenKit, doc = typeof document === 'undefined' ? null : document;
    const next = (tl, gsap, FPS = 25) => {
      const first = [], after = [], real = gsap.registerPlugin, total = doc ? parseFloat(doc.getElementById('root').dataset.duration) : 1;
      gsap.registerPlugin = (p) => { gsap.registerPlugin = real; return real.call(gsap, { ...p, render(v) { first.forEach((a) => a()); p.render(v); const f = Math.floor(v * total * FPS + 0.01); after.forEach((a) => a(f)); } }); };
      const kit = Kit(tl, gsap, FPS), all = (sel) => (doc ? [...doc.querySelectorAll(sel)] : []);
      const cut = (el, letters) => { // letters are cut inside the words, so both can move on their own
        const make = (t) => { const s = doc.createElement('span'); s.textContent = t; s.style.cssText = `display: inline-block; white-space: pre${letters || !el.classList.contains('ln') ? '; filter: blur(var(--b, 0px))' : ''}`; s.className = letters ? 'vl' : 'w'; return s; };
        const have = [...el.querySelectorAll(letters ? '.vl, .w.l' : '.w')]; if (have.length) return have;
        const texts = [], walk = (n) => { for (const x of n.childNodes) if (x.nodeType === 3) texts.push(x); else walk(x); }; walk(el);
        return texts.flatMap((t) => { const parts = letters ? [...t.data] : t.data.split(/(\s+)/).filter(Boolean), made = parts.map((p) => (/^\s+$/.test(p) ? doc.createTextNode(p) : make(p))); t.replaceWith(...made); return made.filter((x) => x.nodeType === 1); });
      };
      const pieces = (el, m) => (m.by === 'line' || !el.textContent || el.closest('.money') ? [el] : cut(el, m.by === 'letter'));
      const ink = (el) => { el.vmColor ??= el.style.color; el.style.color = el.vmColor; return doc.defaultView.getComputedStyle(el).color; };
      const paint = (el, p, m, color, over) => {
        el.style.transform = `translate(${p.x.toFixed(3)}px, ${p.y.toFixed(3)}px) scale(${p.s.toFixed(5)}) ${over ? el.style.transform : ''}`;
        el.style.opacity = (clamp(p.o) * (over && el.style.opacity !== '' ? +el.style.opacity : 1)).toFixed(4);
        el.style.setProperty('--b', Math.max(p.b, over ? parseFloat(el.style.getPropertyValue('--b')) || 0 : 0).toFixed(3) + 'px');
        if (m.tint && (!over || p.tint > 0)) el.style.color = p.tint > 0 ? `color-mix(in srgb, rgb(${blue(m)}) ${(p.tint * 100).toFixed(1)}%, ${color})` : el.vmColor;
      };
      const clear = (el, own) => { el.style.transform = ''; el.style.opacity = ''; if (own) el.style.setProperty('--b', '0px'); else el.style.removeProperty('--b'); };

      kit.motion = (sel, t, { sfx, as, ...o } = {}) => {
        const m = { ...MOVE, ...o }, at = kit.snap(t) * FPS; kit.log?.push({ line: sel, t: kit.snap(t) });
        for (const el of all(sel)) {
          const text = (el.vmText ??= el.textContent), list = pieces(el, m), color = m.tint && list.map(ink);
          after.push((f) => {
            const g = f - at + 0.001; if (list[0] !== el) { el.style.opacity = g < 0 ? '0' : '1'; el.style.setProperty('--b', '0px'); }
            if (m.count) el.textContent = g < 0 ? text : counted(text, g);
            list.forEach((e, i) => paint(e, g < 0 ? { ...motion(MOVE, 0, 0, 1, FPS), o: 0 } : motion(m, g, i, list.length, FPS), m, color && color[i]));
          });
        }
        if (sfx !== undefined) return kit.cue(t, sfx);
        if (m.count) { [4, 8, 12, 17, 23].forEach((f) => kit.cue(t + f / FPS, 'tick')); return kit.cue(t + 28 / FPS, 'done'); }
        if (m.by !== 'word') return kit.cue(t, 'word');
        if (Math.hypot(m.x, m.y) <= 20) return; // words that only fade are silent, as in the kit
        const c = doc ? all(sel)[0].textContent.trim().split(/\s+/).length : root.ColdOpenWords(sel);
        for (let i = 0; i < c; i++) kit.cue(t + (m.lag + i * m.st) / FPS, 'word');
      };
      kit.leave = (sel, end, { as, ...o } = {}) => { // on top of whatever brought the text in: a short text can still be coming when it starts to go
        const m = { ...MOVE, ...o }, stop = kit.snap(end) * FPS;
        for (const el of all(sel)) {
          const list = pieces(el, m), len = length(m, list.length), color = m.tint && list.map(ink);
          first.push(() => list.forEach((e) => { clear(e, e !== el); if (m.tint) e.style.color = e.vmColor; }));
          after.push((f) => { const left = stop - f - 0.5; if (left < len) list.forEach((e, i) => paint(e, motion(m, Math.max(0, left), list.length - 1 - i, list.length, FPS), m, color && color[i], true)); });
        }
      };
      return kit;
    };
    next.plain = Kit; root.ColdOpenKit = next;
  }
  return { bez, EASE, MOVE, motion, length, counted, blue, wrap };
}

export const M = motionKit(null), { EASE, MOVE } = M;
export const MOTION_CODE = ['      // vm-motion: k.motion and k.leave, written by the cold open editor of VibeMotion. Must stand before the kit is started.', `      (${motionKit})(window).wrap();`, '      // /vm-motion', ''].join('\n');

// ---------- his animations by name ----------
const words = (o) => ['words', o];
const CALLS = { // name -> the call on the kit, with the numbers of his After Effects projects (Lift and Dash as in James). n of the words = until the last one is in
  None: ['pop', { y: 0, n: 1, sfx: '' }], Rise: ['rise', {}], Lift: ['lift', { n: 11, blur: 5.8 }], Pop: ['pop', {}], Soft: ['soft', {}], Slide: ['slide', {}], Dash: ['dash', { x: 60, n: 10, blur: 5.8, blurN: 7 }], Open: null,
  Words: words({ n: 18 }), 'Blur words': words({ n: 44, y: 60, blur: 6 }), 'Blue words': words({ n: 44, y: 60, color: [37, 99, 235] }), Fade: ['fade', {}], Bounce: ['bounce', {}], Hop: ['hop', {}], 'Blue rise': ['tint', {}], Zoom: null, Flicker: ['flicker', {}], Sputter: ['sputter', {}], 'Blue bar': words({ n: 18 }), Money: null };
const OWN = { Open: { x: 40, n: 6, fade: 4, by: 'word', st: 4 }, Zoom: { s: 60, n: 10, fade: 5 }, Money: { y: 85, n: 8, fade: 6, blur: 1.73, bn: 7, lag: 3, count: 1 } };
export const IN = Object.keys(CALLS);
export const OUT = { None: null, Rise: { y: -70, n: 6, fade: 6 }, Slide: { x: -130, n: 6, fade: 6 }, Zoom: { s: 60, n: 6, fade: 6 }, Fade: { n: 6, fade: 6, ease: 'Even' }, Flicker: { n: 10, by: 'letter', flick: 1 } };
const KIT = { // what the kit does when a call says nothing
  rise: { y: 85, fade: 6, blur: 1.73, bn: 7 }, slide: { x: 106, fade: 6, blur: 1.73, bn: 7 }, pop: { y: 52 }, open: { x: 40, n: 6, fade: 4 }, lift: { y: 105, n: 13, blur: 11.5, bn: 7, be: 'Glide' }, dash: { x: 182, n: 15, blur: 14.4, bn: 5, be: 'Even', ease: 'Dash' },
  soft: { y: 60, n: 12, fade: 8, blur: 1.73, bn: 9, ease: 'Calm' }, tint: { y: 38, n: 16, tint: 1 }, fade: { n: 10, fade: 10, ease: 'Glide' }, bounce: { y: 58.5, n: 20, fade: 3, bounce: 35 }, flicker: { n: 17, by: 'letter', flick: 1 }, sputter: { n: 13, flick: 2 } };
const count = (l) => l.text.split(/\s+/).filter(Boolean).length;
export const piecesOf = (l, m) => (m.by === 'line' || l.look === 'money' ? 1 : m.by === 'word' ? count(l) : l.text.replace(/\s/g, '').length);
const full = (fn, o, size) => {
  if (fn === 'motion') { const { as, sfx, ...m } = o; return { ...MOVE, ...m }; }
  if (fn === 'money') return { ...MOVE, ...OWN.Money };
  if (fn === 'words') { const n = (o.n ?? 18) / 2; return { ...MOVE, x: o.x ?? 0, y: o.y ?? 0, by: 'word', n, fade: n, st: n / size, lag: n / size / 2, blur: o.blur ?? 0, bn: n, be: 'Words', ease: 'Words', tint: o.color ? 2 : 0 }; }
  if (fn === 'hop') return { ...MOVE, y: o.y ?? 31.5, by: 'word', n: 15, fade: 3, st: (o.span ?? 15) / size, bounce: 17, ring: 1 };
  const m = { ...MOVE, ...KIT[fn] }; for (const [from, to] of [['x', 'x'], ['y', 'y'], ['n', 'n'], ['fade', 'fade'], ['blur', 'blur'], ['blurN', 'bn']]) if (o[from] !== undefined) m[to] = o[from]; return m;
};
// The numbers behind the animation a line has now, the name of the preset it is or came from, and how long it takes.
export const specOf = (l) => (l.anim ? full(l.anim.fn, l.anim.o, count(l)) : { ...MOVE, n: 1 });
export const specOfName = (name, size = 1) => (CALLS[name] ? full(CALLS[name][0], CALLS[name][1], size) : { ...MOVE, ...OWN[name] });
export const nameOf = (l) => {
  if (!l.anim) return 'None'; const { fn, o } = l.anim;
  if (fn === 'motion') return o.as || ''; if (fn === 'money') return 'Money';
  if (fn === 'words') return l.look === 'bluebox' && !o.x && !o.y ? 'Blue bar' : o.color ? 'Blue words' : o.blur ? 'Blur words' : 'Words';
  if (fn === 'pop' && o.y === 0) return 'None';
  return { rise: 'Rise', lift: 'Lift', pop: 'Pop', soft: 'Soft', slide: 'Slide', dash: 'Dash', open: 'Open', fade: 'Fade', bounce: 'Bounce', hop: 'Hop', tint: 'Blue rise', flicker: 'Flicker', sputter: 'Sputter' }[fn] || '';
};
export const outOf = (l) => (l.exit ? full('motion', l.exit) : { ...MOVE, n: 1 }), outName = (l) => (l.exit ? l.exit.as || '' : 'None');
export const lengthOf = (l, m = specOf(l)) => M.length(m, piecesOf(l, m));
const slim = (m) => Object.fromEntries(Object.entries(m).filter(([k, v]) => v !== MOVE[k]).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(3) : v]));

// ---------- changing it ----------
const RING = { bounce: 'bounce', hop: 'bounce', flicker: 'flicker', sputter: 'flicker' };
const plainKit = (l, name) => CALLS[name] && !(l.look === 'box' && ['words', 'hop'].includes(CALLS[name][0])) && !(['tint', 'words'].includes(CALLS[name][0]) && specOfName(name).tint && (l.look === 'box' || (l.color && !/^#fff/i.test(l.color)))); // the kit moves no words inside a white box, and ends its blue ones in white
// Give a line one of the presets. left = frames until its block ends: words that would still be arriving are sped up to fit.
export function wear(l, t, name, left) {
  const sfx = l.anim?.o.sfx, kept = sfx !== undefined && !(sfx === '' && nameOf(l) === 'None') ? { sfx } : {};
  const size = count(l); let [fn, o] = plainKit(l, name) ? structuredClone(CALLS[name]) : ['motion', { as: name, ...slim(specOfName(name, size)) }];
  if (!plainKit(l, name) && RING[CALLS[name]?.[0]]) o.sfx = RING[CALLS[name][0]];
  l.anim = { fn, t, o: { ...o, ...kept } };
  const k = (left * 0.7) / lengthOf(l);
  if (k < 1 && specOf(l).by === 'word') { if (fn === 'words') l.anim.o.n = Math.max(6, Math.round(l.anim.o.n * k)); else if (fn === 'hop') l.anim.o.span = Math.max(4, Math.round(15 * k)); else for (const x of ['n', 'fade', 'bn', 'st', 'lag']) if (o[x]) l.anim.o[x] = +(o[x] * k).toFixed(2); }
}
// Change single numbers. From here on it is no longer the call of the kit but k.motion with all its numbers.
export function tweak(l, change, t) {
  const o = l.anim?.o || {}, sfx = o.sfx ?? (l.anim ? RING[l.anim.fn] : ''), as = nameOf(l);
  if (l.anim?.fn === 'money') { l.lead = 0; l.barO = { n: 27 }; }
  l.anim = { fn: 'motion', t: l.anim?.t ?? t, o: { ...(as ? { as } : {}), ...slim({ ...specOf(l), ...change }), ...(sfx !== undefined ? { sfx } : {}) } };
}
export const leaveAs = (l, name) => { l.exit = OUT[name] ? { as: name, ...OUT[name] } : null; };
export const tweakOut = (l, change) => { const as = outName(l); l.exit = { ...(as ? { as } : {}), ...slim({ ...outOf(l), ...change }) }; };

// ---------- sounds ----------
// name, group, file, seconds, seconds from its start to its hit (f = frames), loudness curve
const row = (name, group, file, len, hit, f, peaks) => ({ name, group, file, len, hit, f, peaks });
export const SOUNDS = [
  row('Mouse click', 'Clicks', 'mouse_click', 0.118, 0, -2, [99,47,13,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]),
  row('Word click', 'Clicks', 'word_click', 0.083, 0, -2, [76,84,58,48,40,32,23,14,17,98,99,72,47,24,26,20,23,18,19,15,14,8,10,9,11,9,9,10,9,10,12,11,8,7]),
  row('Hard click', 'Clicks', 'word_click_hard', 0.08, 0, -2, [1,1,6,13,99,85,36,28,16,16,11,8,8,6,4,3,3,19,19,17,9,5,5,4,4,5,4,4,3,3,1,2,2,2]),
  row('Deep click', 'Clicks', 'click3', 0.5, 0, -2, [0,0,1,46,28,7,11,25,20,99,34,43,36,76,18,96,20,5,2,2,1,1,1,0,0,0,0,0,0,0,0,0,0,0]),
  row('Camera', 'Clicks', 'camera_click', 0.4, 0.1, 0, [38,35,23,55,49,29,31,31,54,99,56,64,23,10,22,8,14,9,6,2,1,0,0,0,0,0,0,0,0,0,0,0,0,0]),
  row('Bounce pop', 'Clicks', 'island_click', 0.25, 0.04, -2, [0,0,0,3,12,99,82,45,25,26,30,25,7,20,30,31,24,31,36,22,12,9,9,8,4,2,0,0,0,0,0,0,0,0]),
  row('Bubbly', 'Clicks', 'bubbly', 0.46, 0, -2, [2,49,71,46,80,78,59,98,99,15,4,2,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]),
  row('Counter tick', 'Clicks', 'counter_tick', 0.24, 0.12, 0, [0,0,0,0,2,2,2,1,1,1,2,1,2,3,6,4,26,99,9,12,9,9,8,7,7,5,5,5,5,4,5,4,3,1]),
  row('Open whoosh', 'Whooshes', 'open_whoosh', 0.92, 0, 0, [50,80,70,78,73,74,71,99,86,72,92,90,53,63,72,48,61,52,35,38,34,22,19,14,13,7,5,3,1,0,0,0,0,0]),
  row('Fast whoosh', 'Whooshes', 'fast_whoosh', 1.05, 0.42, 0, [0,1,2,3,3,5,6,10,10,14,23,29,45,74,87,99,76,62,54,30,22,18,15,12,8,7,6,6,5,3,2,2,1,0]),
  row('Classic whoosh', 'Whooshes', 'classic_whoosh', 4.08, 0, 0, [1,3,4,34,66,99,95,78,44,27,21,16,15,12,11,8,8,6,6,6,5,4,3,2,2,1,1,1,1,1,0,0,0,0]),
  row('Long whoosh', 'Whooshes', 'cut_whoosh_long', 2, 0, 0, [0,0,3,21,35,57,77,99,67,53,21,13,16,12,11,9,9,4,5,3,2,1,1,0,0,0,0,0,0,0,0,0,0,0]),
  row('Short riser', 'Risers', 'riser_short', 2.3, 0, 0, [7,11,11,13,17,18,30,29,33,37,38,37,53,64,66,75,89,89,99,82,31,24,19,16,20,15,15,14,13,9,8,8,6,8]),
  row('Long riser', 'Risers', 'riser_long', 3.84, 0, 0, [22,30,39,42,43,56,59,76,91,97,99,97,94,98,98,95,97,70,63,64,49,49,39,32,28,26,22,21,16,14,11,13,11,9]),
  row('End riser', 'Risers', 'riser_end', 2.92, 0, 0, [4,4,7,9,13,16,18,20,26,28,33,41,44,61,73,84,78,92,99,35,26,21,28,20,15,16,9,10,9,6,6,5,3,3]),
  row('Pencil draw', 'Effects', 'pencil_draw', 0.68, 0, 0, [31,25,38,38,52,53,57,63,65,66,68,76,69,86,77,99,71,56,49,26,6,4,3,2,1,2,2,1,1,1,1,1,1,1]),
  row('Flicker', 'Effects', 'flicker', 0.28, 0, 0, [3,13,54,14,8,48,14,7,12,5,12,9,65,15,76,20,11,57,13,5,6,61,61,14,99,25,10,14,12,4,12,3,12,3]),
  row('Glitch', 'Effects', 'glitch', 0.48, 0, 0, [64,64,0,0,0,0,1,66,67,1,0,0,1,64,1,1,99,2,70,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0]),
  row('Counter end', 'Effects', 'counter_end', 1.24, 0.14, 0, [26,26,29,33,99,44,59,60,37,39,38,30,34,24,29,28,25,27,25,21,25,20,18,26,26,22,23,19,18,21,21,11,13,6]),
  row('End hit', 'Effects', 'end_hit', 0.8, 0, 0, [13,17,17,20,32,30,99,57,91,93,91,76,90,88,94,64,58,62,33,46,42,38,45,34,22,27,26,19,15,14,14,14,13,11]),
];
// The sounds his kit plays by itself: kind -> file and level. Everything else is written into the film as a sound of its own.
export const KINDS = { word: ['mouse_click', -11], bounce: ['island_click', -11], box: ['pencil_draw', -5], flicker: ['flicker', -12], shutter: ['camera_click', -9], tick: ['counter_tick', -8], done: ['counter_end', -2], whip: ['fast_whoosh', -11] };
const barred = (l) => l.look === 'bluebox' || (l.look === 'money' && l.anim?.fn === 'motion');
function kindNow(l) {
  if (barred(l) && l.barO?.sfx === undefined) return 'box';
  const sfx = l.cue ?? l.anim?.o.sfx; if (sfx !== undefined) return [].concat(sfx)[0] || null;
  return autoKind(l);
}
function autoKind(l) {
  if (!l.anim) return null; if (l.anim.fn === 'money') return 'box'; if (RING[l.anim.fn]) return RING[l.anim.fn];
  const m = specOf(l); return m.count ? 'tick' : m.by === 'word' && Math.hypot(m.x, m.y) <= 20 ? null : 'word';
}
export function soundOf(l) {
  if (l.snd) return { ...l.snd, name: SOUNDS.find((s) => s.file === l.snd.file)?.name || l.snd.file };
  const kind = kindNow(l); if (!kind || !KINDS[kind]) return { name: 'None', file: null, vol: -11 };
  const [file, vol] = KINDS[kind]; return { name: SOUNDS.find((s) => s.file === file).name, file, vol };
}
export function setSound(l, file, vol) {
  if (l.look === 'money' && l.anim.fn === 'money') tweak(l, {});
  const kind = Object.keys(KINDS).find((x) => KINDS[x][0] === file && KINDS[x][1] === vol), silent = !file || !kind;
  delete l.cue; l.snd = file && !kind ? { file, vol } : null;
  if (barred(l)) { l.barO = { ...l.barO }; if (kind === 'box') delete l.barO.sfx; else l.barO.sfx = ''; if (kind === 'box') { l.anim.o.sfx = ''; return; } }
  if (!l.anim) { if (!silent) l.cue = kind; return; }
  delete l.anim.o.sfx; if (silent) l.anim.o.sfx = ''; else if (autoKind(l) !== kind) l.anim.o.sfx = kind;
}
