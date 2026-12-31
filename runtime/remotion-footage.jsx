// Footage of a Remotion clip on a phone. Its videos run through the whole clip, and the sandboxed preview has no browser
// cache: the phone streamed them again on every opening and stopped whenever the connection was behind. Here the files
// come whole from the app's page (app/preview-files.js), which keeps them, and the clip plays them from memory.
import React, { createContext, useContext, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Thumbnail } from '@remotion/player';
import { keepsUp, warmPreview } from './preview-warm.js';

const have = new Map(); // address in the project -> blob: address
const plain = (src) => { const url = new URL(src, location.href); url.hash = ''; try { return decodeURIComponent(url.href); } catch { return url.href; } };

const Scout = createContext(null);
// For the <Video>, <Audio> and <Img> of the preview shim: null while the clip is only looked through, else what to play.
// The choice stays for as long as the element is there: another address would start it again.
export function useFootage(kind, props) {
  const scout = useContext(Scout), { src } = props, [picked, pick] = useState({});
  if (typeof src !== 'string') return props;
  if (scout) { scout(kind, src); return null; }
  let now = picked;
  if (picked.src !== src) { now = { src, blob: have.get(plain(src)) }; pick(now); }
  return now.blob ? { ...props, src: now.blob, onError: () => pick({ src }) } : props; // not playable from memory: stream it
}

class Quiet extends React.Component { state = {}; static getDerivedStateFromError() { return { failed: true }; } componentDidCatch() { this.props.failed(); } render() { return this.state.failed ? null : this.props.children; } }

// Shows one frame of every second out of sight, without its footage, to learn what plays when. Names are often put
// together in code, so reading the code does not tell.
async function lookThrough(composition, note, opened) {
  const box = document.body.appendChild(document.createElement('div')); box.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:100px';
  const root = createRoot(box); let frame = 0, on = true;
  const seen = (kind, src) => note(kind, src, frame / composition.fps);
  try {
    for (; on && frame < composition.durationInFrames; frame += Math.max(1, Math.floor(composition.fps))) {
      flushSync(() => root.render(<Quiet failed={() => { on = false; }}><Scout.Provider value={seen}><Thumbnail component={composition.component} inputProps={composition.props} frameToDisplay={frame}
        durationInFrames={composition.durationInFrames} compositionWidth={composition.width} compositionHeight={composition.height} fps={composition.fps} /></Scout.Provider></Quiet>));
      if (!frame) opened();
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally { root.unmount(); box.remove(); }
}

export async function footageOnPhone({ composition, listUrl, fileBase, ask, loading }) {
  const { files } = await (await fetch(listUrl)).json(), known = new Map(files.map((f) => [plain(fileBase) + f.path, f]));
  const used = new Map(), asked = new Map(), begun = performance.now(); let bytes = 0;
  const note = (kind, src, start) => {
    const own = plain(src), file = known.get(own);
    // Without an address its small copy is made now, when the page asks for the file; the listed size is that of the full footage.
    if (file && !used.has(own)) used.set(own, { own, kind, start, size: file.url ? file.size : Math.min(file.size, 4e6), url: file.url ? new URL(file.url, fileBase).href : new URL(src, location.href).href.split('#')[0] });
  };
  const get = (file) => {
    if (!asked.has(file.own)) asked.set(file.own, ask(file.url).then((blob) => { bytes += blob?.size || 0; have.set(file.own, blob && URL.createObjectURL(blob)); }));
    return asked.get(file.own);
  };
  // Sound first: it is needed at every point of the clip.
  const inOrder = () => [...used.values()].sort((a, b) => (b.kind === 'audio') - (a.kind === 'audio') || a.start - b.start);
  const isFirst = (f) => f.kind === 'audio' || f.start < 2, begin = () => inOrder().filter(isFirst).forEach(get);
  await lookThrough(composition, note, begin);
  const all = inOrder(), first = all.filter(isFirst);
  const others = warmPreview({ listUrl, fileBase, skip: (path) => used.has(plain(fileBase) + path) });
  loading(all.reduce((sum, f) => sum + f.size, 0)); // it starts before all of it is in
  all.forEach(get); await Promise.all([others, ...first.map(get)]);
  for (;;) {
    const rest = all.filter((f) => !have.has(f.own));
    if (keepsUp(rest, bytes / (performance.now() - begun) * 1000)) break;
    await Promise.race(rest.map(get));
  }
}
