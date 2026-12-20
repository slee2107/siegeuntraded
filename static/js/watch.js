// Chrome and Edge can keep a handle to a folder between visits, so new matches
// show up without choosing it again. They refuse folders inside Program Files,
// so the ordinary folder picker stays the main way in.

const DB = "untraded-folder";
const STORE = "handle";
const MAX_ENTRIES = 20000; // someone picking a whole drive must not hang the page

export const supported = "showDirectoryPicker" in window && "indexedDB" in window;

function store(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => { open.result.close(); resolve(request.result); };
      transaction.onerror = () => { open.result.close(); reject(transaction.error); };
    };
  });
}

export const remembered = () => (supported ? store("readonly", (s) => s.get("replays")).catch(() => null) : null);
export const remember = (handle) => store("readwrite", (s) => s.put(handle, "replays")).catch(() => {});
export const forget = () => (supported ? store("readwrite", (s) => s.delete("replays")).catch(() => {}) : null);

// "granted", or "prompt" when the browser wants a click before reading it again.
export const permission = (handle) => handle.queryPermission({ mode: "read" });
export const askPermission = (handle) => handle.requestPermission({ mode: "read" });

// Every .rec file up to two folders down: the MatchReplay folder or the game folder.
export async function replayFiles(root) {
  const found = [];
  let seen = 0;
  async function walk(folder, path, depth) {
    for await (const entry of folder.values()) {
      if (++seen > MAX_ENTRIES) return;
      if (entry.kind === "directory") {
        if (depth < 2) await walk(entry, `${path}${entry.name}/`, depth + 1);
      } else if (/\.rec$/i.test(entry.name)) {
        try {
          const file = await entry.getFile();
          file.relPath = path + entry.name;
          found.push(file);
        } catch {
          // being written or just deleted by the game: the next look finds it
        }
      }
    }
  }
  await walk(root, `${root.name}/`, 0);
  return found;
}
