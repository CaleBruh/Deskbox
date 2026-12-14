// Lander: an arcade game made of text.
//
// A small ship drifts in over rough ground. Bring it down gently onto one
// of three flat pads. Space fires the main engine, which slows the fall;
// left and right fire the side jets. Every burn uses fuel. Narrow pads are
// worth more. A good landing earns points and some fuel, and a harder place
// to land comes next. A crash costs fuel. When the fuel is gone, so is the
// run.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "landerBest_v1";
const SAVE_RUN = "landerRun_v1";         // a run that was hidden part-way

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 16;              // what you can see, in characters
const SHIP_W = 3, SHIP_H = 2;            // the ship is three wide and two tall
const THRUST = 5.5;                      // the main engine, rows a second each second
const SIDE = 6;                          // a side jet, columns a second each second
const BURN_MAIN = 25, BURN_SIDE = 10;    // fuel used each second
const SAFE_DOWN = 2, SAFE_ACROSS = 2.5;  // the fastest you may touch down
const START_FUEL = 500, MOST_FUEL = 999;
const CRASH_FUEL = 120;                  // what a crash costs
const LAND_FUEL = 40, LAND_POINTS = 100; // what a landing earns, times the pad's number
// (A careful test pilot uses 100 to 190 fuel for a landing, so even the x3
// pad gives back a little less than it costs, and every run ends.)
const LOW = 14;                          // the lowest row the ground can dip to
const DRIFT = 4.5;                       // how fast the ship is drifting when it arrives

// It gets harder place by place: stronger pull, narrower pads, taller hills.
const gravityAt = (level) => Math.min(3.4, 2 + 0.2 * level);
const padWidths = (level) => [Math.max(6, 10 - level), Math.max(5, 7 - Math.floor(level / 2)), Math.max(4, 5 - Math.floor(level / 3))];
const topAt = (level) => Math.max(6, 9 - Math.floor(level / 2));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// A place to land. h: for each column, the first row that is ground.
// pads: three flat stretches, worth x1, x2 and x3.
function newLand(level, rng) {
  const widths = padWidths(level), order = rng.shuffle([0, 1, 2]);
  const GAP = 3, EDGE = 1;
  const free = WIDE - widths[0] - widths[1] - widths[2] - 2 * GAP - 2 * EDGE;
  const cuts = [rng.int(free + 1), rng.int(free + 1), rng.int(free + 1)].sort((a, b) => a - b);
  const slack = [cuts[0], cuts[1] - cuts[0], cuts[2] - cuts[1]];
  const pads = [];
  let x = EDGE;
  order.forEach((k, i) => { x += slack[i]; pads.push({ x, w: widths[k], mult: k + 1, y: 0 }); x += widths[k] + GAP; });
  const top = topAt(level), rough = level >= 3 ? 2 : 1, h = [];
  let cur = top + 1 + rng.int(LOW - top - 1);
  for (let c = 0; c < WIDE; c++) {
    const pad = pads.find((p) => c >= p.x && c < p.x + p.w);
    if (pad) { if (c === pad.x) pad.y = cur; }
    else if (rng.next() < 0.6) cur = clamp(cur + (rng.int(2) ? 1 : -1) * (1 + rng.int(rough)), top, LOW);
    h.push(cur);
  }
  const stars = [];
  for (let i = 0; i < 14; i++) { const c = rng.int(WIDE), r = rng.int(HIGH); if (r < h[c] - 1) stars.push({ x: c, y: r }); }
  return { level, gravity: gravityAt(level), h, pads, stars };
}

// The ship arrives at the top, drifting in from one side.
function placeShip(run) {
  const fromLeft = run.level % 2 === 1;
  run.ship = { x: fromLeft ? 2 : WIDE - SHIP_W - 2, y: 0, vx: fromLeft ? DRIFT : -DRIFT, vy: 0 };
}

function newRun(rng) {
  const run = { level: 1, score: 0, fuel: START_FUEL, landings: 0, land: newLand(1, rng), ship: null, state: "fly", result: null };
  placeShip(run);
  return run;
}

