// Small Number Grid: a logic puzzle made of text.
//
// A 6 by 6 grid is split into six boxes, each 2 rows by 3 columns. Fill it
// so that every row, every column and every box holds the digits 1 to 6
// once each. Some digits are given at the start and cannot change.
//
// Every puzzle is made here by this file, and each one has exactly one
// answer: the solver below proves that at the moment the puzzle is made.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded, dayStamp } from "../random.js";

const SAVE_STATE = "smallNumberGridState_v1";   // the puzzles in progress and the counts

// ------------------------------------------------------------------ rules
const N = 6;                    // cells along one side, and the highest digit
const BOX_H = 2, BOX_W = 3;     // a box is 2 rows by 3 columns
const CELLS = N * N;
const LEVELS = ["easy", "medium", "hard"];
const MODES = ["easy", "medium", "hard", "daily"];
const MOST = 9999;              // the counts stop here, so they always fit the screen

// Cells are numbered along each row, starting at 0 in the top left.
const rowOf = (i) => Math.floor(i / N);
const colOf = (i) => i % N;
const boxOf = (i) => Math.floor(rowOf(i) / BOX_H) * (N / BOX_W) + Math.floor(colOf(i) / BOX_W);

// The 18 "lines" that must each hold 1 to 6 once: six rows, six columns
// and six boxes. Each is a list of six cells.
const LINES = [];
for (let k = 0; k < N; k++) {
  const row = [], col = [], box = [];
  for (let i = 0; i < CELLS; i++) {
    if (rowOf(i) === k) row.push(i);
    if (colOf(i) === k) col.push(i);
    if (boxOf(i) === k) box.push(i);
  }
  LINES.push(row, col, box);
}
// For each cell, the other cells that may not hold the same digit.
const PEERS = [];
for (let i = 0; i < CELLS; i++) {
  const list = [];
  for (let j = 0; j < CELLS; j++) {
    if (j !== i && (rowOf(j) === rowOf(i) || colOf(j) === colOf(i) || boxOf(j) === boxOf(i))) list.push(j);
  }
  PEERS.push(list);
}

// A grid is a list of 36 numbers: 0 for an empty cell, or a digit 1 to 6.
//
// Which digits could still go in each cell. The answer for one cell is a
// number used as a row of switches: switch 3 is on if a 3 could go there.
// (Switch d is the number 1 << d.) A filled cell has no switches on.
const EVERY = (1 << (N + 1)) - 2;       // switches 1 to 6 all on
function choices(grid) {
  const out = new Array(CELLS).fill(0);
  for (let i = 0; i < CELLS; i++) {
    if (grid[i]) continue;
    let mask = EVERY;
    for (const j of PEERS[i]) if (grid[j]) mask &= ~(1 << grid[j]);
    out[i] = mask;
  }
  return out;
}
// If exactly one switch is on, which digit it is. Otherwise 0.
function onlyDigit(mask) {
  for (let d = 1; d <= N; d++) if (mask === (1 << d)) return d;
  return 0;
}
const countDigits = (mask) => { let n = 0; for (let d = 1; d <= N; d++) if (mask & (1 << d)) n++; return n; };

// The filled cells whose digit is also somewhere else in the same row,
// column or box.
function clashes(grid) {
  const out = [];
  for (let i = 0; i < CELLS; i++) {
    if (grid[i] && PEERS[i].some((j) => grid[j] === grid[i])) out.push(i);
  }
  return out;
}

