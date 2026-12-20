// One r6-dissect (WebAssembly) instance. Gets the bytes of a .rec file, answers
// with {json} or {error}. A classic worker, because wasm_exec.js is a classic script.
/* global Go */
importScripts("wasm_exec.js");

const ready = (async () => {
  const go = new Go();
  const response = await fetch("r6dissect.wasm");
  if (!response.ok) throw new Error(`could not download the parser (${response.status})`);
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), go.importObject);
  go.run(instance); // returns once the Go program has registered r6dissectParse
})();

self.onmessage = async ({ data }) => {
  try {
    await ready;
    // A fatal error inside the Go program ends it and leaves no result behind.
    const result = self.r6dissectParse(new Uint8Array(data));
    self.postMessage(result || { error: "the parser stopped on this file", crashed: true });
  } catch (error) {
    // The Go runtime cannot continue after a crash: the pool replaces this worker.
    self.postMessage({ error: String(error?.message || error), crashed: true });
  }
};
