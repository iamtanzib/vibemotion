// Shared interface pieces: icons, dialogs, menus, tooltips and page transitions.
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const MOD = /Mac/.test(navigator.userAgent) ? '⌘' : 'Ctrl';

const P = {
  notes: 'M5 7h14M5 12h14M5 17h9', play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  vol: 'M4 9v6h4l5 4V5L8 9H4zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11', mute: 'M4 9v6h4l5 4V5L8 9H4zM17 9l5 6M22 9l-5 6',
  loop: 'M17 2l3 3-3 3M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 01-4 4H4',
  pen: 'M3 21l3.5-1 11-11-2.5-2.5-11 11L3 21zM15 5l2.5 2.5 1.5-1.5L16.5 3.5 15 5z',
  sketch: 'M4 4h12l4 4v12H4zM16 4v4h4M8 15c2-3 4 1 6-2', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z', trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', inbox: 'M4 13l3-8h10l3 8v6H4zM4 13h5l1 3h4l1-3h5', plus: 'M12 5v14M5 12h14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5', stack: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', dot: 'M12 12h.01',
  back: 'M15 6l-6 6 6 6', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  check: 'M5 12l5 5 9-10', fwd: 'M9 6l6 6-6 6', arrow: 'M5 12h14M13 6l6 6-6 6', compare: 'M3 5h8v14H3zM13 5h8v14h-8z', folder: 'M3 18V6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-3.5-3.5', more: 'M5 12h.01M12 12h.01M19 12h.01',
  down: 'M6 9l6 6 6-6', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', wipe: 'M4 5h16v14H4zM12 2v20',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11', redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13',
  mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3', export: 'M12 4v12M7 11l5 5 5-5M4 20h16', x: 'M6 6l12 12M18 6L6 18',
  help: 'M9 9a3 3 0 115 2.2c-1.2.9-2 1.5-2 2.8M12 18h.01', history: 'M4 12a8 8 0 108-8 8 8 0 00-6.5 3.3M5 3v5h5M12 8v4l3 2', link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1', color: 'M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.500 6-11 6-11z',
};
export const icon = (n, s = 18, fill = false) => `<svg aria-hidden="true" viewBox="0 0 24 24" width="${s}" height="${s}" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n]}"/></svg>`;
export const folderIcon = (s = 16) => `<svg aria-hidden="true" class="ficon" viewBox="0 0 24 24" width="${s}" height="${s}"><path class="fi-back" d="M2 7a3 3 0 013-3h3.600a3 3 0 012.100.900L12 6.200h7a3 3 0 013 3V12H2z"/><path class="fi-front" d="M2 11a2 2 0 012-2h16a2 2 0 012 2v6a3 3 0 01-3 3H5a3 3 0 01-3-3z"/></svg>`;
export const mark = '<svg class="mark" aria-hidden="true" viewBox="0 0 48 48"><path d="M15 9C23 14 31 19 39 24C31 29 23 34 15 39C15 34 15 29 15 24C15 19 15 14 15 9Z"/></svg>';
export const loader = (text = '', small = '') => `<div class="loader"><div class="loader-rail"><b></b></div>${text ? `<span>${text}</span>` : ''}${small ? `<small>${small}</small>` : ''}</div>`;

// One frame of a sheet of small pictures, as CSS.
export const tileStyle = (url, s, i) => `background-image:url('${url}');background-size:${s.cols * 100}% ${s.rows * 100}%;background-position:${(i % s.cols) / Math.max(1, s.cols - 1) * 100}% ${Math.floor(i / s.cols) / Math.max(1, s.rows - 1) * 100}%`;

// ---------- page transitions ----------
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let running = null;
export function swap(update, type = 'same') {
  if (!document.startViewTransition || document.hidden || calm()) { update(); return Promise.resolve(); }
  const html = document.documentElement; html.dataset.vt = type;
  const t = running = document.startViewTransition(update);
  t.ready.catch(() => {}); // skipped because a newer change replaced it
  t.updateCallbackDone.catch((e) => console.error(e));
  return t.finished.catch(() => {}).then(() => { if (running === t) { running = null; delete html.dataset.vt; } });
}
// Resolves once the page is not animating, so a refresh does not cut a transition short.
export const settled = () => running?.finished.catch(() => {});

// ---------- toasts ----------
const leave = (el) => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
export function toast(msg, err = false, action) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : ''); t.setAttribute('role', err ? 'alert' : 'status'); t.textContent = msg;
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { leave(t); action.run(); }; t.append(b); }
  $('#toasts').appendChild(t);
  setTimeout(() => leave(t), action ? 6000 : err ? 5000 : 2600);
}