// Fill in everything that can be worked out with no guessing, the way a
// person would. It changes the grid and gives back:
//   "done"  every cell is filled,
//   "dead"  the grid cannot be finished at all,
//   "stuck" nothing more can be found without a guess.
//
// Each time round it first looks for the easy kind of step: a digit that
// has only one place left in some row, column or box. Only when there is
// none does it look for the harder kind: a cell where only one digit fits.
// "work" counts the rounds, and how many of them needed the harder kind.
function settle(grid, work) {
  for (;;) {
    const can = choices(grid);
    let empty = 0;
    for (let i = 0; i < CELLS; i++) {
      if (grid[i]) continue;
      empty++;
      if (!can[i]) return "dead";                  // a cell nothing fits in
    }
    if (!empty) return "done";

    const found = [];                              // pairs of [cell, digit]
    for (const line of LINES) {
      for (let d = 1; d <= N; d++) {
        let places = 0, place = -1, has = false;
        for (const i of line) {
          if (grid[i] === d) { has = true; break; }
          if (can[i] & (1 << d)) { places++; place = i; }
        }
        if (has) continue;
        if (!places) return "dead";                // a digit with nowhere to go
        if (places === 1) found.push([place, d]);
      }
    }
    let harder = false;
    if (!found.length) {
      harder = true;
      for (let i = 0; i < CELLS; i++) {
        const d = grid[i] ? 0 : onlyDigit(can[i]);
        if (d) found.push([i, d]);
      }
    }
    if (!found.length) return "stuck";

    for (const [i, d] of found) {
      if (grid[i] === d) continue;                 // found twice, by a row and by a box
      if (grid[i]) return "dead";
      // Check again: an earlier step in this round may have used the digit.
      if (PEERS[i].some((j) => grid[j] === d)) return "dead";
      grid[i] = d;
    }
    work.rounds++;
    if (harder) work.harder++;
  }
}

// Carry on from a grid, counting answers, and stop as soon as there are
// two. When nothing more can be worked out it guesses: it takes the empty
// cell with the fewest digits that fit, and tries each in turn.
function search(grid, out, work) {
  const how = settle(grid, work);
  if (how === "dead") return;
  if (how === "done") {
    out.count++;
    if (!out.answer) out.answer = grid.slice();
    return;
  }
  work.guesses++;
  const can = choices(grid);
  let cell = -1, fewest = N + 1;
  for (let i = 0; i < CELLS; i++) {
    if (grid[i]) continue;
    const n = countDigits(can[i]);
    if (n < fewest) { fewest = n; cell = i; }
  }
  for (let d = 1; d <= N; d++) {
    if (!(can[cell] & (1 << d))) continue;
    const copy = grid.slice();
    copy[cell] = d;
    search(copy, out, work);
    if (out.count >= 2) return;
  }
}

// The solver. Give it the digits that are known. It gives back:
//   count    0 if there is no answer, 1 if there is exactly one, 2 if
//            there are two or more (it does not count past two),
//   answer   the full grid (the first one found), or null,
//   rounds, harder, guesses   how hard it had to work (see settle).
function solve(givens) {
  const work = { rounds: 0, harder: 0, guesses: 0 };
  const out = { count: 0, answer: null };
  const fine = Array.isArray(givens) && givens.length === CELLS && givens.every((d) => Number.isInteger(d) && d >= 0 && d <= N);
  if (fine && !clashes(givens).length) search(givens.slice(), out, work);
  return { count: out.count, answer: out.answer, rounds: work.rounds, harder: work.harder, guesses: work.guesses };
}

// A full, correct grid chosen at random: fill the cells one by one with
// the digits in a mixed-up order, going back whenever a cell has nothing
// left that fits.
function fullGrid(rng) {
  const grid = new Array(CELLS).fill(0);
  const fill = (i) => {
    if (i === CELLS) return true;
    for (const d of rng.shuffle([1, 2, 3, 4, 5, 6])) {
      if (PEERS[i].some((j) => grid[j] === d)) continue;
      grid[i] = d;
      if (fill(i + 1)) return true;
    }
    grid[i] = 0;
    return false;
  };
  fill(0);
  return grid;
}

