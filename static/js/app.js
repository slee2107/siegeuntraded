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
import { busy, idle } from "./busy.js";

// id, name, screen, when to offer it, and a line saying what it is for
const TABS = [
  ["overview", "Summary", renderOverview, null, "Why the match went the way it did, and the rounds worth re-watching."],
  ["rounds", "Round by round", renderRounds, null, "What happened in each round, kill by kill. Press a round to open it."],
  ["players", "Players", renderPlayers, null, "How each player did in this match. Press a name to see theirs."],
  ["card", "Share", renderReportCard, null, "A one-page summary of this match to copy, save or send."],
  ["trends", "Across matches", renderTrends, null, "Maps, bomb sites and operators over the matches loaded here."],
  // Only for freshly loaded replays and the demo: saved matches have this on the home screen.
  ["career", "Coaching", renderCareer, (analysis) => Boolean(analysis.career), "What to work on, from these replays."],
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
    state.source === "sample"
      ? h("div", { class: "example-note" },
        h("span", {}, "You are looking at an example match. It is not saved."),
        h("button", { type: "button", class: "btn btn-small", onclick: goHome }, "‹ Leave the example"),
        h("button", { type: "button", class: "btn btn-small btn-primary", onclick: openAdd }, "Add your matches"))
      : h("button", { type: "button", class: "btn btn-small back", onclick: goMatches }, "‹ All matches"),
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

function goTo(screen) {
  setAddress(screen, true);
  route();
  window.scrollTo(0, 0);
}
const goHome = () => goTo(""); // the overview
const goMatches = () => goTo("matches");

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
  $("tab-about").textContent = TABS.find(([id]) => id === state.tab)[4];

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
  root: $("home"), welcome: $("welcome"), live: $("live"), openAdd, chooseFolder: () => choose("input-folder"),
  request, openMatch, openRound, setStatus, site: web,
  navigate: (hash, push) => {
    if ($("landing").hidden) return;
    setAddress(hash, push);
    markScreen(hash.split("/")[0] || "map");
  },
});

function show(analysis, { matchId = null, tab = "overview", source = "match" }) {
  state.analysis = analysis;
  state.source = source;
  state.tab = tab;
  $("landing").hidden = true;
  $("dashboard").hidden = false;
  markScreen("matches");
  home.tell();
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
  home.tell();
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
  for (const button of document.querySelectorAll("#btn-add, [data-add], [data-example]")) button.disabled = loading > 0;
};

// An error sits at the top of the page, so bring the reader to it.
function failed(message) {
  setStatus(message, true);
  window.scrollTo(0, 0);
}

// Resolves to what went wrong, or nothing.
async function analyze(message, url, options, opened = {}) {
  const turn = ++visit;
  setLoading(1);
  setStatus("");
  busy("open", message);
  try {
    const analysis = await request(url, options);
    if (turn !== visit) return null; // they have gone elsewhere meanwhile
    show(analysis, opened);
    window.scrollTo(0, 0);
    return null;
  } catch (error) {
    if (turn !== visit) return null;
    failed(error.message);
    return error.message;
  } finally {
    setLoading(-1);
    if (!loading) idle("open");
  }
}

const loadSample = (tab) => analyze("Loading the example match…", "/api/sample",
  { method: "POST" }, { source: "sample", tab });

// Show whatever the address names.
async function route() {
  visit += 1;
  idle("picker");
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

const NO_REPLAYS = "There are no replay files there. Press “Add matches” and follow the steps: " +
  "the folder is called MatchReplay, and the files in it end in .rec.";

async function upload(files) {
  const replays = files.filter((f) => /\.(rec|zip)$/i.test(f.name));
  if (!replays.length) {
    failed(NO_REPLAYS);
    return;
  }
  const form = new FormData();
  replays.forEach((f) => form.append("files", f, f.name));
  const what = `${replays.length} replay file${replays.length === 1 ? "" : "s"}`;
  // The website reads round by round and can say how far it is.
  const progress = (ev) => busy("open", `Reading ${what}: ${ev.detail.done} of ${ev.detail.total} rounds done…`,
    ev.detail.done / ev.detail.total);
  window.addEventListener("replay-progress", progress);
  await analyze(`Reading ${what}…`, "/api/upload", { method: "POST", body: form });
  window.removeEventListener("replay-progress", progress);
}

// A picked or dropped MatchReplay folder. In the browser it becomes the match
// list; everywhere else the files are uploaded to the analyzer.
async function takeFolder(files) {
  if (!web?.isReplayFolder(files)) {
    upload(files);
    return;
  }
  setStatus("");
  busy("folder", "Looking through the folder…");
  try {
    await web.connect(files);
  } catch (error) {
    failed(error.message);
    return;
  } finally {
    idle("folder");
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

function openAdd() {
  idle("picker"); // in case the last file window closed without saying so
  if (!$("add").open) $("add").showModal();
}

// The file window can take a while to appear and to list a big folder.
function choose(input) {
  $("add").close();
  busy("picker", input === "input-folder"
    ? "Choose your MatchReplay folder in the window that opened. A big folder takes a few seconds to list."
    : "Choose your replay files in the window that opened.");
  $(input).click();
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
  $("btn-add").addEventListener("click", openAdd);
  $("add-close").addEventListener("click", () => $("add").close());
  // A click on the dimmed page around the box closes it.
  $("add").addEventListener("click", (ev) => { if (ev.target === $("add")) $("add").close(); });
  for (const button of document.querySelectorAll("[data-add]")) button.addEventListener("click", openAdd);
  for (const button of document.querySelectorAll("[data-example]")) button.addEventListener("click", () => loadSample());
  $("btn-sample").addEventListener("click", () => {
    $("add").close();
    loadSample();
  });
  $("btn-files").addEventListener("click", () => choose("input-files"));
  $("btn-folder").addEventListener("click", () => choose("input-folder"));
  $("add-auto").hidden = Boolean(web); // only the installed app can find the folder itself
  $("add-watch").hidden = !web?.canWatch;
  $("btn-watch").addEventListener("click", () => {
    $("add").close();
    web.watchFolder(async () => {
      goHome();
      await home.refresh();
    });
  });
  for (const id of ["input-files", "input-folder"]) {
    $(id).addEventListener("cancel", () => idle("picker"));
    $(id).addEventListener("change", (ev) => {
      idle("picker");
      const files = [...ev.target.files];
      ev.target.value = "";
      if (id === "input-folder") takeFolder(files);
      else upload(files);
    });
  }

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
    $("add").close();
    try {
      takeFolder(await droppedFiles(ev.dataTransfer));
    } catch {
      failed("Could not read the dropped items. Press “Add matches” to choose them instead.");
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
