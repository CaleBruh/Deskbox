// Bridges: a logic puzzle made of text.
//
// Islands are numbers on a grid. Join them with bridges so that every
// island has exactly as many bridges as its number. A bridge runs straight
// across or straight up and down to the next island in that line. Two
// islands can have one bridge or two between them, no more. Bridges may not
// cross, and in the end every island must be joined into one group.
//
// Every puzzle is made here by this file: it grows a random group of
// islands joined by bridges, then keeps only the numbers. The solver below
// proves that each one has exactly one answer before it is given out.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded, dayStamp } from "../random.js";

const SAVE_STATE = "bridgesState_v1";   // the puzzles in progress and the counts

// ------------------------------------------------------------------ rules
// Each size: how many places there are along each side, and how many
// islands to aim for.
const SIZES = {
  small:  { side: 5, islands: 8 },
  medium: { side: 7, islands: 14 },
  large:  { side: 9, islands: 22 },
};
const LEVELS = ["small", "medium", "large"];
const MODES = ["small", "medium", "large", "daily"];
const MOST = 9999;              // the counts stop here, so they always fit the screen
const DIRS = {
  up: { dr: -1, dc: 0 }, down: { dr: 1, dc: 0 }, left: { dr: 0, dc: -1 }, right: { dr: 0, dc: 1 },
};

// The places where a bridge can go: between each island and the next one
// to its right, and the next one below it. Islands are kept in reading
// order (top row first), so this list always comes out the same.
//   a, b    the two islands (a is left of or above b)
//   across  true for a bridge going left to right, false for up and down
function edgesOf(islands) {
  const edges = [];
  islands.forEach((p, a) => {
    let right = -1, down = -1;
    islands.forEach((q, b) => {
      if (q.r === p.r && q.c > p.c && (right < 0 || q.c < islands[right].c)) right = b;
      if (q.c === p.c && q.r > p.r && (down < 0 || q.r < islands[down].r)) down = b;
    });
    if (right >= 0) edges.push({ a, b: right, across: true });
    if (down >= 0) edges.push({ a, b: down, across: false });
  });
  return edges;
}

// For each edge, the edges it would cross: one going across and one going
// up and down, where the up-and-down one passes between the ends of the
// other.
function crossingsOf(islands, edges) {
  return edges.map((e) => {
    const out = [];
    edges.forEach((f, k) => {
      if (f.across === e.across) return;
      const h = e.across ? e : f, v = e.across ? f : e;
      const row = islands[h.a].r, c1 = islands[h.a].c, c2 = islands[h.b].c;
      const col = islands[v.a].c, r1 = islands[v.a].r, r2 = islands[v.b].r;
      if (c1 < col && col < c2 && r1 < row && row < r2) out.push(k);
    });
    return out;
  });
}

// For each island, the edges that touch it.
function touching(islands, edges) {
  const out = islands.map(() => []);
  edges.forEach((e, k) => { out[e.a].push(k); out[e.b].push(k); });
  return out;
}

// Are all the islands joined into one group by the edges that have a
// bridge? "count" gives the number of bridges on each edge.
function joined(islands, edges, count) {
  if (islands.length === 0) return false;
  const seen = new Array(islands.length).fill(false);
  const todo = [0];
  seen[0] = true;
  let reached = 1;
  while (todo.length) {
    const i = todo.pop();
    edges.forEach((e, k) => {
      if (!count[k] || (e.a !== i && e.b !== i)) return;
      const j = e.a === i ? e.b : e.a;
      if (!seen[j]) { seen[j] = true; reached++; todo.push(j); }
    });
  }
  return reached === islands.length;
}