// What each level asks for. The solver says how hard it had to work:
// "rounds" is how many times it had to go round the grid, each round
// using what the round before found out. Few rounds means there is always
// plenty to find; many rounds means one long chain of steps. "guesses" is
// how often plain steps ran out and it had to try a digit and see.
//   given    stop taking digits away once this few are left.
//   allow    a digit is only taken away if the puzzle left passes this.
//   enough   is the finished puzzle right for the level?
//   score    for choosing the nearest when none is right: higher is nearer.
const SHAPES = {
  // Easy: 18 digits given, no guessing, at most 3 rounds.
  easy: {
    given: 18, allow: (w) => w.guesses === 0,
    enough: (w, given) => given <= 18 && w.guesses === 0 && w.rounds <= 3,
    score: (w, given) => -w.rounds - given,
  },
  // Medium: 13 given, no guessing, at least 4 rounds.
  medium: {
    given: 13, allow: (w) => w.guesses === 0,
    enough: (w, given) => given <= 14 && w.guesses === 0 && w.rounds >= 4,
    score: (w, given) => w.rounds - given,
  },
  // Hard: 10 given, and the solver must guess or go round 7 times or more.
  hard: {
    given: 10, allow: () => true,
    enough: (w, given) => given <= 11 && (w.guesses >= 1 || w.rounds >= 7),
    score: (w, given) => w.rounds + 3 * w.guesses - 4 * given,
  },
};
const TRIES = 40;      // how many full grids to try before settling for the nearest

// Take digits away from a full grid, in a random order, for as long as the
// puzzle still has exactly one answer and is not too hard for the level.
function dig(answer, level, rng) {
  const shape = SHAPES[level];
  const givens = answer.slice();
  let given = CELLS, proof = solve(givens);
  for (const i of rng.shuffle(givens.map((d, k) => k))) {
    if (given <= shape.given) break;
    const was = givens[i];
    givens[i] = 0;
    const s = solve(givens);
    if (s.count === 1 && shape.allow(s)) { given--; proof = s; }
    else givens[i] = was;
  }
  return { level, givens, given, answer: proof.answer, work: { rounds: proof.rounds, harder: proof.harder, guesses: proof.guesses } };
}

// Make a puzzle for a level. It keeps trying new grids until one is right
// for the level. If none is after many tries it gives the nearest it
// found, which may be a little easier but still has exactly one answer.
function makePuzzle(level, rng) {
  const name = SHAPES[level] ? level : "easy";
  const shape = SHAPES[name];
  let best = null;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const made = dig(fullGrid(rng), name, rng);
    made.exact = shape.enough(made.work, made.given);
    if (made.exact) return made;
    made.score = shape.score(made.work, made.given);
    if (!best || made.score > best.score) best = made;
  }
  return best;
}

// A puzzle being played. "givens" are the fixed digits and "cells" are the
// player's own (0 where there is none).
function newPuzzle(mode, day, made) {
  return {
    mode, day, level: made.level, givens: made.givens.slice(), cells: new Array(CELLS).fill(0),
    ms: 0, since: null, started: false, done: false, work: made.work,
  };
}
const levelPuzzle = (level, rng) => newPuzzle(level, "", makePuzzle(level, rng));
// Today's puzzle is made from the date, so it is the same all day.
const dailyPuzzle = (day) => newPuzzle("daily", day, makePuzzle("medium", seeded("small-number-grid:" + day)));

// The whole grid as it stands: the given digits and the player's together.
const whole = (p) => p.givens.map((g, i) => g || p.cells[i]);
const emptyCount = (p) => whole(p).filter((d) => !d).length;
const isSolved = (grid) => grid.every(Boolean) && clashes(grid).length === 0;

// The player's move: put digit d in cell i, or 0 to clear it. Gives true
// if the grid changed. A given digit cannot be changed, and nothing can
// once the puzzle is solved.
function setCell(p, i, d) {
  if (p.done || !Number.isInteger(i) || i < 0 || i >= CELLS) return false;
  if (!Number.isInteger(d) || d < 0 || d > N) return false;
  if (p.givens[i] || p.cells[i] === d) return false;
  p.cells[i] = d;
  p.started = true;
  p.done = isSolved(whole(p));
  return true;
}

// The player's cells that clash with another cell. This is what the check
// button marks. Given digits are never marked: they are always right.
const wrongCells = (p) => clashes(whole(p)).filter((i) => !p.givens[i]);

// How long the puzzle has been worked on, not counting time away.
function elapsed(p, now) {
  return p.ms + (p.since === null ? 0 : Math.max(0, now - p.since));
}
function timeText(ms) {
  const s = Math.min(999 * 60 + 59, Math.floor(Math.max(0, ms) / 1000));
  return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
}