// Which columns the ship is over, the row of its feet, and the highest
// ground under it.
function under(run) {
  const col = clamp(Math.round(run.ship.x), 0, WIDE - SHIP_W), feet = Math.round(run.ship.y) + SHIP_H - 1;
  let high = HIGH;
  for (let i = 0; i < SHIP_W; i++) high = Math.min(high, run.land.h[col + i]);
  return { col, feet, high };
}
const touching = (run) => { const u = under(run); return u.feet >= u.high; };

// Has the ship come down? If so, was it a landing or a crash?
function touch(run) {
  const u = under(run), s = run.ship;
  if (u.feet < u.high) return null;
  s.y = u.high - SHIP_H;                 // sit it on the ground
  const pad = run.land.pads.find((p) => u.col >= p.x && u.col + SHIP_W <= p.x + p.w);
  const down = s.vy, across = Math.abs(s.vx);
  if (pad && down <= SAFE_DOWN && across <= SAFE_ACROSS) {
    const points = LAND_POINTS * pad.mult, fuel = Math.min(MOST_FUEL - run.fuel, LAND_FUEL * pad.mult);
    run.score += points;
    run.fuel += fuel;
    run.landings++;
    run.result = { kind: "landed", mult: pad.mult, points, fuel, down, across };
    run.state = "down";
  } else {
    const lost = Math.min(run.fuel, CRASH_FUEL);
    run.fuel -= lost;
    if (run.fuel < 1) run.fuel = 0;
    run.result = { kind: "crashed", why: !pad ? "rocks" : down > SAFE_DOWN ? "fast" : "sideways", fuel: -lost, down, across };
    run.state = run.fuel > 0 ? "down" : "over";
  }
  s.vx = 0; s.vy = 0;
  return run.result.kind;
}

// A short time passes (seconds). keys: which engines are being fired.
function step(run, seconds, keys) {
  if (run.state !== "fly") return null;
  const s = run.ship;
  let ax = 0, ay = run.land.gravity;
  if (run.fuel > 0) {
    if (keys.main) { ay -= THRUST; run.fuel -= BURN_MAIN * seconds; }
    if (keys.left && !keys.right) { ax -= SIDE; run.fuel -= BURN_SIDE * seconds; }
    if (keys.right && !keys.left) { ax += SIDE; run.fuel -= BURN_SIDE * seconds; }
    if (run.fuel < 0) run.fuel = 0;
  }
  s.vx += ax * seconds; s.vy += ay * seconds;
  s.x += s.vx * seconds; s.y += s.vy * seconds;
  // The edges of the picture stop it, and so does the top.
  if (s.x < 0) { s.x = 0; s.vx = 0; }
  if (s.x > WIDE - SHIP_W) { s.x = WIDE - SHIP_W; s.vx = 0; }
  if (s.y < 0) { s.y = 0; if (s.vy < 0) s.vy = 0; }
  return touch(run);
}

// After coming down: on to the next place (after a landing), or the same
// kind of place again (after a crash).
function next(run, rng) {
  if (run.state !== "down") return false;
  if (run.result && run.result.kind === "landed") run.level++;
  run.land = newLand(run.level, rng);
  placeShip(run);
  run.state = "fly";
  run.result = null;
  return true;
}

