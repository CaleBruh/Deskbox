// Pipes: a logic puzzle made of text.
//
// A grid of pipe pieces: straight pieces, corners, tees and end caps. One
// piece is the source, marked with a diamond. Every piece has been turned
// at random. Turn the pieces back, a quarter turn at a time, until every
// piece is joined to the source, no pipe ends in the open and there are no
// loops.
//
// Every puzzle is made here by this file. It grows a random tree of pipes
// that reaches every cell (a tree has no loops), which fixes the piece in
// each cell. Then the pieces are turned at random. A solver checks that
// there is exactly one way to turn the pieces back; if there were two, the
// grid is thrown away and another is grown.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded, dayStamp } from "../random.js";

const SAVE_STATE = "pipesState_v1";   // the puzzles in progress and the counts

// ------------------------------------------------------------------ rules

// A piece is a number made of four switches, one for each side it has a
// pipe on: 1 up, 2 right, 4 down, 8 left. A corner from up to right is
// 1 + 2 = 3, a straight piece across is 2 + 8 = 10.
const UP = 1, RIGHT = 2, DOWN = 4, LEFT = 8;
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];   // side 0 up, 1 right, 2 down, 3 left
const KINDS = ["small", "medium", "large"];
const MODES = ["small", "medium", "large", "daily"];
const SIZES = { small: { w: 5, h: 5 }, medium: { w: 7, h: 7 }, large: { w: 9, h: 7 }, daily: { w: 7, h: 7 } };
const MOST = 9999;              // counts stop here, so they always fit the screen
const MOST_TURNS = 9999;        // and so does the number of turns

// Turn a piece a quarter turn clockwise: up becomes right, right becomes
// down, down becomes left and left becomes up.
const turn = (mask) => ((mask << 1) | (mask >> 3)) & 15;
function turned(mask, times) {
  let m = mask;
  for (let k = 0; k < ((times % 4) + 4) % 4; k++) m = turn(m);
  return m;
}
const arms = (mask) => (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1);
// What kind of piece a number is. Crossings (four arms) are never made.
function kindOf(mask) {
  const n = arms(mask);
  if (n === 1) return "end";
  if (n === 2) return mask === 5 || mask === 10 ? "straight" : "corner";
  if (n === 3) return "tee";
  return "";
}

// The cell next to cell i on side s, or -1 off the edge of the grid. Cells
// are numbered along each row from 0 in the top left.
function nextTo(w, h, i, s) {
  const x = (i % w) + DX[s], y = Math.floor(i / w) + DY[s];
  return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
}

// The cells joined to the source: a cell is joined to its neighbour when
// both have a pipe on the side they share.
function joinedCells(w, h, masks, source) {
  const seen = new Array(w * h).fill(false);
  const queue = [source];
  seen[source] = true;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    for (let s = 0; s < 4; s++) {
      if (!(masks[i] & (1 << s))) continue;
      const j = nextTo(w, h, i, s);
      if (j < 0 || seen[j] || !(masks[j] & (1 << ((s + 2) % 4)))) continue;
      seen[j] = true;
      queue.push(j);
    }
  }
  return seen;
}

// Is a grid of pieces finished? Every pipe end must meet another pipe end
// (nothing open, nothing pointing off the grid), every cell must be joined
// to the source, and there must be no loop. With every end met, the number
// of joins is half the number of pipe ends; a grid of n cells that is all
// in one piece has no loop exactly when it has n - 1 joins.
function isSolved(w, h, masks, source) {
  let ends = 0;
  for (let i = 0; i < w * h; i++) {
    for (let s = 0; s < 4; s++) {
      if (!(masks[i] & (1 << s))) continue;
      const j = nextTo(w, h, i, s);
      if (j < 0 || !(masks[j] & (1 << ((s + 2) % 4)))) return false;
      ends++;
    }
  }
  return ends / 2 === w * h - 1 && joinedCells(w, h, masks, source).every(Boolean);
}

// ---- the solver

