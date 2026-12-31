// Load a snapshot's images and fonts before the preview reports ready, so the first frames are never half-loaded.
// Video and audio are left to the players: the sandboxed preview has no browser cache, so fetching them here only
// downloaded all the footage a second time on every open.
const IMAGE = /\.(?:png|jpe?g|webp|gif|svg|avif)$/i;
const FONT = /\.(?:woff2?|ttf|otf)$/i;

async function pool(items, size, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const item = items[next++]; try { await work(item); } catch { /* a missing file shows its own placeholder */ } }
  }));
}

// ---------- films on a phone ----------
// A film names twenty files. The phone asked for all of them at once, so none was ready in time. Here they come one after
// another in film order from the app's page (`ask`), which also keeps them for the next opening (app/preview-files.js).
const STREAM_FROM = 1.5e6; // bytes: a longer file starts sooner when the player streams it

// True when the rest arrives before the film gets to it. speed: bytes per second, with a reserve for a weaker connection.
export function keepsUp(rest, speed) {
  let bytes = 0;
  return rest.every((f) => { bytes += f.size; return bytes / (speed * 0.7) <= f.start; });
}

const dataUrl = (blob) => new Promise((done, fail) => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.onerror = () => fail(reader.error); reader.readAsDataURL(blob); });

// Runs inside the film, which is a sandbox of its own: the footage comes in as data: addresses.
// Not blob: ones, because Chrome played those without drawing them after a jump.
function filmSide() {
  const have = new Map(); let given = false;
  const attach = () => {
    const time = window.__player?.getTime?.() || 0, waiting = document.querySelectorAll('[data-vm-src]');
    for (const e of waiting) {
      const own = e.dataset.vmSrc, start = Number(e.dataset.start) || 0;
      // What the film shows now or in a second does not wait for its turn: the player streams it.
      const near = given && time >= start - 1 && time < start + (Number(e.dataset.duration) || Infinity);
      // Later footage waits until the page has loaded: the runtime puts it on hold, and the page would never finish loading.
      if (near || (have.has(own) && (start < 2 || document.readyState === 'complete'))) { e.removeAttribute('data-vm-src'); e.src = have.get(own) || own; }
    }
    if (!waiting.length && document.readyState !== 'loading') clearInterval(timer);
  };
  const timer = setInterval(attach, 100);
  addEventListener('message', (event) => {
    if (event.source !== parent || !Array.isArray(event.data?.vmFiles)) return;
    for (const [own, src] of event.data.vmFiles) have.set(own, src);
    given ||= event.data.all; attach();
  });
  document.addEventListener('DOMContentLoaded', async () => {
    attach();
    const until = performance.now() + 3000, first = [...document.querySelectorAll('video')].filter((v) => !(Number(v.dataset.start) > 0));
    while (first.some((v) => v.readyState < 2) && performance.now() < until) await new Promise((r) => setTimeout(r, 30));
    parent.postMessage({ vmFootage: 'set' }, '*');
  });
  parent.postMessage({ vmFootage: 'ask' }, '*');
}

