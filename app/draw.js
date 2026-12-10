// Shared vector drawing for frame annotations and sketch pads.
// Shapes store points normalized to 0..1 so they survive any canvas size.

export const COLORS = ['#ff3b5c', '#ffcc00', '#2ee59d', '#3da5ff', '#b26bff', '#ffffff', '#111111'];
export const COLOR_NAMES = { '#ff3b5c': 'red', '#ffcc00': 'yellow', '#2ee59d': 'green', '#3da5ff': 'blue', '#b26bff': 'purple', '#ffffff': 'white', '#111111': 'black' };
export const SIZES = [['S', 2], ['M', 4], ['L', 8]];
export const TOOLS = [
  ['select', 'Select & move (V) · Delete removes', 'M5 3l14 7-6 2-2 6z'],
  ['pen', 'Pen (P)', 'M3 21l3.5-1 11-11-2.5-2.5-11 11L3 21zM15 5l2.5 2.5 1.5-1.5L16.5 3.5 15 5z'],
  ['arrow', 'Arrow (A)', 'M5 19L19 5M19 5h-8M19 5v8'],
  ['rect', 'Box (R)', 'M4 6h16v12H4z'],
  ['ellipse', 'Circle (E)', 'M12 5c4.4 0 8 3.1 8 7s-3.6 7-8 7-8-3.1-8-7 3.6-7 8-7z'],
  ['motion', 'Motion path (M)', 'M4 18c4 0 4-12 9-12M13 6h6M19 6l-3-3M19 6l-3 3'],
  ['text', 'Text (T)', 'M5 6V4h14v2M12 4v16M9 20h6'],
  ['eraser', 'Eraser (X)', 'M16 3l5 5-11 11H5l-3-3L16 3zM9 19l-5-5'],
];

const unit = (W, H) => Math.min(W, H) / 400;
export const fontPx = (s, W, H) => s.size * unit(W, H) * 6 + 8 * unit(W, H);

function arrowHead(ctx, from, to, lw) {
  const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const len = Math.max(10, lw * 4);
  ctx.beginPath();
  ctx.moveTo(to[0], to[1]);
  ctx.lineTo(to[0] - len * Math.cos(ang - 0.45), to[1] - len * Math.sin(ang - 0.45));
  ctx.lineTo(to[0] - len * Math.cos(ang + 0.45), to[1] - len * Math.sin(ang + 0.45));
  ctx.closePath();
  ctx.fill();
  return len;
}

function shortLine(ctx, a, b, cut) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const k = Math.max(0, d - cut) / d;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k);
  ctx.stroke();
}

