// Repeat the Pattern: a memory game with four pads.
//
// Four arrow-shaped pads sit where the arrow keys are: up, left, right and
// down. The game lights some of them one after another. Then it is your
// turn: press the same pads in the same order. Every round the pattern
// gets one step longer and is shown a little faster. One wrong pad ends
// the run.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "repeatThePatternBest_v1";   // the longest pattern repeated
const SAVE_RUN = "repeatThePatternRun_v1";     // a run that was put away part-way

// ------------------------------------------------------------------ rules

// The four pads. Each has its own key, its own shape (an arrow head that
// points its own way), its own mark for the outline, and its own colour.
// In a shape, # is a cell that belongs to the pad.
const PADS = [
  { id: "up", mark: "^", colour: "#ff9340", faint: "rgba(255,147,64,.5)", shape: [
    "    #    ",
    "   ###   ",
    "  #####  ",
    " ####### ",
    "#########"] },
  { id: "left", mark: "<", colour: "#45d9c8", faint: "rgba(69,217,200,.5)", shape: [
    "      ###",
    "   ######",
    "#########",
    "   ######",
    "      ###"] },
  { id: "right", mark: ">", colour: "#ff8ad1", faint: "rgba(255,138,209,.5)", shape: [
    "###      ",
    "######   ",
    "#########",
    "######   ",
    "###      "] },
  { id: "down", mark: "v", colour: "#b79bff", faint: "rgba(183,155,255,.5)", shape: [
    "#########",
    " ####### ",
    "  #####  ",
    "   ###   ",
    "    #    "] },
];
const PAD_W = 9, PAD_H = 5;

const LONGEST = 40;         // a pattern never gets longer than this
const LEAD_MS = 700;        // a short wait before the first pad lights
const CLEARED_MS = 900;     // how long "all right" shows
const COUNTDOWN_MS = 3000;  // the 3, 2, 1 before a run carries on

// The cells of a pad: where each one is, and whether it is on the edge.
// An unlit pad is drawn as its edge only; a lit pad is drawn filled.
function cellsOf(pad) {
  const inside = (x, y) => y >= 0 && y < PAD_H && x >= 0 && x < PAD_W && pad.shape[y][x] === "#";
  const cells = [];
  for (let y = 0; y < PAD_H; y++) {
    for (let x = 0; x < PAD_W; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      cells.push({ x, y, edge });
    }
  }
  return cells;
}

// How fast a pattern of this length is shown: how long each pad stays lit
// and the gap before the next. Longer patterns are shown a little faster.
function paceAt(length) {
  const n = Math.max(1, length);
  return { on: Math.max(230, 560 - 22 * (n - 1)), gap: Math.max(90, 220 - 9 * (n - 1)) };
}

// How long the whole showing takes.
function showMs(length) {
  const pace = paceAt(length);
  return LEAD_MS + length * (pace.on + pace.gap);
}

// Which step is being shown this long after the showing began: its place
// in the pattern, or -1 before the first and after the last.
function stepAt(length, elapsed) {
  const pace = paceAt(length), t = elapsed - LEAD_MS;
  if (t < 0) return -1;
  const i = Math.floor(t / (pace.on + pace.gap));
  return i < length ? i : -1;
}

// Which pad is lit this long after the showing began, or -1 for none.
// There is a dark gap after every step, so the same pad twice in a row
// can be told apart.
function litAt(sequence, elapsed) {
  const pace = paceAt(sequence.length), i = stepAt(sequence.length, elapsed);
  if (i < 0) return -1;
  const within = elapsed - LEAD_MS - i * (pace.on + pace.gap);
  return within < pace.on ? sequence[i] : -1;
}

// One more step for a pattern. The same pad never comes three times in a
// row.
function nextStep(sequence, rng) {
  const n = sequence.length;
  let pad = rng.int(PADS.length);
  if (n >= 2 && sequence[n - 1] === pad && sequence[n - 2] === pad) pad = (pad + 1 + rng.int(PADS.length - 1)) % PADS.length;
  return pad;
}

// A whole new pattern of a given length.
function patternOf(length, rng) {
  const sequence = [];
  while (sequence.length < length) sequence.push(nextStep(sequence, rng));
  return sequence;
}

function newRun() {
  return {
    sequence: [],     // the pads to repeat: 0 up, 1 left, 2 right, 3 down
    length: 1,        // how long the pattern of this round is
    at: 0,            // how many steps the player has repeated this round
    cleared: 0,       // the longest pattern repeated in this run
    phase: "idle",    // idle, show, input, cleared, over, won, waiting, countdown
    since: 0, until: 0,
    wrong: null,      // the press that ended the run: { pressed, needed }
  };
}