// Count the ways to turn the pieces so the grid is finished, stopping at
// two. Gives { count, answer, tries }: count is 0, 1 or 2 (two or more),
// answer is the first finished grid found, and tries is how many times it
// had to guess.
//
// How it works. Each side shared by two cells is open (a pipe crosses it),
// shut, or not known yet. Each cell keeps a list of the ways it could
// still face. Over and over: drop the ways that disagree with a side that
// is known; if every way left agrees about a side, that side is now known.
// Two more things rule a choice out: a loop of pipes, and a group of
// joined pieces with no way left to reach the rest. When nothing more can
// be worked out, it picks the cell with the fewest ways left and tries
// each in turn.
function solve(w, h, pieces) {
  const n = w * h;
  const out = { count: 0, answer: null, tries: 0 };
  if (!Array.isArray(pieces) || pieces.length !== n || !pieces.every((m) => Number.isInteger(m) && kindOf(m))) return out;
  // The ways a piece can face. A straight piece looks the same turned
  // twice, so it has only two.
  const ways = pieces.map((m) => {
    const list = [];
    for (let k = 0; k < 4; k++) { const t = turned(m, k); if (list.indexOf(t) < 0) list.push(t); }
    return list;
  });
  // side[i * 4 + s]: -1 not known, 0 shut, 1 open. The edge of the grid is
  // always shut.
  const side = new Int8Array(n * 4).fill(-1);
  for (let i = 0; i < n; i++) for (let s = 0; s < 4; s++) if (nextTo(w, h, i, s) < 0) side[i * 4 + s] = 0;
  search(w, h, ways, side, out);
  return out;
}

// Set a side for both cells that share it.
function setSide(w, h, side, i, s, v) {
  side[i * 4 + s] = v;
  const j = nextTo(w, h, i, s);
  if (j >= 0) side[j * 4 + ((s + 2) % 4)] = v;
}

// Work out all that can be worked out. Gives false if the grid cannot be
// finished from here.
function settle(w, h, ways, side) {
  const n = w * h;
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < n; i++) {
      const keep = ways[i].filter((m) => {
        for (let s = 0; s < 4; s++) {
          const v = side[i * 4 + s];
          if (v !== -1 && ((m >> s) & 1) !== v) return false;
        }
        return true;
      });
      if (!keep.length) return false;
      if (keep.length !== ways[i].length) { ways[i] = keep; changed = true; }
      let all = 15, any = 0;
      keep.forEach((m) => { all &= m; any |= m; });
      for (let s = 0; s < 4; s++) {
        if (side[i * 4 + s] !== -1) continue;
        if (all & (1 << s)) { setSide(w, h, side, i, s, 1); changed = true; }
        else if (!(any & (1 << s))) { setSide(w, h, side, i, s, 0); changed = true; }
      }
    }
  }
  // Groups of cells joined by open sides. A group with as many joins as
  // cells has a loop. A group with no side left unknown can never join the
  // rest, so it must already be the whole grid.
  const group = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (group[i] >= 0) continue;
    const queue = [i];
    group[i] = i;
    let joins = 0, loose = false;
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q];
      for (let s = 0; s < 4; s++) {
        const v = side[c * 4 + s];
        if (v === -1) loose = true;
        if (v !== 1) continue;
        joins++;
        const j = nextTo(w, h, c, s);
        if (group[j] < 0) { group[j] = i; queue.push(j); }
      }
    }
    if (joins / 2 >= queue.length) return false;
    if (!loose && queue.length < n) return false;
  }
  return true;
}

function search(w, h, ways, side, out) {
  if (!settle(w, h, ways, side)) return;
  let cell = -1, fewest = 5;
  for (let i = 0; i < ways.length; i++) {
    if (ways[i].length > 1 && ways[i].length < fewest) { fewest = ways[i].length; cell = i; }
  }
  if (cell < 0) {
    // Every piece has one way left, every side is known, and settle found
    // no loop and no group cut off: a finished grid.
    out.count++;
    if (!out.answer) out.answer = ways.map((list) => list[0]);
    return;
  }
  out.tries++;
  for (const m of ways[cell]) {
    const copy = ways.slice();
    copy[cell] = [m];
    search(w, h, copy, Int8Array.from(side), out);
    if (out.count >= 2) return;
  }
}

