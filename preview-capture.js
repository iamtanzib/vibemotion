const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

// Capture only requested visual frames, never an MP4 or a full frame sequence.
async function captureRevisionFrames({ baseUrl, version, notes, directory }) {
  const selected = notes.filter((n) => n.shapes?.length || ['Layout', 'Color', 'Text'].includes(n.tag)).slice(0, 2);
  if (!selected.length || !baseUrl) return [];
  const candidates = [process.env.VIBEMOTION_CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe')].filter(Boolean);
  const executablePath = candidates.find((file) => fs.existsSync(file));
  if (!executablePath) return [];
  const browser = await require('puppeteer-core').launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage(), channel = randomUUID();
    const scale = Math.min(1, 768 / Math.max(version.video.width, version.video.height));
    await page.setViewport({ width: Math.round(version.video.width * scale), height: Math.round(version.video.height * scale) });
    await page.evaluateOnNewDocument((key) => {
      window.addEventListener('message', (e) => {
        if (e.data?.channel !== key) return;
        if (e.data.type === 'vm:ready') { window.__vmReady = true; window.postMessage({ channel: key, command: 'muted', value: true }, location.origin); }
        if (e.data.type === 'vm:seeked') window.__vmSeeked = true;
      });
    }, channel);
    await page.goto(`${baseUrl}/capture/${version.id}/?channel=${channel}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__vmReady, { timeout: 30000 });
    const captures = [];
    for (let i = 0; i < selected.length; i++) {
      const note = selected[i];
      await page.evaluate((key, time) => { window.__vmSeeked = false; window.postMessage({ channel: key, command: 'seek', value: time }, location.origin); }, channel, note.frame / version.video.fps);
      await page.waitForFunction(() => window.__vmSeeked, { timeout: 10000 });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.evaluate(async (shapes) => {
        document.querySelector('#revision-marks')?.remove();
        if (!shapes?.length) return;
        const { drawShapes } = await import('/draw.js');
        const canvas = document.createElement('canvas'); canvas.id = 'revision-marks'; canvas.width = innerWidth; canvas.height = innerHeight;
        canvas.style.cssText = 'position:fixed;inset:0;z-index:100;pointer-events:none'; document.body.appendChild(canvas);
        drawShapes(canvas.getContext('2d'), shapes, innerWidth, innerHeight);
      }, note.shapes);
      const file = path.join(directory, `frame-${i + 1}.jpg`);
      await page.screenshot({ path: file, type: 'jpeg', quality: 75 });
      captures.push({ noteId: note.id, frame: note.frame, file });
    }
    return captures;
  } finally { await browser.close(); }
}


// Single frames of a source version for review exports: one headless page per version, reused across an export and
// closed after a minute idle. Returns JPEG bytes of the composition at that frame (no marks; the app draws those).
function createFrameGrabber({ getBaseUrl, idleMs = 60000 }) {
  let session = null, queue = Promise.resolve(), idle;
  const close = async () => { const s = session; session = null; if (s) await s.browser.close().catch(() => {}); };
  async function open(version) {
    if (session?.versionId === version.id) return session;
    await close();
    const candidates = [process.env.VIBEMOTION_CHROME_PATH,
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe')].filter(Boolean);
    const executablePath = candidates.find((file) => fs.existsSync(file));
    if (!executablePath) throw Object.assign(new Error('Install Google Chrome to include frame images in exports.'), { status: 409 });
    const browser = await require('puppeteer-core').launch({ executablePath, headless: true });
    try {
      const page = await browser.newPage(), channel = randomUUID();
      const scale = Math.min(1, 1280 / Math.max(version.video.width || 1920, version.video.height || 1080));
      await page.setViewport({ width: Math.round((version.video.width || 1920) * scale), height: Math.round((version.video.height || 1080) * scale) });
      await page.evaluateOnNewDocument((key) => {
        window.addEventListener('message', (e) => {
          if (e.data?.channel !== key) return;
          if (e.data.type === 'vm:ready') { window.__vmReady = true; window.postMessage({ channel: key, command: 'muted', value: true }, location.origin); }
          if (e.data.type === 'vm:seeked') window.__vmSeeked = e.data.requestId;
        });
      }, channel);
      await page.goto(`${getBaseUrl()}/capture/${version.id}/?channel=${channel}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => window.__vmReady, { timeout: 45000 });
      session = { browser, page, channel, versionId: version.id, request: 0 };
      return session;
    } catch (e) { await browser.close().catch(() => {}); throw e; }
  }
  function grab(version, frame) {
    const job = queue.then(async () => {
      clearTimeout(idle);
      const s = await open(version), requestId = ++s.request;
      await s.page.evaluate((key, time, id) => { window.postMessage({ channel: key, command: 'seek', value: time, requestId: id }, location.origin); }, s.channel, frame / (version.video.fps || 30), requestId);
      await s.page.waitForFunction((id) => window.__vmSeeked === id, { timeout: 15000 }, requestId);
      await s.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return s.page.screenshot({ type: 'jpeg', quality: 85 });
    });
    queue = job.catch(() => close()).finally(() => { clearTimeout(idle); idle = setTimeout(close, idleMs); idle.unref?.(); });
    return job;
  }
  return { grab, close };
}
module.exports = { captureRevisionFrames, createFrameGrabber };
