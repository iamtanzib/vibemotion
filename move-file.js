// Moves within a disk instantly. Between disks: copies, checks every size, and only then removes the original.
const fs = require('fs').promises;
const path = require('path');

async function listFiles(root) {
  const files = [];
  async function visit(file) {
    const stat = await fs.lstat(file);
    if (stat.isDirectory()) { for (const name of await fs.readdir(file)) await visit(path.join(file, name)); }
    else files.push({ path: path.relative(root, file), size: stat.size, link: stat.isSymbolicLink() });
  }
  await visit(root);
  return files;
}
async function copyChecked(from, to, skip = () => false) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.cp(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true, verbatimSymlinks: true, filter: (file) => !skip(path.relative(from, file)) });
  for (const file of await listFiles(from)) {
    if (file.link || skip(file.path) || file.path.split(path.sep).some((_, i, all) => skip(all.slice(0, i + 1).join(path.sep)))) continue;
    const copy = await fs.lstat(path.join(to, file.path)).catch(() => null);
    if (copy?.size !== file.size) throw new Error(`The copy of ${file.path || path.basename(from)} is incomplete. The original is untouched.`);
  }
}
async function moveFile(from, to) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try { await fs.rename(from, to); }
  catch (e) {
    if (e.code !== 'EXDEV') throw e;
    await copyChecked(from, to);
    await fs.rm(from, { recursive: true, force: true });
  }
}
module.exports = { moveFile, copyChecked };
