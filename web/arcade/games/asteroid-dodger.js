// Asteroid Dodger: steer a ship along the bottom and avoid falling rocks
// for as long as you can. The score is the time survived.
//
// The rocks are the largest files on this Mac, each drawn as its size
// (10.0G, 752M), so the field looks like a list of file sizes drifting down.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { facts, sizeText } from "../desktop.js";
import { fresh } from "../random.js";

const SAVE_BEST = "asteroidDodgerBest_v1"; // the same name the old game used
const SAVE_NEAR = "asteroidDodgerNear_v1"; // most near misses in one run
const SAVE_RUN = "asteroidDodgerRun_v1";   // a run that was hidden part-way

// ------------------------------------------------------------------ rules

// The field is 50 columns by 24 rows. Positions are kept as fractions and
// only rounded to a cell when drawn, so movement stays smooth and fair.
const COLS = 50;
const FIELD_ROWS = 24;
const SHIP_ROW = FIELD_ROWS - 1;  // the ship sits on the bottom row
const SHIP_HALF = 1.5;            // the ship is drawn 3 characters wide
const KEY_SPEED = 30;             // columns per second with the arrow keys

const WAVE_ON = 20;               // seconds of rocks
const WAVE_OFF = 4;               // seconds of breather
const CHARGE_FULL = 5;            // near misses needed for a shield

// Which wave it is at a given time, and whether it is the breather.
function phase(t) {
  const cycle = WAVE_ON + WAVE_OFF;
  return { wave: Math.floor(t / cycle) + 1, breather: t % cycle >= WAVE_ON };
}
// Rows per second for an ordinary rock. Wave 1 is gentle.
function fallSpeed(wave) {
  return Math.min(14, 5 * Math.pow(1.15, wave - 1));
}
// Seconds between rocks.
function spawnGap(wave) {
  return Math.max(0.22, 0.85 * Math.pow(0.8, wave - 1));
}

// How a rock looks. A big one is three rows; the others are one.
function shape(kind, label) {
  if (kind === "big") return ["." + "-".repeat(label.length) + ".", "|" + label + "|", "'" + "-".repeat(label.length) + "'"];
  if (kind === "mid") return ["[" + label + "]"];
  if (kind === "shield") return ["(+)"];
  return [label];
}

// The biggest two files make big rocks, the next four ordinary ones, and
// the rest small fast ones.
function pickFile(kind, files, rng) {
  if (!files || files.length === 0) return null;
  const group = kind === "big" ? files.slice(0, 2) : kind === "mid" ? files.slice(2, 6) : files.slice(6);
  return rng.pick(group.length ? group : files);
}

// Wave 1 has only ordinary rocks. After that some are small and fast, and
// some are big and slow.
function pickKind(wave, rng) {
  if (wave < 2) return "mid";
  const r = rng.next();
  return r < 0.12 ? "big" : r < 0.37 ? "small" : "mid";
}

const SPEED_FACTOR = { mid: 1, small: 1.8, big: 0.6 };

function makeRock(kind, wave, rng, files) {
  const file = pickFile(kind, files, rng);
  const label = file ? file.size : kind === "small" ? "##" : "###";
  const lines = shape(kind, label);
  const w = lines[0].length;
  return {
    kind, lines, w, h: lines.length,
    name: file ? file.name : "a rock",
    label,
    bytes: file ? file.bytes : 0,
    x: rng.next() * (COLS - w),
    y: -lines.length,
    vx: 0,
    vy: fallSpeed(wave) * SPEED_FACTOR[kind] * (0.85 + 0.3 * rng.next()),
    // A big rock breaks in two somewhere between a third and half way down.
    splitAt: kind === "big" ? 7 + rng.next() * 5 : null,
    closest: Infinity, // how near it came to the ship, for near misses
  };
}

function makePickup(rng) {
  const lines = shape("shield", "");
  return {
    kind: "shield", lines, w: 3, h: 1, name: "shield", label: "", bytes: 0,
    x: rng.next() * (COLS - 3), y: -1, vx: 0, vy: 4, splitAt: null, closest: Infinity,
  };
}

// The two halves of a big rock. Each is half the file.
function splitRock(rock) {
  const label = rock.bytes ? sizeText(rock.bytes / 2) : "##";
  return [-1, 1].map((side) => {
    const lines = shape("small", label);
    const w = lines[0].length;
    return {
      kind: "small", lines, w, h: 1, name: rock.name, label, bytes: rock.bytes / 2,
      x: side < 0 ? rock.x : rock.x + rock.w - w,
      y: rock.y + 1,
      vx: side * 4,
      vy: rock.vy * 1.6,
      splitAt: null, closest: Infinity,
    };
  });
}

