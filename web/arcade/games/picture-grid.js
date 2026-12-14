// Picture Grid: a logic puzzle made of text.
//
// Each row of the grid has numbers beside it, and each column has numbers
// above it. The numbers are the runs of filled squares in that line, in
// order: "3 1" means three filled squares together, then a gap of at least
// one, then one more. Fill the right squares and a small picture appears.
//
// Every picture here was drawn for this game, as rows of characters below.
// Each one can be worked out one line at a time with no guessing, and has
// exactly one answer: the solver below proves that, and the checks run it
// on every picture.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";

const SAVE_STATE = "pictureGridState_v1";   // the picture on screen, the marks, the pictures finished

// ------------------------------------------------------------- pictures
// "#" is a filled square and "." an empty one. Every picture is 10 rows
// tall, and 10 or 15 columns wide.
const PICTURES = [
  { name: "mug", rows: [
    "...#..#...",
    "..#..#....",
    "...#..#...",
    ".#########",
    ".#######.#",
    ".#######.#",
    ".#########",
    ".#######..",
    "..#####...",
    "..........",
  ] },
  { name: "tree", rows: [
    "..........",
    "....##....",
    "...####...",
    "..######..",
    "..######..",
    ".########.",
    "##########",
    "....##....",
    "....##....",
    "..######..",
  ] },
  { name: "house", rows: [
    "....##....",
    "...####...",
    "..######..",
    ".########.",
    "##########",
    ".#......#.",
    ".#.##.#.#.",
    ".#.##...#.",
    ".#.##...#.",
    ".########.",
  ] },
  { name: "apple", rows: [
    ".....#....",
    "....#.....",
    "..##.###..",
    ".########.",
    "##########",
    "##########",
    "##########",
    ".########.",
    ".########.",
    "..##..##..",
  ] },
  { name: "heart", rows: [
    "..........",
    ".##....##.",
    "####..####",
    "##########",
    "##########",
    ".########.",
    "..######..",
    "...####...",
    "....##....",
    "..........",
  ] },
  { name: "star", rows: [
    "....##....",
    "....##....",
    "...####...",
    "##########",
    ".########.",
    "..######..",
    "..######..",
    ".###..###.",
    ".##....##.",
    "##......##",
  ] },
  { name: "umbrella", rows: [
    "..........",
    "....##....",
    "..######..",
    ".########.",
    "##########",
    "##########",
    "#.#.##.#.#",
    "....##....",
    ".#..##....",
    ".#####....",
  ] },
  { name: "bell", rows: [
    "..........",
    "....##....",
    "...####...",
    "..######..",
    "..######..",
    ".########.",
    ".########.",
    "##########",
    "##########",
    "....##....",
  ] },
  { name: "mushroom", rows: [
    "...####...",
    ".########.",
    "###.##.###",
    "##########",
    "##########",
    "...####...",
    "...####...",
    "...####...",
    "..######..",
    "..........",
  ] },
  { name: "candle", rows: [
    "..........",
    "....#.....",
    "...###....",
    "....#.....",
    "..#####...",
    "..#####...",
    "..#####...",
    "..#####...",
    ".#######..",
    "#########.",
  ] },
  { name: "bottle", rows: [
    "....##....",
    "....##....",
    "...####...",
    "...#..#...",
    "..######..",
    "..#....#..",
    "..#.##.#..",
    "..#....#..",
    "..######..",
    "..........",
  ] },
  { name: "cat", rows: [
    ".#.....#..",
    ".##...##..",
    ".#######..",
    ".#.###.#..",
    ".#######..",
    "..#####...",
    "..######..",
    ".########.",
    ".#########",
    ".########.",
  ] },
  { name: "lamp", rows: [
    "..........",
    "...####...",
    "..######..",
    ".########.",
    "....##....",
    "....##....",
    "....##....",
    "....##....",
    "..######..",
    ".########.",
  ] },
  { name: "chair", rows: [
    "..........",
    ".##.......",
    ".##.......",
    ".##.......",
    ".########.",
    ".########.",
    ".##....##.",
    ".##....##.",
    ".##....##.",
    ".##....##.",
  ] },
  { name: "sun", rows: [
    "....#.....",
    ".#..#..#..",
    "..#####...",
    ".#######..",
    "#########.",
    ".#######..",
    "..#####...",
    ".#..#..#..",
    "....#.....",
    "..........",
  ] },
  { name: "moon", rows: [
    "...###....",
    ".####.....",
    ".###......",
    "###.......",
    "###.......",
    "###.......",
    ".###......",
    ".####.....",
    "..####....",
    "..........",
  ] },
  { name: "leaf", rows: [
    "........##",
    "......####",
    "....######",
    "...######.",
    "..######.#",
    "..#####.##",
    ".#####.###",
    ".###.#####",
    ".#........",
    "#.........",
  ] },
  { name: "envelope", rows: [
    "..........",
    "##########",
    "###....###",
    "#.##..##.#",
    "#..####..#",
    "#...##...#",
    "#........#",
    "#........#",
    "##########",
    "..........",
  ] },
  { name: "clock", rows: [
    ".##....##.",
    "###.##.###",
    ".########.",
    "##..#...##",
    "#...#....#",
    "#...###..#",
    "##......##",
    ".########.",
    "..######..",
    ".#......#.",
  ] },
  { name: "hat", rows: [
    "..........",
    "...####...",
    "..######..",
    "..######..",
    "..######..",
    "..######..",
    ".########.",
    "##########",
    ".########.",
    "..........",
  ] },
  { name: "shoe", rows: [
    "..........",
    ".###......",
    ".###......",
    ".###......",
    ".####.....",
    ".#######..",
    ".#########",
    "##########",
    "##########",
    "..........",
  ] },
  { name: "key", rows: [
    "...............",
    ".####..........",
    "##..##.........",
    "#....#.........",
    "#....##########",
    "#....#....#.#.#",
    "##..##....#.#.#",
    ".####.....#....",
    "...............",
    "...............",
  ] },
  { name: "boat", rows: [
    "...............",
    ".......#.......",
    ".......##......",
    ".......###.....",
    ".......####....",
    ".......#####...",
    ".......######..",
    "###############",
    ".#############.",
    "..###########..",
  ] },
  { name: "fish", rows: [
    "...............",
    "......###......",
    "....#######..#.",
    "..##########.##",
    ".##.###########",
    ".##############",
    "..##########.##",
    "....#######..#.",
    "......###......",
    "...............",
  ] },
  { name: "car", rows: [
    "...............",
    "....######.....",
    "...##..#.##....",
    "..##...#..##...",
    ".#############.",
    "###############",
    "###############",
    "..###.....###..",
    "...#.......#...",
    "...............",
  ] },
  { name: "glasses", rows: [
    "...............",
    "#.............#",
    ".#...........#.",
    ".######.######.",
    ".##..#####..##.",
    ".#....#.#....#.",
    ".##..##.##..##.",
    "..####...####..",
    "...............",
    "...............",
  ] },
  { name: "teapot", rows: [
    "...............",
    "......###......",
    "....#######....",
    "..###########..",
    "#.###########.#",
    "..###########.#",
    "..###########.#",
    "...#########.#.",
    "....#######....",
    "...#########...",
  ] },
  { name: "pencil", rows: [
    "...............",
    "...............",
    ".###########...",
    "#.#.......#.##.",
    "#.#.......#.###",
    "#.#.......#.##.",
    ".###########...",
    "...............",
    "...............",
    "...............",
  ] },
  { name: "whale", rows: [
    "...#...........",
    "..#.#..........",
    "...#...........",
    "....######...##",
    "..##########.#.",
    ".############..",
    "###.##########.",
    ".############..",
    "..##########...",
    "...............",
  ] },
];

