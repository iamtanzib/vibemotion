// Timeline pins on a phone. Notes closer together than a fingertip share one pin, so every pin can be read and tapped.
const PIN = 52; // pixels: the widest label, such as 14–17, with room around it

// percents: where each note sits, in order. width: the timeline's, in pixels. Returns [{ x, from, to }] with indexes into the notes.
export function groupPins(percents, width) {
  const pins = [];
  percents.forEach((percent, i) => {
    const x = Math.round(Math.min(width - PIN / 2, Math.max(PIN / 2, percent / 100 * width))), last = pins.at(-1);
    if (last && x - last.x < PIN) last.to = i; else pins.push({ x, from: i, to: i });
  });
  return pins;
}
