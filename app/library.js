// Home, client folders and the first-time sorting page.
import { fmtTime } from './export.js';
import { openConnections, openSourceProject, chooseLocation } from './connections.js';
import { $, MOD, esc, icon, folderIcon, mark, toast, modal, menu, closeMenu, menuOpen, confirmBox, swap, settled, tileStyle } from './ui.js';
import { openCompare } from './compare.js';
import { openPalette } from './palette.js';

export const STAGES = { '': 'No status', 'in-progress': 'In progress', 'in-review': 'In review', approved: 'Approved', delivered: 'Delivered' };
export const folderHash = (place) => (place.length ? '#/c/' + place.map(encodeURIComponent).join('/') : '#/inbox');
const DRAG = 'application/x-vibemotion-project';
const LEVELS = ['client', 'project', 'section'];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const within = (place, folder) => folder.every((s, i) => place[i] === s);
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const lastUsed = (p) => Math.max(p.openedAt, p.updatedAt || 0);
const byRecent = (a, b) => lastUsed(b) - lastUsed(a);
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m}m ago`; if (m < 1440) return `${Math.round(m / 60)}h ago`; if (m < 10080) return `${Math.round(m / 1440)}d ago`;
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

// ---------- what both screens know about the library ----------
export const store = { library: { folders: [], organized: false }, projects: [], loaded: false };
export async function fetchLibrary(api) {
  const [library, projects] = await Promise.all([
    api('GET', '/api/library').catch((e) => { if (/unknown api route/i.test(e.message)) return { folders: [], organized: false, outdated: true }; throw e; }),
    api('GET', '/api/projects').catch((e) => { if (/library folder/i.test(e.message)) return []; throw e; })]);
  Object.assign(store, { library, projects: projects.map((p) => ({ place: [], stage: '', openedAt: 0, ...p })), loaded: true });
}
const childFolders = (place) => store.library.folders.filter((f) => f.length === place.length + 1 && within(f, place));
const inFolder = (place) => store.projects.filter((p) => p.place.length && within(p.place, place));
const inbox = () => store.projects.filter((p) => !p.place.length);

// Every client keeps one colour, on this computer, across folders, tree and videos.
const COLORS = [['Orange', 48, 0.16], ['Blue', 262, 0.17], ['Green', 158, 0.13], ['Violet', 300, 0.16], ['Pink', 355, 0.16], ['Amber', 82, 0.14], ['Teal', 205, 0.11], ['Graphite', 270, 0.012]];
const colors = (() => { try { return JSON.parse(localStorage.getItem('vm-colors')) || {}; } catch { return {}; } })();
const saveColors = () => { try { localStorage.setItem('vm-colors', JSON.stringify(colors)); } catch { /* storage blocked */ } };
const tint = (n) => `--fh:${COLORS[n][1]};--fc:${COLORS[n][2]}`;
const colorOf = (client) => {
  if (!client) return 7;
  if (!(colors[client] in COLORS)) { const used = Object.values(colors), free = COLORS.findIndex((_, i) => !used.includes(i)); colors[client] = free < 0 ? Object.keys(colors).length % 7 : free; saveColors(); }
  return colors[client];
};
const tintOf = (place) => tint(colorOf(place[0]));
const image = (p, file = p.thumb, id = p.mediaId) => `background-image:url('/media/${id}/${file}?v=${p.updatedAt || 0}')`;

// The library list folds into this strip on the review screen.
export function rail(place) {
  const link = (href, name, inner, on = false) => `<a class="rail-btn ${on ? 'on' : ''}" href="${href}" title="${esc(name)}" aria-label="${esc(name)}">${inner}</a>`;
  return `<nav class="side rail" aria-label="Library"><a class="side-brand" href="#/" aria-label="VibeMotion home" title="Home"><span class="logo">${mark}</span></a>
    <button class="rail-btn" id="searchBtn" title="Search (${MOD}K)" aria-label="Search">${icon('search', 18)}</button>
    <div class="rail-list">${store.library.organized ? link('#/inbox', 'Inbox', icon('inbox', 18), !place.length) + '<hr>' + childFolders([]).map((f) => link(folderHash(f), f[0], `<span style="${tintOf(f)}">${folderIcon(20)}</span>`, f[0] === place[0])).join('') : ''}</div>
    <button class="rail-btn" id="helpBtn" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">${icon('help', 18)}</button>
    <button class="rail-btn" id="settingsBtn" title="Settings" aria-label="Settings">${icon('gear', 18)}</button></nav>`;
}

// ⌘K on every screen. go(hash) lets the review screen save first.
export function openSearch(go, actions = []) {
  openPalette({ placeholder: 'Search videos, folders and actions', empty: 'No matches. Try part of a video, project or client name.', items: (query) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean), hit = (text) => words.every((w) => text.toLowerCase().includes(w));
    const videos = store.projects.filter((p) => hit(`${p.name} ${p.place.join(' ')} ${STAGES[p.stage]}`)).sort(byRecent).slice(0, words.length ? 30 : 6);
    const folders = words.length ? store.library.folders.filter((f) => hit(f.join(' '))).slice(0, 8) : childFolders([]);
    return [
      ...videos.map((p) => ({ group: words.length ? 'Videos' : 'Recent', label: p.name, hint: p.place.slice(0, 2).join(' › ') || 'Inbox', thumb: p.thumb ? `style="${image(p)}"` : `style="${tintOf(p.place)}"`, run: () => go(`#/p/${p.latestVersionId}`) })),
      ...folders.map((f) => ({ group: 'Folders', label: f.at(-1), hint: f.slice(0, -1).join(' › '), html: `<span style="${tintOf(f)}">${folderIcon(18)}</span>`, run: () => go(folderHash(f)) })),
      ...actions.filter((a) => hit(a.label)).map((a) => ({ group: 'Actions', ...a }))];
  } });
}

const scrolls = new Map(); // where each folder was scrolled to, for coming back

