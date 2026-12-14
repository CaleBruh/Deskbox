// Cave Flyer: an arcade game made of text.
//
// A small ship flies through a cave that scrolls past from right to left.
// Hold Space to rise; let go and it falls. Touch the roof or the floor and
// the run is over. The further you get, the faster the cave goes by and the
// narrower it gets, with spikes sticking out. Crystals (*) are worth extra.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "caveFlyerBest_v1";
const SAVE_RUN = "caveFlyerRun_v1";      // a run that was hidden part-way

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 16;      // the piece of cave you can see, in characters
const SHIP_X = 6, SHIP_W = 2;    // the ship is two characters, near the left
const GRAVITY = 15;              // rows a second, each second, downward
const THRUST = 30;               // and upward while you hold Space (so 15 up in all)
const MAX_V = 8;                 // the fastest it can rise or fall, rows a second
const START_TOP = 3, START_GAP = 10;
const SPIKES_FROM = 120;         // no spikes for the first stretch
const GEM_POINTS = 10;

// How fast the cave goes by (columns a second) and how tall the opening is
// (rows), by how far you have flown.
const speedAt = (dist) => Math.min(20, 11 + dist / 100);
const gapAt = (dist) => Math.max(6, START_GAP - Math.floor(dist / 200));
// The cave may climb or drop one row in this many columns. The faster it
// goes by, the gentler it has to be, or the ship could not follow it.
const slopeAt = (dist) => Math.ceil(speedAt(dist) / 4);

const score = (run) => run.dist + GEM_POINTS * run.gems;

// One column of the cave: t rows of roof, then g open rows, then floor.
// m is the row of a crystal, or -1.
function newRun() {
  const cols = [];
  for (let i = 0; i < WIDE; i++) cols.push({ t: START_TOP, g: START_GAP, m: -1 });
  return {
    cols, dist: 0, gems: 0, y: START_TOP + START_GAP / 2 - 0.5, vy: 0, over: null,
    make: { top: START_TOP, gap: START_GAP, target: START_TOP, turnIn: 6, n: 0, spikeIn: 10, gemIn: 20 },
  };
}

// Make the next column on the right.
function nextColumn(run, rng) {
  const k = run.make, ahead = run.dist + WIDE;       // how far along this column is
  k.n++;
  // The opening gets narrower: the floor comes up a row.
  const want = gapAt(ahead);
  if (k.gap > want) k.gap--;
  // The cave wanders toward a height it picks now and then.
  const lowest = HIGH - k.gap - 1;                   // the roof can be from 1 row to this many
  if (--k.turnIn <= 0) { k.target = 1 + rng.int(lowest); k.turnIn = 10 + rng.int(15); }
  if (k.n % slopeAt(ahead) === 0) k.top += Math.sign(k.target - k.top);
  k.top = Math.max(1, Math.min(lowest, k.top));
  const col = { t: k.top, g: k.gap, m: -1 };
  // A spike: a little more rock from the roof or the floor, for one column.
  if (ahead >= SPIKES_FROM && --k.spikeIn <= 0) {
    k.spikeIn = 8 + rng.int(14);
    const size = Math.min(col.g - 5, col.g >= 8 ? 1 + rng.int(2) : 1);
    if (size > 0) { if (rng.int(2)) col.t += size; col.g -= size; }
  }
  if (--k.gemIn <= 0) { k.gemIn = 28 + rng.int(21); col.m = col.t + rng.int(col.g); }
  return col;
}

// Which rock the ship is touching: "roof", "floor" or null.
function hit(run) {
  const row = Math.round(run.y);
  for (let i = 0; i < SHIP_W; i++) {
    const c = run.cols[SHIP_X + i];
    if (row < c.t) return "roof";
    if (row >= c.t + c.g) return "floor";
  }
  return null;
}

// Pick up a crystal the ship is on.
function collect(run) {
  const row = Math.round(run.y);
  let got = 0;
  for (let i = 0; i < SHIP_W; i++) {
    const c = run.cols[SHIP_X + i];
    if (c.m === row) { c.m = -1; run.gems++; got++; }
  }
  return got;
}

// The cave moves one column to the left.
function advance(run, rng) {
  if (run.over) return run.over;
  run.cols.shift();
  run.cols.push(nextColumn(run, rng));
  run.dist++;
  collect(run);
  run.over = hit(run);
  return run.over;
}