// ---- making a puzzle

// Grow a random tree of pipes from the source until it reaches every cell.
// Each step joins one cell already in the tree to a neighbour that is not.
// No piece may get a fourth arm, since there are no crossing pieces. Gives
// the piece in each cell, or null if the tree got stuck (it is then simply
// grown again).
function growTree(w, h, source, rng) {
  const n = w * h, masks = new Array(n).fill(0), inTree = new Array(n).fill(false);
  inTree[source] = true;
  for (let count = 1; count < n; count++) {
    const choices = [];
    for (let i = 0; i < n; i++) {
      if (!inTree[i] || arms(masks[i]) >= 3) continue;
      for (let s = 0; s < 4; s++) {
        const j = nextTo(w, h, i, s);
        if (j >= 0 && !inTree[j]) choices.push([i, s, j]);
      }
    }
    if (!choices.length) return null;
    const [i, s, j] = rng.pick(choices);
    masks[i] |= 1 << s;
    masks[j] |= 1 << ((s + 2) % 4);
    inTree[j] = true;
  }
  return masks;
}

// The fewest quarter turns that bring each piece from how it faces now to
// how it faces in the answer, added up.
function turnsNeeded(pieces, rots) {
  let total = 0;
  for (let i = 0; i < pieces.length; i++) {
    const now = turned(pieces[i], rots[i]);
    let k = 0;
    while (k < 4 && turned(now, k) !== pieces[i]) k++;
    total += k;
  }
  return total;
}

const TRIES = 300;     // trees to grow before settling for a smaller grid

// Make a puzzle. It grows trees until the solver finds exactly one way to
// turn the pieces. Each piece then gets turned 0 to 3 times at random
// (turned again if the grid happens to look finished, or needs very few
// turns). If no tree in many is right, which has never been seen, it makes
// a puzzle of the next smaller size instead, so a puzzle always comes back.
function makePuzzle(kind, rng) {
  const name = SIZES[kind] ? kind : "small";
  const { w, h } = SIZES[name];
  const n = w * h, source = Math.floor(h / 2) * w + Math.floor(w / 2);
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const pieces = growTree(w, h, source, rng);
    if (!pieces) continue;
    const proof = solve(w, h, pieces);
    if (proof.count !== 1) continue;
    let rots = null;
    for (let mix = 0; mix < 20; mix++) {
      rots = pieces.map(() => rng.int(4));
      if (turnsNeeded(pieces, rots) >= n) break;
    }
    // No piece looks the same after one quarter turn, so this makes sure
    // the grid never starts finished.
    if (!turnsNeeded(pieces, rots)) rots[0] = 1;
    return { kind: name, w, h, source, pieces, rots, fewest: turnsNeeded(pieces, rots), tries: attempt + 1 };
  }
  // Never seen to happen: fall back to a smaller grid.
  if (name !== "small") { const made = makePuzzle(name === "large" ? "medium" : "small", rng); made.fallback = true; return made; }
  return plainPuzzle(rng);
}

// The last resort: a single row of pipes, which has only one answer.
function plainPuzzle(rng) {
  const w = 5, h = 5, pieces = [];
  // A comb: a pipe along the top row, with a straight pipe hanging down
  // from each cell of it to the bottom.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0;
    if (y === 0) { if (x > 0) m |= LEFT; if (x < w - 1) m |= RIGHT; m |= DOWN; }
    else { m |= UP; if (y < h - 1) m |= DOWN; }
    pieces.push(m);
  }
  const rots = pieces.map(() => 1 + rng.int(3));
  return { kind: "small", w, h, source: 2, pieces, rots, fewest: turnsNeeded(pieces, rots), tries: 0, fallback: true };
}

