export function previewPrompt(folder = '/absolute/path/to/my-video-project') {
  return `Work on the editable Remotion or HyperFrames project in "${folder}". Keep the source code and all assets in that folder, with its dependencies installed.

Use the VibeMotion tools to register this folder with vibemotion_register_project and give me the returned live preview URL. After changes to the local source, save a new version with vibemotion_checkpoint. For revisions to a saved version, read vibemotion_context and the relevant source files, then use vibemotion_apply_edits. Preserve unrelated scenes and KEEP notes.

Preview directly from code. Do not render or encode a video unless I explicitly ask to finalize it. If the VibeMotion tools are unavailable, tell me instead of rendering a substitute.`;
}

function wirePrompt(dialog, toast) {
  const button = dialog.querySelector('[data-copy-prompt]');
  if (!button) return;
  button.onclick = async () => {
    const text = dialog.querySelector('[data-preview-prompt]');
    try { await navigator.clipboard.writeText(text.value); toast('Instructions copied. Paste them into Claude.'); }
    catch { text.focus(); text.select(); toast('Select and copy the instructions.'); }
  };
}

export function openPreviewGuide({ modal, esc, toast }, folder) {
  const m = modal(`<div class="m-head"><div><span class="eyebrow">SOURCE → PREVIEW → REVISION</span><h2>Preview without exporting a video</h2></div></div><div class="m-body connections-body">
    <ol class="guide-steps"><li><strong>Start with the project folder</strong><p>Use the editable Remotion project or HyperFrames folder containing index.html. An MP4 alone cannot update when Claude changes code.</p></li><li><strong>Open it in VibeMotion</strong><p>Choose <b>Open source project</b> on the home screen. Play, scrub, and compare the live composition. Project dependencies must be installed.</p></li><li><strong>Make a revision</strong><p>Post feedback with Claude connected, or let Claude edit the original folder and choose <b>Project actions → Refresh source</b>. Each new version preserves the previous one.</p></li></ol>
    <div class="prompt-heading"><h3>Tell Claude this</h3><button class="btn sm" data-copy-prompt>Copy instructions</button></div><textarea class="preview-prompt" data-preview-prompt readonly aria-label="Instructions for Claude">${esc(previewPrompt(folder))}</textarea><p class="muted">Keep VibeMotion running while using its Claude tools. Only Finalize & Render exports a video.</p></div><div class="m-foot"><button class="btn primary" data-close>Got it</button></div>`);
  m.el.querySelector('[data-close]').onclick = m.close; wirePrompt(m.el, toast);
}

