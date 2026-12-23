// What the match meant for you, in sentences, worked out from the report.
import { h, card, openTable, fmtPct } from "./dom.js";

const ORDINALS = ["first", "second", "third", "fourth", "fifth"];
const ordinal = (n) => ORDINALS[n - 1] || `${n}th`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// How one round went for one player.
export function roundFor(report, round, name) {
  const team = report.players.find((p) => p.name === name)?.team;
  const deaths = round.events.filter((e) => (e.kind === "kill" || e.kind === "death") && e.target_team === team);
  const index = deaths.findIndex((e) => e.target === name);
  const left = round.events.some((e) => e.kind === "leave" && e.target === name);
  const kills = round.events.filter((e) => e.kind === "kill" && e.actor === name
    && e.target_team !== null && e.target_team !== team).length;
  const mine = index >= 0 ? deaths[index] : null;
  let fate;
  if (!mine) fate = left ? "Left the match" : "Survived";
  else if (deaths.length === 1) fate = "The only one of your team to die";
  else if (index === 0) fate = `Died first of ${deaths.length} team deaths`;
  else fate = `Died ${ordinal(index + 1)} of ${deaths.length} team deaths`;
  const extras = [];
  if (mine?.opening) extras.push("first death of the round");
  if (mine?.traded) extras.push("avenged");
  return { kills, died: Boolean(mine), first: index === 0 && Boolean(mine) && deaths.length > 1,
    fate: extras.length ? `${fate} (${extras.join(", ")})` : fate };
}

function rank(report, player, key) {
  const same = report.players.filter((p) => p.team === player.team);
  const best = Math.max(...same.map((p) => p[key]));
  return { team: same.filter((p) => p[key] > player[key]).length + 1, top: player[key] === best,
    all: report.players.filter((p) => p[key] > player[key]).length + 1,
    topAll: player[key] === Math.max(...report.players.map((p) => p[key])) };
}

const SHORT = ["1st", "2nd", "3rd", "4th", "5th"];

// Six figures about you in this match, laid out like the front page's Key stats.
export function keyFactsCard(report) {
  const you = report.players.find((p) => p.name === report.match.recorder);
  if (!you) return null;
  const rounds = report.rounds.map((r) => roundFor(report, r, you.name));
  const kills = rank(report, you, "kills");
  const first = rounds.filter((r) => r.first || r.fate.startsWith("The only")).length;
  const survived = rounds.filter((r) => !r.died).length;
  const figure = (label, value, sub) => h("div", {},
    h("div", { class: "stat-value num" }, value), h("div", { class: "stat-label" }, label), h("div", { class: "stat-sub" }, sub));
  return card("You in this match", h("div", { class: "key-stats" },
    figure("Kills on your team", SHORT[kills.team - 1] || `${kills.team}th`,
      `${plural(you.kills, "kill")}${kills.topAll ? ", top fragger of the match" : kills.top ? ", your team’s top fragger" : ""}`),
    figure("First of your team to die", `${first}/${rounds.length}`, "rounds"),
    figure("Survived", `${survived}/${rounds.length}`, "rounds"),
    figure("First kills", you.opening_kills, "got the first kill of the round"),
    figure("First killed", you.opening_deaths, "first player killed in the round"),
    figure("Deaths avenged", you.deaths ? fmtPct(Math.round(100 * you.traded_deaths / you.deaths)) : "–",
      `${you.traded_deaths} of ${you.deaths}, within 5 seconds`)));
}

// One line per round: result, your kills, how you went out.
export function yourRounds(report, jumpToRound) {
  const you = report.match.recorder;
  const team = report.match.recorder_team;
  if (!you) return null;
  return card("Your rounds", openTable([["Round", ""], ["Result", ""], ["Your kills", ""], ["What happened to you", ""]],
    report.rounds.map((round) => {
      const mine = roundFor(report, round, you);
      return { label: `Open round ${round.number}`, open: () => jumpToRound(round.number),
        cells: [`Round ${round.number}`, round.winner === null ? "?" : round.winner === team ? "Won" : "Lost", mine.kills, mine.fate] };
    })));
}
