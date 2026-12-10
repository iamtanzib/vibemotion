const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pull } = require('../updater');

test('pull fast-forwards a clean copy and refuses to overwrite local edits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-update-'));
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  git(dir, 'init', '--bare', '-b', 'main', 'remote.git');
  git(dir, 'clone', 'remote.git', 'mac'); git(dir, 'clone', 'remote.git', 'win');
  const mac = path.join(dir, 'mac'), win = path.join(dir, 'win');
  fs.writeFileSync(path.join(mac, 'a.js'), '1'); git(mac, 'add', '.'); git(mac, 'commit', '-m', 'one'); git(mac, 'push', '-u', 'origin', 'main');
  git(win, 'pull');
  assert.equal(pull(win).updated, false);
  fs.writeFileSync(path.join(mac, 'a.js'), '2'); git(mac, 'commit', '-am', 'two'); git(mac, 'push');
  fs.writeFileSync(path.join(win, 'a.js'), 'local');
  assert.match(pull(win).message, /uncommitted/);
  git(win, 'checkout', 'a.js');
  assert.equal(pull(win).updated, true);
  assert.equal(fs.readFileSync(path.join(win, 'a.js'), 'utf8'), '2');
  fs.rmSync(dir, { recursive: true, force: true });
});
