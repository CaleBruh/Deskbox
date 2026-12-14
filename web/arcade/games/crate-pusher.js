// Crate Pusher: a logic puzzle made of text.
//
// A small warehouse seen from above. Walk the worker around with the arrow
// keys. Walking into a crate pushes it, if the cell behind it is free.
// Crates can only be pushed, never pulled. Get every crate onto a marked
// spot.
//
// Every level is made by this file. It builds a room, puts the crates on
// the spots, and then plays the game backwards: a pretend worker pulls the
// crates away from the spots. Playing those pulls in reverse is a way to
// push the crates home, so a level made like this can always be solved. A
// solver then finds the shortest answer, and the level is only kept if that
// answer is neither too short nor too long.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { seeded, dayStamp } from "../random.js";

const SAVE = "cratePusherState_v1";   // level reached, bests, where you are

// ------------------------------------------------------------------ rules
const LEVELS = 30;            // the ladder has this many levels
const MAX_W = 12, MAX_H = 9;  // the biggest room, walls included
const MOST_MOVES = 9999;      // the worker stops counting (and walking) here

// The four ways to walk. A way is a number: 0 up, 1 down, 2 left, 3 right.
// In the history each move is one letter: small for a plain step, capital
// for a step that pushed a crate.
const DIRS = "udlr";
const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0];
const imul = Math.imul;       // whole-number multiplying, used by the solver

// A room is a grid of cells, numbered along each row from 0 in the top
// left. The outside ring of cells is always wall, so one step from a floor
// cell never leaves the grid. This gives how far the cell number changes
// for one step in a direction.
const stepOf = (room, d) => DY[d] * room.w + DX[d];

function floorCells(room) {
  const out = [];
  for (let i = 0; i < room.walls.length; i++) if (!room.walls[i]) out.push(i);
  return out;
}

// Every cell the worker can walk to from "from" without pushing anything.
// Gives a list with true for each cell that can be reached.
function reachable(room, from, crates) {
  const seen = new Array(room.walls.length).fill(false);
  const queue = [from];
  seen[from] = true;
  for (let q = 0; q < queue.length; q++) {
    for (let d = 0; d < 4; d++) {
      const to = queue[q] + stepOf(room, d);
      if (seen[to] || room.walls[to] || crates.indexOf(to) >= 0) continue;
      seen[to] = true;
      queue.push(to);
    }
  }
  return seen;
}

// ---- making a room

// A room starts as solid wall. A few boxes of floor are cut out of it, each
// one overlapping the floor that is already there, so the floor is all in
// one piece. Then a pillar or two may be put back. Last, the grid is cut
// down to fit the room.
function buildRoom(w, h, pillars, rng) {
  w = Math.max(5, Math.min(MAX_W, w));
  h = Math.max(4, Math.min(MAX_H, h));
  const walls = new Array(w * h).fill(1);
  const insideW = w - 2, insideH = h - 2;
  const wanted = 2 + rng.int(3);
  for (let made = 0, tries = 0; made < wanted && tries < 40; tries++) {
    const boxW = Math.min(insideW, 2 + rng.int(5)), boxH = Math.min(insideH, 2 + rng.int(4));
    const x0 = 1 + rng.int(insideW - boxW + 1), y0 = 1 + rng.int(insideH - boxH + 1);
    let touches = made === 0;
    for (let y = y0; y < y0 + boxH; y++) for (let x = x0; x < x0 + boxW; x++) if (!walls[y * w + x]) touches = true;
    if (!touches) continue;
    for (let y = y0; y < y0 + boxH; y++) for (let x = x0; x < x0 + boxW; x++) walls[y * w + x] = 0;
    made++;
  }
  // Pillars: a floor cell goes back to wall, but only if every other floor
  // cell can still be walked to.
  const room = { w, h, walls };
  for (let n = pillars; n > 0; n--) {
    const floor = floorCells(room);
    if (floor.length < 10) break;
    const cell = rng.pick(floor);
    walls[cell] = 1;
    const rest = floorCells(room), seen = reachable(room, rest[0], []);
    if (!rest.every((c) => seen[c])) walls[cell] = 0;
  }
  return trimRoom(room);
}

