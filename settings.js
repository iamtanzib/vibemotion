const fs = require('fs').promises;
const path = require('path');
const { writeJson, fail } = require('./library');

function createSettings(dataDir) {
  const file = path.join(dataDir, 'local-settings.json');
  async function stored() {
    try { return JSON.parse(await fs.readFile(file, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; return {}; }
  }
  async function read() {
    const saved = await stored();
    return { provider: 'groq', model: 'sonnet', autoRevise: true, ...saved,
      groqKey: process.env.GROQ_API_KEY || saved.groqKey || '', openaiKey: process.env.OPENAI_API_KEY || saved.openaiKey || '' };
  }
  async function publicState() {
    const s = await read();
    return { provider: s.provider, model: s.model, autoRevise: s.autoRevise, groqConfigured: !!s.groqKey, openaiConfigured: !!s.openaiKey };
  }
  async function save(input) {
    const old = await stored();
    if (input.provider && !['groq', 'openai'].includes(input.provider)) throw fail('Choose Groq or OpenAI.');
    if (input.model && !['sonnet', 'opus', 'haiku'].includes(input.model)) throw fail('Choose a supported Claude model.');
    for (const key of ['groqKey', 'openaiKey']) if (input[key] !== undefined && typeof input[key] !== 'string') throw fail('API keys must be text.');
    const next = { ...old };
    for (const key of ['provider', 'model', 'groqKey', 'openaiKey']) if (input[key] !== undefined) next[key] = input[key].trim();
    if (input.autoRevise !== undefined) next.autoRevise = !!input.autoRevise;
    await writeJson(file, next); await fs.chmod(file, 0o600);
    return publicState();
  }
  async function locations() {
    const s = await stored();
    return { libraryDir: s.libraryDir || '', rendersDir: s.rendersDir || '', cacheDir: s.cacheDir || '' };
  }
  async function saveLocations({ libraryDir, rendersDir, cacheDir }) {
    await writeJson(file, { ...await stored(), libraryDir, rendersDir, cacheDir }); await fs.chmod(file, 0o600);
  }
  async function transcribe(buffer, contentType, requestedProvider) {
    const s = await read(), provider = requestedProvider || s.provider;
    if (!['groq', 'openai'].includes(provider)) throw fail('Unknown transcription provider.');
    const key = provider === 'groq' ? s.groqKey : s.openaiKey;
    if (!key) throw fail(`Add your ${provider === 'groq' ? 'Groq' : 'OpenAI'} API key in Connections first.`, 409);
    if (!buffer.length || buffer.length > 25 * 1024 * 1024) throw fail('Record between 1 byte and 25 MB of audio.');
    const type = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav'].find((t) => contentType.startsWith(t));
    if (!type) throw fail('Unsupported audio recording format.');
    const form = new FormData();
    form.set('file', new Blob([buffer], { type }), 'dictation.' + ({ 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/ogg': 'ogg' }[type] || 'webm'));
    form.set('model', provider === 'groq' ? 'whisper-large-v3-turbo' : 'gpt-transcribe');
    const result = await fetch(provider === 'groq' ? 'https://api.groq.com/openai/v1/audio/transcriptions' : 'https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(90000),
    });
    const body = await result.json();
    if (!result.ok) throw fail(body.error?.message || 'Transcription failed.', result.status === 429 ? 429 : 502);
    return { text: body.text || '', provider };
  }
  return { read, save, publicState, transcribe, locations, saveLocations };
}
module.exports = { createSettings };
