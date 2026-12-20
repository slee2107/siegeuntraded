// The website's replacement for frontend/js/transport.js: the same API, answered
// inside the browser. Replays are read here and never sent anywhere.
import { h } from "./dom.js";
import * as watch from "./watch.js";

const MAX_REC_BYTES = 80 * 1024 * 1024;
const MAX_REPLAYS = 150;
const MATCH_FOLDER = /(^|\/)Match-[^/]*\/[^/]+\.rec$/i;
const PARSERS = Math.max(1, Math.min((navigator.hardwareConcurrency || 4) - 2,
  (navigator.deviceMemory || 8) <= 4 ? 1 : 3));
const IDLE_MS = 15000; // then the parser workers are closed to give their memory back
const RESCAN_MS = 10000;
const PARSE_TIMEOUT_MS = 90000; // per round, like the local app

// --- the analyzer worker -----------------------------------------------------

const engine = new Worker(new URL("./engine-worker-70166f130725.js", import.meta.url), { type: "module" });
const waiting = new Map();
let calls = 0;
let broken = "";

engine.onmessage = ({ data }) => {
  if (data.ready) {
    document.getElementById("boot")?.remove();
    // Only now that everything has been downloaded once: keep it for offline use.
    navigator.serviceWorker?.register(new URL("../../sw.js", import.meta.url))
      .catch(() => {}); // the site works without it
  } else if (data.id === undefined) {
    fail(data.failure);
  } else {
    const call = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.failure) call?.reject(new Error(data.failure));
    else call?.resolve(data.result);
  }
};
engine.onerror = () => fail("The analyzer could not start. This site needs a current browser.");

function fail(message) {
  broken = message;
  waiting.forEach((call) => call.reject(new Error(message)));
  waiting.clear();
}

function ask(op, args, transfer = []) {
  if (broken) return Promise.reject(new Error(broken));
  return new Promise((resolve, reject) => {
    waiting.set(++calls, { resolve, reject });
    engine.postMessage({ id: calls, op, args }, transfer);
  });
}

async function api(method, url, body) {
  const reply = await ask("handle", { method, url, body });
  if (reply.status >= 400) throw new Error(reply.body.detail);
  return reply.body;
}

// --- parser workers ----------------------------------------------------------

const idle = [];
const queue = [];
let running = 0;
let closing = 0;

// The file is read only once a parser is free, so a big selection never sits in memory.
function parseFile(file) {
  return new Promise((resolve) => {
    queue.push({ file, resolve });
    pump();
  });
}

function pump() {
  while (queue.length && running < PARSERS) {
    const { file, resolve } = queue.shift();
    const worker = idle.pop() || new Worker(new URL("../../parser/parser-worker.js", import.meta.url));
    running += 1;
    clearTimeout(closing);
    let finished = false;
    const done = (result, reusable) => {
      if (finished) return;
      finished = true;
      clearTimeout(limit);
      running -= 1;
      if (reusable) idle.push(worker);
      else worker.terminate();
      if (!running && !queue.length) closing = setTimeout(() => idle.splice(0).forEach((w) => w.terminate()), IDLE_MS);
      resolve(result);
      pump();
    };
    // A damaged file could make the parser loop: give up and replace the worker.
    const limit = setTimeout(() => done({ error: "the parser timed out" }, false), PARSE_TIMEOUT_MS);
    worker.onmessage = ({ data }) => done(data, !data.crashed);
    worker.onerror = () => done({ error: "the parser could not run" }, false);
    file.arrayBuffer().then((bytes) => worker.postMessage(bytes, [bytes]),
      () => done({ error: "could not read the file" }, true));
  }
}

// files: [{name, size, arrayBuffer()}] -> what the analyzer expects, in file order.
async function parseFiles(files) {
  const results = await Promise.all(files.map(async (file) => {
    if (file.size > MAX_REC_BYTES) return { name: file.name, error: "file is too large" };
    return { name: file.name, ...(await parseFile(file)) };
  }));
  return {
    files: results.filter((r) => r.json).map((r) => ({ name: r.name, json: r.json })),
    errors: results.filter((r) => !r.json)
      .map((r) => ({ file: r.name, error: `not a supported replay (${String(r.error).slice(0, 160)})` })),
  };
}

// --- the replay folder -------------------------------------------------------

const pathOf = (file) => file.webkitRelativePath || file.relPath || file.name;
let folderFiles = new Map(); // folder id -> [File]

// --- the remembered folder ---------------------------------------------------

let watched = null; // the folder handle, once the user asked us to keep watching
let allowed = false;
let scanned = 0;
let restoring = null;

async function connectFiles(files) {
  const byPath = new Map(files.filter((f) => /\.rec$/i.test(f.name)).map((f) => [pathOf(f), f]));
  const listing = [...byPath].map(([path, f]) => [path, f.size, f.lastModified / 1000]);
  const folders = await ask("connect", { listing: JSON.stringify(listing) });
  folderFiles = new Map(Object.entries(folders).map(([id, paths]) => [id, paths.map((p) => byPath.get(p))]));
}

// Look in the watched folder again, so a match just played appears by itself.
async function rescan() {
  restoring ??= (async () => {
    watched = await watch.remembered();
    allowed = Boolean(watched) && (await watch.permission(watched)) === "granted";
  })().catch(() => { watched = null; });
  await restoring;
  if (!watched || !allowed || Date.now() - scanned < RESCAN_MS) return;
  scanned = Date.now();
  try {
    await connectFiles(await watch.replayFiles(watched));
  } catch (error) {
    console.warn(error); // moved or deleted: the card offers to choose again
    allowed = false;
  }
}

