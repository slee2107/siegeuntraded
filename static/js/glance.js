// The overview screen: what to work on, the headline figures, the latest games
// and the rounds worth another look. Words and tables, nothing decorative.
import { h, card, statStrip, openTable, fmtPct, fmtNum } from "./dom.js";

const RECENT = 10; // games listed here; the rest are under Matches

const VERDICTS = {
  clean: ["chip-win", "none in your last match"],
  improved: ["chip-win", "better than before"],
  steady: ["", "about the same as before"],
  slipped: ["chip-loss", "worse than before"],
};

const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? ""
    : date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const plural = (count, word, more = `${word}s`) => `${count} ${count === 1 ? word : more}`;
const share = (part, whole) => (whole ? Math.round((100 * part) / whole) : null);

export function focusCard(progress, action = null) {
  const focus = progress.focus;
  if (!focus) {
    return card("Your focus for next match", h("p", { class: "muted" },
      `No recurring habit found for ${progress.player}. Keep playing and it will show up here.`));
  }
  const [cls, label] = VERDICTS[focus.verdict] || ["", "first match tracked"];
  return card("Your focus for next match", h("div", { class: "space-y-2" },
    h("div", { class: "flex flex-wrap items-center gap-2" },
      h("strong", { class: "panel-title" }, focus.title),
      h("span", { class: `chip ${cls}` }, label)),
    h("p", {}, focus.action),
    h("p", { class: "muted small" },
      `${focus.latest} in your last ${focus.latest_rounds} rounds · ${focus.total} in total across ` +
      plural(focus.matches_with, "match", "matches")),
    progress.habits.length > 1 && h("p", { class: "muted small" },
      `Also watch: ${progress.habits.slice(1, 3).map((x) => `${x.title.toLowerCase()} (${x.total})`).join(", ")}`),
    action));
}

function figures(history) {
  const counted = history.matches.filter((m) => m.yours);
  const won = counted.filter((m) => m.result === "win").length;
  const lost = counted.filter((m) => m.result === "loss").length;
  const rounds = history.rounds || [];
  const deaths = rounds.filter((r) => r.died).length;
  const kills = rounds.reduce((total, r) => total + r.kills, 0);
  return statStrip([
    ["Matches won–lost", `${won}–${lost}`,
      history.saved > history.matches.length ? `newest ${history.matches.length} of ${history.saved}` : `of ${counted.length}`],
    ["Rounds won", fmtPct(share(rounds.filter((r) => r.won).length, rounds.length)), `of ${plural(rounds.length, "round")}`],
    ["K/D", fmtNum(deaths ? kills / deaths : kills), `${kills} kills, ${deaths} deaths`],
    ["Useful rounds (KOST)", fmtPct(share(rounds.filter((r) => r.kost).length, rounds.length)),
      "kill, objective, survived or avenged"],
    ["Survived", fmtPct(share(rounds.filter((r) => r.survived).length, rounds.length)), "of rounds"],
  ]);
}

// `playing` holds the matches that may not be finished, so have no result yet.
function recentGames(history, playing, open, showAll) {
  const counted = history.matches.filter((m) => m.yours); // newest first
  const rows = counted.slice(0, RECENT).map((m) => {
    const [tone, word] = playing.has(m.key) ? ["chip-medium", "Score so far"]
      : m.result === "win" ? ["chip-win", "Won"] : m.result === "loss" ? ["chip-loss", "Lost"] : ["", "Drew"];
    return {
      label: `Open ${m.map}, ${when(m.timestamp)}`, open: () => open(m.id),
      cells: [
        [h("strong", {}, m.map), h("span", { class: "muted small under" }, when(m.timestamp))],
        h("span", { class: `chip ${tone}` }, `${word} ${m.score[0]}–${m.score[1]}`),
        m.you ? `${m.you.kills}–${m.you.deaths}` : "–",
        m.you ? fmtPct(m.you.kost) : "–",
        m.leaks,
      ],
    };
  });
  if (!rows.length) return null;
  return card("Recent games", openTable(
    [["Match"], ["Result"], ["K–D"], ["KOST", "wide-only"], ["Big mistakes", "wide-only"]], rows),
  h("button", { type: "button", class: "btn btn-small", onclick: showAll },
    counted.length > RECENT ? `All ${counted.length} matches` : "All matches"));
}

function review(history, openRound) {
  if (!history.review?.length) return null;
  return card("Rounds worth re-watching", openTable([["Round"], ["Why"]], history.review.map((r) => ({
    label: `Open ${r.map}, round ${r.round}`, open: () => openRound(r.id, r.round),
    cells: [`${r.map}, round ${r.round}`, h("span", { class: "wrap" }, r.reason)],
  }))));
}

/** The overview of someone with at least one saved match. */
export function renderGlance({ history, playing, open, openRound, showAll }) {
  const { progress } = history;
  const last = progress?.focus && [...progress.matches].reverse().find((m) => m.habits[progress.focus.type]);
  return [
    progress && focusCard(progress, last && h("button", { type: "button", class: "btn", onclick: () => open(last.id) },
      "Open the last match it happened in")),
    figures(history),
    recentGames(history, playing, open, showAll),
    review(history, openRound),
  ];
}
