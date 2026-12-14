// Ant Farm: an ant colony seen from the side, like a glass ant farm.
//
// The ants dig tunnels and chambers, fetch food that you drop on the
// surface, and carry it down to store it. Stored food buys more ants.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { facts } from "../desktop.js";
import { fresh, seeded } from "../random.js";

const SAVE = "antFarmSave_v1";

// ------------------------------------------------------------------ rules

// The farm is a grid of cells. Row 0 is the surface, where food lands and
// ants walk in the open. Rows 1 to 18 are soil that the ants dig through.
const W = 50;
const H = 19;
const ENTRANCE = 25;          // the column where the nest opens to the surface
const idx = (x, y) => y * W + x;

// The most ants a colony can have. Measured on this Mac (Apple M2, 8 GB):
// 120 ants take about a quarter of a thousandth of a second per tick, and
// even 1000 take little over one. So speed is not the limit. Room is: a
// finished nest has only about 200 cells, and 120 ants keep it busy
// without filling every tunnel.
const ANT_CAP = 120;
const START_ANTS = 10;
const ANT_SPEED = 4;          // cells per second at normal speed
const DIG_WORK = 8;           // seconds of one ant's work to dig one cell
const PILE = 30;              // pieces of food in one drop
const PILE_MAX = 90;          // the most one pile can hold
const PILES_MAX = 8;          // the most piles on the surface at once
const MAX_CHAMBERS = 8;
const AWAY_CAP = 2 * 3600;    // time away counts for at most 2 hours
// While the game is open and there is food to fetch, one ant brings in
// about one piece every 10 seconds (measured by running the colony in a
// script). While it is closed the colony works at one tenth of that.
const PIECE_SECONDS = 10;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

const isOpen = (S, x, y) => x >= 0 && x < W && y >= 0 && y < H && (y === 0 || S.soil[idx(x, y)] === 0);

// The cells of a chamber: three rows, the middle one the widest.
function chamberCells(ch) {
  const cells = [];
  for (let dy = -1; dy <= 1; dy++) {
    const half = dy === 0 ? ch.hw : ch.hw - 1;
    for (let x = ch.cx - half; x <= ch.cx + half; x++) cells.push([x, ch.cy + dy]);
  }
  return cells;
}

// A brand new colony: a short shaft down from the surface, one nest
// chamber, and a few ants inside it.
function newColony(now, seedText) {
  const soil = new Array(W * H).fill(1);
  for (let x = 0; x < W; x++) soil[idx(x, 0)] = 0;
  const nest = { cx: ENTRANCE, cy: 5, hw: 4, left: 0 };
  for (let y = 1; y <= 3; y++) soil[idx(ENTRANCE, y)] = 0;
  chamberCells(nest).forEach(([x, y]) => { soil[idx(x, y)] = 0; });
  const S = {
    v: 1, seed: String(seedText), food: 0, bought: 0, goals: 0, speed: 1, last: now,
    soil, chambers: [nest], queue: [],
    plan: { n: 0, shaftY: 6, side: -1, turn: "shaft", done: false },
    piles: [], ants: [],
  };
  const rng = seeded(S.seed + ":ants");
  for (let i = 0; i < START_ANTS; i++) S.ants.push(newAnt(S, rng));
  return S;
}

function newAnt(S, rng) {
  const [x, y] = rng.pick(chamberCells(S.chambers[0]));
  return { x, y, c: 0, s: "idle", t: -1, move: 0, d: rng.int(4) };
}

// What gets written to the save: everything that matters, and none of the
// working notes the game keeps while it runs.
function toSave(S, now) {
  return {
    v: 1, seed: S.seed, food: S.food, bought: S.bought, goals: S.goals, speed: S.speed, last: now,
    soil: S.soil.join(""),
    chambers: S.chambers.map((c) => ({ cx: c.cx, cy: c.cy, hw: c.hw, left: c.left })),
    queue: S.queue.map((q) => ({ x: q.x, y: q.y, c: q.c, w: q.w })),
    plan: Object.assign({}, S.plan),
    piles: S.piles.map((p) => ({ x: p.x, amt: p.amt })),
    ants: S.ants.map((a) => [a.x, a.y, a.c]),
  };
}

