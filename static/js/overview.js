import { h, card, statStrip, table, segmented, leakItem, fmtPct, fmtNum, teamLabel, words } from "./dom.js";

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

function roundStrip(report, team, jumpToRound) {
  return h("div", { class: "round-strip", "aria-label": "Round results" }, report.rounds.map((round) => {
    const result = round.winner === null ? "none" : round.winner === team ? "won" : "lost";
    const mark = result === "won" ? "Won" : result === "lost" ? "Lost" : "?";
    return h("button", { type: "button", class: `round-pill ${result}`, onclick: () => jumpToRound(round.number),
      title: `Round ${round.number}: ${result}, ${words(round.win_condition)}, ${round.site}` },
      h("span", { class: "muted small" }, `Round ${round.number}`),
      h("strong", {}, mark),
      h("span", { class: "muted small" }, round.sides[team] === "attack" ? "Attack" : round.sides[team] === "defense" ? "Defense" : "?"));
  }));
}

const recordText = (r) => (r.played ? `${fmtPct(r.pct)} (${r.won}/${r.played})` : "–");

function sites(team) {
  return card("Win rate by bomb site", table(["Bomb site", "Attacking", "Defending"],
    team.sites.map((s) => [s.site, recordText(s.attack), recordText(s.defense)])));
}

function momentumCard(team) {
  const m = team.momentum;
  return card("Streaks", h("div", {},
    table(["Situation", "Rounds won"], [
      ["Right after a lost round", recordText(m.after_loss)],
      ["Right after losing while ahead", recordText(m.after_throw)],
      ["Longest win streak", m.longest_win_streak],
      ["Longest loss streak", m.longest_loss_streak],
    ]),
    h("p", { class: "muted small mt-2" }, m.tilt_detected
      ? "This team wins noticeably less often right after losing a round."
      : "Losing a round did not noticeably change the next one (or there are too few rounds to tell).")));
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
  const team = report.teams[state.team];
  const leaks = report.leaks.filter((l) => l.team === state.team);
  const high = leaks.filter((l) => l.severity === "high");

  return h("div", { class: "space-y-3" },
    segmented([[report.match.recorder_team, "Your team"], [1 - report.match.recorder_team, "Enemy team"]],
      state.team, (value) => update({ team: value })),
    roundStrip(report, state.team, jumpToRound),
    // A spectator's replay has no "you" to explain the result to.
    report.match.recorder && state.team === report.match.recorder_team && storyCard(report, jumpToRound),
    kpiRow(team),
    card(`${state.team === report.match.recorder_team ? "Your team’s" : "Their"} costliest mistakes (${high.length})`,
      h("div", { class: "space-y-2" },
        high.length ? high.map((l) => leakItem(report, l, jumpToRound)) : h("p", { class: "muted" }, "None spotted."))),
    h("details", { class: "more", open: state.moreOpen, ontoggle: (ev) => { state.moreOpen = ev.target.open; } },
      h("summary", {}, "Bomb sites and streaks"),
      h("div", { class: "space-y-3 mt-3" },
        h("div", { class: "grid lg:grid-cols-2 gap-3" }, sites(team), momentumCard(team)))),
    report.warnings.length > 0 && h("details", { class: "card" },
      h("summary", { class: "muted small" }, `Data notes (${report.warnings.length})`),
      h("ul", { class: "muted small mt-2 list-disc pl-5" }, report.warnings.map((w) => h("li", {}, w)))));
}
