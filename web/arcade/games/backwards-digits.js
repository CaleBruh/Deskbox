// Backwards Digits: a memory game with numbers.
//
// Some digits are shown one at a time and then hidden. Type them in the
// opposite order: the last one first. A right answer makes the next string
// one digit longer. Two misses in a row at the same length end the run.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "backwardsDigitsBest_v1";   // the longest length got right
const SAVE_RUN = "backwardsDigitsRun_v1";     // a run that was put away part-way

// ------------------------------------------------------------------ rules

const FIRST = 3;            // a run starts with 3 digits
const LONGEST = 16;         // and never goes past 16
const MISSES = 2;           // two misses in a row at one length end the run
const LEAD_MS = 700;        // a short wait before the first digit
const ON_MS = 800;          // how long each digit is shown
const GAP_MS = 200;         // the blank moment between two digits
const RIGHT_MS = 1000;      // how long "right" shows
const WRONG_MS = 3200;      // a miss shows the right answer for longer
const COUNTDOWN_MS = 3000;  // the 3, 2, 1 before a run carries on

// May this digit come next? Three things are not allowed, because they
// make a string too easy to hold:
//   the same digit as the one before, or the one before that (7 7, 7 3 7);
//   a third step of a staircase going up or down by 1 or 2 (1 2 3, 8 6 4).
// For the staircase, 0 counts as coming after 9.
function mayFollow(digits, d) {
  const n = digits.length;
  if (n >= 1 && digits[n - 1] === d) return false;
  if (n >= 2 && digits[n - 2] === d) return false;
  if (n >= 2) {
    const before = (digits[n - 1] - digits[n - 2] + 10) % 10, now = (d - digits[n - 1] + 10) % 10;
    if (before === now && [1, 2, 8, 9].indexOf(now) >= 0) return false;
  }
  return true;
}

// Is a whole string free of those easy patterns?
function isFair(digits) {
  return digits.every((d, i) => Number.isInteger(d) && d >= 0 && d <= 9 && mayFollow(digits.slice(0, i), d));
}

// A new string of digits of the given length.
function makeDigits(length, rng) {
  const digits = [];
  while (digits.length < length) {
    const options = [];
    for (let d = 0; d <= 9; d++) if (mayFollow(digits, d)) options.push(d);
    digits.push(rng.pick(options));
  }
  return digits;
}

// The same digits in the opposite order: this is the right answer.
const backwards = (digits) => digits.slice().reverse();

// Is what was typed the right answer?
function judge(digits, typed) {
  return typed.length === digits.length && backwards(digits).every((d, i) => typed[i] === d);
}

// How long the whole showing takes.
const showMs = (length) => LEAD_MS + length * (ON_MS + GAP_MS);

// Which digit's turn it is this long after the showing began: its place in
// the string, or -1 before the first and after the last.
function turnAt(length, elapsed) {
  const t = elapsed - LEAD_MS;
  if (t < 0) return -1;
  const i = Math.floor(t / (ON_MS + GAP_MS));
  return i < length ? i : -1;
}

// Which place is on screen this long after the showing began, or -1 when
// nothing is (before the first digit, between two digits, after the last).
function placeAt(length, elapsed) {
  const i = turnAt(length, elapsed);
  if (i < 0) return -1;
  return elapsed - LEAD_MS - i * (ON_MS + GAP_MS) < ON_MS ? i : -1;
}

function newRun() {
  return {
    length: FIRST,    // how many digits this round has
    misses: 0,        // misses in a row at this length
    reached: 0,       // the longest length got right in this run
    digits: [],       // the digits being shown
    typed: [],        // the digits typed so far
    phase: "idle",    // idle, show, input, right, wrong, over, won, waiting, countdown
    since: 0, until: 0,
    last: null,       // the answer just given: { typed, wanted }
  };
}

// Put up new digits for the run's length.
function deal(run, now, rng) {
  run.digits = makeDigits(run.length, rng);
  run.typed = [];
  run.last = null;
  run.phase = "show";
  run.since = now;
}

// Start a run.
function begin(run, now, rng) {
  run.length = FIRST;
  run.misses = 0;
  run.reached = 0;
  deal(run, now, rng);
}