// ---------- dialogs ----------
export function modal(html, cls = '') {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  const previousFocus = document.activeElement;
  document.body.appendChild(back);
  const locked = cls.includes('sketch') || cls.includes('uploading');
  const m = { el: back, onclose: null };
  // Other code looks for .modal-back to know a dialog is open, so a closing one gives the name up at once.
  m.close = () => { if (back.className !== 'modal-back') return; back.className = 'modal-out'; setTimeout(() => back.remove(), 180); if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); m.onclose?.(); };
  const dialog = back.querySelector('.modal');
  dialog.setAttribute('aria-label', back.querySelector('.m-head')?.textContent.trim() || 'Dialog');
  dialog.focus();
  back.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !locked) { e.preventDefault(); e.stopPropagation(); m.close(); }
    if (e.key === 'Tab') {
      const items = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), [href]')];
      const first = items[0], last = items.at(-1);
      if (!first) { e.preventDefault(); return; }
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { e.preventDefault(); first.focus(); }
    }
  });
  back.addEventListener('pointerdown', (e) => { if (e.target === back && !locked) m.close(); });
  return m;
}

// Press and hold to confirm. Works with a pointer, with Space or Enter held down, and with a screen reader's plain click.
export function holdButton(button, run, ms = 800) {
  let timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; button.classList.remove('held'); };
  const start = () => { if (timer || button.disabled) return; button.classList.add('held'); timer = setTimeout(() => { stop(); run(); }, ms); };
  button.style.setProperty('--hold', ms + 'ms');
  button.onpointerdown = (e) => { if (e.button === 0) start(); };
  button.onpointerup = button.onpointerleave = button.onpointercancel = button.onblur = stop;
  button.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) start(); } };
  button.onkeyup = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stop(); } };
  button.onclick = (e) => { if (e.detail === 0) run(); };
}

// Resolves true when confirmed, false when dismissed.
export function confirmBox(title, { text = '', action = 'Continue', danger = false, hold = false } = {}) {
  return new Promise((resolve) => {
    let answer = false;
    const m = modal(`<div class="m-head">${esc(title)}</div>${text ? `<div class="m-body confirm-text">${esc(text)}</div>` : ''}<div class="m-foot"><div class="spacer"></div><button class="btn" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'} ${hold ? 'hold' : ''}" data-yes><span>${hold ? 'Hold to ' + esc(action.toLowerCase()) : esc(action)}</span></button></div>`, 'confirm-modal');
    m.onclose = () => resolve(answer);
    const yes = () => { answer = true; m.close(); };
    $('[data-no]', m.el).onclick = m.close;
    if (hold) holdButton($('[data-yes]', m.el), yes); else $('[data-yes]', m.el).onclick = yes;
    $(hold ? '[data-no]' : '[data-yes]', m.el).focus();
  });
}
export function promptBox(title, { label = 'Name', action = 'Save', value = '' } = {}) {
  return new Promise((resolve) => {
    let answer = null;
    const m = modal(`<form><div class="m-head">${esc(title)}</div><div class="m-body upload-body"><label class="field-label">${esc(label)}<input name="v" maxlength="100" value="${esc(value)}" autocomplete="off"></label></div><div class="m-foot"><div class="spacer"></div><button type="button" class="btn" data-no>Cancel</button><button class="btn primary">${esc(action)}</button></div></form>`);
    m.onclose = () => resolve(answer);
    $('[data-no]', m.el).onclick = m.close;
    $('form', m.el).onsubmit = (e) => { e.preventDefault(); answer = $('input', m.el).value.trim() || null; m.close(); };
    $('input', m.el).select();
  });
}

