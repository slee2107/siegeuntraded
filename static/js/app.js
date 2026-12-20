import { h, card, keepFocus, tabKeys } from "./dom.js";
import { destroyCharts } from "./charts.js";
import { renderOverview } from "./overview.js";
import { renderRounds } from "./rounds.js";
import { renderPlayers } from "./players.js";
import { renderReportCard } from "./reportcard.js";
import { renderTrends } from "./trends.js";
import { createHome } from "./home.js";
import { renderCareer } from "./career.js";
import { request, web } from "./transport.js";

const TABS = [
  ["overview", "Summary", renderOverview],
  ["rounds", "Round by round", renderRounds],
  ["players", "Players", renderPlayers],
  ["card", "Share", renderReportCard],
  ["trends", "Across matches", renderTrends],
  // Only for freshly loaded replays and the demo: saved matches have this on the home screen.
  ["career", "Coaching", renderCareer, (analysis) => Boolean(analysis.career)],
];

const $ = (id) => document.getElementById(id);
const state = { analysis: null, source: "match", matchIndex: 0, tab: "overview", team: 0, player: null, roundFilter: "all", openRounds: new Set() };

const api = {
  notes: (matchId) => request(`/api/notes?match_id=${encodeURIComponent(matchId)}`),
  saveNote: (matchId, round, text) => request("/api/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ match_id: matchId, round, text }),
  }),
  coach: (matchId, player, useLlm) => request(`/api/analyses/${state.analysis.id}/coach`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ match_id: matchId, player, use_llm: useLlm }),
  }),
};

function setStatus(message, isError = false) {
  const box = $("status");
  box.hidden = !message;
  box.textContent = message || "";
  box.classList.toggle("error", isError);
}

function currentReport() {
  return state.analysis.matches[state.matchIndex];
}

// The address names the open screen, so refresh, Back and bookmarks work:
// #match/<id>/<tab>[/<round>], #sample/<tab>, #rounds, #matches, #stats/<player>, or nothing for the map.
function setAddress(hash, push = false) {
  if (hash === location.hash.slice(1)) return;
  const url = hash ? `#${hash}` : location.pathname + location.search;
  history[push ? "pushState" : "replaceState"](null, "", url);
}

function readAddress() {
  return location.hash.slice(1).split("/").map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part; // a mangled address just matches nothing
    }
  });
}

const playedAt = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

