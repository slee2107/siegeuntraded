// Home screen: saved matches, progress, and matches found in the game's replay folder.
import { h, card, table, fmtPct, keepFocus } from "./dom.js";
import { COLORS, chartCard, barValues, destroyCharts } from "./charts.js";
import { renderStats, impactCard } from "./stats.js";
import { renderMap } from "./graph.js";
import { renderCloud } from "./cloud.js";
import { dataCard } from "./data.js";
import { busy, idle } from "./busy.js";
import { liveStatus, paintLive, underWay } from "./live.js";

const AUTO_NEWEST = 200; // new matches among this many newest are analyzed without asking
const POLL_MS = 20000;
const PAGE = 5;
const MORE = 20; // rows added by each "Show more"
const AUTO_KEY = "r6coach.autoImport";


const VERDICTS = {
  clean: ["chip-win", "none in your last match"],
  improved: ["chip-win", "better than before"],
  steady: ["", "about the same as before"],
  slipped: ["chip-loss", "worse than before"],
};

// Each screen says what it is for.
const ABOUT = {
  map: ["Overview", "What to work on next, and your maps, teammates and operators. Press a circle or a name for its numbers."],
  rounds: ["Rounds", "Every round you have played, one dot each. Press a dot to see what happened in it."],
  matches: ["Matches", "Your saved matches. Press one to see why you won or lost it."],
  stats: ["My stats", "Kills, win rate, operators and maps over your saved matches. You can also look up a teammate or opponent."],
};
const intro = (view, text = ABOUT[view][1]) => h("div", { class: "intro" },
  h("h2", {}, ABOUT[view][0]), h("p", { class: "muted small" }, text));

const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};
const times = (count, word) => `${count} ${word}${count === 1 ? "" : "es"}`;

export function focusCard(progress) {
  const focus = progress.focus;
  if (!focus) {
    return card("Your focus for next match", h("p", { class: "muted" },
      `No recurring habit found for ${progress.player}. Keep playing and it will show up here.`));
  }
  const [cls, label] = VERDICTS[focus.verdict] || ["", "first match tracked"];
  return card("Your focus for next match", h("div", { class: "space-y-2" },
    h("div", { class: "flex flex-wrap items-center gap-2" },
      h("strong", { class: "panel-title" }, focus.title),
      h("span", { class: `chip ${cls}` }, label)),
    h("p", {}, focus.action),
    h("p", { class: "muted small" },
      `${focus.latest} in your last ${focus.latest_rounds} rounds · ${focus.total} in total across ` +
      `${times(focus.matches_with, "match")}`),
    progress.habits.length > 1 && h("p", { class: "muted small" },
      `Also watch: ${progress.habits.slice(1, 3).map((x) => `${x.title.toLowerCase()} (${x.total})`).join(", ")}`)));
}

function change(value) {
  if (value === null || value === undefined) return "";
  if (Math.abs(value) < 1) return " (level with before)";
  return ` (${value > 0 ? "▲" : "▼"} ${Math.abs(value)} points on before)`;
}

const accountsOf = (history) => history.accounts.length;

function accountPicker(history, choose) {
  const { accounts, account } = history;
  if (accounts.length < 2) return null;
  const mine = accounts.find((a) => a.id === account);
  return h("div", { class: "flex flex-wrap items-center gap-2 muted small" },
    h("span", {}, "Stats for"),
    h("select", { class: "btn btn-small", "aria-label": "Whose stats", onchange: (ev) => choose(ev.target.value) },
      accounts.map((a) => h("option", { value: a.id, selected: a.id === account }, `${a.name} (${a.matches})`))),
    h("span", {}, `Matches recorded by other accounts are listed but not counted (${
      history.matches.length - (mine ? mine.matches : 0)}).`));
}