// Tidy up whatever was saved so the game can trust it. Anything that does
// not make sense gives a new colony instead.
function normalise(saved, now, seedText) {
  const blank = () => newColony(now, seedText);
  if (!saved || typeof saved !== "object" || typeof saved.soil !== "string" || saved.soil.length !== W * H) return blank();
  if (!Array.isArray(saved.chambers) || !saved.chambers.length || !Array.isArray(saved.ants) || !saved.plan) return blank();
  const num = (v, min, max, fallback) => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback);
  const cell = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < W && y >= 0 && y < H;
  const S = {
    v: 1, seed: String(saved.seed || seedText),
    food: num(saved.food, 0, 1e12, 0), bought: Math.floor(num(saved.bought, 0, 1000, 0)),
    goals: Math.floor(num(saved.goals, 0, GOALS.length, 0)), speed: saved.speed === 4 ? 4 : 1,
    last: num(saved.last, 0, 1e15, now),
    soil: saved.soil.split("").map((ch) => (ch === "0" ? 0 : 1)),
    chambers: [], queue: [], piles: [], ants: [],
    plan: {
      n: Math.floor(num(saved.plan.n, 0, 1e6, 0)), shaftY: Math.floor(num(saved.plan.shaftY, 6, H - 1, 6)),
      side: saved.plan.side === 1 ? 1 : -1, turn: saved.plan.turn === "branch" ? "branch" : "shaft", done: saved.plan.done === true,
    },
  };
  for (let x = 0; x < W; x++) S.soil[idx(x, 0)] = 0;
  saved.chambers.forEach((c) => {
    if (c && cell(c.cx, c.cy) && c.cy >= 2 && c.cy <= H - 2 && (c.hw === 3 || c.hw === 4) && c.cx - c.hw >= 0 && c.cx + c.hw < W) {
      S.chambers.push({ cx: c.cx, cy: c.cy, hw: c.hw, left: 0 });
    }
  });
  if (!S.chambers.length) return blank();
  (Array.isArray(saved.queue) ? saved.queue : []).forEach((q) => {
    if (q && cell(q.x, q.y) && q.y >= 1 && S.soil[idx(q.x, q.y)] === 1) {
      const c = Number.isInteger(q.c) && q.c >= 0 && q.c < S.chambers.length ? q.c : -1;
      S.queue.push({ x: q.x, y: q.y, c, w: num(q.w, 0, DIG_WORK, 0) });
      if (c >= 0) S.chambers[c].left++;
    }
  });
  (Array.isArray(saved.piles) ? saved.piles : []).slice(0, PILES_MAX).forEach((p) => {
    if (p && Number.isInteger(p.x) && p.x >= 0 && p.x < W && p.amt >= 1) S.piles.push({ x: p.x, amt: Math.floor(num(p.amt, 1, PILE_MAX, 1)) });
  });
  const rng = seeded(S.seed + ":back");
  saved.ants.slice(0, ANT_CAP).forEach((a) => {
    const ok = Array.isArray(a) && cell(a[0], a[1]) && isOpen(S, a[0], a[1]);
    const ant = newAnt(S, rng);
    if (ok) { ant.x = a[0]; ant.y = a[1]; ant.c = a[2] ? 1 : 0; }
    if (ant.c) ant.s = "store";
    S.ants.push(ant);
  });
  if (!S.ants.length) for (let i = 0; i < START_ANTS; i++) S.ants.push(newAnt(S, rng));
  return S;
}

// How far every cell is from the nearest of some starting cells, walking
// only through open cells. -1 means it cannot be reached. The ants use
// these maps to find their way: they just walk downhill.
function distances(S, starts) {
  const f = new Int16Array(W * H).fill(-1);
  const todo = [];
  starts.forEach(([x, y]) => {
    if (isOpen(S, x, y) && f[idx(x, y)] < 0) { f[idx(x, y)] = 0; todo.push(x, y); }
  });
  for (let i = 0; i < todo.length; i += 2) {
    const x = todo[i], y = todo[i + 1], d = f[idx(x, y)] + 1;
    for (let k = 0; k < 4; k++) {
      const nx = x + DIRS[k][0], ny = y + DIRS[k][1];
      if (isOpen(S, nx, ny) && f[idx(nx, ny)] < 0) { f[idx(nx, ny)] = d; todo.push(nx, ny); }
    }
  }
  return f;
}