// ------------------------------------------------------------------ rules
const MOST = 9999;            // counts stop here, so they always fit the screen

// A picture as plain numbers: w columns, h rows, and "cells", a list of
// 1 for filled and 0 for empty, along each row from the top left.
function readPicture(pic) {
  const h = pic.rows.length, w = pic.rows[0].length;
  const cells = [];
  pic.rows.forEach((row) => { for (const ch of row) cells.push(ch === "#" ? 1 : 0); });
  return { name: pic.name, w, h, cells };
}

// The runs of filled squares in one line, such as [3, 1]. An empty line
// gives an empty list.
function runs(line) {
  const out = [];
  let n = 0;
  for (const v of line) {
    if (v === 1) n++;
    else if (n) { out.push(n); n = 0; }
  }
  if (n) out.push(n);
  return out;
}

// The cells of row r and of column c, as lists of cell numbers.
const rowCells = (w, r) => { const out = []; for (let c = 0; c < w; c++) out.push(r * w + c); return out; };
const colCells = (w, h, c) => { const out = []; for (let r = 0; r < h; r++) out.push(r * w + c); return out; };

// Every line of a grid: the rows first, then the columns.
function linesOf(w, h) {
  const out = [];
  for (let r = 0; r < h; r++) out.push(rowCells(w, r));
  for (let c = 0; c < w; c++) out.push(colCells(w, h, c));
  return out;
}