// A puzzle being played. "rots" is how many quarter turns each piece is
// away from the answer, "start" how it began, and "history" the cells
// turned so far, in order (so they can be undone).
function newPuzzle(mode, day, made) {
  return {
    mode, day, kind: made.kind, w: made.w, h: made.h, source: made.source,
    pieces: made.pieces.slice(), start: made.rots.slice(), rots: made.rots.slice(),
    history: [], fewest: made.fewest, done: false,
  };
}
const kindPuzzle = (kind, rng) => newPuzzle(kind, "", makePuzzle(kind, rng));
// Today's puzzle is made from the date, so it is the same all day.
const dailyPuzzle = (day) => newPuzzle("daily", day, makePuzzle("daily", seeded("pipes:" + day)));

// How each piece faces now.
const masksOf = (p) => p.pieces.map((m, i) => turned(m, p.rots[i]));
const turnsOf = (p) => p.history.length;
const joinedCount = (p) => joinedCells(p.w, p.h, masksOf(p), p.source).filter(Boolean).length;
const check = (p) => { p.done = isSolved(p.w, p.h, masksOf(p), p.source); return p.done; };

// The player's move: turn one piece a quarter turn clockwise. Gives true
// if it turned. Nothing turns once the puzzle is solved.
function turnCell(p, i) {
  if (p.done || !Number.isInteger(i) || i < 0 || i >= p.w * p.h || p.history.length >= MOST_TURNS) return false;
  p.rots[i] = (p.rots[i] + 1) % 4;
  p.history.push(i);
  check(p);
  return true;
}
// Take the last turn back.
function undo(p) {
  if (p.done || !p.history.length) return false;
  const i = p.history.pop();
  p.rots[i] = (p.rots[i] + 3) % 4;
  return true;
}
// Back to how the puzzle began.
function restart(p) {
  if (p.done) return false;
  p.rots = p.start.slice();
  p.history = [];
  return true;
}

// ---- saving

const HEX = "0123456789abcdef";
function toSave(p) {
  if (!p) return null;
  return {
    mode: p.mode, day: p.day, kind: p.kind, source: p.source,
    pieces: p.pieces.map((m) => HEX[m]).join(""), start: p.start.join(""), history: p.history.slice(),
  };
}
// A saved puzzle, checked all over and played back to where it was. Null
// if it is damaged, is not the kind asked for, or does not have exactly
// one answer.
function fromSave(s, mode) {
  if (!s || typeof s !== "object" || s.mode !== mode || MODES.indexOf(mode) < 0) return null;
  // The size comes from the kind of puzzle saved. It is usually the mode's
  // own, but a puzzle that fell back to a smaller size keeps that size.
  if (typeof s.kind !== "string" || !SIZES.hasOwnProperty(s.kind)) return null;
  const { w, h } = SIZES[s.kind], n = w * h;
  if (mode === "daily" && (typeof s.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s.day))) return null;
  if (typeof s.pieces !== "string" || !new RegExp("^[0-9a-f]{" + n + "}$").test(s.pieces)) return null;
  if (typeof s.start !== "string" || !new RegExp("^[0-3]{" + n + "}$").test(s.start)) return null;
  if (!Number.isInteger(s.source) || s.source < 0 || s.source >= n) return null;
  if (!Array.isArray(s.history) || s.history.length > MOST_TURNS) return null;
  const pieces = s.pieces.split("").map((c) => HEX.indexOf(c));
  const proof = solve(w, h, pieces);
  if (proof.count !== 1 || proof.answer.join() !== pieces.join()) return null;
  const rots = s.start.split("").map(Number);
  const p = newPuzzle(mode, mode === "daily" ? s.day : "", { kind: s.kind, w, h, source: s.source, pieces, rots, fewest: turnsNeeded(pieces, rots) });
  if (check(p)) return null;                // a puzzle that starts solved is not a puzzle
  for (const i of s.history) if (!turnCell(p, i)) return null;
  return p;
}

function tidyCounts(saved) {
  const out = {};
  MODES.forEach((m) => {
    const v = saved && typeof saved === "object" ? Math.floor(Number(saved[m])) : 0;
    out[m] = Number.isFinite(v) && v > 0 ? Math.min(v, MOST) : 0;
  });
  return out;
}