// ---- the dig plan

// Is this whole box still untouched soil, and inside the farm?
function freeBox(S, x0, x1, y0, y1) {
  if (x0 < 1 || x1 > W - 2 || y0 < 1 || y1 > H - 1) return false;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (S.soil[idx(x, y)] !== 1) return false;
  return true;
}

// A side tunnel from the main shaft at row sy, going left (-1) or right
// (1), sloping down a little, with a chamber at its end. Gives the cells to
// dig in order, or null if it would run into something or leave the farm.
function branchCells(S, sy, side, length, hw, drop) {
  const path = [];
  let x = ENTRANCE, y = sy;
  for (let i = 1; i <= length; i++) {
    if (i % 3 === 0 && drop > 0) { y++; drop--; path.push([x, y]); }
    x += side;
    path.push([x, y]);
  }
  const ch = { cx: x + side * (hw + 1), cy: y, hw, left: 0 };
  if (ch.cy - 1 < 1 || ch.cy + 1 > H - 1) return null;
  const near = ENTRANCE + side, far = ch.cx + side * hw;
  // The tunnel and the chamber each need a spare row of soil above and
  // below, and the chamber a spare column beyond its end, so that nothing
  // ever merges with a neighbour.
  const row = (v) => Math.max(1, Math.min(H - 1, v));
  const ok = freeBox(S, Math.min(near, x), Math.max(near, x), row(sy - 1), row(y + 1))
    && freeBox(S, ch.cx - hw, ch.cx + hw, row(ch.cy - 2), row(ch.cy + 2))
    && far + side >= 0 && far + side < W && S.soil[idx(far + side, ch.cy)] === 1;
  if (!ok) return null;
  // Dig the chamber outward from where the tunnel meets it.
  const want = new Set(chamberCells(ch).map(([cx, cy]) => idx(cx, cy)));
  const order = [], todo = [[x + side, y]];
  want.delete(idx(x + side, y));
  for (let i = 0; i < todo.length; i++) {
    order.push(todo[i]);
    for (let k = 0; k < 4; k++) {
      const nx = todo[i][0] + DIRS[k][0], ny = todo[i][1] + DIRS[k][1];
      if (want.has(idx(nx, ny))) { want.delete(idx(nx, ny)); todo.push([nx, ny]); }
    }
  }
  return { path, chamber: ch, cells: order };
}

// Decide what to dig next and put its cells in the queue. The colony
// takes turns: push the main shaft a few rows deeper, then dig a side
// tunnel with a chamber, on alternate sides. Once the shaft reaches the
// bottom it fills in more side tunnels wherever there is room.
// Gives false when there is nothing left to dig.
function planNext(S) {
  const p = S.plan;
  for (let tries = 0; tries < 4 && !p.done; tries++) {
    const rng = seeded(S.seed + ":plan:" + p.n);
    p.n++;
    if (p.turn === "shaft" && p.shaftY < H - 1) {
      const rows = Math.min(3 + rng.int(2), H - 1 - p.shaftY);
      for (let i = 1; i <= rows; i++) S.queue.push({ x: ENTRANCE, y: p.shaftY + i, c: -1, w: 0 });
      p.shaftY += rows;
      p.turn = "branch";
      return true;
    }
    p.turn = "shaft";
    if (S.chambers.length >= MAX_CHAMBERS) { p.done = true; break; }
    const atBottom = p.shaftY >= H - 1;
    let found = null;
    for (let i = 0; i < (atBottom ? 60 : 12) && !found; i++) {
      const sy = atBottom ? 8 + rng.int(H - 8) : Math.max(8, p.shaftY - rng.int(2));
      const side = i % 2 === 0 ? p.side : -p.side;
      found = branchCells(S, sy, side, 6 + rng.int(7), 3 + rng.int(2), rng.int(3));
      if (found) found.side = side;
    }
    if (found) {
      const c = S.chambers.length;
      found.chamber.left = found.cells.length;
      S.chambers.push(found.chamber);
      found.path.forEach(([x, y]) => S.queue.push({ x, y, c: -1, w: 0 }));
      found.cells.forEach(([x, y]) => S.queue.push({ x, y, c, w: 0 }));
      p.side = -found.side;
      return true;
    }
    if (atBottom) p.done = true;
  }
  return false;
}