export async function openFilmOnPhone({ html, base, files, fileBase, ask, loading, give }) {
  const plain = (url) => { try { return decodeURIComponent(url); } catch { return url; } };
  const known = new Map(files.map((f) => [plain(fileBase) + f.path, f]));
  const find = (ref, from) => { let url; try { url = new URL(ref, from).href; } catch { return undefined; } const file = known.get(plain(url)); return file && { ...file, url: file.url ? new URL(file.url, fileBase).href : url, own: url }; };
  const sheetOf = (tag, ref) => { const own = new URL(ref, base).href; return /stylesheet/i.test(tag) && own.startsWith(fileBase) && { url: own, own, size: 0 }; }; // code is not in the list of files
  const inScript = (code) => code.replace(/<(?=\/script|script|!--)/gi, '\\x3c'), begun = performance.now(), have = new Map(), asked = new Map(); let bytes = 0;
  const get = (file) => {
    if (!asked.has(file.own)) asked.set(file.own, ask(file.url).then(async (blob) => {
      bytes += blob?.size || 0; const src = blob ? await dataUrl(blob) : file.own;
      have.set(file.own, src); give([[file.own, src]]); return blob;
    }));
    return asked.get(file.own);
  };
  const runtime = ask(new URL('/runtime/hyperframes-runtime.js', fileBase).href);

  const used = [], TAG = /<(video|audio|img|link)\b[^>]*>/gi, REF = /(\s)(src|href)=(["'])(.*?)\3/i;
  for (const [tag, kind] of html.matchAll(TAG)) {
    const ref = tag.match(REF)?.[4], file = ref && (/^link$/i.test(kind) ? sheetOf(tag, ref) : find(ref, base));
    if (!file || (/^(?:video|audio)$/i.test(kind) && file.size > STREAM_FROM)) continue;
    used.push({ ...file, kind: kind.toLowerCase(), start: Number(tag.match(/\sdata-start=["']([\d.]+)/)?.[1]) || 0 });
  }
  // Style sheets first: they name the fonts.
  const sheets = used.filter((f) => f.kind === 'link'), css = new Map();
  await Promise.all(sheets.map(async (f) => { const blob = await get(f); if (blob) css.set(f, await blob.text()); }));
  const URLS = /url\(\s*(["']?)(.*?)\1\s*\)/g, fonts = [...css].flatMap(([sheet, text]) => [...text.matchAll(URLS)].map((m) => find(m[2], sheet.own)).filter(Boolean));
  // Sound runs through the whole film, so it is needed at every point of it.
  const media = used.filter((f) => f.kind === 'video').sort((a, b) => a.start - b.start), first = [...fonts, ...used.filter((f) => f.kind === 'img' || f.kind === 'audio'), ...media.filter((f) => f.start < 2)];
  loading([...new Map(first.map((f) => [f.own, f.size])).values()].reduce((sum, size) => sum + size, 0));
  first.forEach(get); media.forEach(get);
  await Promise.all(first.map(get));
  for (;;) {
    const rest = [...new Map(media.filter((f) => !have.has(f.own)).reverse().map((f) => [f.own, f])).values()].reverse();
    if (keepsUp(rest, bytes / (performance.now() - begun) * 1000)) break;
    await Promise.race(rest.map(get));
  }

  // Styles, fonts and pictures go into the page itself, footage and sound are handed over.
  const code = await (await runtime)?.text(); // the player leaves a page alone that names its runtime file
  const own = code ? `<script data-file="hyperframe.runtime.iife.js">${inScript(code)}</script>` : '';
  const page = html.replace(TAG, (tag, kind) => {
    const ref = tag.match(REF)?.[4], file = ref && (/^link$/i.test(kind) ? sheetOf(tag, ref) : find(ref, base)), listed = file && used.find((f) => f.own === file.own);
    if (!listed) return tag;
    if (listed.kind === 'link') {
      const text = [...css].find(([sheet]) => sheet.own === file.own)?.[1]; if (text === undefined) return tag;
      return `<style>${text.replace(URLS, (all, quote, to) => { if (/^(?:data:|#)/i.test(to)) return all; const found = find(to, file.own); return `url("${(found && have.get(found.own)) || new URL(to, file.own).href}")`; }).replace(/<\/style/gi, '<\\/style')}</style>`;
    }
    return tag.replace(REF, (all, space, name) => (listed.kind === 'img' ? `${space}${name}="${have.get(file.own)}"` : `${space}data-vm-src="${file.own}"`));
  }).replace(/<head([^>]*)>/i, (head) => `${head}<script>(${filmSide})()</script>${own}`);
  return { html: page, files: () => [...have] };
}

const urlOf = (base, rel) => base + rel.split('/').map(encodeURIComponent).join('/');

export async function warmPreview({ listUrl, fileBase, timeout = 6000, skip = () => false }) {
  let files = [];
  try { files = (await (await fetch(listUrl)).json()).files || []; } catch { return; }
  const images = files.filter((f) => IMAGE.test(f.path) && !skip(f.path)), fonts = files.filter((f) => FONT.test(f.path));
  const visual = pool([...fonts, ...images], 6, async (f) => {
    const url = urlOf(fileBase, f.path);
    if (FONT.test(f.path)) { await fetch(url); return; }
    const img = new Image(); img.decoding = 'async'; img.src = url;
    await img.decode();
  });
  await Promise.race([visual, new Promise((r) => setTimeout(r, timeout))]);
  try { await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]); } catch { /* no font API */ }
}