// ---- saving

function toSave(p, now) {
  if (!p) return null;
  return { mode: p.mode, day: p.day, level: p.level, givens: p.givens.join(""), cells: p.cells.join(""), ms: Math.floor(elapsed(p, now)), started: p.started };
}
// A saved puzzle, checked all over. Null if it is damaged, is not the kind
// asked for, or does not have exactly one answer.
function fromSave(s, mode) {
  if (!s || typeof s !== "object" || s.mode !== mode || MODES.indexOf(mode) < 0) return null;
  const digits = new RegExp("^[0-" + N + "]{" + CELLS + "}$");
  if (typeof s.givens !== "string" || !digits.test(s.givens)) return null;
  if (typeof s.cells !== "string" || !digits.test(s.cells)) return null;
  if (mode === "daily" ? (typeof s.day !== "string" || s.level !== "medium") : s.level !== mode) return null;
  const givens = s.givens.split("").map(Number), cells = s.cells.split("").map(Number);
  if (givens.some((g, i) => g && cells[i])) return null;       // a digit written over a given one
  const proof = solve(givens);
  if (proof.count !== 1) return null;
  const p = newPuzzle(mode, mode === "daily" ? s.day : "", { level: s.level, givens, work: { rounds: proof.rounds, harder: proof.harder, guesses: proof.guesses } });
  p.cells = cells;
  const ms = Number(s.ms);
  p.ms = Number.isFinite(ms) && ms > 0 ? Math.min(Math.floor(ms), 1000 * 60 * 60 * 24) : 0;
  p.started = s.started === true || cells.some(Boolean) || p.ms > 0;
  p.done = isSolved(whole(p));
  return p;
}

function tidyCounts(saved) {
  const out = {};
  MODES.forEach((m) => {
    const n = saved && typeof saved === "object" ? Math.floor(Number(saved[m])) : 0;
    out[m] = Number.isFinite(n) && n > 0 ? Math.min(n, MOST) : 0;
  });
  return out;
}

// Everything that is saved, made safe to use. "day" is today's date:
// yesterday's daily puzzle is not kept.
function readState(saved, day) {
  const s = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const slots = s.slots && typeof s.slots === "object" ? s.slots : {};
  const state = { on: MODES.indexOf(s.on) >= 0 ? s.on : "easy", slots: {}, solved: tidyCounts(s.solved) };
  MODES.forEach((m) => { state.slots[m] = fromSave(slots[m], m); });
  if (state.slots.daily && state.slots.daily.day !== day) state.slots.daily = null;
  return state;
}
function writeState(state, now) {
  const slots = {};
  MODES.forEach((m) => { slots[m] = toSave(state.slots[m], now); });
  return { on: state.on, slots, solved: state.solved };
}

export const rules = {
  N, CELLS, LEVELS, MODES, MOST, LINES, PEERS, SHAPES, rowOf, colOf, boxOf,
  choices, clashes, solve, fullGrid, dig, makePuzzle, newPuzzle, levelPuzzle, dailyPuzzle,
  whole, emptyCount, isSolved, setCell, wrongCells, elapsed, timeText,
  toSave, fromSave, tidyCounts, readState, writeState,
};

// ------------------------------------------------------------ the screen
const ROWS = 18;
const ROW_INFO = 1;
const ROW_GRID = 3;            // the grid: rows 3 to 13, every other row
const ROW_SAYS = 15, ROW_BUTTONS = 17;
const CELL_W = 4;
const LEFT = 13;               // the grid is 23 characters wide, in the middle
const TICK_MS = 250;           // how often the clock is looked at
const OWN = "rgba(255,255,255,.7)";   // the player's own digits: a little plainer
const WRONG = "#ff6470", SOLVED = "#ffd84d";
const BUTTONS = [
  { name: "check", col: 1 }, { name: "easy", col: 10 }, { name: "medium", col: 18 },
  { name: "hard", col: 28 }, { name: "daily", col: 36 }, { name: "new", col: 45 },
];

let screen = null, timer = null, rng = null;
let state = null;        // { on, slots, solved }: see readState
let view = null;

