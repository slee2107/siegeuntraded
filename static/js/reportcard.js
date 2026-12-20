import { h, table, dot, fmtPct, fmtNum, teamLabel } from "./dom.js";
import { downloadCsv, fileName } from "./export.js";
import { cardImage, toPng } from "./cardimage.js";

function highlights(report) {
  const team = report.players.filter((p) => p.team === report.match.recorder_team);
  const best = (key) => [...team].sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0) || b.kills - a.kills)[0];
  return [
    ["MVP", best("kost"), (p) => `useful in ${fmtPct(p.kost)} of rounds, ${p.kills}-${p.deaths}`],
    ["Top fragger", best("kills"), (p) => `${p.kills} kills`],
    ["First kills", best("opening_kills"), (p) => `${p.opening_kills} rounds opened`],
  ];
}

function leakCounts(report) {
  const counts = new Map();
  for (const leak of report.leaks.filter((l) => l.team === report.match.recorder_team)) {
    counts.set(leak.title, (counts.get(leak.title) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function summaryText(report) {
  const m = report.match;
  const you = m.recorder_team;
  const k = report.teams[you].kpis;
  const lines = [
    `**Untraded | ${m.map} ${m.score[you]}-${m.score[1 - you]}${m.overtime ? " (OT)" : ""}**`,
    `Round win ${fmtPct(k.round_win_rate.pct)} · First-kill K/D ${fmtNum(k.opening.kd)} · Deaths avenged ${fmtPct(k.trade_efficiency.pct)} · Won when ahead ${fmtPct(k.man_advantage.pct)}`,
    "```",
    ...report.players.filter((p) => p.team === you).map((p) =>
      `${p.name.padEnd(18)} ${String(p.kills).padStart(2)}-${String(p.deaths).padEnd(2)}  KOST ${fmtPct(p.kost)}`),
    "```",
    ...report.story.factors.slice(0, 2).map((f) => `${f.tone === "good" ? "▲" : "▼"} ${f.title}: ${f.detail}`),
    ...leakCounts(report).slice(0, 3).map(([title, n]) => `• ${title} ×${n}`),
  ];
  return lines.join("\n");
}

// Everyone but you becomes "Teammate 2" or "Enemy 1", for sharing outside the team.
function withoutNames(report) {
  const counts = [0, 0];
  const players = report.players.map((p) => {
    if (p.name === report.match.recorder) return p;
    const mine = p.team === report.match.recorder_team;
    return { ...p, name: `${mine ? "Teammate" : "Enemy"} ${++counts[mine ? 0 : 1]}` };
  });
  return { ...report, players };
}

function shareButton(label, done, action) {
  return h("button", { type: "button", class: "btn", onclick: async (ev) => {
    const button = ev.currentTarget;
    try {
      await action();
      button.textContent = done;
    } catch {
      button.textContent = "Your browser blocked that";
    }
    setTimeout(() => { button.textContent = label; }, 4000);
  } }, label);
}

function save(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function renderReportCard(ctx) {
  const { state, update } = ctx;
  const report = state.hideNames ? withoutNames(ctx.report) : ctx.report;
  const m = report.match;
  const you = m.recorder_team;
  const k = report.teams[you].kpis;
  const result = m.winner === null ? "Draw" : m.winner === you ? "Victory" : "Defeat";

  const stat = (label, value) => h("div", {},
    h("div", { class: "muted small" }, label), h("div", { class: "text-2xl font-extrabold" }, value));

  const subtitle = `${new Date(m.timestamp).toLocaleDateString()} · ${m.game_mode} · ${m.rounds_played} rounds${m.overtime ? " · overtime" : ""}`;
  const stats = [["Round win", fmtPct(k.round_win_rate.pct)], ["First-kill K/D", fmtNum(k.opening.kd)],
    ["Deaths avenged", fmtPct(k.trade_efficiency.pct)], ["Won when ahead", fmtPct(k.man_advantage.pct)]];
  const picture = () => toPng(cardImage(report, {
    result, subtitle, stats,
    highlights: highlights(report).map(([label, p, text]) => `${label}: ${p.name} (${text(p)})`),
    leaks: leakCounts(report).slice(0, 4).map(([title, n]) => `${title} ×${n}`),
  }));
  const hide = h("input", { type: "checkbox", id: "hide-names" });
  hide.checked = Boolean(state.hideNames);
  hide.addEventListener("change", () => update({ hideNames: hide.checked }));

  return h("div", { class: "space-y-3" },
    h("div", { class: "flex justify-center gap-2 items-center flex-wrap" },
      shareButton("Copy image", "Copied ✓", () =>
        navigator.clipboard.write([new ClipboardItem({ "image/png": picture() })])),
      shareButton("Save image", "Saved ✓", async () => save(await picture(), fileName(report, "png"))),
      shareButton("Copy Discord summary", "Copied ✓", () => navigator.clipboard.writeText(summaryText(report))),
      h("button", { type: "button", class: "btn", onclick: () => downloadCsv(report) }, "Download CSV"),
      h("label", { class: "muted small flex items-center gap-2", for: "hide-names" }, hide, "Hide other players’ names")),
    h("article", { class: "report-card" },
      h("div", { class: "flex flex-wrap justify-between items-end gap-3" },
        h("div", {},
          h("div", { class: "brand" }, "Untraded"),
          h("h2", { class: "text-3xl font-black mt-2" }, `${m.map} · ${result}`),
          h("div", { class: "muted small" }, subtitle)),
        h("div", { class: "score num" }, `${m.score[you]} – ${m.score[1 - you]}`)),
      h("div", { class: "grid grid-cols-2 sm:grid-cols-4 gap-4 my-5" }, stats.map(([label, value]) => stat(label, value))),
      [you, 1 - you].map((team) => h("div", { class: "mb-4" },
        h("div", { class: "flex items-center gap-2 mb-1 font-bold" }, dot(report, team), teamLabel(report, team)),
        table(["Player", "K", "D", "K/D", "HS%", "KOST", "Open", "Clutch"],
          report.players.filter((p) => p.team === team).map((p) => [
            p.name, p.kills, p.deaths, fmtNum(p.kd), fmtPct(p.hs_pct), fmtPct(p.kost),
            `${p.opening_kills}-${p.opening_deaths}`, `${p.clutch_wins}/${p.clutch_attempts}`])))),
      h("div", { class: "grid sm:grid-cols-2 gap-4" },
        h("div", {}, h("h3", { class: "font-bold mb-1" }, "Highlights"),
          highlights(report).map(([label, p, text]) => h("div", { class: "small" },
            h("span", { class: "muted" }, `${label}: `), `${p.name} (${text(p)})`))),
        h("div", {}, h("h3", { class: "font-bold mb-1" }, "Mistakes to fix"),
          leakCounts(report).slice(0, 4).map(([title, n]) => h("div", { class: "small" }, `${title} ×${n}`))))));
}
