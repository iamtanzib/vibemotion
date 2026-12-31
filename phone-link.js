// The address a phone uses to open this app: the name Tailscale serves it under, when it does.
const { promisify } = require('util');
const run = promisify(require('child_process').execFile);
const CLI = ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale', 'C:\\Program Files\\Tailscale\\tailscale.exe'];

function servedAt(status, port) {
  for (const [host, site] of Object.entries(status.Web || {})) {
    const proxy = site.Handlers?.['/']?.Proxy;
    if (!proxy || !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(proxy) || new URL(proxy).port !== String(port)) continue;
    const https = status.TCP?.[host.split(':').pop()]?.HTTPS;
    return new URL(`${https ? 'https' : 'http'}://${host}`).origin; // drops :443
  }
  return null;
}
async function phoneAddress(port) {
  for (const bin of CLI) {
    try { return servedAt(JSON.parse((await run(bin, ['serve', 'status', '--json'], { timeout: 3000, env: { ...process.env, TAILSCALE_BE_CLI: '1' } })).stdout), port); } catch { /* not installed here, or not running */ }
  }
  return null;
}
module.exports = { servedAt, phoneAddress };
