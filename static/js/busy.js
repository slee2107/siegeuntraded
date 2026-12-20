// The one place that says something is happening: a box at the bottom of the
// window with a spinner, and a bar when we know how far it has got.
const tasks = new Map(); // name -> {text, share}; the newest is the one shown
let clearing = 0;

function paint(finished = "") {
  const box = document.getElementById("busy");
  const task = [...tasks.values()].at(-1);
  box.hidden = !task && !finished;
  box.classList.toggle("finished", !task);
  box.querySelector(".busy-text").textContent = task ? task.text : finished;
  const bar = box.querySelector(".progress");
  bar.hidden = task?.share === undefined || task.share === null;
  if (!bar.hidden) bar.firstElementChild.style.width = `${Math.round(100 * task.share)}%`;
}

/** Say what is being done. `share` (0 to 1) draws a bar. Calling again updates it. */
export function busy(name, text, share = null) {
  clearTimeout(clearing);
  tasks.set(name, { text, share });
  paint();
}

/** That task is over; `message`, if any, stays up for a few seconds. */
export function idle(name, message = "") {
  if (!tasks.delete(name) && !message) return;
  clearTimeout(clearing);
  paint(message);
  if (message && !tasks.size) clearing = setTimeout(() => paint(), 4000);
}
