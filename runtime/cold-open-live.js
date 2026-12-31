// Runs inside a cold open film, right before its kit. The Captions tab sends the page as it would be saved; the type is swapped in place
// and the page's own script runs again, so an edit shows at once and the footage keeps standing. (bridge: command "film")
(() => {
  if (!window.gsap) return;
  const register = gsap.registerPlugin, TYPE = '.ln, .cap, .money, .bar, .shade';
  let draw = null, placed = new Map();
  // GSAP takes a plugin name only once, so the one it knows passes every frame on to the newest kit.
  gsap.registerPlugin = (...list) => { for (const p of list) if (p?.name !== 'coldopen') register.call(gsap, p); else { if (!draw) register.call(gsap, { ...p, render: (v) => frame(v) }); draw = p.render; } };
  const frame = (v) => {
    draw(v); const t = v * document.getElementById('root').dataset.duration + 0.0005;
    for (const e of placed.values()) { const s = +e.dataset.start; if (s >= 0) e.style.visibility = t >= s && t < s + +e.dataset.duration ? 'visible' : 'hidden'; }
  };
  function apply(html) {
    const page = new DOMParser().parseFromString(html, 'text/html'), root = document.getElementById('root'), isType = (e) => e.matches(TYPE) || !!e.querySelector(TYPE), next = new Map(), script = [...page.querySelectorAll('script:not([src])')].at(-1).textContent, calls = script.split('\n'); let last = null;
    if (!placed.size) for (const e of [...root.children]) if (isType(e)) e.remove();
    for (const e of page.getElementById('root').children) {
      if (!isType(e)) { last = (e.id && document.getElementById(e.id)) || last; continue; }
      const ids = [e, ...e.querySelectorAll('[id]')].map((x) => `"#${x.id}"`), key = e.outerHTML + calls.filter((c) => ids.some((i) => c.includes(i))).join('\n'), node = placed.get(key) || document.importNode(e, true);
      if ((last ? last.nextElementSibling : root.firstElementChild) !== node) last ? last.after(node) : root.prepend(node);
      next.set(key, node); last = node;
    }
    for (const [key, e] of placed) if (!next.has(key)) e.remove();
    placed = next;
    document.getElementById('box-colors')?.remove(); const colors = page.getElementById('box-colors'); if (colors) document.head.append(document.importNode(colors, true));
    for (const e of document.querySelectorAll('.cam')) e.style.cssText = page.getElementById(e.id)?.getAttribute('style') || '';
    const lines = window.__timelines, main = lines.main, before = draw;
    try { new Function(script)(); } catch (e) { draw = before; throw e; } finally { window.__timelines = lines; lines.main = main; }
    frame(main.time() / root.dataset.duration);
  }
  window.addEventListener('message', (event) => {
    if (event.source !== parent || typeof event.data?.film !== 'string') return;
    let error = null; try { apply(event.data.film); } catch (e) { error = e.message; }
    parent.postMessage({ filmDone: true, error }, '*');
  });
})();
