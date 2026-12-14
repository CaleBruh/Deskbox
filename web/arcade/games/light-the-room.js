// Light the Room: a logic puzzle made of text.
//
// A room seen from above: floor cells and wall cells. Put lamps on floor
// cells. A lamp lights its own cell and every floor cell in a straight line
// up, down, left and right, until a wall stops the light. The room is done
// when:
//   - every floor cell is lit,
//   - no lamp shines on another lamp,
//   - a wall with a number has exactly that many lamps next to it (above,
//     below, left and right).
//
// Every room is made here by this file. It scatters walls, puts lamps down
// until everything is lit, writes on each wall how many lamps touch it,
// and then rubs numbers out one at a time for as long as the solver still
// finds exactly one way to place the lamps.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded, dayStamp } from "../random.js";

const SAVE_STATE = "lightTheRoomState_v1";   // the rooms in progress and the counts

// ------------------------------------------------------------------ rules

// A room is a list of cells, numbered along each row from 0 in the top
// left. Each cell is one of:
//   FLOOR (-2)   a floor cell, where a lamp may go
//   WALL (-1)    a wall with no number
//   0 to 4       a wall with that number on it
const FLOOR = -2, WALL = -1;
// What the player has put on a floor cell.
const NONE = 0, LAMP = 1, MARK = 2;
const KINDS = ["small", "medium", "large"];
const MODES = ["small", "medium", "large", "daily"];
const SIZES = { small: { w: 7, h: 7 }, medium: { w: 9, h: 9 }, large: { w: 11, h: 9 }, daily: { w: 9, h: 9 } };
const MOST = 9999;              // counts stop here, so they always fit the screen
const MOST_MOVES = 9999;
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

const isWall = (c) => c !== FLOOR;

function nextTo(w, h, i, s) {
  const x = (i % w) + DX[s], y = Math.floor(i / w) + DY[s];
  return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
}

// The "lines" of a room: each run of floor cells along a row or down a
// column, from wall (or edge) to wall. A lamp lights exactly the two lines
// it stands in. Gives { lines, across, down }: across[i] and down[i] are
// the numbers of the two lines that cell i is in (-1 for a wall).
function linesOf(w, h, cells) {
  const lines = [], across = new Array(w * h).fill(-1), down = new Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (isWall(cells[i])) continue;
      if (x === 0 || isWall(cells[i - 1])) lines.push([]);
      lines[lines.length - 1].push(i);
      across[i] = lines.length - 1;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      const i = y * w + x;
      if (isWall(cells[i])) continue;
      if (y === 0 || isWall(cells[i - w])) lines.push([]);
      lines[lines.length - 1].push(i);
      down[i] = lines.length - 1;
    }
  }
  return { lines, across, down };
}

// Everything about a room with lamps in it. "lamps" is a list with 1 where
// there is a lamp. Gives:
//   lit       true for every floor cell that is lit
//   unlit     how many floor cells are not lit
//   seen      the lamps that shine on another lamp
//   count     for each numbered wall, how many lamps are next to it
//   over      the numbered walls with too many lamps next to them
//   short     the numbered walls with too few
//   solved    true if the room is done
function lookAt(w, h, cells, lamps) {
  const n = w * h, { lines, across, down } = linesOf(w, h, cells);
  const inLine = lines.map((line) => line.filter((i) => lamps[i]).length);
  const lit = new Array(n).fill(false), seen = [], count = {}, over = [], short = [];
  let unlit = 0;
  for (let i = 0; i < n; i++) {
    if (isWall(cells[i])) continue;
    lit[i] = inLine[across[i]] > 0 || inLine[down[i]] > 0;
    if (!lit[i]) unlit++;
    if (lamps[i] && (inLine[across[i]] > 1 || inLine[down[i]] > 1)) seen.push(i);
  }
  for (let i = 0; i < n; i++) {
    if (cells[i] < 0) continue;
    let k = 0;
    for (let s = 0; s < 4; s++) { const j = nextTo(w, h, i, s); if (j >= 0 && lamps[j]) k++; }
    count[i] = k;
    if (k > cells[i]) over.push(i);
    if (k < cells[i]) short.push(i);
  }
  const wallLamp = lamps.some((v, i) => v && isWall(cells[i]));
  return { lit, unlit, seen, count, over, short, solved: !wallLamp && unlit === 0 && !seen.length && !over.length && !short.length };
}

