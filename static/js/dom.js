// Tiny DOM builder. All replay-derived strings go through textContent, never innerHTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "style") Object.assign(el.style, value);
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const FOCUSABLE = "button, select, input, summary, a[href], [tabindex]";
const nameOf = (el) => `${el.tagName}|${el.getAttribute("aria-label") || el.textContent}`;

// Repainting replaces every element; this puts the keyboard back where it was.
export function keepFocus(root, paint) {
  const named = (name) => [...root.querySelectorAll(FOCUSABLE)].filter((el) => nameOf(el) === name);
  const active = document.activeElement;
  const name = active && root.contains(active) ? nameOf(active) : null;
  const index = name ? named(name).indexOf(active) : -1;
  paint();
  if (index >= 0 && !root.contains(document.activeElement)) named(name)[index]?.focus({ preventScroll: true });
}

// Arrow keys move along a row of tabs, as they do elsewhere.
export function tabKeys(event) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  const tab = step && event.target.closest?.("[role=tab]");
  if (!tab) return;
  const tabs = [...tab.parentElement.querySelectorAll("[role=tab]")];
  const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
  event.preventDefault();
  next.focus();
  next.click();
}

// Players are shown by the operator they played, never by username.
// In one round: "Thermite", or "Recruit 2" when two players share an operator.
export function operatorIn(round, name) {
  const slot = round.players.find((p) => p.name === name);
  if (!slot) return "someone";
  const same = round.players.filter((p) => (p.operator || "Unknown") === (slot.operator || "Unknown"));
  const base = !slot.operator || slot.operator === "Unknown" ? "Unknown operator" : slot.operator;
  return same.length < 2 ? base : `${base} ${same.indexOf(slot) + 1}`;
}

// Over a whole match: the two operators a player used most, "+2" for the rest, told apart if two match.
export const operatorList = (player) => [...player.operators].sort((a, b) => b.picks - a.picks).map((o) => o.operator);
const labelCache = new WeakMap();
export function playerLabels(report) {
  if (labelCache.has(report)) return labelCache.get(report);
  const labels = new Map();
  const used = new Map();
  for (const p of report.players) {
    const all = operatorList(p);
    const base = all.length ? `${all.slice(0, 2).join(", ")}${all.length > 2 ? ` +${all.length - 2}` : ""}` : "Unknown operator";
    const count = (used.get(base) || 0) + 1;
    used.set(base, count);
    labels.set(p.name, count > 1 ? `${base} (${count})` : base);
  }
  labelCache.set(report, labels);
  return labels;
}

export const fmtPct = (v) => (v === null || v === undefined ? "–" : `${v}%`);
export const fmtNum = (v, digits = 2) => (v === null || v === undefined ? "–" : Number(v).toFixed(digits));
export const words = (s) => String(s || "").replaceAll("_", " ");

// The recording player's team is always blue, the opponent always orange.
export const teamClass = (report, team) => (team === report.match.recorder_team ? "team-you" : "team-enemy");
export const teamLabel = (report, team) => (team === report.match.recorder_team ? "Your team" : "Enemy team");

export const dot = (report, team) =>
  team === null || team === undefined ? null : h("span", { class: `dot ${teamClass(report, team)}`, "aria-hidden": "true" });

export function table(headers, rows) {
  return h("div", { class: "table-wrap" },
    h("table", { class: "data num" },
      h("thead", {}, h("tr", {}, headers.map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", {}, rows.map((row) => h("tr", {}, row.map((cell) => h("td", {}, cell)))))));
}

export function card(title, body, extra = null, cls = "") {
  return h("section", { class: `card ${cls}` },
    h("div", { class: "card-head" }, h("h2", {}, title), extra), body);
}

// Figures side by side: [label, value, note].
export function statStrip(entries) {
  return h("div", { class: "stats" }, entries.map(([label, value, sub]) => h("div", {},
    h("div", { class: "stat-label" }, label),
    h("div", { class: "stat-value num" }, value),
    h("div", { class: "stat-sub" }, sub))));
}

// A table whose rows open something. columns: [title, cell class]; rows:
// {cells, open, label}. The first cell is the button a keyboard reaches.
export function openTable(columns, rows) {
  return h("div", { class: "table-wrap" },
    h("table", { class: "data num open-rows" },
      h("thead", {}, h("tr", {}, columns.map(([title, cls]) => h("th", { scope: "col", class: cls }, title)))),
      h("tbody", {}, rows.map((row) => h("tr", { onclick: (ev) => { if (!ev.target.closest("button")) row.open(); } },
        row.cells.map((cell, i) => h("td", { class: columns[i][1] },
          i === 0 ? h("button", { type: "button", class: "row-open", "aria-label": row.label, onclick: row.open }, cell)
            : cell)))))));
}

export function segmented(options, current, onPick) {
  return h("div", { class: "segmented", role: "group" },
    options.map(([value, label]) =>
      h("button", { type: "button", "aria-pressed": String(value === current), onclick: () => onPick(value) }, label)));
}

export function leakItem(report, leak, onJump) {
  return h("div", { class: `leak ${leak.severity}` },
    h("div", { class: "flex flex-wrap items-center gap-2" },
      h("strong", {}, leak.title),
      h("span", { class: "chip" }, leak.severity === "high" ? "costly" : "minor"),
      // The text names players, so say when one of them is the reader.
      leak.players.includes(report.match.recorder) && h("span", { class: "chip" }, "includes you"),
      h("span", { class: "chip num" }, `Round ${leak.round} · ${leak.time}`),
      onJump && h("button", { type: "button", class: "btn btn-small ml-auto", onclick: () => onJump(leak.round) }, "View round")),
    h("div", { class: "muted small mt-1" }, leak.detail));
}
