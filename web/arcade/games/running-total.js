// Running Total: a memory game with sums.
//
// Numbers flash up one at a time: "+7", then "-3", later now and then
// "x2". Each takes the place of the last. Keep the running total in your
// head, starting from 0, and type it at the end. The total never goes
// below 0. Right answers bring more numbers, bigger numbers, taking away,
// a faster pace and then the odd doubling. Three misses end the run.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "runningTotalBest_v1";   // the highest level cleared
const SAVE_RUN = "runningTotalRun_v1";     // a run that was put away part-way

// ------------------------------------------------------------------ rules
const LIVES = 3;            // this many misses end the run
const MOST_LEVEL = 999;
const MOST_NUMBERS = 10;    // a sum is never longer than this
const MOST_DIGITS = 4;      // an answer is never longer than this
const MINUS_FROM = 3;       // taking away starts at this level
const DOUBLE_FROM = 7;      // doubling starts at this level
const DOUBLE_UP_TO = 150;   // a total above this is never doubled
const LEAD_MS = 900;        // a moment to get ready before the first number
const GAP_MS = 220;         // the blank between two numbers
const RIGHT_MS = 2200;      // how long the sum stays up after a right answer
const WRONG_MS = 4200;      // and after a wrong one
const COUNTDOWN_MS = 3000;  // the 3, 2, 1 before a run carries on

// How many numbers there are: 4 at first, one more every two levels.
const countAt = (level) => Math.min(MOST_NUMBERS, 4 + Math.floor((Math.max(1, level) - 1) / 2));
// The biggest number that can be added: 5 at first, up to 20.
const biggestAt = (level) => Math.min(20, 4 + Math.max(1, level));
// How long each number stays up. It gets shorter level by level.
const paceMs = (level) => Math.max(650, 1500 - 60 * (Math.max(1, level) - 1));
// How long the whole showing takes.
const showMs = (level) => LEAD_MS + countAt(level) * (paceMs(level) + GAP_MS);

// One number of a sum is { op, n }: op is "+", "-" or "x".
const stepOf = (total, item) => (item.op === "+" ? total + item.n : item.op === "-" ? total - item.n : total * item.n);
// The running total after each number, starting from 0.
function totalsOf(items) {
  const totals = [];
  let total = 0;
  items.forEach((item) => { total = stepOf(total, item); totals.push(total); });
  return totals;
}
const totalOf = (items) => (items.length ? totalsOf(items)[items.length - 1] : 0);

// A new sum for a level. Nothing is taken away that is not there, so the
// running total is never below 0.
function makeSum(level, rng) {
  const items = [], biggest = biggestAt(level);
  let total = 0, doubled = false;
  for (let i = 0; i < countAt(level); i++) {
    let item;
    if (level >= DOUBLE_FROM && i > 0 && !doubled && total >= 2 && total <= DOUBLE_UP_TO && rng.next() < 0.18) {
      item = { op: "x", n: 2 };
      doubled = true;       // at most one doubling in a sum
    } else if (level >= MINUS_FROM && total >= 1 && rng.next() < 0.4) {
      item = { op: "-", n: 1 + rng.int(Math.min(biggest, total)) };
    } else {
      item = { op: "+", n: 1 + rng.int(biggest) };
    }
    total = stepOf(total, item);
    items.push(item);
  }
  return items;
}

// A number as it is flashed up: "+7", "-3", "x2".
const flashText = (item) => item.op + item.n;
// The whole sum written out: "+7 -3 x2 = 8".
const written = (items) => items.map(flashText).join(" ") + " = " + totalOf(items);

function newRun() {
  return {
    level: 1,
    lives: LIVES,
    cleared: 0,          // the highest level cleared in this run
    phase: "idle",       // idle, show, answer, right, wrong, over, waiting, countdown
    clock: 0,            // the game's own time, in thousandths of a second
    items: [], typed: "", said: null, lost: false,
    shownAt: 0, until: 0,
  };
}

// Deal a new sum for the run's level and start flashing it.
function deal(run, rng) {
  run.items = makeSum(run.level, rng);
  run.pace = paceMs(run.level);
  run.typed = "";
  run.said = null;
  run.lost = false;
  run.phase = "show";
  run.shownAt = run.clock;
  run.until = run.clock + showMs(run.level);
}

// Which number is up right now: { index, up }. "index" is -1 before the
// first number; "up" is false in the blank between two numbers.
function showing(run) {
  if (run.phase !== "show") return { index: -1, up: false };
  const since = run.clock - run.shownAt - LEAD_MS;
  if (since < 0) return { index: -1, up: false };
  const slot = run.pace + GAP_MS;
  const index = Math.min(run.items.length - 1, Math.floor(since / slot));
  return { index, up: since - index * slot < run.pace };
}