// The solver. Give it the islands (each { r, c, n }). It gives back:
//   count     0 if there is no answer, 1 if exactly one, 2 if two or more
//             (it does not count past two),
//   answer    the bridges on each edge of the first answer, or null,
//   guesses   how often it had to guess.
//
// How it works. Each edge has a lowest and a highest number of bridges it
// could still have, starting at 0 and 2. Then, over and over:
//   - an island's other edges can hold only so much, so each edge must
//     carry at least what the others cannot, and at most what is left;
//   - an edge that surely has a bridge stops every edge that crosses it;
//   - two islands whose numbers are both 1, or both 2, cannot be joined by
//     all their bridges unless they are the only two islands, or they
//     would be a group on their own;
//   - the edges that could still have a bridge must join everything, and a
//     finished group must not be cut off from the rest.
// When that finds nothing more it guesses: it picks an edge not yet known
// and tries each number it could have.
function solve(islands) {
  const out = { count: 0, answer: null, guesses: 0 };
  if (!Array.isArray(islands) || islands.length < 2 ||
    !islands.every((p) => p && Number.isInteger(p.n) && p.n >= 1 && p.n <= 8 && Number.isInteger(p.r) && Number.isInteger(p.c))) return out;
  const edges = edgesOf(islands), cross = crossingsOf(islands, edges), touch = touching(islands, edges);
  const many = islands.length > 2;
  const E = edges.length;
  const lo = new Array(E).fill(0), hi = new Array(E).fill(0);
  edges.forEach((e, k) => {
    const na = islands[e.a].n, nb = islands[e.b].n;
    hi[k] = Math.min(2, na, nb);
    if (many && na === hi[k] && nb === hi[k]) hi[k]--;     // 1 and 1, or 2 and 2
  });

  // Is there a group of islands that is closed off? Gives false when the
  // edges that could still have a bridge do not join every island, or a
  // group whose islands are all full is only part of the whole.
  const cutOff = (lo, hi) => {
    const groupOf = (useLow) => {
      const group = new Array(islands.length).fill(-1);
      let g = 0;
      for (let s = 0; s < islands.length; s++) {
        if (group[s] >= 0) continue;
        const todo = [s];
        group[s] = g;
        while (todo.length) {
          const i = todo.pop();
          for (const k of touch[i]) {
            if ((useLow ? lo[k] : hi[k]) === 0) continue;
            const j = edges[k].a === i ? edges[k].b : edges[k].a;
            if (group[j] < 0) { group[j] = g; todo.push(j); }
          }
        }
        g++;
      }
      return { group, groups: g };
    };
    if (groupOf(false).groups > 1) return true;
    const { group, groups } = groupOf(true);
    if (groups === 1) return false;
    // A group that can take no more bridges is cut off for good.
    const open = new Array(groups).fill(false);
    islands.forEach((p, i) => {
      for (const k of touch[i]) if (hi[k] > lo[k]) open[group[i]] = true;
    });
    return open.some((o) => !o);
  };

  // Narrow the edges down as far as plain reasoning goes. False if it
  // finds that there is no answer from here.
  const settle = (lo, hi) => {
    for (let round = 0; round < 200; round++) {
      let changed = false;
      for (let i = 0; i < islands.length; i++) {
        let sumLo = 0, sumHi = 0;
        for (const k of touch[i]) { sumLo += lo[k]; sumHi += hi[k]; }
        const n = islands[i].n;
        if (sumLo > n || sumHi < n) return false;
        for (const k of touch[i]) {
          const least = Math.max(lo[k], n - (sumHi - hi[k]));
          const most = Math.min(hi[k], n - (sumLo - lo[k]));
          if (least > most) return false;
          if (least !== lo[k] || most !== hi[k]) {
            sumLo += least - lo[k]; sumHi += most - hi[k];
            lo[k] = least; hi[k] = most;
            changed = true;
          }
        }
      }
      for (let k = 0; k < E; k++) {
        if (!lo[k]) continue;
        for (const f of cross[k]) {
          if (lo[f]) return false;
          if (hi[f]) { hi[f] = 0; changed = true; }
        }
      }
      if (cutOff(lo, hi)) return false;
      if (!changed) return true;
    }
    return true;
  };

  const search = (lo, hi) => {
    if (!settle(lo, hi)) return;
    let pick = -1;
    for (let k = 0; k < E; k++) if (lo[k] < hi[k]) { pick = k; break; }
    if (pick < 0) {
      if (!joined(islands, edges, lo)) return;
      out.count++;
      if (!out.answer) out.answer = lo.slice();
      return;
    }
    out.guesses++;
    for (let v = hi[pick]; v >= lo[pick]; v--) {
      const l2 = lo.slice(), h2 = hi.slice();
      l2[pick] = v; h2[pick] = v;
      search(l2, h2);
      if (out.count >= 2) return;
    }
  };
  search(lo, hi);
  return out;
}