// Cut away the rows and columns of solid wall around a room, leaving one
// ring of wall.
function trimRoom(room) {
  let x0 = room.w, x1 = 0, y0 = room.h, y1 = 0;
  floorCells(room).forEach((c) => {
    const x = c % room.w, y = Math.floor(c / room.w);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  });
  const w = x1 - x0 + 3, h = y1 - y0 + 3, walls = new Array(w * h).fill(1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) walls[(y - y0 + 1) * w + (x - x0 + 1)] = room.walls[y * room.w + x];
  return { w, h, walls };
}

// ---- playing backwards

// Start with every crate on a spot and let a pretend worker pull them
// about. For each pull the worker walks to a free cell next to a crate and
// steps away from it; the crate follows into the cell the worker left. That
// is a push played backwards. Gives where the crates and the worker end up,
// which is where the player will start.
function pullApart(room, spots, pulls, rng) {
  const crates = spots.slice();
  const taken = (c) => room.walls[c] === 1 || crates.indexOf(c) >= 0;
  // Each crate remembers where it has been and never goes back there, so
  // the crates drift away from the spots. No crate is left on a spot.
  const been = spots.map((s) => [s]);
  const fine = (i, cell) => !taken(cell) && spots.indexOf(cell) < 0 && been[i].indexOf(cell) < 0;
  let worker = rng.pick(floorCells(room).filter((c) => crates.indexOf(c) < 0));
  let last = -1;
  for (let n = 0; n < pulls; n++) {
    const seen = reachable(room, worker, crates);
    // Every pull that can be made now: which crate, and which way.
    let options = [];
    crates.forEach((crate, i) => {
      for (let d = 0; d < 4; d++) {
        const stand = crate + stepOf(room, d);
        if (seen[stand] && fine(i, stand) && !taken(stand + stepOf(room, d))) options.push({ i, d });
      }
    });
    if (!options.length) break;
    // Mostly choose a different crate from last time, to mix them up.
    const others = options.filter((o) => o.i !== last);
    if (others.length && rng.next() < 0.7) options = others;
    const { i, d } = rng.pick(options);
    const s = stepOf(room, d);
    for (let far = 1 + rng.int(4); far > 0; far--) {
      const stand = crates[i] + s;
      if (!fine(i, stand) || taken(stand + s)) break;
      crates[i] = stand;
      been[i].push(stand);
      worker = stand + s;
    }
    last = i;
  }
  // The worker ends with a walk to anywhere it can get to.
  const seen = reachable(room, worker, crates);
  worker = rng.pick(floorCells(room).filter((c) => seen[c]));
  return { crates, worker };
}

// ---- the solver

// The floor cells from which a crate could never be pushed to any spot,
// even with the room empty: corners, and walls with no spot along them. A
// crate pushed there is stuck for good, so the solver never does it. Found
// by starting at the spots and working backwards.
function deadCells(room, spots) {
  const alive = new Array(room.walls.length).fill(false);
  const queue = spots.slice();
  queue.forEach((s) => { alive[s] = true; });
  for (let q = 0; q < queue.length; q++) {
    for (let d = 0; d < 4; d++) {
      // A crate one step back from here, with the worker one step behind it.
      const from = queue[q] - stepOf(room, d);
      if (room.walls[from] || alive[from]) continue;
      if (room.walls[from - stepOf(room, d)]) continue;
      alive[from] = true;
      queue.push(from);
    }
  }
  return alive.map((ok, c) => !ok && !room.walls[c]);
}

