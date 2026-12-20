// Tracker-style stats for you, or anyone who appears in your saved matches.
import { h, card, table, statStrip, fmtPct, fmtNum } from "./dom.js";
import { COLORS, chartCard, referenceLine } from "./charts.js";

const sorts = new Map(); // table id -> {column, down}, kept while the home screen repaints

const MOMENTS = {
  first_kill: (who) => (who ? `${who} gets the first kill` : "You get the first kill"),
  first_death: (who) => (who ? `${who} dies first` : "You die first"),
  team_first: (who) => (who ? "Their team gets the first pick" : "Your team gets the first pick"),
  early_death: (who) => (who ? `${who} is dead within 30 seconds` : "You are dead within 30 seconds"),
  traded: (who) => (who ? "Their death is avenged" : "Your death is avenged"),
};

// How the round win rate moves with a few moments. `who` is empty for yourself.
export function impactCard(impact, who = "") {
  if (!impact.length) return null;
  const rate = (side) => [h("strong", {}, `${Math.round(side.pct)}%`),
    h("span", { class: "muted small" }, ` of ${side.rounds}`)];
  const rows = impact.map((item) => {
    const gap = Math.round(item.yes.pct - item.no.pct);
    return [MOMENTS[item.key](who), rate(item.yes), rate(item.no),
      h("span", { class: `chip ${gap >= 10 ? "chip-win" : gap <= -10 ? "chip-loss" : ""}` },
        `${gap > 0 ? "+" : gap < 0 ? "−" : ""}${Math.abs(gap)} points`)];
  });
  return card(who ? `What changes ${who}’s round win rate` : "What changes your win rate", h("div", {},
    table(["When…", "Won", "If not", "Gap"], rows),
    h("p", { class: "muted small mt-2" },
      "Rounds won when it happens and when it does not. Patterns, not proof of cause: with few rounds, " +
      "a single result moves them a lot.")), null, "impact");
}

const sideName = (side) => (side === "attack" ? "ATK" : side === "defense" ? "DEF" : "?");
const day = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

// A table that sorts when a column title is clicked.
// columns: [{title, value(row), show?(row)}]
function sortable(id, columns, rows) {
  const box = h("div", { class: "table-wrap" });
  const paint = (focus) => {
    const sort = sorts.get(id);
    const ordered = [...rows];
    if (sort) {
      const value = columns[sort.column].value;
      ordered.sort((a, b) => {
        const [x, y] = [value(a) ?? -1, value(b) ?? -1];
        const order = typeof x === "string" ? x.localeCompare(y) : x - y;
        return sort.down ? -order : order;
      });
    }
    const headers = columns.map((column, i) => {
      const active = sort?.column === i;
      return h("th", { scope: "col", "aria-sort": active ? (sort.down ? "descending" : "ascending") : "none" },
        h("button", { type: "button", class: "th-sort", onclick: () => {
          // Numbers are most interesting from the top, names from A.
          const down = active ? !sort.down : typeof column.value(rows[0] ?? {}) !== "string";
          sorts.set(id, { column: i, down });
          paint(i);
        } }, column.title, active ? (sort.down ? " ▼" : " ▲") : ""));
    });
    box.replaceChildren(h("table", { class: "data num" },
      h("thead", {}, h("tr", {}, headers)),
      h("tbody", {}, ordered.map((row) => h("tr", {},
        columns.map((c) => h("td", {}, c.show ? c.show(row) : c.value(row))))))));
    if (focus !== undefined) box.querySelectorAll(".th-sort")[focus]?.focus();
  };
  paint();
  return box;
}

const pctColumn = (title, key) => ({ title, value: (r) => r[key], show: (r) => fmtPct(r[key]) });
const combat = [
  { title: "K", value: (r) => r.kills },
  { title: "D", value: (r) => r.deaths },
  { title: "K/D", value: (r) => r.kd, show: (r) => fmtNum(r.kd) },
  pctColumn("HS%", "hs_pct"),
  pctColumn("KOST", "kost"),
];

function lookup(data, pick) {
  const shown = data.stats.id;
  const input = h("input", { type: "text", class: "text-input", id: "player-lookup", list: "player-names",
    placeholder: "Look up a teammate or opponent", "aria-label": "Look up a player" });
  const submit = () => {
    const typed = input.value.trim().toLowerCase();
    if (!typed) return;
    const found = data.players.find((p) => p.name.toLowerCase() === typed)
      || data.players.find((p) => p.name.toLowerCase().startsWith(typed));
    if (found) pick(found.id);
    else input.setCustomValidity("No player by that name in your saved matches."), input.reportValidity();
  };
  input.addEventListener("input", () => {
    input.setCustomValidity("");
    // Choosing a suggestion fills in a whole name: go straight there.
    if (data.players.some((p) => p.name === input.value)) submit();
  });
  const together = (p) => [p.with_you && `${p.with_you} with you`, p.against_you && `${p.against_you} against`]
    .filter(Boolean).join(", ");
  return h("form", { class: "flex flex-wrap gap-2", onsubmit: (ev) => { ev.preventDefault(); submit(); } },
    input,
    h("datalist", { id: "player-names" }, data.players.map((p) =>
      h("option", { value: p.name }, p.id === data.you ? "you" : together(p)))),
    h("button", { type: "submit", class: "btn" }, "Show stats"),
    shown !== data.you && data.you && h("button", { type: "button", class: "btn", onclick: () => pick(null) }, "Back to me"));
}

