#!/usr/bin/env node
// Local stdio MCP bridge. Claude owns the conversation; this server exposes project tools.
const readline = require('readline');
const fs = require('fs');
const path = require('path');
let base = process.argv.includes('--url') ? process.argv[process.argv.indexOf('--url') + 1] : (process.env.VIBEMOTION_URL || 'http://localhost:4747');
try { const current = JSON.parse(fs.readFileSync(path.join(process.env.VIBEMOTION_DATA_DIR || __dirname, 'runtime-cache', 'server.json'), 'utf8')); if (current.url) base = current.url; } catch {}
const address = new URL(base);
if (!['localhost', '127.0.0.1'].includes(address.hostname) || address.protocol !== 'http:') throw new Error('VibeMotion MCP must use a local app URL.');
const tools = [
  { name: 'vibemotion_projects', description: 'List local motion graphics projects and their versions.', inputSchema: { type: 'object', properties: {} } },
  { name: 'vibemotion_register_project', description: 'Register a new Remotion or HyperFrames source folder and open it for live review, without rendering. Call after creating a video project.', inputSchema: { type: 'object', properties: { path: { type: 'string' }, name: { type: 'string' }, compositionId: { type: 'string' }, engine: { enum: ['auto', 'remotion', 'hyperframes'] } }, required: ['path'] } },
  { name: 'vibemotion_checkpoint', description: 'Save a new immutable source version after changing a linked project. No video render. Returns the live preview URL.', inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, name: { type: 'string' } }, required: ['projectId'] } },
  { name: 'vibemotion_context', description: 'Get compact frame/range revision notes, KEEP notes, and relevant source file locations. Read this instead of asking the user to export a full video.', inputSchema: { type: 'object', properties: { versionId: { type: 'string' } }, required: ['versionId'] } },
  { name: 'vibemotion_source_file', description: 'Read one text source file from an immutable version. Request only the files needed for a revision.', inputSchema: { type: 'object', properties: { versionId: { type: 'string' }, path: { type: 'string' } }, required: ['versionId', 'path'] } },
  { name: 'vibemotion_apply_edits', description: 'Apply exact text replacements to source code in a new managed version, validate it, and update the live preview. Never renders a video.', inputSchema: { type: 'object', properties: { versionId: { type: 'string' }, edits: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' } }, required: ['path', 'oldText', 'newText'] } }, name: { type: 'string' } }, required: ['versionId', 'edits'] } },
  { name: 'vibemotion_revision_jobs', description: 'Inspect posted revisions and local agent status. Automatic edits run in the local Claude Code helper.', inputSchema: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'] } },
];
async function api(route, method = 'GET', body) {
  const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json(); if (!response.ok) throw new Error(data.error || 'VibeMotion request failed.');
  if (data.id && data.versions) data.previewUrl = base + '/#/p/' + data.id;
  return data;
}
async function call(name, args) {
  if (name === 'vibemotion_projects') return api('/api/projects');
  if (name === 'vibemotion_register_project') return api('/api/source-projects', 'POST', args);
  const id = args.projectId || args.versionId;
  if (typeof id !== 'string' || !/^[\w-]{6,64}$/.test(id)) throw new Error('Invalid project/version ID.');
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
    if (message.method === 'initialize') result = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'vibemotion', version: '0.2.0' }, instructions: 'When creating a new Remotion or HyperFrames video, register its source folder once with vibemotion_register_project. After code changes, checkpoint the project and share its live preview URL. Read compact revision context and targeted source files for edits. Do not render unless the user explicitly finalizes in VibeMotion.' };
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