// The shortest way to solve a level: the fewest moves, counting plain steps
// and pushes alike. Gives { moves, pushes, looked }, where moves is a line
// of letters like the history and looked is how many positions it had to
// look at, or null if no answer was found.
//
// How it works. A "position" is where the worker is and where the crates
// are. From the start, it tries all four moves and notes each new position
// it gets to. Then it does the same from each of those, and so on. Because
// it looks at every position one move away before any position two moves
// away, the first time it sees a finished position it has found a shortest
// answer. Positions already seen are never looked at twice.
//
// "limit" is how many positions it may look at before it gives up. A level
// that needs more than that is too big to be offered anyway.
function solve(level, limit = 400000) {
  const cells = floorCells(level);
  const k = level.crates.length, size = k + 1;
  // A proper level has exactly as many spots as crates. Anything else is
  // not a level this game makes, so the solver does not try it.
  if (cells.length > 250 || k < 1 || k > 8 || !Array.isArray(level.spots) || level.spots.length !== k) return null;
  // Floor cells get small numbers of their own, 0 and up.
  const numberOf = new Array(level.walls.length).fill(-1);
  cells.forEach((c, i) => { numberOf[c] = i; });
  const next = new Int16Array(cells.length * 4);
  cells.forEach((c, i) => { for (let d = 0; d < 4; d++) next[i * 4 + d] = numberOf[c + stepOf(level, d)]; });
  const deadAt = deadCells(level, level.spots), dead = new Uint8Array(cells.length), spot = new Uint8Array(cells.length);
  cells.forEach((c, i) => { dead[i] = deadAt[c] ? 1 : 0; });
  level.spots.forEach((s) => { spot[numberOf[s]] = 1; });

  // Each position is k crates (smallest first) and then the worker, one
  // byte each, kept in one long list. "table" finds a position quickly.
  const pos = new Uint8Array(limit * size);
  const parent = new Int32Array(limit), how = new Uint8Array(limit);
  let tableSize = 1024;
  while (tableSize < limit * 2) tableSize *= 2;
  const table = new Int32Array(tableSize), mask = tableSize - 1;
  const cand = new Uint8Array(size);
  let count = 0;

  // Put the position in "cand" on the list unless it is there already.
  // Gives true if it was new.
  const add = (from, move) => {
    let hash = 2166136261;
    for (let j = 0; j < size; j++) hash = imul(hash ^ cand[j], 16777619);
    hash ^= hash >>> 15;
    let slot = hash & mask;
    for (;;) {
      const at = table[slot];
      if (at === 0) break;
      const base = (at - 1) * size;
      let same = true;
      for (let j = 0; j < size; j++) if (pos[base + j] !== cand[j]) { same = false; break; }
      if (same) return false;
      slot = (slot + 1) & mask;
    }
    table[slot] = count + 1;
    for (let j = 0, base = count * size; j < size; j++) pos[base + j] = cand[j];
    parent[count] = from;
    how[count] = move;
    count++;
    return true;
  };
  // Walk back from a finished position to the start to read off the moves.
  const answer = (index) => {
    let moves = "", pushes = 0;
    for (let i = index; parent[i] >= 0; i = parent[i]) {
      const pushed = how[i] >= 4;
      moves = (pushed ? DIRS[how[i] - 4].toUpperCase() : DIRS[how[i]]) + moves;
      if (pushed) pushes++;
    }
    return { moves, pushes, looked: count };
  };

  const start = level.crates.map((c) => numberOf[c]).sort((a, b) => a - b);
  if (start.some((c) => c < 0) || numberOf[level.worker] < 0) return null;
  for (let j = 0; j < k; j++) cand[j] = start[j];
  cand[k] = numberOf[level.worker];
  add(-1, 0);
  if (start.every((c) => spot[c])) return { moves: "", pushes: 0, looked: 1 };

  for (let head = 0; head < count; head++) {
    const base = head * size, worker = pos[base + k];
    for (let d = 0; d < 4; d++) {
      const to = next[worker * 4 + d];
      if (to < 0) continue;
      let which = -1;
      for (let j = 0; j < k; j++) if (pos[base + j] === to) { which = j; break; }
      for (let j = 0; j < k; j++) cand[j] = pos[base + j];
      cand[k] = to;
      let pushed = false, finished = false;
      if (which >= 0) {
        const beyond = next[to * 4 + d];
        if (beyond < 0 || dead[beyond]) continue;
        let blocked = false;
        for (let j = 0; j < k; j++) if (pos[base + j] === beyond) { blocked = true; break; }
        if (blocked) continue;
        // Move the crate and keep the list in order, smallest first.
        let j = which;
        while (j > 0 && cand[j - 1] > beyond) { cand[j] = cand[j - 1]; j--; }
        while (j < k - 1 && cand[j + 1] < beyond) { cand[j] = cand[j + 1]; j++; }
        cand[j] = beyond;
        pushed = true;
        finished = true;
        for (let c = 0; c < k; c++) if (!spot[cand[c]]) { finished = false; break; }
      }
      if (count >= limit) return null;
      if (add(head, pushed ? d + 4 : d) && finished) return answer(count - 1);
    }
  }
  return null;
}

// ---- making a level