// Type one digit. Gives true if it was taken.
function type(run, d) {
  if (run.phase !== "input" || !Number.isInteger(d) || d < 0 || d > 9 || run.typed.length >= run.digits.length) return false;
  run.typed.push(d);
  return true;
}

// Rub out the last digit typed. Gives true if there was one.
function rubOut(run) {
  if (run.phase !== "input" || run.typed.length === 0) return false;
  run.typed.pop();
  return true;
}

// Give the answer. It is only taken once every digit has been typed, so a
// slip of the Enter key cannot cost a miss. Gives "right", "wrong" or
// "ignored".
function answer(run, now) {
  if (run.phase !== "input" || run.typed.length !== run.digits.length) return "ignored";
  const right = judge(run.digits, run.typed);
  run.last = { typed: run.typed.slice(), wanted: backwards(run.digits) };
  run.digits = [];
  if (right) {
    run.reached = Math.max(run.reached, run.length);
    run.misses = 0;
    run.phase = "right";
    run.until = now + RIGHT_MS;
    return "right";
  }
  run.misses++;
  run.phase = "wrong";
  run.until = now + WRONG_MS;
  return "wrong";
}

// Move on when a wait is over. Gives "turn" (the showing ended), "next"
// (a longer string), "retry" (the same length again), "over", "won", "go"
// (the countdown ended), or null if nothing changed.
function advance(run, now, rng) {
  if (run.phase === "show" && now - run.since >= showMs(run.digits.length)) { run.phase = "input"; return "turn"; }
  if (run.phase === "right" && now >= run.until) {
    if (run.length >= LONGEST) { run.phase = "won"; return "won"; }
    run.length++;
    deal(run, now, rng);
    return "next";
  }
  if (run.phase === "wrong" && now >= run.until) {
    if (run.misses >= MISSES) { run.phase = "over"; return "over"; }
    deal(run, now, rng);
    return "retry";
  }
  if (run.phase === "countdown" && now >= run.until) { deal(run, now, rng); return "go"; }
  return null;
}

// The game is being paused or closed. Digits are never left on screen, and
// a round that was broken off is never shown again or counted as a miss:
// it is dropped, and new digits of the same length are dealt later. An
// answer that was already given still counts. Gives the new phase.
function settle(run) {
  if (run.phase === "right") {
    if (run.length >= LONGEST) { run.phase = "won"; return "won"; }
    run.length++;
  }
  if (run.phase === "wrong" && run.misses >= MISSES) { run.phase = "over"; return "over"; }
  if (["show", "input", "right", "wrong", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.digits = [];
    run.typed = [];
    run.last = null;
  }
  return run.phase;
}

// Carry on after a pause: count down, then deal.
function carryOn(run, now) {
  if (run.phase !== "waiting") return false;
  run.phase = "countdown";
  run.until = now + COUNTDOWN_MS;
  return true;
}

// What is worth keeping of a run, or null if there is no run to keep.
function runToSave(run) {
  if (run.phase !== "waiting") return null;
  return { length: run.length, misses: run.misses, reached: run.reached };
}
// A kept run, checked, waiting to carry on. Null if it is no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object") return null;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!whole(saved.length, FIRST, LONGEST) || !whole(saved.misses, 0, MISSES - 1)) return null;
  const run = newRun();
  run.length = saved.length;
  run.misses = saved.misses;
  // To be at a length, every shorter one must have been got right.
  const least = saved.length > FIRST ? saved.length - 1 : 0;
  run.reached = whole(saved.reached, least, saved.length) && saved.reached >= FIRST ? saved.reached : least;
  run.phase = "waiting";
  return run;
}

// The saved best is 0, or a length from 3 to 16.
function tidyBest(saved) {
  return Number.isInteger(saved) && saved >= FIRST ? Math.min(saved, LONGEST) : 0;
}