// The cells being dug right now: the first few in the queue that touch an
// open cell. A tunnel has one such cell, a chamber has several.
function digTargets(S) {
  const out = [];
  for (let i = 0; i < S.queue.length && i < 16 && out.length < 4; i++) {
    const q = S.queue[i];
    if (DIRS.some(([dx, dy]) => isOpen(S, q.x + dx, q.y + dy))) out.push(q);
  }
  return out;
}

// Finish digging one cell.
function openCell(S, q) {
  S.soil[idx(q.x, q.y)] = 0;
  S.queue.splice(S.queue.indexOf(q), 1);
  if (q.c >= 0) S.chambers[q.c].left--;
  S._maps = null; // the tunnels changed, so the ants' maps are out of date
}

const chambersDone = (S) => S.chambers.filter((c) => c.left === 0).length;
function deepest(S) {
  for (let y = H - 1; y >= 1; y--) for (let x = 0; x < W; x++) if (S.soil[idx(x, y)] === 0) return y;
  return 0;
}

// ---- food and ants

// Drop food on the surface. Gives false if there is too much lying about.
function dropFood(S, x) {
  x = Math.max(0, Math.min(W - 1, Math.round(x)));
  const pile = S.piles.find((p) => p.x === x);
  if (pile) {
    if (pile.amt >= PILE_MAX) return false;
    pile.amt = Math.min(PILE_MAX, pile.amt + PILE);
  } else {
    if (S.piles.length >= PILES_MAX) return false;
    S.piles.push({ x, amt: PILE });
  }
  S._maps = null;
  return true;
}

// Ten more ants cost stored food, and the price rises each time.
const antCost = (S) => Math.floor(60 * Math.pow(1.6, S.bought));
function buyAnts(S, rng) {
  if (S.ants.length >= ANT_CAP || S.food < antCost(S)) return false;
  S.food -= antCost(S);
  S.bought++;
  const n = Math.min(10, ANT_CAP - S.ants.length);
  for (let i = 0; i < n; i++) S.ants.push(newAnt(S, rng));
  return true;
}

// Ants walk at three quarters speed on an idle Mac and up to one and a
// half times speed on a busy one. "busy" is 0 for idle and 1 for flat out.
function busyFactor(busy) {
  if (!Number.isFinite(busy)) return 1;
  return 0.75 + 0.75 * Math.max(0, Math.min(1, busy));
}

// Food for the time the game was closed: one tenth of the usual rate.
function awayGain(S, now) {
  const seconds = Math.max(0, Math.min((now - S.last) / 1000, AWAY_CAP));
  return { seconds, food: Math.floor((S.ants.length / PIECE_SECONDS) * 0.1 * seconds) };
}

// ---- goals

const GOALS = [
  { text: "20 ants", of: "ants", n: 20 },
  { text: "100 food stored", of: "food", n: 100 },
  { text: "a second chamber", of: "chambers", n: 2 },
  { text: "50 ants", of: "ants", n: 50 },
  { text: "500 food stored", of: "food", n: 500 },
  { text: "four chambers", of: "chambers", n: 4 },
  { text: "a tunnel to the bottom", of: "depth", n: H - 1 },
  { text: ANT_CAP + " ants", of: "ants", n: ANT_CAP },
  { text: "5000 food stored", of: "food", n: 5000 },
];
function goalValue(S, goal) {
  if (goal.of === "ants") return S.ants.length;
  if (goal.of === "food") return Math.floor(S.food);
  if (goal.of === "chambers") return chambersDone(S);
  return deepest(S);
}
// The goal being worked on, or null when every one is reached.
function nextGoal(S) {
  const goal = GOALS[S.goals];
  if (!goal) return null;
  const value = goalValue(S, goal);
  return { text: goal.text, value, n: goal.n, percent: Math.min(100, (value / goal.n) * 100) };
}
// Tick off the next goal if it has been reached. Gives its text, or null.
function checkGoal(S) {
  const goal = GOALS[S.goals];
  if (!goal || goalValue(S, goal) < goal.n) return null;
  S.goals++;
  return goal.text;
}

