// Notes that have not reached the computer yet are kept in this browser, so a lost signal or a closed tab loses nothing.
// Only the changes are kept: they are put on top of the notes the computer has by then.
export const snapshot = (notes) => new Map(notes.map((c) => [c.id, JSON.stringify(c)]));

export function changesSince(saved, notes) {
  const ids = new Set(notes.map((c) => c.id));
  const changed = notes.filter((c) => saved.get(c.id) !== JSON.stringify(c)), removed = [...saved.keys()].filter((id) => !ids.has(id));
  return changed.length || removed.length ? { changed, removed } : null;
}

export function applyChanges(notes, { changed, removed }) {
  const at = (c) => c.updatedAt || c.createdAt || 0, mine = new Map(changed.map((c) => [c.id, c]));
  const merged = notes.filter((c) => !removed.includes(c.id)).map((c) => { const m = mine.get(c.id); mine.delete(c.id); return m && at(m) >= at(c) ? m : c; });
  return [...merged, ...mine.values()];
}

export const NOTES = 'vm-notes-', DRAFT = 'vm-draft-';
export function readKept(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
export function keep(key, value) {
  try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); return true; } catch { return false; } // storage blocked or full
}
export const keptIds = () => { try { return Object.keys(localStorage).filter((k) => k.startsWith(NOTES)).map((k) => k.slice(NOTES.length)); } catch { return []; } };
