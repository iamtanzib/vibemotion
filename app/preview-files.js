// Downloads the files of a preview for a phone. The sandboxed preview has no browser cache, so on its own it downloaded a
// film again on every opening; this page has one. Files come in the order the film needs them, a few at a time.
const AT_ONCE = 3, TRIES = 3, LARGEST = 40e6; // bytes: footage without a small copy would fill the phone's memory

export class PreviewFiles {
  constructor({ allowed, onBytes = () => {}, load = (url, options) => fetch(url, options), pause = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    Object.assign(this, { allowed, onBytes, load, pause }); this.waiting = []; this.active = new Map(); this.stopped = false;
  }
  // The file as a Blob, or null when it cannot be had; the preview then loads it by itself.
  get(url) {
    if (!this.allowed(url)) return Promise.resolve(null);
    return new Promise((done) => { this.waiting.push({ url, done, tries: 0 }); this.next(); });
  }
  next() {
    while (!this.stopped && this.active.size < AT_ONCE && this.waiting.length) this.run(this.waiting.shift());
  }
  async run(job) {
    const control = new AbortController(); this.active.set(job, control);
    let blob = null, again = false;
    try { blob = await this.read(job.url, control.signal); }
    catch { again = control.signal.aborted || ++job.tries < TRIES; if (again && !control.signal.aborted) await this.pause(500 * job.tries); }
    this.active.delete(job);
    if (again) this.waiting.unshift(job); else job.done(blob);
    this.next();
  }
  async read(url, signal) {
    const response = await this.load(url, { signal });
    if (response.status >= 500) throw new Error('Try again');
    if (!response.ok) return null;
    if (Number(response.headers.get('content-length')) > LARGEST) { await response.body.cancel(); return null; }
    const reader = response.body.getReader(), parts = [];
    for (let part = await reader.read(); !part.done; part = await reader.read()) { parts.push(part.value); this.onBytes(part.value.length); }
    return new Blob(parts, { type: response.headers.get('content-type') || '' });
  }
  // A closed preview must not take the connection from the next one. It goes on where it was when it is opened again.
  stop() { this.stopped = true; for (const control of this.active.values()) control.abort(); }
  start() { this.stopped = false; this.next(); }
}
