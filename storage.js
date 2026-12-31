// Every folder VibeMotion saves to. Before a library folder is set up, data stays in the original layout next to the app.
const fs = require('fs');
const path = require('path');

const MARKER = 'library.json'; // identifies a VibeMotion library folder
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function createStorage(dataDir, initial = {}) {
  let at = {};
  const pick = (organized, original) => (at.libraryDir ? path.join(at.libraryDir, 'System', organized) : path.join(dataDir, original));
  const storage = {
    dataDir,
    use(next) { at = { libraryDir: next.libraryDir || '', rendersDir: next.rendersDir || '', cacheDir: next.cacheDir || '' }; },
    get organized() { return !!at.libraryDir; },
    get root() { return at.libraryDir || dataDir; },
    get rendersDir() { return at.rendersDir; }, // empty: each video's own Renders folder
    get customCache() { return at.cacheDir; },
    get projects() { return path.join(dataDir, 'projects'); }, // original layout only
    get reviews() { return path.join(dataDir, 'reviews'); }, // original layout only
    get clients() { return path.join(at.libraryDir, 'Clients'); },
    get inbox() { return path.join(at.libraryDir, 'Inbox'); },
    get deleted() { return path.join(at.libraryDir, 'Deleted'); },
    get objects() { return pick('Source Files', 'source-objects'); },
    get cache() { return at.cacheDir || pick('Cache', 'runtime-cache'); },
    get phoneCopies() { return path.join(storage.cache, 'Phone Copies'); }, // phone-copies.js
    get jobs() { return pick('Jobs', 'jobs'); },
    get temp() { return pick('Temp', 'runtime-cache/uploads'); },
    get templates() { return pick('caption-templates.json', 'caption-templates.json'); },
    get recent() { return pick('recent.json', 'recent.json'); },
    lock: '', // set while the whole library moves
    writers: 0, // uploads and code snapshots being saved
    checkWrite() { storage.check(); if (storage.lock) throw fail(`${storage.lock}. Try again when it has finished.`, 409); },
    // Never recreate the folders of a disconnected drive: the library would look empty and new work would go to the wrong disk.
    check() {
      if (at.libraryDir && !fs.existsSync(path.join(at.libraryDir, MARKER))) throw fail(`Library folder not found: ${at.libraryDir}. Reconnect its drive, or choose the folder again in Settings.`, 503);
    },
  };
  storage.use(initial);
  return storage;
}

module.exports = { createStorage, MARKER };