// A level that is always there if nothing better turns up: one crate in a
// corridor, three pushes from its spot.
function plainLevel() {
  const w = 8, h = 3, walls = new Array(w * h).fill(1);
  for (let x = 1; x < w - 1; x++) walls[w + x] = 0;
  const level = { w, h, walls, spots: [w + 6], crates: [w + 3], worker: w + 1, least: 0, pushes: 0 };
  const found = solve(level, 2000);
  level.least = found.moves.length;
  level.pushes = found.pushes;
  return level;
}

// Make a level. "want" says what kind:
//   crates     how many crates and spots
//   w, h       the biggest the room may be
//   pillars    how many single cells of wall to stand in the room
//   pulls      how many times the pretend worker pulls a crate
//   min, max   the shortest answer must be this many moves
//   minPushes  and must push a crate at least this many times
//   limit      how hard the solver may work on one room
//   work       how hard the solver may work on all the rooms together
// Rooms are tried until one fits. The work is counted in positions looked
// at, not in seconds, so a slow Mac makes exactly the same level as a fast
// one. If the work runs out first, the hardest of the easier rooms is used,
// so this always gives a level and always one the solver has solved.
function makeLevel(want, rng) {
  let spare = null, work = want.work;
  for (let t = 0; t < 400 && work > 0; t++) {
    const room = buildRoom(want.w, want.h, want.pillars || 0, rng);
    const floor = floorCells(room);
    if (floor.length < want.crates * 3 + 3) continue;
    const spots = rng.shuffle(floor).slice(0, want.crates).sort((a, b) => a - b);
    const start = pullApart(room, spots, want.pulls, rng);
    // A crate that starts on a spot makes a dull level.
    if (start.crates.some((c) => spots.indexOf(c) >= 0)) continue;
    const level = { w: room.w, h: room.h, walls: room.walls, spots, crates: start.crates.sort((a, b) => a - b), worker: start.worker, least: 0, pushes: 0 };
    const limit = Math.min(want.limit, work);
    const found = solve(level, limit);
    work -= found ? found.looked : limit;
    if (!found) continue;
    level.least = found.moves.length;
    level.pushes = found.pushes;
    if (level.pushes < (want.minPushes || 0) || level.least > want.max) continue;
    if (level.least >= want.min) return level;
    if (!spare || level.least > spare.least) spare = level;
  }
  return spare || plainLevel();
}

// What each level of the ladder should be like. It climbs from one crate
// and a handful of moves to four crates and a long answer.
function ladderWant(n) {
  const crates = n <= 6 ? 1 : n <= 14 ? 2 : n <= 22 ? 3 : 4;
  const part = (n - 1) / (LEVELS - 1);            // 0 at level 1, 1 at level 30
  const aim = Math.round(5 + 1.2 * (n - 1));      // moves in the shortest answer
  return {
    crates,
    w: Math.round(8 + 4 * part), h: Math.round(6 + 3 * part),
    pillars: Math.round(1 + 5 * part),
    pulls: 6 + crates * 4,
    min: aim, max: aim + 3 + Math.floor(n / 3), minPushes: Math.max(2, Math.round(aim / 4)),
    limit: 300000, work: 2000000,
  };
}

// The levels of the ladder come from fixed seeds, so level 7 is the same
// level 7 for everyone. Making one takes a moment, so each is remembered
// once made.
const madeLevels = {};
function ladderLevel(n) {
  n = Math.max(1, Math.min(LEVELS, Math.floor(Number(n)) || 1));
  if (!madeLevels[n]) madeLevels[n] = makeLevel(ladderWant(n), seeded("crate-pusher:level:" + n));
  return madeLevels[n];
}

// Today's level is made from the date, so it is the same all day.
let madeDaily = null;
function dailyLevel(day) {
  if (!madeDaily || madeDaily.day !== day) {
    const rng = seeded("crate-pusher:daily:" + day);
    const crates = 2 + rng.int(2);
    const level = makeLevel({ crates, w: 11, h: 8, pillars: 3, pulls: 14, min: 22, max: 60, minPushes: 6, limit: 200000, work: 1500000 }, rng);
    madeDaily = { day, level };
  }
  return madeDaily.level;
}

// ---- playing a level

// A game in progress: where things are now, and every move made so far.
function newPlay(level) {
  return { worker: level.worker, crates: level.crates.slice(), history: "", pushes: 0 };
}

const isSolved = (level, play) => level.spots.every((s) => play.crates.indexOf(s) >= 0);