function trendCharts(progress) {
  const lines = progress.matches.slice(-20);
  if (lines.length < 2) return null;
  const labels = lines.map((m, i) => `#${progress.matches.length - lines.length + i + 1}`);
  const title = (items) => `${labels[items[0].dataIndex]} ${lines[items[0].dataIndex].map}, ${when(lines[items[0].dataIndex].timestamp)}`;
  const rows = lines.map((m, i) => [labels[i], m.map, fmtPct(m.kost), fmtPct(m.survival)]);

  const form = chartCard("Your KOST and survival", {
    type: "line",
    data: { labels, datasets: [
      { label: "KOST %", data: lines.map((m) => m.kost), borderColor: COLORS.you, backgroundColor: COLORS.you,
        borderWidth: 2, pointRadius: 4, pointStyle: "circle" },
      { label: "Survival %", data: lines.map((m) => m.survival), borderColor: "#12998f", backgroundColor: "#12998f",
        borderWidth: 2, pointRadius: 5, pointStyle: "rectRot" },
    ] },
    options: { interaction: { mode: "index", intersect: false },
      scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } },
      plugins: { legend: { position: "bottom", labels: { usePointStyle: true } }, tooltip: { callbacks: { title } } } },
  }, { headers: ["Match", "Map", "KOST", "Survival"], rows, height: 230 });

  const focus = progress.focus;
  if (!focus) return form;
  const perMatch = lines.map((m) => m.habits[focus.type] || 0);
  const habit = chartCard(`Focus habit per match: ${focus.title.toLowerCase()}`, {
    type: "bar",
    data: { labels, datasets: [{ data: perMatch, backgroundColor: "#b58a14", maxBarThickness: 24, borderRadius: 4 }] },
    options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { title } } } },
  }, { headers: ["Match", "Map", "Count", "Rounds"], height: 230,
    rows: lines.map((m, i) => [labels[i], m.map, perMatch[i], m.rounds]) });
  return h("div", { class: "grid lg:grid-cols-2 gap-3" }, form, habit);
}

function profileCards(progress) {
  const { sides, deaths_when: timing, operators } = progress.profile;
  const deaths = timing.reduce((total, t) => total + t.count, 0);
  const split = card("Your attack and defense", table(
    ["Side", "Rounds", "Won", "K–D", "Survived", "KOST"],
    sides.map((s) => [s.side === "attack" ? "Attack" : "Defense", s.rounds, fmtPct(s.win_rate),
      `${s.kills}–${s.deaths}`, fmtPct(s.survival), fmtPct(s.kost)])));

  const when_ = deaths > 0 && chartCard("When you die", {
    type: "bar",
    data: { labels: timing.map((t) => t.label),
      datasets: [{ data: timing.map((t) => t.count), backgroundColor: COLORS.you, maxBarThickness: 16, borderRadius: 4 }] },
    options: { indexAxis: "y", layout: { padding: { right: 34 } },
      scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { grid: { display: false } } },
      plugins: { legend: { display: false }, tooltip: { callbacks: {
        label: (item) => ` ${item.raw} of ${deaths} deaths` } } } },
    plugins: [barValues((v) => String(v))],
  }, { headers: ["Time into the round", "Deaths"], height: 190, rows: timing.map((t) => [t.label, t.count]) });

  return h("div", { class: "grid lg:grid-cols-2 gap-3" }, split, when_);
}

