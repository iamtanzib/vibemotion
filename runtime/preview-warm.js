// Load a snapshot's images and fonts before the preview reports ready, and its videos/audio right after, so the
// first play and every scrub find them in the browser cache instead of showing an empty frame while they download.
// Snapshot files are served with immutable cache headers, so each file is fetched once per version.
const IMAGE = /\.(?:png|jpe?g|webp|gif|svg|avif)$/i;
const FONT = /\.(?:woff2?|ttf|otf)$/i;
const MEDIA = /\.(?:mp4|webm|mov|m4v|mp3|wav|m4a|aac|ogg)$/i;
const MEDIA_BUDGET = 400 * 1024 * 1024; // do not pull gigabytes of footage into the cache

async function pool(items, size, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const item = items[next++]; try { await work(item); } catch { /* a missing file shows its own placeholder */ } }
  }));
}

const urlOf = (base, rel) => base + rel.split('/').map(encodeURIComponent).join('/');

export async function warmPreview({ listUrl, fileBase, timeout = 6000 }) {
  let files = [];
  try { files = (await (await fetch(listUrl)).json()).files || []; } catch { return { media: Promise.resolve() }; }
  const images = files.filter((f) => IMAGE.test(f.path)), fonts = files.filter((f) => FONT.test(f.path));
  const visual = pool([...fonts, ...images], 6, async (f) => {
    const url = urlOf(fileBase, f.path);
    if (FONT.test(f.path)) { await fetch(url); return; }
    const img = new Image(); img.decoding = 'async'; img.src = url;
    await img.decode();
  });
  await Promise.race([visual, new Promise((r) => setTimeout(r, timeout))]);
  try { await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]); } catch { /* no font API */ }
  // Footage warms in the background: smaller files first, within a budget.
  let budget = MEDIA_BUDGET;
  const media = files.filter((f) => MEDIA.test(f.path)).sort((a, b) => (a.size || 0) - (b.size || 0))
    .filter((f) => (budget -= f.size || 0) >= 0);
  return { media: pool(media, 2, async (f) => { const r = await fetch(urlOf(fileBase, f.path)); await r.arrayBuffer(); }) };
}
