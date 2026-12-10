// Confirm a seek after the composition has committed, not immediately after setting React state.
export function createPreviewSeeker({ fps, seek, getTime, send, getRoot = () => document, isScrubbing = () => false }) {
  let generation = 0, scheduled = 0, latest = null, destroyed = false;
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const mediaReady = () => [...getRoot().querySelectorAll('video')].every((video) => !video.getClientRects().length || (!video.seeking && video.readyState >= 2));
  async function apply() {
    scheduled = 0;
    if (!latest || destroyed) return;
    const request = latest; latest = null;
    const token = ++generation;
    const interactive = isScrubbing();
    seek(Math.max(0, request.value));
    await nextFrame(); // React commits new scenes/media during this turn.
    if (destroyed || token !== generation) return;
    if (!interactive) await nextFrame();
    // While dragging, give footage up to ~100 ms to decode the new frame before taking the next position. Shorter waits
    // let every seek abort the previous decode, so video layers froze or tore while text moved on. The release frame
    // (interactive = false) always waits for the exact frame.
    const deadline = performance.now() + (interactive ? 100 : 1200);
    const atTarget = () => Math.abs(getTime() - request.value) <= 1 / fps + 0.001;
    while ((!mediaReady() || !atTarget()) && performance.now() < deadline) {
      await nextFrame();
      if (destroyed || token !== generation) return;
    }
    if (destroyed || token !== generation) return;
    if (!interactive && mediaReady()) await nextFrame(); // Present the final decoded frame before confirming release.
    if (destroyed || token !== generation) return;
    send({ type: 'vm:seeked', requestId: request.requestId, time: Math.round(getTime() * fps) / fps, settled: mediaReady() && atTarget() });
  }
  return {
    request(message) {
      latest = message; generation++;
      if (!scheduled) scheduled = requestAnimationFrame(apply);
    },
    destroy() { destroyed = true; generation++; cancelAnimationFrame(scheduled); },
  };
}
