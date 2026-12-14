// A stand-in for a game that has not been written yet.
//
// It fills the largest space a game may use (50 columns by 33 rows) and
// shows the last key pressed and the last place clicked, so the keyboard
// and mouse can be tried out before any real game exists.
import { createScreen } from "../screen.js";

const ROWS = 33;

export function placeholder(id, title) {
  let screen = null;
  let lastKey = "none yet";
  let lastClick = "none yet";

  function draw() {
    screen.clear();
    // A dim outline of the full game area.
    for (let c = 0; c < screen.cols; c++) {
      screen.put(c, 3, "┄", true);
      screen.put(c, ROWS - 1, "┄", true);
    }
    screen.line(0, "LAST KEY", lastKey);
    screen.line(1, "LAST CLICK", lastClick);
    screen.put(2, 15, title.toUpperCase());
    screen.put(2, 16, "the game goes here", true);
    screen.put(2, 18, "press a key or click anywhere in this box", true);
    screen.put(2, 19, "to try out the keyboard and mouse", true);
    screen.flush();
  }

  return {
    id,
    title,
    start(root) {
      screen = createScreen(root, ROWS);
      screen.onClick((col, row) => {
        lastClick = "column " + col + ", row " + row;
        draw();
      });
      draw();
    },
    key(name) {
      lastKey = name;
      if (screen) draw();
    },
    stop() {
      if (screen) screen.destroy();
      screen = null;
    },
  };
}