const today = () => dayStamp(new Date(Date.now()));
const current = () => state.slots[state.on];
const keep = (now) => save(SAVE_STATE, writeState(state, now));

// The clock of a puzzle runs only while that puzzle is on screen, has been
// started, is not solved, and the game is not paused.
function clockOff(p, now) {
  if (p && p.since !== null) { p.ms = elapsed(p, now); p.since = null; }
}
function clockOn(p, now) {
  if (p && p.since === null && p.started && !p.done) p.since = now;
}

// Make sure there is a puzzle to show for the kind that is chosen.
function ready(now) {
  if (state.on === "daily") {
    if (!state.slots.daily || state.slots.daily.day !== today()) {
      if (state.slots.daily) view.says = "a new day, a new daily puzzle";
      state.slots.daily = dailyPuzzle(today());
    }
  } else if (!state.slots[state.on]) {
    state.slots[state.on] = levelPuzzle(state.on, rng);
  }
  clockOn(current(), now);
}

// Change to another kind of puzzle. Each kind keeps its own puzzle, so
// nothing is lost by looking at another.
function switchTo(mode, now) {
  if (mode === state.on) return;
  clockOff(current(), now);
  state.on = mode;
  view.marks = [];
  view.says = "";
  ready(now);
}

// Put a digit in the cell the cursor is on (0 clears it).
function place(d, now) {
  const p = current();
  if (p.done) return;
  if (p.givens[view.at]) { view.says = "that digit is given and cannot change"; return; }
  if (!setCell(p, view.at, d)) return;
  view.marks = [];
  view.says = "";
  if (p.done) {
    clockOff(p, now);
    state.solved[state.on] = Math.min(MOST, state.solved[state.on] + 1);
  } else {
    clockOn(p, now);          // the clock starts with the first digit
  }
}

function act(name, now) {
  if (!name || view.paused) return;
  const p = current();
  const asked = view.confirm;
  view.confirm = false;
  if (name.indexOf("cell:") === 0) {
    view.at = Number(name.slice(5));
  } else if (name === "check") {
    if (p.done) return;
    view.marks = wrongCells(p);
    view.says = view.marks.length ? view.marks.length + (view.marks.length === 1 ? " cell clashes" : " cells clash") : "no clashes so far";
  } else if (name === "new") {
    if (state.on === "daily") { view.says = p.done ? "done for today. a new one comes tomorrow" : "today's puzzle is the same all day"; return; }
    // A puzzle you have begun is not thrown away by one stray press.
    if (p.started && !p.done && !asked) { view.confirm = true; view.says = "press new again to leave this puzzle"; return; }
    state.slots[state.on] = levelPuzzle(state.on, rng);
    view.marks = [];
    view.says = "";
  } else if (MODES.indexOf(name) >= 0) {
    switchTo(name, now);
  } else return;
  keep(now);
}