// ---- one moment of colony life

// The maps the ants walk by. They are worked out again only when the
// tunnels or the food change.
function maps(S) {
  if (!S._maps) {
    const store = [];
    S.chambers.forEach((c) => { if (c.left === 0) chamberCells(c).forEach((cell) => store.push(cell)); });
    S._maps = {
      store: distances(S, store),
      food: distances(S, S.piles.filter((p) => p.amt > 0).map((p) => [p.x, 0])),
      dig: {},
      targets: digTargets(S),
    };
  }
  return S._maps;
}
function digMap(S, q) {
  const m = maps(S), key = idx(q.x, q.y);
  if (!m.dig[key]) m.dig[key] = distances(S, DIRS.map(([dx, dy]) => [q.x + dx, q.y + dy]));
  return m.dig[key];
}

// Take one step downhill on a map. Gives false if there is no way.
function stepDown(S, ant, map, rng) {
  const here = map[idx(ant.x, ant.y)];
  if (here <= 0) return false;
  let best = here, picks = [];
  for (let k = 0; k < 4; k++) {
    const nx = ant.x + DIRS[k][0], ny = ant.y + DIRS[k][1];
    if (!isOpen(S, nx, ny)) continue;
    const v = map[idx(nx, ny)];
    if (v < 0 || v > best) continue;
    if (v < best) { best = v; picks = []; }
    if (v < here) picks.push(k);
  }
  if (!picks.length) return false;
  const k = rng.pick(picks);
  ant.x += DIRS[k][0];
  ant.y += DIRS[k][1];
  ant.d = k;
  return true;
}

// An ant with nothing to do strolls about underground, mostly keeping
// its direction, and often just stands still.
function wander(S, ant, rng) {
  if (rng.next() < 0.5) return;
  const tryDir = (k) => {
    const nx = ant.x + DIRS[k][0], ny = ant.y + DIRS[k][1];
    if (ny < 1 || !isOpen(S, nx, ny)) return false;
    ant.x = nx; ant.y = ny; ant.d = k;
    return true;
  };
  if (rng.next() < 0.7 && tryDir(ant.d)) return;
  const k = rng.int(4);
  for (let i = 0; i < 4; i++) if (tryDir((k + i) % 4)) return;
}