// The ship rises or falls for a short time (seconds).
function fly(run, seconds, holding) {
  if (run.over) return run.over;
  run.vy += (GRAVITY - (holding ? THRUST : 0)) * seconds;
  run.vy = Math.max(-MAX_V, Math.min(MAX_V, run.vy));
  run.y = Math.max(-1, Math.min(HIGH, run.y + run.vy * seconds));
  collect(run);
  run.over = hit(run);
  return run.over;
}

// A saved run made safe to use (or null if it cannot be).
function tidyRun(saved) {
  if (!saved || typeof saved !== "object" || saved.over || !Array.isArray(saved.cols) || saved.cols.length !== WIDE) return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const cols = [];
  for (const c of saved.cols) {
    if (!c || !whole(c.t, 1, HIGH - 6) || !whole(c.g, 5, START_GAP) || c.t + c.g > HIGH - 1) return null;
    cols.push({ t: c.t, g: c.g, m: whole(c.m, c.t, c.t + c.g - 1) ? c.m : -1 });
  }
  const k = saved.make;
  if (!k || !whole(saved.dist, 0, 1e9) || !whole(saved.gems, 0, 1e9) || typeof saved.y !== "number" || !isFinite(saved.y)) return null;
  if (!whole(k.gap, 6, START_GAP) || !whole(k.top, 1, HIGH - k.gap - 1) || !whole(k.target, 1, HIGH - 6) || !whole(k.n, 0, 1e9)) return null;
  const count = (v) => (Number.isInteger(v) ? Math.max(0, Math.min(60, v)) : 1);
  const run = {
    cols, dist: saved.dist, gems: saved.gems, y: saved.y, vy: 0, over: null,
    make: { top: k.top, gap: k.gap, target: k.target, turnIn: count(k.turnIn), n: k.n, spikeIn: count(k.spikeIn), gemIn: count(k.gemIn) },
  };
  return hit(run) ? null : run;
}

// A simple pilot, for the tests: it looks a few columns ahead and aims for
// the middle of what is open. If it can fly the cave, the cave can be flown.
function pilot(run, lookAhead = 6) {
  let lo = -Infinity, hi = Infinity;
  for (let i = 0; i < SHIP_W + lookAhead; i++) {
    const c = run.cols[SHIP_X + i];
    const nlo = Math.max(lo, c.t), nhi = Math.min(hi, c.t + c.g - 1);
    if (nlo > nhi) break;
    lo = nlo; hi = nhi;
  }
  return run.y + run.vy * 0.2 > (lo + hi) / 2;
}

export const rules = {
  WIDE, HIGH, SHIP_X, SHIP_W, GRAVITY, THRUST, MAX_V, START_TOP, START_GAP, SPIKES_FROM, GEM_POINTS,
  speedAt, gapAt, slopeAt, score, newRun, nextColumn, hit, collect, advance, fly, tidyRun, pilot,
};

// ---------------------------------------------------------------- drawing
const ROWS = 20;
const FIELD_TOP = 1;                      // rows 1 to 16 are the cave
const ROW_SAYS = 18, ROW_BUTTONS = 19;
const ROCK = "#6f7d8c", SHIP = "#ffe08a", FLAME = "#ff9a4d", GEM = "#7fe7ff", CRASH = "#ff6470";
const TICK_MS = 30, FLAP_MS = 220, AGAIN_AFTER_MS = 500;
const RISE_KEYS = { space: true, up: true, w: true };
const ENDINGS = { roof: "it hit the roof", floor: "it hit the floor" };

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

// mode: "idle" before the first run, "play", "wait" (stopped until you
// press again), or "over".
function freshView(now) {
  return { mode: "idle", lastTick: now, owed: 0, newBest: false, holding: false, flapUntil: 0, overAt: 0 };
}

function begin(now) {
  run = newRun();
  view.mode = "play";
  view.lastTick = now;
  view.owed = 0;
  view.newBest = false;
}

function finish(now) {
  view.mode = "over";
  view.overAt = now;
  // (Whether Space is held is left as it is: a key still down after the
  // crash must not count as a new press.)
  view.flapUntil = 0;
  if (score(run) > best) {
    best = score(run);
    view.newBest = true;
    save(SAVE_BEST, best);
  }
  save(SAVE_RUN, null);
}

