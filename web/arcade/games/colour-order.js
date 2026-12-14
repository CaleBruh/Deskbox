// Colour Order: a memory game.
//
// A row of coloured blocks is shown for a few seconds and then hidden.
// Build the same row again from the palette. Every colour has its own
// letter, written on the block, and its own digit key, so the game never
// depends on telling colours apart. Each right row brings a harder level.
// Two misses in a row at one level end the run.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "colourOrderBest_v1";   // the highest level cleared
const SAVE_RUN = "colourOrderRun_v1";     // a run that was put away part-way

// ------------------------------------------------------------------ rules
// The colours, in the order of their digit keys: 1 is red, 2 is yellow,
// and so on. "key" is also the letter drawn on the block.
const COLOURS = [
  { key: "r", name: "red", colour: "#ff6470" },
  { key: "y", name: "yellow", colour: "#ffd84d" },
  { key: "g", name: "green", colour: "#9be27a" },
  { key: "b", name: "blue", colour: "#62cbfb" },
  { key: "p", name: "purple", colour: "#d58cff" },
  { key: "w", name: "white", colour: "#ffffff" },
];
const FIRST_BLOCKS = 3, MOST_BLOCKS = 9;
const MISSES = 2;           // this many misses in a row at one level end the run
const MOST_LEVEL = 999;
const RIGHT_MS = 1500;      // how long both rows show after a right answer
const WRONG_MS = 3500;      // and after a wrong one
const COUNTDOWN_MS = 3000;  // the 3, 2, 1 before a run carries on

// Level 1 is 3 blocks; each level adds one, up to 9.
const blocksAt = (level) => Math.max(FIRST_BLOCKS, Math.min(MOST_BLOCKS, level + 2));
// Short rows use 4 colours, middling rows 5, long rows all 6.
const coloursAt = (blocks) => (blocks <= 4 ? 4 : blocks <= 6 ? 5 : 6);
// How long the row is shown. There is a little less time for each block on
// every level, so the game keeps getting harder after the row is full size.
function showMs(level) {
  const each = Math.max(320, 620 - 25 * (level - 1));
  return 900 + blocksAt(level) * each;
}

// A new row: a list of colour numbers, counted from 0. Colours can repeat.
function makeRow(blocks, colours, rng) {
  const row = [];
  for (let i = 0; i < blocks; i++) row.push(rng.int(colours));
  return row;
}

// The places where an answer differs from the row.
function wrongPlaces(row, answer) {
  const wrong = [];
  for (let i = 0; i < row.length; i++) if (answer[i] !== row[i]) wrong.push(i);
  return wrong;
}

function newRun() {
  return {
    level: 1,
    misses: 0,           // misses in a row at this level
    cleared: 0,          // the highest level cleared in this run
    phase: "idle",       // idle, show, answer, right, wrong, over, waiting, countdown
    clock: 0,            // the game's own time, in thousandths of a second
    row: [], colours: 4, answer: [], wrong: [], lost: false,
    shownFor: 0, until: 0,
  };
}

// Deal a new row for the run's level and start showing it.
function deal(run, rng) {
  const blocks = blocksAt(run.level);
  run.colours = coloursAt(blocks);
  run.row = makeRow(blocks, run.colours, rng);
  run.answer = [];
  run.wrong = [];
  run.lost = false;
  run.phase = "show";
  run.shownFor = showMs(run.level);
  run.until = run.clock + run.shownFor;
}

// The player adds a colour to their row. When the row is full it is
// judged. Gives "ok", "right", "wrong" or "ignored".
function place(run, colour) {
  if (run.phase !== "answer" || !Number.isInteger(colour) || colour < 0 || colour >= run.colours) return "ignored";
  run.answer.push(colour);
  if (run.answer.length < run.row.length) return "ok";
  run.wrong = wrongPlaces(run.row, run.answer);
  if (!run.wrong.length) {
    run.cleared = Math.max(run.cleared, run.level);
    run.level = Math.min(MOST_LEVEL, run.level + 1);
    run.misses = 0;
    run.phase = "right";
    run.until = run.clock + RIGHT_MS;
    return "right";
  }
  run.misses++;
  run.lost = run.misses >= MISSES;
  run.phase = "wrong";
  run.until = run.clock + WRONG_MS;
  return "wrong";
}

// Take the last block back. Gives true if there was one to take.
function undo(run) {
  if (run.phase !== "answer" || !run.answer.length) return false;
  run.answer.pop();
  return true;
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
    deal(run, rng);      // the same level again, with a new row
    return "retry";
  }
  deal(run, rng);
  return "go";
}