// Type one digit of the answer. Gives true if it was taken.
function type(run, digit) {
  if (run.phase !== "answer" || !/^[0-9]$/.test(String(digit))) return false;
  if (run.typed === "0") run.typed = "";      // no number starts with a 0
  if (run.typed.length >= MOST_DIGITS) return false;
  run.typed += String(digit);
  return true;
}
// Rub out the last digit. Gives true if there was one.
function rubOut(run) {
  if (run.phase !== "answer" || !run.typed) return false;
  run.typed = run.typed.slice(0, -1);
  return true;
}
// Give the answer that has been typed. Gives "right", "wrong" or "ignored".
function answer(run) {
  if (run.phase !== "answer" || !run.typed) return "ignored";
  run.said = Number(run.typed);
  if (run.said === totalOf(run.items)) {
    run.cleared = Math.max(run.cleared, run.level);
    run.level = Math.min(MOST_LEVEL, run.level + 1);
    run.phase = "right";
    run.until = run.clock + RIGHT_MS;
    return "right";
  }
  run.lives--;
  run.lost = run.lives <= 0;
  run.phase = "wrong";
  run.until = run.clock + WRONG_MS;
  return "wrong";
}

// Start the 3, 2, 1 before a run carries on.
function countDown(run) {
  run.phase = "countdown";
  run.until = run.clock + COUNTDOWN_MS;
}

// Let some time pass, and move on when a wait is over. Gives "hide",
// "next", "retry", "over", "go" (the countdown ended) or null.
function advance(run, ms, rng) {
  run.clock += ms;
  if (["show", "right", "wrong", "countdown"].indexOf(run.phase) < 0 || run.clock < run.until) return null;
  if (run.phase === "show") { run.phase = "answer"; return "hide"; }
  if (run.phase === "right") { deal(run, rng); return "next"; }
  if (run.phase === "wrong") {
    if (run.lost) { run.phase = "over"; return "over"; }
    deal(run, rng);      // the same level again, with a new sum
    return "retry";
  }
  deal(run, rng);
  return "go";
}

// The game is being hidden or paused. A sum is never left half shown,
// because coming back to it would not be fair either way. The round is
// dropped instead and a new sum is dealt later, at no cost. Gives "over"
// if the run had just been lost, else the new phase.
function settle(run) {
  if (run.phase === "wrong" && run.lost) { run.phase = "over"; return "over"; }
  if (["show", "answer", "right", "wrong", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.items = [];
    run.typed = "";
    run.said = null;
  }
  return run.phase;
}

// What is worth keeping of a run, or null if there is no run to keep.
function runToSave(run) {
  if (run.phase !== "waiting") return null;
  return { level: run.level, lives: run.lives, cleared: run.cleared };
}
// A kept run, tidied and waiting to carry on. Null if it is no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object") return null;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!whole(saved.level, 1, MOST_LEVEL) || !whole(saved.lives, 1, LIVES)) return null;
  const run = newRun();
  run.level = saved.level;
  run.lives = saved.lives;
  run.cleared = whole(saved.cleared, 0, saved.level) ? saved.cleared : 0;
  run.phase = "waiting";
  return run;
}

// A saved best, made safe: a whole number from 0 to the highest level.
function tidyBest(saved) {
  return typeof saved === "number" && Number.isFinite(saved) && saved >= 1 ? Math.min(MOST_LEVEL, Math.floor(saved)) : 0;
}

// ---- big characters, five rows high, for the number that is flashed up.
// Each # becomes two solid cells, because a cell is about twice as tall as
// it is wide.
const BIG = {
  "0": ["###", "# #", "# #", "# #", "###"],
  "1": [" # ", "## ", " # ", " # ", "###"],
  "2": ["###", "  #", "###", "#  ", "###"],
  "3": ["###", "  #", "###", "  #", "###"],
  "4": ["# #", "# #", "###", "  #", "  #"],
  "5": ["###", "#  ", "###", "  #", "###"],
  "6": ["###", "#  ", "###", "# #", "###"],
  "7": ["###", "  #", "  #", "  #", "  #"],
  "8": ["###", "# #", "###", "# #", "###"],
  "9": ["###", "# #", "###", "  #", "###"],
  "+": ["   ", " # ", "###", " # ", "   "],
  "-": ["   ", "   ", "###", "   ", "   "],
  "x": ["   ", "# #", " # ", "# #", "   "],
  "?": ["###", "  #", " ##", "   ", " # "],
  "_": ["   ", "   ", "   ", "   ", "###"],
};
// Five rows of text that draw a short piece of text in big characters.
function bigRows(text) {
  const rows = ["", "", "", "", ""];
  Array.from(String(text)).forEach((ch, i) => {
    const shape = BIG[ch] || BIG["?"];
    for (let r = 0; r < 5; r++) rows[r] += (i ? "  " : "") + Array.from(shape[r]).map((c) => (c === "#" ? "██" : "  ")).join("");
  });
  return rows;
}