// ---- the solver

// Count the ways to place lamps that finish the room, stopping at two.
// Gives { count, answer, tries }: count is 0, 1 or 2 (two or more), answer
// is the first one found (1 where a lamp goes), and tries is how many times
// it had to guess.
//
// How it works. Each floor cell is "lamp", "no lamp" or not known yet.
// Over and over it uses three plain rules:
//   - a line with a lamp in it can have no other lamp;
//   - a numbered wall that has all its lamps needs no more next to it, and
//     one with only just enough free cells next to it needs a lamp in each;
//   - a cell that is not lit, and has only one cell left that could light
//     it, needs a lamp there.
// When the rules run out, it takes the cell that is hardest to light and
// tries one of the cells that could light it: first with a lamp, then
// without.
function solve(w, h, cells) {
  const out = { count: 0, answer: null, tries: 0 };
  const n = w * h;
  if (!Array.isArray(cells) || cells.length !== n || !cells.every((c) => Number.isInteger(c) && c >= FLOOR && c <= 4)) return out;
  const room = Object.assign({ w, h, cells, n }, linesOf(w, h, cells));
  const val = new Int8Array(n).fill(-1);          // -1 not known, 0 no lamp, 1 lamp
  for (let i = 0; i < n; i++) if (isWall(cells[i])) val[i] = 0;
  search(room, val, out);
  return out;
}

// Work out all that the rules give. Gives false if the room cannot be
// finished from here.
function settle(room, val) {
  const { w, h, cells, n, lines, across, down } = room;
  for (let changed = true; changed;) {
    changed = false;
    // A line may hold one lamp at most.
    for (const line of lines) {
      let lamps = 0;
      for (const i of line) if (val[i] === 1) lamps++;
      if (lamps > 1) return false;
      if (lamps === 1) for (const i of line) if (val[i] === -1) { val[i] = 0; changed = true; }
    }
    // Numbered walls.
    for (let i = 0; i < n; i++) {
      if (cells[i] < 0) continue;
      let lamps = 0, free = 0;
      for (let s = 0; s < 4; s++) {
        const j = nextTo(w, h, i, s);
        if (j < 0) continue;
        if (val[j] === 1) lamps++;
        else if (val[j] === -1) free++;
      }
      if (lamps > cells[i] || lamps + free < cells[i]) return false;
      if (free && (lamps === cells[i] || lamps + free === cells[i])) {
        const fill = lamps === cells[i] ? 0 : 1;
        for (let s = 0; s < 4; s++) { const j = nextTo(w, h, i, s); if (j >= 0 && val[j] === -1) val[j] = fill; }
        changed = true;
      }
    }
    // Every floor cell must be lit by something.
    for (let i = 0; i < n; i++) {
      if (isWall(cells[i])) continue;
      const a = lines[across[i]], d = lines[down[i]];
      if (a.some((j) => val[j] === 1) || d.some((j) => val[j] === 1)) continue;
      let ways = 0, way = -1;
      for (const j of a) if (val[j] === -1) { ways++; way = j; }
      for (const j of d) if (val[j] === -1 && j !== i) { ways++; way = j; }
      if (!ways) return false;
      if (ways === 1) { val[way] = 1; changed = true; }
    }
  }
  return true;
}

