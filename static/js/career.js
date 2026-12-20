// Coaching and stats for replays that were just loaded (or the demo).
import { h } from "./dom.js";
import { focusCard } from "./home.js";
import { impactCard, renderStats } from "./stats.js";

// One match is too little to judge anyone by; say so, and how to add the rest.
const oneMatchNote = (rounds) => h("div", { class: "card space-y-2" },
  h("p", {}, `These numbers come from one match (${rounds} rounds), so expect zeros and big swings.`),
  h("p", { class: "muted small" },
    "To see all your matches together, choose the whole MatchReplay folder, not one match inside it."),
  h("button", { type: "button", class: "btn btn-primary self-start",
    onclick: () => document.getElementById("input-folder").click() }, "Choose MatchReplay folder"));

export function renderCareer({ career }) {
  const { progress, stats } = career;
  return h("div", { class: "space-y-3" },
    stats.matches.length === 1 && oneMatchNote(stats.overall.rounds),
    progress && focusCard(progress),
    // renderStats shows the same patterns further down; lead with them here.
    impactCard(stats.impact),
    renderStats({ stats: { ...stats, impact: [] }, you: stats.id, players: [] }));
}
