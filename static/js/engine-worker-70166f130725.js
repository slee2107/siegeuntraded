// The analyzer: the app's Python code running in Pyodide, with its data folder
// kept in the browser's IndexedDB.
import { loadPyodide } from "../../pyodide/pyodide.mjs";

const site = new URL("../../", import.meta.url);

const boot = (async () => {
  const py = await loadPyodide({ indexURL: new URL("pyodide/", site).href });
  const response = await fetch(new URL("py/backend-70166f130725.zip", site));
  if (!response.ok) throw new Error(`could not download the analyzer (${response.status})`);
  py.unpackArchive(await response.arrayBuffer(), "zip", { extractDir: "/app" });
  py.FS.mkdirTree("/data");
  py.FS.mount(py.FS.filesystems.IDBFS, {}, "/data");
  py.runPython(`
import os, sys
os.environ["R6COACH_DATA_DIR"] = "/data"
sys.path.insert(0, "/app")
from backend import webapp
webapp.start()
`);
  return { py, webapp: py.pyimport("backend.webapp") };
})();

const sync = (py, populate) => new Promise((resolve, reject) => {
  py.FS.syncfs(populate, (error) => (error ? reject(error) : resolve()));
});

const operations = {
  // One request of the app's API. Other tabs may share the storage: hold a lock,
  // read what they wrote, and write back anything that changed.
  handle: (engine, { method, url, body }) => navigator.locks.request("r6coach-data", async () => {
    await sync(engine.py, true);
    const reply = engine.webapp.handle(method, url, body ?? null);
    if (method === "POST") await sync(engine.py, false);
    return JSON.parse(reply);
  }),
  connect: (engine, { listing }) => JSON.parse(engine.webapp.connect(listing)),
  unzip: (engine, { bytes, name }) => {
    const { FS } = engine.py;
    FS.writeFile("/tmp/upload.zip", new Uint8Array(bytes));
    const result = JSON.parse(engine.webapp.unpack("/tmp/upload.zip", name, "/tmp/unzipped"));
    FS.unlink("/tmp/upload.zip");
    if (result.error) return result;
    return { files: result.files.map(([original, path]) => {
      const content = FS.readFile(path);
      FS.unlink(path);
      return { name: original, bytes: content.buffer };
    }) };
  },
};

let turn = Promise.resolve(); // requests are answered one at a time, in order

self.onmessage = ({ data }) => {
  const { id, op, args } = data;
  turn = turn.then(async () => {
    try {
      const engine = await boot;
      const result = await operations[op](engine, args);
      const buffers = result?.files?.map?.((f) => f.bytes).filter(Boolean) ?? [];
      self.postMessage({ id, result }, buffers);
    } catch (error) {
      console.error(error);
      self.postMessage({ id, failure: `The analyzer failed: ${error?.message || error}` });
    }
  });
};

boot.then(() => self.postMessage({ ready: true }), (error) => {
  self.postMessage({ failure: `The analyzer could not start: ${error?.message || error}` });
});