export async function openConnections({ api, esc, modal, toast }) {
  const settings = await api('GET', '/api/settings');
  const m = modal(`<div class="m-head"><div><span class="eyebrow">Settings</span><h2>Dictation and Claude</h2></div></div><div class="m-body connections-body">
    <section class="setup-section"><div class="setup-heading"><span class="step-number">1</span><div><h3>Clear dictation with Whisper</h3><p>Words appear live while you talk. With a key, Whisper replaces them with a cleaner transcript when you stop.</p></div></div>
    <label class="field-label">Provider<select name="provider"><option value="groq" ${settings.provider === 'groq' ? 'selected' : ''}>Groq Whisper (free tier)</option><option value="openai" ${settings.provider === 'openai' ? 'selected' : ''}>OpenAI transcription</option></select></label>
    <label class="field-label">Groq API key<input type="password" name="groqKey" autocomplete="off" placeholder="${settings.groqConfigured ? 'Saved — leave blank to keep' : 'gsk_…'}"></label>
    <label class="field-label">OpenAI API key<input type="password" name="openaiKey" autocomplete="off" placeholder="${settings.openaiConfigured ? 'Saved — leave blank to keep' : 'sk-…'}"></label>
    <p class="muted"><a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Get a Groq key</a> · <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">Get an OpenAI key</a>. Keys stay on this computer. Audio goes only to the provider you pick.</p></section>
    <section class="setup-section"><div class="setup-heading"><span class="step-number">2</span><div><h3>Claude Code tools</h3><p>Optional. Lets Claude register new video projects here and save versions as it works.</p></div></div>
    <div class="c-row"><button class="btn sm" data-desktop>Connect Claude Desktop</button><button class="btn sm" data-code>Connect Claude Code</button></div>
    <p class="connection-notice hidden" data-integration role="status"></p>
    <details class="prompt-details"><summary>What to tell Claude when starting a new video</summary><div class="prompt-heading"><h3>Paste into Claude</h3><button class="btn sm" data-copy-prompt>Copy</button></div><textarea class="preview-prompt" data-preview-prompt readonly aria-label="Instructions for Claude">${esc(previewPrompt())}</textarea></details></section>
    <div class="form-error" role="alert"></div>
    </div><div class="m-foot"><button class="btn ghost" data-close>Cancel</button><div class="spacer"></div><button class="btn primary" data-save>Save</button></div>`);
  const error = (e) => { m.el.querySelector('.form-error').textContent = e.message; };
  m.el.querySelector('[data-close]').onclick = m.close;
  for (const kind of ['desktop', 'code']) m.el.querySelector(`[data-${kind}]`).onclick = async (e) => {
    e.target.disabled = true;
    try { const result = await api('POST', '/api/integrations/install', { kind }); const notice = m.el.querySelector('[data-integration]'); notice.classList.remove('hidden'); notice.classList.add('connected'); notice.textContent = result.message; }
    catch (err) { error(err); }
    finally { e.target.disabled = false; }
  };
  wirePrompt(m.el, toast);
  m.el.querySelector('[data-save]').onclick = async () => {
    try {
      const value = (name) => m.el.querySelector(`[name="${name}"]`).value;
      const next = { provider: value('provider') };
      for (const name of ['groqKey', 'openaiKey']) if (value(name).trim()) next[name] = value(name).trim();
      await api('PUT', '/api/settings', next); toast('Settings saved.'); m.close();
    } catch (e) { error(e); }
  };
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => { if (!m.el.isConnected) { observer.disconnect(); resolve(); } });
    observer.observe(document.body, { childList: true });
  });
}