// Move the colony forward by dt seconds. env.busy is how busy the Mac is.
// Gives back a list of what happened: "deliver", "dug", "chamber".
function step(S, dt, rng, env) {
  const events = [];
  if (!S.queue.length && !S.plan.done) { planNext(S); S._maps = null; }
  const pace = ANT_SPEED * busyFactor(env ? env.busy : undefined) * dt;

  // How many ants should dig: one in five, at least one, at most sixteen.
  // A bigger colony also puts more ants on each cell, so it digs faster
  // even along a tunnel, where only one cell can be worked at a time.
  const wantDiggers = S.queue.length ? Math.max(1, Math.min(16, Math.floor(S.ants.length / 5))) : 0;
  const crewMax = Math.max(1, Math.min(6, Math.ceil(wantDiggers / 2)));
  let diggers = 0, fetching = 0;
  const crew = {}; // how many ants are on each dig cell
  S.ants.forEach((a) => {
    if (a.s === "dig" || a.s === "digging") { diggers++; crew[a.t] = (crew[a.t] || 0) + 1; }
    if (a.s === "food") fetching++;
  });
  let pieces = 0;
  S.piles.forEach((p) => { pieces += p.amt; });

  for (const ant of S.ants) {
    ant.move += pace;
    let guard = 0;
    while (ant.move >= 1 && guard++ < 12) {
      ant.move -= 1;
      const m = maps(S);
      if (ant.s === "idle") {
        // Pick a job: dig if diggers are wanted, else fetch food, else stroll.
        const target = diggers < wantDiggers ? m.targets.filter((q) => (crew[idx(q.x, q.y)] || 0) < crewMax)[0] : null;
        if (target && digMap(S, target)[idx(ant.x, ant.y)] >= 0) {
          ant.s = "dig"; ant.t = idx(target.x, target.y);
          diggers++; crew[ant.t] = (crew[ant.t] || 0) + 1;
        } else if (pieces > fetching && m.food[idx(ant.x, ant.y)] >= 0) {
          ant.s = "food"; fetching++;
        } else if (ant.y === 0) {
          stepDown(S, ant, m.store, rng); // caught outside with nothing to do: go home
        } else {
          wander(S, ant, rng);
        }
      } else if (ant.s === "food") {
        const pile = S.piles.find((p) => p.x === ant.x && p.amt > 0);
        if (ant.y === 0 && pile) {
          pile.amt--; pieces--; fetching--;
          if (pile.amt === 0) { S.piles.splice(S.piles.indexOf(pile), 1); S._maps = null; }
          ant.c = 1; ant.s = "store";
        } else if (!stepDown(S, ant, m.food, rng)) {
          ant.s = "idle"; fetching--;
        }
      } else if (ant.s === "store") {
        if (m.store[idx(ant.x, ant.y)] === 0) {
          ant.c = 0; ant.s = "idle"; S.food++;
          events.push("deliver");
        } else if (!stepDown(S, ant, m.store, rng)) {
          ant.s = "idle"; // no way home: should never happen
        }
      } else if (ant.s === "dig") {
        const q = S.queue.find((item) => idx(item.x, item.y) === ant.t);
        if (!q) { ant.s = "idle"; ant.t = -1; }
        else if (digMap(S, q)[idx(ant.x, ant.y)] === 0) ant.s = "digging";
        else if (!stepDown(S, ant, digMap(S, q), rng)) { ant.s = "idle"; ant.t = -1; }
      } else {
        ant.move = 0; // digging: stay put
        break;
      }
    }
  }

  // The ants at a dig face each add their work.
  const work = pace / ANT_SPEED; // seconds of work, quicker on a busy Mac
  for (const ant of S.ants) {
    if (ant.s !== "digging") continue;
    const q = S.queue.find((item) => idx(item.x, item.y) === ant.t);
    if (!q) { ant.s = "idle"; ant.t = -1; continue; }
    q.w += work;
    if (q.w >= DIG_WORK) {
      openCell(S, q);
      events.push("dug");
      if (q.c >= 0 && S.chambers[q.c].left === 0) events.push("chamber");
    }
  }
  return events;
}

export const rules = {
  W, H, ENTRANCE, ANT_CAP, START_ANTS, ANT_SPEED, DIG_WORK, PILE, PILE_MAX, PILES_MAX, AWAY_CAP, PIECE_SECONDS, GOALS,
  idx, isOpen, chamberCells, newColony, newAnt, toSave, normalise, distances, freeBox, branchCells, planNext,
  digTargets, openCell, chambersDone, deepest, dropFood, antCost, buyAnts, busyFactor, awayGain,
  nextGoal, checkGoal, step,
};

// ------------------------------------------------------------ the screen

// Which row of the grid each thing is on.
const ROW_ANTS = 0, ROW_FOOD = 1, ROW_GOAL = 2, ROW_METER = 3, ROW_NOTE = 4;
const ROW_SKY = 5;            // the marker for the arrow keys, and tall piles
const ROW_SURFACE = 6;        // row 0 of the farm; soil rows follow it
const ROW_BUTTONS = ROW_SURFACE + H + 1; // 26
const ROWS = ROW_BUTTONS + 1;            // 27
const TICK_MS = 66;           // about 15 redraws a second
const SOIL = ":";             // what soil is drawn with, dim