// One move. Gives 0 if the way is blocked, 1 for a plain step and 2 for a
// step that pushed a crate.
function step(level, play, d) {
  if (!(d >= 0 && d < 4) || play.history.length >= MOST_MOVES || isSolved(level, play)) return 0;
  const s = stepOf(level, d), to = play.worker + s;
  if (level.walls[to]) return 0;
  const i = play.crates.indexOf(to);
  if (i < 0) {
    play.worker = to;
    play.history += DIRS[d];
    return 1;
  }
  if (level.walls[to + s] || play.crates.indexOf(to + s) >= 0) return 0;
  play.crates[i] = to + s;
  play.worker = to;
  play.history += DIRS[d].toUpperCase();
  play.pushes++;
  return 2;
}

// Take back the last move. If it pushed a crate, the crate comes back too.
function undo(level, play) {
  if (!play.history.length) return false;
  const letter = play.history[play.history.length - 1];
  const s = stepOf(level, DIRS.indexOf(letter.toLowerCase()));
  if (letter !== letter.toLowerCase()) {
    play.crates[play.crates.indexOf(play.worker + s)] = play.worker;
    play.pushes--;
  }
  play.worker -= s;
  play.history = play.history.slice(0, -1);
  return true;
}

// Play a saved history again from the start of a level. Gives the game as
// it was, or null if the history does not fit this level.
function replay(level, history) {
  if (typeof history !== "string" || history.length > MOST_MOVES || !/^[udlrUDLR]*$/.test(history)) return null;
  const play = newPlay(level);
  for (const letter of history) {
    const made = step(level, play, DIRS.indexOf(letter.toLowerCase()));
    if (made !== (letter === letter.toLowerCase() ? 1 : 2)) return null;
  }
  return play;
}

// ---- saving

// What is saved for a game in progress.
function toSave(play) {
  return { history: play.history, worker: play.worker, crates: play.crates.slice() };
}
// A saved game, checked. The history is played again and must end exactly
// where the save says; if anything is wrong the level starts afresh.
function fromSave(level, saved) {
  if (!saved || typeof saved !== "object") return newPlay(level);
  const play = replay(level, saved.history);
  if (!play || play.worker !== saved.worker || !Array.isArray(saved.crates) || saved.crates.join() !== play.crates.join()) return newPlay(level);
  return play;
}

// Make everything read from a save safe to use. Never trusts a number.
function tidyState(saved) {
  const s = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const whole = (v, low, high, otherwise) => (Number.isInteger(v) && v >= low && v <= high ? v : otherwise);
  const state = { reached: whole(s.reached, 1, LEVELS, 1), best: {}, on: s.on === "daily" ? "daily" : "ladder", ladder: { level: 1, game: null }, daily: { day: "", best: 0, game: null } };
  if (s.best && typeof s.best === "object") {
    for (let n = 1; n <= LEVELS; n++) if (whole(s.best[n], 1, MOST_MOVES, 0)) state.best[n] = s.best[n];
  }
  if (s.ladder && typeof s.ladder === "object") {
    state.ladder.level = whole(s.ladder.level, 1, state.reached, state.reached);
    state.ladder.game = s.ladder.game && typeof s.ladder.game === "object" ? s.ladder.game : null;
  } else state.ladder.level = state.reached;
  if (s.daily && typeof s.daily === "object" && typeof s.daily.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.daily.day)) {
    state.daily = { day: s.daily.day, best: whole(s.daily.best, 1, MOST_MOVES, 0), game: s.daily.game && typeof s.daily.game === "object" ? s.daily.game : null };
  }
  return state;
}

// A level was finished. Keeps the best (fewest moves) and opens the next
// level. Gives true if this was a new best.
function noteSolved(state, play) {
  const moves = play.history.length;
  if (state.on === "daily") {
    const better = !state.daily.best || moves < state.daily.best;
    if (better) state.daily.best = moves;
    return better;
  }
  const n = state.ladder.level, better = !state.best[n] || moves < state.best[n];
  if (better) state.best[n] = moves;
  if (n === state.reached && state.reached < LEVELS) state.reached++;
  return better;
}

export const rules = {
  LEVELS, MAX_W, MAX_H, MOST_MOVES, DIRS, stepOf, floorCells, reachable, buildRoom, trimRoom, pullApart, deadCells, solve,
  plainLevel, makeLevel, ladderWant, ladderLevel, dailyLevel, newPlay, isSolved, step, undo, replay, toSave, fromSave, tidyState, noteSolved,
};

