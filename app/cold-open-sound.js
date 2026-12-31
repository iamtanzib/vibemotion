// What is heard while a cold open is edited. The preview itself is muted: the sounds of the page as it is now, saved or not, are played here
// next to it, so a changed sound, volume or start is heard at once.
const DB = (v) => 10 ** (v / 20);
// The same test as in cold-open.js: places, looks and cameras are not heard.
const heard = (html) => html.replace(/^.*\bk\.cam\(.*$/gm, '').replace(/ (style|class|data-w|data-as|data-block)="[^"]*"/g, '');

export function filmSound({ id, media, onError, onWaves }) {
  const root = `/preview/${id}/files/`, files = new Map();
  let ctx = null, clips = [], playing = [], run = 0, zero = 0, off = 0, muted = false, saved = '', fresh = null, wanted = '', timer = 0, told = false, dead = false;
  let ear = 0, trying = null, soon = 0, sweep = null;
  const open = () => (ctx ??= new AudioContext());
  const load = (src) => { if (!files.has(src)) files.set(src, fetch(root + src).then((r) => { if (!r.ok) throw new Error(src); return r.arrayBuffer(); }).then((b) => open().decodeAudioData(b)).catch(() => { files.delete(src); return null; })); return files.get(src); };
  const attr = (tag, name) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
  const list = (html) => (html.match(/<audio\b[^>]*>/g) || []).map((t) => ({ src: attr(t, 'src') || '', s: +attr(t, 'data-start') || 0, n: +attr(t, 'data-duration') || 0, from: +attr(t, 'data-media-start') || 0, vol: +(attr(t, 'data-volume') ?? 1) }));
  const isSfx = (c) => c.src.endsWith('/sfx.wav');
  function node(buf, gain, when, at, n) { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf; g.gain.value = gain; s.connect(g).connect(ctx.destination); s.start(when, at, n); return { s, g }; }
  function end(x) { if (!x) return; try { x.g.gain.setTargetAtTime(0, ctx.currentTime, 0.006); x.s.stop(ctx.currentTime + 0.03); } catch { /* already over */ } }
  function stop() { run++; playing.forEach(end); playing = []; }
  // Every sound is loaded first and then set on the audio clock, so none can start late or pile up.
  async function start() {
    stop(); quiet(); if (muted) return; const me = run; open().resume(); const bufs = await Promise.all(clips.map((c) => (isSfx(c) && fresh ? fresh.buf : load(c.src)))); if (me !== run || media.paused) return;
    const at = media.currentTime, now = ctx.currentTime + 0.02; zero = now - at; off = 0;
    clips.forEach((c, i) => { const gone = Math.max(0, at - c.s); if (bufs[i] && c.n > gone) playing.push(node(bufs[i], c.vol, now + Math.max(0, c.s - at), c.from + gone, c.n - gone)); });
  }
  function follow() { // the picture jumped or fell behind: start again where it is
    if (!playing.length) return; const d = Math.abs(ctx.currentTime - zero - media.currentTime); off = d > 0.12 ? off + 1 : 0; if (d > 0.5 || off > 4) start();
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function set(html, first) {
    const next = list(html), key = heard(html), was = clips; clips = next; if (first) { saved = key; clips.forEach((c) => load(c.src)); }
    if (!same(was.map((c) => ({ ...c, vol: 0 })), next.map((c) => ({ ...c, vol: 0 }))) || !same(was, next)) { if (!media.paused && playing.length) start(); if (!first) onWaves(); }
    if (key === wanted) return; wanted = key; clearTimeout(timer);
    if (key === saved) { if (fresh) { fresh = null; if (playing.length) start(); } return; }
    timer = setTimeout(async () => { // the clicks and whooshes of the kit are one file, built by the skill
      try {
        const r = await fetch(`/api/projects/${id}/cold-open/sound`, { method: 'POST', body: JSON.stringify({ html }) }); if (!r.ok) throw new Error();
        const buf = await open().decodeAudioData(await r.arrayBuffer()); if (key !== wanted || dead) return; fresh = { buf }; if (!media.paused && playing.length) start();
      } catch { if (!told && !dead) { told = true; onError(); } }
    }, 500);
  }
  // Trying a sound: only the newest one may be heard, also when an older one finishes loading later.
  function quiet() { ear++; clearTimeout(soon); end(trying); trying = null; sweep?.cancel(); sweep = null; }
  function listen(file, db, el, wait = 0) {
    quiet(); if (!file || muted) return; const me = ear; open().resume();
    soon = setTimeout(async () => { const buf = await load(`assets/sfx/${file}.wav`); if (me !== ear || !buf) return; trying = node(buf, DB(db), 0, 0); const line = el?.querySelector('[data-sweep]'); if (line) sweep = line.animate([{ left: '11px', opacity: 1 }, { left: 'calc(100% - 13px)', opacity: 1 }], { duration: Math.max(200, buf.duration * 1000) }); }, wait);
  }
  // How loud the voice or the music is along the film, 0 to 1.
  async function peaks(kind, total, n) {
    const out = new Array(n).fill(0);
    for (const c of clips.filter((x) => x.src.split('/').pop().startsWith(kind))) {
      const buf = await load(c.src); if (!buf) continue; const data = buf.getChannelData(0), rate = buf.sampleRate;
      for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * total - c.s; if (t < 0 || t > c.n) continue; const a = Math.max(0, Math.floor((t + c.from - total / n / 2) * rate)), z = Math.min(data.length, a + Math.ceil((total / n) * rate)); let top = 0; for (let k = a; k < z; k += 16) { const v = Math.abs(data[k]); if (v > top) top = v; } out[i] = Math.max(out[i], top); }
    }
    const top = Math.max(0.01, ...out); return out.map((v) => v / top);
  }
  return { set, start, stop, follow, listen, quiet, peaks, get muted() { return muted; }, set muted(v) { muted = v; if (v) stop(); else if (!media.paused) start(); }, destroy() { dead = true; clearTimeout(timer); quiet(); stop(); ctx?.close(); } };
}
