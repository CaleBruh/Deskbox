// Path Recall: a memory game.
//
// A path is walked across a grid of dots, one step at a time, and then it
// is hidden. Walk the same path again from memory, with the arrow keys or
// by clicking the next dot. Each right walk makes the next path one step
// longer. Two misses in a row at one length end the run.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "pathRecallBest_v1";   // the longest path walked right
const SAVE_RUN = "pathRecallRun_v1";     // a run that was put away part-way

// ------------------------------------------------------------------ rules
const FIRST_STEPS = 4;      // the first path has 4 steps
const MOST_STEPS = 30;      // paths stop growing here
const MISSES = 2;           // this many misses in a row at one length end the run
// The grid of dots grows as the path does.
const SIZES = [
  { across: 5, down: 5 }, { across: 6, down: 5 }, { across: 7, down: 6 }, { across: 8, down: 6 }, { across: 9, down: 7 },
];
const LEAD_MS = 700;        // the start dot is shown alone for this long
const HOLD_MS = 900;        // the finished path stays up for this long
const RIGHT_MS = 1200;      // how long "right" shows
const WRONG_MS = 3000;      // how long the true path shows after a wrong step
const COUNTDOWN_MS = 3000;  // the 3, 2, 1 before a run carries on
const MOVES = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

// The grid for a path of so many steps: three lengths on each size.
const sizeAt = (steps) => SIZES[Math.max(0, Math.min(SIZES.length - 1, Math.floor((steps - FIRST_STEPS) / 3)))];
// How long each step of the path takes to appear. Longer paths are walked
// a little faster.
const stepMs = (steps) => Math.max(300, 520 - 8 * (steps - FIRST_STEPS));
// How long the whole showing takes.
const showMs = (steps) => LEAD_MS + steps * stepMs(steps) + HOLD_MS;

// The dot beside a dot in one direction, or -1 at the edge of the grid.
// Dots are numbered along the rows, from 0 at the top left.
function nextTo(cell, move, size) {
  const d = MOVES[move];
  if (!d) return -1;
  const x = (cell % size.across) + d[0], y = Math.floor(cell / size.across) + d[1];
  return x < 0 || y < 0 || x >= size.across || y >= size.down ? -1 : y * size.across + x;
}

// Which arrow leads from one dot to the dot beside it, or null.
function wayTo(from, to, size) {
  return Object.keys(MOVES).find((move) => nextTo(from, move, size) === to) || null;
}

// A path that winds back and forth along the rows. It is only used if
// wandering fails many times over, which in practice does not happen.
function snake(steps, size) {
  const path = [];
  for (let i = 0; i <= steps; i++) {
    const y = Math.floor(i / size.across), x = i % size.across;
    path.push(y * size.across + (y % 2 ? size.across - 1 - x : x));
  }
  return path;
}

// A new path: a list of dots, each beside the one before, none used twice.
// It wanders from a random dot. If it walks into a dead end it starts over.
function makePath(steps, size, rng) {
  const dots = size.across * size.down;
  for (let attempt = 0; attempt < 300; attempt++) {
    const path = [rng.int(dots)], used = new Set(path);
    while (path.length <= steps) {
      const here = path[path.length - 1];
      const open = Object.keys(MOVES).map((move) => nextTo(here, move, size)).filter((c) => c >= 0 && !used.has(c));
      if (!open.length) break;
      const next = rng.pick(open);
      path.push(next);
      used.add(next);
    }
    if (path.length === steps + 1) return path;
  }
  return snake(steps, size);
}

function newRun() {
  return {
    steps: FIRST_STEPS,  // how long the next path is
    misses: 0,           // misses in a row at this length
    longest: 0,          // the longest path walked right in this run
    phase: "idle",       // idle, show, answer, right, wrong, over, waiting, countdown
    clock: 0,            // the game's own time, in thousandths of a second
    size: SIZES[0], path: [], walked: 0, wrong: null, lost: false,
    shownAt: 0, until: 0,
  };
}

// Deal a new path of the run's length and start showing it.
function deal(run, rng) {
  run.size = sizeAt(run.steps);
  run.path = makePath(run.steps, run.size, rng);
  run.walked = 0;
  run.wrong = null;
  run.lost = false;
  run.phase = "show";
  run.shownAt = run.clock;
  run.until = run.clock + showMs(run.steps);
}

// How many steps of the path can be seen right now, while it is shown.
function shownSteps(run) {
  if (run.phase !== "show") return 0;
  const steps = run.path.length - 1;
  return Math.max(0, Math.min(steps, Math.floor((run.clock - run.shownAt - LEAD_MS) / stepMs(steps))));
}

// The player takes one step. Gives "ok", "right" (the whole path is
// walked), "wrong" or "ignored".
function walk(run, move) {
  if (run.phase !== "answer") return "ignored";
  const target = nextTo(run.path[run.walked], move, run.size);
  if (target < 0) return "ignored";      // off the edge of the grid: not a step
  const steps = run.path.length - 1;
  if (target === run.path[run.walked + 1]) {
    run.walked++;
    if (run.walked < steps) return "ok";
    run.longest = Math.max(run.longest, steps);
    run.steps = Math.min(MOST_STEPS, steps + 1);
    run.misses = 0;
    run.phase = "right";
    run.until = run.clock + RIGHT_MS;
    return "right";
  }
  run.wrong = target;
  run.misses++;
  run.lost = run.misses >= MISSES;
  run.phase = "wrong";
  run.until = run.clock + WRONG_MS;
  return "wrong";
}

