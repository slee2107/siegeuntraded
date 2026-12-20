// Every round you have played, as a table you can narrow down, with the figures
// for whatever is showing.
import { h, card, statStrip, openTable, fmtPct, fmtNum } from "./dom.js";

const STEP = 25; // rows added by each "Show more"

const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const sideName = (side) => (side === "attack" ? "Attack" : side === "defense" ? "Defense" : "Unknown");
const share = (part, whole) => (whole ? Math.round((100 * part) / whole) : null);

const ENDINGS = { survived: "Survived", traded: "Died, avenged", untraded: "Died, not avenged", left: "Left" };
const ending = (r) => (r.survived ? "survived" : !r.died ? "left" : r.traded ? "traded" : "untraded");

/** `view` is {map, side, result, end, shown}; `change` updates it and repaints. */
export function renderRoundList({ rounds, matches, view, change, openRound }) {
  const dates = new Map(matches.map((m) => [m.id, when(m.timestamp)]));
  const picked = rounds.filter((r) => (!view.map || r.map === view.map) && (!view.side || r.side === view.side) &&
    (!view.result || (r.won ? "won" : "lost") === view.result) && (!view.end || ending(r) === view.end));

  const select = (label, key, options) => h("select", { class: "btn btn-small", "aria-label": label,
    onchange: (ev) => change({ [key]: ev.target.value, shown: STEP }) },
    options.map(([value, text]) => h("option", { value, selected: value === view[key] }, text)));
  const maps = [...new Set(rounds.map((r) => r.map))].sort();
  const filtered = view.map || view.side || view.result || view.end;
  const filters = h("div", { class: "flex flex-wrap gap-2" },
    select("Map", "map", [["", "All maps"], ...maps.map((m) => [m, m])]),
    select("Side", "side", [["", "Both sides"], ["attack", "Attack"], ["defense", "Defense"]]),
    select("Result", "result", [["", "Won and lost"], ["won", "Rounds won"], ["lost", "Rounds lost"]]),
    select("How you went out", "end", [["", "Any ending"], ...Object.entries(ENDINGS)]),
    filtered && h("button", { type: "button", class: "btn btn-small",
      onclick: () => change({ map: "", side: "", result: "", end: "", shown: STEP }) }, "Clear filters"));

  const count = picked.length;
  const kills = picked.reduce((total, r) => total + r.kills, 0);
  const summary = statStrip([
    ["Rounds", count, filtered ? `of ${rounds.length}` : "all of them"],
    ["Won", fmtPct(share(picked.filter((r) => r.won).length, count)), "of these rounds"],
    ["Kills per round", fmtNum(count ? kills / count : null), `${kills} kills`],
    ["Survived", fmtPct(share(picked.filter((r) => r.survived).length, count)), "of these rounds"],
    ["Useful rounds (KOST)", fmtPct(share(picked.filter((r) => r.kost).length, count)), "kill, objective, survived or avenged"],
  ]);

  const rows = [...picked].reverse().slice(0, view.shown).map((r) => ({
    label: `Open ${r.map}, round ${r.round}, ${dates.get(r.id) || ""}`, open: () => openRound(r.id, r.round),
    cells: [
      [h("strong", {}, r.map), h("span", { class: "muted small under" }, `Round ${r.round} · ${dates.get(r.id) || ""}`)],
      h("span", { class: `chip ${r.won ? "chip-win" : "chip-loss"}` }, r.won ? "Won" : "Lost"),
      r.kills,
      ENDINGS[ending(r)],
      sideName(r.side),
      r.operator,
    ],
  }));

  return h("div", { class: "space-y-3" }, filters, summary,
    card("Rounds, newest first", h("div", {},
      count ? openTable([["Round"], ["Result"], ["Kills"], ["You"], ["Side", "wide-only"], ["Operator", "wide-only"]], rows)
        : h("p", { class: "muted" }, "No rounds match those filters."),
      count > view.shown && h("button", { type: "button", class: "btn btn-small mt-2",
        onclick: () => change({ shown: view.shown + STEP }) }, `Show more (${count - view.shown})`))));
}