// Grow a random puzzle: start with one island, then again and again pick
// an island and a direction, walk a few places that way across open water,
// and put a new island there joined by one or two bridges. A few more
// bridges are then added between islands that already face each other.
// The numbers are how many bridges each island ended up with.
function grow(side, want, rng) {
  const grid = [];                       // what is at each place: "" water, "i" island, "b" a bridge
  for (let r = 0; r < side; r++) grid.push(new Array(side).fill(""));
  const spots = [{ r: rng.int(side), c: rng.int(side) }];
  grid[spots[0].r][spots[0].c] = "i";
  const built = [];                      // [first spot, second spot, bridges]
  const lay = (p, q, n) => {
    const dr = Math.sign(q.r - p.r), dc = Math.sign(q.c - p.c);
    for (let r = p.r + dr, c = p.c + dc; r !== q.r || c !== q.c; r += dr, c += dc) grid[r][c] = "b";
    built.push([p, q, n]);
  };
  const names = Object.keys(DIRS);
  for (let tries = 0; spots.length < want && tries < want * 40; tries++) {
    const from = rng.pick(spots), d = DIRS[rng.pick(names)];
    const far = 1 + rng.int(Math.min(4, side - 1));
    let r = from.r, c = from.c, ok = true;
    for (let step = 1; step <= far && ok; step++) {
      r += d.dr; c += d.dc;
      if (r < 0 || c < 0 || r >= side || c >= side || grid[r][c] !== "") ok = false;
    }
    if (!ok) continue;
    const spot = { r, c };
    grid[r][c] = "i";
    spots.push(spot);
    lay(from, spot, rng.next() < 0.4 ? 2 : 1);
  }
  // Put the islands in reading order and work out the numbers.
  const order = spots.slice().sort((p, q) => p.r - q.r || p.c - q.c);
  const islands = order.map((p) => ({ r: p.r, c: p.c, n: 0 }));
  const at = (p) => order.indexOf(p);
  const edges = edgesOf(islands), cross = crossingsOf(islands, edges);
  const count = new Array(edges.length).fill(0);
  built.forEach(([p, q, n]) => {
    const a = Math.min(at(p), at(q)), b = Math.max(at(p), at(q));
    count[edges.findIndex((e) => e.a === a && e.b === b)] = n;
  });
  // Some extra bridges between islands that face each other, if they
  // cross nothing.
  rng.shuffle(edges.map((e, k) => k)).forEach((k) => {
    if (count[k] || rng.next() < 0.6) return;
    if (cross[k].some((f) => count[f])) return;
    count[k] = rng.next() < 0.3 ? 2 : 1;
  });
  edges.forEach((e, k) => { islands[e.a].n += count[k]; islands[e.b].n += count[k]; });
  return { islands, answer: count };
}

const TRIES = 300;          // grown puzzles to try before asking for fewer islands
const ROUNDS = 4;           // times to ask for fewer islands before the last resort
// Make a puzzle of a size. It keeps growing new ones until the solver
// proves one has exactly one answer. If that takes too many tries it asks
// for fewer islands, which makes an easier puzzle, still with one answer.
// (In practice the first few tries are enough: see the checks.) If even
// that fails, which only a broken random maker could cause, it gives a
// plain row of islands 1 2 2 1, which has one answer, so it always ends.
function makePuzzle(size, rng) {
  const name = SIZES[size] ? size : "small";
  const shape = SIZES[name];
  let want = shape.islands, tries = 0;
  for (let round = 0; round < ROUNDS; round++) {
    for (let k = 0; k < TRIES; k++) {
      tries++;
      const made = grow(shape.side, want, rng);
      if (made.islands.length < Math.min(want, 4)) continue;
      if (made.islands.some((p) => p.n > 8)) continue;
      const proof = solve(made.islands);
      if (proof.count === 1) return { size: name, side: shape.side, islands: made.islands, answer: proof.answer, tries, guesses: proof.guesses, want };
    }
    want = Math.max(4, want - 2);
  }
  const mid = Math.floor(shape.side / 2);
  const islands = [1, 2, 2, 1].map((n, c) => ({ r: mid, c, n }));
  return { size: name, side: shape.side, islands, answer: solve(islands).answer, tries, guesses: 0, want: 4 };
}

