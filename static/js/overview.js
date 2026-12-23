import { h, card, statStrip, segmented, leakItem, fmtPct } from "./dom.js";
import { keyFactsCard, yourRounds } from "./facts.js";

function kpiRow(team) {
  const k = team.kpis;
  const firsts = k.opening.kills + k.opening.deaths;
  return statStrip([
    ["Rounds won", fmtPct(k.round_win_rate.pct), `${k.round_win_rate.won} of ${k.round_win_rate.played} rounds`],
    ["Got the first kill", fmtPct(firsts ? Math.round((100 * k.opening.kills) / firsts) : null),
      `${k.opening.kills} of ${firsts} rounds`],
    ["Deaths avenged", fmtPct(k.trade_efficiency.pct),
      `${k.trade_efficiency.traded} of ${k.trade_efficiency.deaths}: a teammate killed the killer within 5 seconds`],
    ["Won when ahead", fmtPct(k.man_advantage.pct), k.man_advantage.had
      ? `${k.man_advantage.converted} of ${k.man_advantage.had} ${k.man_advantage.had === 1 ? "round" : "rounds"} with 2 or more extra players alive`
      : "never had 2 or more extra players alive"],
  ]);
}

function storyCard(report, jumpToRound) {
  const { story } = report;
  if (!story.factors.length && !story.review.length) return null;
  const title = story.result === "win" ? "Why you won" : story.result === "loss" ? "Why you lost" : "How it went";
  const roundButtons = (numbers) => numbers.map((n) =>
    h("button", { type: "button", class: "btn btn-small", onclick: () => jumpToRound(n) }, `R${n}`));

  const factors = h("ul", { class: "space-y-2" }, story.factors.map((f) =>
    h("li", { class: `leak ${f.tone}` },
      h("div", {}, h("strong", {}, f.title)),
      h("div", { class: "muted small mt-1" }, f.detail),
      f.rounds.length > 0 && h("div", { class: "flex flex-wrap gap-1 mt-1" }, roundButtons(f.rounds)))));

  const review = story.review.length > 0 && h("div", {},
    h("h3", { class: "small muted mb-2" }, "Rounds worth re-watching"),
    h("ul", { class: "space-y-2" }, story.review.map((r) =>
      h("li", { class: "leak" },
        h("div", { class: "flex items-center gap-2" }, h("strong", {}, `Round ${r.round}`),
          h("button", { type: "button", class: "btn btn-small ml-auto", onclick: () => jumpToRound(r.round) }, "View round")),
        h("div", { class: "muted small mt-1" }, r.reason)))));

  return card(title, h("div", { class: review ? "grid lg:grid-cols-2 gap-3" : "" }, factors, review));
}

export function renderOverview(ctx) {
  const { report, state, update, jumpToRound } = ctx;
  const spectator = !report.match.recorder; // no "you" in this replay
  const team = spectator ? state.team : report.match.recorder_team;
  const leaks = report.leaks.filter((l) => l.team === team);
  const high = leaks.filter((l) => l.severity === "high");

  return h("div", { class: "space-y-3" },
    spectator && segmented([[0, "Team 1"], [1, "Team 2"]], state.team, (value) => update({ team: value })),
    spectator ? kpiRow(report.teams[team]) : keyFactsCard(report),
    !spectator && storyCard(report, jumpToRound),
    card(`${spectator ? "Their" : "Your team’s"} costliest mistakes (${high.length})`,
      h("div", { class: "space-y-2" },
        high.length ? high.map((l) => leakItem(report, l, jumpToRound)) : h("p", { class: "muted" }, "None spotted."))),
    yourRounds(report, jumpToRound),
    report.warnings.length > 0 && h("details", { class: "card" },
      h("summary", { class: "muted small" }, `Data notes (${report.warnings.length})`),
      h("ul", { class: "muted small mt-2 list-disc pl-5" }, report.warnings.map((w) => h("li", {}, w)))));
}
