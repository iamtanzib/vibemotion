// Loaded with `node -r` in front of the project's own Remotion CLI for final renders. The CLI prints no progress when its
// output is not a terminal, so this wraps the renderer's progress callback and prints one machine-readable line per
// update: "@vm-progress {...}". Nothing else about the render changes: same CLI, same remotion.config, same settings.
const Module = require('module');
const load = Module._load;
let patched = false, last = 0, lastKey = '';

function emit(p, total) {
  const key = `${p.renderedFrames}/${p.encodedFrames}/${p.stitchStage}`;
  const now = Date.now();
  if (key === lastKey || (now - last < 60 && p.progress < 1)) return;
  last = now; lastKey = key;
  process.stdout.write('@vm-progress ' + JSON.stringify({ progress: p.progress, rendered: p.renderedFrames, encoded: p.encodedFrames, total, stage: p.stitchStage, renderedDoneIn: p.renderedDoneIn, encodedDoneIn: p.encodedDoneIn }) + '\n');
}

Module._load = function patchedLoad(request) {
  const out = load.apply(this, arguments);
  if (!patched && request === '@remotion/renderer' && out?.RenderInternals?.internalRenderMedia) {
    patched = true;
    const real = out.RenderInternals.internalRenderMedia;
    out.RenderInternals.internalRenderMedia = function internalRenderMedia(options) {
      const range = options.frameRange, d = options.composition?.durationInFrames || 0;
      const total = Array.isArray(range) ? range[1] - range[0] + 1 : typeof range === 'number' ? 1 : d;
      const everyNth = options.everyNthFrame || 1;
      return real.call(this, { ...options, onProgress: (p) => { try { emit(p, Math.ceil(total / everyNth)); } catch { /* never break a render */ } return options.onProgress?.(p); } });
    };
  }
  return out;
};