// Which screen the top bar marks as open.
function markScreen(view) {
  for (const button of $("mainnav").children) {
    if (button.dataset.view === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function scoreboard(report) {
  const m = report.match;
  const you = m.recorder_team;
  const result = m.winner === null ? "Draw" : m.winner === you ? "Victory" : "Defeat";
  const picker = state.analysis.matches.length > 1 && h("select", {
    class: "btn", "aria-label": "Match",
    onchange: (ev) => selectMatch(Number(ev.target.value)),
  }, state.analysis.matches.map((r, i) => h("option", { value: i, selected: i === state.matchIndex },
    `${new Date(r.match.timestamp).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · ` +
    `${r.match.map} ${r.match.score[r.match.recorder_team]}-${r.match.score[1 - r.match.recorder_team]}`)));

  return h("div", { class: "card scoreboard" },
    h("button", { type: "button", class: "btn btn-small back", onclick: goHome }, "‹ Back to your matches"),
    h("div", {},
      h("div", { class: "text-2xl font-black" }, m.map),
      // An unnamed match type is only a number, which tells the reader nothing.
      h("div", { class: "muted small" }, [m.game_mode, !/^Match type \d+$/.test(m.match_type) && m.match_type,
        m.game_version, m.overtime && "overtime"].filter(Boolean).join(" · ")),
      m.newer_version && h("div", { class: "small mt-1" },
        h("span", { class: "chip chip-medium" }, "● Newer game version"),
        h("span", { class: "muted" }, " This app has not been checked against it, so some numbers may be wrong."))),
    h("div", { class: "flex items-center gap-4" },
      h("div", { class: "flex items-center gap-2" }, h("span", { class: "dot team-you" }), "Your team"),
      h("div", { class: "score num", role: "img", "aria-label": `${m.score[you]} to ${m.score[1 - you]}` },
        h("span", { class: "ours" }, m.score[you]), h("i"), h("span", { class: "theirs" }, m.score[1 - you])),
      h("div", { class: "flex items-center gap-2" }, "Enemy team", h("span", { class: "dot team-enemy" }))),
    h("div", { class: "result" },
      h("span", { class: `result-badge ${result === "Victory" ? "win" : result === "Defeat" ? "loss" : ""}` }, result),
      picker || h("span", { class: "muted small" }, playedAt(m.timestamp))));
}

function goHome() {
  setAddress("", true); // the map
  route();
  window.scrollTo(0, 0);
}

function render() {
  keepFocus($("dashboard"), paint);
}

function paint() {
  destroyCharts();
  const report = currentReport();
  const skipped = state.analysis.errors;
  setStatus(skipped.length ? `Skipped ${skipped.length} file(s): ${skipped.map((e) => `${e.file} (${e.error})`).join("; ")}` : "", skipped.length > 0);

  $("scoreboard").replaceChildren(scoreboard(report));
  const tabs = TABS.filter(([, , , offered]) => !offered || offered(state.analysis));
  if (!tabs.some(([id]) => id === state.tab)) state.tab = "overview";
  $("tabs").replaceChildren(...tabs.map(([id, label]) => h("button", {
    type: "button", class: "tab", role: "tab", "aria-selected": String(id === state.tab),
    tabindex: id === state.tab ? 0 : -1,
    onclick: () => update({ tab: id }),
  }, label)));

  setAddress(state.source === "sample" ? `sample/${state.tab}`
    : `match/${encodeURIComponent(report.match.id)}/${state.tab}`);

  const [, , view] = TABS.find(([id]) => id === state.tab);
  try {
    $("view").replaceChildren(view({ report, aggregate: state.analysis.aggregate, career: state.analysis.career,
      state, update, jumpToRound, api,
      // The demo is not in the history, so there is nothing further to look up.
      openStats: state.source === "match" ? openStats : null }));
  } catch (error) {
    console.error(error);
    $("view").replaceChildren(card("Something went wrong", h("p", {}, error.message)));
  }
}

function update(changes) {
  Object.assign(state, changes);
  render();
}

function selectMatch(index) {
  state.openRounds.clear();
  state.roundFilter = "all";
  update({ matchIndex: index, team: state.analysis.matches[index].match.recorder_team, player: null });
}

function jumpToRound(number) {
  state.roundFilter = "all"; // the target must not be filtered away
  state.openRounds.add(number);
  update({ tab: "rounds" });
  $(`round-${number}`)?.scrollIntoView({ block: "start" });
  window.scrollBy(0, -70); // keep the round title clear of the sticky header
}

const home = createHome({
  root: $("home"), dropzone: $("dropzone"), request, openMatch, openRound, setStatus, folderCard: web?.folderCard,
  navigate: (hash, push) => {
    if ($("landing").hidden) return;
    setAddress(hash, push);
    markScreen(hash.split("/")[0] || "map");
  },
  dataActions: web?.dataActions,
});

function show(analysis, { matchId = null, tab = "overview", source = "match" }) {
  state.analysis = analysis;
  state.source = source;
  state.tab = tab;
  $("landing").hidden = true;
  $("dashboard").hidden = false;
  markScreen("matches");
  // A step in the browser's history, so Back returns to where this was opened from.
  if (!location.hash.startsWith(`#${source}`)) history.pushState(null, "", `#${source}`);
  const found = analysis.matches.findIndex((r) => r.match.id === matchId);
  selectMatch(found >= 0 ? found : analysis.matches.length - 1);
}

function showHome(view = {}) {
  destroyCharts();
  $("dashboard").hidden = true;
  $("landing").hidden = false;
  setStatus("");
  markScreen(view.view);
  home.show(view);
}

function openMatch(matchId, tab) {
  return analyze("Opening match…", `/api/history/open?match=${encodeURIComponent(matchId)}`, { method: "POST" },
    { matchId, tab });
}

function openRound(matchId, round) {
  setAddress(`match/${encodeURIComponent(matchId)}/rounds/${round}`, true);
  route();
}

function openStats(player) {
  setAddress(`stats/${encodeURIComponent(player)}`, true);
  route();
  window.scrollTo(0, 0);
}

let visit = 0; // goes up with each request to go somewhere: only the latest one is shown
let loading = 0;

const setLoading = (step) => {
  loading += step;
  for (const id of ["btn-sample", "btn-files", "btn-folder"]) $(id).disabled = loading > 0;
};

// Resolves to what went wrong, or nothing.
async function analyze(message, url, options, opened = {}) {
  const turn = ++visit;
  setLoading(1);
  setStatus(message);
  try {
    const analysis = await request(url, options);
    if (turn !== visit) return null; // they have gone elsewhere meanwhile
    show(analysis, opened);
    window.scrollTo(0, 0);
    return null;
  } catch (error) {
    if (turn !== visit) return null;
    setStatus(error.message, true);
    return error.message;
  } finally {
    setLoading(-1);
  }
}

const loadSample = (tab) => analyze(web ? "Loading the demo match…" : "Parsing the sample replay…", "/api/sample",
  { method: "POST" }, { source: "sample", tab });

// Show whatever the address names.
async function route() {
  visit += 1;
  const [screen, first, second, round] = readAddress();
  if (screen !== "sample" && !(screen === "match" && first)) {
    if (screen === "stats") showHome({ view: "stats", player: first || null });
    else showHome({ view: screen === "rounds" || screen === "matches" ? screen : "map" });
    return;
  }
  const loaded = screen === "sample" ? loadSample(first) : openMatch(first, second);
  const turn = visit;
  const failure = await loaded;
  if (!failure && turn === visit && screen === "match" && Number(round)) jumpToRound(Number(round));
  if (failure) {
    setAddress("");
    showHome({ view: "map" });
    setStatus(failure, true);
  }
}

function upload(files) {
  const replays = files.filter((f) => /\.(rec|zip)$/i.test(f.name));
  if (!replays.length) {
    setStatus("No .rec or .zip files in that selection.", true);
    return;
  }
  const form = new FormData();
  replays.forEach((f) => form.append("files", f, f.name));
  analyze(`Parsing ${replays.length} file(s)…`, "/api/upload", { method: "POST", body: form });
}

// A picked or dropped MatchReplay folder. In the browser it becomes the match
// list; everywhere else the files are uploaded to the analyzer.
async function takeFolder(files) {
  if (!web?.isReplayFolder(files)) {
    upload(files);
    return;
  }
  setStatus("Looking through the folder…");
  try {
    await web.connect(files);
  } catch (error) {
    setStatus(error.message, true);
    return;
  }
  setAddress("");
  showHome({ view: "map" });
  window.scrollTo(0, 0);
}

// Dropped folders arrive as directory entries that have to be walked.
async function filesFromEntry(entry) {
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    file.relPath = entry.fullPath.replace(/^\//, ""); // which match folder it came from
    return [file];
  }
  const reader = entry.createReader();
  const children = [];
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    children.push(...batch);
  }
  return (await Promise.all(children.map(filesFromEntry))).flat();
}

async function droppedFiles(transfer) {
  const entries = [...(transfer.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...transfer.files];
  return (await Promise.all(entries.map(filesFromEntry))).flat();
}

function wireInputs() {
  document.addEventListener("keydown", tabKeys);
  $("btn-home").addEventListener("click", goHome);
  for (const button of $("mainnav").children) {
    button.addEventListener("click", () => {
      setAddress(button.dataset.view === "map" ? "" : button.dataset.view, true);
      route();
      window.scrollTo(0, 0);
    });
  }
  window.addEventListener("popstate", route);
  $("btn-sample").addEventListener("click", () => loadSample());
  $("btn-files").addEventListener("click", () => $("input-files").click());
  $("btn-folder").addEventListener("click", () => $("input-folder").click());
  for (const id of ["input-files", "input-folder"]) {
    $(id).addEventListener("change", (ev) => {
      const files = [...ev.target.files];
      ev.target.value = "";
      if (id === "input-folder") takeFolder(files);
      else upload(files);
    });
  }
  $("dropzone").addEventListener("click", () => $("input-files").click());
  $("dropzone").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      $("input-files").click();
    }
  });

  const overlay = $("drag-overlay");
  const hasFiles = (ev) => [...(ev.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragover", (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    overlay.hidden = false;
  });
  window.addEventListener("dragleave", (ev) => {
    if (!ev.relatedTarget) overlay.hidden = true;
  });
  window.addEventListener("drop", async (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    overlay.hidden = true;
    try {
      takeFolder(await droppedFiles(ev.dataTransfer));
    } catch {
      setStatus("Could not read the dropped items. Try the upload buttons.", true);
    }
  });
}

wireInputs();
request("/api/health")
  .then((health) => {
    $("ai-status").textContent = health.ai_provider ? `AI coach: ${health.ai_provider}` : "";
    $("ai-status").hidden = !health.ai_provider;
    if (!health.parser) setStatus("r6-dissect is not installed yet; it will be downloaded on first parse.");
  })
  .catch((error) => setStatus(error.message, true));

route();
