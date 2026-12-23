import { h, card, openTable, table, fmtPct, fmtNum, teamLabel, playerLabels, operatorList } from "./dom.js";

// Who did what, both teams, like the in-game scoreboard. A row opens that player.
export function renderScoreboard({ report, update }) {
  const you = report.match.recorder;
  const labels = playerLabels(report);
  const tables = [report.match.recorder_team, 1 - report.match.recorder_team].map((team) => {
    const players = report.players.filter((p) => p.team === team);
    if (!players.length) return null;
    return card(teamLabel(report, team), openTable(
      [["Operators played", ""], ["Kills", ""], ["Deaths", ""], ["K/D", ""], ["Useful rounds", ""],
        ["First kills", ""], ["First deaths", ""]],
      players.map((p) => ({
        label: `Open ${labels.get(p.name)}`,
        open: () => update({ tab: "players", player: p.name }),
        cells: [h("span", { title: operatorList(p).join(", ") }, p.name === you ? `${labels.get(p.name)} (you)` : labels.get(p.name)), p.kills, p.deaths, fmtNum(p.kd), fmtPct(p.kost),
          p.opening_kills, p.opening_deaths],
      }))));
  });
  const operators = report.players.find((p) => p.name === you)?.operators || [];
  return h("div", { class: "space-y-3" }, tables,
    operators.length > 0 && card("Operators you played", table(["Operator", "Rounds", "Kills", "Deaths", "Rounds won"],
      operators.map((o) => [o.operator, o.picks, o.kills, o.deaths, fmtPct(o.win_rate)]))),
    h("p", { class: "muted small" },
      "Players are shown by the operator they played. Press one to see their mistakes and advice. Useful rounds (KOST) counts "
      + "a round if the player got a kill, planted or defused, survived, or was traded. Assists are not shown: the replay does not record them readably."));
}