function search(room, val, out) {
  if (!settle(room, val)) return;
  const { cells, n, lines, across, down } = room;
  // The unlit cell with the fewest cells left that could light it.
  let pick = -1, fewest = Infinity;
  for (let i = 0; i < n; i++) {
    if (isWall(cells[i])) continue;
    const a = lines[across[i]], d = lines[down[i]];
    if (a.some((j) => val[j] === 1) || d.some((j) => val[j] === 1)) continue;
    let first = -1, ways = 0;
    for (const j of a.concat(d)) if (val[j] === -1) { ways++; if (first < 0) first = j; }
    if (ways < fewest) { fewest = ways; pick = first; }
  }
  // Everything is lit. Any cell still not known could only be "no lamp"
  // (it is lit, so a lamp there would shine on another), but a numbered
  // wall may still want one, so those are tried as well.
  if (pick < 0) for (let i = 0; i < n; i++) if (val[i] === -1) { pick = i; break; }
  if (pick < 0) {
    out.count++;
    if (!out.answer) out.answer = Array.from(val, (v, i) => (isWall(cells[i]) ? 0 : v));
    return;
  }
  out.tries++;
  for (const v of [1, 0]) {
    const copy = Int8Array.from(val);
    copy[pick] = v;
    search(room, copy, out);
    if (out.count >= 2) return;
  }
}

// ---- making a room

// Scatter walls. Each wall has a partner on the far side of the room (the
// room looks the same turned upside down), which makes the rooms look
// planned rather than messy.
function scatterWalls(w, h, share, rng) {
  const n = w * h, cells = new Array(n).fill(FLOOR);
  for (let i = 0; i <= (n - 1) / 2; i++) {
    if (rng.next() < share) { cells[i] = WALL; cells[n - 1 - i] = WALL; }
  }
  return cells;
}

// Put lamps down until the room is lit: pick any cell still in the dark
// and put a lamp on it. A cell in the dark is not in line with any lamp,
// so a lamp there can never shine on another one.
function placeLamps(w, h, cells, rng) {
  const lamps = new Array(w * h).fill(0);
  for (;;) {
    const { lit } = lookAt(w, h, cells, lamps);
    const dark = [];
    for (let i = 0; i < w * h; i++) if (!isWall(cells[i]) && !lit[i]) dark.push(i);
    if (!dark.length) return lamps;
    lamps[rng.pick(dark)] = 1;
  }
}

const TRIES = 200;           // rooms to try before settling for an easier one

// Make a room. It keeps scattering walls until, with every wall numbered,
// there is exactly one way to place the lamps. Then it rubs numbers out in
// a random order, keeping each one only if the room would have two answers
// without it. If no room in many works (never seen), it gives the room
// with every wall numbered, which is easier but still has one answer.
function makePuzzle(kind, rng) {
  const name = SIZES[kind] ? kind : "small";
  const { w, h } = SIZES[name], n = w * h;
  let solves = 0;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const cells = scatterWalls(w, h, 0.2 + rng.next() * 0.08, rng);
    const floor = cells.filter((c) => c === FLOOR).length;
    if (floor < n * 0.6) continue;
    const lamps = placeLamps(w, h, cells, rng);
    // Write on every wall that touches the floor how many lamps it touches.
    for (let i = 0; i < n; i++) {
      if (cells[i] !== WALL) continue;
      let touches = false, k = 0;
      for (let s = 0; s < 4; s++) {
        const j = nextTo(w, h, i, s);
        if (j >= 0 && cells[j] === FLOOR) { touches = true; if (lamps[j]) k++; }
      }
      if (touches) cells[i] = k;
    }
    solves++;
    const first = solve(w, h, cells);
    if (first.count !== 1 || first.tries > 0) continue;
    solves += rubOut(w, h, cells, rng);
    return { kind: name, w, h, cells, answer: lamps, tries: attempt + 1, solves };
  }
  return plainPuzzle(name, rng);
}

// Rub numbers out in a random order. A number stays only if, without it,
// the room would have more than one answer or could no longer be solved
// by the plain rules alone (with no guessing). Gives how many times the
// solver was asked.
function rubOut(w, h, cells, rng) {
  let solves = 0;
  for (const i of rng.shuffle(cells.map((c, k) => k))) {
    if (cells[i] < 0) continue;
    const was = cells[i];
    cells[i] = WALL;
    solves++;
    const s = solve(w, h, cells);
    if (s.count !== 1 || s.tries > 0) cells[i] = was;
  }
  return solves;
}

