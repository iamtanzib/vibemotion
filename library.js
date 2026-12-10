// Project membership lives separately from version folders to preserve existing reviews and links.
const fs = require('fs').promises;
const path = require('path');
const { randomUUID } = require('crypto');

const validId = (id) => typeof id === 'string' && /^[a-z0-9-]{6,64}$/i.test(id);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

async function writeJson(file, value) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    await fs.rename(tmp, file);
  } finally { await fs.rm(tmp, { force: true }); }
}

function createLibrary(directory) {
  const indexFile = path.join(directory, 'library.json');
  let pending = Promise.resolve();
  function exclusive(action) {
    const next = pending.then(action);
    pending = next.catch(() => {});
    return next;
  }
  async function read() {
    let index;
    try { index = JSON.parse(await fs.readFile(indexFile, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; index = { schemaVersion: 1, projects: [] }; }
    if (index.schemaVersion !== 1 || !Array.isArray(index.projects)) throw fail('Unsupported project library format.', 500);
    const versions = new Map();
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || !validId(entry.name)) continue;
      try {
        const meta = JSON.parse(await fs.readFile(path.join(directory, entry.name, 'project.json'), 'utf8'));
        if (meta.id === entry.name && meta.video) versions.set(meta.id, meta);
      } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    const assigned = new Set();
    const projects = index.projects.map((project) => {
      if (!validId(project.id) || !Array.isArray(project.versionIds)) throw fail('Invalid project library.', 500);
      const versionIds = project.versionIds.filter((id) => versions.has(id));
      for (const id of versionIds) {
        if (assigned.has(id)) throw fail('A version belongs to multiple projects.', 500);
        assigned.add(id);
      }
      return { ...project, versionIds };
    }).filter((project) => project.versionIds.length);
    for (const [id, meta] of versions) {
      if (!assigned.has(id)) projects.push({ id, name: meta.name, createdAt: meta.createdAt, versionIds: [id] });
    }
    return { projects, versions };
  }
  const save = (library) => writeJson(indexFile, { schemaVersion: 1, projects: library.projects });
  function groupFor(library, id) {
    const project = library.projects.find((p) => p.id === id || p.versionIds.includes(id));
    if (!project) throw fail('Project not found.', 404);
    return project;
  }
  function detail(library, id) {
    const project = groupFor(library, id);
    const meta = library.versions.get(id) || library.versions.get(project.versionIds.at(-1));
    return {
      ...meta, projectId: project.id, projectName: project.name,
      versionNumber: project.versionIds.indexOf(meta.id) + 1,
      versions: project.versionIds.map((versionId, i) => {
        const version = library.versions.get(versionId);
        return { id: versionId, number: i + 1, name: version.name, createdAt: version.createdAt,
          source: version.source ? { engine: version.source.engine } : null, status: version.status, comments: (version.comments || []).length };
      }),
    };
  }
  function summary(library, project) {
    const members = project.versionIds.map((id) => library.versions.get(id));
    const latest = members.at(-1);
    return { id: project.id, name: project.name, createdAt: project.createdAt,
      updatedAt: Math.max(...members.map((m) => m.updatedAt || m.createdAt)),
      latestVersionId: latest.id, mediaId: latest.id, versionCount: members.length,
      status: members.some((m) => m.status === 'processing') ? 'processing' : latest.status,
      thumb: latest.thumb, video: latest.video, source: latest.source ? { engine: latest.source.engine } : null,
      comments: members.reduce((n, m) => n + (m.comments || []).length, 0) };
  }
  return { exclusive, read, save, groupFor, detail, summary };
}

module.exports = { createLibrary, writeJson, fail };
