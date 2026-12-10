// One seek in flight; pointer movement replaces the pending target instead of building a backlog.
export class LatestSeekQueue {
  constructor({ send, settled, fps = () => 30, frame = (callback) => requestAnimationFrame(callback), cancelFrame = (id) => cancelAnimationFrame(id), now = () => performance.now() }) {
    Object.assign(this, { send, settled, fps, frame, cancelFrame, now });
    this.pending = null; this.active = null; this.sequence = 0; this.raf = 0; this.lastSent = -Infinity; this.dead = false;
  }
  get busy() { return !!(this.active || this.pending); }
  request(time, force = false) {
    if (this.dead) return;
    const fps = this.fps() || 30, value = Math.floor(time * fps + 0.0001) / fps;
    if (!force && this.active?.value === value) { this.pending = null; return; }
    if (!force && this.pending?.value === value) return;
    this.pending = { value, requestId: ++this.sequence };
    this.schedule();
  }
  schedule() {
    if (this.dead || this.active || !this.pending || this.raf) return;
    this.raf = this.frame(() => {
      this.raf = 0;
      if (this.dead || this.active || !this.pending) return;
      if (this.now() - this.lastSent < 1000 / (this.fps() || 30)) { this.schedule(); return; }
      this.active = this.pending; this.pending = null; this.lastSent = this.now();
      const id = this.active.requestId;
      this.timer = setTimeout(() => {
        if (this.dead || this.active?.requestId !== id) return;
        // Recover a lost reply without replaying all intermediate pointer positions.
        this.pending ||= { ...this.active, requestId: ++this.sequence }; this.active = null; this.schedule();
      }, 1800);
      this.send(this.active);
    });
  }
  acknowledge(message) {
    if (this.dead || !this.active || message.requestId !== this.active.requestId) return false;
    clearTimeout(this.timer); this.active = null;
    if (this.pending) this.schedule(); else this.settled(message);
    return true;
  }
  destroy() { this.dead = true; this.cancelFrame(this.raf); clearTimeout(this.timer); this.active = this.pending = null; }
}