// The game is being hidden or paused. A round is never left frozen with
// its row showing, because that would give extra time to look. The round
// is dropped instead and a new row is dealt later, at no cost. Gives
// "over" if the run had just been lost, else the new phase.
function settle(run) {
  if (run.phase === "wrong" && run.lost) { run.phase = "over"; return "over"; }
  if (["show", "answer", "right", "wrong", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.row = [];
    run.answer = [];
    run.wrong = [];
  }
  return run.phase;
}

// What is worth keeping of a run, or null if there is no run to keep.
function runToSave(run) {
  if (run.phase !== "waiting") return null;
  return { level: run.level, misses: run.misses, cleared: run.cleared };
}
// A kept run, tidied and waiting to carry on. Null if it is no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object") return null;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!whole(saved.level, 1, MOST_LEVEL) || !whole(saved.misses, 0, MISSES - 1)) return null;
  const run = newRun();
  run.level = saved.level;
  run.misses = saved.misses;
  run.cleared = whole(saved.cleared, 0, saved.level) ? saved.cleared : 0;
  run.phase = "waiting";
  return run;
}

// A saved best, made safe: a whole number from 0 to the highest level.
function tidyBest(saved) {
  return typeof saved === "number" && Number.isFinite(saved) && saved >= 1 ? Math.min(MOST_LEVEL, Math.floor(saved)) : 0;
}

// What the message row says.
function say(run, extra) {
  const e = extra || {};
  const done = run.cleared === 1 ? "1 level" : run.cleared + " levels";
  if (run.phase === "idle") return "remember the row of colours, then build it again";
  if (run.phase === "show") return "remember this row";
  if (run.phase === "answer") return "build it again: keys 1 to " + run.colours + ", or click a colour";
  if (run.phase === "right") return "right: level " + run.cleared + " cleared" + (e.newBest ? ", a new best" : "");
  if (run.phase === "wrong") return run.wrong.length + (run.wrong.length === 1 ? " place" : " places") + " wrong, marked x. " + (run.lost ? "the run is over" : run.misses + " miss of " + MISSES);
  if (run.phase === "over") return "the run is over. you cleared " + done;
  if (run.phase === "countdown") return "carrying on at level " + run.level + " in " + Math.max(1, Math.ceil((run.until - run.clock) / 1000));
  return "level " + run.level + " is waiting";
}

export const rules = {
  COLOURS, FIRST_BLOCKS, MOST_BLOCKS, MISSES, MOST_LEVEL, RIGHT_MS, WRONG_MS, COUNTDOWN_MS,
  blocksAt, coloursAt, showMs, makeRow, wrongPlaces, newRun, deal, place, undo, countDown, advance,
  settle, runToSave, runFromSave, tidyBest, say,
};

// ------------------------------------------------------------ the screen
const ROWS = 18;
const ROW_STATUS = 0, ROW_FACTS = 1, ROW_METER = 2;
const ROW_SHOWN = 4;       // the row to remember: rows 4 to 6
const ROW_MARKS = 7;       // an x under each wrong place
const ROW_YOURS = 8;       // the row you build: rows 8 to 10
const ROW_PALETTE = 12;    // the colours to pick from: rows 12 to 14
const ROW_KEYS = 15;       // the digit key of each colour
const ROW_SAYS = 16, ROW_BUTTONS = 17;
const WIDE = 50;
const BLOCK_COL = 7;       // where the first block of a row is
const BLOCK_PITCH = 5;     // from one block to the next: 3 wide and 2 apart
const PALETTE_PITCH = 7;
const BAD = "#ff9a4d";
const TICK_MS = 100;
const STALL_MS = 250;      // a slow moment counts as this much time at most

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

