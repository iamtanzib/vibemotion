import { createReviewMedia } from './live-media.js';
import { fmtTime } from './export.js';
import { icon, loader, menu, tileStyle } from './ui.js';

const SIDES = ['a', 'b'], other = (k) => (k === 'a' ? 'b' : 'a');

// Full-screen comparison of two versions. Linked, both sides follow one clock. Unlinked, the controls move only the
// active side. The active side is also the one you hear.
export async function openCompare(project, currentId, { api, esc, modal, toast, go = (hash) => { location.hash = hash; } }, otherId) {
  if (project.versions.length < 2) { toast('Add a second version to compare.'); return; }
  const order = (id) => project.versions.findIndex((v) => v.id === id), now = order(currentId) < 0 ? project.versionNumber - 1 : order(currentId); // an earlier save compares as its version
  const pair = [now, otherId ? order(otherId) : now ? now - 1 : 1].sort((x, y) => x - y).map((i) => project.versions[i].id);
  const chosen = { a: pair[0], b: pair[1] }; // the older version is on the left
  const versionOf = (k) => project.versions[order(chosen[k])];

  const headHtml = (k) => `<div class="cmp-head" data-head="${k}"><button class="icon-btn" data-drop="${k}" title="Close this side" aria-label="Close this side">${icon('x', 16)}</button><div class="spacer"></div>
      <button class="cmp-pick" data-pick="${k}" aria-haspopup="menu" title="Choose a version"><span class="cmp-name"></span><span class="version-pill"></span>${icon('down', 14)}</button><div class="spacer"></div>
      <button class="icon-btn" data-sound="${k}"></button></div>`;
  const m = modal(`<header class="cmp-top"><button class="icon-btn" data-close title="Close compare (Esc)" aria-label="Close compare">${icon('back', 18)}</button><div class="cmp-title">${project.place?.length ? `<small>${esc(project.place.join(' › '))}</small>` : ''}<strong>${esc(project.projectName)}</strong></div>
      <div class="spacer"></div><button class="icon-btn" data-full title="Full screen" aria-label="Full screen">${icon('full', 17)}</button></header>
    <div class="cmp-heads">${headHtml('a')}<div class="cmp-tools"><button class="icon-btn" data-link aria-label="Play both together">${icon('link', 17)}</button>
      <div class="seg" role="group" aria-label="Layout"><button data-mode="side" class="on" title="Side by side" aria-label="Side by side">${icon('compare', 16)}</button><button data-mode="wipe" title="Wipe: drag a line across both" aria-label="Wipe">${icon('wipe', 16)}</button></div></div>${headHtml('b')}</div>
    <div class="cmp-stage" data-stage>${SIDES.map((k) => `<div class="cmp-pane ${k}" data-pane="${k}"><div class="cmp-frame"></div><div class="cmp-msg"></div></div>`).join('')}<div class="wipe-line" role="slider" aria-label="Wipe position" aria-valuemin="0" aria-valuemax="100" tabindex="-1"></div></div>
    <div class="cmp-line"><div class="cmp-marks"></div><input type="range" min="0" max="1" step="0.0005" value="0" aria-label="Comparison timeline" data-seek><div class="tl-hover hidden"><div class="cmp-thumbs"></div><span></span></div></div>
    <div class="cmp-deck"><div><button class="play" data-play disabled aria-label="Play">${icon('play', 18, true)}</button>
        <div class="steps"><button class="sq" data-step="-1" title="Previous frame (←)" aria-label="Previous frame">${icon('back', 14)}</button><button class="sq" data-step="1" title="Next frame (→)" aria-label="Next frame">${icon('fwd', 14)}</button></div>
        <button class="icon-btn" data-loop title="Loop" aria-label="Loop">${icon('loop', 17)}</button></div>
      <span class="tc"><span id="cmpNow">00:00.00</span><span class="dur">/ <span id="cmpDur">--:--</span></span></span>
      <div class="end"><div class="seg" data-rates role="group" aria-label="Playback speed">${[0.5, 1, 2].map((r) => `<button data-rate="${r}" class="${r === 1 ? 'on' : ''}">${r}×</button>`).join('')}</div></div></div>`, 'compare-modal');

  const $ = (s) => m.el.querySelector(s), all = (s) => m.el.querySelectorAll(s);
  const sides = {}, details = {}, generations = { a: 0, b: 0 }, time = { a: 0, b: 0 }, correctedAt = new Map();
  let active = chosen.a === project.versions[now].id ? 'a' : 'b', linked = true, mode = 'side', muted = false, playing = false, rate = 1, loop = false, dead = false, raf = 0;
  const seek = $('[data-seek]'), play = $('[data-play]'), stage = $('[data-stage]'), nowText = $('#cmpNow'), line = $('.wipe-line');
  const group = () => (linked ? SIDES : [active]).filter((k) => sides[k]);
  const length = (k) => sides[k]?.media.duration || 0;
  const duration = () => Math.max(0, ...group().map(length));
  const ready = () => (linked ? SIDES : [active]).every((k) => sides[k]?.media.readyState >= 2);
  const fps = () => sides[active]?.media.fps || details[active]?.video.fps || project.video.fps || 30;

  function paint() {
    const total = duration(), t = time[active];
    seek.value = total ? t / total : 0; seek.style.setProperty('--p', total ? Math.min(1, t / total) : 0); nowText.textContent = fmtTime(t);
  }
  function syncUi() {
    play.disabled = !ready(); play.innerHTML = icon(playing ? 'pause' : 'play', 18, true); play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('#cmpDur').textContent = duration() ? fmtTime(duration()) : '--:--';
    const link = $('[data-link]'); link.classList.toggle('on', linked); link.title = linked ? 'Linked: both play together' : 'Not linked: only the chosen side plays'; link.setAttribute('aria-pressed', linked);
    stage.classList.toggle('wipe', mode === 'wipe'); $('[data-loop]').classList.toggle('on', loop);
    all('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    for (const k of SIDES) {
      const v = versionOf(k), head = $(`[data-head="${k}"]`), sound = $(`[data-sound="${k}"]`), heard = k === active && !muted;
      head.classList.toggle('on', k === active); head.querySelector('.cmp-name').textContent = v.name; head.querySelector('.version-pill').textContent = `V${v.number}`;
      sound.innerHTML = icon(heard ? 'vol' : 'mute', 16); sound.classList.toggle('on', heard); sound.title = heard ? 'Mute' : 'Listen to this side'; sound.setAttribute('aria-label', sound.title);
      if (sides[k]) sides[k].media.muted = !heard;
    }
    const total = duration(), notes = details[active]?.comments || [];
    $('.cmp-marks').innerHTML = total ? notes.map((c) => `<button style="left:${Math.min(1, c.f / fps() / total) * 100}%" data-at="${c.f / fps()}" title="${esc((c.text || 'Drawing').slice(0, 90))}" aria-label="Go to note"></button>`).join('') : '';
    paint();
  }
  function pause() { playing = false; cancelAnimationFrame(raf); SIDES.forEach((k) => sides[k]?.media.pause()); syncUi(); }
  function setTime(t) {
    t = Math.max(0, Math.min(duration(), t));
    for (const k of group()) { time[k] = t; const { media } = sides[k]; if (media.readyState >= 1) media.currentTime = Math.min(t, Math.max(0, media.duration - 0.001)); }
    paint();
  }
  async function start() {
    if (!ready()) return;
    if (time[active] >= duration() - 0.01) setTime(0);
    playing = true; correctedAt.clear(); syncUi(); raf = requestAnimationFrame(tick);
    try { await Promise.all(group().map((k) => sides[k].media.play())); } catch (e) { if (e.name !== 'AbortError') { pause(); toast(e.message, true); } }
  }
  const toggle = () => (playing ? pause() : start());
  // Runs only while playing: the longer side is the clock, and the other is nudged only when it drifts.
  function tick() {
    if (dead || !playing) return;
    const keys = group(), master = sides[keys.toSorted((x, y) => length(y) - length(x))[0]]?.media;
    if (master && !master.seeking) { const t = Math.min(duration(), master.currentTime); keys.forEach((k) => { time[k] = t; }); }
    const t = time[active], at = performance.now();
    for (const k of keys) {
      const { media } = sides[k], target = Math.min(t, Math.max(0, media.duration - 0.001));
      if (media !== master && !master?.seeking && !media.seeking && Math.abs(media.currentTime - target) > 0.15 && at - (correctedAt.get(media) || -Infinity) > 600) { correctedAt.set(media, at); media.currentTime = target; }
      if (t >= media.duration && !media.paused) media.pause();
    }
    paint();
    if (t >= duration() - 1 / fps() - 0.005 && master?.paused) { if (loop) { setTime(0); start(); return; } pause(); setTime(duration()); return; }
    raf = requestAnimationFrame(tick);
  }
  function activate(k) { if (k === active) return; if (!linked) pause(); active = k; syncUi(); }
  function setLinked(on) { pause(); linked = on; if (on) setTime(time[active]); syncUi(); }

  async function load(k) {
    const generation = ++generations[k], pane = $(`[data-pane="${k}"]`), msg = pane.querySelector('.cmp-msg'), stale = () => dead || generation !== generations[k];
    pause(); sides[k]?.destroy(); delete sides[k]; delete details[k];
    msg.innerHTML = loader(`Loading V${versionOf(k).number}`); msg.classList.remove('hidden'); syncUi();
    const failed = (text) => { msg.innerHTML = `<strong>V${versionOf(k).number} could not be shown</strong><span>${esc(text)}</span>`; };
    try {
      const version = await api('GET', `/api/projects/${chosen[k]}`); if (stale()) return;
      const player = createReviewMedia(version, pane.querySelector('.cmp-frame')), { media } = player; sides[k] = player; details[k] = version;
      media.volume = 1; media.playbackRate = rate;
      media.addEventListener('loadedmetadata', () => { if (stale()) return; pane.style.setProperty('--ar', media.videoWidth / media.videoHeight || 16 / 9); media.currentTime = Math.min(time[active], media.duration); time[k] = time[active]; syncUi(); });
      media.addEventListener('loadeddata', () => { if (stale()) return; msg.classList.add('hidden'); media.playbackRate = rate; syncUi(); });
      media.addEventListener('error', () => { if (!stale()) failed(media.errorMessage || 'The file could not be played.'); });
      player.start();
    } catch (e) { if (!stale()) failed(e.message); }
  }
  function choose(k, id) {
    if (id === chosen[k]) return;
    const both = id === chosen[other(k)]; if (both) chosen[other(k)] = chosen[k]; // picking the other side's version swaps them
    chosen[k] = id; load(k); if (both) load(other(k));
  }
  const thumb = (v) => { const file = v.thumb ? `background:url('/media/${v.id}/${v.thumb}') center / cover` : v.sprite ? tileStyle(`/media/${v.id}/${v.sprite.file}`, v.sprite, Math.floor(v.sprite.count * 0.4)) : ''; return `<span class="ver-thumb ${v.thumb ? '' : 'tile'}" style="${file}">${file ? '' : icon('play', 12, true)}</span>`; };
  const pick = (button) => { const k = button.dataset.pick; menu(button, [...project.versions].reverse().map((v) => ({ label: `V${v.number} · ${v.name}`, hint: [new Date(v.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), v.comments ? `${v.comments} note${v.comments === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '), html: thumb(v), on: v.id === chosen[k], run: () => choose(k, v.id) })), { cls: 'versions-menu' }); };
  const openVersion = (id) => { if (location.hash === `#/p/${id}`) m.close(); else go(`#/p/${id}`); };
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch((e) => toast(e.message, true));
  const setMode = (next) => { mode = next; syncUi(); };

  m.el.addEventListener('click', (e) => {
    const button = e.target.closest('button'), d = button?.dataset || {};
    if (d.drop) openVersion(chosen[other(d.drop)]);
    else if (d.pick) pick(button);
    else if (d.sound) { if (d.sound === active) muted = !muted; else { muted = false; activate(d.sound); } syncUi(); }
    else if (d.mode) setMode(d.mode);
    else if (d.step) { pause(); setTime(time[active] + +d.step / fps()); }
    else if (d.at) { pause(); setTime(+d.at); }
    else if (d.rate) { rate = +d.rate; SIDES.forEach((k) => { if (sides[k]) sides[k].media.playbackRate = rate; }); all('[data-rate]').forEach((b) => b.classList.toggle('on', b === button)); }
    else if ('link' in d) setLinked(!linked);
    else if ('loop' in d) { loop = !loop; syncUi(); }
    else if ('full' in d) full();
    else if ('close' in d) m.close();
    else if (button === play) toggle();
    else if (!button) { const k = e.target.closest('[data-pane]')?.dataset.pane, head = e.target.closest('[data-head]')?.dataset.head; if (head) activate(head); else if (k) { if (k === active || mode === 'wipe') toggle(); else activate(k); } }
  });
  m.el.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.cmp-top')) return;
    const k = e.target.closest('[data-pane]')?.dataset.pane || e.target.closest('[data-head]')?.dataset.head || active, v = versionOf(k);
    menu({ x: e.clientX, y: e.clientY }, [
      { label: playing ? 'Pause' : 'Play', icon: playing ? 'pause' : 'play', key: 'Space', run: toggle },
      { label: linked ? 'Unlink the two sides' : 'Link the two sides', icon: 'link', run: () => setLinked(!linked) },
      mode === 'side' ? { label: 'Compare with a wipe', icon: 'wipe', run: () => setMode('wipe') } : { label: 'Show side by side', icon: 'compare', run: () => setMode('side') }, '-',
      { label: `Open V${v.number} in review`, icon: 'arrow', run: () => openVersion(v.id) }, { label: 'Full screen', icon: 'full', run: full }], { title: `V${v.number} · ${v.name}` });
  });
  m.el.addEventListener('keydown', (e) => {
    if (e.key === ' ' && (!e.target.closest('button') || e.target === play)) { e.preventDefault(); toggle(); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); pause(); setTime(time[active] + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1) / fps()); }
  });

  // Timeline: one seek per frame while dragging, the exact frame on release.
  let seekFrame = 0;
  const scrub = (on) => group().forEach((k) => { if ('scrubbing' in sides[k].media) sides[k].media.scrubbing = on; });
  const endSeek = () => { cancelAnimationFrame(seekFrame); seekFrame = 0; setTime(+seek.value * duration()); scrub(false); };
  seek.onpointerdown = () => { pause(); scrub(true); };
  seek.oninput = () => { seekFrame ||= requestAnimationFrame(() => { seekFrame = 0; setTime(+seek.value * duration()); }); };
  seek.onchange = seek.onpointerup = seek.onpointercancel = endSeek; // a click that does not move the slider sends no change event
  const hover = $('.tl-hover');
  seek.onpointermove = (e) => {
    const total = duration(); if (!total) return;
    const r = seek.getBoundingClientRect(), t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total;
    hover.querySelector('.cmp-thumbs').innerHTML = group().filter((k) => details[k]?.video.sprite).map((k) => { const { sprite, width, height } = details[k].video, i = Math.min(sprite.count - 1, Math.floor(Math.min(0.999, t / (length(k) || total)) * sprite.count)); return `<i style="aspect-ratio:${width / height};${tileStyle(`/media/${chosen[k]}/${sprite.file}`, sprite, i)}"></i>`; }).join('');
    hover.querySelector('span').textContent = fmtTime(t); hover.classList.remove('hidden');
    const half = hover.offsetWidth / 2; hover.style.left = Math.max(half + 4, Math.min(r.width - half - 4, e.clientX - r.left)) + 'px';
  };
  seek.onpointerleave = () => hover.classList.add('hidden');
  const wipeTo = (percent) => { const w = Math.max(0, Math.min(100, percent)); stage.style.setProperty('--wipe', w + '%'); line.setAttribute('aria-valuenow', Math.round(w)); };
  line.onpointerdown = (e) => { e.preventDefault(); line.setPointerCapture(e.pointerId); const r = stage.getBoundingClientRect(); line.onpointermove = (ev) => wipeTo((ev.clientX - r.left) / r.width * 100); line.onpointerup = line.onpointercancel = () => { line.onpointermove = null; }; };

  const stop = () => { if (dead) return; dead = true; observer.disconnect(); cancelAnimationFrame(raf); cancelAnimationFrame(seekFrame); SIDES.forEach((k) => sides[k]?.destroy()); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  m.onclose = stop;
  const observer = new MutationObserver(() => { if (!m.el.isConnected) stop(); }); observer.observe(document.body, { childList: true }); // a page change removes dialogs without closing them
  wipeTo(50);
  await Promise.all(SIDES.map(load));
}