// A puzzle being played. "bridges" is the number on each edge (0, 1 or 2).
function newPuzzle(mode, day, made) {
  const islands = made.islands.map((p) => ({ r: p.r, c: p.c, n: p.n }));
  const edges = edgesOf(islands);
  return {
    mode, day, size: made.size, side: SIZES[made.size].side, islands, edges,
    cross: crossingsOf(islands, edges), bridges: new Array(edges.length).fill(0),
    ms: 0, since: null, started: false, done: false,
  };
}
const levelPuzzle = (size, rng) => newPuzzle(size, "", makePuzzle(size, rng));
// Today's puzzle is made from the date, so it is the same all day.
const dailyPuzzle = (day) => newPuzzle("daily", day, makePuzzle("medium", seeded("bridges:" + day)));

// How many bridges an island has now.
function degree(p, i) {
  let n = 0;
  p.edges.forEach((e, k) => { if (e.a === i || e.b === i) n += p.bridges[k]; });
  return n;
}
const placed = (p) => p.bridges.reduce((a, b) => a + b, 0);
const needed = (p) => p.islands.reduce((a, q) => a + q.n, 0) / 2;
function isSolved(p) {
  return p.islands.every((q, i) => degree(p, i) === q.n) && joined(p.islands, p.edges, p.bridges);
}

// The edge from island i in a direction, or -1 if there is none.
function edgeFrom(p, i, dir) {
  return p.edges.findIndex((e) => {
    if (dir === "right") return e.across && e.a === i;
    if (dir === "left") return e.across && e.b === i;
    if (dir === "down") return !e.across && e.a === i;
    if (dir === "up") return !e.across && e.b === i;
    return false;
  });
}

// The player's move on edge k: one more bridge, or back to none after two.
// Gives { ok, why }. A first bridge that would cross another is refused.
function cycle(p, k) {
  if (p.done) return { ok: false, why: "solved" };
  if (!Number.isInteger(k) || k < 0 || k >= p.edges.length) return { ok: false, why: "no island that way" };
  const next = (p.bridges[k] + 1) % 3;
  if (next > 0 && p.cross[k].some((f) => p.bridges[f] > 0)) return { ok: false, why: "that would cross a bridge" };
  p.bridges[k] = next;
  p.started = true;
  p.done = isSolved(p);
  return { ok: true, why: "" };
}
const cycleFrom = (p, i, dir) => cycle(p, edgeFrom(p, i, dir));

// Where the cursor goes from island i with an arrow: the next island in a
// straight line that way, or else the nearest one roughly that way.
function step(p, i, dir) {
  const d = DIRS[dir];
  if (!d) return i;
  const from = p.islands[i];
  let best = i, bestScore = Infinity;
  p.islands.forEach((q, j) => {
    const ahead = (q.r - from.r) * d.dr + (q.c - from.c) * d.dc;
    const aside = Math.abs((q.r - from.r) * d.dc) + Math.abs((q.c - from.c) * d.dr);
    if (ahead <= 0 || aside > ahead) return;
    const score = ahead + 3 * aside;
    if (score < bestScore) { bestScore = score; best = j; }
  });
  return best;
}

// How long the puzzle has been worked on, not counting time away.
function elapsed(p, now) {
  return p.ms + (p.since === null ? 0 : Math.max(0, now - p.since));
}
function timeText(ms) {
  const s = Math.min(999 * 60 + 59, Math.floor(Math.max(0, ms) / 1000));
  return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
}

// ---- saving
//
// A puzzle is saved as text: each island as three digits (row, column,
// number), and the bridges as one digit for each edge.

