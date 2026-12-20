import { h, card, dot, table, leakItem, segmented, teamLabel, words } from "./dom.js";
import { roundNote } from "./notes.js";

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function describe(event) {
  if (event.kind === "kill") return `${event.time}  ${event.actor} killed ${event.target}${event.headshot ? " (headshot)" : ""}`;
  if (event.kind === "death") return `${event.time}  ${event.target} died`;
  if (event.kind === "plant") return `${event.time}  Defuser planted`;
  if (event.kind === "disable") return `${event.time}  Defuser disabled`;
  return `${event.time}  ${event.target} left the match`;
}

function tags(event) {
  return [
    event.opening && "opening", event.trade && "trade", event.traded && "was traded",
    event.teamkill && "teamkill", event.headshot && "headshot",
  ].filter(Boolean);
}

function timeline(report, round, leaks) {
  const span = Math.max(180, ...round.events.map((e) => e.elapsed + 2));
  const left = (s) => `${(100 * s) / span}%`;
  const bar = h("div", { class: "timeline", role: "group", "aria-label": `Kill timeline for round ${round.number}` },
    h("div", { class: "axis" }));

  const plant = round.events.find((e) => e.kind === "plant" || e.phase === "post_plant");
  if (plant) bar.append(h("div", { class: "postplant", style: { left: left(plant.elapsed), right: "0" }, title: "After the plant" }));
  for (let s = 0; s <= 180; s += 30) {
    bar.append(
      h("div", { class: "tickline", style: { left: left(s) } }),
      h("div", { class: "tick num", style: { left: left(s) } }, mmss(180 - s)));
  }

  // Stack markers that would overlap on the same side of the axis.
  const lanes = { above: [], below: [] };
  const placed = new Map();
  round.events.forEach((event, i) => {
    if (event.kind === "plant" || event.kind === "disable") {
      bar.append(h("div", { class: "marker plant", style: { left: left(event.elapsed) }, title: describe(event) }));
      return;
    }
    // A kill sits on the killer's side; a death without a killer on the other side.
    const team = event.actor_team ?? (event.target_team === null ? null : 1 - event.target_team);
    const above = team === report.match.recorder_team;
    const side = above ? lanes.above : lanes.below;
    const position = (100 * event.elapsed) / span;
    let lane = side.findIndex((last) => position - last > 1.7);
    if (lane === -1) lane = side.length;
    side[lane] = position;
    const top = above ? 24 - Math.min(lane, 2) * 11 : 53 + Math.min(lane, 2) * 11;
    placed.set(i, { position, top, event });
    bar.append(h("button", {
      type: "button",
      class: `marker ${team === null ? "" : above ? "team-you" : "team-enemy"}${event.opening ? " opening" : ""}`,
      style: { left: `${position}%`, top: `${top}px` },
      title: [describe(event), ...tags(event)].join(" · "),
      "aria-label": describe(event),
    }));
  });

  // Join each trade to the death it answered.
  for (const [i, trade] of placed) {
    if (!trade.event.trade) continue;
    const original = [...placed.entries()].reverse()
      .find(([j, m]) => j < i && m.event.traded && m.event.actor === trade.event.target);
    if (!original) continue;
    const from = original[1].position;
    bar.append(h("div", { class: "trade-link", title: "Trade within 5s",
      style: { left: `${from}%`, width: `${Math.max(trade.position - from, 0.4)}%`, top: "44px" } }));
  }

  for (const leak of leaks) {
    bar.append(h("div", { class: "flag", style: { left: left(leak.elapsed) },
      title: `${leak.title} · ${leak.time} · ${leak.detail}` }, "▼"));
  }
  return bar;
}

function killFeed(report, round) {
  const name = (who, team) => (who ? h("span", { class: "inline-flex items-center gap-1" }, dot(report, team), who) : "–");
  return table(["Time", "Player", "Event", "Target", "Alive (you v them)", "Flags"],
    round.events.map((e) => {
      const you = report.match.recorder_team;
      return [
        e.time, name(e.actor, e.actor_team), words(e.kind), name(e.target, e.target_team),
        `${e.alive[you]}v${e.alive[1 - you]}`, tags(e).join(", "),
      ];
    }));
}

