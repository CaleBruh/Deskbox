// The clock: the time in big numbers, for example 11:33.
//
// It shows the Mac's own time, in hours and minutes, in the same 24-hour
// style as the other clocks on this desktop. It is only for looking at:
// there is nothing to click.
//
// (The first clock here was a round wall clock with hands. The user asked
// for big numbers instead. The old one is kept in
// ~/Desktop/Geektool/backup/2026-12-13-before-big-clock/.)
import { GAME_W } from "../config.js";

const LINE = 13;                     // one row of desktop text, in points
export const CLOCK_ROWS = 7;         // the clock is as tall as 7 rows of text
const FONT_PX = 78;                  // the desktop's text is 11
const HEIGHT = CLOCK_ROWS * LINE;    // 91

const two = (n) => (n < 10 ? "0" : "") + n;

// The time as text: 9:05 in the morning is "09:05", 6 in the evening "18:00".
function timeText(date) {
  return two(date.getHours()) + ":" + two(date.getMinutes());
}

export const rules = { FONT_PX, HEIGHT, timeText };

let box = null;
let timer = null;
let shown = "";

function tick() {
  if (!box) return;
  const text = timeText(new Date(Date.now()));
  if (text === shown) return;        // the minute has not changed yet
  shown = text;
  box.textContent = text;
}

export const clock = {
  rows: CLOCK_ROWS,
  rules,
  start(root) {
    clock.stop();
    box = document.createElement("div");
    // Menlo, like everything else here, only much bigger. Every number in
    // Menlo is the same width, so the time does not shift as it changes.
    box.style.cssText = "width:" + GAME_W + "px;height:" + HEIGHT + "px;font:" + FONT_PX + "px/" + HEIGHT + "px Menlo, monospace;"
      + "text-align:center;color:#fff;white-space:pre;overflow:hidden;";
    box.className = "big-clock";
    root.appendChild(box);
    shown = "";
    tick();
    // Look once a second, so the minute changes on time.
    timer = setInterval(tick, 1000);
  },
  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (box) {
      if (box.parentNode) box.parentNode.removeChild(box);
      box = null;
    }
  },
  peek: () => ({ box, timer, tick, shown }),
};
