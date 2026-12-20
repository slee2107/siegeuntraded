// Spreadsheet export of one match's player stats, built in the browser.
const COLUMNS = [
  ["Player", "name"], ["Team", "team"], ["Rounds", "rounds"], ["Kills", "kills"], ["Deaths", "deaths"],
  ["K/D", "kd"], ["Headshot %", "hs_pct"], ["KOST %", "kost"], ["Opening kills", "opening_kills"],
  ["Opening deaths", "opening_deaths"], ["Trade kills", "trade_kills"], ["Deaths traded", "traded_deaths"],
  ["Clutches won", "clutch_wins"], ["Clutch attempts", "clutch_attempts"],
];

function cell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  // Spreadsheets run cells that start like a formula; usernames come from the replay.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function playersCsv(report) {
  const team = (p) => (p.team === report.match.recorder_team ? "Your team" : "Enemy team");
  const rows = report.players.map((p) => COLUMNS.map(([, key]) => cell(key === "team" ? team(p) : p[key])));
  return [COLUMNS.map(([title]) => title), ...rows].map((row) => row.join(",")).join("\r\n");
}

export function fileName(report, extension) {
  const day = (report.match.timestamp || "").slice(0, 10) || "match";
  return `untraded-${day}-${report.match.map.replace(/[^\w-]+/g, "-")}.${extension}`;
}

export function downloadCsv(report) {
  // The byte order mark makes Excel read non-ASCII names correctly.
  const blob = new Blob(["\ufeff", playersCsv(report)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = fileName(report, "csv");
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