// What the message row says.
function say(run, extra) {
  const e = extra || {};
  const done = run.cleared === 1 ? "1 level" : run.cleared + " levels";
  const left = run.lives === 1 ? "1 life left" : run.lives + " lives left";
  if (run.phase === "idle") return "add up the numbers as they flash by, from 0";
  if (run.phase === "show") return "keep the running total in your head";
  if (run.phase === "answer") return "type the total, then press enter";
  if (run.phase === "right") return "right: level " + run.cleared + " cleared" + (e.newBest ? ", a new best" : "");
  if (run.phase === "wrong") return "you said " + run.said + ". the total was " + totalOf(run.items) + ". " + (run.lost ? "the run is over" : left);
  if (run.phase === "over") return "the run is over. you cleared " + done;
  if (run.phase === "countdown") return "carrying on at level " + run.level + " in " + Math.max(1, Math.ceil((run.until - run.clock) / 1000));
  return "level " + run.level + " is waiting";
}

export const rules = {
  LIVES, MOST_LEVEL, MOST_NUMBERS, MOST_DIGITS, MINUS_FROM, DOUBLE_FROM, DOUBLE_UP_TO, LEAD_MS, GAP_MS, RIGHT_MS, WRONG_MS, COUNTDOWN_MS, BIG,
  countAt, biggestAt, paceMs, showMs, stepOf, totalsOf, totalOf, makeSum, flashText, written, newRun, deal, showing,
  type, rubOut, answer, countDown, advance, settle, runToSave, runFromSave, tidyBest, bigRows, say,
};

// ------------------------------------------------------------ the screen
const ROWS = 16;
const ROW_STATUS = 0, ROW_FACTS = 1, ROW_METER = 2;
const ROW_BIG = 4;         // the big number: rows 4 to 8
const ROW_CAPTION = 9;     // what the big number is
const ROW_SUM = 10;        // the whole sum, written out after an answer
const ROW_SAYS = 11;
const ROW_RULE = 12;       // the rule about 0, always in sight
const ROW_DIGITS = 13;     // digits to click
const ROW_BUTTONS = 14;
const ROW_HINT = 15;
const WIDE = 50;
const DIGIT_PITCH = 5;     // each digit to click is 5 cells wide
const GOOD = "#9be27a", BAD = "#ff9a4d";
const TICK_MS = 50;
const STALL_MS = 250;      // a slow moment counts as this much time at most
const ANSWER_AT = 10;      // the marker's place for "answer", after the ten digits

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

function freshView(now) {
  return {
    paused: false,     // true while you are away from the desktop
    lastTick: now,
    newBest: false,
    marker: 0,         // which digit the arrow keys are on; 10 is "answer"
    showMarker: false, // the marker appears once an arrow key is used
    held: {},          // keys that are down, so a held key counts once
  };
}

function begin() {
  run = newRun();
  view.newBest = false;
  view.marker = 0;
  deal(run, rng);
}

function giveAnswer() {
  if (answer(run) !== "right") return;
  view.newBest = run.cleared > best;
  if (view.newBest) { best = run.cleared; save(SAVE_BEST, best); }
}

const waitingToStart = () => run.phase === "idle" || run.phase === "over";

function act(name) {
  if (!name || view.paused) return;
  if (name === "start") { if (waitingToStart()) begin(); }
  else if (name === "undo") rubOut(run);
  else if (name === "answer") giveAnswer();
  else if (name.indexOf("digit:") === 0) type(run, name.slice(6));
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  const ms = Math.max(0, Math.min(STALL_MS, now - view.lastTick));
  view.lastTick = now;
  if (advance(run, ms, rng) === "over") save(SAVE_RUN, null);
  draw();
}

// Big text in the middle of its five rows.
function big(text, look) {
  const rows = bigRows(text);
  const col = Math.floor((WIDE - rows[0].length) / 2);
  rows.forEach((r, i) => screen.put(col, ROW_BIG + i, r, look));
}
const centre = (row, text, look) => screen.put(Math.floor((WIDE - text.length) / 2), row, text, look);

