#!/usr/bin/env node
// Local stdio MCP bridge. Claude owns the conversation; this server exposes project tools.
const readline = require('readline');
const fs = require('fs');
const path = require('path');
const { phoneAddress } = require('./phone-link');
let base = process.argv.includes('--url') ? process.argv[process.argv.indexOf('--url') + 1] : (process.env.VIBEMOTION_URL || 'http://localhost:4747');
for (const file of ['runtime-cache/server.json', '.server.json']) try { const current = JSON.parse(fs.readFileSync(path.join(process.env.VIBEMOTION_DATA_DIR || __dirname, file), 'utf8')); if (current.url) base = current.url; } catch {}
const address = new URL(base);
if (!['localhost', '127.0.0.1'].includes(address.hostname) || address.protocol !== 'http:') throw new Error('VibeMotion MCP must use a local app URL.');
const place = { client: { type: 'string', description: 'Client folder, e.g. "Diksha".' }, project: { type: 'string', description: 'Project or episode folder, e.g. "James Episode".' }, section: { type: 'string', description: 'Section folder: usually "Intro" or "Clips".' } };
const status = { enum: ['', 'in-progress', 'in-review', 'approved', 'delivered'] };
const tools = [
  { name: 'vibemotion_library', description: 'See how the library is organized: client > project > section folders and the videos in them, with project IDs, version counts and status. Call this before registering or organizing, and reuse the existing folder names.', inputSchema: { type: 'object', properties: { client: { type: 'string', description: 'Only this client.' }, project: { type: 'string', description: 'Only this project.' } } } },
  { name: 'vibemotion_organize', description: 'Move, rename or set the status of one video, or stack it as new versions of another video. Folders that do not exist are created. Nothing is deleted. Omitted fields stay as they are.', inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, ...place, name: { type: 'string', description: 'New video name.' }, status, stackOnto: { type: 'string', description: 'Project ID that receives all versions of this video, after its own.' }, createNew: { type: 'boolean', description: 'Confirm a new folder whose name is close to an existing one.' } }, required: ['projectId'] } },
  { name: 'vibemotion_folder', description: 'Create or rename a client, project or section folder. To rename, pass the current location and newName, which renames its last level.', inputSchema: { type: 'object', properties: { ...place, newName: { type: 'string' }, createNew: { type: 'boolean' } }, required: ['client'] } },
  { name: 'vibemotion_plan_library', description: 'Before the first setup only: save a sorting proposal the user reviews and edits in VibeMotion. Nothing moves until they confirm. Items with the same location and name become versions of one video.', inputSchema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { projectId: { type: 'string' }, ...place, name: { type: 'string' } }, required: ['projectId', 'name'] } } }, required: ['items'] } },
  { name: 'vibemotion_projects', description: 'List local motion graphics projects and their versions.', inputSchema: { type: 'object', properties: {} } },
  { name: 'vibemotion_register_project', description: 'Register a new Remotion or HyperFrames source folder and open it for live review, without rendering. Call after creating a video project, with its client, project and section so it lands in the right folder.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, ...place, createNew: { type: 'boolean', description: 'Confirm a new folder whose name is close to an existing one.' }, name: { type: 'string' }, compositionId: { type: 'string' }, engine: { enum: ['auto', 'remotion', 'hyperframes'] } }, required: ['path'] } },
  { name: 'vibemotion_checkpoint', description: 'Update the live preview after changing a linked project. No video render. Without a name, the save belongs to the version being worked on; a new version starts by itself after the user leaves notes or renders. Pass a short name only when the user asks for a separate version. Returns previewUrl for this computer, and phoneUrl when the app can be opened on a phone: share both.', inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, name: { type: 'string' } }, required: ['projectId'] } },
  { name: 'vibemotion_context', description: 'Get compact frame/range revision notes, KEEP notes, and relevant source file locations. Read this instead of asking the user to export a full video.', inputSchema: { type: 'object', properties: { versionId: { type: 'string' } }, required: ['versionId'] } },
  { name: 'vibemotion_source_file', description: 'Read one text source file from an immutable version. Request only the files needed for a revision.', inputSchema: { type: 'object', properties: { versionId: { type: 'string' }, path: { type: 'string' } }, required: ['versionId', 'path'] } },
  { name: 'vibemotion_apply_edits', description: 'Apply exact text replacements to source code in a new managed version, validate it, and update the live preview. Never renders a video.', inputSchema: { type: 'object', properties: { versionId: { type: 'string' }, edits: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' } }, required: ['path', 'oldText', 'newText'] } }, name: { type: 'string' } }, required: ['versionId', 'edits'] } },
  { name: 'vibemotion_revision_jobs', description: 'Inspect posted revisions and local agent status. Automatic edits run in the local Claude Code helper.', inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] } },
];
async function api(route, method = 'GET', body) {
  const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json(); if (!response.ok) throw new Error(data.error || 'VibeMotion request failed.');
  if (data.id && data.versions) {
    data.previewUrl = base + '/#/p/' + data.id;
    const phone = await phoneAddress(address.port); if (phone) data.phoneUrl = phone + '/#/p/' + data.id;
  }
  return data;
}
const placeOf = (a) => [a.client, a.project, a.section].map((s) => (typeof s === 'string' ? s.trim() : ''));
const words = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "James" next to an existing "James Episode" is almost always the same folder.
async function checkNames(place, createNew) {
  const { folders, organized } = await api('/api/library');
  if (!organized || createNew) return;
  for (let depth = 0; depth < 3 && place[depth]; depth++) {
    const siblings = folders.filter((f) => f.length === depth + 1 && f.slice(0, depth).every((s, i) => words(s) === words(place[i])));
    if (siblings.some((f) => words(f[depth]) === words(place[depth]))) continue;
    const close = siblings.find((f) => { const a = ` ${words(f[depth])} `, b = ` ${words(place[depth])} `; return a.includes(b) || b.includes(a); });
    if (close) throw new Error(`"${place[depth]}" does not exist, but "${close[depth]}" does. Use that name, or pass createNew: true for a separate folder.`);
    return;
  }
}
async function call(name, args) {
  if (name === 'vibemotion_library') {
    const [{ organized, root, folders }, projects] = await Promise.all([api('/api/library'), api('/api/projects')]);
    const match = (p) => (!args.client || words(p[0] || '') === words(args.client)) && (!args.project || words(p[1] || '') === words(args.project));
    return { organized, root, ...(organized ? {} : { note: 'Not organized yet. The user sets it up in VibeMotion; vibemotion_plan_library can propose the sorting.' }), folders: folders.filter(match).map((f) => f.join(' > ')),
      videos: projects.filter((p) => match(p.place)).map((p) => ({ projectId: p.id, name: p.name, location: p.place.join(' > ') || 'Inbox', versions: p.versionCount, latestVersionId: p.latestVersionId, status: p.stage, notes: p.comments, engine: p.source?.engine || 'video file', updated: new Date(p.updatedAt).toISOString() })) };
  }
  if (name === 'vibemotion_plan_library') return api('/api/library/plan', 'PUT', { items: (args.items || []).map((i) => ({ id: i.projectId, name: i.name, place: placeOf(i) })) });
  if (name === 'vibemotion_folder') {
    const place = placeOf(args); while (place.length && !place.at(-1)) place.pop();
    if (args.newName) return api('/api/library/folders/move', 'POST', { from: place, to: [...place.slice(0, -1), args.newName] });
    await checkNames(place, args.createNew);
    return api('/api/library/folders', 'POST', { place });
  }
  if (name === 'vibemotion_register_project' && (args.client || args.project || args.section)) { args = { ...args, place: placeOf(args) }; await checkNames(args.place, args.createNew); }
  if (name === 'vibemotion_projects') return api('/api/projects');
  if (name === 'vibemotion_register_project') return api('/api/source-projects', 'POST', args);
  const id = args.projectId || args.versionId;
  if (typeof id !== 'string' || !/^[\w-]{6,64}$/.test(id)) throw new Error('Invalid project/version ID.');
  if (name === 'vibemotion_organize') {
    if (args.stackOnto) {
      if (!/^[\w-]{6,64}$/.test(args.stackOnto)) throw new Error('Invalid project ID.');
      return api(`/api/projects/${args.stackOnto}/versions/import`, 'POST', { projectIds: [id], order: 'append' });
    }
    const change = {};
    if (args.client !== undefined || args.project !== undefined || args.section !== undefined) {
      const now = (await api(`/api/projects/${id}`)).place;
      // Changing the client or project without naming the levels below it keeps only what was named.
      change.place = args.client !== undefined ? placeOf(args) : [now[0], args.project ?? now[1], args.project !== undefined ? args.section : args.section ?? now[2]].map((s) => s || '');
      await checkNames(change.place, args.createNew);
    }
    if (args.name !== undefined) change.name = args.name;
    if (args.status !== undefined) change.stage = args.status;
    if (!Object.keys(change).length) throw new Error('Say what to change: a location, name, status or stackOnto.');
    return api(`/api/projects/${id}/organize`, 'POST', change);
  }
  if (name === 'vibemotion_checkpoint') return api(`/api/projects/${id}/checkpoint`, 'POST', { name: args.name });
  if (name === 'vibemotion_context') return api(`/api/projects/${id}/context`);
  if (name === 'vibemotion_source_file') return api(`/api/projects/${id}/source-file?path=${encodeURIComponent(args.path)}`);
  if (name === 'vibemotion_apply_edits') return api(`/api/projects/${id}/source-edits`, 'POST', args);
  if (name === 'vibemotion_revision_jobs') return api(`/api/projects/${id}/revisions`);
  throw new Error('Unknown tool.');
}
async function handle(message) {
  if (message.id === undefined) return;
  let result;
  try {
    if (message.method === 'initialize') result = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'vibemotion', version: '0.3.0' }, instructions: 'When creating a new Remotion or HyperFrames video, call vibemotion_library, then register its source folder once with vibemotion_register_project, giving the client, project and section (reuse existing folder names; ask the user if the client is unclear). Use vibemotion_organize to sort, rename or stack videos. After code changes, checkpoint the project (without a name, unless the user asks for a separate version) and share its previewUrl, plus its phoneUrl when there is one (the user may be reading on a phone, where a localhost link does not open). Read compact revision context and targeted source files for edits. Do not render unless the user explicitly finalizes in VibeMotion.' };
    else if (message.method === 'ping') result = {};
    else if (message.method === 'tools/list') result = { tools };
    else if (message.method === 'tools/call') {
      try { result = { content: [{ type: 'text', text: JSON.stringify(await call(message.params.name, message.params.arguments || {})) }] }; }
      catch (e) { result = { isError: true, content: [{ type: 'text', text: e.message }] }; }
    } else { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } }) + '\n'); return; }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\n');
  } catch (e) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: e.message } }) + '\n'); }
}
const input = readline.createInterface({ input: process.stdin });
input.on('line', (line) => { try { handle(JSON.parse(line)); } catch { process.stderr.write('Invalid MCP message.\n'); } });
