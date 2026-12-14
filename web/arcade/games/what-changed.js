// What Changed: a memory game for the eyes.
//
// A grid of symbols is shown for a few seconds, then hidden for a moment,
// then shown again with exactly one symbol changed. Pick the one that
// changed. Each right answer makes the next grid bigger, and once the grid
// is as big as it gets, the time to look gets shorter. Three misses end
// the run.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "whatChangedBest_v1";   // the most changes found in one run
const SAVE_RUN = "whatChangedRun_v1";     // a run that was put away part-way

// ------------------------------------------------------------------ rules

// What can be in a cell: capital letters, digits and a few shapes. Every
// one of them is exactly one cell wide. The letters I, O and Q are left
// out, because they are too easy to mix up with 1, 0 and each other.
const SYMBOLS = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789#@%&*+=?■●◆".split("");

// Symbols that look too much alike. A symbol is never changed into one
// from the same group, because spotting that would be a test of eyesight,
// not of memory.
const ALIKE = ["0D", "CG", "G6", "1J7", "S5", "Z2", "B8", "38", "B3", "689", "UV", "VW", "MN", "MW", "EF", "PR", "KX", "T7", "A4", "*+", "■●◆", "HN"];
const alike = (a, b) => a === b || ALIKE.some((group) => group.indexOf(a) >= 0 && group.indexOf(b) >= 0);

// The grid grows from 4 by 3 to 8 by 5, one size for each of the first
// seven levels.
const SIZES = [[4, 3], [5, 3], [5, 4], [6, 4], [7, 4], [7, 5], [8, 5]].map((s) => ({ across: s[0], down: s[1] }));
const LIVES = 3;
const HIDE_MS = 900;        // the blank moment between the two showings
const RIGHT_MS = 1500;      // how long a right answer is shown
const WRONG_MS = 3000;      // a miss is shown for longer
const COUNTDOWN_MS = 3000;  // the 3, 2, 1 before a run carries on
const MOST = 99999;         // the largest score that is kept

const sizeAt = (level) => SIZES[Math.max(1, Math.min(level, SIZES.length)) - 1];

// How long the first grid is shown. A bigger grid gets more time. After
// the grid stops growing, each level takes half a second off, down to
// three seconds.
function showMs(level) {
  const size = sizeAt(level), most = 2500 + 150 * size.across * size.down;
  return level <= SIZES.length ? most : Math.max(3000, most - 500 * (level - SIZES.length));
}

// Deal one round: the grid as first shown ("before"), the grid with one
// symbol changed ("after"), and which cell it is. No symbol is in the
// first grid twice.
function makeRound(level, rng) {
  const size = sizeAt(level), cells = size.across * size.down;
  const before = rng.shuffle(SYMBOLS).slice(0, cells);
  const changed = rng.int(cells), old = before[changed];
  // The new symbol is one that is not in the grid and does not look like
  // the old one. If there is none to spare, any that does not look like it.
  let spare = SYMBOLS.filter((s) => before.indexOf(s) < 0 && !alike(s, old));
  if (spare.length === 0) spare = SYMBOLS.filter((s) => !alike(s, old));
  const after = before.slice();
  after[changed] = rng.pick(spare);
  return { level, across: size.across, down: size.down, before, after, changed, showMs: showMs(level) };
}

// The cells that differ between the two grids of a round. There should be
// exactly one. This is all a player with perfect memory needs.
function differences(round) {
  const out = [];
  round.before.forEach((s, i) => { if (s !== round.after[i]) out.push(i); });
  return out;
}

function newRun() {
  return {
    found: 0,         // right answers so far; the level is one more
    lives: LIVES,
    phase: "idle",    // idle, show, hide, find, told, over, waiting, countdown
    round: null,
    since: 0, until: 0,
    last: null,       // the answer just given: { picked, right }
  };
}

const levelOf = (run) => run.found + 1;

// Put up a new grid for the run's level.
function deal(run, now, rng) {
  run.round = makeRound(levelOf(run), rng);
  run.last = null;
  run.phase = "show";
  run.since = now;
  run.until = now + run.round.showMs;
}

// Start a run.
function begin(run, now, rng) {
  run.found = 0;
  run.lives = LIVES;
  deal(run, now, rng);
}

// The player picks a cell. Gives "right", "wrong" or "ignored".
function choose(run, cell, now) {
  if (run.phase !== "find" || !run.round || !Number.isInteger(cell) || cell < 0 || cell >= run.round.after.length) return "ignored";
  const right = cell === run.round.changed;
  run.last = { picked: cell, right };
  if (right) run.found = Math.min(MOST, run.found + 1);
  else run.lives--;
  run.phase = "told";
  run.until = now + (right ? RIGHT_MS : WRONG_MS);
  return right ? "right" : "wrong";
}

