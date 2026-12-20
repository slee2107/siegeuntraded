import { h, card, table } from "./dom.js";

export const COLORS = { you: "#4a9df0", enemy: "#e9762b", grid: "#22383a", muted: "#87a09c", surface: "#0f1a1a" };
const FONT = 'Figtree, "Segoe UI", system-ui, sans-serif';
export const SERIES = ["#4a9df0", "#e9762b", "#2aa893", "#bd8b2c", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];

let live = [];

if (window.Chart && matchMedia("(prefers-reduced-motion: reduce)").matches) window.Chart.defaults.animation = false;

export function destroyCharts() {
  live.forEach((chart) => chart.destroy());
  live = [];
}

// Dashed reference line with its name, drawn over bars and under nothing important.
export function referenceLine(axis, value, label) {
  return {
    id: `ref-${label}`,
    afterDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      const at = scales[axis].getPixelForValue(value);
      ctx.save();
      ctx.strokeStyle = COLORS.muted;
      ctx.fillStyle = COLORS.muted;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.font = `12px ${FONT}`;
      ctx.beginPath();
      if (axis === "x") {
        ctx.moveTo(at, chartArea.top);
        ctx.lineTo(at, chartArea.bottom);
        ctx.stroke();
        ctx.fillText(label, at + 4, chartArea.bottom - 6);
      } else {
        ctx.moveTo(chartArea.left, at);
        ctx.lineTo(chartArea.right, at);
        ctx.stroke();
        ctx.fillText(label, chartArea.right - ctx.measureText(label).width - 4, at - 4);
      }
      ctx.restore();
    },
  };
}

// Value at the tip of each horizontal bar.
export const barValues = (format) => ({
  id: "bar-values",
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.fillStyle = COLORS.muted;
    ctx.font = `12px ${FONT}`;
    ctx.textBaseline = "middle";
    chart.data.datasets.forEach((set, i) => {
      chart.getDatasetMeta(i).data.forEach((bar, j) => {
        const value = set.data[j];
        if (value !== null && value !== undefined) ctx.fillText(format(value), bar.x + 6, bar.y);
      });
    });
    ctx.restore();
  },
});

/** A card holding a chart plus a collapsible table of the same numbers. */
export function chartCard(title, config, { headers, rows, height = 260, extra = null, cls = "" }) {
  const canvas = h("canvas", { role: "img", "aria-label": title });
  const box = h("div", { class: "chart-box", style: { height: `${height}px` } }, canvas);
  const body = h("div", {}, box,
    h("details", { class: "mt-2" }, h("summary", { class: "muted small" }, "Data table"), table(headers, rows)));
  const element = card(title, body, extra, cls);

  if (!window.Chart) {
    box.replaceChildren(h("p", { class: "muted" }, "The chart library did not load. The data table below has the numbers."));
    box.style.height = "auto";
    return element;
  }
  window.Chart.defaults.color = COLORS.muted;
  window.Chart.defaults.borderColor = COLORS.grid;
  window.Chart.defaults.font.family = FONT;
  config.options = { maintainAspectRatio: false, animation: false, ...config.options };
  queueMicrotask(() => {
    if (canvas.isConnected) live.push(new window.Chart(canvas, config));
  });
  return element;
}