// The player clicks a dot. Only a dot beside the one they are on is a step.
function walkTo(run, cell) {
  if (run.phase !== "answer") return "ignored";
  const move = wayTo(run.path[run.walked], cell, run.size);
  return move ? walk(run, move) : "ignored";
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
    deal(run, rng);      // the same length again, with a new path
    return "retry";
  }
  deal(run, rng);
  return "go";
}

// The game is being hidden or paused. A round is never left frozen with
// its path showing, because that would give extra time to look. The round
// is dropped instead and a new path of the same length is dealt later, at
// no cost. Gives "over" if the run had just been lost, else the new phase.
function settle(run) {
  if (run.phase === "wrong" && run.lost) { run.phase = "over"; return "over"; }
  if (["show", "answer", "right", "wrong", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.path = [];
    run.walked = 0;
    run.wrong = null;
  }
  return run.phase;
}

// What is worth keeping of a run, or null if there is no run to keep.
function runToSave(run) {
  if (run.phase !== "waiting") return null;
  return { steps: run.steps, misses: run.misses, longest: run.longest };
}
// A kept run, tidied and waiting to carry on. Null if it is no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object") return null;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!whole(saved.steps, FIRST_STEPS, MOST_STEPS) || !whole(saved.misses, 0, MISSES - 1)) return null;
  const run = newRun();
  run.steps = saved.steps;
  run.misses = saved.misses;
  run.longest = whole(saved.longest, 0, saved.steps) ? saved.longest : 0;
  run.phase = "waiting";
  return run;
}

// A saved best, made safe: a whole number from 0 to the longest path.
function tidyBest(saved) {
  const n = Number(saved);
  return typeof saved === "number" && Number.isFinite(n) && n >= FIRST_STEPS ? Math.min(MOST_STEPS, Math.floor(n)) : 0;
}

// ---- where things are drawn. This needs no screen, so it can be tested.
const WIDE = 50;
const FIELD_TOP = 2, FIELD_ROWS = 13;      // the dots are on rows 2 to 14

// How the dots are spaced: a small grid is spread out and a large one is
// packed closer, so each fills the width.
function layout(size) {
  const cellW = Math.floor(WIDE / size.across);
  const gap = size.down <= 5 ? 3 : 2;      // rows from one dot to the dot below
  return {
    cellW, gap,
    left: Math.floor((WIDE - cellW * size.across) / 2),
    top: FIELD_TOP + Math.floor((FIELD_ROWS - ((size.down - 1) * gap + 1)) / 2),
  };
}
// The column and row of one dot.
function spot(cell, size) {
  const L = layout(size);
  return { col: L.left + (cell % size.across) * L.cellW + Math.floor(L.cellW / 2), row: L.top + Math.floor(cell / size.across) * L.gap };
}

// What the message row says.
function say(run, extra) {
  const steps = run.path.length ? run.path.length - 1 : run.steps;
  const e = extra || {};
  if (run.phase === "idle") return "watch the path, then walk it again from memory";
  if (run.phase === "show") return "watch the path";
  if (run.phase === "answer") return run.walked === 0 ? "walk it from the @: arrow keys, or click a dot" : "step " + (run.walked + 1) + " of " + steps;
  if (run.phase === "right") return "right: " + steps + " steps walked" + (e.newBest ? ", a new best" : "");
  if (run.phase === "wrong") return "wrong step. here is the path. " + (run.lost ? "the run is over" : run.misses + " miss of " + MISSES);
  if (run.phase === "over") return run.longest ? "the run is over. longest path: " + run.longest + " steps" : "the run is over. no path walked this time";
  if (run.phase === "countdown") return "carrying on with " + run.steps + " steps in " + Math.max(1, Math.ceil((run.until - run.clock) / 1000));
  return "a path of " + run.steps + " steps is waiting";
}

export const rules = {
  FIRST_STEPS, MOST_STEPS, MISSES, SIZES, LEAD_MS, HOLD_MS, RIGHT_MS, WRONG_MS, COUNTDOWN_MS, MOVES, FIELD_TOP, FIELD_ROWS,
  sizeAt, stepMs, showMs, nextTo, wayTo, snake, makePath, newRun, deal, shownSteps, walk, walkTo, countDown, advance,
  settle, runToSave, runFromSave, tidyBest, layout, spot, say,
};

// ------------------------------------------------------------ the screen
const ROWS = 17;
const ROW_STATUS = 0, ROW_FACTS = 1, ROW_SAYS = 15, ROW_BUTTONS = 16;
const GOOD = "#9be27a", BAD = "#ff9a4d";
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
    held: {},          // keys that are down, so a held key counts once
  };
}

function begin() {
  run = newRun();
  view.newBest = false;
  deal(run, rng);
}

