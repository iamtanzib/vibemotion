import { LatestSeekQueue } from './seek-queue.js';
// A source composition implements the same playback events as an uploaded video.
export class LiveMedia extends EventTarget {
  constructor(iframe, versionId) {
    super(); this.element = iframe; this.versionId = versionId; this.channel = crypto.randomUUID();
    this._time = 0; this.paused = true; this.duration = 0; this.videoWidth = 1920; this.videoHeight = 1080;
    this._volume = 1; this._muted = false; this._loop = false; this._rate = 1; this.readyState = 0; this.errorMessage = '';
    this._target = 0; this._scrubbing = false; this._playAfterSeek = false; this.frameCallbacks = new Map(); this.frameSequence = 0;
    this.inkWaits = new Map(); this.inkSequence = 0;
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
      if (m.type === 'vm:ink') { const done = this.inkWaits.get(m.requestId); this.inkWaits.delete(m.requestId); if (done) done(m); }
    };
    window.addEventListener('message', this.receive);
  }
  // Captions tab: show an unsaved caption document live (null restores the saved one).
  setCaptions(doc) { this.command('captions', doc); }
  // Ink boxes of the caption elements on the current frame: [{id:'block/el', l, t, r, b, size}] or null if the project has no CaptionLayer.
  ink() {
    const id = ++this.inkSequence;
    return new Promise((resolve) => { this.inkWaits.set(id, (m) => resolve(m.ink)); this.command('ink', null, id); setTimeout(() => { if (this.inkWaits.delete(id)) resolve(null); }, 1500); });
  }
  command(command, value, requestId) { this.element.contentWindow?.postMessage({ channel: this.channel, command, value, requestId }, '*'); }
  set src(value) { this._src = value; this.element.src = `/preview/${this.versionId}/?channel=${this.channel}`; }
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
  destroy() { this.seeks.destroy(); this.frameCallbacks.clear(); window.removeEventListener('message', this.receive); this.element.src = 'about:blank'; }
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
