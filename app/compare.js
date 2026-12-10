import { createReviewMedia } from './live-media.js';

const ICON = {
  back: 'M15 6l-6 6 6 6', play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z', prev: 'M15 6l-6 6 6 6', next: 'M9 6l6 6-6 6',
  vol: 'M4 9v6h4l5 4V5L8 9H4zM16 9a4 4 0 010 6', mute: 'M4 9v6h4l5 4V5L8 9H4zM17 9l5 6M22 9l-5 6',
};
const svg = (n, s = 16, fill = false) => `<svg aria-hidden="true" viewBox="0 0 24 24" width="${s}" height="${s}" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[n]}"/></svg>`;
const fmt = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;

// Full-screen A/B comparison. Both players follow one clock; Play waits until both sides are ready.
export async function openCompare(project, currentId, { api, esc, modal, toast }) {
  if (project.versions.length < 2) { toast('Add a second version to compare.'); return; }
  const options = (selected) => [...project.versions].reverse().map((v) => `<option value="${v.id}" ${v.id === selected ? 'selected' : ''}>V${v.number} · ${esc(v.name)}</option>`).join('');
  const index = project.versions.findIndex((v) => v.id === currentId);
  const other = project.versions[index > 0 ? index - 1 : 1].id;
  const side = (k, sel) => `<section class="compare-side ${k}"><div class="side-head"><span class="side-tag">${k.toUpperCase()}</span><select data-side="${k}" aria-label="Version ${k.toUpperCase()}">${options(sel)}</select><span class="side-info" data-info="${k}">Loading…</span><div class="spacer"></div><button class="side-sound" data-sound="${k}"></button></div><div class="compare-screen" data-screen="${k}"></div></section>`;
  const m = modal(`<div class="compare-head"><button class="btn sm" data-close>${svg('back')} Back to review</button><h2>Compare · ${esc(project.projectName)}</h2><div class="spacer"></div>
      <div class="seg" role="group" aria-label="Layout"><button data-mode="side" class="on">Side by side</button><button data-mode="wipe">Wipe</button></div></div>
    <div class="compare-grid" data-grid>${side('a', other)}${side('b', currentId)}</div>
    <div class="compare-deck"><button class="play" data-play disabled aria-label="Play both">${svg('play', 18, true)}</button>
      <div class="steps"><button class="sq" data-step="-1" aria-label="Previous frame">${svg('prev', 14)}</button><button class="sq" data-step="1" aria-label="Next frame">${svg('next', 14)}</button></div>
      <span class="tc"><span data-time style="font-size:16px">00:00.00</span></span>
      <input type="range" min="0" max="1" step="0.0005" value="0" aria-label="Comparison timeline" data-seek>
      <span class="tc"><span class="dur" data-dur>--:--</span></span><span class="sync loading" data-sync>Loading both…</span></div>`, 'compare-modal');
  const $ = (s) => m.el.querySelector(s);
  const sides = {}, generations = { a: 0, b: 0 };
  let time = 0, playing = false, raf, dead = false, seekFrame = 0, requestedTime = 0, mode = 'side', audio = 'b', wipe = 50;
  const correctedAt = new Map();
  const seek = $('[data-seek]'), play = $('[data-play]');
  const duration = () => Math.max(0, ...Object.values(sides).map((s) => s.media.duration || 0));
  const ready = () => ['a', 'b'].every((k) => sides[k]?.media.readyState >= 2);
  const fps = () => sides.b?.media.fps || sides.a?.media.fps || project.video.fps || 30;
  function syncUi() {
    play.disabled = !ready();
    play.innerHTML = svg(playing ? 'pause' : 'play', 18, true);
    const sync = $('[data-sync]'); sync.classList.toggle('loading', !ready()); sync.textContent = ready() ? 'In sync' : 'Loading both…';
    $('[data-dur]').textContent = duration() ? fmt(duration()) : '--:--';
    for (const k of ['a', 'b']) { const b = $(`[data-sound="${k}"]`); b.classList.toggle('on', audio === k); b.innerHTML = `${svg(audio === k ? 'vol' : 'mute', 14)} ${audio === k ? 'Sound on' : 'Muted'}`; }
    Object.entries(sides).forEach(([k, s]) => { s.media.muted = k !== audio; });
  }
  function pause() { playing = false; Object.values(sides).forEach((s) => s.media.pause()); syncUi(); }
  function setTime(t) {
    time = Math.max(0, Math.min(duration(), t));
    Object.values(sides).forEach(({ media }) => { if (media.readyState >= 1) media.currentTime = Math.min(time, Math.max(0, media.duration - 0.001)); });
    seek.value = duration() ? time / duration() : 0; $('[data-time]').textContent = fmt(time);
  }
  // Wipe stacks B over A inside A's screen; iframes reload when moved, so each mode change reloads both.
  function container(k) {
    if (mode === 'side') return $(`[data-screen="${k}"]`);
    const screen = $('[data-screen="a"]');
    let layer = screen.querySelector(`.layer.${k === 'b' ? 'top' : 'bottom'}`);
    if (!layer) { layer = document.createElement('div'); layer.className = `layer ${k === 'b' ? 'top' : 'bottom'}`; screen.appendChild(layer); }
    return layer;
  }
  async function load(k) {
    const generation = ++generations[k]; pause(); sides[k]?.destroy(); delete sides[k]; syncUi();
    const info = $(`[data-info="${k}"]`); info.textContent = 'Loading…';
    try {
      const version = await api('GET', `/api/projects/${$(`[data-side="${k}"]`).value}`);
      if (dead || generation !== generations[k]) return;
      const target = container(k); target.replaceChildren();
      const player = createReviewMedia(version, target); sides[k] = player;
      player.media.addEventListener('loadedmetadata', () => { info.textContent = `${fmt(player.media.duration)} · ${player.media.fps || version.video.fps} fps`; setTime(time); syncUi(); });
      player.media.addEventListener('loadeddata', syncUi);
      player.media.addEventListener('error', () => { info.textContent = player.media.errorMessage || 'Could not load this version.'; });
      player.start();
    } catch (e) { info.textContent = e.message; }
  }
  function setMode(next) {
    if (next === mode) return;
    mode = next;
    m.el.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    $('[data-grid]').classList.toggle('wipe', mode === 'wipe');
    for (const k of ['a', 'b']) $(`[data-screen="${k}"]`).replaceChildren();
    if (mode === 'wipe') {
      const line = document.createElement('div'); line.className = 'wipe-line'; $('[data-screen="a"]').appendChild(line);
      line.onpointerdown = (e) => {
        line.setPointerCapture(e.pointerId);
        const move = (ev) => { const r = $('[data-screen="a"]').getBoundingClientRect(); wipe = Math.max(0, Math.min(100, (ev.clientX - r.left) / r.width * 100)); $('[data-screen="a"]').style.setProperty('--wipe', wipe + '%'); };
        line.onpointermove = move; line.onpointerup = () => { line.onpointermove = null; };
      };
    }
    load('a'); load('b');
  }
  play.onclick = async () => {
    if (playing) { pause(); return; }
    if (!ready()) return;
    if (time >= duration() - 0.01) setTime(0);
    playing = true; correctedAt.clear(); syncUi();
    try { await Promise.all(Object.values(sides).map((s) => s.media.play())); } catch (e) { pause(); toast(e.message, true); }
  };
  const tick = () => {
    if (dead) return;
    if (playing) {
      // Follow the longer player's clock and nudge the other only when it drifts.
      const players = Object.values(sides);
      const master = players.slice().reverse().find((s) => s.media.duration >= duration() - 0.001)?.media;
      if (master && !master.seeking) time = Math.min(duration(), master.currentTime);
      const now = performance.now();
      for (const { media } of players) {
        const target = Math.min(time, Math.max(0, media.duration - 0.001));
        if (media !== master && !master?.seeking && !media.seeking && Math.abs(media.currentTime - target) > 0.15 && now - (correctedAt.get(media) || -Infinity) > 600) { correctedAt.set(media, now); media.currentTime = target; }
        if (time >= media.duration && !media.paused) media.pause();
      }
      seek.value = duration() ? time / duration() : 0; $('[data-time]').textContent = fmt(time);
      if (time >= duration() - 1 / fps() - 0.005 && master?.paused) { pause(); setTime(duration()); }
    }
    raf = requestAnimationFrame(tick);
  };
  seek.onpointerdown = () => { pause(); Object.values(sides).forEach(({ media }) => { if ('scrubbing' in media) media.scrubbing = true; }); };
  seek.oninput = () => { pause(); requestedTime = +seek.value * duration(); if (!seekFrame) seekFrame = requestAnimationFrame(() => { seekFrame = 0; setTime(requestedTime); }); };
  const endSeek = () => { cancelAnimationFrame(seekFrame); seekFrame = 0; setTime(+seek.value * duration()); Object.values(sides).forEach(({ media }) => { if ('scrubbing' in media) media.scrubbing = false; }); };
  seek.onchange = endSeek; seek.onpointerup = endSeek; seek.onpointercancel = endSeek;
  m.el.querySelectorAll('[data-step]').forEach((b) => { b.onclick = () => { pause(); setTime(time + +b.dataset.step / fps()); }; });
  m.el.querySelectorAll('[data-side]').forEach((s) => { s.onchange = () => load(s.dataset.side); });
  m.el.querySelectorAll('[data-sound]').forEach((b) => { b.onclick = () => { audio = audio === b.dataset.sound ? 'none' : b.dataset.sound; syncUi(); }; });
  m.el.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
  const onKey = (e) => {
    if (e.target.matches('input, select, textarea')) return;
    if (e.key === ' ') { e.preventDefault(); play.click(); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); pause(); setTime(time + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1) / fps()); }
  };
  m.el.addEventListener('keydown', onKey);
  const originalClose = m.close;
  const close = () => { if (dead) return; dead = true; cancelAnimationFrame(raf); cancelAnimationFrame(seekFrame); Object.values(sides).forEach((s) => s.destroy()); originalClose(); observer.disconnect(); };
  const observer = new MutationObserver(() => { if (!m.el.isConnected) close(); }); observer.observe(document.body, { childList: true });
  $('[data-close]').onclick = close;
  syncUi();
  await Promise.all([load('a'), load('b')]); tick();
}