export function drawShape(ctx, s, W, H) {
  const u = unit(W, H);
  const lw = Math.max(1, s.size * u);
  const P = s.pts.map(([x, y]) => [x * W, y * H]);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = lw;
  if (s.halo !== false) { ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = lw * 1.2; }
  const [a, b] = [P[0], P[P.length - 1]];
  switch (s.type) {
    case 'pen': {
      if (P.length < 2 || (P.length === 2 && a[0] === b[0] && a[1] === b[1])) {
        ctx.beginPath(); ctx.arc(a[0], a[1], lw / 2, 0, Math.PI * 2); ctx.fill(); break;
      }
      ctx.beginPath(); ctx.moveTo(a[0], a[1]);
      for (let i = 1; i < P.length - 1; i++) {
        const m = [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2];
        ctx.quadraticCurveTo(P[i][0], P[i][1], m[0], m[1]);
      }
      ctx.lineTo(b[0], b[1]); ctx.stroke(); break;
    }
    case 'rect':
      ctx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); break;
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2 || 1, Math.abs(b[1] - a[1]) / 2 || 1, 0, 0, Math.PI * 2);
      ctx.stroke(); break;
    case 'arrow': {
      const len = Math.max(10, lw * 4);
      shortLine(ctx, a, b, len * 0.6); arrowHead(ctx, a, b, lw); break;
    }
    case 'motion': {
      const len = Math.max(10, lw * 4);
      ctx.setLineDash([lw * 2.4, lw * 2]); shortLine(ctx, a, b, len * 0.6); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(a[0], a[1], lw * 1.8, 0, Math.PI * 2); ctx.fill();
      arrowHead(ctx, a, b, lw); break;
    }
    case 'text': {
      const fs = fontPx(s, W, H);
      ctx.shadowBlur = 0;
      ctx.font = `700 ${fs}px Inter, "Segoe UI", system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(2, fs * 0.16);
      ctx.strokeStyle = isLight(s.color) ? 'rgba(0,0,0,.85)' : 'rgba(255,255,255,.9)';
      String(s.text || '').split('\n').forEach((line, i) => {
        ctx.strokeText(line, a[0], a[1] + i * fs * 1.2);
        ctx.fillText(line, a[0], a[1] + i * fs * 1.2);
      });
      break;
    }
  }
  ctx.restore();
}

export function drawShapes(ctx, shapes, W, H) { for (const s of shapes || []) drawShape(ctx, s, W, H); }

function isLight(hex) {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 150;
}

export function paintBackground(ctx, bg, W, H) {
  if (!bg) return;
  const fill = { white: '#ffffff', sticky: '#fff3a3', grid: '#ffffff', dark: '#1d1d22' }[bg] || '#ffffff';
  ctx.fillStyle = fill; ctx.fillRect(0, 0, W, H);
  if (bg === 'grid' || bg === 'sticky') {
    ctx.strokeStyle = bg === 'grid' ? '#e3e5ea' : 'rgba(180,150,40,.18)';
    ctx.lineWidth = 1;
    const step = Math.max(12, Math.min(W, H) / 16);
    ctx.beginPath();
    for (let y = step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    if (bg === 'grid') for (let x = step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    ctx.stroke();
  }
}

// Distance (px) from point p to segment ab.
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

export function shapeBox(s, W, H, ctx) {
  const P = s.pts.map(([x, y]) => [x * W, y * H]);
  if (s.type === 'text') {
    const fs = fontPx(s, W, H);
    const lines = String(s.text || '').split('\n');
    let w = 0;
    if (ctx) { ctx.save(); ctx.font = `700 ${fs}px Inter, "Segoe UI", system-ui, sans-serif`; w = Math.max(...lines.map((l) => ctx.measureText(l).width)); ctx.restore(); }
    else w = Math.max(...lines.map((l) => l.length)) * fs * 0.58;
    return { x: P[0][0], y: P[0][1], w, h: lines.length * fs * 1.2 };
  }
  const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function hit(s, p, W, H, tol, ctx) {
  const P = s.pts.map(([x, y]) => [x * W, y * H]);
  if (s.type === 'pen' || s.type === 'arrow' || s.type === 'motion') {
    if (P.length === 1) return Math.hypot(p[0] - P[0][0], p[1] - P[0][1]) < tol;
    for (let i = 0; i < P.length - 1; i++) if (segDist(p, P[i], P[i + 1]) < tol) return true;
    return false;
  }
  const b = shapeBox(s, W, H, ctx);
  return p[0] > b.x - tol && p[0] < b.x + b.w + tol && p[1] > b.y - tol && p[1] < b.y + b.h + tol;
}

// Interactive drawing surface on a canvas. Shapes live outside (getShapes/setShapes).
export class DrawSurface {
  constructor(canvas, { getShapes, setShapes, background, onChange }) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.getShapes = getShapes; this.setShapes = setShapes;
    this.background = background || (() => null); this.onChange = onChange || (() => {});
    this.tool = 'pen'; this.color = COLORS[0]; this.size = 4;
    this.enabled = false; this.cur = null; this.undoStack = [];
    this.W = 1; this.H = 1; this.textBox = null; this.sel = null; this.drag = null;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
  }
  setEnabled(on) {
    this.enabled = on;
    this.canvas.style.pointerEvents = on ? 'auto' : 'none';
    this.canvas.style.cursor = on ? ({ text: 'text', select: 'default' }[this.tool] || 'crosshair') : 'default';
    if (!on) { this.commitText(); this.sel = null; }
  }
  setTool(t) { this.commitText(); this.tool = t; if (t !== 'select') this.sel = null; this.setEnabled(this.enabled); this.render(); }
  resize(cssW, cssH) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(1, Math.round(cssW)); this.H = Math.max(1, Math.round(cssH));
    this.canvas.style.width = this.W + 'px'; this.canvas.style.height = this.H + 'px';
    this.canvas.width = Math.round(this.W * dpr); this.canvas.height = Math.round(this.H * dpr);
    this.dpr = dpr; this.render();
  }
  render() {
    const { ctx } = this;
    ctx.setTransform(this.dpr || 1, 0, 0, this.dpr || 1, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    paintBackground(ctx, this.background(), this.W, this.H);
    const shapes = this.getShapes();
    drawShapes(ctx, shapes, this.W, this.H);
    if (this.cur) drawShape(ctx, this.cur, this.W, this.H);
    if (this.sel != null && !shapes[this.sel]) this.sel = null;
    if (this.enabled && this.sel != null) {
      const b = shapeBox(shapes[this.sel], this.W, this.H, ctx);
      ctx.save();
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = '#8577ff';
      ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
      ctx.restore();
    }
  }
  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  }
  snapshot() { this.undoStack.push(JSON.stringify(this.getShapes())); if (this.undoStack.length > 100) this.undoStack.shift(); }
  commit(shapes) { this.setShapes(shapes); this.render(); this.onChange(); }
  deleteSelected() {
    if (this.sel == null) return false;
    this.snapshot();
    const i = this.sel; this.sel = null;
    this.commit(this.getShapes().filter((_, j) => j !== i));
    return true;
  }
  undo() {
    this.commitText(); this.sel = null;
    if (!this.undoStack.length) return;
    this.commit(JSON.parse(this.undoStack.pop()));
  }
  clear() { if (!this.getShapes().length) return; this.sel = null; this.snapshot(); this.commit([]); }
  down(e) {
    if (!this.enabled || e.button !== 0) return;
    e.preventDefault();
    const p = this.pos(e);
    if (this.tool === 'text') { this.commitText(); this.openText(p); return; }
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (this.tool === 'eraser') { this.erasing = true; this.erased = false; this.eraseAt(p); return; }
    if (this.tool === 'select') {
      const shapes = this.getShapes();
      const px = [p[0] * this.W, p[1] * this.H];
      this.sel = null;
      for (let i = shapes.length - 1; i >= 0; i--) {
        if (hit(shapes[i], px, this.W, this.H, 10, this.ctx)) { this.sel = i; break; }
      }
      if (this.sel != null) {
        this.drag = { p0: p, orig: shapes[this.sel].pts.map((q) => [...q]), moved: false };
        this.canvas.style.cursor = 'grabbing';
      }
      this.render();
      return;
    }
    this.cur = { type: this.tool, color: this.color, size: this.size, pts: [p, p] };
    if (this.tool === 'pen') this.cur.pts = [p];
    this.render();
  }
  move(e) {
    if (!this.enabled) return;
    const p = this.pos(e);
    if (this.erasing) { this.eraseAt(p); return; }
    if (this.drag) {
      const d = this.drag;
      // Keep the whole shape on the canvas while moving.
      const xs = d.orig.map((q) => q[0]), ys = d.orig.map((q) => q[1]);
      const dx = Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), p[0] - d.p0[0]));
      const dy = Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), p[1] - d.p0[1]));
      if (!d.moved && Math.hypot(dx * this.W, dy * this.H) < 2) return;
      if (!d.moved) { this.snapshot(); d.moved = true; }
      const shapes = this.getShapes().slice();
      shapes[this.sel] = { ...shapes[this.sel], pts: d.orig.map(([x, y]) => [+(x + dx).toFixed(4), +(y + dy).toFixed(4)]) };
      this.setShapes(shapes); this.render();
      return;
    }
    if (this.enabled && this.tool === 'select') {
      const shapes = this.getShapes(), px = [p[0] * this.W, p[1] * this.H];
      this.canvas.style.cursor = shapes.some((s) => hit(s, px, this.W, this.H, 10, this.ctx)) ? 'move' : 'default';
      return;
    }
    if (!this.cur) return;
    if (this.cur.type === 'pen') {
      const last = this.cur.pts[this.cur.pts.length - 1];
      if (Math.hypot((p[0] - last[0]) * this.W, (p[1] - last[1]) * this.H) < 1.5) return;
      this.cur.pts.push(p);
    } else this.cur.pts[1] = p;
    this.render();
  }
  up() {
    if (this.erasing) { this.erasing = false; return; }
    if (this.drag) {
      const moved = this.drag.moved; this.drag = null;
      this.canvas.style.cursor = 'move';
      if (moved) this.onChange();
      return;
    }
    if (!this.cur) return;
    const s = this.cur; this.cur = null;
    const b = shapeBox(s, this.W, this.H);
    const tiny = s.type !== 'pen' && Math.max(b.w, b.h) < 4;
    if (tiny) { this.render(); return; }
    s.pts = s.pts.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
    this.snapshot();
    this.commit([...this.getShapes(), s]);
  }
  eraseAt(p) {
    const shapes = this.getShapes();
    const px = [p[0] * this.W, p[1] * this.H];
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (hit(shapes[i], px, this.W, this.H, 10, this.ctx)) {
        if (!this.erased) { this.snapshot(); this.erased = true; }
        this.commit(shapes.filter((_, j) => j !== i));
        return;
      }
    }
  }
  openText(p) {
    const parent = this.canvas.parentElement;
    const ta = document.createElement('textarea');
    ta.className = 'draw-text';
    const fs = fontPx({ size: this.size }, this.W, this.H);
    Object.assign(ta.style, {
      left: this.canvas.offsetLeft + p[0] * this.W + 'px', top: this.canvas.offsetTop + p[1] * this.H + 'px',
      fontSize: fs + 'px', color: this.color,
    });
    ta.rows = 1;
    parent.appendChild(ta);
    this.textBox = { ta, p };
    ta.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); this.commitText(); }
      if (ev.key === 'Escape') { ev.preventDefault(); this.cancelText(); }
    });
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; });
    ta.addEventListener('blur', () => setTimeout(() => this.commitText(), 0));
    setTimeout(() => ta.focus(), 0);
  }
  cancelText() { if (this.textBox) { this.textBox.ta.remove(); this.textBox = null; } }
  commitText() {
    if (!this.textBox) return;
    const { ta, p } = this.textBox; this.textBox = null;
    const text = ta.value.trim(); ta.remove();
    if (!text) return;
    this.snapshot();
    this.commit([...this.getShapes(), { type: 'text', color: this.color, size: this.size, pts: [[+p[0].toFixed(4), +p[1].toFixed(4)]], text }]);
  }
}

// Builds a toolbar of tools, colors, sizes, undo and clear bound to a surface.
export function buildToolbar(el, surface, { colors = COLORS, onDone } = {}) {
  const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  el.innerHTML = `
    <div class="tb-group">${TOOLS.map(([t, title, d]) => `<button class="tb-btn" data-tool="${t}" title="${title}">${svg(d)}</button>`).join('')}</div>
    <div class="tb-sep"></div>
    <div class="tb-group">${colors.map((c) => `<button class="tb-color" data-color="${c}" title="${COLOR_NAMES[c] || c}" style="--c:${c}"></button>`).join('')}</div>
    <div class="tb-sep"></div>
    <div class="tb-group">${SIZES.map(([l, v]) => `<button class="tb-btn tb-size" data-size="${v}" title="Size ${l}">${l}</button>`).join('')}</div>
    <div class="tb-sep"></div>
    <div class="tb-group">
      <button class="tb-btn" data-act="undo" title="Undo (${/Mac/.test(navigator.userAgent) ? '⌘' : 'Ctrl'}+Z)">${svg('M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3')}</button>
      <button class="tb-btn" data-act="clear" title="Clear all marks">${svg('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3')}</button>
    </div>
    ${onDone ? '<button class="btn primary sm" data-act="done">Done</button>' : ''}`;
  const sync = () => {
    el.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === surface.tool));
    el.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('on', b.dataset.color === surface.color));
    el.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('on', +b.dataset.size === surface.size));
  };
  el.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tool) surface.setTool(b.dataset.tool);
    if (b.dataset.color) { surface.color = b.dataset.color; if (surface.tool === 'eraser') surface.setTool('pen'); }
    if (b.dataset.size) surface.size = +b.dataset.size;
    if (b.dataset.act === 'undo') surface.undo();
    if (b.dataset.act === 'clear') surface.clear();
    if (b.dataset.act === 'done' && onDone) onDone();
    sync();
  };
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  sync();
  return { sync };
}

// Tool hotkeys shared by both surfaces. Returns true when handled.
export function toolHotkey(e, surface, toolbar) {
  const map = { v: 'select', p: 'pen', a: 'arrow', r: 'rect', e: 'ellipse', m: 'motion', t: 'text', x: 'eraser' };
  const k = e.key.toLowerCase();
  if ((e.key === 'Delete' || e.key === 'Backspace') && surface.deleteSelected()) { e.preventDefault(); return true; }
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); surface.undo(); return true; }
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (map[k]) { surface.setTool(map[k]); toolbar.sync(); return true; }
  return false;
}
