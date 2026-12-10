// Preview only: the project's own `remotion` imports resolve here (see source-projects.js). Final renders never use it.
// Every <Video>/<OffthreadVideo> mounts a fresh <video>, which is empty (black) until its first frame decodes.
// A canvas under it keeps showing the last decoded frame of the same file until the new frame is there.
// (Ported from Cutroom's remotion-video-hold.jsx.)
// (Early mounting of upcoming sequences is set on the Player: defaultPremountInSeconds in remotion-preview.tsx.)
import React, { useLayoutEffect, useRef } from 'react';
import { OffthreadVideo as RealOffthread, Video as RealVideo, Html5Video as RealHtml5 } from 'vibemotion-real-remotion';

export * from 'vibemotion-real-remotion';

const last = new Map(); // file (no #t= fragment) -> canvas holding its latest decoded frame
const fileOf = (v) => String(v.currentSrc || v.src || '').split('#')[0];
const MAX_HELD = 24;

function keep(v) {
  if (v.readyState < 2 || !v.videoWidth || v.seeking) return;
  const key = fileOf(v);
  if (!key) return;
  let c = last.get(key);
  if (!c) {
    c = document.createElement('canvas'); last.set(key, c);
    if (last.size > MAX_HELD) last.delete(last.keys().next().value);
  }
  const w = Math.min(1280, v.videoWidth), h = Math.round((w * v.videoHeight) / v.videoWidth);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  try { c.getContext('2d').drawImage(v, 0, 0, w, h); } catch { /* tainted or not decodable yet */ }
}

// Shown only while the video has no frame at all; a seeking video keeps showing its own last frame.
function paint(hold, v) {
  const frame = last.get(fileOf(v));
  if (v.readyState >= 2 || !frame) { hold.style.display = 'none'; return; }
  if (hold.width !== frame.width || hold.height !== frame.height) { hold.width = frame.width; hold.height = frame.height; }
  hold.getContext('2d').drawImage(frame, 0, 0);
  const s = getComputedStyle(v);
  Object.assign(hold.style, { display: 'block', position: 'absolute', pointerEvents: 'none', left: `${v.offsetLeft}px`, top: `${v.offsetTop}px`,
    width: `${v.offsetWidth}px`, height: `${v.offsetHeight}px`, objectFit: s.objectFit || 'contain', transform: s.transform, transformOrigin: s.transformOrigin, opacity: s.opacity, borderRadius: s.borderRadius });
}

function held(Real) {
  const Held = React.forwardRef(function HeldVideo(props, ref) {
    const hold = useRef(null);
    useLayoutEffect(() => {
      const c = hold.current, v = c?.nextElementSibling;
      if (!v || v.tagName !== 'VIDEO') return undefined;
      const got = () => { keep(v); paint(c, v); }, lost = () => paint(c, v);
      const on = ['loadeddata', 'seeked', 'canplay', 'timeupdate'], off = ['emptied', 'loadstart', 'seeking'];
      on.forEach((e) => v.addEventListener(e, got)); off.forEach((e) => v.addEventListener(e, lost));
      paint(c, v);
      return () => { keep(v); on.forEach((e) => v.removeEventListener(e, got)); off.forEach((e) => v.removeEventListener(e, lost)); };
    }, []);
    return React.createElement(React.Fragment, null,
      React.createElement('canvas', { ref: hold, 'data-vm-hold': '', style: { display: 'none' } }),
      React.createElement(Real, { ...props, ref }));
  });
  Held.displayName = Real.displayName || Real.name || 'Video';
  return Held;
}

export const OffthreadVideo = held(RealOffthread);
export const Video = held(RealVideo);
export const Html5Video = held(RealHtml5);