const RANGES = [["", "All matches"], ["50", "Last 50"], ["20", "Last 20"], ["10", "Last 10"], ["5", "Last 5"]];

function filters(data, filter, narrow) {
  const select = (label, key, options) => h("select", { class: "btn btn-small", "aria-label": label,
    onchange: (ev) => narrow({ [key]: ev.target.value }) },
    options.map(([value, text]) => h("option", { value, selected: value === (filter[key] || "") }, text)));
  const maps = data.stats?.maps_seen || (filter.map ? [filter.map] : []);
  return h("div", { class: "flex flex-wrap gap-2" },
    select("Which matches", "last", RANGES),
    select("Which map", "map", [["", "All maps"], ...maps.map((m) => [m, m])]));
}

function header(data, pick, filter, narrow) {
  const { stats } = data;
  const known = data.players.find((p) => p.id === stats.id);
  const note = stats.id === data.you ? "You"
    : [known?.with_you && `${known.with_you} matches with you`, known?.against_you && `${known.against_you} against you`]
      .filter(Boolean).join(" · ");
  return h("div", { class: "card space-y-2" },
    h("div", { class: "flex flex-wrap items-baseline gap-2" },
      h("span", { class: "panel-title" }, stats.name), h("span", { class: "chip" }, note || "Seen in your matches")),
    h("p", { class: "muted small" },
      `From ${stats.record.matches} saved match${stats.record.matches === 1 ? "" : "es"}, ` +
      `${stats.overall.rounds} rounds. Rank and lifetime totals are not stored in replay files.`),
    pick && lookup(data, pick),
    narrow && filters(data, filter, narrow));
}

function headline(stats, yours) {
  const { record, overall } = stats;
  const recent = [...stats.matches].reverse().slice(-20);
  const entries = overall.entry_kills + overall.entry_deaths;
  // Under someone else's numbers, yours for the same filter.
  const you = (text, value) => (yours ? `${text} · you: ${value(yours)}` : text);
  return statStrip([
    ["Match win rate", fmtPct(record.match_win_rate),
      you(`${record.wins}–${record.losses}${record.draws ? `–${record.draws}` : ""}`, (y) => fmtPct(y.record.match_win_rate))],
    ["Round win rate", fmtPct(overall.win_rate), you(`${overall.won} of ${overall.rounds}`, (y) => fmtPct(y.overall.win_rate))],
    ["K/D", fmtNum(overall.kd), you(`${overall.kills} ${overall.kills === 1 ? "kill" : "kills"}, ${overall.deaths} ${overall.deaths === 1 ? "death" : "deaths"}`, (y) => fmtNum(y.overall.kd)),
      { trail: recent.map((m) => m.kd) }],
    ["Kills per round", fmtNum(overall.kills_per_round), you("enemy kills only", (y) => fmtNum(y.overall.kills_per_round))],
    ["Headshots", fmtPct(overall.hs_pct), you("of kills", (y) => fmtPct(y.overall.hs_pct))],
    ["Useful rounds (KOST)", fmtPct(overall.kost), you("kill, objective, survived or avenged", (y) => fmtPct(y.overall.kost))],
    ["Survived", fmtPct(overall.survival), you("of rounds", (y) => fmtPct(y.overall.survival))],
    ["First fights", `${overall.entry_kills}–${overall.entry_deaths}`,
      you(entries ? `${Math.round((100 * overall.entry_kills) / entries)}% won, at the start of a round` : "none yet",
        (y) => `${y.overall.entry_kills}–${y.overall.entry_deaths}`), { icon: "swords" }],
  ]);
}

