const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSettings } = require('../settings');

test('dictation providers keep keys private and route audio to the selected provider', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vibemotion-dictation-'));
  const oldGroq = process.env.GROQ_API_KEY, oldOpenai = process.env.OPENAI_API_KEY;
  delete process.env.GROQ_API_KEY; delete process.env.OPENAI_API_KEY;
  const settings = createSettings(dir), originalFetch = global.fetch;
  t.after(async () => { if (oldGroq !== undefined) process.env.GROQ_API_KEY = oldGroq; if (oldOpenai !== undefined) process.env.OPENAI_API_KEY = oldOpenai; global.fetch = originalFetch; await fs.rm(dir, { recursive: true, force: true }); });
  await assert.rejects(settings.transcribe(Buffer.from('AUDIO'), 'audio/webm'), /API key/);
  await settings.save({ groqKey: 'test-groq-key', openaiKey: 'test-openai-key', provider: 'groq' });
  assert.equal((await fs.stat(path.join(dir, 'local-settings.json'))).mode & 0o777, 0o600);
  const state = await settings.publicState(); assert.equal(state.groqConfigured, true); assert.equal(JSON.stringify(state).includes('test-groq-key'), false);
  let calls = 0;
  global.fetch = async (url, options) => {
    calls++;
    assert.equal(options.method, 'POST'); assert.equal(options.body.get('file').size, 5);
    if (url.includes('groq')) { assert.ok(options.headers.Authorization === 'Bearer test-groq-key', 'Groq uses the test key'); assert.equal(options.body.get('model'), 'whisper-large-v3-turbo'); }
    else { assert.ok(options.headers.Authorization === 'Bearer test-openai-key', 'OpenAI uses the test key'); assert.equal(options.body.get('model'), 'gpt-transcribe'); }
    return Response.json({ text: 'Slow down this transition.' });
  };
  assert.equal((await settings.transcribe(Buffer.from('AUDIO'), 'audio/webm')).text, 'Slow down this transition.');
  assert.equal((await settings.transcribe(Buffer.from('AUDIO'), 'audio/mp4', 'openai')).provider, 'openai');
  assert.equal(calls, 2);
  global.fetch = async () => Response.json({ error: { message: 'Free tier limit reached.' } }, { status: 429 });
  await assert.rejects(settings.transcribe(Buffer.from('AUDIO'), 'audio/webm'), (e) => e.status === 429 && /limit/.test(e.message));
  await assert.rejects(settings.save({ provider: 'unknown' }), /Choose Groq or OpenAI/);
});
