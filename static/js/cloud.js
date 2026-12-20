// Every round you have played, one dot each, gathered by map. Lines join the
// rounds of one match; a bigger dot means more of your kills that round.
import { h, svg } from "./dom.js";

const SPACING = 14; // between dots in a cluster
const GOLDEN_ANGLE = 2.399963;
const LABEL_ROOM = 26;

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const keyOf = (dot) => `${dot.id}:${dot.round}`;
const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

// What the colour can show: [key, label] pairs and how a round falls into them.
const COLOURS = {
  result: { label: "Result", keys: [["won", "Round won"], ["lost", "Round lost"]], of: (d) => (d.won ? "won" : "lost") },
  side: { label: "Side", keys: [["attack", "Attack"], ["defense", "Defense"], ["unknown", "Unknown"]],
    of: (d) => (d.side === "attack" || d.side === "defense" ? d.side : "unknown") },
  fate: { label: "How you went out", keys: [["survived", "Survived"], ["traded", "Died, avenged"], ["untraded", "Died, not avenged"],
    ["unknown", "Left"]], of: (d) => (d.survived ? "survived" : !d.died ? "unknown" : d.traded ? "traded" : "untraded") },
};

// Clusters are placed largest first, each at the first free spot along a spiral.
function pack(dots, stretch) {
  const byMap = new Map();
  for (const dot of dots) {
    if (!byMap.has(dot.map)) byMap.set(dot.map, []);
    byMap.get(dot.map).push(dot);
  }
  const clusters = [];
  for (const [map, list] of [...byMap].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    const radius = SPACING * Math.sqrt(list.length) + 8;
    let x = 0;
    let y = 0;
    for (let turn = 0; clusters.some((c) => Math.hypot((x - c.x), (y - c.y)) < radius + c.radius + LABEL_ROOM); turn += 0.2) {
      x = 6 * turn * Math.cos(turn) * stretch;
      y = 6 * turn * Math.sin(turn);
    }
    const points = list.map((dot, i) => ({ dot,
      x: x + SPACING * Math.sqrt(i + 0.5) * Math.cos(i * GOLDEN_ANGLE),
      y: y + SPACING * Math.sqrt(i + 0.5) * Math.sin(i * GOLDEN_ANGLE) }));
    clusters.push({ map, x, y, radius, points });
  }
  return clusters;
}

