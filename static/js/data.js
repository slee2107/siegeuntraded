// Saving a copy of your history, and bringing one back.
import { h } from "./dom.js";

function download(data) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  link.download = `untraded-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// `extra` is anything else that belongs with the user's data (the website's delete button).
export function dataCard({ request, saved, open, onToggle, reload, extra = null }) {
  const status = h("p", { class: "small", role: "status" });
  const picker = h("input", { type: "file", accept: ".json,application/json", hidden: true, id: "input-backup" });

  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    if (!file) return;
    status.textContent = "Restoring…";
    try {
      let data;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error("that is not an Untraded backup file");
      }
      const done = await request("/api/backup", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      await reload(`Restored ${done.matches} match${done.matches === 1 ? "" : "es"}` +
        (done.skipped ? `; ${done.skipped} could not be read` : "") + ".");
    } catch (error) {
      status.textContent = error.message;
    }
  });

  const save = async () => {
    status.textContent = "Collecting your matches…";
    try {
      download(await request("/api/backup"));
      status.textContent = "Saved. It includes the player names from your matches, so keep it private.";
    } catch (error) {
      status.textContent = error.message;
    }
  };

  return h("details", { class: "card", open: open || null, ontoggle: (ev) => onToggle(ev.target.open) },
    h("summary", {}, h("span", { class: "muted small" }, "Your saved data")),
    h("div", { class: "mt-2 space-y-2" },
      h("p", { class: "muted small" },
        "A backup holds your analyzed matches and notes. Use it to keep them safe or to move them to another browser or PC."),
      h("div", { class: "flex flex-wrap gap-2" },
        saved > 0 && h("button", { type: "button", class: "btn", onclick: save }, "Download backup"),
        h("button", { type: "button", class: "btn", onclick: () => picker.click() }, "Restore from backup"),
        extra),
      picker, status));
}