// Hits and near misses are worked out from the cells that are drawn, not
// from the exact positions. So what you see is what counts: a crash is
// always a rock drawn on top of the ship, and never anything else.

// The cell a thing is drawn in.
const rockCol = (rock) => Math.round(rock.x);
const rockRow = (rock) => Math.round(rock.y);
const shipCol = (shipX) => Math.round(shipX - SHIP_HALF); // the ship's left cell

// Is any row of the rock drawn on the ship's row?
function besideShip(rock) {
  const top = rockRow(rock);
  return top <= SHIP_ROW && top + rock.h - 1 >= SHIP_ROW;
}
// The number of empty cells between the rock and the ship, side to side.
// 0 means they touch side by side. Less than 0 means they overlap.
function gapTo(rock, shipX) {
  const left = rockCol(rock), ship = shipCol(shipX);
  return Math.max(left - (ship + 3), ship - (left + rock.w));
}
// A hit is the rock and the ship sharing at least one cell.
function hits(rock, shipX) {
  return besideShip(rock) && gapTo(rock, shipX) < 0;
}

function newRun() {
  return {
    t: 0,              // seconds survived
    shipX: COLS / 2,   // the middle of the ship
    rocks: [],
    spawnIn: 1.2,      // seconds until the next rock
    pickupIn: 18,      // seconds until the next shield pickup
    shield: false,
    charge: 0,         // near misses toward the next shield
    near: 0,           // near misses this run
    safeFor: 0,        // seconds of safety left after the shield took a hit
    over: null,        // set to { name, label } when the run ends
  };
}

// Tidy a saved run so the game can trust it. Gives null if it is no good.
function normaliseRun(saved) {
  if (!saved || typeof saved !== "object" || saved.over || !Array.isArray(saved.rocks)) return null;
  const run = Object.assign(newRun(), saved);
  const ok = ["t", "shipX", "spawnIn", "pickupIn", "charge", "near", "safeFor"].every((k) => Number.isFinite(run[k]));
  if (!ok) return null;
  run.rocks = run.rocks.filter((r) => r && Array.isArray(r.lines) && ["x", "y", "vx", "vy", "w", "h"].every((k) => Number.isFinite(r[k])));
  run.rocks.forEach((r) => { if (!Number.isFinite(r.closest)) r.closest = Infinity; });
  run.over = null;
  return run;
}

// Move the game forward by dt seconds.
//   input.mouseX  where the mouse wants the ship (a column), or null
//   input.dir     -1, 0 or 1 from the arrow keys
// Gives back a list of what happened, such as "near", "shielded", "crash".
//
// The time is cut into slices of 8 thousandths of a second. In one slice
// even the fastest rock moves less than a quarter of a row, so a rock can
// never jump straight through the ship between two looks.
const SLICE = 0.008;
function step(run, dt, input, rng, files) {
  const events = [];
  const slices = Math.max(1, Math.ceil(dt / SLICE));
  for (let i = 0; i < slices && !run.over; i++) {
    stepOnce(run, dt / slices, input, rng, files).forEach((e) => events.push(e));
  }
  return events;
}