function toSave(p, now) {
  if (!p) return null;
  return {
    mode: p.mode, day: p.day, size: p.size,
    islands: p.islands.map((q) => "" + q.r + q.c + q.n).join(""),
    bridges: p.bridges.join(""), ms: Math.floor(elapsed(p, now)), started: p.started,
  };
}
// A saved puzzle, checked all over. Null if it is damaged, is not the kind
// asked for, or does not have exactly one answer.
function fromSave(s, mode) {
  if (!s || typeof s !== "object" || s.mode !== mode || MODES.indexOf(mode) < 0) return null;
  const size = mode === "daily" ? "medium" : mode;
  if (s.size !== size || (mode === "daily" && typeof s.day !== "string")) return null;
  const side = SIZES[size].side;
  if (typeof s.islands !== "string" || !/^(\d{3}){2,81}$/.test(s.islands)) return null;
  const islands = [];
  for (let k = 0; k < s.islands.length; k += 3) {
    const r = Number(s.islands[k]), c = Number(s.islands[k + 1]), n = Number(s.islands[k + 2]);
    if (r >= side || c >= side || n < 1 || n > 8) return null;
    islands.push({ r, c, n });
  }
  // In reading order, with no two on the same place.
  for (let k = 1; k < islands.length; k++) {
    const a = islands[k - 1], b = islands[k];
    if (a.r > b.r || (a.r === b.r && a.c >= b.c)) return null;
  }
  if (solve(islands).count !== 1) return null;
  const p = newPuzzle(mode, mode === "daily" ? s.day : "", { size, islands });
  if (typeof s.bridges !== "string" || s.bridges.length !== p.edges.length || !/^[012]*$/.test(s.bridges)) return null;
  p.bridges = s.bridges.split("").map(Number);
  if (p.bridges.some((n, k) => n && p.cross[k].some((f) => p.bridges[f]))) return null;
  const ms = Number(s.ms);
  p.ms = Number.isFinite(ms) && ms > 0 ? Math.min(Math.floor(ms), 1000 * 60 * 60 * 24) : 0;
  p.started = s.started === true || placed(p) > 0 || p.ms > 0;
  p.done = isSolved(p);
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
  const state = { on: MODES.indexOf(s.on) >= 0 ? s.on : "small", slots: {}, solved: tidyCounts(s.solved) };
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
  SIZES, LEVELS, MODES, MOST, DIRS, edgesOf, crossingsOf, joined, solve, grow, makePuzzle,
  newPuzzle, levelPuzzle, dailyPuzzle, degree, placed, needed, isSolved, edgeFrom, cycle, cycleFrom,
  step, elapsed, timeText, toSave, fromSave, tidyCounts, readState, writeState,
};

// ------------------------------------------------------------ the screen
const ROWS = 24;
const ROW_INFO = 1;
const ROW_GRID = 3;            // the islands: rows 3 to 19 at most, every other row
const ROW_SAYS = 21, ROW_BUTTONS = 23;
const GAP_X = 5, GAP_Y = 2;    // characters from one place to the next
const TICK_MS = 250;           // how often the clock is looked at
const OVER = "#ff6470", SOLVED = "#ffd84d", HOLD = "#ffd84d";
const BUTTONS = [
  { name: "small", col: 1 }, { name: "medium", col: 9 }, { name: "large", col: 18 },
  { name: "daily", col: 26 }, { name: "new", col: 34 },
];

let screen = null, timer = null, rng = null;
let state = null;        // { on, slots, solved }: see readState
let view = null;

const today = () => dayStamp(new Date(Date.now()));
const current = () => state.slots[state.on];
const keep = (now) => save(SAVE_STATE, writeState(state, now));

// Where place (r, c) is on the screen. The grid sits in the middle.
const leftOf = (p) => Math.floor((50 - (GAP_X * (p.side - 1) + 1)) / 2);
const colOn = (p, c) => leftOf(p) + c * GAP_X;
const rowOn = (r) => ROW_GRID + r * GAP_Y;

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
      view.at = 0;
    }
  } else if (!state.slots[state.on]) {
    state.slots[state.on] = levelPuzzle(state.on, rng);
    view.at = 0;
  }
  if (view.at >= current().islands.length) view.at = 0;
  clockOn(current(), now);
}