// Start a run, or carry on with one that was stopped. Not straight after a
// crash, so a key still held down does not start the next run by itself.
function go(now) {
  if (view.mode === "idle" || (view.mode === "over" && now - view.overAt >= AGAIN_AFTER_MS)) begin(now);
  else if (view.mode === "wait") { view.mode = "play"; view.lastTick = now; view.owed = 0; }
}

const rising = (now) => view.holding || now < view.flapUntil;

function tick() {
  if (!screen) return;
  const now = Date.now();
  if (view.mode === "play") {
    // Never try to catch up more than a tenth of a second after a stall.
    const ms = Math.min(100, now - view.lastTick);
    fly(run, ms / 1000, rising(now));
    view.owed += ms;
    let moved = 0;
    while (!run.over && view.owed >= 1000 / speedAt(run.dist) && moved < 4) {
      view.owed -= 1000 / speedAt(run.dist);
      moved++;
      advance(run, rng);
    }
    if (run.over) finish(now);
  }
  view.lastTick = now;
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "CAVE FLYER", "score " + (run ? score(run) : 0) + "   best " + best);
  if (run) {
    // The rock, a row at a time. The row of rock next to the opening is lighter.
    for (let r = 0; r < HIGH; r++) {
      let text = "";
      for (let c = 0; c < WIDE; c++) {
        const col = run.cols[c];
        text += r >= col.t && r < col.t + col.g ? " " : r === col.t - 1 || r === col.t + col.g ? "▓" : "█";
      }
      screen.put(0, FIELD_TOP + r, text, ROCK);
    }
    for (let c = 0; c < WIDE; c++) if (run.cols[c].m >= 0) screen.put(c, FIELD_TOP + run.cols[c].m, "*", GEM);
    const row = FIELD_TOP + Math.max(0, Math.min(HIGH - 1, Math.round(run.y)));
    if (view.mode === "over") screen.put(SHIP_X, row, "XX", CRASH);
    else {
      if (view.mode === "play" && rising(now)) screen.put(SHIP_X - 1, row, "~", FLAME);
      screen.put(SHIP_X, row, "=>", SHIP);
    }
  }
  screen.area("field", 0, FIELD_TOP, WIDE, HIGH);

  let says = "", button = "";
  if (view.mode === "idle") { says = "hold Space to rise, let go to fall. collect the *"; button = "start"; }
  else if (view.mode === "wait") { says = "stopped. press Space to carry on"; button = "carry on"; }
  else if (view.mode === "over") { says = ENDINGS[run.over] + " at " + score(run) + (view.newBest ? ": a new best" : ""); button = "again"; }
  else says = "hold Space, or click, to rise";
  screen.put(0, ROW_SAYS, says, view.mode === "play");
  if (button) screen.button("start", 0, ROW_BUTTONS, "[" + button + "]");
  screen.flush();
}

export const caveFlyer = {
  id: "cave-flyer",
  title: "Cave Flyer",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    best = Math.max(0, Math.floor(Number(load(SAVE_BEST, 0)) || 0));
    view = freshView(now);
    // A run that was hidden part-way waits where it was left.
    run = tidyRun(load(SAVE_RUN, null));
    if (run) view.mode = "wait";
    else run = newRun();          // something to look at before the first run
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "start") go(at);
      else if (name === "field") {
        // A click is a short push upward. It also starts or carries on.
        if (view.mode !== "play") go(at);
        if (view.mode === "play") view.flapUntil = at + FLAP_MS;
      }
      draw(at);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep a run that is under way, so it can be carried on next time.
    if (run && view && (view.mode === "play" || view.mode === "wait")) save(SAVE_RUN, run);
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the ship stops where it is and waits.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.holding = false;
    view.flapUntil = 0;
    if (view.mode === "play") { view.mode = "wait"; run.vy = 0; save(SAVE_RUN, run); }
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    view.lastTick = Date.now();
    view.owed = 0;
    view.holding = false;
    timer = setInterval(tick, TICK_MS);
    draw(Date.now());
  },

  // Space, the up arrow or W: hold to rise. A new press of one of them (or
  // Enter) also starts a run, and carries on with a stopped one.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    if (RISE_KEYS[name]) {
      const newPress = !view.holding;
      view.holding = true;
      if (newPress && view.mode !== "play") go(now);
    } else if (name === "enter") go(now);
    draw(now);
  },

  keyUp(name) {
    if (view && RISE_KEYS[name]) view.holding = false;
  },

  peek: () => ({ run, view, screen, tick, timer, best }),
};
