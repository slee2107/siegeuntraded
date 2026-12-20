// The map on the home screen: you in the middle, five branches, the items of the
// chosen branch fanned out, and a panel about whatever is selected.
import { h, svg, avatar, fmtPct, fmtNum } from "./dom.js";

// Drawing units for the curves; the elements over them use the same numbers as percentages.
const WIDTH = 1000;
const HEIGHT = 620;
const MIDDLE = HEIGHT / 2;
const BRANCH_X = 280;
const BRANCH_END = BRANCH_X + 160;
const ORB_END = 205;
const MAX_LEAVES = 14;
const SPARK_MATCHES = 30;

const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const whenAt = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? ""
    : date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const plural = (count, word, more = `${word}s`) => `${count} ${count === 1 ? word : more}`;
const share = (won, rounds) => (rounds ? Math.round((100 * won) / rounds) : null);
const level = (pct) => (pct === null || pct === undefined ? null : pct >= 55 ? 3 : pct >= 45 ? 2 : 1);
const side = (name) => (name === "attack" ? "Attack" : name === "defense" ? "Defense" : "Side unknown");

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item[key])) groups.set(item[key], []);
    groups.get(item[key]).push(item);
  }
  return groups;
}

function branches({ history }) {
  const progress = history?.progress;
  const rounds = history?.rounds || [];
  const maps = [...groupBy(rounds, "map")].map(([map, list]) => {
    const rate = share(list.filter((r) => r.won).length, list.length);
    return { id: map, name: map, meta: `${rate}% of ${plural(list.length, "round")}`, level: level(rate), rounds: list };
  }).sort((a, b) => b.rounds.length - a.rounds.length || a.name.localeCompare(b.name));
  const mates = (progress?.squad || []).map((m) => ({ id: m.id, name: m.name, mate: m,
    meta: `${fmtPct(m.win_rate)} together, ${plural(m.matches, "match", "matches")}`, level: level(m.win_rate) }));
  const operators = (progress?.profile.operators || []).map((o) => ({ id: `${o.operator} ${o.side}`, name: o.operator, operator: o,
    meta: `${side(o.side)}, ${fmtPct(o.win_rate)} of ${o.rounds}`, level: level(o.win_rate) }));
  const habits = (progress?.habits || []).map((x) => ({ id: x.type, name: x.title, habit: x,
    meta: plural(x.total, "time"), level: null }));
  const review = (history?.review || []).map((r) => ({ id: `${r.id} ${r.round}`, name: `${r.map}, round ${r.round}`,
    meta: when(r.timestamp), review: r, level: null }));
  return [
    { id: "maps", hue: "hue-blue", label: "Maps played", items: maps, none: "Maps appear once a match has been analyzed." },
    { id: "mates", hue: "hue-gold", label: "Regular teammates", items: mates, none: "Nobody yet has played two of your saved matches with you." },
    { id: "operators", hue: "hue-violet", label: "Operators used", items: operators, none: "Your operators appear once a match has been analyzed." },
    { id: "habits", hue: "hue-red", label: "Costly habits", items: habits, none: "No recurring mistake found." },
    { id: "review", hue: "hue-green", label: "Rounds to re-watch", items: review, none: "No lost round stands out in your newest matches." },
  ];
}

function facts(entries) {
  return h("div", { class: "facts" }, entries.map(([label, value, sub]) => h("div", {},
    h("div", { class: "stat-label" }, label), h("div", { class: "stat-value num" }, value),
    sub && h("div", { class: "stat-sub" }, sub))));
}

// One thin bar per match or round: a shape to read at a glance, with the numbers on hover.
function spark(bars, label) {
  const top = Math.max(1, ...bars.map((b) => b.value));
  return h("div", {},
    h("div", { class: "spark", role: "img", "aria-label": label }, bars.map((b) => {
      const bar = h("i", { class: b.tone || "", title: b.title });
      bar.style.height = `${Math.round((100 * b.value) / top)}%`;
      return bar;
    })),
    h("div", { class: "stat-sub" }, label));
}

const matchRows = (matches, open) => h("ul", { class: "rows" }, matches.map((m) => h("li", {},
  h("button", { type: "button", class: "link-btn", onclick: () => open(m.id) }, `${m.map}, ${whenAt(m.timestamp)}`),
  h("span", { class: "muted num" }, `${m.result === "win" ? "Won" : m.result === "loss" ? "Lost" : "Drew"} ${m.score[0]}–${m.score[1]}`))));

const habitSpark = (progress, type) => spark(
  progress.matches.slice(-SPARK_MATCHES).map((m) => ({ value: m.habits[type] || 0, tone: m.habits[type] ? "hit" : "",
    title: `${m.map}, ${when(m.timestamp)}: ${m.habits[type] || 0}` })),
  `Times per match, last ${Math.min(progress.matches.length, SPARK_MATCHES)}`);

