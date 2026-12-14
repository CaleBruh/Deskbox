// A menu of games of one kind.
//
// Each of the first five panels hides a kind of game: idle games behind
// TODAY, arcade games behind DOWNLOADS, and so on. Opening the panel shows
// this menu, a plain list in the same text as everything else. Choosing a
// game puts it where the menu was.
//
// To the rest of the column a menu looks like one game: it has start, stop,
// pause, resume and key, and it passes each of those on to whichever game
// is open inside it. So everything the shell does for a game (closing it
// when left alone, pausing it when you leave the desktop, Esc to close)
// works for every game in every menu without more code.
//
// The minus sign and Esc close the whole panel, whatever is showing. To get
// back to the list from inside a game, close the panel and open it again:
// the marker will be on the game you last played.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";

const SAVE = "categoryLast_v1";   // which game was played last, for each menu
const ROW_FIRST = 2;              // the first game is on this row
const EXTRA_ROWS = 4;             // title, blank, blank, hint

// "entries" is a list of { game, about }: a game module and a few words
// about it.
export function makeCategory({ id, title, entries }) {
  const menuRows = entries.length + EXTRA_ROWS;
  let root = null;
  let screen = null;      // the menu's own screen, while the menu is showing
  let child = null;       // the game that is open, if one is
  let marker = 0;
  // The key that chose the game is still held down for a moment after the
  // game appears. Until it is let go, it is kept away from the game, so the
  // same press of Space cannot also start a run or do something in it.
  let heldKey = null;

  const lastPlayed = () => {
    const saved = load(SAVE, {}) || {};
    const at = entries.findIndex((e) => e.game.id === saved[id]);
    return at < 0 ? 0 : at;
  };

  function draw() {
    if (!screen) return;
    screen.clear();
    screen.line(0, title, entries.length + (entries.length === 1 ? " game" : " games"));
    entries.forEach((entry, i) => {
      const row = ROW_FIRST + i, picked = i === marker;
      screen.put(0, row, picked ? ">" : " ");
      screen.put(2, row, entry.game.title, !picked);
      const about = entry.about || "";
      screen.put(screen.cols - about.length, row, about, true);
      screen.area("game:" + i, 0, row, screen.cols);
    });
    screen.put(0, menuRows - 1, "arrows to move, Space or Enter to choose, or click", true);
    screen.flush();
  }

  function open(i) {
    if (child || i < 0 || i >= entries.length) return;
    marker = i;
    const saved = load(SAVE, {}) || {};
    saved[id] = entries[i].game.id;
    save(SAVE, saved);
    if (screen) { screen.destroy(); screen = null; }
    child = entries[i].game;
    try {
      child.start(root);
    } catch (e) {
      root.textContent = "could not start " + child.id + ": " + e.message;
    }
  }

  const category = {
    id,
    title,
    isCategory: true,
    entries,
    menuRows,
    // The most rows this panel can need: the tallest game in it.
    rows: Math.max(menuRows, ...entries.map((e) => e.game.rows || 0)),

    start(where) {
      category.stop();
      root = where;
      marker = lastPlayed();
      screen = createScreen(root, menuRows);
      screen.onClick((col, row, name) => {
        if (name && name.indexOf("game:") === 0) open(Number(name.slice(5)));
      });
      draw();
    },

    stop() {
      heldKey = null;
      if (child) {
        try { child.stop(); } catch (e) {}
        child = null;
      }
      if (screen) { screen.destroy(); screen = null; }
      if (root && "textContent" in root && !(root.children && root.children.length)) root.textContent = "";
      root = null;
    },

    pause() { if (child && child.pause) child.pause(); },
    resume() { if (child && child.resume) child.resume(); },

    // On the menu: up and down move the marker, Space or Enter chooses.
    key(name) {
      if (child) {
        if (name !== heldKey && child.key) child.key(name);
        return;
      }
      if (!screen) return;
      if (name === "up") marker = (marker + entries.length - 1) % entries.length;
      else if (name === "down") marker = (marker + 1) % entries.length;
      else if (name === "space" || name === "enter") { open(marker); if (child) heldKey = name; return; }
      draw();
    },
    keyUp(name) {
      if (name === heldKey) { heldKey = null; return; }
      if (child && child.keyUp) child.keyUp(name);
    },

    // Measurements from the open game, for the report from the real desktop.
    report() { return child && child.report ? child.report() : null; },

    // Used by the tests to look inside. "screen" and "timer" are the open
    // game's when there is one.
    open,
    peek: () => ({
      mode: child ? "game" : screen ? "menu" : "closed",
      child,
      marker,
      menu: screen,
      screen: child ? child.peek().screen : screen,
      timer: child ? child.peek().timer : null,
    }),
  };
  return category;
}
