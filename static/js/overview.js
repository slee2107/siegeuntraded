import { h, card, statStrip, table, segmented, leakItem, fmtPct, fmtNum, teamLabel, words } from "./dom.js";
import { COLORS, chartCard, referenceLine, barValues } from "./charts.js";

const teamColor = (report, team) => (team === report.match.recorder_team ? COLORS.you : COLORS.enemy);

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

function winProbability(report, team) {
  const points = [];
  const rows = [];
  for (const [i, round] of report.rounds.entries()) {
    const span = Math.max(180, ...round.win_probability.map((p) => p.elapsed)) * 1.08;
    for (const p of round.win_probability) {
      const value = Math.round((team === 0 ? p.team0 : 1 - p.team0) * 100);
      points.push({ x: i + p.elapsed / span, y: value, round: round.number, elapsed: p.elapsed });
    }
    points.push({ x: i + 0.97, y: null });
    const won = round.winner === team;
    rows.push([`R${round.number}`, round.winner === null ? "–" : won ? "Won" : "Lost", words(round.win_condition)]);
  }
  return chartCard(`Win probability: ${teamLabel(report, team)}`, {
    type: "line",
    data: { datasets: [{ data: points, borderColor: teamColor(report, team), backgroundColor: teamColor(report, team),
      borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, stepped: true, spanGaps: false }] },
    options: {
      parsing: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: {
        title: (items) => `Round ${items[0].raw.round}, ${Math.round(items[0].raw.elapsed)}s in`,
        label: (item) => ` ${item.raw.y}% estimated chance to win the round` } } },
      scales: {
        x: { type: "linear", min: 0, max: report.rounds.length, grid: { color: COLORS.grid },
          ticks: { stepSize: 1, callback: (v) => (report.rounds[v] ? `R${report.rounds[v].number}` : "") } },
        y: { min: 0, max: 100, ticks: { stepSize: 25, callback: (v) => `${v}%` } },
      },
    },
    plugins: [referenceLine("y", 50, "even")],
  }, { headers: ["Round", "Result", "How it ended"], rows, cls: "lg:col-span-2",
    extra: h("span", { class: "muted small" }, "A rough estimate from players alive, side and plant") });
}

function scoreDifferential(report, team) {
  const series = report.teams[team].momentum.series;
  return chartCard("Rounds ahead or behind", {
    type: "bar",
    data: {
      labels: series.map((s) => `R${s.round}`),
      datasets: [{ data: series.map((s) => s.differential), maxBarThickness: 24, borderRadius: 4,
        backgroundColor: series.map((s) => teamColor(report, s.differential >= 0 ? team : 1 - team)) }],
    },
    options: { scales: { y: { ticks: { stepSize: 1, precision: 0 } } }, plugins: { legend: { display: false }, tooltip: { callbacks: {
      label: (item) => ` ${series[item.dataIndex].won ? "Won" : "Lost"} the round, score gap ${item.raw > 0 ? "+" : ""}${item.raw}` } } } },
  }, { headers: ["Round", "Result", "Score gap"],
    rows: series.map((s) => [`R${s.round}`, s.won ? "Won" : "Lost", s.differential]) });
}

function kostChart(report) {
  const players = [...report.players].sort((a, b) => (b.kost ?? 0) - (a.kost ?? 0));
  const dataset = (team, label, color) => ({ label, backgroundColor: color, maxBarThickness: 16, borderRadius: 4,
    data: players.map((p) => (p.team === team ? p.kost : null)), skipNull: true });
  const you = report.match.recorder_team;
  return chartCard("Useful rounds per player (KOST)", {
    type: "bar",
    data: { labels: players.map((p) => p.name),
      datasets: [dataset(you, "Your team", COLORS.you), dataset(1 - you, "Enemy team", COLORS.enemy)] },
    options: { indexAxis: "y", layout: { padding: { right: 34 } },
      scales: { x: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } }, y: { stacked: true, grid: { display: false } } },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } } } },
    plugins: [referenceLine("x", 70, "70% target"), barValues((v) => `${v}%`)],
  }, { headers: ["Player", "Team", "KOST", "Rounds"], height: 340,
    extra: h("span", { class: "muted small" }, "Got a kill, helped the objective, survived or was avenged"),
    rows: players.map((p) => [p.name, teamLabel(report, p.team), fmtPct(p.kost), p.rounds]) });
}

function operatorChart(report, team) {
  const totals = new Map();
  for (const player of report.players.filter((p) => p.team === team)) {
    for (const op of player.operators) {
      const t = totals.get(op.operator) || { operator: op.operator, picks: 0, wins: 0 };
      t.picks += op.picks;
      t.wins += op.wins;
      totals.set(op.operator, t);
    }
  }
  const ops = [...totals.values()]
    .map((o) => ({ ...o, rate: Math.round((100 * o.wins) / o.picks) }))
    .sort((a, b) => b.picks - a.picks || b.rate - a.rate)
    .slice(0, 12);
  return chartCard(`Operator win rate: ${teamLabel(report, team)}`, {
    type: "bar",
    data: { labels: ops.map((o) => `${o.operator} (${o.picks})`),
      datasets: [{ data: ops.map((o) => o.rate), backgroundColor: teamColor(report, team), maxBarThickness: 16, borderRadius: 4 }] },
    options: { indexAxis: "y", layout: { padding: { right: 34 } },
      scales: { x: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } }, y: { grid: { display: false } } },
      plugins: { legend: { display: false }, tooltip: { callbacks: {
        label: (item) => ` won ${ops[item.dataIndex].wins} of ${ops[item.dataIndex].picks} rounds` } } } },
    plugins: [barValues((v) => `${v}%`)],
  }, { headers: ["Operator", "Picks", "Wins", "Win rate"], height: 340,
    rows: ops.map((o) => [o.operator, o.picks, o.wins, `${o.rate}%`]),
    extra: h("span", { class: "muted small" }, "picks in brackets") });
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
      h("summary", {}, "Charts and more detail"),
      h("div", { class: "space-y-3 mt-3" },
        h("div", { class: "grid lg:grid-cols-3 gap-3" }, winProbability(report, state.team), scoreDifferential(report, state.team)),
        h("div", { class: "grid lg:grid-cols-2 gap-3" }, kostChart(report), operatorChart(report, state.team)),
        h("div", { class: "grid lg:grid-cols-2 gap-3" }, sites(team), momentumCard(team)))),
    report.warnings.length > 0 && h("details", { class: "card" },
      h("summary", { class: "muted small" }, `Data notes (${report.warnings.length})`),
      h("ul", { class: "muted small mt-2 list-disc pl-5" }, report.warnings.map((w) => h("li", {}, w)))));
}