function highlights(stats) {
  const clutches = stats.clutches.filter((c) => c.attempts);
  const names = { 2: "2 kills", 3: "3 kills", 4: "4 kills", 5: "Aces" };
  const { overall } = stats;
  const teamplay = [["Revenge kills", overall.trade_kills], ["Deaths a teammate avenged", overall.traded_deaths],
    ["Teamkills", overall.teamkills]];
  // A box of nothing but zeros says nothing, so only those with something show.
  const cards = [
    clutches.length > 0 && card("Clutches", sortable("clutches", [
      { title: "Situation", value: (c) => c.versus },
      { title: "Won", value: (c) => c.wins },
      { title: "Tried", value: (c) => c.attempts },
    ], clutches)),
    stats.multikills.some((m) => m.rounds) && card("Multi-kill rounds",
      h("div", { class: "grid grid-cols-4 gap-2 text-center" }, stats.multikills.map((m) => h("div", {},
        h("div", { class: "stat-value" }, m.rounds), h("div", { class: "muted small" }, names[m.kills]))))),
    teamplay.some(([, count]) => count) && card("Teamplay", sortable("teamplay", [
      { title: "What", value: (r) => r[0] },
      { title: "Count", value: (r) => r[1] },
    ], teamplay)),
  ].filter(Boolean);
  return cards.length > 0 && h("div", { class: "grid lg:grid-cols-3 gap-3" }, cards);
}

function kdChart(stats) {
  const lines = [...stats.matches].reverse().slice(-30);
  if (lines.length < 2) return null;
  const labels = lines.map((m) => day(m.timestamp));
  return chartCard("K/D by match", {
    type: "line",
    data: { labels, datasets: [{ label: "K/D", data: lines.map((m) => m.kd), borderColor: COLORS.you,
      backgroundColor: COLORS.you, borderWidth: 2, pointRadius: 4 }] },
    options: { interaction: { mode: "index", intersect: false }, scales: { y: { beginAtZero: true } },
      plugins: { legend: { display: false }, tooltip: { callbacks: {
        title: (items) => `${lines[items[0].dataIndex].map}, ${labels[items[0].dataIndex]}` } } } },
    plugins: [referenceLine("y", 1, "1.0")],
  }, { headers: ["Date", "Map", "K/D"], rows: lines.map((m, i) => [labels[i], m.map, fmtNum(m.kd)]), height: 200 });
}

function spawnCard(stats) {
  if (!stats.spawns.length) return null;
  return card("Attack spawns", sortable("spawns", [
    { title: "Map", value: (s) => s.map },
    { title: "Spawn", value: (s) => s.spawn },
    { title: "Rounds", value: (s) => s.rounds },
    pctColumn("Win%", "win_rate"),
    pctColumn("Survived", "survival"),
    { title: "Dead in 30s", value: (s) => s.early_deaths },
    ...combat,
  ], stats.spawns));
}

// Without `pick` and `narrow` it is read-only.
export function renderStats(data, { pick = null, filter = {}, narrow = null, open = null } = {}) {
  const { stats } = data;
  if (!stats) {
    if (!filter.map && !filter.last) return h("div", { class: "card muted" }, "No stats yet. Analyze a match first.");
    return h("div", { class: "card space-y-2" },
      h("p", { class: "muted" }, "No rounds for this player on that map."),
      h("button", { type: "button", class: "btn", onclick: () => narrow({ map: "", last: "" }) }, "Show all matches"));
  }
  const someoneElse = stats.id !== data.you;
  return h("div", { class: "space-y-3" },
    header(data, pick, filter, narrow),
    headline(stats, data.yours),
    impactCard(stats.impact, someoneElse ? stats.name : ""),
    highlights(stats),
    kdChart(stats),
    card("Operators", sortable("operators", [
      { title: "Operator", value: (o) => o.operator },
      { title: "Side", value: (o) => sideName(o.side) },
      { title: "Rounds", value: (o) => o.rounds },
      pctColumn("Win%", "win_rate"), ...combat,
    ], stats.operators)),
    card("Maps", sortable("maps", [
      { title: "Map", value: (m) => m.map },
      { title: "Matches", value: (m) => m.matches },
      pctColumn("Match win%", "match_win_rate"),
      pctColumn("Round win%", "win_rate"), ...combat,
    ], stats.maps)),
    spawnCard(stats),
    card("Attack and defense", sortable("sides", [
      { title: "Side", value: (s) => (s.side === "attack" ? "Attack" : "Defense") },
      { title: "Rounds", value: (s) => s.rounds },
      pctColumn("Win%", "win_rate"), ...combat, pctColumn("Survived", "survival"),
    ], stats.sides)),
    card("Match by match", sortable("matches", [
      { title: "Date", value: (m) => m.timestamp, show: (m) => (open
        ? h("button", { type: "button", class: "link-btn", "aria-label": `Open ${m.map}, ${day(m.timestamp)}`,
          onclick: () => open(m.id) }, day(m.timestamp))
        : day(m.timestamp)) },
      { title: "Map", value: (m) => m.map },
      { title: "Result", value: (m) => m.result, show: (m) => `${m.result} ${m.score[0]}–${m.score[1]}` },
      ...combat,
    ], stats.matches)));
}