// The one line that says what is going on.
function say(run, now, newBest) {
  const n = run.length;
  if (run.phase === "idle") return "digits appear one by one. type them backwards";
  if (run.phase === "show") {
    const i = turnAt(run.digits.length, now - run.since);
    return i < 0 ? "watch: " + n + " digits" : "watch: digit " + (i + 1) + " of " + n;
  }
  if (run.phase === "input") {
    if (run.typed.length === 0) return "type them backwards: the last digit first";
    if (run.typed.length < n) return (n - run.typed.length) + " more. the left arrow rubs out";
    return "press enter to give your answer";
  }
  if (run.phase === "right") return n >= LONGEST ? "right" : "right. next: " + (n + 1) + " digits" + (newBest ? ". a new best" : "");
  if (run.phase === "wrong") return run.misses >= MISSES ? "a second miss at " + n + " digits" : "a miss. one more try at " + n + " digits";
  if (run.phase === "over") return (run.reached ? "the run is over. you reached " + run.reached + " digits" : "the run is over. no length was reached") + (newBest ? ": a new best" : "");
  if (run.phase === "won") return "all " + LONGEST + " digits backwards. that is the longest";
  if (run.phase === "countdown") return "new digits, " + n + " of them, in " + Math.max(1, Math.ceil((run.until - now) / 1000));
  if (run.phase === "waiting") return n + " new digits are waiting";
  return "";
}

export const rules = {
  FIRST, LONGEST, MISSES, LEAD_MS, ON_MS, GAP_MS, RIGHT_MS, WRONG_MS, COUNTDOWN_MS,
  mayFollow, isFair, makeDigits, backwards, judge, showMs, turnAt, placeAt,
  newRun, deal, begin, type, rubOut, answer, advance, settle, carryOn, runToSave, runFromSave, tidyBest, say,
};

// ------------------------------------------------------------ the screen

// The digits as they are shown: five rows of five cells each.
const BIG = [
  [" ███ ", "█   █", "█   █", "█   █", " ███ "],
  ["  █  ", " ██  ", "  █  ", "  █  ", " ███ "],
  ["████ ", "    █", " ███ ", "█    ", "█████"],
  ["████ ", "    █", " ███ ", "    █", "████ "],
  ["█  █ ", "█  █ ", "█████", "   █ ", "   █ "],
  ["█████", "█    ", "████ ", "    █", "████ "],
  [" ███ ", "█    ", "████ ", "█   █", " ███ "],
  ["█████", "    █", "   █ ", "  █  ", "  █  "],
  [" ███ ", "█   █", " ███ ", "█   █", " ███ "],
  [" ███ ", "█   █", " ████", "    █", " ███ "],
];

const ROWS = 13;
const ROW_STAGE = 3;            // rows 3 to 7: the big digit, or what was typed
const ROW_SAYS = 9, ROW_DIGITS = 11, ROW_BUTTONS = 12;
const GREEN = "#9be27a", RED = "#ff6470";
const TICK_MS = 50;

let screen = null, timer = null, rng = null;
let run = null, view = null;
let best = 0;

function freshView() {
  return { paused: false, newBest: false, held: {} };
}

const inRun = () => ["idle", "over", "won"].indexOf(run.phase) < 0;

function give(now) {
  const result = answer(run, now);
  if (result === "right" && run.reached > best) { best = run.reached; view.newBest = true; save(SAVE_BEST, best); }
}

// A named thing was clicked, or its key was pressed.
function act(name, now) {
  if (view.paused || !name) return;
  if (name.indexOf("digit:") === 0) type(run, Number(name.slice(6)));
  else if (name === "rub") rubOut(run);
  else if (name === "enter") give(now);
  else if (name === "start" && !inRun()) {
    view.newBest = false;
    run = newRun();
    begin(run, now, rng);
  }
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  const what = advance(run, now, rng);
  if (what === "over" || what === "won") save(SAVE_RUN, null);
  draw(now);
}