// Move on when a wait is over. Gives "hide", "find", "next", "over", "go"
// (the countdown ended), or null if nothing changed.
function advance(run, now, rng) {
  if (now < run.until) return null;
  if (run.phase === "show") { run.phase = "hide"; run.until = now + HIDE_MS; return "hide"; }
  if (run.phase === "hide") { run.phase = "find"; return "find"; }
  if (run.phase === "told") {
    if (run.lives <= 0) { run.phase = "over"; return "over"; }
    deal(run, now, rng);
    return "next";
  }
  if (run.phase === "countdown") { deal(run, now, rng); return "go"; }
  return null;
}

// The game is being paused or closed. A grid is never left on screen to be
// studied, and a round that was broken off is never shown again or counted
// as a miss: it is dropped, and a new grid is dealt later. An answer that
// was already given still counts. Gives the new phase.
function settle(run) {
  if (run.phase === "told" && run.lives <= 0) { run.phase = "over"; return "over"; }
  if (["show", "hide", "find", "told", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.round = null;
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
  return { found: run.found, lives: run.lives };
}
// A kept run, checked, waiting to carry on. Null if it is no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object") return null;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!whole(saved.found, 0, MOST) || !whole(saved.lives, 1, LIVES)) return null;
  const run = newRun();
  run.found = saved.found;
  run.lives = saved.lives;
  run.phase = "waiting";
  return run;
}

function tidyBest(saved) {
  return Number.isInteger(saved) && saved > 0 ? Math.min(saved, MOST) : 0;
}

// The one line that says what is going on.
function say(run, now, newBest) {
  const round = run.round;
  if (run.phase === "idle") return "one symbol will change. find which one";
  if (run.phase === "show") return "look: remember these " + round.before.length + " symbols";
  if (run.phase === "hide") return "one of them is changing";
  if (run.phase === "find") return "which one changed? click it, or arrows and space";
  if (run.phase === "told") {
    const what = "the " + round.before[round.changed] + " became " + round.after[round.changed];
    if (run.last.right) return "right: " + what;
    return "no: " + what + (run.lives <= 0 ? ". no lives left" : ", where it is marked");
  }
  if (run.phase === "over") return "the run is over: you found " + run.found + (newBest ? ", a new best" : "");
  if (run.phase === "countdown") return "a new grid at level " + levelOf(run) + " in " + Math.max(1, Math.ceil((run.until - now) / 1000));
  if (run.phase === "waiting") return "level " + levelOf(run) + " is waiting";
  return "";
}

export const rules = {
  SYMBOLS, ALIKE, SIZES, LIVES, HIDE_MS, RIGHT_MS, WRONG_MS, COUNTDOWN_MS, MOST,
  alike, sizeAt, showMs, makeRound, differences, newRun, levelOf, deal, begin, choose, advance, settle, carryOn,
  runToSave, runFromSave, tidyBest, say,
};

// ------------------------------------------------------------ the screen

const ROWS = 16;
const ROW_METER = 2;
const ROW_GRID = 3;             // the grid uses rows 3 to 12
const ROW_SAYS = 14, ROW_HELP = 15;
const CELL_W = 5, CELL_H = 2;   // a cell is 5 wide and 2 tall: easy to click
const GREEN = "#9be27a", RED = "#ff6470";
const TICK_MS = 50;

let screen = null, timer = null, rng = null;
let run = null, view = null;
let best = 0;

function freshView() {
  // "x" and "y" are where the marker is; it shows once an arrow key or
  // Space has been used.
  return { paused: false, newBest: false, held: {}, x: 0, y: 0, marker: false };
}

const inRun = () => run.phase !== "idle" && run.phase !== "over";

// Where cell number i of the round's grid is drawn. The grid sits in the
// middle of its ten rows.
function cellSpot(round, i) {
  const left = Math.floor((50 - round.across * CELL_W) / 2), top = ROW_GRID + (SIZES[SIZES.length - 1].down - round.down);
  return { col: left + (i % round.across) * CELL_W, row: top + Math.floor(i / round.across) * CELL_H };
}

// Keep the marker inside the grid, whatever size the grid is now.
function markerCell() {
  const round = run.round;
  view.x = Math.max(0, Math.min(round.across - 1, view.x));
  view.y = Math.max(0, Math.min(round.down - 1, view.y));
  return view.y * round.across + view.x;
}

function pick(cell, now) {
  const result = choose(run, cell, now);
  if (result === "right" && run.found > best) { best = run.found; view.newBest = true; save(SAVE_BEST, best); }
  if (result === "wrong" && run.lives <= 0) save(SAVE_RUN, null);
}

// A named thing was clicked, or its key was pressed.
function act(name, now) {
  if (view.paused || !name) return;
  if (name.indexOf("cell:") === 0) pick(Number(name.slice(5)), now);
  else if (name === "start" && !inRun()) {
    view.newBest = false;
    run = newRun();
    begin(run, now, rng);
  }
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  advance(run, now, rng);
  draw(now);
}

const centre = (text) => Math.floor((50 - text.length) / 2);

function draw(now) {
  if (!screen) return;
  screen.clear();
  const round = view.paused ? null : run.round;
  screen.line(0, "WHAT CHANGED", "found " + run.found + "   best " + best);
  const lives = "*".repeat(Math.max(0, run.lives)) + "-".repeat(LIVES - Math.max(0, run.lives));
  const level = round ? round.level : levelOf(run), size = round || sizeAt(level);
  screen.line(1, "lives " + lives, "level " + level + "   " + size.across + " by " + size.down, true);
  screen.put(6, 1, lives);

  // The thin meter: the time left to look at the first grid.
  screen.meter(ROW_METER, round && run.phase === "show" ? Math.max(0, Math.min(100, ((run.until - now) / round.showMs) * 100)) : 0);

  // The grid: the first one while looking, nothing while it is hidden,
  // the changed one after that. Once an answer is given (and after the
  // last one, when the run is over) the changed cell is marked.
  if (round && run.phase !== "hide" && run.phase !== "countdown") {
    const symbols = run.phase === "show" ? round.before : round.after;
    const marked = run.phase === "find" && view.marker ? markerCell() : -1;
    const told = (run.phase === "told" || run.phase === "over") && !!run.last;
    symbols.forEach((s, i) => {
      const spot = cellSpot(round, i);
      if (told && i === round.changed) {
        // The cell that changed: pointed at from both sides, with the old
        // symbol written under it.
        const colour = run.last.right ? GREEN : RED;
        screen.put(spot.col + 1, spot.row, ">" + s + "<", colour);
        screen.put(spot.col, spot.row + 1, "was " + round.before[i], colour);
      } else if (told && i === run.last.picked) {
        screen.put(spot.col + 1, spot.row, "[" + s + "]");      // the wrong one you picked
      } else if (i === marked) {
        screen.put(spot.col + 1, spot.row, "[" + s + "]");
      } else {
        screen.put(spot.col + 2, spot.row, s, told);
      }
      if (run.phase === "find") screen.area("cell:" + i, spot.col, spot.row, CELL_W, CELL_H);
    });
  }

  if (view.paused) {
    screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
    if (run.phase === "waiting") screen.put(6, ROW_HELP, "the grid was put away. a new one will come", true);
  } else {
    const says = say(run, now, view.newBest);
    let look = run.phase === "idle" || run.phase === "waiting" || run.phase === "hide";
    if (run.phase === "told") look = run.last.right ? GREEN : RED;
    screen.put(centre(says), ROW_SAYS, says, look);
    if (!inRun()) {
      const word = run.phase === "idle" ? "[start]" : "[again]";
      screen.button("start", 14, ROW_HELP, word);
      screen.put(23, ROW_HELP, "space or enter", true);
    }
  }
  screen.flush();
}

// Make a run that was in progress wait, and keep it. Used when the game is
// closed and when it is paused.
function putAway() {
  settle(run);
  save(SAVE_RUN, runToSave(run));
}

export const whatChanged = {
  id: "what-changed",
  title: "What Changed",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView();
    best = tidyBest(load(SAVE_BEST, 0));
    // A run that was put away comes back with a 3, 2, 1 countdown and then
    // a new grid at the level it had reached.
    const kept = runFromSave(load(SAVE_RUN, null));
    if (kept) { run = kept; carryOn(run, now); }
    else run = newRun();
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const t = Date.now();
      if (name && name.indexOf("cell:") === 0) view.marker = false;      // the mouse takes over from the marker
      act(name, t);
      draw(t);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (run && screen) putAway();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The grid is put away, so the pause cannot be
  // used to study it, and it is never shown a second time.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    view.held = {};
    draw(Date.now());
  },

  // You are back: a run counts down 3, 2, 1 and shows a new grid.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    carryOn(run, now);
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // The arrow keys move a marker over the changed grid and Space (or
  // Enter) picks the cell it is on. Space or Enter starts a run. A key that
  // is held down counts once.
  key(name) {
    if (!screen || view.paused) return;
    if (view.held[name]) return;
    view.held[name] = true;
    const now = Date.now();
    const arrow = ["left", "right", "up", "down"].indexOf(name) >= 0;
    if (!inRun()) {
      if (name === "space" || name === "enter") act("start", now);
    } else if (run.phase === "find" && (arrow || name === "space" || name === "enter")) {
      if (!view.marker) {
        // The first press only shows the marker, in the middle of the
        // grid, so nothing is picked by surprise.
        view.marker = true;
        view.x = Math.floor((run.round.across - 1) / 2);
        view.y = Math.floor((run.round.down - 1) / 2);
      } else if (name === "space" || name === "enter") act("cell:" + markerCell(), now);
      else {
        view.x += name === "left" ? -1 : name === "right" ? 1 : 0;
        view.y += name === "up" ? -1 : name === "down" ? 1 : 0;
        markerCell();
      }
    }
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer, best }),
};