// The last resort, never seen to be needed: an easy room. Every other
// column is a wall from top to bottom, and the lamps are along the top
// row. With every wall numbered there is one answer: the walls below the
// top row all say 0, so the only place left for each column's lamp is
// the top. Then numbers are rubbed out as usual.
function plainPuzzle(kind, rng) {
  const name = SIZES[kind] ? kind : "small";
  const { w, h } = SIZES[name], n = w * h, cells = new Array(n).fill(FLOOR), lamps = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const x = i % w, y = Math.floor(i / w);
    if (x % 2) cells[i] = y === 0 ? 2 : 0;
    else if (y === 0) lamps[i] = 1;
  }
  rubOut(w, h, cells, rng || seeded("light-the-room:plain:" + name));
  return { kind: name, w, h, cells, answer: lamps, tries: 0, solves: 0, fallback: true };
}

// A room being played. "marks" says what is on each cell (NONE, LAMP or
// MARK) and "history" every change made, so it can be undone: each entry
// is the cell times 3 plus what was on it before.
function newPuzzle(mode, day, made) {
  return { mode, day, kind: made.kind, w: made.w, h: made.h, cells: made.cells.slice(), marks: new Array(made.w * made.h).fill(NONE), history: [], done: false };
}
const kindPuzzle = (kind, rng) => newPuzzle(kind, "", makePuzzle(kind, rng));
// Today's room is made from the date, so it is the same all day.
const dailyPuzzle = (day) => newPuzzle("daily", day, makePuzzle("daily", seeded("light-the-room:" + day)));

const lampsOf = (p) => p.marks.map((m) => (m === LAMP ? 1 : 0));
const viewOf = (p) => lookAt(p.w, p.h, p.cells, lampsOf(p));
const movesOf = (p) => p.history.length;

// The player's move: put "what" (NONE, LAMP or MARK) on floor cell i.
// Gives true if anything changed. Nothing changes once the room is done.
function setMark(p, i, what) {
  if (p.done || !Number.isInteger(i) || i < 0 || i >= p.w * p.h || isWall(p.cells[i])) return false;
  if (what !== NONE && what !== LAMP && what !== MARK) return false;
  if (p.marks[i] === what || p.history.length >= MOST_MOVES) return false;
  p.history.push(i * 3 + p.marks[i]);
  p.marks[i] = what;
  p.done = viewOf(p).solved;
  return true;
}
// Space: a lamp if there is none, otherwise take the lamp away.
const toggleLamp = (p, i) => setMark(p, i, p.marks[i] === LAMP ? NONE : LAMP);
// X: a mark saying "no lamp here", or take the mark away.
const toggleMark = (p, i) => setMark(p, i, p.marks[i] === MARK ? NONE : MARK);
function undo(p) {
  if (p.done || !p.history.length) return false;
  const e = p.history.pop();
  p.marks[Math.floor(e / 3)] = e % 3;
  return true;
}
function restart(p) {
  if (p.done) return false;
  p.marks = p.marks.map(() => NONE);
  p.history = [];
  return true;
}

// ---- saving

// A room is saved as text: "." floor, "#" a wall, a digit a numbered wall.
const roomText = (cells) => cells.map((c) => (c === FLOOR ? "." : c === WALL ? "#" : String(c))).join("");
const roomFrom = (text) => text.split("").map((ch) => (ch === "." ? FLOOR : ch === "#" ? WALL : Number(ch)));

