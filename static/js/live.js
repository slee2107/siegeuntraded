// One line saying whether new matches will show up by themselves, and whether
// one looks to be under way. All that can be seen is the files Siege writes: one
// per round, as each round ends. Whether the game is running cannot be seen.
import { h } from "./dom.js";

const LIVE_SECONDS = 6 * 60; // real rounds are saved 3 to 5 minutes apart

const ago = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  return minutes < 1 ? "less than a minute ago" : `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
};
const roundCount = (count) => `${count} round${count === 1 ? "" : "s"}`;

/** True while a match folder has had a round saved lately: it may not be finished. */
export const underWay = (folder, now = Date.now() / 1000) => now - folder.modified < LIVE_SECONDS;

/**
 * `site` is null in the installed app. On the website it says whether a folder is
 * watched and offers the ways to change that.
 * Returns {tone, title, text, buttons}, or null when there is nothing to say.
 */
export function liveStatus({ library, saved, matches = [], site, auto, actions, now = Date.now() / 1000 }) {
  const newest = library.matches.reduce((a, b) => (!a || b.modified > a.modified ? b : a), null);
  const age = newest ? Math.max(0, now - newest.modified) : Infinity;
  const recent = age < LIVE_SECONDS;
  const folder = site?.folderState();
  const button = (label, onclick, primary) => h("button", {
    type: "button", class: `btn btn-small${primary ? " btn-primary" : ""}`, onclick }, label);

  if (folder?.reconnect) {
    return { tone: "off", title: "Not watching yet",
      text: "Your browser wants a click before this page can look in the folder again.",
      buttons: [button(`Reconnect ${folder.reconnect}`, actions.reconnect, true)] };
  }
  if (site && !folder.watching) {
    if (!library.matches.length && !saved) return null; // the welcome card covers a first visit
    return { tone: "off", title: "Not watching your game",
      text: recent
        ? `The newest match you picked had a round saved ${ago(age)}, so it may not be finished. ` +
          "This page will not see the rest until you choose the folder again."
        : "This page only has what you gave it. After you play, choose your replay folder again to add the new matches.",
      buttons: [button("Choose the folder again", actions.chooseAgain),
        folder.canWatch && button("Watch a folder instead", actions.watch)] };
  }
  if (!library.roots.length && !site) {
    return { tone: "off", title: "Not watching your game",
      text: "No replay folder is connected, so new matches will not appear by themselves.", buttons: [] };
  }
  const off = auto ? "" : " Reading new matches automatically is switched off (see Matches).";
  if (recent) {
    // The map and score are known once its first round has been read.
    const read = matches.find((m) => m.key === newest.key && m.score);
    return { tone: "playing", title: read ? `A match looks to be in progress on ${read.map}` : "A match looks to be in progress",
      text: `${read ? `Score so far ${read.score[0]}–${read.score[1]}. ` : ""}${roundCount(newest.rounds)} saved, the last one ${ago(age)}. ` +
        `Each round is added after it ends, and until the match is over your totals count the score so far.${off}`,
      buttons: [] };
  }
  return { tone: "on", title: "Watching for new matches",
    text: "No round saved in the last few minutes. A match shows up here after its first round ends" +
      `${site ? ", while this page is open" : ""}.${off}`, buttons: [] };
}

/** Put the status in `box`; `quiet` screens only hear about a match under way. */
export function paintLive(box, status, quiet) {
  // Only what needs attention: a match under way, or new matches that will not appear by themselves.
  const show = status && status.tone !== "on" && (!quiet || status.tone === "playing");
  box.hidden = !show;
  if (!show) {
    box.dataset.said = "";
    return;
  }
  const said = JSON.stringify([status.title, status.text, status.buttons.length]);
  if (box.dataset.said === said) return; // leave the buttons alone while nothing changes
  box.dataset.said = said;
  box.className = `live ${status.tone}`;
  box.replaceChildren(h("span", { class: "live-dot", "aria-hidden": "true" }),
    h("span", { class: "live-text" }, h("strong", {}, `${status.title}. `), status.text),
    ...status.buttons.filter(Boolean));
}
