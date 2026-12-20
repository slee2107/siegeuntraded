import { h, card, table, fmtPct, fmtNum } from "./dom.js";
import { SERIES, chartCard, referenceLine } from "./charts.js";

function tierList(operators) {
  return card("Operator tier list (your team)", h("div", { class: "space-y-2" },
    ["S", "A", "B", "C"].map((tier) => {
      const inTier = operators.filter((o) => o.tier === tier);
      return h("div", { class: "flex gap-3 items-start" },
        h("div", { class: "tier-badge" }, tier),
        h("div", { class: "flex flex-wrap gap-2 pt-1" },
          inTier.length ? inTier.map((o) => h("span", { class: "chip",
            title: `${o.wins}/${o.picks} rounds won, ${o.kills}K ${o.deaths}D, KOST ${o.kost}%` },
            `${o.operator} · ${fmtPct(o.win_rate)} of ${o.picks}${o.small_sample ? " *" : ""}`))
            : h("span", { class: "muted small" }, "none")));
    }),
    h("p", { class: "muted small" }, "Ranked by round win rate and KOST, smoothed toward 50%. * fewer than 5 picks: treat as a hint, not a verdict.")));
}

function playerTrend(aggregate) {
  const labels = aggregate.matches.map((m, i) => `#${i + 1} ${m.map}`);
  const players = aggregate.players.filter((p) => p.matches > 1).slice(0, 5);
  if (aggregate.match_count < 2 || !players.length) return null;
  const value = (p, i) => p.trend.find((t) => t.match === i)?.kost ?? null;
  return chartCard("KOST % across matches", {
    type: "line",
    data: { labels, datasets: players.map((p, i) => ({ label: p.name, data: labels.map((_, m) => value(p, m)),
      borderColor: SERIES[i], backgroundColor: SERIES[i], borderWidth: 2, spanGaps: true,
      pointStyle: ["circle", "rectRot", "triangle", "rect", "crossRot"][i], pointRadius: 9 - i })) },
    options: { interaction: { mode: "index", intersect: false },
      scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } },
      plugins: { legend: { position: "bottom", labels: { usePointStyle: true } } } },
    plugins: [referenceLine("y", 70, "70% target")],
  }, { headers: ["Player", ...labels], rows: players.map((p) => [p.name, ...labels.map((_, m) => fmtPct(value(p, m)))]) });
}

const WEAK_PCT = 34;
const WEAK_ROUNDS = 3;

function playbook(sites) {
  const cell = (r) => {
    if (!r.played) return "–";
    const weak = r.played >= WEAK_ROUNDS && r.pct <= WEAK_PCT;
    return h("span", { class: weak ? "weak" : "" }, `${weak ? "▼ " : ""}${fmtPct(r.pct)} (${r.won}/${r.played})`);
  };
  return card("Site playbook", h("div", {},
    table(["Map", "Bomb site", "Attack", "Defense"], sites.map((s) => [s.map, s.site, cell(s.attack), cell(s.defense)])),
    h("p", { class: "muted small mt-2" },
      `▼ marks a side you win ${WEAK_PCT}% of the time or less over at least ${WEAK_ROUNDS} rounds: worth a custom-game walkthrough.`)));
}

// Matchmaking brings dozens of one-off teammates: keep the regulars in view.
function teammates(aggregate) {
  const rows = (players) => table(["Player", "Matches", "Rounds", "K", "D", "K/D", "HS%", "KOST", "Opening"],
    players.map((p) => [p.name, p.matches, p.rounds, p.kills, p.deaths, fmtNum(p.kd),
      fmtPct(p.hs_pct), fmtPct(p.kost), `${p.opening_kills}-${p.opening_deaths}`]));
  const regulars = aggregate.players.filter((p) => p.matches > 1);
  const once = aggregate.players.filter((p) => p.matches === 1);
  if (!regulars.length || !once.length) return card("Players on your team", rows(aggregate.players));
  return card("Players on your team", h("div", {}, rows(regulars),
    h("details", { class: "mt-2" },
      h("summary", { class: "muted small" }, `Played with once (${once.length})`), rows(once))));
}

export function renderTrends(ctx) {
  const { aggregate } = ctx;
  return h("div", { class: "space-y-3" },
    aggregate.match_count < 2 && h("div", { class: "card muted" },
      "One match loaded. Upload several Match-… folders at once to compare maps and see trends over time."),
    card(`Matches: ${aggregate.wins} won, ${aggregate.losses} lost${aggregate.draws ? `, ${aggregate.draws} level` : ""}`, table(
      ["#", "Date", "Map", "Result", "Score", "Round win", "Trades", "Opening K/D"],
      aggregate.matches.map((m, i) => [i + 1, new Date(m.timestamp).toLocaleString(), m.map, m.result,
        `${m.score[0]}–${m.score[1]}`, fmtPct(m.round_win_rate), fmtPct(m.trade_efficiency), fmtNum(m.opening_kd)]))),
    playerTrend(aggregate),
    card("Maps", h("div", {},
      aggregate.best_map && h("p", { class: "small mb-2" }, `Best map: ${aggregate.best_map} · Worst map: ${aggregate.worst_map} (of maps played at least twice)`),
      table(["Map", "Matches", "Wins", "Rounds won", "Round win rate"],
        aggregate.maps.map((m) => [m.map, m.matches, m.wins, `${m.rounds_won}/${m.rounds_played}`, fmtPct(m.round_win_rate)])))),
    playbook(aggregate.sites),
    tierList(aggregate.operators),
    teammates(aggregate));
}
