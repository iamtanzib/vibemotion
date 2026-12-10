// Smart render settings: how hard a final render may push this computer right now (ported from Cutroom's engine/src/load.js).
// Read when a render starts, because Remotion and HyperFrames fix their browser count for the whole render: the cores
// other apps are not using, the memory free to take, macOS memory pressure and any thermal speed limit.
// An idle Mac gets nearly every core; a busy, low-memory or hot one gets fewer, so the render does not stall the machine.
// Quality is never reduced: only parallelism changes.   node render-budget.js   prints the current budget.
const os = require('os');
const { execFileSync } = require('child_process');

const TAB_BYTES = 450e6; // one headless Chrome tab rendering a 1080p composition, with headroom

const run = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', timeout: 2000 }); } catch { return ''; } };

// Memory macOS can hand out without swapping: free + inactive + speculative + purgeable pages.
function freeBytes(vmStat = process.platform === 'darwin' ? run('/usr/bin/vm_stat', []) : '') {
  const page = +(vmStat.match(/page size of (\d+)/) || [])[1] || 16384;
  const n = (k) => +(vmStat.match(new RegExp(`Pages ${k}:\\s+(\\d+)`)) || [])[1] || 0;
  const pages = n('free') + n('inactive') + n('speculative') + n('purgeable');
  return pages ? pages * page : os.freemem();
}

// Pure: the readings in, the budget out (tested in tests/render-budget.test.js).
function budget({ cores, load1, free, pressure = 1, speed = 100, pixels = 1920 * 1080 }) {
  const why = [];
  let n = Math.floor(cores - load1 - 1); // one core stays free for the app and the encoder
  why.push(`${Math.max(0, cores - load1).toFixed(1)} of ${cores} cores free`);
  // Larger frames need more memory per browser tab (4K is ~4x a 1080p tab).
  const tab = TAB_BYTES * Math.max(1, pixels / (1920 * 1080));
  const byMem = Math.floor(free / tab);
  if (byMem < n) { n = byMem; why.push(`${(free / 1e9).toFixed(1)} GB memory free`); }
  if (pressure >= 4) { n = Math.min(n, 2); why.push('memory pressure critical'); }
  else if (pressure >= 2) { n = Math.ceil(n / 2); why.push('memory pressure high'); }
  if (speed < 100) { n = Math.floor((n * speed) / 100); why.push(`Mac is hot (CPU limited to ${speed}%)`); }
  n = Math.max(2, Math.min(Math.max(2, cores - 1), n));
  return { concurrency: n, workers: Math.max(1, Math.min(8, n)), reason: why.join(', '), cores, load1: +load1.toFixed(2), freeGB: +(free / 1e9).toFixed(1), pressure, speed };
}

function readings() {
  const mac = process.platform === 'darwin';
  const pressure = mac ? +run('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']).trim() || 1 : 1; // 1 normal, 2 warn, 4 critical
  const speed = mac ? +(run('/usr/bin/pmset', ['-g', 'therm']).match(/CPU_Speed_Limit\s*=\s*(\d+)/) || [])[1] || 100 : 100;
  return { cores: os.cpus().length, load1: os.loadavg()[0], free: freeBytes(), pressure, speed };
}

const renderBudget = ({ width, height } = {}) => budget({ ...readings(), pixels: width && height ? width * height : undefined });

module.exports = { renderBudget, budget, freeBytes, readings };

if (require.main === module) console.log(JSON.stringify(renderBudget(), null, 2));
