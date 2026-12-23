// Home screen: saved matches, progress, and matches found in the game's replay folder.
import { h, card, fmtPct, fmtNum, keepFocus } from "./dom.js";
import { dataCard } from "./data.js";
import { busy, idle } from "./busy.js";
import { liveStatus, paintLive, underWay } from "./live.js";

const AUTO_NEWEST = 200; // new matches among this many newest are analyzed without asking
const POLL_MS = 20000;
const PAGE = 5;
const MORE = 20; // rows added by each "Show more"
const AUTO_KEY = "r6coach.autoImport";

const share = (part, whole) => (whole ? Math.round((100 * part) / whole) : null);

// Figures over every saved match: only what the replays record.
function keyStats(history) {
  const mine = history.matches.filter((m) => m.yours);
  const rounds = history.rounds || [];
  if (!mine.length) return null;
  const deaths = rounds.filter((r) => r.died).length;
  const kills = rounds.reduce((total, r) => total + r.kills, 0);
  const won = mine.filter((m) => m.result === "win").length;
  const mistakes = mine.reduce((total, m) => total + m.leaks, 0);
  const figure = (label, value) => h("div", {}, h("div", { class: "stat-value num" }, value), h("div", { class: "stat-label" }, label));
  return card("Key stats", h("div", {},
    h("p", { class: "panel-note" }, history.saved > mine.length ? `Your newest ${mine.length} of ${history.saved} matches` : "Across your saved matches"),
    h("div", { class: "key-stats" },
      figure("K/D", fmtNum(deaths ? kills / deaths : kills)),
      figure("KOST", fmtPct(share(rounds.filter((r) => r.kost).length, rounds.length))),
      figure("Match win rate", fmtPct(share(won, mine.length))),
      figure("Rounds won", fmtPct(share(rounds.filter((r) => r.won).length, rounds.length))),
      figure("Survived", fmtPct(share(rounds.filter((r) => r.survived).length, rounds.length))),
      figure("Mistakes / match", fmtNum(mistakes / mine.length, 1)))));
}

const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};
const times = (count, word) => `${count} ${word}${count === 1 ? "" : "es"}`;