function freshView(now) {
  return {
    paused: false,     // true while you are away from the desktop
    lastTick: now,
    newBest: false,
    marker: 0,         // the palette colour the arrow keys are on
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

// A colour was chosen, by a key or a click.
function choose(colour) {
  if (place(run, colour) !== "right") return;
  view.newBest = run.cleared > best;
  if (view.newBest) { best = run.cleared; save(SAVE_BEST, best); }
}

const waitingToStart = () => run.phase === "idle" || run.phase === "over";

function act(name) {
  if (!name || view.paused) return;
  if (name === "start") { if (waitingToStart()) begin(); }
  else if (name === "undo") undo(run);
  else if (name.indexOf("colour:") === 0) choose(Number(name.slice(7)));
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  const ms = Math.max(0, Math.min(STALL_MS, now - view.lastTick));
  view.lastTick = now;
  if (advance(run, ms, rng) === "over") save(SAVE_RUN, null);
  draw();
}

// A block: three rows of its colour with its letter in the middle.
function block(col, row, colour) {
  const c = COLOURS[colour];
  screen.put(col, row, "▄▄▄", c.colour);
  screen.put(col, row + 1, "█" + c.key.toUpperCase() + "█", c.colour);
  screen.put(col, row + 2, "▀▀▀", c.colour);
}
// An empty place for a block, with one character in the middle.
function slot(col, row, inside, dim) {
  screen.put(col, row, "┌─┐", dim);
  screen.put(col, row + 1, "│" + inside + "│", dim);
  screen.put(col, row + 2, "└─┘", dim);
}

function draw() {
  if (!screen) return;
  screen.clear();
  const dealt = run.row.length > 0 && !view.paused;
  // Straight after a right answer the run is already on the next level,
  // but the rows still on screen belong to the level just cleared.
  const level = dealt && run.phase === "right" ? run.cleared : run.level;
  const blocks = dealt ? run.row.length : blocksAt(run.level);
  const colours = dealt ? run.colours : coloursAt(blocks);
  screen.line(ROW_STATUS, "COLOUR ORDER", best ? "best level " + best : "no best yet");
  screen.line(ROW_FACTS, "level " + level + ": " + blocks + " blocks, " + colours + " colours", "misses " + run.misses + " of " + MISSES, true);
  // The thin meter: the time left to look.
  screen.meter(ROW_METER, dealt && run.phase === "show" ? Math.max(0, Math.min(100, ((run.until - run.clock) / run.shownFor) * 100)) : 0);

  // The two rows of blocks.
  const judged = dealt && (run.phase === "right" || run.phase === "wrong" || run.phase === "over");
  screen.put(0, ROW_SHOWN + 1, "shown", true);
  screen.put(0, ROW_YOURS + 1, "yours", true);
  for (let i = 0; i < blocks; i++) {
    const col = BLOCK_COL + i * BLOCK_PITCH;
    // The row to remember: seen while it is shown and after the answer.
    if (dealt && (run.phase === "show" || judged)) block(col, ROW_SHOWN, run.row[i]);
    else slot(col, ROW_SHOWN, dealt && run.phase === "answer" ? "?" : " ", true);
    // Your row: the blocks placed so far, then the place being filled.
    if (dealt && i < run.answer.length) block(col, ROW_YOURS, run.answer[i]);
    else if (dealt && run.phase === "answer" && i === run.answer.length) slot(col, ROW_YOURS, "_", false);
    else slot(col, ROW_YOURS, " ", true);
    if (judged) {
      const wrong = run.wrong.indexOf(i) >= 0;
      screen.put(col + 1, ROW_MARKS, wrong ? "x" : "=", wrong ? BAD : true);
    }
  }

  // The palette. Each colour can be clicked, and has its digit under it.
  screen.put(0, ROW_PALETTE + 1, "pick", true);
  const picking = dealt && run.phase === "answer";
  for (let c = 0; c < colours; c++) {
    const col = BLOCK_COL + c * PALETTE_PITCH;
    block(col, ROW_PALETTE, c);
    const marked = picking && view.showMarker && view.marker === c;
    screen.put(col, ROW_KEYS, marked ? "[" + (c + 1) + "]" : " " + (c + 1) + " ", !picking);
    if (picking) screen.area("colour:" + c, col - 1, ROW_PALETTE, 5, 4);
  }

  if (view.paused) {
    screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
  } else {
    const text = say(run, view);
    screen.put(Math.floor((WIDE - text.length) / 2), ROW_SAYS, text, run.phase === "idle" || run.phase === "waiting");
  }
  if (!view.paused && waitingToStart()) {
    screen.button("start", 0, ROW_BUTTONS, run.phase === "over" ? "[again]" : "[start]");
    screen.line(ROW_BUTTONS, "", "space or enter", true);
  } else if (picking) {
    screen.button("undo", 0, ROW_BUTTONS, "[undo]", run.answer.length === 0);
    screen.line(ROW_BUTTONS, "", "left: undo   right, then space: choose", true);
  }
  screen.flush();
}

// Make a run that was in progress wait, and keep it. Used when the game is
// closed and when it is paused.
function putAway() {
  settle(run);
  save(SAVE_RUN, runToSave(run));
}

export const colourOrder = {
  id: "colour-order",
  title: "Colour Order",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    best = tidyBest(load(SAVE_BEST, 0));
    // A run that was put away comes back with a 3, 2, 1 countdown and then
    // a new row at the same level.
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

  // You left the desktop. The row is taken down, so the pause cannot be
  // used to study it.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    view.held = {};
    draw();
  },

  // You are back: a run counts down 3, 2, 1 and deals a new row.
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    view.lastTick = Date.now();
    if (run.phase === "waiting") countDown(run);
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  // A digit, or a colour's own letter, adds that colour. The left arrow
  // takes the last one back. With the arrows alone: right and down move a
  // marker along the palette, up moves it back, and Space adds the marked
  // colour. Space or Enter also starts a run.
  key(name) {
    if (!screen || view.paused || view.held[name]) return;
    view.held[name] = true;
    const letter = COLOURS.findIndex((c) => c.key === name);
    if (waitingToStart()) {
      if (name === "space" || name === "enter") act("start");
    } else if (run.phase === "answer") {
      if (name === "left") act("undo");
      else if (name === "right" || name === "down") { view.marker = view.showMarker ? (view.marker + 1) % run.colours : view.marker; view.showMarker = true; }
      else if (name === "up") { view.marker = view.showMarker ? (view.marker + run.colours - 1) % run.colours : view.marker; view.showMarker = true; }
      else if (name === "space" || name === "enter") {
        // The first press only shows where the marker is.
        if (view.showMarker) choose(view.marker);
        view.showMarker = true;
      }
      else if (name >= "1" && name <= "9" && name.length === 1) choose(Number(name) - 1);
      else if (letter >= 0) choose(letter);
    }
    draw();
  },
  keyUp(name) { if (view) delete view.held[name]; },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer, best }),
};