async function useWatched(handle, reload) {
  watched = handle;
  allowed = true;
  scanned = 0;
  restoring = Promise.resolve();
  await rescan();
  await reload();
}

async function watchFolder(reload) {
  let handle;
  try {
    handle = await window.showDirectoryPicker({ id: "match-replay" });
  } catch {
    return; // closed, or the browser refused that folder and already said so
  }
  await watch.remember(handle);
  await useWatched(handle, reload);
}

async function reconnect(reload) {
  if ((await watch.askPermission(watched)) === "granted") await useWatched(watched, reload);
}

function watchControls(connected, reload) {
  if (!watch.supported) return null;
  if (watched && !allowed) {
    return h("button", { type: "button", class: "btn btn-primary", onclick: () => reconnect(reload) },
      `Reconnect ${watched.name}`);
  }
  return !watched && h("button", { type: "button", class: "btn", onclick: () => watchFolder(reload),
    title: "New matches then appear by themselves. Browsers do not allow this for folders inside Program Files." },
    connected ? "Keep watching a folder" : "Choose and keep watching");
}

export const web = {
  // True if these look like the game's match folders (more than one match).
  isReplayFolder(files) {
    const matches = new Set(files.map(pathOf).filter((p) => MATCH_FOLDER.test(p)).map((p) => p.split("/").at(-2)));
    return matches.size > 1;
  },

  // A folder chosen by hand replaces the watched one.
  async connect(files) {
    watched = null;
    restoring = Promise.resolve();
    await watch.forget();
    await connectFiles(files);
  },

  folderCard(library, saved, reload) {
    const connected = library.matches.length > 0;
    const watching = watched && allowed;
    const pick = () => document.getElementById("input-folder").click();
    return h("div", { class: "card space-y-2" },
      h("h2", { class: "card-title" }, saved > 0 && !connected ? "Played since your last visit?" : "Your replays"),
      h("p", { class: "small" }, watching
        ? `Watching ${watched.name} (${library.matches.length} matches found). New matches appear here by themselves.`
        : watched
          ? `Click to let the page read ${watched.name} again and add your new matches.`
          : connected
        ? `Reading ${library.roots.join(" · ")} (${library.matches.length} matches found). Choose it again after you play to pick up new matches.`
        : saved > 0
          ? `Choose your MatchReplay folder again to add your new matches.${watch.supported
            ? " Or use “Choose and keep watching” once, and the page will remember it."
            : " This browser cannot remember it."}`
          : "Choose your MatchReplay folder to analyze every match the game saved. It is inside the game's install folder, for example:"),
      !connected && !saved && !watched && h("p", { class: "muted small" }, h("code", {},
        "Steam\\steamapps\\common\\Tom Clancy's Rainbow Six Siege\\MatchReplay")),
      h("div", { class: "flex flex-wrap gap-2" },
        h("button", { type: "button", class: connected || watched ? "btn" : "btn btn-primary", onclick: pick },
          connected || watched ? "Choose a folder again" : "Choose MatchReplay folder"),
        watchControls(connected, reload)),
      h("p", { class: "muted small" },
        "Your browser may call this an “upload”. The files are read on this device and are not sent anywhere. " +
        "Results are saved in this browser only."));
  },

  dataActions(saved) {
    return saved > 0 && h("button", { type: "button", class: "btn", onclick: clearData }, "Delete my saved data");
  },
};

async function clearData() {
  if (!window.confirm("Delete every saved match and note from this browser? Your replay files are not touched.")) return;
  await api("POST", "/api/data/clear");
  await watch.forget();
  location.reload();
}

// Ask the browser not to throw the history away when the disk fills up.
let kept = false;
async function keepData() {
  if (kept) return;
  kept = true;
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // not offered here; the data is saved all the same
  }
}

// --- the API -----------------------------------------------------------------

async function uploadedFiles(form) {
  const files = [];
  for (const file of form.getAll("files")) {
    if (!/\.zip$/i.test(file.name)) {
      files.push(file);
      continue;
    }
    const bytes = await file.arrayBuffer();
    const unzipped = await ask("unzip", { bytes, name: file.name }, [bytes]);
    if (unzipped.error) throw new Error(unzipped.error);
    files.push(...unzipped.files.map((f) => ({ name: f.name, size: f.bytes.byteLength, arrayBuffer: async () => f.bytes })));
  }
  if (files.length > MAX_REPLAYS) {
    throw new Error(`Too many replay files (limit ${MAX_REPLAYS}). Use "Open folder" on your MatchReplay folder instead.`);
  }
  return files;
}

export async function request(url, options = {}) {
  const method = options.method || "GET";
  const found = url.match(/^\/api\/library\/([^/]+)\/import$/);
  if (found) {
    const files = folderFiles.get(found[1]);
    if (!files) throw new Error("Choose your MatchReplay folder again to read that match.");
    const saved = await api(method, url, JSON.stringify(await parseFiles(files)));
    keepData();
    return saved;
  }
  if (url === "/api/upload") {
    const analysis = await api(method, url, JSON.stringify(await parseFiles(await uploadedFiles(options.body))));
    keepData();
    return analysis;
  }
  if (url === "/api/library" && method === "GET") await rescan();
  if (url === "/api/sample") {
    const demo = await fetch(new URL("../../demo.json", import.meta.url));
    return api(method, url, await demo.text());
  }
  return api(method, url, options.body);
}
