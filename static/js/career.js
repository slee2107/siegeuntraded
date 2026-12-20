// Coaching and stats for replays that were just loaded (or the demo).
import { h } from "./dom.js";
import { focusCard } from "./home.js";
import { impactCard, renderStats } from "./stats.js";

export function renderCareer({ career }) {
  const { progress, stats } = career;
  return h("div", { class: "space-y-3" },
    progress && focusCard(progress),
    // renderStats shows the same patterns further down; lead with them here.
    impactCard(stats.impact),
    renderStats({ stats: { ...stats, impact: [] }, you: stats.id, players: [] }));
}
