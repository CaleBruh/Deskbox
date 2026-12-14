// Lights Out: a logic puzzle.
//
// The board is a grid of lights. Pressing a light flips it and the lights
// next to it (up, down, left and right). The goal is to turn every light
// off.
//
// Each light is drawn as the word "on" or "off", like the SWITCHES panel
// the game hides behind.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded, dayStamp } from "../random.js";

const SAVE_LEVEL = "lightsOutLevel_v1";   // the level reached; the old game's name
const SAVE_GAME = "lightsOutGame_v1";     // the puzzles in progress
const SAVE_BEST = "lightsOutBest_v1";     // best rating for each level
const SAVE_DAILY = "lightsOutDaily_v1";   // today's puzzle: { day, best, moves }

// ------------------------------------------------------------------ rules

// What kind of board a level has.
//   Levels 1 to 10:  5 by 5.
//   Levels 11 to 20: 6 by 6.
//   Level 21 onward: 5 by 5 where the edges wrap around.
function kindFor(level) {
  if (level <= 10) return { n: 5, wrap: false };
  if (level <= 20) return { n: 6, wrap: false };
  return { n: 5, wrap: true };
}

// The lights that pressing one cell flips: the cell itself and the ones
// above, below, left and right. On a wrap-around board a cell on one edge
// also reaches the cell on the opposite edge. Cells are numbered along
// each row, starting at 0 in the top left.
function flips(n, wrap, cell) {
  const row = Math.floor(cell / n), col = cell % n, out = [cell];
  const add = (r, c) => {
    if (wrap) { r = (r + n) % n; c = (c + n) % n; }
    else if (r < 0 || r >= n || c < 0 || c >= n) return;
    const i = r * n + c;
    if (out.indexOf(i) < 0) out.push(i);
  };
  add(row - 1, col); add(row + 1, col); add(row, col - 1); add(row, col + 1);
  return out;
}

// Press a cell on a board (a list of 0 for off and 1 for on). Changes the
// board and gives it back.
function press(board, n, wrap, cell) {
  flips(n, wrap, cell).forEach((i) => { board[i] = board[i] ? 0 : 1; });
  return board;
}
const lightsOn = (board) => board.reduce((a, b) => a + b, 0);
const isSolved = (board) => lightsOn(board) === 0;

// The solver. Gives the shortest list of cells to press to turn every
// light off, or null if this board cannot be solved at all.
//
// How it works. Pressing a cell twice undoes itself, and the order of
// presses does not matter, so an answer is just a choice of press or do
// not press for each cell. Each light gives one sum: the presses that
// reach it must add up to an odd number if it is on and an even number if
// it is off. That is a set of sums in "odd or even" arithmetic, solved the
// way sums with several unknowns are solved at school: use one sum to
// remove an unknown from all the others, and repeat.
//
// Some boards have "quiet" sets of presses that change nothing at all.
// Adding a quiet set to an answer gives another answer, so every mix of
// them is tried and the shortest answer is kept. Nothing here depends on
// the size of the board or on whether the edges wrap.
function solve(board, n, wrap) {
  const N = n * n;
  // One row for each light. Column c is 1 if pressing cell c flips that
  // light. The last column is 1 if the light is on.
  const rows = [];
  for (let i = 0; i < N; i++) rows.push(new Array(N + 1).fill(0));
  for (let c = 0; c < N; c++) flips(n, wrap, c).forEach((i) => { rows[i][c] = 1; });
  for (let i = 0; i < N; i++) rows[i][N] = board[i] ? 1 : 0;

  const pivots = []; // pivots[k] is the cell that row k settles
  let r = 0;
  for (let c = 0; c < N && r < N; c++) {
    let p = r;
    while (p < N && !rows[p][c]) p++;
    if (p === N) continue; // no sum left can settle this cell: it is a free choice
    const swap = rows[r]; rows[r] = rows[p]; rows[p] = swap;
    for (let i = 0; i < N; i++) {
      if (i === r || !rows[i][c]) continue;
      for (let k = 0; k <= N; k++) rows[i][k] ^= rows[r][k];
    }
    pivots.push(c);
    r++;
  }
  // A leftover sum that says "nothing adds up to odd" means no answer.
  for (let i = r; i < N; i++) if (rows[i][N]) return null;

  const settled = new Array(N).fill(false);
  pivots.forEach((c) => { settled[c] = true; });
  const free = [];
  for (let c = 0; c < N; c++) if (!settled[c]) free.push(c);

  // One answer: leave every free cell alone.
  const answer = new Array(N).fill(0);
  pivots.forEach((c, k) => { answer[c] = rows[k][N]; });
  // One quiet set for each free cell.
  const quiet = free.slice(0, 16).map((f) => {
    const set = new Array(N).fill(0);
    set[f] = 1;
    pivots.forEach((c, k) => { if (rows[k][f]) set[c] = 1; });
    return set;
  });

  // Try every mix of quiet sets. Stepping through them so that each step
  // changes just one set keeps this quick.
  let best = answer.slice(), bestCount = lightsOn(answer);
  const total = Math.pow(2, quiet.length);
  for (let g = 1; g < total; g++) {
    let bit = 0;
    while (!((g >> bit) & 1)) bit++;
    const set = quiet[bit];
    for (let i = 0; i < N; i++) answer[i] ^= set[i];
    const count = lightsOn(answer);
    if (count < bestCount) { bestCount = count; best = answer.slice(); }
  }
  const cells = [];
  for (let i = 0; i < N; i++) if (best[i]) cells.push(i);
  return cells;
}