const VERDICTS = {
  clean: "None in your last match.",
  improved: "Better than before in your last match.",
  steady: "About the same as before in your last match.",
  slipped: "Worse than before in your last match.",
};

function overview({ history, pick }) {
  const progress = history?.progress;
  if (!history?.matches.length) {
    return [
      h("div", { class: "panel-title" }, "Nothing to map yet"),
      h("p", { class: "muted small" },
        "Open a match folder or drop .rec files. Your maps, teammates, operators and habits fill in as each match is read."),
    ];
  }
  const counted = history.matches.filter((m) => m.yours);
  const record = ["win", "loss", "draw"].map((result) => counted.filter((m) => m.result === result).length);
  const rounds = history.rounds || [];
  const deaths = rounds.filter((r) => r.died).length;
  const kills = rounds.reduce((total, r) => total + r.kills, 0);
  const figures = facts([
    ["Matches", `${record[0]}–${record[1]}${record[2] ? `–${record[2]}` : ""}`,
      history.saved > history.matches.length ? `newest ${history.matches.length} of ${history.saved}` : "won and lost"],
    ["K/D", fmtNum(deaths ? kills / deaths : kills), `${kills} kills, ${deaths} deaths`],
    ["KOST", fmtPct(share(rounds.filter((r) => r.kost).length, rounds.length)), "kill, objective, survived or avenged"],
    ["Survived", fmtPct(share(rounds.filter((r) => r.survived).length, rounds.length)), `of ${plural(rounds.length, "round")}`],
  ]);
  const focus = progress?.focus;
  const session = progress?.session;
  return [
    focus
      ? [h("div", { class: "panel-kicker" }, "Work on this next match"),
        h("div", { class: "panel-title" }, focus.title),
        h("p", {}, focus.action),
        habitSpark(progress, focus.type),
        h("p", { class: "muted small" },
          `${focus.latest} in your last ${focus.latest_rounds} rounds, ${focus.total} in total. ${VERDICTS[focus.verdict] || ""}`),
      h("button", { type: "button", class: "btn self-start", onclick: () => pick({ branch: "habits", leaf: focus.type }) },
        "See where it happened")]
      : h("div", { class: "panel-title" }, progress ? "No recurring habit found" : "Your matches"),
    figures,
    session && h("p", { class: "muted small" },
      `Last session: ${plural(session.matches, "match", "matches")}, ${session.wins} won and ${session.losses} lost, ` +
      `KOST ${fmtPct(session.kost)}.`),
  ];
}

const DETAIL = {
  maps(item, { history, open }) {
    const rate = share(item.rounds.filter((r) => r.won).length, item.rounds.length);
    const bySide = (name) => item.rounds.filter((r) => r.side === name);
    const matches = history.matches.filter((m) => m.yours && m.map === item.name);
    return [
      h("div", { class: "panel-figure" }, h("span", { class: "big num" }, `${rate}%`),
        h("span", { class: "muted small" }, "of rounds won here")),
      facts(["attack", "defense"].map((name) => {
        const list = bySide(name);
        const won = list.filter((r) => r.won).length;
        return [side(name), fmtPct(share(won, list.length)), `${won} of ${plural(list.length, "round")}`];
      })),
      spark(item.rounds.slice(-SPARK_MATCHES).map((r) => ({ value: 1 + r.kills, tone: r.won ? "won" : "lost",
        title: `Round ${r.round}: ${r.won ? "won" : "lost"}, ${plural(r.kills, "kill")}` })),
      "Recent rounds: blue won, orange lost, taller means more of your kills"),
      matchRows(matches.slice(0, 6), open),
    ];
  },
  mates(item, { viewPlayer }) {
    const m = item.mate;
    return [
      h("div", { class: "panel-figure" }, h("span", { class: "big num" }, fmtPct(m.win_rate)),
        h("span", { class: "muted small" }, `of ${m.rounds} rounds together won`)),
      facts([["Avenged you", m.traded_you, "within 5 seconds"], ["You avenged them", m.you_traded, "within 5 seconds"]]),
      h("button", { type: "button", class: "btn", onclick: () => viewPlayer(m.id) }, "See their stats"),
    ];
  },
  operators(item) {
    const o = item.operator;
    return [
      h("div", { class: "panel-figure" }, h("span", { class: "big num" }, fmtPct(o.win_rate)),
        h("span", { class: "muted small" }, `of ${plural(o.rounds, "round")} won on ${side(o.side).toLowerCase()}`)),
      facts([["Kills and deaths", `${o.kills}–${o.deaths}`], ["KOST", fmtPct(o.kost)],
        ["Survived", fmtPct(o.survival)], ["Headshots", fmtPct(o.hs_pct)]]),
      o.rounds < 10 && h("p", { class: "muted small" }, "Few rounds so far, so one result moves these a lot."),
    ];
  },
  habits(item, { history, open }) {
    const habit = item.habit;
    const progress = history.progress;
    const ids = progress.matches.filter((m) => m.habits[habit.type]).map((m) => m.id).reverse();
    const matches = ids.map((id) => history.matches.find((m) => m.id === id)).filter(Boolean);
    return [
      h("p", {}, habit.action),
      h("div", { class: "panel-figure" }, h("span", { class: "big num" }, habit.total),
        h("span", { class: "muted small" }, `across ${plural(habit.matches_with, "match", "matches")}`)),
      habitSpark(progress, habit.type),
      matchRows(matches.slice(0, 5), open),
    ];
  },
  review(item, { openRound }) {
    const r = item.review;
    return [
      h("p", {}, r.reason),
      h("button", { type: "button", class: "btn btn-primary", onclick: () => openRound(r.id, r.round) }, "Open this round"),
    ];
  },
};