// ---------------------------------------------------------------- drawing
const ROWS = 16;
const ROW_ROOM = 3;               // the room is on rows 3 to 11
const ROW_SAYS = 13, ROW_HINT = 14, ROW_BUTTONS = 15;
const CRATE = "#ff9a4d", HOME = "#7fdc5a", WORKER = "#62cbfb", DONE = "#ffd84d";
const KEY_DIR = { up: 0, down: 1, left: 2, right: 3, w: 0, s: 1, a: 2, d: 3 };
const BUTTONS = [["undo", 0], ["restart", 6], ["prev", 15], ["next", 21], ["daily", 27]];

let screen = null;
let state = null;     // everything that is saved
let level = null;     // the level on screen
let play = null;      // the game in progress on it
let view = null;

const today = () => dayStamp(new Date(Date.now()));
const slot = () => (state.on === "daily" ? state.daily : state.ladder);

function keep() {
  slot().game = toSave(play);
  save(SAVE, state);
}

// Put a level on screen: the ladder level you are on, or today's.
function open(mode, fresh) {
  state.on = mode;
  if (mode === "daily") {
    if (state.daily.day !== today()) state.daily = { day: today(), best: 0, game: null };
    level = dailyLevel(state.daily.day);
  } else {
    level = ladderLevel(state.ladder.level);
  }
  play = fresh ? newPlay(level) : fromSave(level, slot().game);
  view.says = "";
  view.newBest = false;
  keep();
}

function moved(made) {
  if (!made) {
    if (play.history.length >= MOST_MOVES) view.says = "that is " + MOST_MOVES + " moves: undo or restart";
    return;
  }
  view.says = "";
  if (isSolved(level, play)) view.newBest = noteSolved(state, play);
  keep();
}

function act(name) {
  if (!name || view.paused) return;
  const solved = isSolved(level, play), daily = state.on === "daily", n = state.ladder.level;
  if (name.indexOf("step:") === 0) {
    if (solved) view.says = "";
    else moved(step(level, play, Number(name.slice(5))));
  } else if (name === "undo") {
    if (solved) view.says = "this level is finished: r plays it again";
    else if (undo(level, play)) { view.says = ""; keep(); }
    else view.says = "nothing to undo";
  } else if (name === "restart") {
    open(state.on, true);
  } else if (name === "next") {
    if (daily) view.says = "today's level stands alone: t for the levels";
    else if (n >= LEVELS) view.says = "this is the last level";
    else if (n >= state.reached) view.says = "finish this level to open the next";
    else { state.ladder.level = n + 1; open("ladder", true); }
  } else if (name === "prev") {
    if (daily) view.says = "today's level stands alone: t for the levels";
    else if (n <= 1) view.says = "this is the first level";
    else { state.ladder.level = n - 1; open("ladder", true); }
  } else if (name === "daily") {
    keep();
    open(daily ? "ladder" : "daily", false);
  } else if (name === "room") {
    // A click in the room: one step toward the cell that was clicked.
    const dx = view.clickX - (play.worker % level.w), dy = view.clickY - Math.floor(play.worker / level.w);
    if (dx || dy) act("step:" + (Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 2 : 3) : (dy < 0 ? 0 : 1)));
  }
}

// Where the room is drawn: in the middle, two characters for each cell.
function roomSpot() {
  return { left: Math.floor((screen.cols - level.w * 2) / 2), top: ROW_ROOM + Math.floor((MAX_H - level.h) / 2) };
}

// A wall is only drawn where it touches floor, corner to corner counts, so
// the room has an outline and not a solid block around it.
function wallShows(c) {
  const x = c % level.w, y = Math.floor(c / level.w);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && nx < level.w && ny >= 0 && ny < level.h && !level.walls[ny * level.w + nx]) return true;
  }
  return false;
}

function tick() {}    // nothing moves by itself in this game