// How many random presses make a level's puzzle. More on later levels.
//
// A wrap-around board has a ceiling: measured over thousands of boards, no
// puzzle on it needs more than 8 presses, and using more random presses
// than that makes puzzles easier, not harder. So those levels climb to 8
// and stay there.
function pressCount(level) {
  if (level <= 10) return 2 + level;                              // 3 to 12
  if (level <= 20) return 4 + Math.floor((level - 10) * 1.5);     // 5 to 19
  return Math.min(8, level - 17);                                 // 4 to 8
}

// Start with every light off and press some cells at random. A board made
// this way can always be solved; a board of random lights often cannot.
function scramble(n, wrap, count, rng) {
  const cells = [];
  for (let i = 0; i < n * n; i++) cells.push(i);
  const board = new Array(n * n).fill(0);
  rng.shuffle(cells).slice(0, Math.min(count, n * n)).forEach((c) => press(board, n, wrap, c));
  return board;
}

// Make a puzzle. Sometimes the random presses happen to have a shorter
// answer than the number of presses used, so a few boards are tried and
// the one that needs the most presses is kept. Gives the starting board
// and its target (the fewest presses that solve it).
function makePuzzle(n, wrap, count, rng) {
  let best = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const start = scramble(n, wrap, count, rng);
    const answer = solve(start, n, wrap);
    if (!answer || !answer.length) continue;
    if (!best || answer.length > best.target) best = { start, target: answer.length };
    if (best.target >= count) break;
  }
  if (!best) best = { start: press(new Array(n * n).fill(0), n, wrap, 0), target: 1 };
  return best;
}

// A puzzle being played.
function newPuzzle(kind, level, day, n, wrap, start, target) {
  return { kind, level, day, n, wrap, start: start.slice(), board: start.slice(), presses: [], hintUsed: false, target };
}
function levelPuzzle(level, rng) {
  const k = kindFor(level);
  const made = makePuzzle(k.n, k.wrap, pressCount(level), rng);
  return newPuzzle("level", level, "", k.n, k.wrap, made.start, made.target);
}
// Today's puzzle is made from the date, so it is the same all day.
function dailyPuzzle(day) {
  const rng = seeded("lights-out:" + day);
  const n = rng.pick([5, 5, 6]);
  const made = makePuzzle(n, false, 8 + rng.int(5), rng);
  return newPuzzle("daily", 0, day, n, false, made.start, made.target);
}

// The player's moves. The number of moves is the number of presses made;
// undo takes one back.
function pressLight(p, cell) {
  if (isSolved(p.board) || !Number.isInteger(cell) || cell < 0 || cell >= p.n * p.n) return false;
  press(p.board, p.n, p.wrap, cell);
  p.presses.push(cell);
  return true;
}
function undo(p) {
  if (isSolved(p.board) || !p.presses.length) return false;
  press(p.board, p.n, p.wrap, p.presses.pop());
  return true;
}
function restart(p) {
  p.board = p.start.slice();
  p.presses = [];
}
// One press from the shortest answer for the board as it is now. Asking
// for a hint is remembered: such a puzzle cannot get three marks.
function hintFor(p) {
  const answer = solve(p.board, p.n, p.wrap);
  if (!answer || !answer.length) return null;
  p.hintUsed = true;
  return answer[0];
}

// The rating for a solved puzzle: three marks for matching the target, two
// for within 4 moves of it, one otherwise. With a hint, never three.
function rating(moves, target, hintUsed) {
  let marks = moves <= target ? 3 : moves <= target + 4 ? 2 : 1;
  if (hintUsed && marks === 3) marks = 2;
  return marks;
}
const marksText = (marks) => "*".repeat(marks) + "-".repeat(3 - marks);

