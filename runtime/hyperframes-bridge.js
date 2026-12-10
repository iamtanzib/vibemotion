import { createPreviewSeeker } from './preview-seek.js';
import { warmPreview } from './preview-warm.js';
// Adapt the official HyperFrames player to the common VibeMotion playback protocol.
(() => {
  const config = window.__VM;
  const player = document.querySelector('hyperframes-player');
  const fileBase = config.sourceUrl.slice(0, config.sourceUrl.indexOf('/files/') + 7);
  // Images and fonts are cached before the composition starts, so the first frames and scrubs are never half-loaded.
  warmPreview({ listUrl: fileBase.replace(/files\/$/, 'assets.json'), fileBase }).catch(() => {}).then(() => fetch(config.sourceUrl)).then((r) => { if (!r.ok) throw new Error('Source entry could not be loaded.'); return r.text(); }).then((html) => {
    const base = new URL('./', config.sourceUrl).href;
    player.setAttribute('srcdoc', html.replace(/<head([^>]*)>/i, '<head$1><base href=\"' + base + '\">'));
  }).catch((e) => parent.postMessage({ channel: config.channel, type: 'vm:error', message: e.message }, config.parentOrigin));
  const send = (message) => parent.postMessage({ ...message, channel: config.channel }, config.parentOrigin);
  let scrubbing = false, muted = false, seeking = false, lastFrame = -1;
  const getTime = () => {
    try { const runtime = player.iframeElement?.contentWindow?.__player; if (runtime?.getTime) return runtime.getTime(); } catch {}
    return player.currentTime;
  };
  const state = () => { if (!seeking) send({ type: 'vm:time', time: getTime(), paused: player.paused }); };
  const seeker = createPreviewSeeker({ fps: config.fps || 30, getTime,
    seek: (time) => player.seek(time, { keepPlaying: !player.paused }),
    getRoot: () => { try { return player.iframeElement.contentDocument || document; } catch { return document; } },
    isScrubbing: () => scrubbing, send: (message) => { seeking = false; send(message); state(); } });
  player.disableClickToPlay = true;
  let announced = false;
  const announce = () => { if (announced || !player.ready || !player.assetsReady) return; announced = true; send({ type: 'vm:ready', width: player.compositionWidth, height: player.compositionHeight, duration: player.duration, fps: config.fps || 30 }); };
  player.addEventListener('ready', announce); player.addEventListener('assetsready', announce);
  const tick = () => {
    if (announced && !player.paused && !seeking) {
      const frame = Math.floor(getTime() * (config.fps || 30));
      if (frame !== lastFrame) { lastFrame = frame; state(); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  for (const event of ['play', 'pause', 'ended']) player.addEventListener(event, () => { if (!announced) return; state(); send({ type: 'vm:' + event }); });
  player.addEventListener('error', (e) => send({ type: 'vm:error', message: e.detail?.message || 'HyperFrames could not load this composition.' }));
  player.addEventListener('playbackerror', (e) => send({ type: 'vm:error', message: e.detail?.message || 'Browser blocked audio playback. Try muting the preview.' }));
  window.addEventListener('message', (event) => {
    if (event.source !== parent || event.origin !== config.parentOrigin || event.data.channel !== config.channel) return;
    const { command, value } = event.data;
    if (command === 'seek') { seeking = true; seeker.request(event.data); }
    if (command === 'play') player.play();
    if (command === 'pause') player.pause();
    if (command === 'volume') player.volume = value;
    if (command === 'muted') { muted = value; player.muted = muted || scrubbing; }
    if (command === 'scrubbing') { scrubbing = value; player.muted = muted || scrubbing; }
    if (command === 'rate') player.playbackRate = value;
    if (command === 'loop') player.loop = value;
  });
})();
