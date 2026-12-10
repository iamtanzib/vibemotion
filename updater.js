// Keeps every copy of VibeMotion (Mac and Windows) on the latest GitHub version.
// `node updater.js` pulls once (the launchers run it before starting the server);
// the server calls startAutoUpdate() to keep checking while it runs.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const RESTART_CODE = 75; // launchers restart the server when it exits with this code
function pull(root = ROOT) {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (process.env.VIBEMOTION_AUTO_UPDATE === '0') return { updated: false, message: 'Auto-update is off.' };
  if (git('rev-parse', '--abbrev-ref', '@{u}').status !== 0) return { updated: false, message: 'No GitHub copy linked; skipping update.' };
  if (git('fetch', '--quiet').status !== 0) return { updated: false, message: 'Offline; skipping update.' };
  const behind = Number(git('rev-list', '--count', 'HEAD..@{u}').stdout.trim());
  if (!behind) return { updated: false, message: 'Already up to date.' };
  // Never overwrite local code edits: they must be committed (and pushed) first.
  if (git('status', '--porcelain', '--untracked-files=no').stdout.trim()) return { updated: false, message: 'Update available, but this copy has uncommitted code changes. Commit or discard them to update.' };
  const result = git('pull', '--ff-only', '--quiet');
  if (result.status !== 0) return { updated: false, message: 'Update available, but this copy has its own commits. Push or reset them to update. ' + result.stderr.trim() };
  return { updated: true, message: `Updated to ${git('rev-parse', '--short', 'HEAD').stdout.trim()} (${behind} new change${behind > 1 ? 's' : ''}).` };
}

// Reinstall dependencies only when package-lock.json changed since the last install.
function installIfNeeded() {
  const lock = path.join(ROOT, 'package-lock.json'), stamp = path.join(ROOT, 'node_modules', '.vibemotion-lock-hash');
  if (!fs.existsSync(lock)) return;
  const hash = crypto.createHash('sha256').update(fs.readFileSync(lock)).digest('hex');
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === hash) return;
  console.log('Installing VibeMotion dependencies...');
  const npm = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (npm.status !== 0) throw new Error('npm ci failed.');
  fs.writeFileSync(stamp, hash);
}

// Checks GitHub every few minutes. After an update, restarts once no job is queued or running.
function startAutoUpdate({ isIdle, intervalMs = 10 * 60 * 1000, log = console.log } = {}) {
  if (process.env.VIBEMOTION_AUTO_UPDATE === '0') return;
  let pending = false;
  const timer = setInterval(async () => {
    try {
      if (!pending) { const r = pull(); if (r.updated) { pending = true; log('  ' + r.message + ' Restarting when idle...'); } }
      if (pending && await isIdle()) { log('  Restarting VibeMotion to apply the update.'); process.exit(RESTART_CODE); }
    } catch (e) { log('  Auto-update: ' + e.message); }
  }, intervalMs);
  timer.unref();
}

module.exports = { pull, installIfNeeded, startAutoUpdate, RESTART_CODE };

if (require.main === module) {
  const r = pull();
  console.log(r.message);
  try { installIfNeeded(); } catch (e) { console.error(e.message); process.exit(1); }
}