// Start showing the round's pattern.
function show(run, now) {
  run.at = 0;
  run.wrong = null;
  run.phase = "show";
  run.since = now;
}

// Start a run: a pattern of one step.
function begin(run, now, rng) {
  run.length = 1;
  run.cleared = 0;
  run.sequence = patternOf(1, rng);
  show(run, now);
}

// The player presses a pad. Gives "ok", "cleared", "wrong" or "ignored".
function press(run, pad, now) {
  if (run.phase !== "input" || !PADS[pad]) return "ignored";
  const needed = run.sequence[run.at];
  if (pad !== needed) {
    run.wrong = { pressed: pad, needed };
    run.phase = "over";
    return "wrong";
  }
  run.at++;
  if (run.at < run.sequence.length) return "ok";
  run.cleared = run.sequence.length;
  run.phase = "cleared";
  run.until = now + CLEARED_MS;
  return "cleared";
}

// Move on when a wait is over. Gives "turn" (the showing ended), "next"
// (one more step was added), "won", "go" (the countdown ended), or null.
function advance(run, now, rng) {
  if (run.phase === "show" && now - run.since >= showMs(run.sequence.length)) { run.phase = "input"; run.at = 0; return "turn"; }
  if (run.phase === "cleared" && now >= run.until) {
    if (run.length >= LONGEST) { run.phase = "won"; return "won"; }
    run.length++;
    run.sequence.push(nextStep(run.sequence, rng));
    show(run, now);
    return "next";
  }
  if (run.phase === "countdown" && now >= run.until) {
    run.sequence = patternOf(run.length, rng);
    show(run, now);
    return "go";
  }
  return null;
}