function toSave(p) {
  if (!p) return null;
  return { mode: p.mode, day: p.day, kind: p.kind, cells: roomText(p.cells), marks: p.marks.join(""), history: p.history.slice() };
}
// A saved room, checked all over. Null if it is damaged, is not the kind
// asked for, or does not have exactly one answer.
function fromSave(s, mode) {
  if (!s || typeof s !== "object" || s.mode !== mode || MODES.indexOf(mode) < 0) return null;
  if (typeof s.kind !== "string" || !SIZES.hasOwnProperty(s.kind)) return null;
  const { w, h } = SIZES[s.kind], n = w * h;
  if (mode === "daily" && (typeof s.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s.day))) return null;
  if (typeof s.cells !== "string" || !new RegExp("^[.#0-4]{" + n + "}$").test(s.cells)) return null;
  if (typeof s.marks !== "string" || !new RegExp("^[012]{" + n + "}$").test(s.marks)) return null;
  const cells = roomFrom(s.cells), marks = s.marks.split("").map(Number);
  if (marks.some((m, i) => m && isWall(cells[i]))) return null;
  if (solve(w, h, cells).count !== 1) return null;
  const p = newPuzzle(mode, mode === "daily" ? s.day : "", { kind: s.kind, w, h, cells });
  p.marks = marks;
  // The history only matters for undo: if any of it is wrong, it is dropped
  // and the room itself is kept.
  const fine = Array.isArray(s.history) && s.history.length <= MOST_MOVES &&
    s.history.every((e) => Number.isInteger(e) && e >= 0 && e < n * 3 && !isWall(cells[Math.floor(e / 3)]));
  p.history = fine ? s.history.slice() : [];
  p.done = viewOf(p).solved;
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
// yesterday's daily room is not kept.
function readState(saved, day) {
  const s = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const slots = s.slots && typeof s.slots === "object" ? s.slots : {};
  const state = { on: MODES.indexOf(s.on) >= 0 ? s.on : "small", slots: {}, solved: tidyCounts(s.solved) };
  MODES.forEach((m) => { state.slots[m] = fromSave(slots[m], m); });
  if (state.slots.daily && state.slots.daily.day !== day) state.slots.daily = null;
  return state;
}
function writeState(state) {
  const slots = {};
  MODES.forEach((m) => { slots[m] = toSave(state.slots[m]); });
  return { on: state.on, slots, solved: state.solved };
}

export const rules = {
  FLOOR, WALL, NONE, LAMP, MARK, KINDS, MODES, SIZES, MOST, MOST_MOVES,
  nextTo, linesOf, lookAt, solve, scatterWalls, placeLamps, makePuzzle, plainPuzzle,
  newPuzzle, kindPuzzle, dailyPuzzle, lampsOf, viewOf, movesOf, setMark, toggleLamp, toggleMark,
  undo, restart, roomText, roomFrom, toSave, fromSave, tidyCounts, readState, writeState,
};

// ------------------------------------------------------------ the screen
const ROWS = 19;
const ROW_INFO = 1;
const ROW_FRAME = 3;           // the frame's top edge at its tallest; the room is below it
const ROW_SAYS = 16, ROW_HINT = 17, ROW_BUTTONS = 18;
const LIT = "#ffe28a", LAMP_LOOK = "#ffd84d", WRONG = "#ff6470", SOLVED = "#ffd84d";
const BUTTONS = [
  { name: "undo", col: 0 }, { name: "restart", col: 6 }, { name: "small", col: 16 },
  { name: "medium", col: 23 }, { name: "large", col: 31 }, { name: "daily", col: 38 }, { name: "new", col: 45 },
];

let screen = null, rng = null;
let state = null;        // { on, slots, solved }: see readState
let view = null;

const today = () => dayStamp(new Date(Date.now()));
const current = () => state.slots[state.on];
const keep = () => save(SAVE_STATE, writeState(state));

// The first floor cell, for the cursor to start on.
const firstFloor = (p) => Math.max(0, p.cells.indexOf(FLOOR));

function ready() {
  if (state.on === "daily") {
    if (!state.slots.daily || state.slots.daily.day !== today()) {
      if (state.slots.daily) view.says = "a new day, a new daily room";
      state.slots.daily = dailyPuzzle(today());
    }
  } else if (!state.slots[state.on]) {
    state.slots[state.on] = kindPuzzle(state.on, rng);
  }
  const p = current();
  if (view.at < 0 || view.at >= p.w * p.h) view.at = firstFloor(p);
}