let screen = null;
let timer = null;
let rng = null;
let S = null;
let view = null;

function freshView(now) {
  return {
    lastTick: now, lastSave: now,
    note: "", noteLabel: "", noteUntil: 0,  // the line under the meter
    marker: ENTRANCE, showMarker: false,     // where Space drops food
    focus: 0,                                // 0 = the surface, 1 to 3 = the buttons
    resetUntil: 0,
    ticks: 0, tickMs: 0, worstMs: 0,         // how long the game's own work takes
    paused: false,                           // true while you are away from the desktop
  };
}

function note(label, text, now, ms) {
  view.noteLabel = label; view.note = text; view.noteUntil = now + ms;
}

function act(name, now, col) {
  if (name === "farm") {
    if (!dropFood(S, col)) note("", "that is plenty for the ants to carry", now, 2500);
  } else if (name === "add") {
    if (S.ants.length >= ANT_CAP) note("", "the colony is full", now, 2500);
    else if (!buyAnts(S, rng)) note("", "ten ants cost " + antCost(S) + " food", now, 2500);
  } else if (name === "speed") {
    S.speed = S.speed === 4 ? 1 : 4;
  } else if (name === "reset") {
    if (now < view.resetUntil) {
      S = newColony(now, "colony-" + rng.int(1e9));
      view.resetUntil = 0;
      save(SAVE, toSave(S, now));
    } else {
      view.resetUntil = now + 3000;
    }
  }
}

function tick() {
  const now = Date.now();
  const began = typeof performance !== "undefined" ? performance.now() : now;
  // If the Mac stalls, the colony does not leap ahead.
  const dt = Math.min(0.2, Math.max(0, (now - view.lastTick) / 1000));
  view.lastTick = now;
  step(S, dt * S.speed, rng, { busy: facts().busy });
  const reached = checkGoal(S);
  if (reached) note("GOAL REACHED", reached, now, 6000);
  if (now - view.lastSave >= 10000) {
    save(SAVE, toSave(S, now));
    view.lastSave = now;
  }
  draw(now);
  const took = (typeof performance !== "undefined" ? performance.now() : Date.now()) - began;
  view.ticks++; view.tickMs += took; view.worstMs = Math.max(view.worstMs, took);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(ROW_ANTS, "ANTS", S.ants.length + " of " + ANT_CAP);
  screen.line(ROW_FOOD, "FOOD STORED", String(Math.floor(S.food)));
  const goal = nextGoal(S);
  if (goal) screen.line(ROW_GOAL, "NEXT GOAL", goal.text);
  else screen.line(ROW_GOAL, "GOALS", "all " + GOALS.length + " reached");
  screen.meter(ROW_METER, goal ? goal.percent : 100);
  if (view.paused) screen.line(ROW_NOTE, "PAUSED", "until you are back on the desktop");
  else if (now < view.noteUntil) screen.line(ROW_NOTE, view.noteLabel, view.note);

  // Soil, drawn dim, in runs so each row is only a few pieces of text.
  for (let y = 1; y < H; y++) {
    let x = 0;
    while (x < W) {
      if (S.soil[idx(x, y)] !== 1) { x++; continue; }
      let end = x;
      while (end < W && S.soil[idx(end, y)] === 1) end++;
      screen.put(x, ROW_SURFACE + y, SOIL.repeat(end - x), true);
      x = end;
    }
  }
  // A cell that is more than half dug looks thinner.
  S.queue.forEach((q) => { if (q.w >= DIG_WORK / 2) screen.put(q.x, ROW_SURFACE + q.y, ".", true); });

  // Stored food, shown as dim stars on the chamber floors: one for every 25.
  let stars = Math.ceil(S.food / 25);
  S.chambers.forEach((c) => {
    if (c.left !== 0) return;
    chamberCells(c).reverse().forEach(([x, y]) => { if (stars > 0) { screen.put(x, ROW_SURFACE + y, "*", true); stars--; } });
  });

  // Food on the surface. A big pile stands two high.
  S.piles.forEach((p) => {
    screen.put(p.x, ROW_SURFACE, "*");
    if (p.amt > PILE) screen.put(p.x, ROW_SKY, "*");
  });
  if (view.showMarker && view.focus === 0) screen.put(view.marker, ROW_SKY, "v", true);

  // The ants. One carrying food is drawn as @.
  S.ants.forEach((a) => screen.put(a.x, ROW_SURFACE + a.y, a.c ? "@" : "a"));

  screen.area("farm", 0, ROW_SKY, W, H + 1);

  // The buttons.
  const mark = (n) => (view.focus === n ? ">" : " ");
  const full = S.ants.length >= ANT_CAP;
  const addText = full ? "colony full" : "add 10 ants (" + antCost(S) + ")";
  screen.put(0, ROW_BUTTONS, mark(1));
  screen.button("add", 1, ROW_BUTTONS, addText, full || S.food < antCost(S));
  const speedText = "speed " + S.speed + "x";
  screen.put(24, ROW_BUTTONS, mark(2));
  screen.button("speed", 25, ROW_BUTTONS, speedText);
  const resetText = now < view.resetUntil ? "again to wipe it" : "start over";
  screen.put(W - resetText.length - 1, ROW_BUTTONS, mark(3));
  screen.button("reset", W - resetText.length, ROW_BUTTONS, resetText, now >= view.resetUntil);
  screen.flush();
}