// The clues of a picture: the runs of each row, then of each column.
function cluesOf(w, h, cells) {
  return linesOf(w, h).map((line) => runs(line.map((i) => cells[i])));
}

// The heart of the solver: one line on its own.
//
// "known" says what is known of each cell in the line: 1 filled, 0 empty,
// -1 not known yet. It gives back, for each cell, whether it could be
// filled and whether it could be empty, over every way of laying the runs
// along the line that agrees with what is known. Null if there is no way.
//
// How it works. Walk along the line, one cell at a time. "Where we are" is
// a cell number and how many runs are already placed. From there we can
// either leave the cell empty and step on by one, or start the next run
// here: fill it, plus one empty cell after it if it is not at the end.
// "fits[i][j]" says the rest of the line, from cell i with j runs placed,
// can still be finished. Then every step that is reachable from the start
// and can still be finished says what a cell could be.
function lineOptions(clue, known) {
  const n = known.length, k = clue.length;
  const canEmpty = (i) => known[i] !== 1;
  const canFill = (i) => known[i] !== 0;
  // Can cells i .. i+len-1 all be filled, with an empty cell (or the end)
  // after them?
  const runFits = (i, len) => {
    if (i + len > n) return false;
    for (let x = i; x < i + len; x++) if (!canFill(x)) return false;
    return i + len === n || canEmpty(i + len);
  };
  const next = (i, len) => Math.min(n, i + len + 1);   // where we are after a run

  const fits = [];
  for (let i = 0; i <= n; i++) fits.push(new Array(k + 1).fill(false));
  fits[n][k] = true;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k; j >= 0; j--) {
      let ok = canEmpty(i) && fits[i + 1][j];
      if (!ok && j < k && runFits(i, clue[j])) ok = fits[next(i, clue[j])][j + 1];
      fits[i][j] = ok;
    }
  }
  if (!fits[0][0]) return null;

  const fill = new Array(n).fill(false), empty = new Array(n).fill(false);
  const reached = [];
  for (let i = 0; i <= n; i++) reached.push(new Array(k + 1).fill(false));
  reached[0][0] = true;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= k; j++) {
      if (!reached[i][j]) continue;
      if (canEmpty(i) && fits[i + 1][j]) { empty[i] = true; reached[i + 1][j] = true; }
      if (j < k && runFits(i, clue[j])) {
        const to = next(i, clue[j]);
        if (fits[to][j + 1]) {
          for (let x = i; x < i + clue[j]; x++) fill[x] = true;
          if (i + clue[j] < n) empty[i + clue[j]] = true;
          reached[to][j + 1] = true;
        }
      }
    }
  }
  return { fill, empty };
}

