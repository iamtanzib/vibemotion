import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Internals } from 'remotion';
import { getBrowserComposition } from '@remotion/browser-bundler/runtime';
import { Player, PlayerRef } from '@remotion/player';
import { createPreviewSeeker } from './preview-seek.js';
import { warmPreview } from './preview-warm.js';
import { footageOnPhone } from './remotion-footage.jsx';
import 'vibemotion-project-entry';

const config = (window as any).__VM;
const send = (message: object) => parent.postMessage({ ...message, channel: config.channel }, config.parentOrigin);
window.addEventListener('error', (event) => { if (!event.message?.startsWith('ResizeObserver loop')) send({ type: 'vm:error', message: event.message }); });
window.addEventListener('unhandledrejection', (event) => send({ type: 'vm:error', message: String(event.reason?.message || event.reason) }));

// A file from the app's page, or null when it cannot be had.
const asked = new Map<number, (file: Blob | null) => void>();
const ask = (url: string) => new Promise<Blob | null>((done) => { const requestId = asked.size + 1; asked.set(requestId, done); send({ type: 'vm:file', url, requestId }); });
window.addEventListener('message', (event) => {
  if (event.source === parent && event.origin === config.parentOrigin && event.data.channel === config.channel && event.data.command === 'file') asked.get(event.data.requestId)?.(event.data.value);
});

async function main() {
  const root = Internals.getRoot();
  if (!root) throw new Error('The entry file did not register a Remotion root.');
  const composition = await getBrowserComposition({ root, compositionId: config.compositionId, inputProps: {} });
  // Images and fonts are in the cache before the first frame is shown; footage keeps loading in the background.
  const base = config.sourceUrl.slice(0, config.sourceUrl.indexOf('/files/') + 7);
  const from = { listUrl: base.replace(/files\/$/, 'assets.json'), fileBase: base }, onPhone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  if (onPhone) await footageOnPhone({ ...from, composition, ask, loading: (total) => send({ type: 'vm:loading', total }) }).catch((e) => console.warn('The clip streams its footage:', e));
  else await warmPreview(from);
  const Preview = () => {
    const ref = useRef<PlayerRef>(null);
    const [rate, setRate] = useState(1), [loop, setLoop] = useState(false);
    // Live caption edits from the Captions tab: passed to the composition as the `captions` input prop (no rebuild).
    const [live, setLive] = useState<Record<string, unknown>>({});
    useEffect(() => {
      const player = ref.current!;
      let scrubbing = false, muted = false, seeking = false;
      const state = () => { if (!seeking) send({ type: 'vm:time', time: player.getCurrentFrame() / composition.fps, paused: !player.isPlaying() }); };
      const seeker = createPreviewSeeker({ fps: composition.fps, seek: (time) => player.seekTo(Math.min(composition.durationInFrames - 1, Math.max(0, Math.floor(time * composition.fps + 0.0001)))),
        getTime: () => player.getCurrentFrame() / composition.fps, getRoot: () => document.getElementById('preview')!, isScrubbing: () => scrubbing,
        send: (message) => { seeking = false; send(message); state(); } });
      const receive = (event: MessageEvent) => {
        if (event.source !== parent || event.origin !== config.parentOrigin || event.data.channel !== config.channel) return;
        const { command, value } = event.data;
        if (command === 'seek') { seeking = true; seeker.request(event.data); }
        if (command === 'play') Promise.resolve(player.play()).catch((e) => send({ type: 'vm:error', message: e.message }));
        if (command === 'pause') player.pause();
        if (command === 'rate') setRate(value);
        if (command === 'loop') setLoop(value);
        if (command === 'volume') player.setVolume(value);
        if (command === 'muted') { muted = value; muted || scrubbing ? player.mute() : player.unmute(); }
        if (command === 'scrubbing') { scrubbing = value; muted || scrubbing ? player.mute() : player.unmute(); }
        if (command === 'captions') setLive(value ? { captions: value } : {});
        // Caption ink boxes in composition pixels, measured by the project's CaptionLayer after React has painted.
        if (command === 'ink') requestAnimationFrame(() => requestAnimationFrame(() => {
          const ink = (window as any).__capInk; send({ type: 'vm:ink', requestId: event.data.requestId, frame: player.getCurrentFrame(), ink: typeof ink === 'function' ? ink({cols: false}) : null }); // boxes only: the per-letter scan is for QC
        }));
      };
      window.addEventListener('message', receive);
      player.addEventListener('frameupdate', state);
      player.addEventListener('play', () => send({ type: 'vm:play' }));
      player.addEventListener('pause', () => send({ type: 'vm:pause' }));
      player.addEventListener('ended', () => send({ type: 'vm:ended' }));
      // Report ready once the first frame's media has decoded, so the stage never shows a half-drawn first frame.
      const ready = () => send({ type: 'vm:ready', fps: composition.fps, width: composition.width, height: composition.height, duration: composition.durationInFrames / composition.fps });
      (async () => {
        const root = document.getElementById('preview')!, until = performance.now() + 3000;
        while (performance.now() < until && [...root.querySelectorAll('video')].some((v) => v.getClientRects().length && v.readyState < 2)) await new Promise((r) => setTimeout(r, 30)); // timers, not frames: a background tab gets no animation frames
        ready();
      })();
      return () => { seeker.destroy(); window.removeEventListener('message', receive); player.removeEventListener('frameupdate', state); };
    }, []);
    return <Player ref={ref} component={composition.component} inputProps={{ ...composition.props, ...live }} durationInFrames={composition.durationInFrames}
      compositionWidth={composition.width} compositionHeight={composition.height} fps={composition.fps} playbackRate={rate} loop={loop}
      style={{ width: '100%', height: '100%' }} initialVolume={1} controls={false} clickToPlay={false} doubleClickToFullscreen={false}
      spaceKeyToPlayOrPause={false} defaultPremountInSeconds={1} acknowledgeRemotionLicense />;
  };
  createRoot(document.getElementById('preview')!).render(<Preview />);
}
main().catch((e) => { document.getElementById('preview')!.textContent = e.message; send({ type: 'vm:error', message: e.message }); });
