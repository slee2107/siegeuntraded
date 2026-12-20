// The user's own notes on each round, saved on this computer.
import { h } from "./dom.js";

const loaded = new Map(); // match id -> Promise of {round: text}

function notesFor(api, matchId) {
  if (!loaded.has(matchId)) {
    loaded.set(matchId, api.notes(matchId).catch((error) => {
      loaded.delete(matchId); // try again next time
      throw error;
    }));
  }
  return loaded.get(matchId);
}

export function roundNote(api, matchId, round) {
  const status = h("span", { class: "muted small", role: "status" });
  const box = h("textarea", {
    class: "text-input note", rows: "2", maxlength: "2000", "aria-label": `Your notes for round ${round}`,
    placeholder: "Your notes: what happened, what to try next time",
  });
  let saved = "";
  let timer = null;

  const save = async () => {
    clearTimeout(timer);
    const text = box.value.trim();
    if (text === saved) return;
    try {
      const notes = await api.saveNote(matchId, round, text);
      loaded.set(matchId, Promise.resolve(notes));
      saved = text;
      status.textContent = "Saved ✓";
    } catch (error) {
      status.textContent = `Not saved: ${error.message}`;
    }
  };
  box.addEventListener("input", () => {
    status.textContent = "";
    clearTimeout(timer);
    timer = setTimeout(save, 800);
  });
  box.addEventListener("blur", save);

  notesFor(api, matchId)
    .then((notes) => {
      if (box.value) return; // already typing
      saved = notes[round] || "";
      box.value = saved;
    })
    .catch(() => { status.textContent = "Could not load notes."; });

  return h("div", { class: "mt-2" }, box, status);
}