const centre = (text) => Math.floor((50 - text.length) / 2);

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "BACKWARDS DIGITS", "reached " + run.reached + "   best " + best);
  screen.line(1, "length " + run.length, "misses at this length " + run.misses + " of " + MISSES, true);

  // The stage: one big digit while showing, the places to fill while
  // typing, and both answers after one is given.
  if (view.paused) {
    // Nothing is shown while paused.
  } else if (run.phase === "show") {
    const i = placeAt(run.digits.length, now - run.since);
    if (i >= 0) BIG[run.digits[i]].forEach((text, r) => screen.put(22, ROW_STAGE + r, text));
  } else if (run.phase === "input") {
    const slots = [];
    for (let i = 0; i < run.digits.length; i++) slots.push(i < run.typed.length ? String(run.typed[i]) : "_");
    const col = centre(slots.join(" "));
    slots.forEach((s, i) => screen.put(col + i * 2, ROW_STAGE + 2, s, s === "_"));
  } else if ((run.phase === "right" || run.phase === "wrong") && run.last) {
    const typed = run.last.typed.join(" "), wanted = run.last.wanted.join(" ");
    const col = centre("you typed  " + typed);
    if (run.phase === "right") {
      screen.put(col, ROW_STAGE + 2, "you typed  ", true);
      screen.put(col + 11, ROW_STAGE + 2, typed, GREEN);
    } else {
      // Both answers, one above the other, with a mark under each place
      // that was wrong.
      screen.put(col, ROW_STAGE + 1, "you typed  ", true);
      screen.put(col + 11, ROW_STAGE + 1, typed);
      screen.put(col, ROW_STAGE + 2, "it was     ", true);
      screen.put(col + 11, ROW_STAGE + 2, wanted);
      run.last.wanted.forEach((d, i) => { if (run.last.typed[i] !== d) screen.put(col + 11 + i * 2, ROW_STAGE + 3, "^", RED); });
    }
  }

  if (view.paused) {
    screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
    if (run.phase === "waiting") screen.put(5, ROW_BUTTONS, "the digits were put away. new ones will come", true);
  } else {
    const says = say(run, now, view.newBest);
    screen.put(centre(says), ROW_SAYS, says, run.phase === "idle" || run.phase === "waiting" || run.phase === "input");
  }

  if (view.paused) {
    // No buttons while paused.
  } else if (inRun()) {
    // The ten digit buttons, five cells each, and the two others under
    // them. They are faint until it is time to type.
    const off = run.phase !== "input";
    for (let k = 0; k < 10; k++) {
      const d = (k + 1) % 10;      // 1 to 9, then 0, as on a keyboard
      screen.put(k * 5 + 1, ROW_DIGITS, "[" + d + "]", off);
      screen.area("digit:" + d, k * 5, ROW_DIGITS, 5);
    }
    screen.button("rub", 12, ROW_BUTTONS, "[rub out]", off || run.typed.length === 0);
    screen.button("enter", 30, ROW_BUTTONS, "[enter]", off || run.typed.length < run.digits.length);
  } else {
    const word = run.phase === "idle" ? "[start]" : "[again]";
    screen.button("start", 14, ROW_BUTTONS, word);
    screen.put(23, ROW_BUTTONS, "space or enter", true);
  }
  screen.flush();
}

// Make a run that was in progress wait, and keep it. Used when the game is
// closed and when it is paused.
function putAway() {
  settle(run);
  save(SAVE_RUN, runToSave(run));
}

export const backwardsDigits = {
  id: "backwards-digits",
  title: "Backwards Digits",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView();
    best = tidyBest(load(SAVE_BEST, 0));
    // A run that was put away comes back with a 3, 2, 1 countdown and then
    // new digits of the length it had reached.
    const kept = runFromSave(load(SAVE_RUN, null));
    if (kept) { run = kept; carryOn(run, now); }
    else run = newRun();
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const t = Date.now(); act(name, t); draw(t); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (run && screen) putAway();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The digits are put away, so the pause cannot be
  // used to go over them, and they are never shown a second time.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    view.held = {};
    draw(Date.now());
  },

  // You are back: a run counts down 3, 2, 1 and shows new digits.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    carryOn(run, now);
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // The digit keys type, the left arrow rubs out and Enter gives the
  // answer. Space or Enter starts a run. A key that is held down counts
  // once.
  key(name) {
    if (!screen || view.paused) return;
    if (view.held[name]) return;
    view.held[name] = true;
    const now = Date.now();
    if (/^[0-9]$/.test(name)) act("digit:" + name, now);
    else if (name === "left") act("rub", now);
    else if (name === "enter") act(inRun() ? "enter" : "start", now);
    else if (name === "space") act("start", now);
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer, best }),
};
