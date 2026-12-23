import { h, card, statStrip, table, leakItem, fmtPct, fmtNum, teamLabel, playerLabels } from "./dom.js";

function fixList(fixes) {
  return h("div", { class: "space-y-2" }, fixes.map((fix, i) =>
    h("div", { class: "fix" },
      h("div", { class: "fix-rank num" }, String(i + 1).padStart(2, "0")),
      h("div", {},
        h("strong", {}, fix.title),
        h("div", { class: "muted small mt-1" }, fix.evidence),
        h("div", { class: "mt-1" }, fix.action)))));
}

function coachPanel(ctx, player) {
  const { report, api } = ctx;
  const body = h("div", {}, h("p", { class: "muted" }, "Building your game plan…"));
  const button = h("button", { type: "button", class: "btn btn-small" }, "Ask AI coach");
  button.hidden = true;

  // Works without any AI set up: the text goes wherever the reader pastes it.
  const COPY = "Copy for an AI chat";
  let prompt = "";
  const copy = h("button", { type: "button", class: "btn btn-small",
    title: "Copies your stats and early deaths as a question. No player names are included.",
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(prompt);
        copy.textContent = "Copied: paste it into any AI chat";
      } catch {
        copy.textContent = "Your browser blocked copying";
      }
      setTimeout(() => { copy.textContent = COPY; }, 4000);
    } }, COPY);
  copy.hidden = true;

  const show = (result) => {
    button.hidden = !result.provider_available;
    prompt = result.prompt || "";
    copy.hidden = !prompt;
    body.replaceChildren(
      result.note ? h("p", { class: "muted small mb-2" }, result.note) : "",
      result.ai_summary
        ? h("div", { class: "leak mb-2", style: { whiteSpace: "pre-wrap" } }, result.ai_summary)
        : "",
      fixList(result.fixes));
  };
  const load = (useLlm) => api.coach(report.match.id, player.name, useLlm)
    .then(show)
    .catch((error) => body.replaceChildren(h("p", { class: "muted" }, error.message)));

  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Asking…";
    await load(true);
    button.disabled = false;
    button.textContent = "Ask AI coach";
  });
  load(false);
  // The advice says "you", so say who that is when looking at someone else.
  return card(player.name === report.match.recorder ? "Top 3 things to fix next match"
    : `Top 3 things for ${playerLabels(report).get(player.name)} to fix next match`, body,
    h("div", { class: "flex flex-wrap gap-2 mt-2" }, button, copy));
}

export function renderPlayers(ctx) {
  const { report, state, update, jumpToRound } = ctx;
  const player = report.players.find((p) => p.name === state.player)
    || report.players.find((p) => p.name === report.match.recorder) || report.players[0];
  const DEATHS = ["untraded_opening_death", "untraded_early_death"];
  const leaks = report.leaks.filter((l) => l.players.includes(player.name) && DEATHS.includes(l.type));

  const select = h("select", { class: "btn", "aria-label": "Player", onchange: (ev) => update({ player: ev.target.value }) },
    [report.match.recorder_team, 1 - report.match.recorder_team].map((team) =>
      h("optgroup", { label: teamLabel(report, team) },
        report.players.filter((p) => p.team === team).map((p) =>
          h("option", { value: p.name, selected: p.name === player.name },
            p.name === report.match.recorder ? `${playerLabels(report).get(p.name)} (you)` : playerLabels(report).get(p.name))))));

  const clutchRows = Object.entries(player.clutches)
    .filter(([, c]) => c.attempts).map(([size, c]) => [size, c.attempts, c.wins]);

  return h("div", { class: "space-y-3" },
    h("div", { class: "flex flex-wrap items-center gap-2" },
      h("button", { type: "button", class: "btn btn-small", onclick: () => update({ tab: "scoreboard" }) }, "‹ Scoreboard"),
      select,
      h("span", { class: "muted small" }, `${teamLabel(report, player.team)} · ${player.rounds} rounds`)),
    statStrip([
      ["K/D", fmtNum(player.kd), `${player.kills} kills, ${player.deaths} deaths`],
      ["Useful rounds (KOST)", fmtPct(player.kost), `${player.kost_rounds} of ${player.rounds}: kill, objective, survived or traded`],
      ["Headshot", fmtPct(player.hs_pct), `${player.headshots} headshot ${player.headshots === 1 ? "kill" : "kills"}`],
      ["Got the first kill", player.opening_kills, `died first in ${player.opening_deaths} of ${player.rounds} rounds`],
      ["Survived", player.survived, `of ${player.rounds} rounds`],
      ["Clutches", `${player.clutch_wins}/${player.clutch_attempts}`, "won as the last one alive"],
    ]),
    coachPanel(ctx, player),
    card(`Early deaths (${leaks.length})`, h("div", { class: "space-y-2" },
      leaks.length ? leaks.map((l) => leakItem(report, l, jumpToRound)) : h("p", { class: "muted" }, "None."))),
    player.duels.length > 0 && card("Head to head", table(["Opponent", "Kills on them", "Deaths to them", "Edge"],
      player.duels.map((d) => [playerLabels(report).get(d.opponent) || "someone", d.kills, d.deaths,
        d.kills > d.deaths ? "▲ ahead" : d.kills < d.deaths ? "▼ behind" : "even"]))),
    h("div", { class: "grid lg:grid-cols-2 gap-3" },
      card("Operators", table(["Operator", "Picks", "Win rate", "K", "D"],
        player.operators.map((o) => [o.operator, o.picks, fmtPct(o.win_rate), o.kills, o.deaths]))),
      card("Clutch situations", clutchRows.length
        ? table(["Situation", "Attempts", "Wins"], clutchRows)
        : h("p", { class: "muted" }, "Never left as the last player alive."))));
}
