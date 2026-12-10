const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const { fail } = require('./library');

const SKIP = new Set(['node_modules', 'public', 'assets', 'dist', 'out', 'build', 'renders', 'runtime-cache', 'source-objects']);
const ENTRIES = ['src/index.ts', 'src/index.tsx', 'src/index.js', 'src/index.jsx'];

async function readSmall(file) {
  try { if ((await fs.stat(file)).size <= 1024 * 1024) return await fs.readFile(file, 'utf8'); } catch { /* optional project metadata */ }
  return '';
}

async function discoverProjects(input, { maxDepth = 5, maxDirectories = 2000, maxProjects = 100 } = {}) {
  if (typeof input !== 'string' || !input.trim()) throw fail('Choose a folder first.');
  let requested = input.trim().replace(/^(['"])(.*)\1$/, '$2');
  if (requested === '~' || requested.startsWith('~/')) requested = path.join(os.homedir(), requested.slice(1));
  if (!path.isAbsolute(requested)) throw fail('Use Browse to choose a folder on this computer.');
  let folder = await fs.realpath(requested).catch(() => { throw fail('That folder could not be found. Choose it with Browse.', 404); });
  if ((await fs.stat(folder)).isFile()) folder = path.dirname(folder);
  const projects = []; let directories = 0, truncated = false, unreadable = 0;
  async function visit(dir, depth) {
    if (++directories > maxDirectories || projects.length >= maxProjects) { truncated = true; return; }
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { unreadable++; return; }
    const names = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
    let pkg = {};
    if (names.has('package.json')) { try { pkg = JSON.parse(await readSmall(path.join(dir, 'package.json'))); } catch { /* scan other project markers */ } }
    const dependencies = { ...pkg.dependencies, ...pkg.devDependencies };
    const remotion = ['remotion.config.ts', 'remotion.config.js', 'remotion.config.mjs'].some((name) => names.has(name)) || !!dependencies.remotion;
    if (remotion) {
      let entry;
      for (const name of ENTRIES) { try { if ((await fs.stat(path.join(dir, name))).isFile()) { entry = name; break; } } catch { /* try another supported entry */ } }
      if (entry) {
        const root = (await readSmall(path.join(dir, 'src/Root.tsx'))) || (await readSmall(path.join(dir, 'src/Root.jsx')));
        const compositions = [...new Set([...root.matchAll(/<Composition\b[^>]*?\bid\s*=\s*["']([^"']+)["']/g)].map((match) => match[1]))];
        projects.push({ path: dir, name: path.basename(dir), relativePath: path.relative(folder, dir) || '.', engine: 'remotion', compositionId: compositions[0] || '', compositions });
        return;
      }
    }
    if (names.has('index.html')) {
      const html = await readSmall(path.join(dir, 'index.html'));
      if (/data-composition-id\s*=|__timelines\b|hyperframes/i.test(html) || Object.keys(dependencies).some((name) => /hyperframes/i.test(name))) {
        projects.push({ path: dir, name: path.basename(dir), relativePath: path.relative(folder, dir) || '.', engine: 'hyperframes', compositionId: '', compositions: [] });
        return;
      }
    }
    const children = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIP.has(entry.name)).sort((a, b) => a.name.localeCompare(b.name));
    if (depth >= maxDepth) { if (children.length) truncated = true; return; }
    for (const child of children) {
      if (directories >= maxDirectories || projects.length >= maxProjects) { truncated = true; break; }
      await visit(path.join(dir, child.name), depth + 1);
    }
  }
  await visit(folder, 0);
  return { folder, projects, truncated, unreadable };
}

module.exports = { discoverProjects };