function stepOnce(run, dt, input, rng, files) {
  const events = [];
  if (run.over) return events;
  run.t += dt;
  run.safeFor = Math.max(0, run.safeFor - dt);

  // The ship.
  if (input.mouseX !== null && input.mouseX !== undefined) run.shipX = input.mouseX;
  else run.shipX += (input.dir || 0) * KEY_SPEED * dt;
  run.shipX = Math.max(SHIP_HALF, Math.min(COLS - SHIP_HALF, run.shipX));

  // New rocks, but not during the breather.
  const now = phase(run.t);
  if (!now.breather) {
    run.spawnIn -= dt;
    while (run.spawnIn <= 0) {
      run.rocks.push(makeRock(pickKind(now.wave, rng), now.wave, rng, files));
      run.spawnIn += spawnGap(now.wave) * (0.7 + 0.6 * rng.next());
    }
  }
  run.pickupIn -= dt;
  if (run.pickupIn <= 0) {
    run.rocks.push(makePickup(rng));
    run.pickupIn = 22 + rng.next() * 16;
  }

  // Move everything, and break up big rocks.
  const next = [];
  run.rocks.forEach((rock) => {
    rock.y += rock.vy * dt;
    rock.x += rock.vx * dt;
    if (rock.x < 0) { rock.x = 0; rock.vx = Math.abs(rock.vx); }
    if (rock.x + rock.w > COLS) { rock.x = COLS - rock.w; rock.vx = -Math.abs(rock.vx); }
    if (rock.splitAt !== null && rock.y >= rock.splitAt) {
      splitRock(rock).forEach((piece) => next.push(piece));
      events.push("split");
    } else {
      next.push(rock);
    }
  });

  // Hits, pickups and near misses.
  run.rocks = next.filter((rock) => {
    if (rock.kind === "shield") {
      if (hits(rock, run.shipX)) {
        run.shield = true;
        events.push("pickup");
        return false;
      }
      return rock.y < FIELD_ROWS;
    }
    if (besideShip(rock)) rock.closest = Math.min(rock.closest, gapTo(rock, run.shipX));
    if (hits(rock, run.shipX) && run.safeFor <= 0) {
      if (run.shield) {
        run.shield = false;
        run.safeFor = 1;
        events.push("shielded");
        return false;
      }
      run.over = { name: rock.name, label: rock.label };
      events.push("crash");
      return true;
    }
    if (rock.y >= FIELD_ROWS) {
      // It has gone past. Within one cell of the ship counts as a near
      // miss, but not while the shield is still soaking up a hit.
      if (rock.closest <= 1 && run.safeFor <= 0) {
        run.near++;
        events.push("near");
        if (!run.shield) {
          run.charge++;
          if (run.charge >= CHARGE_FULL) {
            run.charge = 0;
            run.shield = true;
            events.push("charged");
          }
        }
      }
      return false;
    }
    return true;
  });
  return events;
}

export const rules = {
  COLS, FIELD_ROWS, SHIP_ROW, KEY_SPEED, WAVE_ON, WAVE_OFF, CHARGE_FULL,
  phase, fallSpeed, spawnGap, shape, pickFile, pickKind, makeRock, makePickup,
  splitRock, besideShip, hits, gapTo, rockCol, rockRow, shipCol, newRun, normaliseRun, step,
};

// ------------------------------------------------------------ the screen

const FIELD_TOP = 4;                 // four status lines above the field
const ROWS = FIELD_TOP + FIELD_ROWS; // 28
const TICK_MS = 33;                  // about 30 redraws a second
const COUNTDOWN_MS = 3000;

let screen = null;
let timer = null;
let rng = null;
let run = null;
let view = null;

function freshView(now) {
  return {
    mode: "ready",       // ready, countdown, playing or over
    lastTick: now,
    resumeAt: 0,         // when a countdown ends
    dir: 0,              // arrow keys held: -1, 0 or 1
    mouseX: null,        // where the mouse is, as a column
    useMouse: false,     // whichever was used last, mouse or keys, steers
    best: 0,
    bestNear: 0,
    newBest: false,
    paused: false,       // true while you are away from the desktop
  };
}

function beginRun(now) {
  run = newRun();
  view.mode = "playing";
  view.lastTick = now;
  view.newBest = false;
}

function endRun() {
  view.mode = "over";
  if (run.t > view.best) {
    view.best = run.t;
    view.newBest = true;
    save(SAVE_BEST, view.best);
  }
  if (run.near > view.bestNear) {
    view.bestNear = run.near;
    save(SAVE_NEAR, view.bestNear);
  }
  save(SAVE_RUN, null);
}

function tick() {
  const now = Date.now();
  if (view.mode === "countdown" && now >= view.resumeAt) {
    view.mode = "playing";
    view.lastTick = now;
  }
  if (view.mode === "playing") {
    // If the Mac stalls for a moment, do not let the rocks jump ahead.
    // One tick never counts for more than a twentieth of a second.
    const dt = Math.min(0.05, Math.max(0, (now - view.lastTick) / 1000));
    view.lastTick = now;
    const input = { mouseX: view.useMouse ? view.mouseX : null, dir: view.dir };
    step(run, dt, input, rng, facts().files);
    if (run.over) endRun();
  }
  draw(now);
}

function centre(row, text, dim) {
  screen.put(Math.floor((COLS - text.length) / 2), FIELD_TOP + row, text, dim);
}
// The rows of the field that a message covers. Rocks there are left
// undrawn, so the message is not tangled up with them.
const MESSAGE_ROWS = { countdown: [8, 12], over: [7, 15] };