// Everything that is saved, made safe to use. "day" is today's date:
// yesterday's daily puzzle is not kept.
function readState(saved, day) {
  const s = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const slots = s.slots && typeof s.slots === "object" ? s.slots : {};
  const state = { on: MODES.indexOf(s.on) >= 0 ? s.on : "small", slots: {}, solved: tidyCounts(s.solved), fewest: tidyCounts(s.fewest) };
  MODES.forEach((m) => { state.slots[m] = fromSave(slots[m], m); });
  if (state.slots.daily && state.slots.daily.day !== day) state.slots.daily = null;
  return state;
}
function writeState(state) {
  const slots = {};
  MODES.forEach((m) => { slots[m] = toSave(state.slots[m]); });
  return { on: state.on, slots, solved: state.solved, fewest: state.fewest };
}

export const rules = {
  UP, RIGHT, DOWN, LEFT, KINDS, MODES, SIZES, MOST, MOST_TURNS,
  turn, turned, arms, kindOf, nextTo, joinedCells, isSolved, solve, growTree, turnsNeeded,
  makePuzzle, plainPuzzle, newPuzzle, kindPuzzle, dailyPuzzle, masksOf, turnsOf, joinedCount,
  turnCell, undo, restart, toSave, fromSave, tidyCounts, readState, writeState,
};

// ------------------------------------------------------------ the screen
const ROWS = 20;
const ROW_INFO = 1;
const ROW_GRID = 3;            // the grid: rows 3 to 15 at its tallest
const ROW_SAYS = 17, ROW_HINT = 18, ROW_BUTTONS = 19;
const CELL_W = 5;              // each piece is 5 characters wide and 2 rows tall
const SOLVED = "#ffd84d";
const BUTTONS = [
  { name: "undo", col: 0 }, { name: "restart", col: 6 }, { name: "small", col: 16 },
  { name: "medium", col: 23 }, { name: "large", col: 31 }, { name: "daily", col: 38 }, { name: "new", col: 45 },
];

// The middle of each piece. Light lines normally, heavy lines for the
// piece under the cursor. End caps are a round dot: filled when joined to
// the source, hollow when not, and square under the cursor.
const LIGHT = { 5: "│", 10: "─", 3: "└", 6: "┌", 12: "┐", 9: "┘", 7: "├", 14: "┬", 13: "┤", 11: "┴" };
const HEAVY = { 5: "┃", 10: "━", 3: "┗", 6: "┏", 12: "┓", 9: "┛", 7: "┣", 14: "┳", 13: "┫", 11: "┻" };

let screen = null, rng = null;
let state = null;        // { on, slots, solved, fewest }: see readState
let view = null;

const today = () => dayStamp(new Date(Date.now()));
const current = () => state.slots[state.on];
const keep = () => save(SAVE_STATE, writeState(state));

// Make sure there is a puzzle to show for the kind that is chosen.
function ready() {
  if (state.on === "daily") {
    if (!state.slots.daily || state.slots.daily.day !== today()) {
      if (state.slots.daily) view.says = "a new day, a new daily puzzle";
      state.slots.daily = dailyPuzzle(today());
    }
  } else if (!state.slots[state.on]) {
    state.slots[state.on] = kindPuzzle(state.on, rng);
  }
  const p = current();
  if (view.at >= p.w * p.h) view.at = p.source;
}

function switchTo(mode) {
  if (mode === state.on) return;
  state.on = mode;
  view.says = "";
  view.at = -1;
  ready();
  view.at = current().source;
}

// Turn the piece under the cursor.
function turnHere() {
  const p = current();
  if (p.done) return;
  if (turnsOf(p) >= MOST_TURNS) { view.says = "that is " + MOST_TURNS + " turns: undo or restart"; return; }
  turnCell(p, view.at);
  view.says = "";
  if (p.done) {
    state.solved[state.on] = Math.min(MOST, state.solved[state.on] + 1);
    if (turnsOf(p) <= p.fewest) state.fewest[state.on] = Math.min(MOST, state.fewest[state.on] + 1);
  }
}