// ---- saving a puzzle

function toSave(p) {
  if (!p) return null;
  return { kind: p.kind, level: p.level, day: p.day, n: p.n, wrap: p.wrap, start: p.start.join(""), presses: p.presses.slice(), hintUsed: p.hintUsed };
}
// A saved puzzle, checked and played back to where it was. Null if it is
// damaged or is not the kind asked for.
function fromSave(s, kind) {
  if (!s || typeof s !== "object" || s.kind !== kind) return null;
  if ((s.n !== 5 && s.n !== 6) || typeof s.wrap !== "boolean") return null;
  if (typeof s.start !== "string" || !new RegExp("^[01]{" + s.n * s.n + "}$").test(s.start)) return null;
  if (kind === "level" && !(Number.isInteger(s.level) && s.level >= 1)) return null;
  if (kind === "daily" && typeof s.day !== "string") return null;
  if (!Array.isArray(s.presses) || s.presses.length > 2000) return null;
  const start = s.start.split("").map(Number);
  const answer = solve(start, s.n, s.wrap);
  if (!answer || !answer.length) return null;
  const p = newPuzzle(kind, kind === "level" ? s.level : 0, kind === "daily" ? s.day : "", s.n, s.wrap, start, answer.length);
  p.hintUsed = s.hintUsed === true;
  for (const cell of s.presses) if (!pressLight(p, cell)) return null;
  return p;
}

// ---- records

function tidyStats(level, bests, daily) {
  const stats = { level: 1, bests: {}, daily: { day: "", best: 0, moves: 0 } };
  const lv = Math.floor(Number(level));
  if (Number.isFinite(lv) && lv >= 1) stats.level = Math.min(lv, 9999);
  if (bests && typeof bests === "object" && !Array.isArray(bests)) {
    Object.keys(bests).forEach((k) => {
      if (/^[1-9][0-9]{0,3}$/.test(k) && [1, 2, 3].indexOf(bests[k]) >= 0) stats.bests[k] = bests[k];
    });
  }
  if (daily && typeof daily === "object" && typeof daily.day === "string" && [1, 2, 3].indexOf(daily.best) >= 0) {
    stats.daily = { day: daily.day, best: daily.best, moves: Number.isInteger(daily.moves) && daily.moves > 0 ? daily.moves : 0 };
  }
  return stats;
}
// A puzzle was solved. Records the rating and gives it back. Solving the
// level you are on opens the next one; solving it again does not.
function noteSolved(stats, p) {
  const moves = p.presses.length;
  const marks = rating(moves, p.target, p.hintUsed);
  if (p.kind === "daily") {
    if (stats.daily.day !== p.day) stats.daily = { day: p.day, best: 0, moves: 0 };
    if (marks > stats.daily.best || (marks === stats.daily.best && moves < stats.daily.moves)) stats.daily = { day: p.day, best: marks, moves };
  } else {
    stats.bests[p.level] = Math.max(stats.bests[p.level] || 0, marks);
    if (p.level === stats.level) stats.level++;
  }
  return marks;
}

export const rules = {
  kindFor, flips, press, lightsOn, isSolved, solve, pressCount, scramble, makePuzzle,
  levelPuzzle, dailyPuzzle, pressLight, undo, restart, hintFor, rating, marksText,
  toSave, fromSave, tidyStats, noteSolved,
};

// ------------------------------------------------------------ the screen

// Which row of the grid each thing is on.
const ROW_LEVEL = 0, ROW_MOVES = 1, ROW_TARGET = 2, ROW_ON = 3, ROW_BEST = 4, ROW_METER = 5;
const ROW_BOARD = 7;      // the lights: rows 7 to 17, every other row
const ROW_MESSAGE = 19;
const ROW_BUTTONS = 21;
const ROWS = 22;
const TICK_MS = 250;      // only used to take a hint or a note away again
const HINT_MS = 2500;
const NOTE_MS = 3000;

let screen = null;
let timer = null;
let rng = null;
let stats = null;
let slots = null;         // { level: a puzzle, daily: a puzzle or null }
let mode = "level";       // which of the two is on screen
let view = null;

const today = () => dayStamp(new Date(Date.now()));
const current = () => slots[mode];

function freshView() {
  return {
    at: 12,               // the light the arrow keys are on
    showMarker: false,    // the marker appears once an arrow key is used
    focus: 0,             // 0 = the lights, 1 and up = the buttons
    hint: null, hintUntil: 0,
    note: "", noteUntil: 0,
    paused: false,        // true while you are away from the desktop
  };
}