function draw(now) {
  if (!screen) return;
  screen.clear();
  const seconds = (n) => n.toFixed(1) + "s";
  const at = phase(run.t);
  screen.line(0, "TIME", seconds(run.t));
  screen.line(1, "BEST", seconds(view.best));
  screen.line(2, "WAVE", at.wave + (at.breather && view.mode === "playing" ? "  breather" : ""));
  screen.line(3, "SHIELD", run.shield ? "ready" : "charge " + run.charge + " of " + CHARGE_FULL);

  // Rocks. Anything above the field is not drawn, so it never covers the
  // status lines.
  const band = MESSAGE_ROWS[view.mode];
  run.rocks.forEach((rock) => {
    const col = rockCol(rock), top = rockRow(rock);
    if (band && top <= band[1] && top + rock.h - 1 >= band[0]) return;
    rock.lines.forEach((text, i) => {
      const row = top + i;
      if (row >= 0 && row < FIELD_ROWS) screen.put(col, FIELD_TOP + row, text);
    });
  });

  // The ship. It blinks while the shield is soaking up a hit.
  const blink = run.safeFor > 0 && Math.floor(now / 120) % 2 === 0;
  const ship = view.mode === "over" ? "\\X/" : run.shield ? "(A)" : "/A\\";
  screen.put(shipCol(run.shipX), FIELD_TOP + SHIP_ROW, ship, blink);

  if (view.mode === "ready") {
    centre(9, "click or press space to start");
    centre(11, "steer with the mouse or the arrow keys", true);
  } else if (view.mode === "countdown") {
    centre(9, "paused", true);
    // While you are away there is no countdown yet. It starts when you return.
    centre(11, view.paused ? "until you are back on the desktop" : String(Math.max(1, Math.ceil((view.resumeAt - now) / 1000))), view.paused);
  } else if (view.mode === "over") {
    const name = run.over.name.length > 34 ? run.over.name.slice(0, 32) + ".." : run.over.name;
    centre(8, "CRASHED INTO");
    centre(9, (name + "  " + run.over.label).trim());
    centre(11, "you lasted " + seconds(run.t) + (view.newBest ? "   new best" : ""));
    centre(12, run.near + (run.near === 1 ? " near miss" : " near misses") + "   most ever " + view.bestNear, true);
    centre(14, "click or press space to go again");
  }
  screen.flush();
}

function go(now) {
  if (view.mode === "ready" || view.mode === "over") beginRun(now);
}

export const asteroidDodger = {
  id: "asteroid-dodger",
  title: "Asteroid Dodger",
  rows: ROWS, // how many rows of text the game uses
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    view.best = Number(load(SAVE_BEST, 0)) || 0;
    view.bestNear = Number(load(SAVE_NEAR, 0)) || 0;

    // A run that was hidden part-way comes back frozen, then counts down.
    const saved = normaliseRun(load(SAVE_RUN, null));
    if (saved) {
      run = saved;
      view.mode = "countdown";
      view.resumeAt = now + COUNTDOWN_MS;
    } else {
      run = newRun();
    }

    screen = createScreen(root, ROWS);
    screen.onClick(() => { go(Date.now()); });
    screen.onMove((col, row, e, rect) => {
      if (!e || !rect || !rect.width) return; // the mouse left; keep the ship where it is
      view.mouseX = (e.clientX - rect.left) / (rect.width / COLS);
      view.useMouse = true;
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (view && run) save(SAVE_RUN, view.mode === "playing" || view.mode === "countdown" ? run : null);
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: freeze the run where it is.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.paused = true;
    view.dir = 0; // a key held down when you left is no longer held
    if (view.mode === "playing") view.mode = "countdown";
    save(SAVE_RUN, view.mode === "countdown" ? run : null);
    draw(Date.now());
  },

  // You are back: a run in progress counts down 3, 2, 1 and carries on.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    view.lastTick = now;
    if (view.mode === "countdown") view.resumeAt = now + COUNTDOWN_MS;
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  key(name) {
    if (!screen) return;
    if (name === "left") { view.dir = -1; view.useMouse = false; }
    else if (name === "right") { view.dir = 1; view.useMouse = false; }
    else if (name === "space" || name === "enter") go(Date.now());
  },

  keyUp(name) {
    if (!view) return;
    if (name === "left" && view.dir === -1) view.dir = 0;
    if (name === "right" && view.dir === 1) view.dir = 0;
  },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer }),
};
