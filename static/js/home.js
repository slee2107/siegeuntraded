// Home screen: saved matches, progress, and matches found in the game's replay folder.
import { h, card, tile, table, fmtPct, fmtNum, keepFocus } from "./dom.js";
import { COLORS, chartCard, barValues, destroyCharts } from "./charts.js";
import { renderStats, impactCard } from "./stats.js";
import { dataCard } from "./data.js";

const AUTO_NEWEST = 200; // new matches among this many newest are analyzed without asking
const POLL_MS = 20000;
const PAGE = 5;
const MORE = 20; // rows added by each "Show more"
const AUTO_KEY = "r6coach.autoImport";

const VERDICTS = {
  clean: ["chip-win", "✔ none in your last match"],
  improved: ["chip-win", "▲ better than before"],
  steady: ["", "● about the same as before"],
  slipped: ["chip-loss", "▼ worse than before"],
};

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
      h("span", { class: "focus-title" }, focus.title),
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

function sessionCard(progress) {
  const s = progress.session;
  if (!s) return null;
  const record = `${s.wins} won, ${s.losses} lost${s.draws ? `, ${s.draws} level` : ""}`;
  return card("Your last session", h("div", {},
    h("p", {}, `${times(s.matches, "match")}, ${record}, ${s.rounds} rounds.`),
    h("p", { class: "muted small mt-1" },
      `KOST ${fmtPct(s.kost)}${change(s.kost_change)} · survived ${fmtPct(s.survival)}${change(s.survival_change)}`),
    progress.focus && h("p", { class: "muted small mt-1" },
      `${progress.focus.title}: ${s.focus_count} time${s.focus_count === 1 ? "" : "s"} this session.`)));
}

function squadCard(progress, pick) {
  if (!progress.squad.length) return null;
  return card("Your squad", h("div", {},
    table(["Teammate", "Matches", "Rounds won", "Traded you", "You traded"],
      progress.squad.slice(0, 8).map((m) => [
        h("button", { type: "button", class: "link-btn", onclick: () => pick(m.id) }, m.name), m.matches, fmtPct(m.win_rate), m.traded_you, m.you_traded])),
    h("p", { class: "muted small mt-2" },
      "People you have played at least two saved matches with. A trade is a refrag within 5 seconds.")));
}

function reviewCard(rounds, openRound) {
  if (!rounds?.length) return null;
  return card("Rounds worth re-watching", h("div", {},
    h("ul", { class: "space-y-2" }, rounds.map((r) => h("li", { class: "flex flex-wrap items-baseline gap-2" },
      h("button", { type: "button", class: "link-btn", onclick: () => openRound(r.id, r.round) },
        `${r.map}, round ${r.round}`),
      h("span", { class: "muted small" }, `${when(r.timestamp)} · ${r.reason}`)))),
    h("p", { class: "muted small mt-2" }, "Lost rounds you were most likely to win, from your newest matches.")));
}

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