function saveGame() {
  save(SAVE_GAME, { on: mode, level: toSave(slots.level), daily: toSave(slots.daily) });
}
function saveStats() {
  save(SAVE_LEVEL, stats.level);
  save(SAVE_BEST, stats.bests);
  save(SAVE_DAILY, stats.daily);
}

// Where the lights go. A 5 by 5 board has wider cells than a 6 by 6 one
// and starts a row lower, so both sit in the middle.
function layout(n) {
  const cellW = Math.min(9, Math.floor(48 / n));
  return { cellW, left: Math.floor((50 - cellW * n) / 2), top: ROW_BOARD + Math.max(0, 6 - n), pad: Math.floor((cellW - 5) / 2) };
}

function buttons() {
  const p = current();
  const list = ["undo", "restart", "new", "hint", "daily"];
  if (isSolved(p.board) && p.kind === "level") list.push("next");
  return list;
}
const BUTTON_COL = { undo: 2, restart: 9, new: 19, hint: 25, daily: 32, next: 42 };

function note(text, now) {
  view.note = text;
  view.noteUntil = now + NOTE_MS;
}

function act(name, now) {
  if (!name) return;
  const p = current();
  const solved = isSolved(p.board);
  if (name.startsWith("cell:")) {
    if (pressLight(p, Number(name.slice(5)))) {
      view.hint = null;
      view.note = "";
      if (isSolved(p.board)) { noteSolved(stats, p); saveStats(); }
    }
  } else if (name === "undo") {
    if (!undo(p)) note(solved ? "this puzzle is finished" : "nothing to undo", now);
  } else if (name === "restart") {
    restart(p);
    view.hint = null;
  } else if (name === "hint") {
    if (solved) note("this puzzle is finished", now);
    else { view.hint = hintFor(p); view.hintUntil = now + HINT_MS; }
  } else if (name === "new" || name === "next") {
    if (mode === "daily") note("today's puzzle is the same all day", now);
    else if (solved) slots.level = levelPuzzle(stats.level, rng);
    else if (name === "new") slots.level = levelPuzzle(p.level, rng);
    view.hint = null;
  } else if (name === "daily") {
    // Swap between today's puzzle and the levels. Each keeps its place.
    if (mode === "level") {
      if (!slots.daily || slots.daily.day !== today()) slots.daily = dailyPuzzle(today());
      mode = "daily";
    } else {
      mode = "level";
    }
    view.hint = null;
    view.note = "";
  }
  const N = current().n * current().n;
  if (view.at >= N) view.at = N - 1;
  if (view.focus > buttons().length) view.focus = buttons().length;
  saveGame();
}

function tick() {
  const now = Date.now();
  let changed = false;
  if (view.hint !== null && now >= view.hintUntil) { view.hint = null; changed = true; }
  if (view.note && now >= view.noteUntil) { view.note = ""; changed = true; }
  if (changed) draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const p = current();
  const N = p.n * p.n;
  const on = lightsOn(p.board);
  const solved = on === 0;
  const moves = p.presses.length;
  const size = p.n + " by " + p.n + (p.wrap ? ", edges wrap" : "");

  if (p.kind === "daily") screen.line(ROW_LEVEL, "DAILY PUZZLE", p.day + "  (" + size + ")");
  else screen.line(ROW_LEVEL, "LEVEL", p.level + "  (" + size + ")");
  screen.line(ROW_MOVES, "MOVES", String(moves));
  screen.line(ROW_TARGET, "TARGET", String(p.target));
  screen.line(ROW_ON, "LIGHTS ON", on + " of " + N);
  if (p.kind === "daily") {
    const d = stats.daily.day === p.day ? stats.daily : null;
    screen.line(ROW_BEST, "BEST TODAY", d && d.best ? marksText(d.best) + "  in " + d.moves + (d.moves === 1 ? " move" : " moves") : "not solved yet");
  } else {
    const best = stats.bests[p.level];
    screen.line(ROW_BEST, "BEST", best ? marksText(best) + "  (" + best + " of 3)" : "not solved yet");
  }
  screen.meter(ROW_METER, (1 - on / N) * 100); // fills up as lights go off

  // The lights. Each can be clicked on its own row or the blank row below.
  const L = layout(p.n);
  const hinting = view.hint !== null && now < view.hintUntil;
  for (let i = 0; i < N; i++) {
    const col = L.left + (i % p.n) * L.cellW, row = L.top + Math.floor(i / p.n) * 2;
    const x = col + L.pad;
    screen.put(x + 1, row, p.board[i] ? "on" : "off", !p.board[i]);
    if (hinting && view.hint === i) { screen.put(x, row, ">"); screen.put(x + 4, row, "<"); }
    else if (view.showMarker && view.focus === 0 && view.at === i) { screen.put(x, row, "["); screen.put(x + 4, row, "]"); }
    screen.area("cell:" + i, col, row, L.cellW, 2);
  }

  // One line saying what is going on.
  let message = "", dim = false;
  if (view.paused) screen.line(ROW_MESSAGE, "PAUSED", "until you are back on the desktop");
  else if (solved) message = "solved in " + moves + (moves === 1 ? " move" : " moves") + ".  rating " + marksText(rating(moves, p.target, p.hintUsed)) + (p.hintUsed ? "  (hint used)" : "");
  else if (hinting) message = "hint: press the marked light";
  else if (view.note && now < view.noteUntil) message = view.note;
  else if (moves === 0) { message = p.wrap ? "edges wrap: left meets right, top meets bottom" : "turn every light off"; dim = true; }
  if (message) screen.put(Math.floor((50 - message.length) / 2), ROW_MESSAGE, message, dim);

  // The buttons.
  const list = buttons();
  list.forEach((name, i) => {
    const col = BUTTON_COL[name];
    let text = name, faint = false;
    if (name === "daily") text = mode === "daily" ? "levels" : "daily";
    if (name === "undo") faint = solved || moves === 0;
    if (name === "hint") faint = solved;
    if (name === "new") faint = mode === "daily";
    if (view.focus === i + 1) screen.put(col - 1, ROW_BUTTONS, ">");
    screen.button(name, col, ROW_BUTTONS, text, faint);
  });
  screen.flush();
}