// One step by the player, from a key or a click.
function took(result) {
  if (result !== "right") return;
  view.newBest = run.longest > best;
  if (view.newBest) { best = run.longest; save(SAVE_BEST, best); }
}

const waitingToStart = () => run.phase === "idle" || run.phase === "over";

function act(name) {
  if (!name || view.paused) return;
  if (name === "start") { if (waitingToStart()) begin(); }
  else if (name.indexOf("cell:") === 0) {
    // A click on the dots starts the first run. After a run is lost it
    // does nothing, so a stray click cannot wipe the last line.
    if (run.phase === "idle") begin();
    else took(walkTo(run, Number(name.slice(5))));
  }
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  const ms = Math.max(0, Math.min(STALL_MS, now - view.lastTick));
  view.lastTick = now;
  if (advance(run, ms, rng) === "over") save(SAVE_RUN, null);
  draw();
}

function draw() {
  if (!screen) return;
  screen.clear();
  const dealt = run.path.length > 0;
  const size = dealt ? run.size : sizeAt(run.steps);
  const steps = dealt ? run.path.length - 1 : run.steps;
  const L = layout(size);
  screen.line(ROW_STATUS, "PATH RECALL", best ? "best " + best + " steps" : "no best yet");
  screen.line(ROW_FACTS, steps + " steps on " + size.across + " by " + size.down + " dots", "misses " + run.misses + " of " + MISSES, true);

  // Every dot, faint, and the cells around it that can be clicked.
  for (let cell = 0; cell < size.across * size.down; cell++) {
    const s = spot(cell, size);
    screen.put(s.col, s.row, ".", true);
    const top = Math.max(FIELD_TOP, s.row - Math.floor((L.gap - 1) / 2));
    const bottom = Math.min(FIELD_TOP + FIELD_ROWS - 1, top + L.gap - 1);
    screen.area("cell:" + cell, s.col - Math.floor(L.cellW / 2), top, L.cellW, bottom - top + 1);
  }
  const node = (cell, text, look) => { const s = spot(cell, size); screen.put(s.col, s.row, text, look); };
  // A line joining two dots that are side by side or one above the other.
  const link = (a, b, look) => {
    const p = spot(a, size), q = spot(b, size);
    if (p.row === q.row) screen.put(Math.min(p.col, q.col) + 1, p.row, "─".repeat(Math.abs(p.col - q.col) - 1), look);
    else for (let r = Math.min(p.row, q.row) + 1; r < Math.max(p.row, q.row); r++) screen.put(p.col, r, "│", look);
  };
  // The first "count" steps of the true path. The start is an S.
  const trail = (count, look, last) => {
    for (let i = 0; i < count; i++) link(run.path[i], run.path[i + 1], look);
    for (let i = 0; i <= count; i++) node(run.path[i], i === 0 ? "S" : i === count ? last : "o", look);
  };

  if (!view.paused && dealt) {
    if (run.phase === "show") {
      trail(shownSteps(run), false, "O");
    } else if (run.phase === "answer") {
      trail(run.walked, GOOD, "o");
      node(run.path[run.walked], "@");       // where you are now
    } else if (run.phase === "right") {
      trail(steps, GOOD, "@");
    } else if ((run.phase === "wrong" || run.phase === "over") && run.wrong !== null) {
      // After a wrong step, and still when that step ended the run:
      trail(steps, false, "E");              // the true path, start to end
      trail(run.walked, GOOD, "o");          // as far as you got
      link(run.path[run.walked], run.wrong, BAD);
      node(run.wrong, "x", BAD);             // the wrong step
    }
  }

  if (view.paused) {
    screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
  } else {
    const text = say(run, view);
    screen.put(Math.floor((WIDE - text.length) / 2), ROW_SAYS, text, run.phase === "idle" || run.phase === "waiting");
  }
  if (waitingToStart() && !view.paused) {
    screen.button("start", 0, ROW_BUTTONS, run.phase === "over" ? "[again]" : "[start]");
    screen.line(ROW_BUTTONS, "", "space or enter", true);
  }
  screen.flush();
}

// Make a run that was in progress wait, and keep it. Used when the game is
// closed and when it is paused.
function putAway() {
  settle(run);
  save(SAVE_RUN, runToSave(run));
}

export const pathRecall = {
  id: "path-recall",
  title: "Path Recall",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    best = tidyBest(load(SAVE_BEST, 0));
    // A run that was put away comes back with a 3, 2, 1 countdown and then
    // a new path of the same length.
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

  // You left the desktop. The path is taken down, so the pause cannot be
  // used to study it.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    view.held = {};
    draw();
  },

  // You are back: a run counts down 3, 2, 1 and deals a new path.
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    view.lastTick = Date.now();
    if (run.phase === "waiting") countDown(run);
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  // The arrow keys walk the path. Space or Enter starts a run.
  key(name) {
    if (!screen || view.paused || view.held[name]) return;
    view.held[name] = true;
    if (MOVES[name]) took(walk(run, name));
    else if (name === "space" || name === "enter") act("start");
    draw();
  },
  keyUp(name) { if (view) delete view.held[name]; },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer, best }),
};