function recordTiles(matches, progress, saved) {
  const count = (result) => matches.filter((m) => m.result === result).length;
  const rounds = progress.matches.reduce((sum, m) => sum + m.rounds, 0);
  const sum = (key) => progress.matches.reduce((total, m) => total + m[key], 0);
  const weighted = (key) => (rounds
    ? Math.round(progress.matches.reduce((t, m) => t + (m[key] ?? 0) * m.rounds, 0) / rounds) : null);
  const draws = count("draw");
  const savedText = saved > matches.length ? `newest ${matches.length} of ${saved} saved` : `${times(matches.length, "match")} saved`;
  return h("div", { class: "grid grid-cols-2 lg:grid-cols-4 gap-3" },
    tile("Record", `${count("win")}–${count("loss")}${draws ? `–${draws}` : ""}`, savedText),
    tile("Your K/D", fmtNum(sum("deaths") ? sum("kills") / sum("deaths") : sum("kills")), `${sum("kills")} kills, ${sum("deaths")} deaths`),
    tile("Your KOST", fmtPct(weighted("kost")), "kill, objective, survive or trade"),
    tile("Rounds survived", fmtPct(weighted("survival")), `over ${rounds} rounds`));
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
      { label: "Survival %", data: lines.map((m) => m.survival), borderColor: "#00a888", backgroundColor: "#00a888",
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
    data: { labels, datasets: [{ data: perMatch, backgroundColor: "#d28e05", maxBarThickness: 24, borderRadius: 4 }] },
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

  const picks = card("Your operators", table(["Operator", "Side", "Rounds", "Won", "K–D", "KOST"],
    operators.slice(0, 8).map((o) => [o.operator, o.side === "attack" ? "ATK" : o.side === "defense" ? "DEF" : "?",
      o.rounds, fmtPct(o.win_rate), `${o.kills}–${o.deaths}`, fmtPct(o.kost)])));

  return h("div", { class: "grid lg:grid-cols-2 gap-3" }, h("div", { class: "space-y-3 min-w-0" }, split, when_), picks);
}

export function createHome({ root, dropzone, request, openMatch, openRound, setStatus, navigate,
  folderCard: customFolderCard, dataActions }) {
  const state = { library: null, history: null, view: "coach", player: null, filter: { map: "", last: "" }, stats: null, queue: [], total: 0, done: 0, shown: PAGE, confirming: null, asideOpen: false, folderOpen: false, dataOpen: false, map: "" };
  const attempted = new Set(); // "id:signature" already sent for import in this session
  let running = false;
  let unreachable = false; // the last refresh failed, so its message is on screen
  let painted = "";
  let auto = localStorage.getItem(AUTO_KEY) !== "off";

  const visible = () => !root.closest("section").hidden;
  const address = () => {
    if (state.view !== "stats") return "";
    return state.player ? `stats/${encodeURIComponent(state.player)}` : "stats";
  };

  async function load() {
    [state.library, state.history] = await Promise.all([request("/api/library"), request("/api/history")]);
    if (state.view === "stats") await loadStats();
    render();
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
      if (state.view === "stats") await loadStats();
    } catch (error) {
      setStatus(error.message, true);
    }
    render();
  }

  function viewTabs() {
    return h("nav", { class: "tabs home-tabs", role: "tablist" },
      [["coach", "Coaching"], ["stats", "Stats"]].map(([id, label]) => h("button", {
        type: "button", class: "tab", role: "tab", "aria-selected": String(state.view === id),
        tabindex: state.view === id ? 0 : -1,
        onclick: () => {
          show({ view: id });
          navigate(address(), false);
        },
      }, label)));
  }

  async function refresh() {
    try {
      await load();
    } catch (error) {
      unreachable = true;
      setStatus(error.message, true);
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
    while (state.queue.length) {
      render();
      const id = state.queue[0];
      try {
        await request(`/api/library/${id}/import`, { method: "POST" });
        failures = 0;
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
    if (failure) setStatus(failure, true);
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
    const chip = m.result === "win" ? "chip-win" : m.result === "loss" ? "chip-loss" : "";
    const label = m.result === "win" ? "Victory" : m.result === "loss" ? "Defeat" : "Draw";
    const sure = state.confirming === m.key;
    return h("li", { class: "match-row" },
      h("button", { type: "button", class: "match-open", onclick: () => openMatch(m.id) },
        h("span", { class: "match-map" }, h("strong", {}, m.map), h("span", { class: "muted small" }, when(m.timestamp))),
        h("span", { class: "match-result" }, h("span", { class: `chip ${chip}` }, label),
          h("strong", { class: "num" }, `${m.score[0]}–${m.score[1]}`)),
        h("span", { class: "muted small num" }, !m.you ? "not on a team"
          : `${m.yours ? "" : `${m.you.name}: `}${m.you.kills}–${m.you.deaths} K–D · ${fmtPct(m.you.kost)} KOST`),
        h("span", { class: "muted small num" }, `${m.leaks} big ${m.leaks === 1 ? "leak" : "leaks"}`),
        h("span", { class: "match-go", "aria-hidden": "true" }, "›")),
      h("button", { type: "button", class: "btn btn-small", "aria-label": `Remove ${m.map} from history`,
        onclick: () => {
          if (!sure) {
            state.confirming = m.key;
            render();
            return;
          }
          state.confirming = null;
          action(`/api/history/${m.key}/forget`, { method: "POST" });
        } }, sure ? "Remove?" : "✕"));
  }

  function pendingRow(m) {
    const queued = state.queue.includes(m.id);
    const note = queued ? (state.queue[0] === m.id ? "Analyzing…" : "Waiting…")
      : m.status === "failed" ? `Could not read it: ${m.error}`
        : m.status === "removed" ? "Removed from history"
          : m.settling ? "Siege is still saving it…" : "Not analyzed yet";
    return h("li", { class: "match-row pending" },
      h("div", { class: "match-pending" },
        h("span", { class: "match-map" }, h("strong", {}, when(m.recorded)), h("span", { class: "muted small" }, `${m.rounds} rounds`)),
        h("span", { class: "muted small pending-note" }, note)),
      !queued && h("button", { type: "button", class: "btn btn-small", onclick: () => enqueue([m], true) },
        m.status === "failed" ? "Retry" : "Analyze"));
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
    return card("Your matches", h("div", {},
      state.total > 0 && h("div", { class: "mb-3" },
        h("p", { class: "small mb-1" }, `Analyzing match ${Math.min(state.done + 1, state.total)} of ${state.total}…`),
        h("div", { class: "progress" }, h("div", { style: { width: `${(100 * state.done) / state.total}%` } }))),
      mapPicker,
      h("ul", { class: "match-list" }, rows.slice(0, state.shown)),
      rows.length > state.shown && h("button", { type: "button", class: "btn btn-small mt-2",
        onclick: () => { state.shown += MORE; render(); } }, `Show more (${rows.length - state.shown})`),
      aside.length > 0 && h("details", { class: "mt-3", open: state.asideOpen || null,
        ontoggle: (ev) => { state.asideOpen = ev.target.open; } },
        h("summary", { class: "muted small" }, `Not in your history (${aside.length})`),
        h("ul", { class: "match-list mt-2" }, aside.map(pendingRow)))),
    h("label", { class: "muted small flex items-center gap-2", for: "auto-import" }, toggle, "Analyze new matches automatically"));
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
      h("summary", {}, h("span", { class: "muted small" }, roots.length ? "Replay folder" : "Connect your replay folder")),
      h("div", { class: "mt-2" }, status, form,
        source === "saved" && h("button", { type: "button", class: "btn btn-small mt-2", onclick: () => saveFolder("") },
          "Go back to automatic detection")));
  }

  function render() {
    if (!visible() || !state.library || !state.history) return; // show() repaints later
    const snapshot = JSON.stringify([state, auto]);
    if (snapshot === painted && root.childElementCount) return; // no flicker while polling
    painted = snapshot;
    destroyCharts();

    const { matches, progress } = state.history;
    const known = matches.length > 0 || state.library.matches.length > 0;
    dropzone.classList.toggle("compact", known);
    // Someone new sees what this is before being asked for anything.
    root.closest("section").classList.toggle("fresh", !known);
    // Once there is something to look at, the sample stops being the main action.
    document.getElementById("btn-sample").classList.toggle("btn-primary", !known);

    const typing = root.querySelector("#replay-dir");
    const draft = typing ? { value: typing.value, focused: document.activeElement === typing } : null;
    // Next step first, then the matches, then the longer view.
    const session = progress && sessionCard(progress);
    const counted = matches.filter((m) => m.yours);
    const folder = customFolderCard ? customFolderCard(state.library, state.history.saved, () => { painted = ""; return refresh(); }) : folderCard();
    // The website has to be handed the folder on every visit, so ask before anything else.
    const askFirst = Boolean(customFolderCard) && !state.library.matches.length;
    const stats = Boolean(progress) && state.view === "stats" && state.stats;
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
    const coaching = () => [
      progress && (session
        ? h("div", { class: "grid lg:grid-cols-2 gap-3" }, focusCard(progress), session)
        : focusCard(progress)),
      progress && recordTiles(counted, progress, state.history.saved - (matches.length - counted.length)),
      progress && impactCard(progress.impact),
      progress && reviewCard(state.history.review, openRound),
      matchList(),
      progress && trendCharts(progress),
      progress && profileCards(progress),
      progress && squadCard(progress, viewPlayer),
    ];
    const statsView = () => [
      state.total > 0 && h("p", { class: "muted small" },
        `Analyzing match ${Math.min(state.done + 1, state.total)} of ${state.total}…`),
      renderStats(state.stats, controls),
    ];
    keepFocus(root, () => root.replaceChildren(...[
      askFirst && folder,
      accountPicker(state.history, chooseAccount),
      progress && viewTabs(),
      ...(stats ? statsView() : coaching()),
      !askFirst && folder,
      dataCard({
        request, saved: state.history.saved, open: state.dataOpen, extra: dataActions?.(state.history.saved),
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

  const poll = () => {
    if (visible() && document.visibilityState === "visible" && !running) refresh();
  };
  setInterval(poll, POLL_MS);
  document.addEventListener("visibilitychange", poll); // back from the game

  return {
    address,
    // Charts are destroyed when the dashboard renders, so repaint on return.
    show: (changes = {}) => {
      // A map picked for one player would hide most of another's matches.
      if (changes.player !== undefined && changes.player !== state.player) state.filter.map = "";
      Object.assign(state, changes);
      painted = "";
      state.confirming = null;
      render();
      return refresh();
    },
  };
}