function links(cluster) {
  let path = "";
  let match = null;
  for (const p of cluster.points) {
    path += `${p.dot.id === match ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    match = p.dot.id;
  }
  return svg("path", { class: "cloud-links", d: path });
}

const fate = (dot) => (dot.survived ? "You survived." : !dot.died ? "You left the round."
  : dot.traded ? "You died and a teammate avenged you." : "You died and nobody avenged you.");

/** `view` is {colour, only, round, map}; `change` updates it and repaints. */
export function renderCloud({ rounds, matches, view, change, openRound, narrow }) {
  const colouring = COLOURS[view.colour] || COLOURS.result;
  if (!rounds.length) {
    return h("div", { class: "skeleton" }, "Your rounds appear here once a match has been analyzed.");
  }
  const dates = new Map(matches.map((m) => [m.id, when(m.timestamp)]));
  const clusters = pack(rounds, narrow ? 0.7 : 1.9);
  const panel = h("aside", { class: "panel", "aria-label": "Round details", "aria-live": "polite" });
  const circles = new Map();

  const describe = (dot) => [
    h("div", { class: "panel-kicker" }, dates.get(dot.id) || ""),
    h("div", { class: "panel-title" }, `${dot.map}, round ${dot.round}`),
    h("p", {}, `${dot.won ? "Won" : "Lost"} on ${dot.side === "attack" ? "attack" : dot.side === "defense" ? "defense" : "an unknown side"}` +
      ` as ${dot.operator}. ${plural(dot.kills, "kill")}. ${fate(dot)}`),
    h("button", { type: "button", class: "btn btn-primary", onclick: () => openRound(dot.id, dot.round) }, "Open this round"),
  ];

  // The panel shows the chosen round, or a map's rounds as a list you can reach by keyboard.
  const paint = () => {
    const chosen = rounds.find((d) => keyOf(d) === view.round);
    const inMap = view.map ? rounds.filter((d) => d.map === view.map) : null;
    circles.forEach((circle, key) => circle.classList.toggle("chosen", key === view.round));
    if (chosen) panel.replaceChildren(...describe(chosen));
    else if (inMap?.length) {
      panel.replaceChildren(h("div", { class: "panel-title" }, view.map),
        h("p", { class: "muted small" }, `${inMap.filter((d) => d.won).length} of ${plural(inMap.length, "round")} won. Newest first.`),
        h("ul", { class: "rows" }, [...inMap].reverse().slice(0, 14).map((d) => h("li", {},
          h("button", { type: "button", class: "link-btn", onclick: () => openRound(d.id, d.round) },
            `${dates.get(d.id) || ""}, round ${d.round}`),
          h("span", { class: "muted" }, d.won ? "Won" : "Lost")))));
    } else {
      panel.replaceChildren(h("div", { class: "panel-title" }, plural(rounds.length, "round")),
        h("p", { class: "muted small" },
          "Each dot is a round you played. Bigger dots are rounds where you got more kills, and lines join the rounds of one match."),
        h("p", { class: "muted small" }, "Pick a dot for that round, or a map name to list its rounds."));
    }
  };

  const picture = () => {
    const left = Math.min(...clusters.map((c) => c.x - c.radius)) - 10;
    const right = Math.max(...clusters.map((c) => c.x + c.radius)) + 10;
    const top = Math.min(...clusters.map((c) => c.y - c.radius)) - LABEL_ROOM;
    const bottom = Math.max(...clusters.map((c) => c.y + c.radius)) + 10;
    return svg("svg", { viewBox: `${left} ${top} ${right - left} ${bottom - top}`, role: "group",
      "aria-label": `${plural(rounds.length, "round")} across ${plural(clusters.length, "map")}` },
    clusters.map((cluster) => {
      const name = svg("text", { class: `cluster-name${view.map === cluster.map ? " chosen" : ""}`, x: cluster.x,
        y: cluster.y - cluster.radius - 4, tabindex: "0", role: "button" }, cluster.map);
      const select = () => { change({ map: cluster.map, round: null }, false); paint(); };
      name.addEventListener("click", select);
      name.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        ev.preventDefault();
        select();
      });
      return svg("g", {}, links(cluster), cluster.points.map(({ dot, x, y }) => {
        const tone = colouring.of(dot);
        const circle = svg("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: 4.5 + 1.7 * Math.min(dot.kills, 4),
          class: `round-dot fill-${tone}${view.only && view.only !== tone ? " dim" : ""}` },
        svg("title", {}, `${dot.map}, round ${dot.round}: ${dot.won ? "won" : "lost"}, ${plural(dot.kills, "kill")}`));
        circle.addEventListener("click", () => { change({ round: keyOf(dot) }, false); paint(); });
        circles.set(keyOf(dot), circle);
        return circle;
      }), name);
    }));
  };

  const present = new Set(rounds.map(colouring.of));
  const legend = h("div", { class: "legend" },
    h("span", { class: "muted small" }, "Colour the dots by"),
    h("div", { class: "segmented", role: "group", "aria-label": "Colour the dots by" },
      Object.entries(COLOURS).map(([id, c]) => h("button", { type: "button", "aria-pressed": String(c === colouring),
        onclick: () => change({ colour: id, only: null }) }, c.label))),
    colouring.keys.filter(([key]) => present.has(key)).map(([key, label]) => h("button", { type: "button", class: "key",
      "aria-pressed": String(view.only === key), title: "Show only these",
      onclick: () => change({ only: view.only === key ? null : key }) }, h("i", { class: `fill-${key}` }), label)));

  const figure = h("div", { class: "cloud" }, legend, picture());
  paint();
  return h("div", { class: "map" }, figure, panel);
}
