import { createPreviewSeeker } from './preview-seek.js';
import { warmPreview, openFilmOnPhone } from './preview-warm.js';
// Adapt the official HyperFrames player to the common VibeMotion playback protocol.
(() => {
  const config = window.__VM;
  const player = document.querySelector('hyperframes-player');
  const fileBase = config.sourceUrl.slice(0, config.sourceUrl.indexOf('/files/') + 7);
  const listUrl = fileBase.replace(/files\/$/, 'assets.json'), asked = new Map(), filmWindow = () => player.iframeElement?.contentWindow; let onPhone = null, footageSet = false;
  const entry = () => fetch(config.sourceUrl).then((r) => { if (!r.ok) throw new Error('Source entry could not be loaded.'); return r.text(); });
  const ask = (url) => new Promise((done) => { const requestId = asked.size + 1; asked.set(requestId, done); send({ type: 'vm:file', url, requestId }); });
  async function phoneFilm() {
    const [html, { files }] = await Promise.all([entry(), fetch(listUrl).then((r) => r.json())]);
    onPhone = await openFilmOnPhone({ html, base: new URL('./', config.sourceUrl).href, files, fileBase, ask, 
      loading: (total) => send({ type: 'vm:loading', total }), give: (vmFiles) => { if (onPhone) filmWindow()?.postMessage({ vmFiles }, '*'); } });
    return [onPhone.html, html];
  }
  // Images and fonts are cached before the composition starts, so the first frames and scrubs are never half-loaded.
  const opened = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? phoneFilm() : warmPreview({ listUrl, fileBase }).catch(() => {}).then(entry).then((html) => [html, html]);
  opened.then(([html, saved]) => {
    const base = new URL('./', config.sourceUrl).href; film = saved;
    // Cold opens can be edited live in the Captions tab.
    const live = html.replace(/(<script[^>]*src="[^"]*kit\.js")/i, '<script src="' + new URL('/runtime/cold-open-live.js', location.href).href + '"></script>$1');
    player.setAttribute('srcdoc', live.replace(/<head([^>]*)>/i, '<head$1><base href=\"' + base + '\">'));
  }).catch((e) => parent.postMessage({ channel: config.channel, type: 'vm:error', message: e.message }, config.parentOrigin));
  const send = (message) => parent.postMessage({ ...message, channel: config.channel }, config.parentOrigin);
  let film = '', edited = false, scrubbing = false, muted = false, seeking = false, lastFrame = -1;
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
  const announce = () => { if (announced || !player.ready || !player.assetsReady || (onPhone && !footageSet)) return; announced = true; send({ type: 'vm:ready', width: player.compositionWidth, height: player.compositionHeight, duration: player.duration, fps: config.fps || 30 }); };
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
    if (command === 'file') asked.get(event.data.requestId)?.(value);
    if (command === 'play') player.play();
    if (command === 'pause') player.pause();
    if (command === 'volume') player.volume = value;
    if (command === 'muted') { muted = value; player.muted = muted || scrubbing; }
    if (command === 'scrubbing') { scrubbing = value; player.muted = muted || scrubbing; }
    if (command === 'rate') player.playbackRate = value;
    if (command === 'loop') player.loop = value;
    if (command === 'film' && (value || edited)) { edited = !!value; player.iframeElement?.contentWindow?.postMessage({ film: value || film }, '*'); } // null = the saved film again
  });
  window.addEventListener('message', (event) => { // the film on a phone asks for its footage, and says when its first frame is there
    if (!onPhone || event.source !== filmWindow()) return;
    if (event.data?.vmFootage === 'ask') filmWindow().postMessage({ vmFiles: onPhone.files(), all: true }, '*');
    if (event.data?.vmFootage === 'set') { footageSet = true; announce(); }
  });
  window.addEventListener('message', (event) => { if (event.data?.filmDone && event.source === player.iframeElement?.contentWindow) send({ type: 'vm:film', error: event.data.error }); });
})();
