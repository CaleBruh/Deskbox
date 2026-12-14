// The decorations under the panels: a clock in big numbers, and a house
// with a crew of six stick figures living in it.
//
// They are shown when no game is open. Opening a game takes them off the
// page, which leaves the space for the game. They come back when the game
// is closed. The crew is looked after by decor/crew.js: those of them who
// are out of the house are drawn in a box of their own (see walkerHost in
// arcade.jsx), so they carry on while a game is open.
//
// What used to be here is kept but not shown: the fish tank (decor/tank.js)
// and the one stickman in his cage (decor/keeper.js, pen.js, cage.js).
import { clock, CLOCK_ROWS } from "./decor/clock.js";
import { fishTank } from "./decor/tank.js";
import { cage, CAGE_ROWS } from "./decor/cage.js";
import { pen } from "./decor/pen.js";
import { figure } from "./decor/figure.js";
import { hunt } from "./decor/hunt.js";
import { realMouse } from "./decor/realmouse.js";
import { ascii } from "./decor/asciiart.js";
import { textCrew } from "./decor/textcrew.js";
import { keeper } from "./decor/keeper.js";
import { house, HOUSE_ROWS } from "./decor/house.js";
import { crew, crewHost } from "./decor/crew.js";
import { CREW } from "./decor/crewlist.js";
import { rules as stickman, SPRITES } from "./decor/stickman.js";
import { DESKTOP_MAP, DESKTOP_FLOOR } from "./decor/desktop-map.js";

// Rows of text the decorations take up, with one blank row between them.
export const DECOR_ROWS = CLOCK_ROWS + 1 + HOUSE_ROWS;

let host = null;

function stopDecor() {
  clock.stop();
  crew.setHouse(null);
  house.stop();
  if (host) {
    while (host.children && host.children.length) host.removeChild(host.children[0]);
    host = null;
  }
}

function startDecor(root) {
  // If the widget was reloaded, the copy before this one may still have
  // timers running. Each copy leaves a way to stop itself.
  if (typeof window !== "undefined" && window.__arcadeDecorStop) {
    try { window.__arcadeDecorStop(); } catch (e) {}
  }
  stopDecor();
  host = root;
  const clockBox = document.createElement("div");
  const gap = document.createElement("div");
  const cageBox = document.createElement("div");
  gap.style.cssText = "height:13px;";
  root.appendChild(clockBox);
  root.appendChild(gap);
  root.appendChild(cageBox);
  clock.start(clockBox);
  house.start(cageBox);
  crew.setHouse(cageBox);
  if (typeof window !== "undefined") {
    window.__arcadeDecorStop = stopDecor;
    // For the report from the real desktop: where the stickman is, what he
    // is doing, and whether the mouse has been able to pick him up.
    window.__arcadeDecorMeasure = () => ({ crew: crew.report() });
  }
}

// The widget attaches this to the empty box where the decorations go. It
// is always the same function, so the once-a-minute refresh of the panel
// text does not restart the clock or the cage.
export function decorHost(root) {
  if (root) startDecor(root);
  else stopDecor();
}

// The box those outside the house are drawn in belongs to the crew now.
export const walkerHost = crewHost;
export const decorParts = { clock, fishTank, cage, pen, figure, ascii, textCrew, hunt, realMouse, keeper, house, crew, CREW, stickman, SPRITES, DESKTOP_MAP, DESKTOP_FLOOR, DECOR_ROWS };