function draw() {
  if (!screen) return;
  screen.clear();
  const dealt = run.items.length > 0 && !view.paused;
  // Straight after a right answer the run is already on the next level,
  // but the sum still on screen belongs to the level just cleared.
  const level = dealt && run.phase === "right" ? run.cleared : run.level;
  const count = dealt ? run.items.length : countAt(run.level);
  screen.line(ROW_STATUS, "RUNNING TOTAL", best ? "best level " + best : "no best yet");
  screen.line(ROW_FACTS, "level " + level + ": " + count + " numbers", "lives " + "*".repeat(run.lives) + "-".repeat(LIVES - run.lives), true);

  const judged = dealt && (run.phase === "right" || run.phase === "wrong" || run.phase === "over");
  const typing = dealt && run.phase === "answer";
  let meter = 0;
  if (dealt && run.phase === "show") {
    // One number at a time, each in the place of the last.
    const now = showing(run);
    meter = ((now.index + 1) / count) * 100;
    if (now.index < 0) centre(ROW_CAPTION, "get ready", true);
    else {
      if (now.up) big(flashText(run.items[now.index]));
      centre(ROW_CAPTION, "number " + (now.index + 1) + " of " + count, true);
    }
  } else if (typing) {
    meter = 100;
    big(run.typed + "_");
    centre(ROW_CAPTION, "your answer", true);
  } else if (judged) {
    const right = run.said === totalOf(run.items);
    big(String(totalOf(run.items)), right ? GOOD : BAD);
    centre(ROW_CAPTION, "the total", true);
    centre(ROW_SUM, written(run.items));
  }
  // The thin meter: how far through the numbers the showing is.
  screen.meter(ROW_METER, meter);

  if (view.paused) screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
  else centre(ROW_SAYS, say(run, view), run.phase === "idle" || run.phase === "waiting");
  centre(ROW_RULE, "the total starts at 0 and never goes below 0", true);

  // The digits to click, the two buttons, and how the keys work.
  for (let d = 0; d < 10; d++) {
    const marked = typing && view.showMarker && view.marker === d;
    screen.put(d * DIGIT_PITCH + 1, ROW_DIGITS, marked ? "{" + d + "}" : "[" + d + "]", !typing);
    if (typing) screen.area("digit:" + d, d * DIGIT_PITCH, ROW_DIGITS, DIGIT_PITCH);
  }
  if (!view.paused && waitingToStart()) {
    screen.button("start", 0, ROW_BUTTONS, run.phase === "over" ? "[again]" : "[start]");
    screen.line(ROW_BUTTONS, "", "space or enter", true);
  } else if (typing) {
    screen.button("undo", 0, ROW_BUTTONS, "[undo]", !run.typed);
    const marked = view.showMarker && view.marker === ANSWER_AT;
    screen.button("answer", 9, ROW_BUTTONS, marked ? "{answer}" : "[answer]", !run.typed);
    screen.line(ROW_BUTTONS, "", "left: undo   enter: answer", true);
    screen.line(ROW_HINT, "", "or: right moves a marker, space presses it", true);
  }
  screen.flush();
}

// Make a run that was in progress wait, and keep it. Used when the game is
// closed and when it is paused.
function putAway() {
  settle(run);
  save(SAVE_RUN, runToSave(run));
}

export const runningTotal = {
  id: "running-total",
  title: "Running Total",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    best = tidyBest(load(SAVE_BEST, 0));
    // A run that was put away comes back with a 3, 2, 1 countdown and then
    // a new sum at the same level.
    run = runFromSave(load(SAVE_RUN, null)) || newRun();
    if (run.phase === "waiting") countDown(run);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { act(name); draw(); });
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (screen) { putAway(); screen.destroy(); screen = null; }
  },

  // You left the desktop. The sum is dropped: a half-seen sum could not be
  // carried on fairly.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    view.held = {};
    draw();
  },

  // You are back: a run counts down 3, 2, 1 and deals a new sum.
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    view.lastTick = Date.now();
    if (run.phase === "waiting") countDown(run);
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  // The digit keys type the answer, the left arrow rubs out and Enter
  // answers. With the arrows alone: right and down move a marker along
  // the digits and on to "answer", up moves it back, and Space presses
  // what is marked. Space or Enter also starts a run.
  key(name) {
    if (!screen || view.paused || view.held[name]) return;
    view.held[name] = true;
    if (waitingToStart()) {
      if (name === "space" || name === "enter") act("start");
    } else if (run.phase === "answer") {
      const places = ANSWER_AT + 1;
      if (/^[0-9]$/.test(name)) type(run, name);
      else if (name === "left") rubOut(run);
      else if (name === "enter") giveAnswer();
      else if (name === "right" || name === "down") { if (view.showMarker) view.marker = (view.marker + 1) % places; view.showMarker = true; }
      else if (name === "up") { if (view.showMarker) view.marker = (view.marker + places - 1) % places; view.showMarker = true; }
      else if (name === "space") {
        // The first press only shows where the marker is.
        if (view.showMarker) act(view.marker === ANSWER_AT ? "answer" : "digit:" + view.marker);
        view.showMarker = true;
      }
    }
    draw();
  },
  keyUp(name) { if (view) delete view.held[name]; },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer, best }),
};