function act(name) {
  if (!name || view.paused) return;
  const p = current();
  const asked = view.confirm;
  view.confirm = "";
  if (name.indexOf("cell:") === 0) {
    view.at = Number(name.slice(5));
    turnHere();
  } else if (name === "undo") {
    if (p.done) view.says = "this puzzle is finished";
    else view.says = undo(p) ? "" : "nothing to undo";
  } else if (name === "restart") {
    if (p.done) view.says = "this puzzle is finished";
    else if (!turnsOf(p)) view.says = "nothing to restart";
    // Restart cannot be undone, so it is asked for twice.
    else if (asked !== "restart") { view.confirm = "restart"; view.says = "press restart again to go back to the start"; return; }
    else { restart(p); view.says = "back to the start"; }
  } else if (name === "new") {
    if (state.on === "daily") { view.says = p.done ? "done for today. a new one comes tomorrow" : "today's puzzle is the same all day"; return; }
    // A puzzle you have begun is not thrown away by one stray press.
    if (turnsOf(p) && !p.done && asked !== "new") { view.confirm = "new"; view.says = "press new again to leave this puzzle"; return; }
    state.slots[state.on] = kindPuzzle(state.on, rng);
    view.at = current().source;
    view.says = "";
  } else if (MODES.indexOf(name) >= 0) {
    switchTo(name);
  } else return;
  keep();
}

function tick() {}    // nothing moves by itself in this game

// Where the grid is drawn: in the middle, rows 3 to 15 for the tallest.
function gridSpot(p) {
  return { left: Math.floor((screen.cols - p.w * CELL_W) / 2), top: ROW_GRID + (7 - p.h) };
}

function draw() {
  if (!screen) return;
  screen.clear();
  const p = current();
  const masks = masksOf(p), joined = joinedCells(p.w, p.h, masks, p.source);
  const n = p.w * p.h, count = joined.filter(Boolean).length;
  screen.line(0, "PIPES", p.mode === "daily" ? "daily " + p.day : p.kind + "  " + p.w + " by " + p.h);
  screen.put(0, ROW_INFO, "turns " + turnsOf(p) + "  fewest " + p.fewest);
  const c = state.solved;
  screen.line(ROW_INFO, "", "joined " + count + " of " + n, true);

  const { left, top } = gridSpot(p);
  const lookOf = (i) => (p.done ? SOLVED : joined[i] ? false : true);
  for (let i = 0; i < n; i++) {
    const m = masks[i], col = left + (i % p.w) * CELL_W, row = top + Math.floor(i / p.w) * 2;
    const here = i === view.at && !p.done, look = lookOf(i);
    const flat = here ? "━━" : "──";
    if (m & LEFT) screen.put(col, row, flat, look);
    if (m & RIGHT) screen.put(col + 3, row, flat, look);
    let mid;
    if (i === p.source) mid = "◆";
    else if (arms(m) === 1) mid = here ? (joined[i] ? "■" : "□") : (joined[i] ? "●" : "○");
    else mid = (here ? HEAVY : LIGHT)[m] || "?";
    screen.put(col + 2, row, mid, look);
    // The row below a piece holds the pipe going down from it and the pipe
    // coming up from the piece below, each half its own.
    if (Math.floor(i / p.w) < p.h - 1) {
      const below = i + p.w, top2 = !!(m & DOWN), bottom = !!(masks[below] & UP);
      const hTop = here, hBottom = below === view.at && !p.done;
      let ch = "";
      if (top2 && bottom) ch = hTop && hBottom ? "┃" : hTop ? "╿" : hBottom ? "╽" : "│";
      else if (top2) ch = hTop ? "╹" : "╵";
      else if (bottom) ch = hBottom ? "╻" : "╷";
      if (ch) screen.put(col + 2, row + 1, ch, top2 ? look : lookOf(below));
    }
    screen.area("cell:" + i, col, row, CELL_W, 2);
  }

  let says = view.says, hint = "";
  if (view.paused) says = "paused until you are back on the desktop";
  else if (p.done) {
    says = "solved in " + turnsOf(p) + " turns. the fewest was " + p.fewest;
    hint = p.mode === "daily" ? "daily puzzles solved: " + c.daily + ". a new one tomorrow" : "space for a new puzzle.  solved " + c[p.kind] + " " + p.kind;
    // A key pressed on a solved puzzle has something to say. It goes on
    // the hint row, so the result stays on screen.
    if (view.says) hint = view.says;
  } else if (!says && !turnsOf(p)) says = "join every piece to the source ◆";
  if (!hint && !p.done) hint = "arrows move, space turns.  u undo  r restart";
  screen.put(0, ROW_SAYS, says, false);
  screen.put(0, ROW_HINT, hint, true);

  // The buttons. The kind of puzzle on screen is in brackets.
  BUTTONS.forEach((b) => {
    const kind = MODES.indexOf(b.name) >= 0, on = b.name === state.on;
    let faint = kind ? !on : false;
    if (b.name === "undo" || b.name === "restart") faint = p.done || !turnsOf(p);
    if (b.name === "new") faint = p.mode === "daily";
    screen.put(b.col, ROW_BUTTONS, b.name, faint);
    if (on) { screen.put(b.col - 1, ROW_BUTTONS, "["); screen.put(b.col + b.name.length, ROW_BUTTONS, "]"); }
    screen.area(b.name, b.col - (kind ? 1 : 0), ROW_BUTTONS, b.name.length + (kind ? 2 : 0));
  });
  screen.flush();
}

