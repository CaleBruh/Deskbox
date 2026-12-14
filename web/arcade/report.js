// A small report about what the column looks like on the real desktop.
//
// The screen cannot be captured on this Mac, so the widget measures itself
// and writes what it finds to ~/Desktop/Geektool/saves/arcade-report.json.
// That file shows where the column is, how wide the text came out, whether
// key presses arrive, and which game is open.
import { writeFile } from "./files.js";

let keysSeen = 0;
let lastKey = null;
let lastEvent = "none";

const box = (r) => ({
  left: Math.round(r.left * 100) / 100,
  top: Math.round(r.top * 100) / 100,
  width: Math.round(r.width * 100) / 100,
  height: Math.round(r.height * 100) / 100,
});

// The clock and the fish tank: where they are, what they show right now
// (each row of text, as drawn), and how much work the tank is.
function decorReport(root) {
  const decor = root.querySelector(".decor");
  if (!decor) return null;
  const rows = Array.from(decor.querySelectorAll("pre > div")).map((line) => line.textContent);
  let work = null;
  try {
    if (typeof window.__arcadeDecorMeasure === "function") work = window.__arcadeDecorMeasure();
  } catch (e) {}
  // Every different colour in use, to show the tank really is in colour.
  const colours = {};
  Array.from(decor.querySelectorAll("span")).forEach((span) => { colours[span.style.color] = (colours[span.style.color] || 0) + span.textContent.length; });
  // The big clock: what it says, and how big the numbers really came out.
  let clock = null;
  const big = decor.querySelector(".big-clock");
  if (big) {
    const range = document.createRange();
    range.selectNodeContents(big);
    const style = window.getComputedStyle(big);
    clock = { text: big.textContent, box: box(big.getBoundingClientRect()), numbers: box(range.getBoundingClientRect()), font: style.fontFamily + " " + style.fontSize + " / " + style.lineHeight };
  }
  return { box: box(decor.getBoundingClientRect()), clock, rows, colours, work };
}

export function writeReport(event, extra) {
  try {
    lastEvent = event || lastEvent;
    const root = document.querySelector(".arcade-root");
    if (!root) return;
    const style = window.getComputedStyle(root);
    const pres = root.querySelectorAll("pre");
    // The text itself, not the box around it, so the width is the real
    // width of 50 characters.
    let rule = null;
    if (pres.length > 1) {
      const range = document.createRange();
      range.selectNodeContents(pres[1]);
      rule = box(range.getBoundingClientRect());
    }
    const report = {
      writtenAt: new Date().toISOString(),
      event: lastEvent,
      column: box(root.getBoundingClientRect()),
      ruleText: rule,
      font: style.fontFamily + " " + style.fontSize + " / " + style.lineHeight,
      panels: Array.from(root.querySelectorAll(".panel")).map((p) => box(p.getBoundingClientRect())),
      gameOpen: !!root.querySelector(".game"),
      decor: decorReport(root),
      keysSeen,
      lastKey,
      window: { width: window.innerWidth, height: window.innerHeight },
      ...(extra || {}),
    };
    writeFile("arcade-report.json", JSON.stringify(report, null, 1)).catch(() => {});
  } catch (e) {
    // The report is only a helper. It must never break the widget.
  }
}

// Count key presses. The first one is reported straight away, because
// whether keys arrive at all is the thing we most need to know.
export function noteKey(name) {
  keysSeen++;
  lastKey = name;
  if (keysSeen === 1) writeReport("first key");
}