function switchTo(mode) {
  if (mode === state.on) return;
  state.on = mode;
  view.says = "";
  view.at = -1;
  ready();
}

// A change made on the cell under the cursor.
function change(fn) {
  const p = current();
  if (p.done) return;
  if (isWall(p.cells[view.at])) { view.says = "that is a wall"; return; }
  if (movesOf(p) >= MOST_MOVES) { view.says = "that is " + MOST_MOVES + " moves: undo or restart"; return; }
  fn(p, view.at);
  view.says = "";
  if (p.done) state.solved[state.on] = Math.min(MOST, state.solved[state.on] + 1);
}

function act(name) {
  if (!name || view.paused) return;
  const p = current();
  const asked = view.confirm;
  view.confirm = "";
  if (name.indexOf("cell:") === 0) {
    view.at = Number(name.slice(5));
    change(toggleLamp);
  } else if (name === "undo") {
    if (p.done) view.says = "this room is finished";
    else view.says = undo(p) ? "" : "nothing to undo";
  } else if (name === "restart") {
    if (p.done) view.says = "this room is finished";
    else if (!movesOf(p)) view.says = "nothing to clear";
    else if (asked !== "restart") { view.confirm = "restart"; view.says = "press restart again to clear the room"; return; }
    else { restart(p); view.says = "the room is clear again"; }
  } else if (name === "new") {
    if (state.on === "daily") { view.says = p.done ? "done for today. a new one comes tomorrow" : "today's room is the same all day"; return; }
    // A room you have begun is not thrown away by one stray press.
    if (movesOf(p) && !p.done && asked !== "new") { view.confirm = "new"; view.says = "press new again to leave this room"; return; }
    state.slots[state.on] = kindPuzzle(state.on, rng);
    view.at = firstFloor(current());
    view.says = "";
  } else if (MODES.indexOf(name) >= 0) {
    switchTo(name);
  } else return;
  keep();
}

function tick() {}    // nothing moves by itself in this game

// Where the room is drawn: in the middle, two characters for each cell.
function roomSpot(p) {
  return { left: Math.floor((screen.cols - p.w * 2) / 2), top: ROW_FRAME + 1 + Math.floor((9 - p.h) / 2) };
}

// How one cell looks: two characters and a colour (false is plain white,
// true is dim). The shape always says as much as the colour:
//   floor, dark   " ."        floor, lit     "░░"
//   lamp          "()"        lamp that sees another lamp   ")("
//   marked        " x" or "░x"
//   wall          "▓▓"        numbered wall  "▓2", dim once it has its
//                             lamps, "!2" when it has too many
function cellLook(p, i, seen) {
  const c = p.cells[i];
  if (c === WALL) return ["▓▓", true];
  if (c >= 0) {
    const k = seen.count[i];
    if (k > c) return ["!" + c, WRONG];
    return ["▓" + c, k === c ? true : false];
  }
  const lit = seen.lit[i], m = p.marks[i];
  if (m === LAMP) return seen.seen.indexOf(i) >= 0 ? [")(", WRONG] : ["()", p.done ? SOLVED : LAMP_LOOK];
  if (m === MARK) return [lit ? "░x" : " x", lit ? LIT : true];
  return lit ? ["░░", p.done ? SOLVED : LIT] : [" .", true];
}