// A saved run made safe to use (or null if it cannot be).
function tidyRun(saved) {
  if (!saved || typeof saved !== "object" || saved.state !== "fly") return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const num = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi;
  const L = saved.land, s = saved.ship;
  if (!whole(saved.level, 1, 9999) || !whole(saved.score, 0, 1e9) || !whole(saved.landings, 0, 1e9) || !num(saved.fuel, 0, MOST_FUEL)) return null;
  if (!L || !Array.isArray(L.h) || L.h.length !== WIDE || !L.h.every((v) => whole(v, 6, LOW))) return null;
  if (!Array.isArray(L.pads) || L.pads.length !== 3) return null;
  const pads = [];
  for (const p of L.pads) {
    if (!p || !whole(p.x, 0, WIDE - 4) || !whole(p.w, 4, 10) || p.x + p.w > WIDE || !whole(p.mult, 1, 3)) return null;
    for (let c = p.x; c < p.x + p.w; c++) if (L.h[c] !== L.h[p.x]) return null;
    pads.push({ x: p.x, w: p.w, mult: p.mult, y: L.h[p.x] });
  }
  if (!s || !num(s.x, 0, WIDE - SHIP_W) || !num(s.y, 0, HIGH) || !num(s.vx, -50, 50) || !num(s.vy, -50, 50)) return null;
  const stars = (Array.isArray(L.stars) ? L.stars : []).filter((t) => t && whole(t.x, 0, WIDE - 1) && whole(t.y, 0, HIGH - 1) && t.y < L.h[t.x] - 1).slice(0, 20).map((t) => ({ x: t.x, y: t.y }));
  const run = {
    level: saved.level, score: saved.score, fuel: saved.fuel, landings: saved.landings, state: "fly", result: null,
    land: { level: saved.level, gravity: gravityAt(saved.level), h: L.h.slice(), pads, stars },
    ship: { x: s.x, y: s.y, vx: s.vx, vy: s.vy },
  };
  return touching(run) ? null : run;
}

// A simple pilot, for the tests: it flies over to a pad, keeping above the
// hills on the way, then comes down slowing as it nears the ground. If it
// can land here, so can you.
function pilot(run, mult = 1) {
  const s = run.ship, land = run.land, pad = land.pads.find((p) => p.mult === mult) || land.pads[0];
  const tx = pad.x + (pad.w - SHIP_W) / 2, dx = tx - s.x;
  const wantVx = clamp(dx * 0.9, -5, 5);
  const keys = { main: false, left: s.vx > wantVx + 0.4, right: s.vx < wantVx - 0.4 };
  const over = Math.abs(dx) < 0.45 && Math.abs(s.vx) < 1.2;
  let high = HIGH;
  const a = Math.max(0, Math.floor(Math.min(s.x, tx)) - 1), b = Math.min(WIDE - 1, Math.ceil(Math.max(s.x, tx)) + SHIP_W);
  for (let c = a; c <= b; c++) high = Math.min(high, land.h[c]);
  const feet = s.y + SHIP_H;
  let wantVy;
  if (over) wantVy = Math.min(4, 0.7 + (pad.y - feet) * 0.6);
  else { const room = high - 2 - feet; wantVy = room > 0 ? Math.min(3, room * 0.8) : -1; }
  keys.main = s.vy > wantVy;
  return keys;
}

export const rules = {
  WIDE, HIGH, SHIP_W, SHIP_H, THRUST, SIDE, BURN_MAIN, BURN_SIDE, SAFE_DOWN, SAFE_ACROSS, START_FUEL, MOST_FUEL, CRASH_FUEL, LAND_FUEL, LAND_POINTS, LOW, DRIFT,
  gravityAt, padWidths, topAt, newLand, placeShip, newRun, under, touching, touch, step, next, tidyRun, pilot,
};

// ---------------------------------------------------------------- drawing
const ROWS = 20;
const ROW_FACTS = 1, FIELD_TOP = 2;      // rows 2 to 17 are the picture
const ROW_SAYS = 18, ROW_BUTTONS = 19;
const ROCK = "#6f7d8c", PAD = "#9be27a", SHIP = "#e8f0ff", FLAME = "#ff9a4d", STAR = "rgba(255,255,255,.3)", GOOD = "#9be27a", BAD = "#ff9a4d", CRASH = "#ff6470";
const TICK_MS = 30, PUFF_MS = 250, AGAIN_AFTER_MS = 500;
const CONTROLS = { space: "main", up: "main", w: "main", left: "left", a: "left", right: "right", d: "right" };
const WHY = { rocks: "missed the pad", fast: "came down too fast", sideways: "was moving sideways too fast" };

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

// mode: "idle" before the first run, "play", "wait" (stopped until you
// press again), "down" (landed or crashed, with more to come) or "over".
function freshView(now) {
  return { mode: "idle", lastTick: now, newBest: false, keys: { main: false, left: false, right: false }, puff: { main: 0, left: 0, right: 0 }, downAt: 0 };
}