// The game is being paused or closed. A round is never left frozen, and a
// pattern is never shown twice, because either would make it easier. The
// round is dropped instead: later a new pattern of the same length is
// dealt, at no cost. Gives the new phase.
function settle(run) {
  if (run.phase === "cleared") {
    if (run.length >= LONGEST) { run.phase = "won"; return "won"; }
    run.length++;
  }
  if (["show", "input", "cleared", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.sequence = [];
    run.at = 0;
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
  return { length: run.length };
}
// A kept run, checked, waiting to carry on. Null if it is no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object" || !Number.isInteger(saved.length) || saved.length < 1 || saved.length > LONGEST) return null;
  const run = newRun();
  run.length = saved.length;
  run.cleared = saved.length - 1;
  run.phase = "waiting";
  return run;
}

// The saved best is a whole number from 0 to the longest pattern.
function tidyBest(saved) {
  return Number.isInteger(saved) && saved > 0 ? Math.min(saved, LONGEST) : 0;
}

const steps = (n) => n + (n === 1 ? " step" : " steps");

// The one line that says what is going on.
function say(run, now, newBest) {
  if (run.phase === "idle") return "watch the pads light up, then repeat them";
  if (run.phase === "show") return "watch: " + steps(run.sequence.length);
  if (run.phase === "input") return "your turn: step " + (run.at + 1) + " of " + run.sequence.length;
  if (run.phase === "cleared") return run.length >= LONGEST ? "all " + steps(run.cleared) + " right" : "all " + steps(run.cleared) + " right. one more is coming";
  if (run.phase === "over" && run.wrong) return "that was " + PADS[run.wrong.pressed].id + "; it needed " + PADS[run.wrong.needed].id + ". you repeated " + run.cleared;
  if (run.phase === "won") return "all " + LONGEST + " steps. there is no longer pattern";
  if (run.phase === "countdown") return "a new pattern of " + steps(run.length) + " in " + Math.max(1, Math.ceil((run.until - now) / 1000));
  if (run.phase === "waiting") return "a pattern of " + steps(run.length) + " is waiting";
  return "";
}

export const rules = {
  PADS, PAD_W, PAD_H, LONGEST, LEAD_MS, CLEARED_MS, COUNTDOWN_MS,
  cellsOf, paceAt, showMs, stepAt, litAt, nextStep, patternOf, newRun, begin, press, advance, settle, carryOn,
  runToSave, runFromSave, tidyBest, say,
};

// ------------------------------------------------------------ the screen

const ROWS = 18;
const ROW_SAYS = 16, ROW_BUTTONS = 17;
const ROW_MIDDLE = 8;           // the row between the four pads
// Where each pad's top left corner is: up, left, right, down.
const SPOTS = [{ col: 20, row: 2 }, { col: 6, row: 6 }, { col: 34, row: 6 }, { col: 20, row: 10 }];
const CELLS = PADS.map(cellsOf);
const FLASH_MS = 200;           // how long a pad you press stays lit
const TICK_MS = 30;

let screen = null, timer = null, rng = null;
let run = null, view = null;
let best = 0;

function freshView() {
  return { paused: false, newBest: false, held: {}, flash: null };
}

const inRun = () => ["idle", "over", "won"].indexOf(run.phase) < 0;

function noteBest() {
  if (run.cleared > best) { best = run.cleared; view.newBest = true; save(SAVE_BEST, best); }
}

function pressPad(pad, now) {
  const result = press(run, pad, now);
  if (result === "ignored") return;
  view.flash = { pad, until: now + FLASH_MS };
  if (result === "cleared") noteBest();
  if (result === "wrong") save(SAVE_RUN, null);
}

// A named thing was clicked, or its key was pressed.
function act(name, now) {
  if (view.paused || !name) return;
  if (name.indexOf("pad:") === 0) pressPad(Number(name.slice(4)), now);
  else if (name === "start" && !inRun()) {
    view.newBest = false;
    view.flash = null;
    run = newRun();
    begin(run, now, rng);
  }
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (advance(run, now, rng) === "won") save(SAVE_RUN, null);
  draw(now);
}

// Which pad is lit right now, or -1.
function litNow(now) {
  if (view.paused) return -1;
  if (run.phase === "show") return litAt(run.sequence, now - run.since);
  if (run.phase === "over" && run.wrong) return run.wrong.needed;     // the pad it should have been
  if (view.flash && now < view.flash.until && (run.phase === "input" || run.phase === "cleared")) return view.flash.pad;
  return -1;
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "REPEAT THE PATTERN", "repeated " + run.cleared + "   best " + best);

  // The pads. A lit pad is filled and bright. An unlit pad is only its
  // outline, drawn faintly with the pad's own mark.
  const lit = litNow(now);
  PADS.forEach((pad, i) => {
    const spot = SPOTS[i];
    CELLS[i].forEach((c) => {
      if (lit === i) screen.put(spot.col + c.x, spot.row + c.y, "█", pad.colour);
      else if (c.edge) screen.put(spot.col + c.x, spot.row + c.y, pad.mark, pad.faint);
    });
    screen.area("pad:" + i, spot.col, spot.row, PAD_W, PAD_H);
  });

  // Between the pads: how far along the pattern is.
  let middle = "";
  if (!view.paused && run.phase === "show") { const i = stepAt(run.sequence.length, now - run.since); middle = i < 0 ? "watch" : (i + 1) + " of " + run.sequence.length; }
  else if (!view.paused && run.phase === "input") middle = run.at + " of " + run.sequence.length;
  else if (!view.paused && run.phase === "countdown") middle = String(Math.max(1, Math.ceil((run.until - now) / 1000)));
  screen.put(24 - Math.floor(middle.length / 2), ROW_MIDDLE, middle, run.phase === "show");

  if (view.paused) {
    screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
  } else {
    const says = say(run, now, view.newBest);
    screen.put(Math.floor((screen.cols - says.length) / 2), ROW_SAYS, says, run.phase === "idle" || run.phase === "waiting");
  }

  if (view.paused) {
    if (run.phase === "waiting") screen.put(5, ROW_BUTTONS, "the pattern was put away. a new one will come", true);
  } else if (inRun()) {
    screen.put(8, ROW_BUTTONS, "the arrow keys, or click a pad", true);
  } else {
    const word = run.phase === "idle" ? "[start]" : "[again]";
    const hint = view.newBest ? "a new best.  space or enter" : "space or enter";
    const col = Math.floor((screen.cols - word.length - 2 - hint.length) / 2);
    screen.button("start", col, ROW_BUTTONS, word);
    screen.put(col + word.length + 2, ROW_BUTTONS, hint, true);
  }
  screen.flush();
}

// Make a run that was in progress wait, and keep it. Used when the game is
// closed and when it is paused.
function putAway() {
  settle(run);
  save(SAVE_RUN, runToSave(run));
}

export const repeatThePattern = {
  id: "repeat-the-pattern",
  title: "Repeat the Pattern",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView();
    best = tidyBest(load(SAVE_BEST, 0));
    // A run that was put away comes back with a 3, 2, 1 countdown and then
    // a new pattern of the length it had reached.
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

  // You left the desktop. The pattern is put away, so the pause cannot be
  // used to think it over, and it is never shown a second time.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    view.held = {};
    view.flash = null;
    draw(Date.now());
  },

  // You are back: a run counts down 3, 2, 1 and shows a new pattern.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    carryOn(run, now);
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // The four arrow keys press the four pads. Space or Enter starts a run.
  // A key that is held down counts once.
  key(name) {
    if (!screen || view.paused) return;
    if (view.held[name]) return;
    view.held[name] = true;
    const now = Date.now();
    const pad = PADS.findIndex((p) => p.id === name);
    if (pad >= 0) act("pad:" + pad, now);
    else if (name === "space" || name === "enter") act("start", now);
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer, best }),
};
