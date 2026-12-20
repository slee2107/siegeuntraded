import { h, dot, leakItem, segmented } from "./dom.js";
import { roundNote } from "./notes.js";

// How a round ended, told from your side: [when you won, when you lost].
const ENDINGS = {
  elimination: ["you took out the whole enemy team", "your whole team was taken out"],
  defuser_detonated: ["the defuser went off", "the defuser went off"],
  defuser_disabled: ["the defuser was disabled", "the defuser was disabled"],
  time: ["time ran out", "time ran out"],
};

const SIDES = { attack: "You attacked", defense: "You defended" };

const isYou = (report, name) => Boolean(name) && name === report.match.recorder;
const named = (report, name, capital = false) => (isYou(report, name) ? (capital ? "You" : "you") : name);

// One kill-feed entry as a sentence, and the side that made the play.
function sentence(report, round, event) {
  const sideTeam = (side) => {
    const team = round.sides.indexOf(side);
    return team === -1 ? null : team;
  };
  if (event.kind === "plant") {
    return { team: sideTeam("attack"), text: "Defuser planted. The clock now counts down the defuser." };
  }
  if (event.kind === "disable") return { team: sideTeam("defense"), text: "Defuser disabled." };
  if (event.kind === "leave") return { team: null, text: `${named(report, event.target, true)} left the match.` };
  if (event.kind === "death") return { team: null, text: `${named(report, event.target, true)} died.` };

  const notes = [
    event.teamkill && "own teammate",
    event.opening && "first kill of the round",
    event.trade && event.avenges.length > 0
      && `revenge for ${event.avenges.map((name) => named(report, name)).join(" and ")}`,
    event.headshot && "headshot",
  ].filter(Boolean);
  const team = event.actor_team ?? (event.target_team === null ? null : 1 - event.target_team);
  return { team, text: `${named(report, event.actor, true)} killed ${named(report, event.target)}`, notes };
}

function playByPlay(report, round) {
  const you = report.match.recorder_team;
  const alive = (event, team) => h("span", { class: "inline-flex items-center gap-1" }, dot(report, team), event.alive[team]);
  return h("div", { class: "table-wrap" },
    h("table", { class: "data num plays" },
      h("thead", {}, h("tr", {},
        h("th", { scope: "col" }, "Clock"),
        h("th", { scope: "col" }, "What happened"),
        h("th", { scope: "col" }, "Players left"))),
      h("tbody", {}, round.events.map((event) => {
        const play = sentence(report, round, event);
        const mine = isYou(report, event.actor) || isYou(report, event.target);
        return h("tr", { class: mine ? "mine" : null },
          // The row for the plant already says the clock has changed.
          h("td", { class: "muted" }, event.time.replace(" (defuser)", "")),
          h("td", {},
            dot(report, play.team),
            h("span", {}, play.text),
            play.notes?.length ? h("span", { class: "muted" }, ` · ${play.notes.join(", ")}`) : null),
          h("td", {}, h("span", { class: "inline-flex items-center gap-2" }, alive(event, you), alive(event, 1 - you))));
      }))));
}

function clutchLine(report, clutch) {
  const who = named(report, clutch.player, true);
  const was = isYou(report, clutch.player) ? "were" : "was";
  return `${who} ${was} the last one alive against ${clutch.versus} and ${clutch.won ? "won" : "lost"} the round.`;
}

function mistakes(ctx, round) {
  const { report } = ctx;
  const you = report.match.recorder_team;
  const leaks = report.leaks.filter((l) => l.round === round.number);
  const ours = leaks.filter((l) => l.team === you);
  const theirs = leaks.filter((l) => l.team !== you);
  const list = (items) => h("div", { class: "space-y-2" }, items.map((l) => leakItem(report, l)));
  return h("div", { class: "mt-3" },
    h("h3", { class: "small mb-2" }, "Your team’s mistakes"),
    ours.length ? list(ours) : h("p", { class: "muted small" }, "None spotted in this round."),
    theirs.length > 0 && h("details", { class: "mt-2" },
      h("summary", { class: "muted small" }, `Enemy mistakes (${theirs.length})`), list(theirs)));
}

function roundCard(ctx, round) {
  const { report, state } = ctx;
  const you = report.match.recorder_team;
  const won = round.winner === you;
  const result = round.winner === null ? h("span", { class: "chip" }, "No result")
    : won ? h("span", { class: "chip chip-win" }, "Won") : h("span", { class: "chip chip-loss" }, "Lost");
  const ending = round.winner === null ? null : ENDINGS[round.win_condition]?.[won ? 0 : 1];
  const count = report.leaks.filter((l) => l.round === round.number && l.team === you).length;
  const story = [SIDES[round.sides[you]], ending].filter(Boolean).join(", ");

  return h("details", {
    class: `card round ${round.winner === null ? "" : won ? "won" : "lost"}`, id: `round-${round.number}`, open: state.openRounds.has(round.number),
    ontoggle: (ev) => {
      if (ev.target.open) state.openRounds.add(round.number);
      else state.openRounds.delete(round.number);
    },
  },
    h("summary", { class: "round-head" },
      h("strong", {}, `Round ${round.number}`),
      result,
      h("span", { class: "round-story" }, story ? `${story.charAt(0).toUpperCase()}${story.slice(1)}` : ""),
      h("span", { class: "num muted small" }, `Score ${round.scores[you]}–${round.scores[1 - you]}`),
      h("span", { class: "muted small round-count" }, count ? `${count} ${count === 1 ? "mistake" : "mistakes"}` : "")),
    h("div", { class: "mt-3" },
      h("p", { class: "muted small mb-2" }, [`Bomb site: ${round.site}`, round.overtime && "overtime"].filter(Boolean).join(" · ")),
      round.events.length ? playByPlay(report, round)
        : h("p", { class: "muted small" }, "The replay has no kills or deaths for this round."),
      round.clutches.map((c) => h("p", { class: "small mt-2" }, clutchLine(report, c))),
      mistakes(ctx, round),
      roundNote(ctx.api, report.match.id, round.number)));
}

const diedEarly = (report, round) => round.events.some((e) =>
  (e.kind === "kill" || e.kind === "death") && e.target === report.match.recorder
  && e.phase === "action" && e.elapsed <= 30);

const FILTERS = [
  ["all", "All rounds", () => true],
  ["lost", "Rounds you lost", (report, round) => round.winner === 1 - report.match.recorder_team],
  ["flagged", "With mistakes", (report, round) =>
    report.leaks.some((l) => l.round === round.number && l.team === report.match.recorder_team)],
  ["early", "You died early", diedEarly],
];

export function renderRounds(ctx) {
  const { report, state, update } = ctx;
  const you = report.match.recorder_team;
  const [filter, , keep] = FILTERS.find(([id]) => id === state.roundFilter) || FILTERS[0];
  const shown = report.rounds.filter((round) => keep(report, round));
  return h("div", { class: "space-y-3" },
    h("p", { class: "muted small" }, "Open a round to read what happened, kill by kill."),
    segmented(FILTERS.map(([id, label, test]) => [id, `${label} (${report.rounds.filter((r) => test(report, r)).length})`]),
      filter, (value) => update({ roundFilter: value })),
    h("div", { class: "flex flex-wrap gap-4 muted small" },
      h("span", { class: "inline-flex items-center gap-1" }, dot(report, you), "Your team"),
      h("span", { class: "inline-flex items-center gap-1" }, dot(report, 1 - you), "Enemy team")),
    shown.length ? shown.map((round) => roundCard(ctx, round))
      : h("div", { class: "card muted" }, "No rounds match this filter."));
}
