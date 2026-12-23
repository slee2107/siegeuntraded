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

export function keyFacts(report) {
  const you = report.players.find((p) => p.name === report.match.recorder);
  if (!you) return [];
  const rounds = report.rounds.map((r) => roundFor(report, r, you.name));
  const facts = [];
  const kills = rank(report, you, "kills");
  if (kills.topAll) facts.push(`You were the top fragger of the match, with ${plural(you.kills, "kill")}.`);
  else if (kills.top) facts.push(`You were your team’s top fragger, with ${plural(you.kills, "kill")}.`);
  else facts.push(`You had your team’s ${ordinal(kills.team)}-most kills: ${you.kills}.`);

  const firstDeaths = rounds.filter((r) => r.first).length;
  const onlyDeaths = rounds.filter((r) => r.died && r.fate.startsWith("The only")).length;
  const survived = rounds.filter((r) => !r.died).length;
  if (firstDeaths) facts.push(`You were the first of your team to die in ${firstDeaths} of ${rounds.length} rounds.`);
  if (onlyDeaths) facts.push(`You were the only one of your team to die in ${plural(onlyDeaths, "round")}.`);
  facts.push(`You survived ${survived} of ${rounds.length} rounds.`);
  if (you.opening_kills) facts.push(`You got the first kill of the round ${plural(you.opening_kills, "time")}.`);
  if (you.opening_deaths) facts.push(`You were the first player killed in the round ${plural(you.opening_deaths, "time")}.`);
  if (you.deaths) facts.push(`${you.traded_deaths} of your ${plural(you.deaths, "death")} ${you.traded_deaths === 1 ? "was" : "were"} avenged by a teammate within 5 seconds (${fmtPct(Math.round(100 * you.traded_deaths / you.deaths))}).`);
  if (you.clutch_attempts) facts.push(`You won ${you.clutch_wins} of ${plural(you.clutch_attempts, "clutch")} as the last one alive.`);
  return facts;
}

export function keyFactsCard(report) {
  const facts = keyFacts(report);
  return facts.length ? card("You in this match", h("ul", { class: "space-y-2" }, facts.map((f) => h("li", {}, f)))) : null;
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