function roundCard(ctx, round) {
  const { report, state, update } = ctx;
  const you = report.match.recorder_team;
  const leaks = report.leaks.filter((l) => l.round === round.number);
  const result = round.winner === null ? h("span", { class: "chip" }, "no result")
    : round.winner === you ? h("span", { class: "chip chip-win" }, "Won") : h("span", { class: "chip chip-loss" }, "Lost");
  const clutches = round.clutches.map((c) =>
    `${c.player} 1v${c.versus} at ${c.time}: ${c.won ? "won" : "lost"}`).join(" · ");
  const open = state.openRounds.has(round.number);

  const body = h("div", {},
    h("div", { class: "flex flex-wrap gap-2 items-center mb-2" },
      result,
      h("span", { class: "chip" }, `Your side: ${round.sides[you]}`),
      h("span", { class: "chip" }, words(round.win_condition)),
      h("span", { class: "chip num" }, `Score ${round.scores[you]}–${round.scores[1 - you]}`),
      round.overtime && h("span", { class: "chip" }, "overtime"),
      h("span", { class: "muted small" }, round.site)),
    round.events.length ? timeline(report, round, leaks) : h("p", { class: "muted small" }, "No kill-feed events in this round."),
    clutches && h("p", { class: "muted small mb-2" }, `Clutch: ${clutches}`),
    h("div", { class: "space-y-2" }, leaks.map((l) => leakItem(report, l))),
    roundNote(ctx.api, report.match.id, round.number),
    h("details", { class: "mt-2", open: open, ontoggle: (ev) => {
      if (ev.target.open) state.openRounds.add(round.number);
      else state.openRounds.delete(round.number);
    } },
      h("summary", { class: "muted small" }, `Kill feed (${round.events.length})`), killFeed(report, round)));

  const element = card(`Round ${round.number}`, body,
    h("span", { class: "muted small" }, `${leaks.length} flagged`));
  element.id = `round-${round.number}`;
  return element;
}

const diedEarly = (report, round) => round.events.some((e) =>
  (e.kind === "kill" || e.kind === "death") && e.target === report.match.recorder
  && e.phase === "action" && e.elapsed <= 30);

const FILTERS = [
  ["all", "All rounds", () => true],
  ["lost", "Lost", (report, round) => round.winner === 1 - report.match.recorder_team],
  ["flagged", "Your team flagged", (report, round) =>
    report.leaks.some((l) => l.round === round.number && l.team === report.match.recorder_team)],
  ["early", "You died early", diedEarly],
];

export function renderRounds(ctx) {
  const { report, state, update } = ctx;
  const you = report.match.recorder_team;
  const [filter, , keep] = FILTERS.find(([id]) => id === state.roundFilter) || FILTERS[0];
  const shown = report.rounds.filter((round) => keep(report, round));
  return h("div", { class: "space-y-3" },
    h("div", { class: "flex flex-wrap gap-4 muted small items-center" },
      h("span", { class: "inline-flex items-center gap-1" }, h("span", { class: "dot team-you" }), `${teamLabel(report, you)} kills (above the line)`),
      h("span", { class: "inline-flex items-center gap-1" }, h("span", { class: "dot team-enemy" }), "Enemy kills (below)"),
      h("span", {}, "White ring: opening kill"), h("span", {}, "White bar: trade"),
      h("span", {}, "◆ plant"), h("span", {}, "▼ flagged mistake"), h("span", {}, "Kill feed below each bar; hover a marker for detail")),
    segmented(FILTERS.map(([id, label, test]) => [id, `${label} (${report.rounds.filter((r) => test(report, r)).length})`]),
      filter, (value) => update({ roundFilter: value })),
    shown.length ? shown.map((round) => roundCard(ctx, round))
      : h("div", { class: "card muted" }, "No rounds match this filter."));
}
