// Keeps the whole site on the visitor's device, so it opens at once and works
// offline. scripts/build_web.py fills in the version and the file list.
const VERSION = "b1791de92279c238";
const FILES = [
  "./",
  "apple-touch-icon.png",
  "demo.json",
  "icon-192.png",
  "icon-512.png",
  "index.html",
  "manifest.webmanifest",
  "parser/parser-worker.js",
  "parser/r6dissect.wasm",
  "parser/wasm_exec.js",
  "py/backend-28ee78405904.zip",
  "pyodide/pyodide-lock.json",
  "pyodide/pyodide.asm.mjs",
  "pyodide/pyodide.asm.wasm",
  "pyodide/pyodide.mjs",
  "pyodide/python_stdlib.zip",
  "static/css/app.css",
  "static/css/tokens.css",
  "static/css/utilities.css",
  "static/icon.svg",
  "static/js/app.js",
  "static/js/busy.js",
  "static/js/cardimage.js",
  "static/js/career.js",
  "static/js/charts.js",
  "static/js/cloud.js",
  "static/js/data.js",
  "static/js/dom.js",
  "static/js/engine-worker-28ee78405904.js",
  "static/js/export.js",
  "static/js/graph.js",
  "static/js/home.js",
  "static/js/live.js",
  "static/js/notes.js",
  "static/js/overview.js",
  "static/js/players.js",
  "static/js/reportcard.js",
  "static/js/rounds.js",
  "static/js/stats.js",
  "static/js/transport.js",
  "static/js/trends.js",
  "static/js/watch.js",
  "static/vendor/chart-4.4.4.umd.js",
  "static/vendor/chart.js.LICENSE.md",
  "static/vendor/figtree-latin-ext.woff2",
  "static/vendor/figtree-latin.woff2",
  "static/vendor/figtree.LICENSE",
  "static/vendor/tailwindcss.LICENSE"
];
const CACHE = `untraded-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    // "no-cache" asks the server whether the copy just downloaded is current,
    // so nothing is fetched twice and nothing stale is kept.
    cache.addAll(FILES.map((file) => new Request(file, { cache: "no-cache" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("untraded-") && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // A new version takes over once every tab of the old one is closed, so one
    // page never mixes files from two builds.
    const found = await cache.match(request, { ignoreSearch: request.mode === "navigate" });
    return found || fetch(request);
  })());
});