const BUTTONS = ["farm", "add", "speed", "reset"];

// Add the food earned while the game was closed or paused, counted from
// the time in S.last, and say so if it was a minute or more.
function addAwayFood(now) {
  const away = awayGain(S, now);
  S.last = now;
  if (away.food <= 0) return;
  S.food += away.food;
  if (away.seconds < 60) return;
  const h = Math.floor(away.seconds / 3600), m = Math.floor((away.seconds % 3600) / 60);
  note("WHILE AWAY", "+" + away.food + " food in " + (h ? h + "h " + String(m).padStart(2, "0") + "m" : m + "m"), now, 30000);
}

export const antFarm = {
  id: "ant-farm",
  title: "Ant Farm",
  rows: ROWS, // how many rows of text the game uses
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    S = normalise(load(SAVE, null), now, "colony-" + rng.int(1e9));
    view = freshView(now);

    // Food for the time the game was closed.
    addAwayFood(now);
    save(SAVE, toSave(S, now));

    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const t = Date.now(); act(name, t, col); draw(t); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // If it was paused, the time it was paused from still stands.
    if (S) save(SAVE, toSave(S, view && view.paused ? S.last : Date.now()));
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the ants stand still and the picture stays.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    S.last = now;
    save(SAVE, toSave(S, now));
    view.paused = true;
    draw(now);
  },

  // You are back. The colony earned a little food while you were gone,
  // just as it does while the game is closed.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    addAwayFood(now);
    save(SAVE, toSave(S, now));
    view.paused = false;
    view.lastTick = now;
    view.lastSave = now;
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // Left and right move the marker along the surface and Space drops food
  // there. Down goes to the buttons, where left and right pick one and
  // Space presses it. Up goes back to the surface.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    if (name === "down") view.focus = Math.max(1, view.focus);
    else if (name === "up") view.focus = 0;
    else if (name === "left" || name === "right") {
      const by = name === "left" ? -1 : 1;
      if (view.focus === 0) view.marker = Math.max(0, Math.min(W - 1, view.marker + by));
      else view.focus = Math.max(1, Math.min(3, view.focus + by));
    } else if (name === "space" || name === "enter") act(BUTTONS[view.focus], now, view.marker);
    else if (name === "a") act("add", now);
    else if (name === "s") act("speed", now);
    view.showMarker = true;
    draw(now);
  },

  // How long the game's own work took, for the report from the real desktop.
  report() {
    if (!view || !view.ticks) return null;
    return { game: "ant-farm", ants: S.ants.length, ticks: view.ticks, averageMs: +(view.tickMs / view.ticks).toFixed(3), worstMs: +view.worstMs.toFixed(3) };
  },

  // Used by the tests to look inside.
  peek: () => ({ S, view, screen, tick, timer }),
};
