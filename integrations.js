const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { writeJson, fail } = require('./library');

async function installIntegration(kind, { appDir, baseUrl, binary }) {
  if (!['desktop', 'code'].includes(kind)) throw fail('Unknown integration.');
  if (kind === 'desktop') {
    const folder = process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Application Support/Claude') : process.platform === 'win32' ? path.join(process.env.APPDATA || os.homedir(), 'Claude') : path.join(os.homedir(), '.config/Claude');
    const file = path.join(folder, 'claude_desktop_config.json');
    await fsp.mkdir(folder, { recursive: true });
    let config = {};
    try { config = JSON.parse(await fsp.readFile(file, 'utf8')); await fsp.copyFile(file, file + '.vibemotion-backup-' + Date.now()); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    config.mcpServers = { ...config.mcpServers, vibemotion: { command: process.execPath, args: [path.join(appDir, 'mcp.js'), '--url', baseUrl] } };
    await writeJson(file, config); await fsp.chmod(file, 0o600);
    return { message: 'Desktop MCP configured. Restart Claude Desktop to load the VibeMotion tools. Existing settings were preserved and backed up.' };
  }
  await new Promise((resolve, reject) => {
    const child = spawn(binary, ['mcp', 'add', '--scope', 'user', 'vibemotion', '--', process.execPath, path.join(appDir, 'mcp.js'), '--url', baseUrl], { windowsHide: true });
    let err = ''; child.stdout.on('data', () => {}); child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject); child.on('close', (code) => code === 0 || /already exists/i.test(err) ? resolve() : reject(new Error(err || 'MCP setup failed.')));
  });
  const folder = path.join(os.homedir(), '.claude'), file = path.join(folder, 'CLAUDE.md'); await fsp.mkdir(folder, { recursive: true });
  let original = ''; try { original = await fsp.readFile(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const begin = '<!-- vibemotion:begin -->', end = '<!-- vibemotion:end -->';
  const rule = `${begin}\n## Motion graphics review in VibeMotion\nFor new Remotion or HyperFrames videos, call vibemotion_library to see the client folders, then vibemotion_register_project with the matching client, project and section once the source project exists. After code changes call vibemotion_checkpoint without a name; pass a name only when the user asks for a separate version. Share the returned previewUrl, and phoneUrl when there is one. Use vibemotion_context and vibemotion_source_file to read targeted frame/range revisions; preserve KEEP notes and unrelated scenes. Preview directly from code. Never render/encode unless the user explicitly asks to finalize/render. VibeMotion's local helper handles automatically posted revisions.\n${end}`;
  const updated = original.includes(begin) && original.includes(end) ? original.slice(0, original.indexOf(begin)) + rule + original.slice(original.indexOf(end) + end.length) : original + '\n\n' + rule + '\n';
  if (original) await fsp.copyFile(file, file + '.vibemotion-backup-' + Date.now());
  await fsp.writeFile(file, updated, { mode: 0o600 });
  return { message: 'Claude Code MCP and a motion-project registration rule are enabled. Start a new Claude Code session to load them.' };
}
module.exports = { installIntegration };