function draw() {
  if (!screen) return;
  screen.clear();
  const p = current();
  const seen = viewOf(p);
  const lamps = p.marks.filter((m) => m === LAMP).length;
  screen.line(0, "LIGHT THE ROOM", p.mode === "daily" ? "daily " + p.day : p.kind + "  " + p.w + " by " + p.h);
  screen.put(0, ROW_INFO, "lamps " + lamps + "  dark " + seen.unlit + "  moves " + movesOf(p));
  screen.line(ROW_INFO, "", "solved " + state.solved[state.on], true);

  const { left, top } = roomSpot(p);
  // A thin frame round the room.
  screen.put(left - 1, top - 1, "┌" + "─".repeat(p.w * 2) + "┐", true);
  screen.put(left - 1, top + p.h, "└" + "─".repeat(p.w * 2) + "┘", true);
  for (let y = 0; y < p.h; y++) { screen.put(left - 1, top + y, "│", true); screen.put(left + p.w * 2, top + y, "│", true); }
  for (let i = 0; i < p.w * p.h; i++) {
    const col = left + (i % p.w) * 2, row = top + Math.floor(i / p.w);
    const [text, look] = cellLook(p, i, seen);
    screen.put(col, row, text, look);
    screen.area("cell:" + i, col, row, 2, 1);
  }
  // The cursor: arrows outside the frame point at its row and column.
  if (!p.done) {
    const cx = left + (view.at % p.w) * 2, cy = top + Math.floor(view.at / p.w);
    screen.put(left - 3, cy, "→");
    screen.put(left + p.w * 2 + 2, cy, "←");
    screen.put(cx, top - 2, "↓↓");
    screen.put(cx, top + p.h + 1, "↑↑");
  }

  let says = view.says, hint = "arrows, space lamp, x mark, u undo, r restart", plain = false;
  if (view.paused) says = "paused until you are back on the desktop";
  else if (p.done) {
    says = "the room is lit. solved in " + movesOf(p) + " moves";
    hint = p.mode === "daily" ? "daily rooms solved: " + state.solved.daily + ". a new one tomorrow" : "space for a new room";
    plain = true;
    // A key pressed on a solved room has something to say. It goes on the
    // hint row, so the result stays on screen.
    if (view.says) hint = view.says;
  } else if (!says) {
    if (seen.seen.length) says = seen.seen.length + " lamps shine on each other";
    else if (seen.over.length) says = seen.over.length === 1 ? "a wall has too many lamps" : seen.over.length + " walls have too many lamps";
    else if (!movesOf(p)) says = "light every floor cell. no lamp may see another";
    else if (!seen.unlit) says = "all lit, but a number wants more lamps";
  }
  screen.put(0, ROW_SAYS, says, plain ? false : !view.says && !seen.seen.length && !seen.over.length);
  screen.put(0, ROW_HINT, hint, true);

  // The buttons. The kind of room on screen is in brackets.
  BUTTONS.forEach((b) => {
    const kind = MODES.indexOf(b.name) >= 0, on = b.name === state.on;
    let faint = kind ? !on : false;
    if (b.name === "undo" || b.name === "restart") faint = p.done || !movesOf(p);
    if (b.name === "new") faint = p.mode === "daily";
    screen.put(b.col, ROW_BUTTONS, b.name, faint);
    if (on) { screen.put(b.col - 1, ROW_BUTTONS, "["); screen.put(b.col + b.name.length, ROW_BUTTONS, "]"); }
    screen.area(b.name, b.col - (kind ? 1 : 0), ROW_BUTTONS, b.name.length + (kind ? 2 : 0));
  });
  screen.flush();
}

export const lightTheRoom = {
  id: "light-the-room",
  title: "Light the Room",
  rows: ROWS,
  rules,

  start(root) {
    rng = fresh();
    view = { at: -1, says: "", confirm: "", paused: false };
    state = readState(load(SAVE_STATE, null), today());
    // A size whose room was already solved makes way for a new one.
    KINDS.forEach((m) => { if (state.slots[m] && state.slots[m].done) state.slots[m] = null; });
    ready();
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
  // saves the room and says so.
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

  // The arrow keys move the cursor. Space puts a lamp down or takes it
  // away, and X marks a cell where no lamp can go. U undoes, R clears the
  // room (pressed twice). S, M and L choose the size and D is today's room;
  // N is a new room. Once solved, Space or Enter gives a new room.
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
      else if (name === "space") { change(toggleLamp); keep(); }
    } else if (name === "x") { change(toggleMark); keep(); }
    else {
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