// Work out everything that can be found one line at a time, the way a
// person would: look at a line, mark what must be filled or empty, and
// move on, until a whole pass finds nothing new. "grid" holds -1 for not
// known, 1 and 0 for known; it is changed. Gives back:
//   "done"   every cell is known,
//   "dead"   some line cannot be laid out at all,
//   "stuck"  nothing more can be found without a guess.
function lineSolve(clues, w, h, grid, work) {
  const lines = linesOf(w, h);
  const dirty = new Array(lines.length).fill(true);
  for (;;) {
    let changed = false;
    for (let L = 0; L < lines.length; L++) {
      if (!dirty[L]) continue;
      dirty[L] = false;
      const line = lines[L];
      const known = line.map((i) => grid[i]);
      if (known.indexOf(-1) < 0 && runs(known).join() !== clues[L].join()) return "dead";
      const can = lineOptions(clues[L], known);
      if (!can) return "dead";
      line.forEach((cell, x) => {
        if (grid[cell] !== -1) return;
        const v = can.fill[x] && !can.empty[x] ? 1 : can.empty[x] && !can.fill[x] ? 0 : -1;
        if (v === -1) return;
        grid[cell] = v;
        changed = true;
        // The cell's other line has something new to look at.
        const r = Math.floor(cell / w), c = cell % w;
        dirty[r] = true;
        dirty[h + c] = true;
      });
    }
    work.passes++;
    if (!changed) break;
  }
  return grid.indexOf(-1) < 0 ? "done" : "stuck";
}

// The solver. Give it the clues and the size. It gives back:
//   count     0 if there is no answer, 1 if exactly one, 2 if two or more
//             (it does not count past two),
//   answer    the cells of the first answer found (1 or 0), or null,
//   lineOnly  true if line-by-line working out alone found the answer,
//             with no guess at all,
//   passes, guesses   how hard it had to work.
// When line working gets stuck it guesses: it picks an unknown cell, tries
// it filled and then empty, and carries on from each.
function solve(clues, w, h) {
  const work = { passes: 0, guesses: 0 };
  const out = { count: 0, answer: null };
  const fine = Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 30 && h <= 30 &&
    Array.isArray(clues) && clues.length === w + h &&
    clues.every((c, L) => Array.isArray(c) && c.every((n) => Number.isInteger(n) && n > 0 && n <= (L < h ? w : h)));
  let lineOnly = false;
  const search = (grid, depth) => {
    const how = lineSolve(clues, w, h, grid, work);
    if (depth === 0) lineOnly = how === "done";
    if (how === "dead") return;
    if (how === "done") {
      out.count++;
      if (!out.answer) out.answer = grid.slice();
      return;
    }
    work.guesses++;
    const cell = grid.indexOf(-1);
    for (const v of [1, 0]) {
      const copy = grid.slice();
      copy[cell] = v;
      search(copy, depth + 1);
      if (out.count >= 2) return;
    }
  };
  if (fine) search(new Array(w * h).fill(-1), 0);
  return { count: out.count, answer: out.answer, lineOnly: lineOnly && out.count === 1, passes: work.passes, guesses: work.guesses };
}

// Every picture, read and with its clues worked out once.
const PICS = PICTURES.map((pic) => {
  const p = readPicture(pic);
  p.clues = cluesOf(p.w, p.h, p.cells);
  return p;
});
const NAMES = PICS.map((p) => p.name);
const indexOf = (name) => NAMES.indexOf(name);

// A board being played. "marks" holds one character per cell: "." not
// marked, "#" filled by the player, "x" marked as surely empty.
function newBoard(index) {
  const pic = PICS[index];
  return { index, name: pic.name, w: pic.w, h: pic.h, clues: pic.clues, marks: new Array(pic.w * pic.h).fill("."), ms: 0, since: null, started: false, done: false };
}
// A random maker chooses a picture: one not yet finished if there is one.
function makePuzzle(rng, finished) {
  const done = Array.isArray(finished) ? finished : [];
  const left = PICS.map((p, i) => i).filter((i) => done.indexOf(NAMES[i]) < 0);
  return newBoard(rng.pick(left.length ? left : PICS.map((p, i) => i)));
}

// The marks of one line as 1 for filled and 0 for anything else.
const filledLine = (board, line) => line.map((i) => (board.marks[i] === "#" ? 1 : 0));
// Does line L (rows first, then columns) match its clue right now?
function lineMatches(board, L) {
  const line = linesOf(board.w, board.h)[L];
  return runs(filledLine(board, line)).join() === board.clues[L].join();
}
// Solved when every line matches its clue. Each picture has exactly one
// answer, so this means the picture is the right one.
function isSolved(board) {
  for (let L = 0; L < board.w + board.h; L++) if (!lineMatches(board, L)) return false;
  return true;
}

