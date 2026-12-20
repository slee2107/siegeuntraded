import { h, card, statStrip, table, dot, leakItem, fmtPct, fmtNum, teamLabel } from "./dom.js";

function fixList(fixes) {
  return h("div", { class: "space-y-2" }, fixes.map((fix, i) =>
    h("div", { class: "fix" },
      h("div", { class: "fix-rank" }, i + 1),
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
    title: "Copies your stats and flagged mistakes as a question. No player names are included.",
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
  return card("Top 3 things to fix next match", body,
    h("div", { class: "flex flex-wrap gap-2 mt-2" }, button, copy));
}

export function renderPlayers(ctx) {
  const { report, state, update, jumpToRound, openStats } = ctx;
  const player = report.players.find((p) => p.name === state.player)
    || report.players.find((p) => p.name === report.match.recorder) || report.players[0];
  const leaks = report.leaks.filter((l) => l.players.includes(player.name));

  const select = h("select", { class: "btn", "aria-label": "Player", onchange: (ev) => update({ player: ev.target.value }) },
    [report.match.recorder_team, 1 - report.match.recorder_team].map((team) =>
      h("optgroup", { label: teamLabel(report, team) },
        report.players.filter((p) => p.team === team).map((p) =>
          h("option", { value: p.name, selected: p.name === player.name },
            p.name === report.match.recorder ? `${p.name} (you)` : p.name)))));

  const clutchRows = Object.entries(player.clutches)
    .filter(([, c]) => c.attempts).map(([size, c]) => [size, c.attempts, c.wins]);

  return h("div", { class: "space-y-3" },
    h("div", { class: "flex flex-wrap items-center gap-2" }, dot(report, player.team), select,
      h("span", { class: "muted small" }, `${teamLabel(report, player.team)} · ${player.rounds} rounds`),
      openStats && h("button", { type: "button", class: "btn btn-small ml-auto",
        onclick: () => openStats(player.profile_id || player.name) }, "Stats across all matches ›")),
    statStrip([
      ["K/D", fmtNum(player.kd), `${player.kills} kills, ${player.deaths} deaths`],
      ["Useful rounds (KOST)", fmtPct(player.kost), `${player.kost_rounds} of ${player.rounds}: kill, objective, survived or avenged`],
      ["Headshot", fmtPct(player.hs_pct), `${player.headshots} headshot ${player.headshots === 1 ? "kill" : "kills"}`],
      ["First fights", `${player.opening_kills}–${player.opening_deaths}`, "won–lost, at the start of a round"],
      ["Revenge kills", player.trade_kills, `${player.traded_deaths} of ${player.deaths} deaths were avenged`],
      ["Clutches", `${player.clutch_wins}/${player.clutch_attempts}`, "won as the last one alive"],
    ]),
    coachPanel(ctx, player),
    card(`Mistakes (${leaks.length})`, h("div", { class: "space-y-2" },
      leaks.length ? leaks.map((l) => leakItem(report, l, jumpToRound)) : h("p", { class: "muted" }, "None spotted."))),
    player.duels.length > 0 && card("Head to head", table(["Opponent", "Kills on them", "Deaths to them", "Edge"],
      player.duels.map((d) => [d.opponent, d.kills, d.deaths,
        d.kills > d.deaths ? "▲ ahead" : d.kills < d.deaths ? "▼ behind" : "even"]))),
    h("div", { class: "grid lg:grid-cols-2 gap-3" },
      card("Operators", table(["Operator", "Picks", "Win rate", "K", "D"],
        player.operators.map((o) => [o.operator, o.picks, fmtPct(o.win_rate), o.kills, o.deaths]))),
      card("Clutch situations", clutchRows.length
        ? table(["Situation", "Attempts", "Wins"], clutchRows)
        : h("p", { class: "muted" }, "Never left as the last player alive."))));
}