export const lightsOut = {
  id: "lights-out",
  title: "Lights Out",
  rows: ROWS, // how many rows of text the game uses
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView();
    stats = tidyStats(load(SAVE_LEVEL, 1), load(SAVE_BEST, {}), load(SAVE_DAILY, null));

    // Bring back the puzzles in progress, exactly as they were left.
    const saved = load(SAVE_GAME, null) || {};
    slots = { level: fromSave(saved.level, "level"), daily: fromSave(saved.daily, "daily") };
    // A level puzzle that was already solved makes way for the next level.
    if (!slots.level || isSolved(slots.level.board)) slots.level = levelPuzzle(stats.level, rng);
    // Yesterday's daily puzzle is not kept.
    if (slots.daily && slots.daily.day !== today()) slots.daily = null;
    mode = saved.on === "daily" && slots.daily ? "daily" : "level";
    view.at = Math.floor((current().n * current().n) / 2);

    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const t = Date.now(); act(name, t); draw(t); });
    timer = setInterval(tick, TICK_MS);
    saveGame();
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (slots) saveGame();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. There is no clock in this game, so pausing only
  // saves the puzzle and says so.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    saveGame();
    view.paused = true;
    view.hint = null;
    draw(Date.now());
  },
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    timer = setInterval(tick, TICK_MS);
    draw(Date.now());
  },

  // The arrow keys move a marker over the lights and Space presses one.
  // Going down off the last row reaches the buttons, where left and right
  // choose one and Space presses it. U is undo, H is hint, R is restart,
  // N is a new puzzle and D swaps between the daily puzzle and the levels.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    const p = current(), n = p.n;
    const col = view.at % n, row = Math.floor(view.at / n);
    const solved = isSolved(p.board);
    if (name === "enter" && solved && p.kind === "level") act("next", now);
    else if (view.focus === 0) {
      if (name === "left" && col > 0) view.at--;
      else if (name === "right" && col < n - 1) view.at++;
      else if (name === "up" && row > 0) view.at -= n;
      else if (name === "down") {
        if (row < n - 1) view.at += n;
        else view.focus = 1;
      } else if (name === "space" || name === "enter") act("cell:" + view.at, now);
    } else {
      const list = buttons();
      if (name === "left") view.focus = Math.max(1, view.focus - 1);
      else if (name === "right") view.focus = Math.min(list.length, view.focus + 1);
      else if (name === "up") view.focus = 0;
      else if (name === "space" || name === "enter") act(list[view.focus - 1], now);
    }
    if (name === "u") act("undo", now);
    else if (name === "h") act("hint", now);
    else if (name === "r") act("restart", now);
    else if (name === "n") act("new", now);
    else if (name === "d") act("daily", now);
    if (["left", "right", "up", "down"].indexOf(name) >= 0) view.showMarker = true;
    draw(now);
  },

  // Used by the tests to look inside.
  peek: () => ({ stats, slots, mode, puzzle: slots ? slots[mode] : null, view, screen, tick, timer }),
};