function switchTo(mode, now) {
  if (mode === state.on) return;
  clockOff(current(), now);
  state.on = mode;
  view.at = 0;
  view.says = "";
  view.hold = false;
  ready(now);
}

// Build or take away a bridge on edge k.
function build(k, now) {
  const p = current();
  if (p.done) return;
  const did = cycle(p, k);
  view.hold = false;
  view.says = did.ok ? "" : did.why;
  if (!did.ok) return;
  if (p.done) {
    clockOff(p, now);
    state.solved[state.on] = Math.min(MOST, state.solved[state.on] + 1);
  } else clockOn(p, now);
  keep(now);
}

function act(name, now) {
  if (!name || view.paused) return;
  const p = current();
  const asked = view.confirm;
  view.confirm = false;
  if (name.indexOf("island:") === 0) {
    view.at = Number(name.slice(7));
    view.hold = false;
    return;
  }
  if (name.indexOf("edge:") === 0) { build(Number(name.slice(5)), now); return; }
  if (name === "new") {
    view.hold = false;
    if (state.on === "daily") { view.says = p.done ? "done for today. a new one comes tomorrow" : "today's puzzle is the same all day"; return; }
    // A puzzle you have begun is not thrown away by one stray press.
    if (p.started && !p.done && !asked) { view.confirm = true; view.says = "press new again to leave this puzzle"; return; }
    state.slots[state.on] = levelPuzzle(state.on, rng);
    view.at = 0;
    view.says = "";
  } else if (MODES.indexOf(name) >= 0) {
    switchTo(name, now);
  } else return;
  keep(now);
}

// What is under a click: an island, or the water between two islands
// (the edge there), or nothing. On a row of islands the characters next
// to an island belong to the edge that way if there is one. On a row in
// between, an up-and-down edge takes its own column and one either side.
function under(col, row) {
  const p = current();
  const y = row - ROW_GRID;
  if (y < 0 || y > (p.side - 1) * GAP_Y) return null;
  let found = null;
  if (y % GAP_Y === 0) {
    const r = y / GAP_Y;
    p.islands.forEach((q, i) => { if (q.r === r && colOn(p, q.c) === col) found = "island:" + i; });
    if (found) return found;
    let across = -1, upDown = -1;
    p.edges.forEach((e, k) => {
      const a = p.islands[e.a], b = p.islands[e.b];
      if (e.across && a.r === r && col > colOn(p, a.c) && col < colOn(p, b.c)) across = k;
      if (!e.across && a.r < r && b.r > r && Math.abs(col - colOn(p, a.c)) <= 1) upDown = k;
    });
    // Where the two meet, the one with a bridge wins.
    if (across >= 0 && upDown >= 0) return "edge:" + (p.bridges[upDown] && !p.bridges[across] ? upDown : across);
    if (across >= 0) return "edge:" + across;
    if (upDown >= 0) return "edge:" + upDown;
    p.islands.forEach((q, i) => { if (q.r === r && Math.abs(colOn(p, q.c) - col) <= 1) found = "island:" + i; });
    return found;
  }
  p.edges.forEach((e, k) => {
    const a = p.islands[e.a], b = p.islands[e.b];
    if (!e.across && rowOn(a.r) < row && rowOn(b.r) > row && col >= colOn(p, a.c) - 1 && col <= colOn(p, a.c) + 2) found = "edge:" + k;
  });
  return found;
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
  view.shown = timeText(elapsed(p, now));
  screen.line(0, "BRIDGES", (p.mode === "daily" ? "daily " + p.day : p.size) + "   time " + view.shown);
  screen.line(ROW_INFO, "bridges " + placed(p) + " of " + needed(p),
    (p.mode === "daily" ? "daily" : p.size) + " solved " + state.solved[state.on], true);

  // Faint dots for the empty places, so the grid can be seen.
  for (let r = 0; r < p.side; r++) for (let c = 0; c < p.side; c++) screen.put(colOn(p, c), rowOn(r), "·", true);
  // The bridges: - or = across, | or a double upright line up and down.
  p.edges.forEach((e, k) => {
    const n = p.bridges[k];
    if (!n) return;
    const a = p.islands[e.a], b = p.islands[e.b];
    if (e.across) {
      const from = colOn(p, a.c) + 1, to = colOn(p, b.c);
      screen.put(from, rowOn(a.r), (n === 2 ? "=" : "-").repeat(to - from), p.done ? SOLVED : false);
    } else {
      for (let row = rowOn(a.r) + 1; row < rowOn(b.r); row++) screen.put(colOn(p, a.c), row, n === 2 ? "║" : "|", p.done ? SOLVED : false);
    }
  });
  // The islands. Bright while it needs more bridges, faint once it has
  // the right number, and red with a ! after it when it has too many.
  p.islands.forEach((q, i) => {
    const col = colOn(p, q.c), row = rowOn(q.r), has = degree(p, i);
    const over = has > q.n;
    screen.put(col, row, String(q.n), p.done ? SOLVED : over ? OVER : has === q.n);
    if (over) screen.put(col + 1, row, "!", OVER);
    if (i === view.at && !p.done) {
      screen.put(col - 1, row, view.hold ? "{" : "[", view.hold ? HOLD : false);
      if (!over) screen.put(col + 1, row, view.hold ? "}" : "]", view.hold ? HOLD : false);
    }
  });

  let says = view.says, faint = true;
  if (view.paused) says = "paused until you are back on the desktop";
  else if (p.done) {
    says = "solved in " + timeText(p.ms) + (p.mode === "daily" ? ". a new one comes tomorrow" : ". space for a new puzzle");
    faint = false;
  } else if (view.hold) { says = "which way? press an arrow, or space to let go"; faint = false; }
  else if (!says && !p.started) says = "space and an arrow, or w a s d, build bridges";
  screen.put(0, ROW_SAYS, says, faint && !view.confirm);

  // The buttons. The kind of puzzle on screen is in brackets.
  BUTTONS.forEach((b) => {
    const kind = MODES.indexOf(b.name) >= 0, on = b.name === state.on;
    screen.put(b.col, ROW_BUTTONS, b.name, kind ? !on : false);
    if (on) { screen.put(b.col - 1, ROW_BUTTONS, "["); screen.put(b.col + b.name.length, ROW_BUTTONS, "]"); }
    screen.area(b.name, b.col - 1, ROW_BUTTONS, b.name.length + 2);
  });
  screen.flush();
}

