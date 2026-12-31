// Builds the "export for Claude" package: REVIEW.md, review.json, frame and sketch images.
import { drawShapes, paintBackground, shapeBox, COLOR_NAMES } from './draw.js';

const FRAME_MAX = 768;   // longest side of exported frame images (keeps token cost low)
const SKETCH_MAX = 800;

export const fmtTime = (sec) => {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
};
const pad2 = (n) => String(n).padStart(2, '0');
const colorName = (c) => COLOR_NAMES[c] || c;

function waitEvent(el, ev, ms = 8000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { el.removeEventListener(ev, on); reject(new Error(`Timed out waiting for ${ev}`)); }, ms);
    const on = () => { clearTimeout(t); el.removeEventListener(ev, on); resolve(); };
    el.addEventListener(ev, on);
  });
}

function describe(s, vw, vh) {
  const px = (p) => `(${Math.round(p[0] * vw)},${Math.round(p[1] * vh)})`;
  const a = s.pts[0], b = s.pts[s.pts.length - 1];
  const c = colorName(s.color);
  const box = shapeBox(s, vw, vh);
  const B = { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) };
  switch (s.type) {
    case 'arrow': return `${c} arrow from ${px(a)} pointing to ${px(b)}`;
    case 'motion': return `${c} motion path: move from ${px(a)} to ${px(b)}`;
    case 'rect': return `${c} box x=${B.x} y=${B.y} w=${B.w} h=${B.h}`;
    case 'ellipse': return `${c} circle around (${B.x + Math.round(B.w / 2)},${B.y + Math.round(B.h / 2)}) size ${B.w}x${B.h}`;
    case 'text': return `${c} text "${s.text}" at ${px(a)}`;
    default: return `${c} freehand mark in area x=${B.x}-${B.x + B.w} y=${B.y}-${B.y + B.h}`;
  }
}

function shapesPx(shapes, w, h) {
  return (shapes || []).map((s) => {
    const pts = [];
    for (const [x, y] of s.pts) {
      const p = [Math.round(x * w), Math.round(y * h)];
      const l = pts[pts.length - 1];
      if (!l || l[0] !== p[0] || l[1] !== p[1]) pts.push(p);
    }
    const o = { type: s.type, color: colorName(s.color), points: pts };
    if (s.type === 'text') o.text = s.text;
    return o;
  });
}

export function sketchSize(aspect, max) {
  return aspect >= 1 ? [max, Math.round(max / aspect)] : [Math.round(max * aspect), max];
}

export function renderSketch(sketch, max = SKETCH_MAX) {
  const [W, H] = sketchSize(sketch.aspect || 1, max);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  paintBackground(ctx, sketch.bg || 'white', W, H);
  drawShapes(ctx, sketch.shapes, W, H);
  return c;
}