// Dictation: live words from the browser's speech engine while you talk, then the
// Whisper transcript (Groq/OpenAI key) replaces them when you stop. Either works alone.
export function wireDictation(button, textarea, { toast, live, state }) {
  let recorder, stream, recognition, dead = false, busy = false, active = false, timer, started = 0, finalText = '', interim = '';
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const setState = (text, cls = '') => { if (state) { state.textContent = text; state.className = 'mic-state ' + cls; } };
  const showLive = () => { if (!live) return; const t = (finalText + ' ' + interim).trim(); live.textContent = t; live.classList.toggle('hidden', !active && !busy); };
  const insert = (text) => {
    text = text.trim(); if (!text || dead) return;
    const v = textarea.value.replace(/\s+$/, '');
    textarea.value = v + (v ? ' ' : '') + text.charAt(0).toUpperCase() + text.slice(1);
    textarea.dispatchEvent(new Event('input')); textarea.focus(); textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  };
  const render = () => {
    button.classList.toggle('recording', active); button.disabled = busy;
    button.setAttribute('aria-label', active ? 'Stop dictation' : 'Start dictation');
    button.title = active ? 'Stop and insert text' : 'Dictate';
  };
  function cleanup() {
    clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); stream = null;
    try { recognition?.stop(); } catch {}
  }
  async function start() {
    const settings = await (await fetch('/api/settings')).json().catch(() => ({}));
    const whisper = settings.provider === 'groq' ? settings.groqConfigured : settings.openaiConfigured;
    if (!whisper && !Speech) throw new Error('Dictation needs Chrome, or a Groq/OpenAI key in Settings.');
    finalText = ''; interim = '';
    if (whisper) {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('This browser cannot record audio.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t));
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
      const chunks = []; let bytes = 0;
      recorder.ondataavailable = (e) => { if (e.data.size) { bytes += e.data.size; chunks.push(e.data); if (bytes > 24 * 1024 * 1024 && recorder.state === 'recording') stop(); } };
      recorder.onstop = () => polish(new Blob(chunks, { type: recorder.mimeType }), recorder.mimeType);
      recorder.start(1000);
    } else recorder = null;
    if (Speech) {
      recognition = new Speech();
      recognition.continuous = true; recognition.interimResults = true; recognition.lang = navigator.language || 'en-US';
      recognition.onresult = (e) => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += (finalText ? ' ' : '') + e.results[i][0].transcript.trim();
          else interim += e.results[i][0].transcript;
        }
        showLive();
      };
      // Chrome ends recognition after silence; keep it going while recording.
      recognition.onend = () => { if (active && !dead) try { recognition.start(); } catch {} };
      recognition.onerror = (e) => { if (e.error === 'not-allowed' && !recorder) { toast('Microphone access was blocked.', true); stop(); } };
      try { recognition.start(); } catch {}
    }
    active = true; started = Date.now(); render(); showLive();
    const tick = () => { const s = Math.floor((Date.now() - started) / 1000); setState(`Listening… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); };
    tick(); timer = setInterval(tick, 500);
  }
  function stop() {
    if (!active) return;
    active = false; clearInterval(timer);
    try { recognition?.stop(); } catch {}
    if (recorder?.state === 'recording') { busy = true; render(); setState('Cleaning up text…', 'busy'); showLive(); recorder.stop(); }
    else { cleanup(); render(); setState(''); insert((finalText + ' ' + interim).trim()); finalText = interim = ''; showLive(); }
  }
  async function polish(audio, type) {
    stream?.getTracks().forEach((t) => t.stop());
    const fallback = (finalText + ' ' + interim).trim();
    try {
      if (dead) return;
      const result = await fetch('/api/dictate', { method: 'POST', headers: { 'Content-Type': type }, body: audio });
      const data = await result.json();
      if (!result.ok) throw new Error(data.error || 'Transcription failed.');
      insert(data.text || fallback);
    } catch (e) { if (!dead) { insert(fallback); toast(fallback ? 'Whisper was unavailable, kept the live text. ' + e.message : e.message, true); } }
    finally { busy = false; finalText = interim = ''; cleanup(); if (!dead) { render(); setState(''); showLive(); } }
  }
  button.onclick = async () => {
    if (busy) return;
    if (active) { stop(); return; }
    try { await start(); } catch (e) { cleanup(); active = false; render(); setState(''); toast(e.message, true); }
  };
  render();
  return { stop, toggle: () => button.click(), destroy: () => { dead = true; active = false; if (recorder?.state === 'recording') recorder.stop(); cleanup(); } };
}

export function openSourceProject({ api, esc, modal, toast }, projectId) {
  const m = modal(`<div class="m-head"><div><span class="eyebrow">Open project</span><h2>Pick your video’s folder</h2></div></div><div class="m-body connections-body source-import-body">
    <div class="folder-drop"><span class="folder-symbol" aria-hidden="true"><svg width="40" height="34" viewBox="0 0 24 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M2 17V3a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"/><path d="M2 7h20"/></svg></span><strong>Start with any folder containing your project</strong><p>We’ll find Remotion and HyperFrames projects inside it, including nested folders.</p><button class="btn primary" data-browse>Browse folders…</button><small>Your files stay on this computer.</small></div>
    <div class="discovery-status" data-status role="status" aria-live="polite"></div><div class="discovered-projects" data-projects></div>
    <label class="field-label hidden" data-compositions-label>Video to preview<select data-compositions aria-label="Video to preview"></select></label>
    <label class="field-label hidden" data-title-label>Project title<input name="name" placeholder="Use the detected project name"></label>
    <details class="manual-folder"><summary>Enter a folder location instead</summary><div class="folder-path-row"><input name="path" aria-label="Folder location" placeholder="Paste a folder location" spellcheck="false"><button class="btn" data-find>Find projects</button></div><p class="muted">You can paste the main folder. We’ll look inside it for the project.</p></details>
    <details class="source-options"><summary>Advanced options</summary><label class="field-label">Engine<select name="engine"><option value="auto">Detect automatically</option><option value="remotion">Remotion</option><option value="hyperframes">HyperFrames</option></select></label><label class="field-label">Composition ID override (Remotion)<input name="compositionId" placeholder="Only needed if automatic detection fails"></label></details>
    <p class="source-import-note muted">Opening a project saves a version and plays it live from code. Every later change becomes a new version you can compare or go back to.</p><div class="form-error" role="alert"></div>
    </div><div class="m-foot"><button class="btn" data-close>Cancel</button><div class="spacer"></div><button class="btn primary" data-import disabled>Open live preview</button></div>`);
  const find = (selector) => m.el.querySelector(selector);
  const browse = find('[data-browse]'), importButton = find('[data-import]'), search = find('[data-find]'), status = find('[data-status]'), error = find('.form-error');
  let projects = [], selected = null, busy = false;
  const choose = (index) => {
    selected = projects[index]; importButton.disabled = !selected;
    find('[data-title-label]').classList.toggle('hidden', !selected);
    find('[name="name"]').placeholder = selected?.name || 'Use the detected project name';
    const compositions = selected?.compositions || [];
    find('[data-compositions-label]').classList.toggle('hidden', compositions.length < 2);
    find('[data-compositions]').innerHTML = compositions.map((id) => `<option value="${esc(id)}">${esc(id)}</option>`).join('');
  };
  const showResults = (result) => {
    projects = result.projects; find('[name="path"]').value = result.folder;
    status.textContent = projects.length ? `${projects.length === 1 ? 'Found your project' : `Found ${projects.length} projects`} in ${result.folder.split(/[\\/]/).filter(Boolean).at(-1)}${result.truncated ? ' · Choose a narrower folder to find more.' : ''}` : `No motion projects found. Try a folder containing your editable Remotion or HyperFrames source.${result.truncated ? ' This folder was too large to search completely; choose a smaller folder.' : ''}${result.unreadable ? ' Some folders could not be read.' : ''}`;
    find('[data-projects]').innerHTML = projects.map((project, index) => `<label class="discovered-project"><input type="radio" name="detectedProject" value="${index}" ${projects.length === 1 ? 'checked' : ''}><span><strong>${esc(project.name)}</strong><small>${esc(project.relativePath === '.' ? 'In the selected folder' : project.relativePath.split(/[\\/]/).join(' › '))}</small></span><span class="engine-label">${project.engine === 'remotion' ? 'Remotion' : 'HyperFrames'}</span></label>`).join('');
    choose(projects.length === 1 ? 0 : -1);
    find('[data-projects]').onchange = (event) => choose(Number(event.target.value));
  };
  async function discover(endpoint, body) {
    if (busy) return;
    busy = true; browse.disabled = search.disabled = importButton.disabled = true; error.textContent = '';
    status.textContent = endpoint.endsWith('browse') ? 'Choose a folder in the folder chooser…' : 'Looking for motion projects…';
    try {
      const result = await api('POST', endpoint, body);
      if (!m.el.isConnected) return;
      if (!result.cancelled) { showResults(result); browse.textContent = 'Choose another folder…'; }
      else status.textContent = selected ? 'Your selected project is ready to open.' : 'No folder selected. Click Browse folders to try again.';
    } catch (e) { if (m.el.isConnected) { status.textContent = ''; error.textContent = e.message; } }
    finally { busy = false; browse.disabled = search.disabled = false; importButton.disabled = !selected; }
  }
  find('[data-close]').onclick = m.close;
  browse.onclick = () => discover('/api/source-projects/browse', {});
  search.onclick = () => discover('/api/source-projects/discover', { path: find('[name="path"]').value });
  find('[name="path"]').onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); search.click(); } };
  find('[name="path"]').oninput = () => { projects = []; choose(-1); find('[data-projects]').replaceChildren(); status.textContent = ''; };
  importButton.onclick = async () => {
    if (!selected || busy) return;
    busy = true; importButton.disabled = browse.disabled = search.disabled = true; importButton.textContent = 'Opening your project…'; error.textContent = '';
    try {
      const engine = find('[name="engine"]').value;
      const values = { path: selected.path, engine: engine === 'auto' ? selected.engine : engine, name: find('[name="name"]').value.trim(), compositionId: find('[name="compositionId"]').value.trim() || find('[data-compositions]').value || selected.compositionId };
      if (projectId) values.projectId = projectId;
      const project = await api('POST', '/api/source-projects', values);
      if (m.el.isConnected) { m.close(); location.hash = `#/p/${project.id}`; }
    } catch (e) { if (m.el.isConnected) { error.textContent = e.message; if (/composition/i.test(e.message)) find('.source-options').open = true; } }
    finally { busy = false; importButton.disabled = !selected; browse.disabled = search.disabled = false; importButton.textContent = 'Open live preview'; }
  };
}
