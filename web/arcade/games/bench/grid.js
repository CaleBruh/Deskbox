// Grid memory: a pattern of cells shows for a moment, then hides. Pick
// the same cells, in any order.
//
// The first pattern has 3 cells and each one you get right adds a cell. A
// wrong pick costs one of three lives and gives a new pattern of the same
// size. The score is the largest pattern you completed. There is no clock
// once the pattern has hidden.
const SIZE = 5;                 // the grid is 5 by 5
const CELLS = SIZE * SIZE;
const LIVES = 3;
const FIRST = 3;                // cells in the first pattern
const LARGEST = 20;
const RIGHT_MS = 700;           // how long a finished pattern stays up
const WRONG_MS = 1500;          // how long the answer shows after a wrong pick

// The pattern shows for longer as it gets bigger.
const showMs = (count) => 900 + count * 200;

function pattern(rng, count) {
  const all = [];
  for (let i = 0; i < CELLS; i++) all.push(i);
  return rng.shuffle(all).slice(0, count);
}
function deal(run, rng, now) {
  run.cells = pattern(rng, run.count);
  run.found = [];
  run.wrong = null;
  run.state = "show";
  run.until = now + showMs(run.count);
}
function newRun(rng, now) {
  const run = { count: FIRST, lives: LIVES, best: 0, at: 12, showMarker: false, cells: [], found: [], wrong: null, state: "show", until: 0, done: false, score: null };
  deal(run, rng, now);
  return run;
}

function tick(run, now, rng) {
  if (run.done || now < run.until) return;
  if (run.state === "show") run.state = "pick";
  else if (run.state === "right") { run.count = Math.min(LARGEST, run.count + 1); deal(run, rng, now); }
  else if (run.state === "wrong") {
    if (run.lives <= 0) { run.done = true; run.score = run.best > 0 ? run.best : null; }
    else deal(run, rng, now);
  }
}

// A cell was picked. Picks made while the pattern is showing are ignored.
function pick(run, cell, now) {
  if (run.done || run.state !== "pick" || run.found.indexOf(cell) >= 0) return;
  if (run.cells.indexOf(cell) >= 0) {
    run.found.push(cell);
    if (run.found.length === run.cells.length) { run.best = Math.max(run.best, run.count); run.state = "right"; run.until = now + RIGHT_MS; }
  } else {
    run.lives--;
    run.wrong = cell;
    run.state = "wrong";
    run.until = now + WRONG_MS;
  }
}

const CELL_W = 6, LEFT = 10;

export const grid = {
  id: "grid",
  title: "grid memory",
  label: "GRID MEMORY",
  how: ["a pattern of cells shows for a moment", "then hides.  pick the same cells, in any order", "", "each pattern you get right adds one cell", "a wrong pick costs one of three lives", "", "click the cells, or use the arrows and space"],
  tickMs: 50,
  timed: false,
  lowerIsBetter: false,
  format: (score) => score + " cells",
  rules: { SIZE, CELLS, LIVES, FIRST, LARGEST, showMs, pattern, deal, newRun, tick, pick },

  newRun,
  tick,
  key(run, name, now) {
    const col = run.at % SIZE, row = Math.floor(run.at / SIZE);
    if (name === "left" && col > 0) run.at--;
    else if (name === "right" && col < SIZE - 1) run.at++;
    else if (name === "up" && row > 0) run.at -= SIZE;
    else if (name === "down" && row < SIZE - 1) run.at += SIZE;
    else if (name === "space" || name === "enter") pick(run, run.at, now);
    if (["left", "right", "up", "down"].indexOf(name) >= 0) run.showMarker = true;
  },
  click(run, name, now) { if (name.startsWith("cell:")) pick(run, Number(name.slice(5)), now); },

  // Leaving the desktop takes the pattern down, so the pause cannot be
  // used to study it. Coming back gives a new pattern of the same size and
  // costs no life.
  pause(run) { run.state = "held"; run.cells = []; run.found = []; run.wrong = null; },
  resume(run, now, rng) { if (run.state === "held") deal(run, rng, now); },

  status: (run) => ["PATTERN", run.count + " cells    lives " + run.lives + " of " + LIVES],
  progress(run, now) {
    if (run.state === "show") return ((run.until - now) / showMs(run.count)) * 100; // time left to look
    return run.cells.length ? (run.found.length / run.cells.length) * 100 : 0;
  },
  message(run) {
    if (run.state === "show") return "remember the pattern";
    if (run.state === "pick") return "pick the " + run.cells.length + " cells";
    if (run.state === "right") return "right";
    if (run.state === "wrong") return run.lives > 0 ? "not that one.  here is where they were" : "not that one.  no lives left";
    return "";
  },
  summary: (run) => (run.best ? "largest pattern " + run.best + " cells" : "no pattern completed"),

  draw(screen, run, now, top) {
    const showAll = run.state === "show" || run.state === "wrong" || run.state === "right" || run.done;
    for (let i = 0; i < CELLS; i++) {
      const col = LEFT + (i % SIZE) * CELL_W, row = top + 1 + Math.floor(i / SIZE) * 2;
      const inPattern = run.cells.indexOf(i) >= 0;
      const lit = showAll ? inPattern : run.found.indexOf(i) >= 0;
      const marked = run.showMarker && run.at === i && !run.done;
      screen.put(col + 1, row, marked ? ">" : "[", !marked);
      screen.put(col + 4, row, marked ? "<" : "]", !marked);
      if (run.wrong === i) screen.put(col + 2, row, "xx");
      else if (lit) screen.put(col + 2, row, "##");
      screen.area("cell:" + i, col, row, CELL_W, 2);
    }
  },
};