export const pipes = {
  id: "pipes",
  title: "Pipes",
  rows: ROWS,
  rules,

  start(root) {
    rng = fresh();
    view = { at: 0, says: "", confirm: "", paused: false };
    state = readState(load(SAVE_STATE, null), today());
    // A size whose puzzle was already solved makes way for a new one.
    KINDS.forEach((m) => { if (state.slots[m] && state.slots[m].done) state.slots[m] = null; });
    ready();
    view.at = current().source;
    keep();
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { act(name); draw(); });
    draw();
  },

  stop() {
    if (state) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. There is no clock in this game, so pausing only
  // saves the puzzle and says so.
  pause() {
    if (!screen || view.paused) return;
    keep();
    view.paused = true;
    draw();
  },
  resume() {
    if (!screen || !view.paused) return;
    view.paused = false;
    ready();
    draw();
  },

  // The arrow keys move the cursor and Space turns the piece under it.
  // U undoes a turn and R starts the puzzle again (pressed twice). S, M and L choose the
  // size and D is today's puzzle; N is a new puzzle. Once solved, Space or
  // Enter gives a new puzzle.
  key(name) {
    if (!screen || view.paused) return;
    const p = current();
    const x = view.at % p.w, y = Math.floor(view.at / p.w);
    const was = view.confirm;
    view.confirm = "";
    if (name === "left" || name === "right" || name === "up" || name === "down") {
      if (name === "left" && x > 0) view.at--;
      else if (name === "right" && x < p.w - 1) view.at++;
      else if (name === "up" && y > 0) view.at -= p.w;
      else if (name === "down" && y < p.h - 1) view.at += p.w;
    } else if (name === "space" || name === "enter") {
      if (p.done) act("new");
      else if (name === "space") { turnHere(); keep(); }
    } else {
      view.confirm = was;          // only the next press of the same key counts
      if (name === "u") act("undo");
      else if (name === "r") act("restart");
      else if (name === "n") act("new");
      else if (name === "s") act("small");
      else if (name === "m") act("medium");
      else if (name === "l") act("large");
      else if (name === "d") act("daily");
      else view.confirm = "";
    }
    draw();
  },

  // Used by the checks to look inside.
  peek: () => ({ screen, tick, timer: null, state, view, puzzle: state ? current() : null }),
};
