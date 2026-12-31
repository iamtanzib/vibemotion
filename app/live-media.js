import { LatestSeekQueue } from './seek-queue.js';
import { PreviewFiles } from './preview-files.js';
// The server gives phones small copies of the footage (phone-copies.js) and uses the same test.
const PHONE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
// Previews that were closed stay loaded, paused and out of sight, so opening one again is instant.
const kept = [], MAX_KEPT = PHONE ? 1 : 3; // each holds its own video decoders, and phones have few
function shelf() {
  const el = document.getElementById('keptPreviews') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'keptPreviews', ariaHidden: 'true' }));
  el.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1'; return el;
}
// The live preview for a review page: the one still loaded for this version, or a new one in the given iframe.
export function openPreview(iframe, versionId) {
  const at = kept.findIndex((k) => k.versionId === versionId), old = at < 0 ? null : kept.splice(at, 1)[0];
  if (!old) return new LiveMedia(iframe, versionId);
  iframe.parentNode.moveBefore(old.element, iframe); old.element.id = iframe.id; iframe.remove();
  const media = new LiveMedia(old.element, versionId); media.channel = old.channel; media.loaded = old.loaded;
  media.files = old.files; media.files.start();
  return media;
}
// A source composition implements the same playback events as an uploaded video.
export class LiveMedia extends EventTarget {
  constructor(iframe, versionId) {
    super(); this.element = iframe; this.versionId = versionId; this.channel = crypto.randomUUID();
    this._time = 0; this.paused = true; this.duration = 0; this.videoWidth = 1920; this.videoHeight = 1080;
    this._volume = 1; this._muted = false; this._loop = false; this._rate = 1; this.readyState = 0; this.errorMessage = '';
    this._target = 0; this._scrubbing = false; this._playAfterSeek = false; this.frameCallbacks = new Map(); this.frameSequence = 0;
    this.inkWaits = new Map(); this.inkSequence = 0;
    let bytes = 0, total = 0;
    this.files = new PreviewFiles({ allowed: (url) => ['/runtime/', '/footage/', `/preview/${versionId}/files/`].some((start) => typeof url === 'string' && new URL(url, location.origin).href.startsWith(location.origin + start)),
      onBytes: (n) => { bytes += n; if (total && !this.loaded) this.dispatchEvent(new CustomEvent('loading', { detail: Math.min(99, Math.floor(bytes / total * 100)) })); } });
    this.seeks = new LatestSeekQueue({ fps: () => this.fps || 30,
      send: (request) => this.command('seek', request.value, request.requestId),
      settled: (message) => {
        this._time = message.time; this.dispatchEvent(new Event('seeked')); this.dispatchEvent(new Event('timeupdate'));
        if (this._playAfterSeek) { this._playAfterSeek = false; this.command('play'); }
      } });
    this.receive = (event) => {
      if (event.source !== iframe.contentWindow || event.data?.channel !== this.channel) return;
      const m = event.data;
      if (m.type === 'vm:ready') {
        this.loaded = m;
        this.duration = m.duration; this.videoWidth = m.width; this.videoHeight = m.height; this.fps = m.fps; this.readyState = 2;
        for (const [command, value] of [['volume', this._volume], ['muted', this._muted], ['rate', this._rate], ['loop', this._loop]]) this.command(command, value);
        this.dispatchEvent(new Event('loadedmetadata')); this.dispatchEvent(new Event('loadeddata'));
      }
      if (m.type === 'vm:time' && !this.seeks.busy && !this._scrubbing) {
        this._time = m.time; this.dispatchEvent(new Event('timeupdate'));
        const callbacks = [...this.frameCallbacks.values()]; this.frameCallbacks.clear();
        for (const callback of callbacks) callback(performance.now(), { mediaTime: m.time });
      }
      if (m.type === 'vm:seeked') this.seeks.acknowledge(m);
      if (m.type === 'vm:play' || m.type === 'vm:pause' || m.type === 'vm:ended') {
        const wasPaused = this.paused; this.paused = m.type !== 'vm:play';
        if (wasPaused !== this.paused || m.type === 'vm:ended') this.dispatchEvent(new Event(m.type.slice(3)));
      }
      if (m.type === 'vm:error') { this.errorMessage = m.message; this.dispatchEvent(new Event('error')); }
      if (m.type === 'vm:file') this.files.get(m.url).then((file) => this.command('file', file, m.requestId));
      if (m.type === 'vm:loading') total = m.total;
      if (m.type === 'vm:film') this.dispatchEvent(new CustomEvent('film', { detail: m.error }));
      if (m.type === 'vm:ink') { const done = this.inkWaits.get(m.requestId); this.inkWaits.delete(m.requestId); if (done) done(m); }
    };
    window.addEventListener('message', this.receive);
  }
  // Captions tab: show an unsaved caption document live (null restores the saved one).
  setCaptions(doc) { this.command('captions', doc); }
  // The same for a cold open: its whole page as it would be saved (runtime/cold-open-live.js).
  setFilm(html) { this.command('film', html); }
  // Ink boxes of the caption elements on the current frame: [{id:'block/el', l, t, r, b, size}] or null if the project has no CaptionLayer.
  ink() {
    const id = ++this.inkSequence;
    return new Promise((resolve) => { this.inkWaits.set(id, (m) => resolve(m.ink)); this.command('ink', null, id); setTimeout(() => { if (this.inkWaits.delete(id)) resolve(null); }, 1500); });
  }
  command(command, value, requestId) { this.element.contentWindow?.postMessage({ channel: this.channel, command, value, requestId }, '*'); }
  set src(value) { this._src = value; this.open(); }
  async open() {
    if (this.loaded) { // still loaded from last time: start it again from the first frame
      await null; // like a real load, this finishes after the caller has its listeners in place
      this.receive({ source: this.element.contentWindow, data: this.loaded }); this.currentTime = 0; return;
    }
    while (PHONE && !this.dead) {
      const copies = await fetch(`/api/projects/${this.versionId}/phone-copies`, { method: 'POST' }).then((r) => r.json()).catch(() => ({}));
      if (copies.ready !== false) break; // also after an error: the preview then plays the full-size footage
      this.dispatchEvent(new CustomEvent('preparing', { detail: copies }));
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!this.dead) this.element.src = `/preview/${this.versionId}/?channel=${this.channel}`;
  }
  get currentSrc() { return this.element.src; }
  get currentTime() { return this._time; }
  set currentTime(t) { this._target = t; this.seeks.request(t); }
  get seeking() { return this.seeks.busy; }
  get scrubbing() { return this._scrubbing; }
  set scrubbing(value) {
    this._scrubbing = value; this.command('scrubbing', value);
    if (!value) this.seeks.request(this._target, true); // Always settle the exact release frame.
  }
  requestVideoFrameCallback(callback) { const id = ++this.frameSequence; this.frameCallbacks.set(id, callback); return id; }
  cancelVideoFrameCallback(id) { this.frameCallbacks.delete(id); }
  get volume() { return this._volume; } set volume(v) { this._volume = v; this.command('volume', v); }
  get muted() { return this._muted; } set muted(v) { this._muted = v; this.command('muted', v); }
  get playbackRate() { return this._rate; } set playbackRate(v) { this._rate = v; this.command('rate', v); }
  get loop() { return this._loop; } set loop(v) { this._loop = v; this.command('loop', v); }
  async play() { if (this.seeks.busy) this._playAfterSeek = true; else this.command('play'); }
  pause() { this._playAfterSeek = false; this.command('pause'); }
  getAttribute(name) { return name === 'src' ? this._src : null; }
  removeAttribute(name) { if (name === 'src') this._src = ''; }
  load() {}
  // Closes the review page but keeps the preview loaded. Without moveBefore a moved iframe would load again, so it is closed.
  park() {
    if (!this.loaded || this.errorMessage || !document.body.moveBefore) { this.destroy(); return; }
    this.pause(); this.command('captions', null); this.command('film', null); this.detach(); this.files.stop();
    shelf().moveBefore(this.element, null); this.element.id = '';
    kept.push({ versionId: this.versionId, channel: this.channel, element: this.element, loaded: this.loaded, files: this.files });
    while (kept.length > MAX_KEPT) kept.shift().element.remove();
  }
  detach() { this.dead = true; this.seeks.destroy(); this.frameCallbacks.clear(); window.removeEventListener('message', this.receive); }
  destroy() { this.detach(); this.files.stop(); this.element.src = 'about:blank'; }
}

export function createReviewMedia(version, container) {
  const element = document.createElement(version.source ? 'iframe' : 'video');
  element.className = version.source ? 'source-preview' : 'compare-video';
  if (version.source) { element.setAttribute('sandbox', 'allow-scripts'); element.title = 'Live source preview'; element.allow = 'autoplay'; }
  else { element.playsInline = true; element.preload = 'auto'; }
  container.appendChild(element);
  const media = version.source ? new LiveMedia(element, version.id) : element;
  return { media, start: () => { media.src = version.source ? 'source' : `/media/${version.id}/${version.video.playback || version.video.source}`; },
    destroy: () => { media.pause(); if (media.destroy) media.destroy(); else { media.removeAttribute('src'); media.load(); } element.remove(); } };
}