export const bridges = {
  id: "bridges",
  title: "Bridges",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = { at: 0, hold: false, says: "", confirm: false, paused: false, shown: "" };
    state = readState(load(SAVE_STATE, null), today());
    // A size puzzle that was already solved makes way for a new one.
    LEVELS.forEach((m) => { if (state.slots[m] && state.slots[m].done) state.slots[m] = null; });
    ready(now);
    keep(now);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const t = Date.now();
      act(name || under(col, row), t);
      draw(t);
    });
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
    view.hold = false;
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

  // The arrows move from island to island. W A S D build a bridge up, left,
  // down or right, through none, one and two. Space (or Enter) takes hold
  // of an island, and the next arrow builds that way instead of moving, so
  // the arrows and Space are enough. 1, 2 and 3 choose the size, T is
  // today's puzzle and N a new one. Once solved, Space or Enter gives a new
  // puzzle.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    const p = current();
    const way = { w: "up", a: "left", s: "down", d: "right" }[name];
    if (DIRS[name]) {
      view.confirm = false;
      if (view.hold) build(edgeFrom(p, view.at, name), now);
      else { view.at = step(p, view.at, name); view.says = ""; }
    } else if (way) {
      view.confirm = false;
      build(edgeFrom(p, view.at, way), now);
    } else if (name === "space" || name === "enter") {
      view.confirm = false;
      if (p.done) act("new", now);
      else { view.hold = !view.hold; view.says = ""; }
    } else if (name === "n") act("new", now);
    else if (name === "1") act("small", now);
    else if (name === "2") act("medium", now);
    else if (name === "3") act("large", now);
    else if (name === "t") act("daily", now);
    draw(now);
  },

  // Used by the tests to look inside.
  peek: () => ({ screen, tick, timer, state, view, puzzle: state ? current() : null }),
};