function begin(now) {
  run = newRun(rng);
  view.mode = "play";
  view.lastTick = now;
  view.newBest = false;
}

// The run is over: keep the score if it is the best.
function finish() {
  view.mode = "over";
  if (run.score > best) {
    best = run.score;
    view.newBest = true;
    save(SAVE_BEST, best);
  }
  save(SAVE_RUN, null);
}

// Start, carry on, or go on to the next place. Not straight after coming
// down, so a key still held does not skip what happened.
function go(now) {
  if (view.mode === "idle" || (view.mode === "over" && now - view.downAt >= AGAIN_AFTER_MS)) begin(now);
  else if (view.mode === "down" && now - view.downAt >= AGAIN_AFTER_MS) { next(run, rng); view.mode = "play"; view.lastTick = now; }
  else if (view.mode === "wait") { view.mode = "play"; view.lastTick = now; }
}

// Which engines are firing: a key held down, or a short puff from a click.
const firing = (now) => ({
  main: view.keys.main || now < view.puff.main,
  left: view.keys.left || now < view.puff.left,
  right: view.keys.right || now < view.puff.right,
});

function tick() {
  if (!screen) return;
  const now = Date.now();
  if (view.mode === "play") {
    // Never try to catch up more than a tenth of a second after a stall.
    const what = step(run, Math.min(100, now - view.lastTick) / 1000, firing(now));
    if (what) {
      view.downAt = now;
      view.puff = { main: 0, left: 0, right: 0 };
      if (run.state === "over") finish(); else view.mode = "down";
    }
  }
  view.lastTick = now;
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "LANDER", "score " + (run ? run.score : 0) + "   best " + best);
  if (run) {
    const s = run.ship, land = run.land, flying = view.mode === "play" || view.mode === "wait" || view.mode === "idle";
    // The numbers that matter: fuel, and how fast it is moving each way.
    const fuel = Math.ceil(run.fuel), down = Math.round(s.vy * 10) / 10, across = Math.round(Math.abs(s.vx) * 10) / 10;
    screen.put(0, ROW_FACTS, "fuel " + fuel, fuel < 100 ? BAD : true);
    if (flying) {
      screen.put(11, ROW_FACTS, "down " + down.toFixed(1), s.vy <= SAFE_DOWN ? GOOD : BAD);
      screen.put(22, ROW_FACTS, "across " + across.toFixed(1) + (across < 0.05 ? "" : s.vx < 0 ? " <" : " >"), Math.abs(s.vx) <= SAFE_ACROSS ? GOOD : BAD);
    }
    const place = "place " + run.level;
    screen.put(screen.cols - place.length, ROW_FACTS, place, true);

    land.stars.forEach((t) => screen.put(t.x, FIELD_TOP + t.y, ".", STAR));
    // The ground, a row at a time. The top row of rock is lighter.
    for (let r = topAt(run.level); r < HIGH; r++) {
      let text = "", any = false;
      for (let c = 0; c < WIDE; c++) { const ch = r < land.h[c] ? " " : r === land.h[c] ? "▓" : "█"; if (ch !== " ") any = true; text += ch; }
      if (!any) continue;
      // (Written in runs, so the sky is not painted over the stars.)
      let from = 0;
      while (from < WIDE) {
        while (from < WIDE && text[from] === " ") from++;
        let to = from;
        while (to < WIDE && text[to] !== " ") to++;
        if (to > from) screen.put(from, FIELD_TOP + r, text.slice(from, to), ROCK);
        from = to;
      }
    }
    land.pads.forEach((p) => {
      screen.put(p.x, FIELD_TOP + p.y, "=".repeat(p.w), PAD);
      screen.put(p.x + Math.floor((p.w - 2) / 2), FIELD_TOP + p.y + 1, "x" + p.mult, PAD);
    });

    const col = clamp(Math.round(s.x), 0, WIDE - SHIP_W), row = FIELD_TOP + clamp(Math.round(s.y), 0, HIGH - SHIP_H);
    if (run.result && run.result.kind === "crashed") {
      screen.put(col, row, "x*x", CRASH);
      screen.put(col, row + 1, "*x*", CRASH);
    } else {
      screen.put(col, row, "/^\\", SHIP);
      screen.put(col, row + 1, "/ \\", SHIP);
      if (view.mode === "play" && run.fuel > 0) {
        const f = firing(now);
        if (f.main && row + 2 < FIELD_TOP + land.h[col + 1]) screen.put(col + 1, row + 2, "v", FLAME);
        if (f.left && !f.right && col + SHIP_W < WIDE) screen.put(col + SHIP_W, row, "~", FLAME);
        if (f.right && !f.left && col > 0) screen.put(col - 1, row, "~", FLAME);
      }
    }
  }
  // Three parts to click: a puff of the left jet, the main engine, the right jet.
  screen.area("puff:left", 0, FIELD_TOP, 16, HIGH);
  screen.area("puff:main", 16, FIELD_TOP, 18, HIGH);
  screen.area("puff:right", 34, FIELD_TOP, 16, HIGH);

  let says = "", button = "";
  const res = run && run.result;
  if (view.mode === "idle") { says = "land gently on a pad before the fuel runs out"; button = "start"; }
  else if (view.mode === "wait") { says = "stopped. press Space to carry on"; button = "carry on"; }
  else if (view.mode === "down" && res.kind === "landed") { says = "landed on the x" + res.mult + " pad: " + res.points + " points" + (res.fuel ? ", " + res.fuel + " fuel" : ""); button = "next place"; }
  else if (view.mode === "down") { says = "it " + WHY[res.why] + ". " + Math.round(-res.fuel) + " fuel lost"; button = "try again"; }
  else if (view.mode === "over") { says = "out of fuel after " + run.landings + (run.landings === 1 ? " landing" : " landings") + (view.newBest ? ": a new best" : ""); button = "again"; }
  else says = run.fuel > 0 ? "Space: engine. left and right: side jets" : "out of fuel";
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), view.mode === "play");
  if (button) screen.button("start", 0, ROW_BUTTONS, "[" + button + "]");
  screen.flush();
}

