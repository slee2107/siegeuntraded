// The report card as a picture, drawn on a canvas so it can be saved or pasted.
import { fmtPct, fmtNum, teamLabel } from "./dom.js";
import { COLORS } from "./charts.js";

const WIDTH = 1000;
const PAD = 40;
const ROW = 30;
const INK = "#eef1f5";
const ACCENT = "#fbb315";
const LINE = "#262d39";
const COLUMNS = [["Player", 0], ["K", 360], ["D", 430], ["K/D", 500], ["HS%", 590], ["KOST", 690], ["Open", 790], ["Clutch", 865]];

const font = (size, weight = 400) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;

// `content` holds what the page already worked out: result, stats, highlights and leaks.
export function cardImage(report, content) {
  const you = report.match.recorder_team;
  const teams = [you, 1 - you];
  const lines = Math.max(content.highlights.length, content.leaks.length);
  const height = 300 + teams.reduce((h, t) => h + 70 + ROW * report.players.filter((p) => p.team === t).length, 0)
    + 50 + ROW * lines;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const text = (value, x, y, { size = 17, weight = 400, color = INK, align = "left", max } = {}) => {
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(String(value), x, y, max);
  };
  const rule = (y) => { ctx.fillStyle = LINE; ctx.fillRect(PAD, y, WIDTH - 2 * PAD, 1); };

  ctx.fillStyle = "#12161d";
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(0, 0, WIDTH, 6);

  const m = report.match;
  text("//", PAD, 56, { size: 22, weight: 900, color: ACCENT });
  text("UNTRADED", PAD + 24, 56, { size: 22, weight: 900 });
  text(`${m.map} · ${content.result}`, PAD, 110, { size: 40, weight: 900, max: 640 });
  text(content.subtitle, PAD, 140, { color: COLORS.muted, max: 640 });
  text(`${m.score[you]} – ${m.score[1 - you]}`, WIDTH - PAD, 118, { size: 54, weight: 900, align: "right" });

  content.stats.forEach(([label, value], i) => {
    const x = PAD + i * ((WIDTH - 2 * PAD) / content.stats.length);
    text(label, x, 190, { size: 15, color: COLORS.muted });
    text(value, x, 228, { size: 32, weight: 800 });
  });

  let y = 290;
  for (const team of teams) {
    ctx.fillStyle = team === you ? COLORS.you : COLORS.enemy;
    ctx.beginPath();
    ctx.arc(PAD + 7, y - 6, 7, 0, 2 * Math.PI);
    ctx.fill();
    text(teamLabel(report, team), PAD + 22, y, { weight: 700 });
    y += 28;
    COLUMNS.forEach(([title, x]) => text(title, PAD + x, y, { size: 14, color: COLORS.muted }));
    rule(y + 8);
    for (const p of report.players.filter((player) => player.team === team)) {
      y += ROW;
      const cells = [p.name, p.kills, p.deaths, fmtNum(p.kd), fmtPct(p.hs_pct), fmtPct(p.kost),
        `${p.opening_kills}-${p.opening_deaths}`, `${p.clutch_wins}/${p.clutch_attempts}`];
      cells.forEach((cell, i) => text(cell, PAD + COLUMNS[i][1], y, { max: i ? 85 : 340 }));
    }
    y += 42;
  }

  const half = (WIDTH - 2 * PAD) / 2;
  text("Highlights", PAD, y + 8, { weight: 700 });
  text("Leaks to plug", PAD + half, y + 8, { weight: 700 });
  content.highlights.forEach((line, i) => text(line, PAD, y + 8 + ROW * (i + 1), { size: 15, max: half - 20 }));
  content.leaks.forEach((line, i) => text(line, PAD + half, y + 8 + ROW * (i + 1), { size: 15, max: half }));
  return canvas;
}

export const toPng = (canvas) => new Promise((resolve, reject) =>
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("could not draw the image"))), "image/png"));