// ---------- menus ----------
let popover = null;
export const menuOpen = () => !!popover;
export function closeMenu() { if (!popover) return; const p = popover; popover = null; p.anchor?.setAttribute?.('aria-expanded', 'false'); p.removeAttribute('role'); p.marked?.classList.remove('has-menu'); if (p.contains(document.activeElement)) document.activeElement.blur(); leave(p); }
// at: a button, or { x, y } for a right-click menu. mark: the element the menu is about, kept highlighted while it is open.
export function menu(at, items, { title = '', html = '', mark: marked = null, cls = '' } = {}) {
  closeMenu();
  const button = at instanceof Element ? at : null;
  const pop = popover = document.createElement('div'); pop.className = `popmenu ${cls}`; pop.marked = marked; marked?.classList.add('has-menu'); pop.setAttribute('role', 'menu'); pop.anchor = button;
  pop.innerHTML = (title ? `<div class="pop-head">${html}<strong>${esc(title)}</strong></div>` : '') + items.map((it, i) => (it === '-' ? '<hr>' : it.swatches ? `<div class="pop-swatches" role="group" aria-label="${esc(it.label)}">${it.swatches.map((s, n) => `<button role="menuitemradio" aria-checked="${n === it.on}" data-i="${i}" data-n="${n}" aria-label="${esc(s.name)}" title="${esc(s.name)}" style="${s.style}"></button>`).join('')}</div>`
    : `<button role="menuitem${it.on === undefined ? '' : 'radio'}" ${it.on === undefined ? '' : `aria-checked="${it.on}"`} data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.html || icon(it.icon, 16)}<span>${esc(it.label)}${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</span>${it.key ? `<kbd>${it.key}</kbd>` : ''}</button>`)).join('');
  document.body.appendChild(pop);
  button?.setAttribute('aria-expanded', 'true');
  const b = button ? button.getBoundingClientRect() : { left: at.x, right: at.x + pop.offsetWidth, top: at.y, bottom: at.y - 4 };
  const w = pop.offsetWidth, h = pop.offsetHeight, up = b.bottom + h + 12 > innerHeight && b.top > h + 12, right = b.left + w > innerWidth - 8;
  pop.style.left = Math.max(8, right ? Math.min(b.right, innerWidth - 8) - w : b.left) + 'px';
  pop.style.top = Math.max(8, up ? b.top - h - 6 : Math.min(b.bottom + 6, innerHeight - h - 8)) + 'px';
  pop.style.transformOrigin = `${up ? 'bottom' : 'top'} ${right ? 'right' : 'left'}`;
  const buttons = [...pop.querySelectorAll('button')]; buttons[0]?.focus({ preventScroll: true });
  pop.onclick = (e) => { const el = e.target.closest('[data-i]'); if (el) { const it = items[el.dataset.i]; closeMenu(); if (button?.isConnected) button.focus({ preventScroll: true }); it.run(+el.dataset.n); } };
  pop.onpointermove = (e) => { const el = e.target.closest('button'); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); };
  pop.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(); if (button?.isConnected) button.focus(); }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (step) { e.preventDefault(); buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length].focus(); }
  };
}
document.addEventListener('pointerdown', (e) => { if (popover && !popover.contains(e.target) && !popover.anchor?.contains(e.target)) closeMenu(); }, true);
// Right-click shows our menus. Each screen adds its own; text fields keep the browser's, which has paste and spelling.
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest?.('textarea, [contenteditable=true], input:not([type=range], [type=checkbox])')) { e.stopPropagation(); return; }
  e.preventDefault();
  const selected = getSelection(), text = selected.toString();
  if (!text.trim() || !selected.containsNode(e.target, true)) return;
  e.stopPropagation();
  menu({ x: e.clientX, y: e.clientY }, [{ label: 'Copy', icon: 'copy', key: `${MOD}C`, run: () => navigator.clipboard.writeText(text).catch((err) => toast(err.message, true)) }]);
}, true);
window.addEventListener('blur', closeMenu);
window.addEventListener('resize', closeMenu);

// ---------- tooltips: every title="Name (Key)" becomes a styled hint ----------
const tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('aria-hidden', 'true'); document.body.appendChild(tip);
let tipFor = null, tipTimer = 0, tipSeen = 0;
function hideTip() {
  clearTimeout(tipTimer); if (!tipFor) return;
  if (tip.classList.contains('show')) tipSeen = Date.now();
  if (!tipFor.el.title) tipFor.el.title = tipFor.text;
  tipFor = null; tip.classList.remove('show');
}
document.addEventListener('pointerover', (e) => {
  const el = e.target.closest?.('[title]');
  if (tipFor?.el.contains(e.target) && !el) return;
  hideTip(); if (!el || e.pointerType === 'touch' || el.tagName === 'IFRAME') return;
  tipFor = { el, text: el.title }; el.removeAttribute('title');
  tipTimer = setTimeout(() => {
    if (!tipFor || !el.isConnected) return hideTip();
    const [, name, key] = tipFor.text.match(/^(.*?)(?:\s\(([^()]{1,14})\))?$/s) || [0, tipFor.text];
    tip.innerHTML = esc(name) + (key ? `<kbd>${esc(key)}</kbd>` : '');
    const r = el.getBoundingClientRect(), side = el.closest('.rail'), w = tip.offsetWidth, h = tip.offsetHeight;
    const top = side ? r.top + r.height / 2 - h / 2 : r.top - h - 8 < 4 ? r.bottom + 8 : r.top - h - 8;
    tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, side ? r.right + 10 : r.left + r.width / 2 - w / 2)) + 'px'; tip.style.top = top + 'px';
    tip.classList.add('show');
  }, Date.now() - tipSeen < 400 ? 40 : 450);
});
for (const type of ['pointerdown', 'keydown', 'wheel', 'dragstart']) document.addEventListener(type, hideTip, { capture: true, passive: true });
document.documentElement.addEventListener('pointerleave', hideTip);