export const lander = {
  id: "lander",
  title: "Lander",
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
    else run = newRun(rng);       // something to look at before the first run
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "start") go(at);
      else if (name && name.indexOf("puff:") === 0) {
        // A click is a short puff of one engine. It also starts or carries on.
        if (view.mode !== "play") go(at);
        else view.puff[name.slice(5)] = at + PUFF_MS;
      }
      draw(at);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep a run that is under way, so it can be carried on next time. If it
    // has just come down, it is kept at the start of the next place.
    if (run && view) {
      if (view.mode === "down") { next(run, rng); save(SAVE_RUN, run); }
      else if (view.mode === "play" || view.mode === "wait") save(SAVE_RUN, run);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the ship stops where it is and waits.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.keys = { main: false, left: false, right: false };
    view.puff = { main: 0, left: 0, right: 0 };
    if (view.mode === "play") { view.mode = "wait"; save(SAVE_RUN, run); }
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    view.lastTick = Date.now();
    view.keys = { main: false, left: false, right: false };
    timer = setInterval(tick, TICK_MS);
    draw(Date.now());
  },

  // Space, the up arrow or W fire the main engine while held. Left and
  // right (or A and D) fire the side jets. A new press of the main engine
  // key (or Enter) also starts, carries on, and goes on to the next place.
  key(name) {
    if (!screen) return;
    const now = Date.now(), control = CONTROLS[name];
    if (control) {
      const newPress = !view.keys[control];
      view.keys[control] = true;
      if (control === "main" && newPress && view.mode !== "play") go(now);
    } else if (name === "enter") go(now);
    draw(now);
  },

  keyUp(name) {
    if (view && CONTROLS[name]) view.keys[CONTROLS[name]] = false;
  },

  peek: () => ({ run, view, screen, tick, timer, best }),
};