export function renderLibrary({ root, services, uploadVideo, isVideo, openStacking }) {
  const { api } = services;
  let dead = false, busy = false, poll;
  let open = new Set(JSON.parse(localStorage.getItem('vm-open-folders') || '[]'));
  const route = location.hash, parts = route.slice(2).split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  const view = parts[0] === 'c' ? 'folder' : ['inbox', 'organize'].includes(parts[0]) ? parts[0] : 'home', here = view === 'folder' ? parts.slice(1, 4) : [];
  document.title = here.at(-1) ? `${here.at(-1)} · VibeMotion` : 'VibeMotion';

  root.innerHTML = `<div class="lib">
    <nav class="side" aria-label="Library">
      <a class="side-brand" href="#/"><span class="logo">${mark}</span><span class="brand">VibeMotion</span></a>
      <button class="side-search" data-act="search" aria-label="Search">${icon('search', 16)}<span>Search</span><kbd>${MOD}K</kbd></button>
      <button class="icon-btn side-more" data-act="folders" aria-label="Folders and settings" aria-expanded="false">${icon('folder', 19)}</button>
      <div class="tree" id="tree"></div>
      <button class="tree-row" data-act="settings">${icon('gear', 17)}<span>Settings</span></button>
    </nav>
    <main class="lib-main" id="main" tabindex="-1" style="${here.length ? tintOf(here) : ''}"></main>
    <input type="file" id="file" accept="video/*,.mov,.mkv,.m4v" hidden>
    <div class="lib-upload hidden" id="uploading" role="status"><span id="uploadText"></span><div class="progress"><div id="uploadBar"></div></div></div>
    <div class="bulk hidden" id="bulk" role="toolbar" aria-label="Selected videos"></div>
    <div class="lib-drop hidden" id="dropHint"><div>${icon('upload', 28)}<strong>Drop to import${here.length ? ` into ${esc(here.at(-1))}` : ''}</strong><span>Or drop on a video to add it as a new version</span></div></div>
  </div>`;
  const main = $('#main', root);

  // ---------- pieces ----------
  const picked = new Set();
  const isTall = ({ width: w, height: h } = {}) => w && h && w / h < 1.5;
  const picture = (p) => `${isTall(p.video) ? `<span class="vt-glow" style="${image(p)}"></span>` : ''}<span class="vt-img" style="${image(p)}${isTall(p.video) ? `;--ar:${p.video.width / p.video.height}` : ''}"></span>`;
  const card = (p, where) => {
    const { sprite, duration } = p.video || {}, tall = isTall(p.video);
    return `<article class="vcard ${p.versionCount > 1 ? 'stacked' : ''} ${picked.has(p.id) ? 'picked' : ''}" data-id="${p.id}" draggable="true" style="--vt:v-${p.id};${tintOf(p.place)}">
      <a class="vthumb ${tall ? 'tall' : ''}" href="#/p/${p.latestVersionId}" draggable="false" ${sprite ? 'data-scrub' : ''} aria-label="${esc(p.name)}, ${plural(p.versionCount, 'version')}">${p.thumb ? picture(p) : `<span class="vt-none">${mark}</span>`}${p.status === 'processing' ? '<span class="vt-wait">Preparing…</span>' : ''}
        <span class="vbadge">V${p.versionCount}</span>${duration ? `<span class="vbadge time">${fmtTime(duration).replace(/^0(?=\d:)|\.\d+$/g, '')}</span>` : ''}<span class="vt-line"></span></a>
      <button class="pick" data-pick="${p.id}" role="checkbox" aria-checked="${picked.has(p.id)}" aria-label="Select ${esc(p.name)}">${icon('check', 13)}</button>
      <div class="vmeta"><div><a class="vname" href="#/p/${p.latestVersionId}" title="${esc(p.name)}" draggable="false">${esc(p.name)}</a>
      <div class="vsub">${p.stage ? `<span class="stage-dot ${p.stage}">${STAGES[p.stage]}</span>` : ''}<span>${[where ? esc(p.place.slice(0, 2).join(' › ') || 'Inbox') : p.comments ? plural(p.comments, 'note') : '', ago(lastUsed(p))].filter(Boolean).join(' · ')}</span></div></div>
      <button class="icon-btn" data-menu="${p.id}" aria-label="Options for ${esc(p.name)}" aria-haspopup="menu">${icon('more', 16)}</button></div>
    </article>`;
  };
  const cards = (list, cls = '') => `<div class="vgrid ${cls}">${list.map((p) => card(p, cls)).join('')}</div>`;
  const folderCard = (place) => {
    const videos = inFolder(place), shown = [...videos].sort((a, b) => !!b.thumb - !!a.thumb || byRecent(a, b)).slice(0, 3), subs = childFolders(place), review = videos.filter((p) => p.stage === 'in-review').length;
    return `<article class="fcard" data-folder="${esc(JSON.stringify(place))}" style="--vt:f-${place.join('/').replace(/[^a-z0-9]/gi, (c) => '_' + c.charCodeAt(0))};${tintOf(place)}"><a href="${folderHash(place)}" draggable="false">
      <span class="folder"><svg class="folder-back" viewBox="0 0 200 148" aria-hidden="true"><path d="M0 18A14 14 0 0114 4H62C68 4 72 6 76 10L82 16C86 20 90 22 96 22H186A14 14 0 01200 36V134A14 14 0 01186 148H14A14 14 0 010 134Z"/></svg><span class="papers">${shown.map((p) => `<i ${p.thumb ? `style="${image(p)}"` : ''}></i>`).join('')}</span><span class="folder-front"><span>${plural(videos.length, 'video')}</span>${review ? `<span class="fchip">${review} in review</span>` : ''}</span></span>
      <span class="flabel"><strong>${esc(place.at(-1))}</strong><small>${place.length < 3 && subs.length ? plural(subs.length, LEVELS[place.length]) : videos.length ? ago(lastUsed([...videos].sort(byRecent)[0])) : 'Empty'}</small></span></a>
      <button class="icon-btn" data-folder-menu aria-label="Options for ${esc(place.at(-1))}" aria-haspopup="menu">${icon('more', 16)}</button></article>`;
  };
  const folders = (list) => `<div class="fgrid">${list.map(folderCard).join('')}</div>`;
  const newButton = `<button class="btn primary" data-act="new" aria-haspopup="menu">${icon('plus', 16)} New</button>`;
  const head = (title, extra = '') => `<header class="lib-head"><div>${here.length > 1 ? `<div class="lib-crumbs">${here.slice(0, -1).map((s, i) => `<a href="${folderHash(here.slice(0, i + 1))}" data-folder="${esc(JSON.stringify(here.slice(0, i + 1)))}">${esc(s)}</a>`).join(icon('fwd', 12))}${icon('fwd', 12)}</div>` : ''}<h1>${esc(title)}</h1></div><div class="spacer"></div>${extra}${newButton}</header>`;
  const section = (title, body, action = '') => `<section class="lib-section"><div class="lib-section-head"><h2>${title}</h2><div class="spacer"></div>${action}</div>${body}</section>`;
  const empty = (title, text, action = '') => `<div class="empty"><span class="folder mini" aria-hidden="true"><svg class="folder-back" viewBox="0 0 200 148"><path d="M0 18A14 14 0 0114 4H62C68 4 72 6 76 10L82 16C86 20 90 22 96 22H186A14 14 0 01200 36V134A14 14 0 01186 148H14A14 14 0 010 134Z"/></svg><span class="papers"><i></i><i></i></span><span class="folder-front"></span></span><strong>${title}</strong><span>${text}</span>${action}</div>`;
  const add = (what, label) => `<button class="btn ghost sm" data-act="${what}">${icon('plus', 14)} ${label}</button>`;

  function treeHtml() {
    const { library } = store;
    const row = (place, depth) => {
      const kids = childFolders(place), key = place.join('/'), expanded = open.has(key) || (here.length > place.length && within(here, place)), on = here.length === place.length && within(here, place);
      return `<div class="tree-node ${expanded ? 'open' : ''}"><div class="tree-item" data-folder="${esc(JSON.stringify(place))}" style="${depth ? '' : tintOf(place)}">${kids.length ? `<button class="tree-toggle" data-toggle="${esc(key)}" aria-expanded="${expanded}" aria-label="Show folders in ${esc(place.at(-1))}">${icon('fwd', 12)}</button>` : '<span class="tree-toggle"></span>'}<a class="tree-row ${on ? 'on' : ''}" href="${folderHash(place)}" draggable="false" ${on ? 'aria-current="page"' : ''}>${depth ? '' : folderIcon(17)}<span>${esc(place.at(-1))}</span><small>${inFolder(place).length || ''}</small></a></div>${kids.length ? `<div class="tree-kids"><div>${kids.map((k) => row(k, depth + 1)).join('')}</div></div>` : ''}</div>`;
    };
    return `<a class="tree-row ${view === 'home' ? 'on' : ''}" href="#/">${icon('home', 17)}<span>Home</span></a>
      ${library.organized ? `<a class="tree-row ${view === 'inbox' ? 'on' : ''}" href="#/inbox" data-folder="[]">${icon('inbox', 17)}<span>Inbox</span><small>${inbox().length || ''}</small></a>
      <div class="tree-title"><span>Clients</span><button class="icon-btn" data-act="new-client" aria-label="New client" title="New client">${icon('plus', 15)}</button></div>${childFolders([]).map((f) => row(f, 0)).join('')}` : library.outdated ? '' : `<a class="tree-row ${view === 'organize' ? 'on' : ''}" href="#/organize">${icon('folder', 17)}<span>Organize library</span></a>`}`;
  }

  function mainHtml() {
    const { library, projects } = store;
    if (library.error) return `${head('Library not available')}${empty('Your library folder is not connected', esc(library.error), '<button class="btn" data-act="settings">Open Settings</button>')}`;
    if (view === 'folder') {
      if (!library.folders.some((f) => f.length === here.length && within(f, here))) return `${head(here.at(-1) || 'Folder')}${empty('This folder was moved or renamed', 'Choose it again in the list on the left.')}`;
      const kids = childFolders(here), direct = projects.filter((p) => p.place.length === here.length && within(p.place, here)).sort(byName);
      const finder = `<button class="icon-btn" data-act="finder" title="Show in folder" aria-label="Show in folder">${icon('folder', 18)}</button>`;
      if (here.length === 1) return `${head(here[0], finder)}${kids.length ? section('Projects', folders(kids), add('new-folder', 'New project')) : direct.length ? '' : empty('No projects yet', 'Create one for each episode or job.', '<button class="btn" data-act="new-folder">New project</button>')}${direct.length ? section('Videos', cards(direct)) : ''}${kids.length ? section('Recent videos', cards(inFolder(here).filter((p) => p.place.length > 1).sort(byRecent).slice(0, 8), 'recent')) : ''}`;
      if (here.length === 2) return `${head(here[1], finder)}${kids.map((k) => { const list = inFolder(k).sort(byName); return `<section class="lib-section" data-folder="${esc(JSON.stringify(k))}"><div class="lib-section-head"><h2><a href="${folderHash(k)}">${esc(k[2])}</a> <span class="count">${list.length || ''}</span></h2><div class="spacer"></div><button class="icon-btn" data-folder-menu aria-label="Options for ${esc(k[2])}" aria-haspopup="menu">${icon('more', 16)}</button></div>${list.length ? cards(list) : '<p class="drop-here">Drag videos here</p>'}</section>`; }).join('')}${direct.length ? section(kids.length ? 'Other videos' : 'Videos', cards(direct)) : ''}${add('new-folder', 'Add section')}`;
      return `${head(here[2], finder)}${direct.length ? cards(direct) : empty('No videos here yet', 'Drag videos here, or use New.')}`;
    }
    if (view === 'inbox') { const list = inbox().sort(byRecent); return `${head('Inbox')}${list.length ? `<p class="lib-hint">Drag a video onto a client folder on the left, or choose Move to in its menu.</p>${cards(list)}` : empty('Inbox is empty', 'New videos without a client land here.')}`; }
    const all = [...projects].sort(byRecent), clients = childFolders([]);
    return `${head('Home')}
      ${library.outdated ? '<div class="lib-setup"><div><strong>Restart VibeMotion to finish the update</strong><p>Close its window and open it again. Client folders appear after that.</p></div></div>' : library.organized ? '' : `<div class="lib-setup"><div><strong>Give every client a folder</strong><p>Sort your ${plural(projects.length, 'video')} into client, project and section folders. You check the list before anything moves.</p></div><a class="btn" href="#/organize">Organize library</a></div>`}
      ${!all.length && !library.organized ? empty('No videos yet', 'Open a Remotion or HyperFrames folder, or import a rendered video.', newButton) : ''}
      ${all.length && library.organized ? section('Jump back in', cards(all.slice(0, 9), 'lead')) : all.length ? section('All videos', cards(all)) : ''}
      ${library.organized ? section('Clients', clients.length ? folders(clients) : empty('No clients yet', 'Create a folder for each client.', '<button class="btn" data-act="new-client">New client</button>'), clients.length ? add('new-client', 'New client') : '') : ''}`;
  }

  // Only touches the page when something on it changed, so refreshing never flickers.
  let lastTree, lastMain;
  function draw(animate = false) {
    for (const id of picked) if (!store.projects.some((p) => p.id === id)) picked.delete(id);
    const nextTree = treeHtml(), nextMain = view === 'organize' ? lastMain : mainHtml();
    if (nextTree === lastTree && nextMain === lastMain) return;
    const paint = () => {
      if (dead) return;
      const menuId = document.activeElement?.dataset?.menu, top = main.scrollTop;
      if (nextTree !== lastTree) $('#tree', root).innerHTML = lastTree = nextTree;
      if (nextMain !== lastMain) { main.innerHTML = lastMain = nextMain; main.scrollTop = top; }
      if (menuId) $(`[data-menu="${menuId}"]`, main)?.focus({ preventScroll: true });
      drawBulk();
    };
    // Cards glide only after something you did, and only while there are few enough to stay smooth.
    if (animate && main.querySelectorAll('.vcard').length < 40) swap(paint, 'list'); else paint();
  }

  async function load(animate = false) {
    clearTimeout(poll);
    try { await fetchLibrary(api); await settled(); }
    catch { if (!dead) { toast('VibeMotion is not responding. Is it still running?', true); if (!store.loaded) poll = setTimeout(load, 3000); } return; }
    if (dead) return;
    if ((store.library.outdated && view !== 'home') || (view === 'organize' && store.library.organized)) { location.hash = '#/'; return; }
    show(animate);
    if (store.projects.some((p) => p.status === 'processing')) poll = setTimeout(load, 1500);
  }
  function show(animate) { const first = lastTree === undefined; draw(animate && !first); if (view === 'organize' && first && !store.library.organized) organize(); }
  const act = async (work, done, undo) => { try { await work(); if (done) toast(done, false, undo && { label: 'Undo', run: undo }); } catch (e) { toast(e.message, true); } if (!dead) await load(true); };

  // ---------- selecting: click the check, hold a card, ⌘/Shift-click, or drag a box ----------
  const cardIds = () => [...main.querySelectorAll('.vcard')].map((el) => el.dataset.id);
  const chosen = () => store.projects.filter((p) => picked.has(p.id));
  let lastPick = null, bulkText = '';
  function syncPicks() {
    main.querySelectorAll('.vcard').forEach((el) => { const on = picked.has(el.dataset.id); el.classList.toggle('picked', on); $('.pick', el).setAttribute('aria-checked', on); });
    if (view !== 'organize') lastMain = mainHtml(); // the page already shows this selection
    drawBulk();
  }
  function drawBulk() {
    const n = picked.size, bar = $('#bulk', root);
    main.classList.toggle('picking', !!n); bar.classList.toggle('hidden', !n);
    const text = n ? `<strong>${n} selected</strong>${store.library.organized ? `<button class="btn sm ghost" data-act="bulk-move">${icon('folder', 15)} Move to</button><button class="btn sm ghost" data-act="bulk-stage" aria-haspopup="menu">${icon('check', 15)} Status</button>` : ''}<button class="btn sm ghost danger" data-act="bulk-delete">${icon('trash', 15)} Delete</button><button class="icon-btn" data-act="bulk-clear" aria-label="Clear selection" title="Clear selection (Esc)">${icon('x', 16)}</button>` : bulkText;
    if (text !== bulkText) bar.innerHTML = bulkText = text;
  }
  function toggle(id, on = !picked.has(id)) { if (on) picked.add(id); else picked.delete(id); lastPick = id; syncPicks(); }
  function range(id) { const ids = cardIds(), a = Math.max(0, ids.indexOf(lastPick)), b = ids.indexOf(id); ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => picked.add(x)); syncPicks(); }
  const selectAll = () => { cardIds().forEach((id) => picked.add(id)); syncPicks(); };
  const clearPicks = () => { picked.clear(); syncPicks(); };

  // ---------- menus and dialogs ----------
  function ask(title, fields, button, submit) {
    const m = modal(`<form><div class="m-head">${esc(title)}</div><div class="m-body upload-body">${fields.map((f) => `<label class="field-label">${esc(f.label)}<input name="${f.name}" maxlength="100" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}" autocomplete="off"></label>`).join('')}<div class="form-error" role="alert"></div></div><div class="m-foot"><div class="spacer"></div><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${esc(button)}</button></div></form>`);
    const form = $('form', m.el), first = $('input', form); first.focus(); first.select();
    $('[data-close]', m.el).onclick = m.close;
    form.onsubmit = async (e) => {
      e.preventDefault(); const go = $('.btn.primary', form); go.disabled = true;
      try { await submit(Object.fromEntries(new FormData(form))); m.close(); if (!dead) load(); }
      catch (err) { $('.form-error', form).textContent = err.message; go.disabled = false; }
    };
  }
  const newFolder = (parent) => ask(`New ${LEVELS[parent.length]}`, [{ name: 'name', label: 'Name', placeholder: ['Diksha', 'James Episode', 'Clips'][parent.length] }], 'Create', async ({ name }) => {
    if (!name.trim()) throw new Error('Enter a name.');
    const { place } = await api('POST', '/api/library/folders', { place: [...parent, name] });
    if (place.length === 2) for (const s of ['Intro', 'Clips']) await api('POST', '/api/library/folders', { place: [...place, s] });
    location.hash = folderHash(place.length === 3 ? place.slice(0, 2) : place);
  });
  // Runs one change on several videos and reports what did not work.
  async function each(list, work) {
    const failed = [];
    for (const p of list) try { await work(p); } catch (e) { failed.push(`${p.name}: ${e.message}`); }
    if (failed.length) throw new Error(failed.length === 1 ? failed[0] : `${failed.length} of ${list.length} did not work. ${failed[0]}`);
  }
  const organizeVideo = (p, change) => api('POST', `/api/projects/${p.id}/organize`, change);
  function move(list, place) {
    list = list.filter((p) => p.place.join('\0') !== place.join('\0')); if (!list.length) return;
    const before = list.map((p) => ({ ...p })); picked.clear();
    act(() => each(list, (p) => organizeVideo(p, { place })), `${list.length === 1 ? list[0].name : plural(list.length, 'video')} moved to ${place.join(' › ') || 'Inbox'}`, () => act(() => each(before, (p) => organizeVideo(p, { place: p.place })), 'Moved back'));
  }
  function pickFolder(list) {
    openPalette({ placeholder: list.length === 1 ? `Move ${list[0].name} to…` : `Move ${plural(list.length, 'video')} to…`, empty: 'Type a client, or Client / Project / Section', items: (query) => {
      const typed = query.split(/[/›]/).map((s) => s.trim()).filter(Boolean).slice(0, 3), words = query.toLowerCase().split(/[\s/›]+/).filter(Boolean);
      const found = store.library.folders.filter((f) => words.every((w) => f.join(' ').toLowerCase().includes(w)));
      const exists = found.some((f) => f.join('/').toLowerCase() === typed.join('/').toLowerCase());
      return [...('inbox'.includes(query.toLowerCase()) ? [{ group: 'Folders', label: 'Inbox', icon: 'inbox', run: () => move(list, []) }] : []),
        ...found.map((f) => ({ group: 'Folders', label: f.at(-1), hint: f.slice(0, -1).join(' › '), html: `<span style="${tintOf(f)}">${folderIcon(18)}</span>`, run: () => move(list, f) })),
        ...(typed.length && !exists ? [{ group: 'Create', label: typed.join(' › '), hint: 'New folder', icon: 'plus', run: () => move(list, typed) }] : [])];
    } });
  }
  const stageMenu = (at, list) => menu(at, Object.entries(STAGES).map(([stage, label]) => ({ label, html: `<span class="stage-dot only ${stage}"></span>`, on: list.every((p) => p.stage === stage), run: () => act(() => each(list, (p) => organizeVideo(p, { stage }))) })));
  async function remove(list) {
    const one = list.length === 1 ? list[0] : null, what = one ? `“${one.name}”` : plural(list.length, 'video');
    const text = store.library.organized ? `${one ? `All ${plural(one.versionCount, 'version')} move` : 'They move with all their versions'} to the Deleted folder in your library.` : `All versions and notes are erased. This cannot be undone.`;
    if (await confirmBox(`Delete ${what}?`, { text, action: 'Delete', danger: true, hold: true })) { picked.clear(); act(() => each(list, (p) => api('DELETE', `/api/projects/${p.latestVersionId}`)), one ? `${one.name} deleted` : `${plural(list.length, 'video')} deleted`); }
  }
  const compare = (p) => api('GET', `/api/projects/${p.latestVersionId}`).then((project) => openCompare(project, p.latestVersionId, services)).catch((e) => toast(e.message, true));
  function videoMenu(at, p) {
    const mark = $(`.vcard[data-id="${p.id}"]`, main);
    if (picked.has(p.id) && picked.size > 1) {
      const list = chosen();
      return menu(at, [...(store.library.organized ? [{ label: `Move ${list.length} videos to…`, icon: 'folder', run: () => pickFolder(list) }, { label: 'Set status…', icon: 'check', run: () => stageMenu(at, list) }, '-'] : []), { label: `Delete ${list.length} videos`, icon: 'trash', danger: true, run: () => remove(list) }], { title: plural(list.length, 'video') });
    }
    menu(at, [
      { label: 'Open', icon: 'play', run: () => { location.hash = `#/p/${p.latestVersionId}`; } },
      ...(p.versionCount > 1 ? [{ label: 'Compare versions', icon: 'compare', run: () => compare(p) }] : []), '-',
      { label: 'Rename', icon: 'edit', run: () => ask('Rename video', [{ name: 'name', label: 'Name', value: p.name }], 'Rename', ({ name }) => (store.library.organized ? organizeVideo(p, { name }) : api('PUT', `/api/projects/${p.latestVersionId}`, { projectName: name }))) },
      ...(store.library.organized ? [{ label: 'Move to…', icon: 'folder', run: () => pickFolder([p]) }, { label: 'Set status…', icon: 'check', run: () => stageMenu(at, [p]) }] : []),
      { label: 'Add as version of…', icon: 'stack', run: () => pickStack(p) },
      { label: 'Show in folder', icon: 'export', run: () => act(() => api('POST', `/api/projects/${p.id}/reveal`, {})) }, '-',
      { label: 'Delete', icon: 'trash', danger: true, run: () => remove([p]) }], { title: p.name, mark });
  }
  function pickStack(p) {
    const options = store.projects.filter((o) => o.id !== p.id).sort((a, b) => (b.place.join() === p.place.join()) - (a.place.join() === p.place.join()) || byName(a, b));
    if (!options.length) { toast('There is no other video to add it to.'); return; }
    openPalette({ placeholder: `Add ${p.name} as a version of…`, items: (query) => options.filter((o) => query.toLowerCase().split(/\s+/).every((w) => `${o.name} ${o.place.join(' ')}`.toLowerCase().includes(w)))
      .map((o) => ({ group: 'Videos', label: o.name, hint: o.place.slice(1).join(' › ') || 'Inbox', thumb: o.thumb ? `style="${image(o)}"` : `style="${tintOf(o.place)}"`, run: () => openStacking(p, o, load) })) });
  }
  const folderMenu = (at, place, mark) => menu(at, [
    ...(place.length === 1 ? [{ label: 'Folder colour', on: colorOf(place[0]), swatches: COLORS.map(([name], i) => ({ name, style: tint(i) })), run: (n) => { colors[place[0]] = n; saveColors(); if (here[0] === place[0]) main.style.cssText = tint(n); draw(true); } }, '-'] : []),
    { label: 'Rename', icon: 'edit', run: () => ask(`Rename ${place.at(-1)}`, [{ name: 'name', label: 'Name', value: place.at(-1) }], 'Rename', async ({ name }) => {
      if (!name.trim()) throw new Error('Enter a name.');
      const { place: to } = await api('POST', '/api/library/folders/move', { from: place, to: [...place.slice(0, -1), name] });
      if (place.length === 1 && to[0] !== place[0]) { colors[to[0]] = colorOf(place[0]); delete colors[place[0]]; saveColors(); }
      if (here.length >= place.length && within(here, place)) location.hash = folderHash([...to, ...here.slice(place.length)]);
    }) },
    ...(place.length < 3 ? [{ label: `New ${LEVELS[place.length]}`, icon: 'plus', run: () => newFolder(place) }] : []),
    { label: 'Show in folder', icon: 'export', run: () => act(() => api('POST', '/api/library/reveal', { place })) },
    ...(inFolder(place).length ? [] : ['-', { label: 'Remove empty folder', icon: 'trash', danger: true, run: () => act(() => api('POST', '/api/library/folders/remove', { place }), 'Folder removed') }])], { title: place.at(-1), html: `<span style="${tintOf(place)}">${folderIcon(16)}</span>`, mark });

  // ---------- importing ----------
  function chooseUpload(file) {
    if (busy) return;
    if (!isVideo(file)) { toast('That is not a video file.', true); return; }
    if (!store.projects.length) { upload(file); return; }
    const sorted = [...store.projects].sort((a, b) => within(b.place, here) - within(a.place, here) || byName(a, b));
    const m = modal(`<div class="m-head">Import video</div><div class="m-body upload-body"><div class="upload-filename">${esc(file.name)}</div>
      <label class="field-label">Add as<select><option value="">New video in ${esc(here.join(' › ') || (store.library.organized ? 'Inbox' : 'your library'))}</option>${sorted.map((p) => `<option value="${p.id}">V${p.versionCount + 1} of ${esc([...p.place.slice(1), p.name].join(' › '))}</option>`).join('')}</select></label></div>
      <div class="m-foot"><div class="spacer"></div><button class="btn" data-close>Cancel</button><button class="btn primary" data-go>Import</button></div>`);
    $('[data-close]', m.el).onclick = m.close;
    $('[data-go]', m.el).onclick = () => { const target = $('select', m.el).value; m.close(); upload(file, target); };
  }
  async function upload(file, targetId) {
    if (busy) return;
    busy = true; $('#uploading', root).classList.remove('hidden');
    const show = (percent) => { $('#uploadBar', root).style.width = percent + '%'; $('#uploadText', root).textContent = percent === 100 ? 'Preparing…' : `Importing ${file.name} · ${percent}%`; };
    show(0);
    try { const p = await uploadVideo(file, targetId ? `/api/projects/${targetId}/versions` : '/api/projects', (n) => { if (!dead) show(n); }, targetId ? [] : here); if (!dead) location.hash = `#/p/${p.id}`; }
    catch (e) { if (!dead) toast(e.message, true); }
    finally { busy = false; if (!dead) $('#uploading', root).classList.add('hidden'); }
  }

  // ---------- events ----------
  const settings = () => openConnections(services).then(() => { if (!dead) load(); }).catch((e) => toast(e.message, true));
  const openFolder = () => openSourceProject(services, null, here), importVideo = () => $('#file', root).click();
  const search = () => openSearch((hash) => { location.hash = hash; }, [
    { label: 'Open project folder', icon: 'code', run: openFolder }, { label: 'Import video', icon: 'upload', run: importVideo },
    ...(store.library.organized ? [{ label: 'New client', icon: 'plus', run: () => newFolder([]) }] : []), { label: 'Settings', icon: 'gear', run: settings }]);
  $('#file', root).onchange = (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) chooseUpload(file); };
  const newItems = () => [
    { label: 'Open project folder', hint: 'Remotion or HyperFrames code', icon: 'code', run: openFolder },
    { label: 'Import video', hint: 'MP4, MOV or WebM', icon: 'upload', run: importVideo },
    ...(store.library.organized ? ['-', { label: 'New client', icon: 'folder', run: () => newFolder([]) }, ...(here.length ? [{ label: `New project in ${here[0]}`, icon: 'folder', run: () => newFolder(here.slice(0, 1)) }] : []), ...(here.length > 1 ? [{ label: `New section in ${here[1]}`, icon: 'folder', run: () => newFolder(here.slice(0, 2)) }] : [])] : [])];
  const actions = {
    folders: (button) => button.setAttribute('aria-expanded', button.parentNode.classList.toggle('open')),
    search, settings, finder: () => act(() => api('POST', '/api/library/reveal', { place: here })), 'new-client': () => newFolder([]), 'new-folder': () => newFolder(here),
    new: (button) => menu(button, newItems()),
    'bulk-move': () => pickFolder(chosen()), 'bulk-stage': (button) => stageMenu(button, chosen()), 'bulk-delete': () => remove(chosen()), 'bulk-clear': clearPicks,
  };
  let skipClick = false; // the release after a hold or a drag box is not a click
  const onClick = (e) => {
    if (skipClick) { skipClick = false; e.preventDefault(); return; }
    const button = e.target.closest('button'), el = e.target.closest('.vcard');
    if (button?.dataset.pick) { if (e.shiftKey && lastPick) range(button.dataset.pick); else toggle(button.dataset.pick); return; }
    if (button?.dataset.menu) return videoMenu(button, store.projects.find((p) => p.id === button.dataset.menu));
    if (el && !button) {
      if (e.shiftKey && picked.size) { e.preventDefault(); range(el.dataset.id); }
      else if (e.metaKey || e.ctrlKey || e.shiftKey || picked.size) { e.preventDefault(); toggle(el.dataset.id); }
      return;
    }
    if (!button) return;
    if ('folderMenu' in button.dataset) return folderMenu(button, JSON.parse(button.closest('[data-folder]').dataset.folder));
    if (button.dataset.toggle) return expand(button.dataset.toggle);
    actions[button.dataset.act]?.(button);
  };
  root.addEventListener('click', onClick);
  function expand(key, on = !open.has(key)) {
    if (on) open.add(key); else open.delete(key);
    try { localStorage.setItem('vm-open-folders', JSON.stringify([...open])); } catch { /* storage blocked */ }
    const button = root.querySelector(`[data-toggle="${CSS.escape(key)}"]`);
    button?.closest('.tree-node').classList.toggle('open', on); button?.setAttribute('aria-expanded', on);
    lastTree = treeHtml();
  }
  const onContext = (e) => {
    const el = e.target.closest('.vcard, [data-folder]'), at = { x: e.clientX, y: e.clientY }, place = el?.dataset.folder ? JSON.parse(el.dataset.folder) : [];
    if (el?.dataset.id) videoMenu(at, store.projects.find((p) => p.id === el.dataset.id));
    else if (place.length) folderMenu(at, place, el);
    else menu(at, [...newItems(), '-',
      ...(here.length ? [{ label: 'Show in folder', icon: 'export', run: actions.finder }] : []),
      ...(cardIds().length ? [{ label: 'Select all videos', icon: 'check', key: `${MOD}A`, run: selectAll }] : []),
      { label: 'Search', icon: 'search', key: `${MOD}K`, run: search }], { title: here.at(-1) || 'VibeMotion' });
  };
  root.addEventListener('contextmenu', onContext);
  const onKey = (e) => {
    if (document.querySelector('.modal-back') || menuOpen()) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 'k') { e.preventDefault(); search(); return; }
    if (e.target.matches('input, textarea, select')) return;
    if (k === '/' && !mod) { e.preventDefault(); search(); }
    if (mod && k === 'a' && view !== 'organize') { e.preventDefault(); selectAll(); }
    if (k === 'escape' && picked.size) clearPicks();
    if ((k === 'delete' || k === 'backspace') && picked.size) { e.preventDefault(); remove(chosen()); }
  };
  document.addEventListener('keydown', onKey);

  // Press: hold a card to select it, or drag across empty space to select a group.
  let press = null;
  const endPress = () => { if (!press) return; clearTimeout(press.timer); press.el?.classList.remove('holding'); press.box?.remove(); if (press.box) skipClick = true; press = null; };
  main.addEventListener('pointerdown', (e) => {
    skipClick = false; if (e.button !== 0 || e.ctrlKey || view === 'organize') return;
    const el = e.target.closest('.vcard'), at = { x: e.clientX, y: e.clientY };
    if (el && !e.target.closest('button')) {
      press = { ...at, el }; el.classList.add('holding');
      press.timer = setTimeout(() => { const id = el.dataset.id; endPress(); skipClick = true; toggle(id); }, 450);
    } else if (!e.target.closest('a, button, input, select, .fcard, .vcard') && e.offsetX < main.clientWidth) press = { ...at, keep: e.shiftKey || e.metaKey ? new Set(picked) : new Set(), scroll: main.scrollTop };
  });
  const onMove = (e) => {
    if (!press) return;
    if (press.el) { if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) endPress(); return; }
    if (!press.box) { if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6) return; press.box = document.createElement('div'); press.box.className = 'lasso'; root.appendChild(press.box); getSelection()?.removeAllRanges(); }
    const y0 = press.y - (main.scrollTop - press.scroll), l = Math.min(press.x, e.clientX), t = Math.min(y0, e.clientY), w = Math.abs(e.clientX - press.x), h = Math.abs(e.clientY - y0);
    press.box.style.cssText = `left:${l}px;top:${t}px;width:${w}px;height:${h}px`;
    picked.clear(); press.keep.forEach((id) => picked.add(id));
    main.querySelectorAll('.vcard').forEach((el) => { const r = el.getBoundingClientRect(); if (r.left < l + w && r.right > l && r.top < t + h && r.bottom > t) picked.add(el.dataset.id); });
    syncPicks();
  };
  const onUp = () => { if (press && !press.el && !press.box && picked.size) clearPicks(); endPress(); setTimeout(() => { skipClick = false; }, 0); };
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', endPress);

  // Hover: move across a thumbnail to scrub through the video.
  main.addEventListener('pointermove', (e) => {
    const el = e.target.closest('[data-scrub]'); if (!el || press) return;
    const p = store.projects.find((x) => x.id === el.closest('.vcard').dataset.id), s = p?.video?.sprite, img = $('.vt-img', el); if (!s || !img) return;
    const r = el.getBoundingClientRect(), at = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)), i = Math.min(s.count - 1, Math.floor(at * s.count));
    el.style.setProperty('--at', at);
    const url = `/media/${p.latestVersionId}/${s.file}`;
    if (el.dataset.scrub !== 'on') { if (el.dataset.scrub) return; el.dataset.scrub = 'wait'; const pre = new Image(); pre.onload = () => { el.dataset.scrub = 'on'; }; pre.src = url; return; }
    img.style.cssText = `--ar:${p.video.width / p.video.height};${tileStyle(url, s, i)}`;
  });
  main.addEventListener('pointerout', (e) => {
    const el = e.target.closest('[data-scrub="on"]'); if (!el || el.contains(e.relatedTarget)) return;
    const p = store.projects.find((x) => x.id === el.closest('.vcard').dataset.id), img = $('.vt-img', el);
    if (p && img) img.style.cssText = `${image(p)};--ar:${p.video.width / p.video.height}`;
  });

  // ---------- drag and drop ----------
  const targetOf = (e) => e.target.closest?.('.vcard') || (store.library.organized && e.target.closest?.('[data-folder]')) || null;
  let spring = 0, over = null, dragging = [];
  const markDrop = (el) => {
    if (el === over) return; clearTimeout(spring); over?.classList.remove('drop-on'); over = el; el?.classList.add('drop-on');
    const key = el?.classList.contains('tree-item') && $('[data-toggle]', el)?.dataset.toggle;
    if (key && !open.has(key)) spring = setTimeout(() => expand(key, true), 550); // hold over a closed folder to open it
  };
  const events = {
    dragstart: (e) => {
      const el = e.target.closest?.('.vcard'); if (!el || busy) return; endPress();
      if (!picked.has(el.dataset.id) && picked.size) clearPicks();
      dragging = picked.size ? chosen() : store.projects.filter((p) => p.id === el.dataset.id);
      e.dataTransfer.setData(DRAG, el.dataset.id); e.dataTransfer.effectAllowed = 'move';
      const ghost = document.createElement('div'); ghost.className = 'drag-ghost'; ghost.innerHTML = `<i ${dragging[0].thumb ? `style="${image(dragging[0])}"` : ''}></i><span>${esc(dragging.length > 1 ? plural(dragging.length, 'video') : dragging[0].name)}</span>`;
      document.body.appendChild(ghost); e.dataTransfer.setDragImage(ghost, 24, 24); setTimeout(() => ghost.remove(), 0);
      requestAnimationFrame(() => { document.body.classList.add('dragging-video'); dragging.forEach((p) => $(`.vcard[data-id="${p.id}"]`, main)?.classList.add('dragging')); });
    },
    dragend: () => { markDrop(null); document.body.classList.remove('dragging-video'); root.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging')); },
    dragover: (e) => {
      const file = e.dataTransfer.types.includes('Files'), own = e.dataTransfer.types.includes(DRAG); if (!file && !own) return;
      const el = targetOf(e); if (own && (!el || el.classList.contains('dragging'))) { markDrop(null); return; }
      e.preventDefault(); e.dataTransfer.dropEffect = file ? 'copy' : 'move'; markDrop(file && !el?.dataset.id ? null : el); $('#dropHint', root).classList.toggle('hidden', !file || !!el?.dataset.id);
    },
    dragleave: (e) => { if (!e.relatedTarget) { markDrop(null); $('#dropHint', root).classList.add('hidden'); } },
    drop: (e) => {
      const el = targetOf(e), file = e.dataTransfer.files[0], own = e.dataTransfer.types.includes(DRAG) && dragging.length; if (!file && !own) return;
      e.preventDefault(); events.dragend(); $('#dropHint', root).classList.add('hidden');
      const target = store.projects.find((p) => p.id === el?.dataset.id);
      if (file) { if (view === 'organize') return; if (target && isVideo(file)) upload(file, target.id); else chooseUpload(file); }
      else if (target) { if (dragging.length > 1) toast('Stack one video at a time.'); else if (target !== dragging[0]) openStacking(dragging[0], target, load); }
      else if (el?.dataset.folder) move(dragging, JSON.parse(el.dataset.folder));
    },
  };
  for (const [name, fn] of Object.entries(events)) window.addEventListener(name, fn);
  // Claude or Finder may have changed the library meanwhile.
  const onFocus = () => { if (store.loaded && view !== 'organize' && !menuOpen() && !document.querySelector('.modal-back')) load(); };
  window.addEventListener('focus', onFocus);

  // ---------- first setup ----------
  function organize() {
    const { library, projects } = store, plan = new Map(library.plan.map((i) => [i.id, i]));
    const rows = projects.map((p) => { const i = plan.get(p.id); return { p, name: i?.name || p.name, place: [0, 1, 2].map((n) => i?.place[n] || '') }; })
      .sort((a, b) => (!a.place[0]) - (!b.place[0]) || a.place.join('\0').localeCompare(b.place.join('\0'), undefined, { numeric: true }) || a.name.localeCompare(b.name, undefined, { numeric: true }) || a.p.createdAt - b.p.createdAt);
    let target = library.suggestedRoot, saveTimer, saving = Promise.resolve();
    const items = () => rows.map((r) => ({ id: r.p.id, name: r.name, place: r.place.map((s) => s.trim()) }));
    const problem = (r) => { const p = r.place.map((s) => s.trim()); return (p[1] && !p[0]) || (p[2] && !p[1]) ? 'Fill in the client and project first' : ''; };
    const lists = () => LEVELS.map((l, i) => `<datalist id="org-${l}">${[...new Set(rows.map((r) => r.place[i].trim()).concat(i === 2 ? ['Intro', 'Clips'] : []).filter(Boolean))].sort().map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`).join('');
    main.innerHTML = `<header class="lib-head"><div><h1>Organize library</h1><p class="lib-lead">Check where each video goes. Videos with the same folders and name become versions of one video. Nothing moves until you press Organize.</p></div></header>
      <div class="org-target"><span>${icon('folder', 16)}</span><div><small>Library folder</small><strong id="orgRoot"></strong></div><button class="btn sm" id="orgPick">Change…</button></div>
      <div class="org-bar"><label><input type="checkbox" id="orgAll"> <span id="orgCount"></span></label><div class="org-bulk hidden" id="orgBulk">${LEVELS.map((l) => `<input class="org-in" list="org-${l}" data-bulk="${l}" placeholder="${l[0].toUpperCase() + l.slice(1)}" aria-label="${l} for selected videos">`).join('')}<button class="btn sm" id="orgApply">Apply to selected</button></div></div>
      <div id="orgLists"></div><div class="org-table" id="orgRows"><div class="org-row org-th"><span></span><span></span><span>Video</span><span>Client</span><span>Project</span><span>Section</span><span></span></div>${rows.map((r, i) => `<div class="org-row" data-row="${i}"><input type="checkbox" aria-label="Select ${esc(r.p.name)}"><span class="org-thumb" ${r.p.thumb ? `style="${image(r.p)}"` : ''}></span><span class="org-name"><input class="org-in" data-f="name" aria-label="Video name" value="${esc(r.name)}"><small>${r.name === r.p.name ? '' : `was ${esc(r.p.name)} · `}${plural(r.p.versionCount, 'version')} · ${r.p.source ? 'code' : 'video file'} · <a href="#/p/${r.p.latestVersionId}" target="_blank">open</a></small></span>${LEVELS.map((l, n) => `<input class="org-in" data-f="${n}" list="org-${l}" aria-label="${l}" value="${esc(r.place[n])}" placeholder="${n ? '' : 'Inbox'}">`).join('')}<span class="org-note"></span></div>`).join('')}</div>
      <footer class="org-foot"><span id="orgSaved" class="muted"></span><div class="spacer"></div><button class="btn primary" id="orgGo">Organize ${plural(rows.length, 'video')}</button></footer>`;
    const table = $('#orgRows'), rowEls = [...table.querySelectorAll('[data-row]')], boxes = rowEls.map((el) => $('input[type=checkbox]', el));
    const refresh = () => {
      $('#orgRoot').textContent = target; $('#orgLists').innerHTML = lists();
      const groups = new Map();
      rows.forEach((r) => { if (r.place[0].trim()) { const key = [...r.place, r.name].map((s) => s.trim().toLowerCase()).join('\0'); r.key = key; groups.set(key, (groups.get(key) || 0) + 1); } else r.key = null; });
      rowEls.forEach((el, i) => { const bad = problem(rows[i]), n = rows[i].key ? groups.get(rows[i].key) : 1, note = $('.org-note', el); note.textContent = bad || (n > 1 ? `Stacks with ${n - 1} other${n > 2 ? 's' : ''}` : ''); note.classList.toggle('bad', !!bad); });
      const n = boxes.filter((b) => b.checked).length;
      $('#orgCount').textContent = n ? `${n} selected` : 'Select all'; $('#orgBulk').classList.toggle('hidden', !n); $('#orgAll').checked = n === rows.length;
      $('#orgGo').disabled = rows.some(problem);
    };
    const savePlan = () => { clearTimeout(saveTimer); saving = api('PUT', '/api/library/plan', { items: items() }).then(() => { if (!dead) $('#orgSaved').textContent = 'List saved'; }).catch((e) => { if (!dead) $('#orgSaved').textContent = 'List not saved: ' + e.message; }); return saving; };
    const changed = () => { refresh(); $('#orgSaved').textContent = ''; clearTimeout(saveTimer); saveTimer = setTimeout(() => { if (!rows.some(problem)) savePlan(); }, 600); };
    table.oninput = (e) => { const i = e.target.closest('[data-row]')?.dataset.row, f = e.target.dataset.f; if (f === undefined) { refresh(); return; } if (f === 'name') rows[i].name = e.target.value; else rows[i].place[f] = e.target.value; changed(); };
    $('#orgAll').onchange = (e) => { boxes.forEach((b) => { b.checked = e.target.checked; }); refresh(); };
    $('#orgApply').onclick = () => {
      const bulk = LEVELS.map((l) => $(`[data-bulk="${l}"]`).value.trim());
      rowEls.forEach((el, i) => { if (boxes[i].checked) bulk.forEach((v, n) => { if (v) { rows[i].place[n] = v; $(`[data-f="${n}"]`, el).value = v; } }); });
      changed();
    };
    $('#orgPick').onclick = async () => { try { const folder = await chooseLocation(services, 'library'); if (folder && !dead) { target = folder; refresh(); } } catch (e) { toast(e.message, true); } };
    $('#orgGo').onclick = async () => {
      if (!await confirmBox(`Organize ${plural(rows.length, 'video')}?`, { text: `Files move into ${target}. You can undo this in Settings until you add or delete a version.`, action: 'Organize' })) return;
      const m = modal('<div class="m-head">Organizing your library</div><div class="m-body upload-body"><div class="progress wide"><div></div></div><p class="muted" role="status">Starting…</p></div>', 'uploading-modal');
      const watch = setInterval(async () => { const t = await api('GET', '/api/library/task').catch(() => ({})); if (t.total) { $('.progress div', m.el).style.width = Math.round(t.done / t.total * 100) + '%'; $('p', m.el).textContent = `${t.done} of ${t.total} items`; } }, 400);
      try { await savePlan(); const result = await api('POST', '/api/library/setup', { root: target, items: items() }); toast(result.copied ? 'Library organized. The originals are still in the old place.' : 'Library organized.'); location.hash = '#/'; }
      catch (e) { toast(e.message, true); }
      finally { clearInterval(watch); m.close(); }
    };
    refresh();
  }

  if (store.loaded && !store.library.outdated) { show(false); main.scrollTop = scrolls.get(route) || 0; }
  else main.innerHTML = `<header class="lib-head"><h1>${esc(here.at(-1) || 'Home')}</h1></header><div class="vgrid">${'<div class="skeleton"><i></i><b></b></div>'.repeat(8)}</div>`;
  load();
  return () => {
    scrolls.set(route, main.scrollTop); dead = true; clearTimeout(poll); clearTimeout(spring); endPress(); closeMenu(); events.dragend();
    root.removeEventListener('click', onClick); root.removeEventListener('contextmenu', onContext); document.removeEventListener('keydown', onKey);
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', endPress);
    window.removeEventListener('focus', onFocus); for (const [name, fn] of Object.entries(events)) window.removeEventListener(name, fn);
  };
}