export function createHome({ root, welcome, live, openAdd, chooseFolder, request, openMatch, openRound, setStatus,
  navigate, site }) {
  const state = { library: null, history: null, view: "map", selection: { branch: "maps", leaf: null },
    cloud: { colour: "result", only: null, round: null, map: null }, player: null, filter: { map: "", last: "" }, stats: null, queue: [], total: 0, done: 0, shown: PAGE, confirming: null, asideOpen: false, folderOpen: false, dataOpen: false, map: "" };
  const attempted = new Set(); // "id:signature" already sent for import in this session
  let running = false;
  let unreachable = false; // the last refresh failed, so its message is on screen
  let painted = "";
  let auto = localStorage.getItem(AUTO_KEY) !== "off";

  const visible = () => !root.closest("section").hidden;
  const address = () => {
    if (state.view === "map") return "";
    if (state.view !== "stats") return state.view;
    return state.player ? `stats/${encodeURIComponent(state.player)}` : "stats";
  };

  async function load() {
    [state.library, state.history] = await Promise.all([request("/api/library"), request("/api/history")]);
    if (state.view === "stats") await loadStats();
    render();
    tell();
  }

  // Whether new matches will appear, shown above whichever screen is open.
  function tell() {
    if (!state.library || !state.history) return;
    const reload = () => { painted = ""; return refresh(); };
    paintLive(live, liveStatus({ library: state.library, saved: state.history.saved, site, auto, actions: {
      chooseAgain: chooseFolder,
      watch: () => site.watchFolder(reload),
      reconnect: () => site.reconnect(reload),
    } }), !visible());
  }

  async function loadStats() {
    const url = () => {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries({ player: state.player, ...state.filter })) {
        if (value) query.set(key, value);
      }
      return `/api/stats?${query}`;
    };
    try {
      state.stats = await request(url());
    } catch (error) {
      if (!state.player) throw error;
      state.player = null; // that match was removed: fall back to your own stats
      navigate(address(), false);
      state.stats = await request(url());
    }
  }

  async function show(changes) {
    Object.assign(state, changes);
    try {
      if (state.view === "stats" && state.library) await loadStats();
    } catch (error) {
      setStatus(error.message, true);
    }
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

  function chooseAccount(id) {
    state.player = null;
    navigate(address(), false);
    return action("/api/history/account", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
    });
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
        h("span", { class: "muted small num" }, `${m.leaks} big ${m.leaks === 1 ? "mistake" : "mistakes"}`),
        h("span", { class: "match-go", "aria-hidden": "true" }, "›")),
      h("button", { type: "button", class: "btn btn-small", "aria-label": `Remove ${m.map} from history`,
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
    return card("Your matches", h("div", {},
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
    // Picking a dot repaints only its panel, so it does not count as a change here.
    const snapshot = JSON.stringify([{ ...state, cloud: [state.cloud.colour, state.cloud.only] }, auto]);
    if (snapshot === painted && root.childElementCount) return; // no flicker while polling
    painted = snapshot;
    destroyCharts();

    const { matches, progress } = state.history;
    const known = matches.length > 0 || state.library.matches.length > 0;
    welcome.hidden = known || state.view !== "map"; // for someone with nothing yet

    const typing = root.querySelector("#replay-dir");
    const draft = typing ? { value: typing.value, focused: document.activeElement === typing } : null;
    const folder = !site && folderCard(); // the website's folder is handled by the line above the screen
    const controls = {
      filter: state.filter,
      pick: (player) => {
        show({ player, filter: { map: "", last: state.filter.last } });
        navigate(address(), true); // Back returns to the player before
      },
      narrow: (change) => show({ filter: { ...state.filter, ...change } }),
      open: openMatch,
    };
    const viewPlayer = (player) => {
      state.view = "stats";
      controls.pick(player);
      window.scrollTo(0, 0);
    };
    const empty = (view) => [intro(view), h("div", { class: "card space-y-2" },
      h("p", {}, "Nothing to show yet: no matches have been added."),
      h("button", { type: "button", class: "btn btn-primary self-start", onclick: openAdd }, "Add matches"))];
    const waiting = state.library.matches.filter((m) => m.status === "new").length;
    const views = {
      // Before anything is saved the matches still have to be listed, to start them off.
      map: () => (!matches.length ? [known && intro("map",
        "Your matches are listed below. Once one has been read, this page shows what to work on."), known && matchList()] : [
        intro("map"),
        !state.total && waiting > 0 && h("p", { class: "small" },
          `${waiting} ${waiting === 1 ? "match has" : "matches have"} not been read yet. `,
          h("button", { type: "button", class: "link-btn", onclick: () => { show({ view: "matches" }); navigate(address(), false); } },
            "See them")),
        renderMap({ history: state.history, selection: state.selection, open: openMatch, openRound, viewPlayer,
          pick: (change) => {
            show({ selection: { ...state.selection, ...change } });
            // Stacked on a small screen, the details sit below the list they were picked from.
            if (change.leaf && window.innerWidth < 1024) root.querySelector(".panel")?.scrollIntoView({ block: "nearest" });
          } }),
      ]),
      rounds: () => (!known ? empty("rounds") : [
        intro("rounds"),
        !state.history.rounds?.length && h("div", { class: "card muted" }, "Your rounds appear here once a match has been read."),
        state.history.rounds?.length > 0 && renderCloud({ rounds: state.history.rounds, matches, view: state.cloud, openRound,
          narrow: root.clientWidth < 700,
          change: (change, repaint = true) => {
            Object.assign(state.cloud, change);
            if (repaint) render();
          } }),
      ]),
      matches: () => (!known ? empty("matches") : [
        intro("matches"),
        matchList(),
        progress && impactCard(progress.impact),
        progress && trendCharts(progress),
        progress && profileCards(progress),
      ]),
      stats: () => (!known ? empty("stats") : [intro("stats"), renderStats(state.stats || { stats: null }, controls)]),
    };
    if (!views[state.view]) state.view = "map";
    keepFocus(root, () => root.replaceChildren(...[
      accountsOf(state.history) > 1 && accountPicker(state.history, chooseAccount),
      ...views[state.view](),
      known && folder,
      known && dataCard({
        request, saved: state.history.saved, open: state.dataOpen, extra: site?.dataActions(state.history.saved),
        onToggle: (open) => { state.dataOpen = open; },
        reload: async (message) => { await refresh(); setStatus(message); },
      }),
    ].filter(Boolean)));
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
      // A map picked for one player would hide most of another's matches.
      if (changes.player !== undefined && changes.player !== state.player) state.filter.map = "";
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