function draw() {
  if (!screen) return;
  screen.clear();
  const daily = state.on === "daily", n = state.ladder.level;
  const solved = isSolved(level, play), moves = play.history.length;
  const best = daily ? state.daily.best : state.best[n];
  screen.line(0, "CRATE PUSHER", daily ? "daily " + state.daily.day : "level " + n + " of " + LEVELS);
  screen.put(0, 1, "moves " + moves + "  pushes " + play.pushes);
  screen.line(1, "", (best ? "best " + best : "no best yet") + "  least " + level.least, true);

  // The room. Each cell is two characters wide so it looks square.
  //   wall ▒▒   spot ::   crate []   crate on a spot ██   worker <>
  const { left, top } = roomSpot();
  for (let c = 0; c < level.walls.length; c++) {
    const col = left + (c % level.w) * 2, row = top + Math.floor(c / level.w);
    const onSpot = level.spots.indexOf(c) >= 0;
    if (level.walls[c]) { if (wallShows(c)) screen.put(col, row, "▒▒", true); }
    else if (play.crates.indexOf(c) >= 0) screen.put(col, row, onSpot ? "██" : "[]", onSpot ? (solved ? DONE : HOME) : CRATE);
    else if (c === play.worker) screen.put(col, row, onSpot ? "{}" : "<>", WORKER);
    else if (onSpot) screen.put(col, row, "::");
  }
  screen.area("room", left, top, level.w * 2, level.h);

  const home = level.spots.filter((s) => play.crates.indexOf(s) >= 0).length;
  let says = view.says, hint = home + " of " + level.spots.length + " crates on a spot";
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (solved) {
    says = "done in " + moves + " moves, " + play.pushes + " pushes" + (view.newBest ? ": a new best" : "");
    hint = daily ? "come back tomorrow for another, or t for levels"
      : n < LEVELS ? "press space for level " + (n + 1) : "that was the last of the " + LEVELS + " levels";
    // A key pressed on a finished level (u, or space after the last level)
    // has something to say. It goes on the hint row, so "done in" stays.
    if (view.says) hint = view.says;
  } else if (!says && moves === 0) {
    says = "push every crate [] onto a spot ::";
    hint = "arrows or wasd walk.  u undo  r restart  t daily";
  }
  screen.put(0, ROW_SAYS, says, false);
  screen.put(0, ROW_HINT, hint, true);

  BUTTONS.forEach(([name, col]) => {
    let text = name, faint = false;
    if (name === "undo") faint = solved || moves === 0;
    if (name === "prev") faint = daily || n <= 1;
    if (name === "next") faint = daily || n >= state.reached || n >= LEVELS;
    if (name === "daily") text = daily ? "levels" : "daily";
    screen.button(name, col, ROW_BUTTONS, text, faint);
  });
  screen.flush();
}

export const cratePusher = {
  id: "crate-pusher",
  title: "Crate Pusher",
  rows: ROWS,
  rules,

  start(root) {
    state = tidyState(load(SAVE, null));
    view = { says: "", newBest: false, paused: false, clickX: 0, clickY: 0 };
    // Carry on where you left off. A ladder level that was already finished
    // makes way for the next one.
    if (state.on === "daily" && state.daily.day !== today()) state.on = "ladder";
    open(state.on, false);
    if (state.on === "ladder" && isSolved(level, play)) {
      if (state.ladder.level < state.reached) state.ladder.level++;
      open("ladder", true);
    }
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      if (name === "room") {
        const { left, top } = roomSpot();
        view.clickX = Math.floor((col - left) / 2);
        view.clickY = row - top;
      }
      act(name);
      draw();
    });
    draw();
  },

  stop() {
    if (state && play) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. There is no clock in this game, so pausing only
  // saves the level and says so.
  pause() {
    if (!screen || view.paused) return;
    keep();
    view.paused = true;
    draw();
  },
  resume() {
    if (!screen || !view.paused) return;
    view.paused = false;
    draw();
  },

  // The arrow keys, or W A S D, walk. U takes a move back and R starts the
  // level again. P and N go to the level before and after. T swaps between
  // today's level and the ladder. Space or Enter goes on once a level is
  // finished.
  key(name) {
    if (!screen || view.paused) return;
    if (name in KEY_DIR) act("step:" + KEY_DIR[name]);
    else if (name === "u") act("undo");
    else if (name === "r") act("restart");
    else if (name === "n") act("next");
    else if (name === "p") act("prev");
    else if (name === "t") act("daily");
    else if ((name === "space" || name === "enter") && isSolved(level, play) && state.on === "ladder") act("next");
    draw();
  },

  // Used by the checks to look inside.
  peek: () => ({ screen, tick, state, level, play, view, timer: null }),
};