export function createHome({ root, welcome, live, openAdd, chooseFolder, request, openMatch, openRound, setStatus,
  navigate, site }) {
  const state = { library: null, history: null, view: "matches", queue: [], total: 0, done: 0, shown: PAGE, confirming: null, asideOpen: false, folderOpen: false, dataOpen: false, map: "" };
  const attempted = new Set(); // "id:signature" already sent for import in this session
  let running = false;
  let unreachable = false; // the last refresh failed, so its message is on screen
  let painted = "";
  let auto = localStorage.getItem(AUTO_KEY) !== "off";

  const visible = () => !root.closest("section").hidden;
  const address = () => "";

  async function load() {
    [state.library, state.history] = await Promise.all([request("/api/library"), request("/api/history")]);
    render();
    tell();
  }

  // Whether new matches will appear, shown above whichever screen is open.
  function tell() {
    if (!state.library || !state.history) return;
    const reload = () => { painted = ""; return refresh(); };
    paintLive(live, liveStatus({ library: state.library, saved: state.history.saved, matches: state.history.matches, site, auto, actions: {
      chooseAgain: chooseFolder,
      watch: () => site.watchFolder(reload),
      reconnect: () => site.reconnect(reload),
    } }), !visible());
  }

  async function show(changes) {
    Object.assign(state, changes);
    render();
  }

  async function refresh() {
    try {
      await load();
    } catch (error) {
      unreachable = true;
      setStatus(error.message, true);
      if (!state.library) {
        root.replaceChildren(h("div", { class: "skeleton" },
          h("button", { type: "button", class: "btn", onclick: refresh }, "Try again")));
      }
      return;
    }
    if (unreachable) {
      unreachable = false;
      setStatus("");
    }
    if (auto) {
      // A folder still being written is left for a later refresh.
      enqueue(state.library.matches.slice(0, AUTO_NEWEST).filter((m) => m.status === "new" && !m.settling));
    }
  }

  function enqueue(matches, force = false) {
    // The signature changes while the game is still writing a match, so it is read again.
    const fresh = matches.filter((m) => force || !attempted.has(`${m.id}:${m.signature}`));
    fresh.forEach((m) => attempted.add(`${m.id}:${m.signature}`));
    const ids = fresh.map((m) => m.id).filter((id) => !state.queue.includes(id));
    if (!ids.length) return;
    state.queue.push(...ids);
    state.total += ids.length;
    work();
  }

  async function work() {
    if (running) return;
    running = true;
    let failure = "";
    let failures = 0; // in a row
    let read = 0;
    while (state.queue.length) {
      busy("import", `Reading match ${state.done + 1} of ${state.total}. You can look around while this runs.`,
        state.done / state.total);
      render();
      const id = state.queue[0];
      try {
        await request(`/api/library/${id}/import`, { method: "POST" });
        failures = 0;
        read += 1;
      } catch (error) {
        failure = error.message;
        failures += 1;
      }
      state.queue.shift();
      state.done += 1;
      // Twice in a row means the parser or server is unavailable, not one bad folder.
      if (failures > 1) state.queue.length = 0;
      await load().catch((error) => { failure = error.message; state.queue.length = 0; });
    }
    running = false;
    state.total = state.done = 0;
    render();
    idle("import", read ? `Done: ${times(read, "match")} read.` : "");
    if (failure) setStatus(failure, true);
  }

  // The same look in the folder that happens by itself, but asked for and answered.
  async function checkNow() {
    const before = state.library.matches.length;
    busy("check", "Checking for new matches…");
    await refresh();
    const found = state.library.matches.length - before;
    idle("check", unreachable ? "" : found > 0 ? `${times(found, "new match")} found.` : "No new matches.");
  }

  async function action(url, options) {
    try {
      await request(url, options);
      await load();
    } catch (error) {
      setStatus(error.message, true);
    }
  }

  const saveFolder = (path) => action("/api/library/folder", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }),
  }).then(refresh);

  function savedRow(m) {
    // A round was saved moments ago, so there may be no result yet.
    const open = state.library.matches.some((f) => f.key === m.key && underWay(f));
    const chip = open ? "chip-medium" : m.result === "win" ? "chip-win" : m.result === "loss" ? "chip-loss" : "";
    const label = open ? "Score so far" : m.result === "win" ? "Victory" : m.result === "loss" ? "Defeat" : "Draw";
    const sure = state.confirming === m.key;
    return h("li", { class: `match-row ${open ? "" : m.result}` },
      h("button", { type: "button", class: "match-open", onclick: () => openMatch(m.id) },
        h("span", { class: "match-map" }, h("strong", {}, m.map), h("span", { class: "muted small" }, when(m.timestamp))),
        h("span", { class: "match-result" }, h("span", { class: `chip ${chip}` }, label),
          h("strong", { class: "num" }, `${m.score[0]}–${m.score[1]}`)),
        h("span", { class: "muted small num" }, !m.you ? "not on a team"
          : `${m.yours ? "" : `${m.you.name}: `}${m.you.kills}–${m.you.deaths} K–D · ${fmtPct(m.you.kost)} KOST`),
        h("span", { class: "muted small num" }, `${m.leaks} ${m.leaks === 1 ? "mistake" : "mistakes"}`),
        h("span", { class: "match-go", "aria-hidden": "true" }, "›")),
      h("button", { type: "button", class: "ghost", "aria-label": `Remove ${m.map} from history`,
        title: "Take this match out of your history. The replay file is not touched.",
        onclick: () => {
          if (!sure) {
            state.confirming = m.key;
            render();
            return;
          }
          state.confirming = null;
          action(`/api/history/${m.key}/forget`, { method: "POST" });
        } }, sure ? "Yes, remove" : "Remove"));
  }

  function pendingRow(m) {
    const queued = state.queue.includes(m.id);
    const note = queued ? (state.queue[0] === m.id ? "Reading…" : "Waiting…")
      : m.status === "failed" ? `Could not read it: ${m.error}`
        : m.status === "removed" ? "Removed from history"
          : m.settling ? "Siege is still saving it…" : "Not analyzed yet";
    return h("li", { class: "match-row pending" },
      h("div", { class: "match-pending" },
        h("span", { class: "match-map" }, h("strong", {}, when(m.recorded)), h("span", { class: "muted small" }, `${m.rounds} rounds`)),
        h("span", { class: "muted small pending-note" }, note)),
      !queued && h("button", { type: "button", class: "btn btn-small", onclick: () => enqueue([m], true) },
        m.status === "failed" ? "Try again" : "Read now"));
  }

  function matchList() {
    const waiting = (m) => m.status === "new" || state.queue.includes(m.id);
    const pending = state.library.matches.filter(waiting);
    // Matches that failed or were removed stay reachable without cluttering the list.
    const aside = state.library.matches.filter((m) => !waiting(m) && m.status !== "ready");
    const maps = [...new Set(state.history.matches.map((m) => m.map))].sort();
    if (!maps.includes(state.map)) state.map = "";
    const chosen = state.map ? state.history.matches.filter((m) => m.map === state.map) : state.history.matches;
    const rows = [...(state.map ? [] : pending.map(pendingRow)), ...chosen.map(savedRow)];
    const mapPicker = maps.length > 1 && h("select", { class: "btn btn-small mb-2", "aria-label": "Show matches on",
      onchange: (ev) => { state.map = ev.target.value; state.shown = PAGE; render(); } },
      [["", "All maps"], ...maps.map((m) => [m, m])].map(([value, text]) =>
        h("option", { value, selected: value === state.map }, text)));
    if (!rows.length && !aside.length) return null;
    const toggle = h("input", { type: "checkbox", id: "auto-import" });
    toggle.checked = auto;
    toggle.addEventListener("change", () => {
      auto = toggle.checked;
      localStorage.setItem(AUTO_KEY, auto ? "on" : "off");
      if (auto) refresh();
    });
    // The website is handed a copy of the folder, so only the app can look again.
    const check = !site && h("button", { type: "button", class: "btn btn-small", onclick: checkNow },
      "Check for new matches");
    return card("Recent games", h("div", {},
      h("p", { class: "panel-note" }, "Select a match to open its scoreboard and rounds"),
      mapPicker,
      h("ul", { class: "match-list" }, rows.slice(0, state.shown)),
      rows.length > state.shown && h("button", { type: "button", class: "btn btn-small mt-2",
        onclick: () => { state.shown += MORE; render(); } }, `Show more (${rows.length - state.shown})`),
      aside.length > 0 && h("details", { class: "mt-3", open: state.asideOpen || null,
        ontoggle: (ev) => { state.asideOpen = ev.target.open; } },
        h("summary", { class: "muted small" }, `Not in your history (${aside.length})`),
        h("ul", { class: "match-list mt-2" }, aside.map(pendingRow)))),
    h("div", { class: "flex flex-wrap items-center gap-3" },
      h("label", { class: "muted small flex items-center gap-2", for: "auto-import" }, toggle, "Read new matches automatically"),
      check));
  }

  function folderCard() {
    const { roots, source, matches } = state.library;
    const input = h("input", { type: "text", class: "text-input", id: "replay-dir",
      placeholder: "Paste the path to your MatchReplay folder", "aria-label": "Replay folder path" });
    const form = h("form", { class: "flex flex-wrap gap-2 mt-2", onsubmit: (ev) => {
      ev.preventDefault();
      if (input.value.trim()) saveFolder(input.value);
    } }, input, h("button", { type: "submit", class: "btn" }, "Use this folder"));

    const status = roots.length
      ? h("p", { class: "small" }, `Watching ${roots.join(" · ")} `,
        h("span", { class: "muted" }, matches.length ? `(${matches.length} found)` : "(no matches in it yet)"))
      : h("p", { class: "small" }, "No Siege replay folder found automatically. It is called MatchReplay and sits in the game's install folder.");

    return h("details", { class: "card", open: !roots.length || state.folderOpen || null,
      ontoggle: (ev) => { state.folderOpen = ev.target.open; } },
      h("summary", {}, h("span", { class: "muted small" },
        roots.length ? "Where your replays are read from" : "Connect your replay folder")),
      h("div", { class: "mt-2" }, status, form,
        source === "saved" && h("button", { type: "button", class: "btn btn-small mt-2", onclick: () => saveFolder("") },
          "Go back to automatic detection")));
  }

  function render() {
    if (!visible() || !state.library || !state.history) return; // show() repaints later
    const snapshot = JSON.stringify([state, auto]);
    if (snapshot === painted && root.childElementCount) return; // no flicker while polling
    painted = snapshot;

    const { matches } = state.history;
    const known = matches.length > 0 || state.library.matches.length > 0;
    welcome.hidden = known; // for someone with nothing yet
    document.getElementById("hero-example").hidden = known;

    const typing = root.querySelector("#replay-dir");
    const draft = typing ? { value: typing.value, focused: document.activeElement === typing } : null;
    const folder = !site && folderCard(); // the website's folder is handled by the line above the screen
    const views = {
      matches: () => (!known ? [] : [h("div", { class: "home-grid" }, matchList(), keyStats(state.history))]),
    };
    keepFocus(root, () => root.replaceChildren(...[
      ...views[state.view](),
      known && folder,
      known && dataCard({
        request, saved: state.history.saved, open: state.dataOpen, extra: site?.dataActions(state.history.saved),
        onToggle: (open) => { state.dataOpen = open; },
        reload: async (message) => { await refresh(); setStatus(message); },
      }),
    ].flat().filter(Boolean))); // a screen may hand back a group of boxes
    const input = root.querySelector("#replay-dir");
    if (draft && input) {
      input.value = draft.value;
      if (draft.focused) input.focus();
    }
  }

  // Carries on while a match is open, so a new round is still noticed.
  const poll = () => {
    if (document.visibilityState === "visible" && !running) refresh();
  };
  setInterval(poll, POLL_MS);
  document.addEventListener("visibilitychange", poll); // back from the game
  setInterval(tell, 5000); // "a minute ago" goes out of date

  return {
    address,
    tell,
    refresh: () => { painted = ""; return refresh(); },
    // Charts are destroyed when the dashboard renders, so repaint on return.
    show: (changes = {}) => {
      Object.assign(state, changes);
      painted = "";
      state.confirming = null;
      if (!state.library && !root.childElementCount) {
        root.replaceChildren(h("div", { class: "skeleton", role: "status" },
          h("span", { class: "spinner", "aria-hidden": "true" }), "Loading your matches…"));
      }
      render();
      return refresh();
    },
  };
}
