// One list picker: search everything (⌘K), move videos to a folder, or choose a video to stack onto.
import { modal, esc, icon, $ } from './ui.js';

// items(query) returns [{ label, hint, group, icon, html, thumb, run }]; it runs again on every keystroke.
export function openPalette({ placeholder, items, empty = 'Nothing found' }) {
  document.querySelector('.modal-back:has(.palette)')?.remove();
  const m = modal(`<div class="pal-head">${icon('search', 18)}<input id="palInput" role="combobox" aria-expanded="true" aria-controls="palList" aria-label="${esc(placeholder)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false"><kbd>esc</kbd></div><div class="pal-list" id="palList" role="listbox"></div>`, 'palette');
  const input = $('input', m.el), list = $('.pal-list', m.el);
  let shown = [], at = 0;
  const point = (n, scroll = true) => {
    at = n; const rows = [...list.querySelectorAll('.pal-row')];
    rows.forEach((el, i) => { el.classList.toggle('on', i === at); el.setAttribute('aria-selected', i === at); });
    if (rows[at]) { input.setAttribute('aria-activedescendant', rows[at].id); if (scroll) rows[at].scrollIntoView({ block: 'nearest' }); }
  };
  const draw = () => {
    shown = items(input.value.trim()); let group;
    list.innerHTML = shown.map((it, i) => `${it.group !== group ? `<div class="pal-group">${esc(group = it.group)}</div>` : ''}<div class="pal-row" role="option" id="pal-${i}" data-i="${i}">${it.thumb !== undefined ? `<span class="pal-thumb" ${it.thumb}></span>` : `<span class="pal-icon">${it.html || icon(it.icon, 16)}</span>`}<span class="pal-label">${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</div>`).join('') || `<div class="pal-empty">${esc(empty)}</div>`;
    point(0);
  };
  const run = (i) => { const it = shown[i]; if (it) { m.close(); it.run(); } };
  input.oninput = draw;
  input.onkeydown = (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && shown.length) { e.preventDefault(); point((at + step + shown.length) % shown.length); }
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(at); }
  };
  list.onpointermove = (e) => { const i = e.target.closest('.pal-row')?.dataset.i; if (i !== undefined && +i !== at) point(+i, false); };
  list.onclick = (e) => { const i = e.target.closest('.pal-row')?.dataset.i; if (i !== undefined) run(+i); };
  draw(); input.focus();
  return m;
}