// The player's move on cell i: "fill" fills it, or empties it if it is
// filled already; "cross" marks it surely empty, or takes the mark off.
// Gives true if anything changed. Nothing changes once it is solved.
function mark(board, i, kind) {
  if (board.done || !Number.isInteger(i) || i < 0 || i >= board.marks.length) return false;
  const was = board.marks[i];
  if (kind === "fill") board.marks[i] = was === "#" ? "." : "#";
  else if (kind === "cross") board.marks[i] = was === "x" ? "." : "x";
  else return false;
  board.started = true;
  board.done = isSolved(board);
  return true;
}
const filledCount = (board) => board.marks.filter((m) => m === "#").length;

// How long the picture has been worked on, not counting time away.
function elapsed(b, now) {
  return b.ms + (b.since === null ? 0 : Math.max(0, now - b.since));
}
function timeText(ms) {
  const s = Math.min(999 * 60 + 59, Math.floor(Math.max(0, ms) / 1000));
  return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
}

// ---- saving
//
// What is saved: { at: the name of the picture on screen,
//                  boards: { name: { marks, ms } } for pictures begun,
//                  done: [ names of pictures finished ] }

function toSave(b, now) {
  return { marks: b.marks.join(""), ms: Math.floor(elapsed(b, now)) };
}
// A saved board, checked all over. Null if it is damaged.
function fromSave(name, s) {
  const index = indexOf(name);
  if (index < 0 || !s || typeof s !== "object") return null;
  const b = newBoard(index);
  if (typeof s.marks !== "string" || s.marks.length !== b.marks.length || !/^[.#x]*$/.test(s.marks)) return null;
  b.marks = s.marks.split("");
  const ms = Number(s.ms);
  b.ms = Number.isFinite(ms) && ms > 0 ? Math.min(Math.floor(ms), 1000 * 60 * 60 * 24) : 0;
  b.started = b.marks.some((m) => m !== ".") || b.ms > 0;
  b.done = isSolved(b);
  return b;
}
// Everything that is saved, made safe to use.
function readState(saved) {
  const s = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const done = Array.isArray(s.done) ? NAMES.filter((n) => s.done.indexOf(n) >= 0) : [];
  const boards = {};
  if (s.boards && typeof s.boards === "object") {
    NAMES.forEach((n) => {
      if (!Object.prototype.hasOwnProperty.call(s.boards, n)) return;
      const b = fromSave(n, s.boards[n]);
      if (b) boards[n] = b;
    });
  }
  // A board that is solved counts as finished, whatever the list says.
  Object.keys(boards).forEach((n) => { if (boards[n].done && done.indexOf(n) < 0) done.push(n); });
  let at = indexOf(s.at);
  if (at < 0) { at = NAMES.findIndex((n) => done.indexOf(n) < 0); if (at < 0) at = 0; }
  return { at, boards, done };
}
function writeState(state, now) {
  const boards = {};
  Object.keys(state.boards).forEach((n) => {
    const b = state.boards[n];
    if (b.started) boards[n] = toSave(b, now);
  });
  return { at: NAMES[state.at], boards, done: state.done.slice() };
}

export const rules = {
  PICTURES, PICS, NAMES, MOST, readPicture, runs, linesOf, cluesOf, lineOptions, lineSolve, solve,
  newBoard, makePuzzle, lineMatches, isSolved, mark, filledCount, elapsed, timeText,
  toSave, fromSave, readState, writeState,
};

// ------------------------------------------------------------ the screen
const ROWS = 23;
const ROW_INFO = 1;
const ROW_CLUES = 3;          // column clues: rows 3 to 7, stacked upwards
const CLUE_ROWS = 5;
const ROW_POINT = 8;          // the "v" over the cursor's column
const ROW_GRID = 9;           // the grid: rows 9 to 18
const ROW_SAYS = 20, ROW_BUTTONS = 22;
const TICK_MS = 250;          // how often the clock is looked at
const CURSOR = "#ffd84d";     // the cursor cell, as well as its shape
const BUTTONS = [
  { name: "prev", col: 6 }, { name: "next", col: 15 }, { name: "clear", col: 24 }, { name: "first", col: 34 },
];

let screen = null, timer = null;
let state = null;     // { at, boards, done }: see readState
let view = null;

const board = () => {
  const name = NAMES[state.at];
  if (!state.boards[name]) state.boards[name] = newBoard(state.at);
  return state.boards[name];
};
const keep = (now) => save(SAVE_STATE, writeState(state, now));

// Where the grid and its clues go for a board, so the widest still fits:
// the row clues, a space, the ">" pointer, then two characters per cell.
function layout(b) {
  let clueW = 1;
  for (let r = 0; r < b.h; r++) clueW = Math.max(clueW, clueText(b.clues[r]).length);
  const width = clueW + 1 + 2 * b.w;
  const left = Math.max(0, Math.floor((50 - width) / 2));
  return { clueEnd: left + clueW, grid: left + clueW + 1 };
}
const clueText = (clue) => (clue.length ? clue.join(" ") : "0");
// "a mug", but "an apple".
const aName = (name) => (/^[aeiou]/.test(name) ? "an " : "a ") + name;

// The clock of a picture runs only while it is on screen, has been begun,
// is not solved, and the game is not paused.
function clockOff(b, now) {
  if (b && b.since !== null) { b.ms = elapsed(b, now); b.since = null; }
}
function clockOn(b, now) {
  if (b && b.since === null && b.started && !b.done) b.since = now;
}

function goTo(index, now) {
  clockOff(board(), now);
  state.at = (index + PICS.length) % PICS.length;
  view.cell = 0;
  view.says = "";
  view.confirm = false;
  clockOn(board(), now);
}

// Fill or cross the cell under the cursor.
function play(kind, now) {
  const b = board();
  if (b.done) return;
  if (!mark(b, view.cell, kind)) return;
  view.says = "";
  if (b.done) {
    clockOff(b, now);
    if (state.done.indexOf(b.name) < 0) state.done.push(b.name);
  } else clockOn(b, now);
  keep(now);
}

function act(name, now) {
  if (!name || view.paused) return;
  const asked = view.confirm;
  view.confirm = false;
  const b = board();
  if (name.indexOf("cell:") === 0) {
    view.cell = Number(name.slice(5));
    play("fill", now);
    return;
  }
  if (name === "prev") goTo(state.at - 1, now);
  else if (name === "next") goTo(state.at + 1, now);
  else if (name === "first") {
    // The first picture not yet finished, counting on from this one.
    for (let k = 1; k <= PICS.length; k++) {
      const i = (state.at + k) % PICS.length;
      if (state.done.indexOf(NAMES[i]) < 0) { goTo(i, now); break; }
    }
    if (state.done.length >= PICS.length) view.says = "every picture is finished";
  } else if (name === "clear") {
    if (!b.started) return;
    // Marks you have made are not thrown away by one stray press.
    if (!asked) { view.confirm = true; view.says = "press clear again to rub out every mark"; return; }
    clockOff(b, now);
    state.boards[b.name] = newBoard(state.at);
    view.says = "cleared";
  } else return;
  keep(now);
}

// The clock is the only thing that changes by itself, so the screen is
// only drawn again when the second shown has changed.
function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (timeText(elapsed(board(), now)) !== view.shown) draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const b = board();
  const { clueEnd, grid } = layout(b);
  view.shown = timeText(elapsed(b, now));
  screen.line(0, "PICTURE GRID", (state.at + 1) + " of " + PICS.length + "   time " + view.shown);
  screen.line(ROW_INFO, b.w + " by " + b.h + (b.done ? "   " + b.name : ""),
    "finished " + state.done.length + " of " + PICS.length, true);

  const curR = Math.floor(view.cell / b.w), curC = view.cell % b.w;
  // The column clues, stacked upwards from just over the grid, each over
  // the first character of its column. Every picture is drawn so that no
  // column is filled from top to bottom, so these are always one digit and
  // never run into the next column's (the checks make sure of it). A clue
  // goes faint once its column matches it.
  for (let c = 0; c < b.w; c++) {
    const clue = b.clues[b.h + c];
    const parts = clue.length ? clue : [0];
    const faint = lineMatches(b, b.h + c);
    parts.slice().reverse().forEach((n, k) => {
      if (k < CLUE_ROWS) screen.put(grid + 2 * c, ROW_CLUES + CLUE_ROWS - 1 - k, String(n), faint);
    });
  }
  // The row clues, right next to the grid.
  for (let r = 0; r < b.h; r++) {
    const text = clueText(b.clues[r]);
    screen.put(clueEnd - text.length, ROW_GRID + r, text, lineMatches(b, r));
  }
  if (!b.done) {
    screen.put(grid - 1, ROW_GRID + curR, ">");
    screen.put(grid + 2 * curC, ROW_POINT, "v");
  }
  // The cells. Filled is a solid block, a cross is a faint x and a cell not
  // marked is a faint dot. The cursor cell has a shape of its own and a
  // colour: [] on an empty cell, [x on a cross, a lighter block on a fill.
  for (let i = 0; i < b.marks.length; i++) {
    const col = grid + 2 * (i % b.w), row = ROW_GRID + Math.floor(i / b.w);
    const m = b.marks[i];
    if (b.done) { if (m === "#") screen.put(col, row, "██"); }
    else if (i === view.cell) screen.put(col, row, m === "#" ? "▓▓" : m === "x" ? "[x" : "[]", CURSOR);
    else if (m === "#") screen.put(col, row, "██");
    else screen.put(col, row, m === "x" ? "x " : "· ", true);
    screen.area("cell:" + i, col, row, 2);
  }

  let says = view.says, faint = true;
  if (view.paused) says = "paused until you are back on the desktop";
  else if (b.done && !says) { says = aName(b.name) + ", solved in " + timeText(b.ms) + ". enter for more"; faint = false; }
  else if (!says && !b.started) says = "space fills, x marks empty, clues dim when right";
  screen.put(0, ROW_SAYS, says, faint && !view.confirm);

  BUTTONS.forEach((btn) => screen.button(btn.name, btn.col, ROW_BUTTONS, btn.name, btn.name === "clear" && !b.started));
  screen.flush();
}

export const pictureGrid = {
  id: "picture-grid",
  title: "Picture Grid",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    view = { cell: 0, says: "", confirm: false, paused: false, shown: "" };
    state = readState(load(SAVE_STATE, null));
    clockOn(board(), now);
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
      clockOff(board(), now);
      keep(now);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the clock stops and the picture is saved.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    clockOff(board(), now);
    keep(now);
    view.paused = true;
    draw(now);
  },

  // You are back: the clock carries on from where it stopped.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    clockOn(board(), now);
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // The arrows move the cursor, Space fills or empties a cell and X marks
  // it surely empty. N and P go to the next and previous picture, F to the
  // first one not yet finished, and C clears the marks (press it twice).
  // Once solved, Enter or Space goes on to a picture not yet finished.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    const b = board();
    const r = Math.floor(view.cell / b.w), c = view.cell % b.w;
    if (name === "left" || name === "right" || name === "up" || name === "down") {
      if (name === "left" && c > 0) view.cell--;
      else if (name === "right" && c < b.w - 1) view.cell++;
      else if (name === "up" && r > 0) view.cell -= b.w;
      else if (name === "down" && r < b.h - 1) view.cell += b.w;
      view.confirm = false;
    } else if (name === "space" || name === "enter") {
      view.confirm = false;
      if (b.done) act("first", now);
      else if (name === "space") play("fill", now);
    } else if (name === "x") { view.confirm = false; play("cross", now); }
    else if (name === "n") act("next", now);
    else if (name === "p") act("prev", now);
    else if (name === "f") act("first", now);
    else if (name === "c") act("clear", now);
    draw(now);
  },

  // Used by the tests to look inside.
  peek: () => ({ screen, tick, timer, state, view, board: state ? board() : null }),
};