// grabFrame(frame) -> drawable image: used for live source projects, where there is no video file to seek.
export async function buildExport({ project, comments, fps, src, vw, vh, onProgress, grabFrame, duration: knownDuration }) {
  const images = {}, assets = {};
  const scale = Math.min(1, FRAME_MAX / Math.max(vw, vh));
  const W = Math.round(vw * scale), H = Math.round(vh * scale);
  // Label strip above the frame so it never covers video content.
  const BAR = Math.max(22, Math.round(Math.min(W, H) / 20));
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H + BAR;
  const ctx = canvas.getContext('2d');

  const v = grabFrame ? null : document.createElement('video');
  if (v) {
    v.muted = true; v.preload = 'auto'; v.playsInline = true; v.crossOrigin = 'anonymous';
    Object.assign(v.style, { position: 'fixed', left: '-10000px', top: '0', width: '4px', height: '4px', opacity: '0' });
    document.body.appendChild(v);
  }
  try {
    if (v) { const loaded = waitEvent(v, 'loadeddata', 20000); v.src = src; await loaded; }
    const duration = v ? v.duration : knownDuration;
    const total = Math.max(1, Math.round(duration * fps));
    let frameWarning = null;

    const entries = [];
    for (let i = 0; i < comments.length; i++) {
      const c = comments[i]; const n = i + 1; const nn = pad2(n);
      onProgress && onProgress(i + 1, comments.length);
      const f = Math.min(c.f, total - 1);
      // Only notes with drawn marks get a frame image; text-only notes cost no image tokens.
      let frameFile = null;
      let picture = v;
      if (c.shapes && c.shapes.length && grabFrame) {
        try { picture = await grabFrame(f); } catch (e) { picture = null; frameWarning = e.message; }
      }
      if (c.shapes && c.shapes.length && picture) {
        if (v) {
          const target = Math.min(v.duration - 0.0005, (f + 0.5) / fps);
          if (Math.abs(v.currentTime - target) > 1e-4) {
            const sk = waitEvent(v, 'seeked');
            v.currentTime = target;
            await sk;
          }
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#111'; ctx.fillRect(0, 0, W, BAR);
        const label = `#${n}  ${fmtTime(f / fps)}  frame ${f}${c.kind === 'keep' ? '  KEEP' : c.priority === 'must' ? '  MUST FIX' : ''}`;
        ctx.font = `700 ${Math.round(BAR * 0.55)}px Inter, "Segoe UI", system-ui, sans-serif`;
        ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(label, BAR * 0.4, BAR / 2);
        ctx.translate(0, BAR);
        ctx.drawImage(picture, 0, 0, W, H);
        if (picture !== v) picture.close?.();
        drawShapes(ctx, c.shapes, W, H);
        frameFile = `frames/${nn}_f${f}.jpg`;
        images[frameFile] = canvas.toDataURL('image/jpeg', 0.8);
      }

      let sketchFile = null;
      if (c.sketch && c.sketch.shapes && c.sketch.shapes.length) {
        sketchFile = `sketches/${nn}.png`;
        images[sketchFile] = renderSketch(c.sketch).toDataURL('image/png');
      }
      const refs = (c.refs || []).map((r, j) => {
        const ext = (r.match(/\.[a-z0-9]+$/i) || ['.png'])[0];
        const rel = `refs/${nn}_${String.fromCharCode(97 + (j % 26))}${ext}`;
        assets[rel] = r; return rel;
      });
      entries.push({ c, n, f, frameFile, sketchFile, refs });
    }

    const json = {
      format: 'vibemotion-review/1',
      exportedAt: new Date().toISOString(),
      project: { name: project.projectName || project.name, id: project.id, projectId: project.projectId || project.id },
      version: { id: project.id, number: project.versionNumber || 1, filename: project.name },
      video: { width: vw, height: vh, fps, duration: +duration.toFixed(3), frames: total, file: project.source ? null : project.videoPath || `projects/${project.id}/${project.video.source}` },
      source: project.source ? { engine: project.source.engine, folder: project.source.sourceRoot, entry: project.source.entry, composition: project.source.compositionId || null } : null,
      notes: 'Coordinates are video pixels, origin top-left. Frames are 0-based. priority null = normal.',
      comments: entries.map(({ c, n, f, frameFile, sketchFile, refs }) => ({
        n, kind: c.kind === 'keep' ? 'keep' : 'fix', priority: c.kind === 'keep' ? null : (c.priority || null), tag: c.tag || null,
        time: +(f / fps).toFixed(3), frame: f,
        timeOut: c.fOut != null ? +(c.fOut / fps).toFixed(3) : null, frameOut: c.fOut != null ? c.fOut : null,
        text: c.text || '', marks: shapesPx(c.shapes, vw, vh), frameImage: frameFile,
        sketch: sketchFile ? { image: sketchFile, labels: (c.sketch.shapes || []).filter((s) => s.type === 'text').map((s) => s.text) } : null,
        refs,
      })),
    };

    const fixes = entries.filter((e) => e.c.kind !== 'keep');
    const keeps = entries.filter((e) => e.c.kind === 'keep');
    const must = fixes.filter((e) => e.c.priority === 'must').length;
    const nice = fixes.filter((e) => e.c.priority === 'nice').length;
    const L = [];
    L.push(`# Review: ${project.projectName || project.name}`, '');
    L.push(`Version: V${project.versionNumber || 1} · ${project.name} (version ID: ${project.id})`);
    L.push(`Exported ${new Date().toLocaleString()} · ${vw}x${vh} · ${fps} fps · ${duration.toFixed(2)}s (${total} frames)`);
    if (project.source) L.push(`Source code: ${project.source.sourceRoot} (${project.source.engine}, entry ${project.source.entry}${project.source.compositionId ? `, composition ${project.source.compositionId}` : ''})`);
    else L.push(`Source video: ${project.videoPath || `projects/${project.id}/${project.video.source}`}`);
    if (frameWarning) L.push(`Note: frame images could not be captured (${frameWarning}). Marks are described in text.`);
    L.push(`Summary: ${fixes.length} fix${fixes.length === 1 ? '' : 'es'} (${must} must fix, ${nice} nice to have, ${fixes.length - must - nice} normal), ${keeps.length} keep.`);
    L.push('', 'Read this file first; review.json is the same data for tools. Coordinates are video pixels, origin top-left. Frames are 0-based.',
      'Only notes with marks have a frame image (marks drawn on it). For other notes, use the timestamp in the source composition.', '');
    const block = (e) => {
      const { c, n, f, frameFile, sketchFile, refs } = e;
      const head = [`### ${n}. ${fmtTime(f / fps)} · frame ${f}`];
      if (c.tag) head.push(c.tag.toLowerCase());
      if (c.kind !== 'keep' && c.priority === 'must') head.push('MUST FIX');
      if (c.kind !== 'keep' && c.priority === 'nice') head.push('nice to have');
      if (c.kind === 'keep') head.push('KEEP');
      L.push(head.join(' · '));
      if (c.fOut != null) L.push(`- Range: ${fmtTime(f / fps)} → ${fmtTime(c.fOut / fps)} (frames ${f}-${c.fOut}, ${((c.fOut - f) / fps).toFixed(2)}s)`);
      L.push(`- Note: ${c.text ? c.text.replace(/\n+/g, ' / ') : '(no text, see marks)'}`);
      if (c.shapes && c.shapes.length) {
        L.push('- Marks on frame:');
        c.shapes.forEach((s) => L.push(`  - ${describe(s, vw, vh)}`));
      }
      if (frameFile) L.push(`- Frame: ${frameFile}`);
      if (sketchFile) {
        const labels = (c.sketch.shapes || []).filter((s) => s.type === 'text').map((s) => `"${s.text}"`);
        L.push(`- Sketch: ${sketchFile}${labels.length ? ` (labels: ${labels.join(', ')})` : ''}`);
      }
      if (refs.length) L.push(`- References: ${refs.join(', ')}`);
      L.push('');
    };
    if (fixes.length) { L.push('## Fixes', ''); fixes.forEach(block); }
    if (keeps.length) { L.push("## Keep (don't change these)", ''); keeps.forEach(block); }
    if (!entries.length) L.push('_No comments._');

    return { md: L.join('\n'), json, images, assets, frameWarning };
  } finally {
    if (v) { v.removeAttribute('src'); v.load(); v.remove(); }
  }
}