function links(shown, leaves, chosen) {
  const current = shown.find((b) => b.chosen);
  const curve = (x1, y1, x2, y2, cls) => svg("path", {
    d: `M${x1},${y1} C${x1 + (x2 - x1) * 0.5},${y1} ${x2 - (x2 - x1) * 0.6},${y2} ${x2},${y2}`, class: cls });
  return svg("svg", { class: "links", viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: "none", "aria-hidden": "true" },
    shown.map((b) => curve(ORB_END, MIDDLE, BRANCH_X, b.y, `${b.hue}${b.chosen ? " chosen" : ""}`)),
    leaves.map((leaf) => curve(BRANCH_END, current.y, leaf.x, leaf.y,
      `${current.hue}${leaf.item.id === chosen ? " chosen" : ""}`)));
}

const place = (element, x, y) => {
  element.style.setProperty("--x", `${(100 * x) / WIDTH}%`);
  element.style.setProperty("--y", `${(100 * y) / HEIGHT}%`);
  return element;
};

/** `selection` is {branch, leaf}; `pick` changes it and repaints. */
export function renderMap({ history, selection, pick, open, openRound, viewPlayer }) {
  const all = branches({ history });
  const current = all.find((b) => b.id === selection.branch) || all[0];
  const chosen = current.items.find((item) => item.id === selection.leaf);
  const shown = all.map((b, i) => ({ ...b, chosen: b === current, y: MIDDLE + (i - (all.length - 1) / 2) * 100 }));

  // Fan the items on an arc that bulges to the right.
  const items = current.items.slice(0, MAX_LEAVES);
  const gap = Math.min(52, (HEIGHT - 44) / Math.max(items.length - 1, 1));
  const leaves = items.map((item, i) => {
    const y = MIDDLE + (i - (items.length - 1) / 2) * gap;
    return { item, y, x: 540 + 90 * Math.sqrt(Math.max(0, 1 - ((y - MIDDLE) / 340) ** 2)) };
  });

  const progress = history?.progress;
  const orb = h("button", { type: "button", class: "orb", onclick: () => pick({ leaf: null }),
    title: "Show your overall numbers" },
  avatar(progress?.player || "You"),
  h("strong", {}, progress?.player || "You"),
  h("span", { class: "big num" }, fmtPct(share((history?.rounds || []).filter((r) => r.won).length, history?.rounds?.length))),
  h("span", { class: "muted small" }, "rounds won"));

  const graph = h("div", { class: "graph" },
    links(shown, leaves, chosen?.id),
    orb,
    h("div", { class: "branches" }, shown.map((b) => place(h("button", { type: "button", class: `branch ${b.hue}`,
      "aria-pressed": String(b.chosen), onclick: () => pick({ branch: b.id, leaf: null }) },
    h("span", { class: "count num" }, history?.matches.length ? b.items.length : "–"),
    h("span", { class: "name" }, b.label)), BRANCH_X, b.y))),
    leaves.length
      ? h("div", { class: "leaves" }, leaves.map(({ item, x, y }) => place(h("button", { type: "button", class: `leaf ${current.hue}`,
        "aria-pressed": String(item === chosen), onclick: () => pick({ branch: current.id, leaf: item.id }) },
      h("span", { class: "node", "aria-hidden": "true" }),
      h("span", { class: "leaf-text" },
        h("span", { class: "leaf-name" }, item.name),
        h("span", { class: "leaf-meta" }, item.meta,
          item.level && h("span", { class: `meter level-${item.level}`, "aria-hidden": "true" }, h("i"), h("i"), h("i"))))), x, y)))
      : h("p", { class: "graph-empty" }, current.none),
    current.items.length > items.length && h("p", { class: "graph-more" },
      `${current.items.length - items.length} more under Stats`));

  const panel = h("aside", { class: "panel", "aria-label": "Details", "aria-live": "polite" },
    chosen
      ? [h("button", { type: "button", class: "btn btn-small self-start", onclick: () => pick({ leaf: null }) }, "‹ Overview"),
        h("div", { class: "panel-title" }, chosen.name),
        DETAIL[current.id](chosen, { history, open, openRound, viewPlayer })]
      : overview({ history, pick }));

  return h("div", { class: "map" }, graph, panel);
}