// The clock is the only thing that changes by itself, so the screen is
// only drawn again when the second shown has changed.
function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (timeText(elapsed(current(), now)) !== view.shown) draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const p = current();
  const grid = whole(p);
  view.shown = timeText(elapsed(p, now));
  screen.line(0, "SMALL NUMBER GRID", (p.mode === "daily" ? "daily " + p.day : p.level) + "   time " + view.shown);
  const c = state.solved;
  screen.line(ROW_INFO, "to fill " + emptyCount(p),
    p.mode === "daily" ? "daily puzzles solved: " + c.daily : "solved: easy " + c.easy + " medium " + c.medium + " hard " + c.hard, true);

  // The faint lines between the boxes.
  const mid = LEFT + BOX_W * CELL_W - 1;
  for (let r = 0; r < 2 * N - 1; r++) screen.put(mid, ROW_GRID + r, "│", true);
  for (let b = 1; b < N / BOX_H; b++) {
    const row = ROW_GRID + b * BOX_H * 2 - 1;
    screen.put(LEFT, row, "─".repeat(N * CELL_W - 1), true);
    screen.put(mid, row, "┼", true);
  }

  // The digits. Given ones are bright, your own are plainer, and an empty
  // cell is a faint dot. A marked cell has "!" after it as well as a colour.
  for (let i = 0; i < CELLS; i++) {
    const col = LEFT + colOf(i) * CELL_W, row = ROW_GRID + rowOf(i) * 2;
    const marked = view.marks.indexOf(i) >= 0;
    const look = p.done ? SOLVED : marked ? WRONG : p.givens[i] ? false : grid[i] ? OWN : true;
    screen.put(col + 1, row, grid[i] ? String(grid[i]) : ".", look);
    if (marked) screen.put(col + 2, row, "!", WRONG);
    if (i === view.at && !p.done) {
      screen.put(col, row, "[");
      if (!marked) screen.put(col + 2, row, "]");
    }
    screen.area("cell:" + i, col, row, CELL_W, 2);
  }

  let says = view.says, faint = true;
  if (view.paused) says = "paused until you are back on the desktop";
  else if (p.done) {
    says = "solved in " + timeText(p.ms) + (p.mode === "daily" ? ". a new one comes tomorrow" : ". space for a new puzzle");
    faint = false;
  } else if (!says && !p.started) says = "fill each row, column and box with 1 to 6";
  screen.put(0, ROW_SAYS, says, faint && !view.confirm && view.marks.length === 0);

  // The buttons. The kind of puzzle on screen is in brackets.
  BUTTONS.forEach((b) => {
    const kind = MODES.indexOf(b.name) >= 0, on = b.name === state.on;
    screen.put(b.col, ROW_BUTTONS, b.name, kind ? !on : (b.name === "check" && p.done));
    if (on) { screen.put(b.col - 1, ROW_BUTTONS, "["); screen.put(b.col + b.name.length, ROW_BUTTONS, "]"); }
    screen.area(b.name, b.col - 1, ROW_BUTTONS, b.name.length + 2);
  });
  screen.flush();
}

export const smallNumberGrid = {
  id: "small-number-grid",
  title: "Small Number Grid",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = { at: 0, says: "", marks: [], confirm: false, paused: false, shown: "" };
    state = readState(load(SAVE_STATE, null), today());
    // A level puzzle that was already solved makes way for a new one.
    LEVELS.forEach((m) => { if (state.slots[m] && state.slots[m].done) state.slots[m] = null; });
    ready(now);
    keep(now);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const t = Date.now(); act(name, t); draw(t); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (state) {
      const now = Date.now();
      clockOff(current(), now);
      keep(now);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the clock stops and the puzzle is saved.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    clockOff(current(), now);
    keep(now);
    view.paused = true;
    draw(now);
  },

  // You are back: the clock carries on from where it stopped.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    ready(now);
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // The arrow keys move the cursor. 1 to 6 write a digit and 0 rubs it out.
  // Space steps the cell through empty, 1, 2 ... 6, so the arrows and Space
  // are enough to play. C is check, N is a new puzzle, E, M and H choose
  // the level and D is today's puzzle. Once solved, Space or Enter gives a
  // new puzzle.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    const p = current();
    const row = rowOf(view.at), col = colOf(view.at);
    if (name === "left" || name === "right" || name === "up" || name === "down") {
      if (name === "left" && col > 0) view.at--;
      else if (name === "right" && col < N - 1) view.at++;
      else if (name === "up" && row > 0) view.at -= N;
      else if (name === "down" && row < N - 1) view.at += N;
      view.confirm = false;
    } else if (/^[0-6]$/.test(name)) {
      view.confirm = false;
      place(Number(name), now);
      keep(now);
    } else if (name === "space" || name === "enter") {
      if (p.done) act("new", now);
      else if (name === "space") {
        view.confirm = false;
        place((p.cells[view.at] + 1) % (N + 1), now);
        keep(now);
      }
    } else if (name === "c") act("check", now);
    else if (name === "n") act("new", now);
    else if (name === "e") act("easy", now);
    else if (name === "m") act("medium", now);
    else if (name === "h") act("hard", now);
    else if (name === "d") act("daily", now);
    draw(now);
  },

  // Used by the tests to look inside.
  peek: () => ({ screen, tick, timer, state, view, puzzle: state ? current() : null }),
};
