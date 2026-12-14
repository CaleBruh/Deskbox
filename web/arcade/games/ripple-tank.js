// Ripple Tank: a shallow tank of water seen from above, made of text.
//
// Click the water to drop a pebble. A ring spreads out from it, bounces off
// the sides of the tank, crosses other rings and slowly dies away. You can
// build walls for the waves to bounce off, let it rain, and choose how fast
// the waves die down.
//
// How the water works. The tank is a grid of cells and each cell has a
// height: above 0 is a crest, below 0 is a trough. On every step each cell
// works out its next height from three things:
//   - where it is now and where it was one step ago (so it keeps moving
//     the way it was going);
//   - the heights of the four cells next to it (they pull it toward their
//     own level, which is what makes a wave travel);
//   - a little damping, which makes every wave slowly smaller.
// A wall, or the side of the tank, acts like a mirror, so waves bounce.
//
// A character on screen is about twice as tall as it is wide. So the water
// is 50 cells across and 40 down, and each character shows two cells, one
// above the other. The cells are then square, and a ring comes out round.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "rippleTankState_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, TALL = 20;              // the tank in characters
const HIGH = TALL * 2;                   // the water is two cells to a character, downward
const CELLS = WIDE * HIGH;
const PULL = 0.25;                       // how hard a cell is pulled toward its neighbours.
                                         // A wave moves half a cell a step (the square root of this)
const SPRING = 0.002;                    // a very weak pull back to level, so the whole tank cannot stay raised
const DAMPINGS = [0.002, 0.004, 0.008, 0.015, 0.03];   // the five settings, weakest first
const LIMIT = 4;                         // no cell is ever pushed higher or lower than this
const PEBBLE = { deep: 2.2, wide: 1.7 }; // a pebble: how deep the dip is, and how wide (in cells)
const RAIN_CHANCE = 0.12;                // the chance of a raindrop on each step (about 4 a second)
const STILL = 0.012;                     // when nothing is higher or moving more than this, the water is calm

// A tank is:
//   h      the height of every water cell now, row after row
//   was    the height of every cell one step ago
//   walls  1 for each character of the tank that is a wall (50 by 20)
//   solid  the same walls, for each water cell (50 by 40)
//   calm   true when every height is exactly 0
function newTank() {
  return {
    h: new Float64Array(CELLS), was: new Float64Array(CELLS),
    walls: new Uint8Array(WIDE * TALL), solid: new Uint8Array(CELLS),
    calm: true, steps: 0,
  };
}

// Make a character of the tank a wall (on = true) or water again. The
// water under a new wall is gone.
function setWall(T, col, row, on) {
  if (col < 0 || col >= WIDE || row < 0 || row >= TALL) return false;
  T.walls[row * WIDE + col] = on ? 1 : 0;
  for (let part = 0; part < 2; part++) {
    const i = (row * 2 + part) * WIDE + col;
    T.solid[i] = on ? 1 : 0;
    if (on) { T.h[i] = 0; T.was[i] = 0; }
  }
  return true;
}
const isWall = (T, col, row) => col >= 0 && col < WIDE && row >= 0 && row < TALL && T.walls[row * WIDE + col] === 1;
function countWalls(T) {
  let n = 0;
  for (let i = 0; i < T.walls.length; i++) n += T.walls[i];
  return n;
}
function clearWalls(T) {
  T.walls.fill(0);
  T.solid.fill(0);
}

// Still the water at once.
function calm(T) {
  T.h.fill(0);
  T.was.fill(0);
  T.calm = true;
}

// Drop something into the water at a character of the tank. It pushes the
// water down where it lands and up in a ring around that, so no water is
// added or taken away. "deep" is how far down the middle goes and "wide"
// how wide the dip is. Gives false if it lands on a wall or outside.
//
// The splash spreads out from where it lands through water only, cell by
// cell, so it never reaches the far side of a wall.
function drop(T, col, row, deep = PEBBLE.deep, wide = PEBBLE.wide) {
  if (col < 0 || col >= WIDE || row < 0 || row >= TALL || T.walls[row * WIDE + col]) return false;
  const cx = col, cy = row * 2 + 0.5;    // the middle of the character, in water cells
  const reach = wide * 4, reach2 = reach * reach;
  const seen = new Uint8Array(CELLS);
  const todo = [row * 2 * WIDE + col, (row * 2 + 1) * WIDE + col];
  seen[todo[0]] = 1; seen[todo[1]] = 1;
  while (todo.length) {
    const i = todo.pop(), x = i % WIDE, y = (i - x) / WIDE;
    const far2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
    const s = far2 / (2 * wide * wide);
    const push = -deep * (1 - s) * Math.exp(-s);
    // The same push goes onto "now" and "one step ago", so the water
    // starts from rest and then springs back.
    T.h[i] = Math.max(-LIMIT, Math.min(LIMIT, T.h[i] + push));
    T.was[i] = Math.max(-LIMIT, Math.min(LIMIT, T.was[i] + push));
    if (far2 > reach2) continue;         // far enough: the splash goes no further
    if (x > 0 && !seen[i - 1] && !T.solid[i - 1]) { seen[i - 1] = 1; todo.push(i - 1); }
    if (x < WIDE - 1 && !seen[i + 1] && !T.solid[i + 1]) { seen[i + 1] = 1; todo.push(i + 1); }
    if (y > 0 && !seen[i - WIDE] && !T.solid[i - WIDE]) { seen[i - WIDE] = 1; todo.push(i - WIDE); }
    if (y < HIGH - 1 && !seen[i + WIDE] && !T.solid[i + WIDE]) { seen[i + WIDE] = 1; todo.push(i + WIDE); }
  }
  T.calm = false;
  return true;
}

// A small raindrop on a water character picked by chance.
function rainDrop(T, rng) {
  for (let tries = 0; tries < 8; tries++) {
    const col = rng.int(WIDE), row = rng.int(TALL);
    if (T.walls[row * WIDE + col]) continue;
    return drop(T, col, row, 0.6 + rng.next() * 0.8, 1.1);
  }
  return false;
}

// One step of the water. "damping" is one of DAMPINGS. Gives the largest
// height, or change of height, that any cell has afterwards.
function step(T, damping) {
  const h = T.h, was = T.was, solid = T.solid;
  const carry = 1 - damping, share = 1 / (1 + damping);
  let most = 0;
  for (let y = 0; y < HIGH; y++) {
    for (let x = 0; x < WIDE; x++) {
      const i = y * WIDE + x;
      if (solid[i]) continue;
      const here = h[i];
      // The four neighbours. Where there is a wall, or the side of the
      // tank, the cell sees its own height instead, like a mirror.
      const left = x > 0 && !solid[i - 1] ? h[i - 1] : here;
      const right = x < WIDE - 1 && !solid[i + 1] ? h[i + 1] : here;
      const up = y > 0 && !solid[i - WIDE] ? h[i - WIDE] : here;
      const down = y < HIGH - 1 && !solid[i + WIDE] ? h[i + WIDE] : here;
      const next = (2 * here - carry * was[i] + PULL * (left + right + up + down - 4 * here) - SPRING * here) * share;
      // "was" is not needed for this cell any more, so the new height is
      // kept there, and the two lists change places at the end.
      was[i] = next;
      const size = next < 0 ? -next : next;
      if (size > most) most = size;
      const moved = next > here ? next - here : here - next;
      if (moved > most) most = moved;
    }
  }
  T.h = was;
  T.was = h;
  T.steps++;
  return most;
}

// How much movement there is in the whole tank: the energy of the waves.
// With no new drops it can only fall, never rise. (It is the sum of how
// fast each cell is moving, how far neighbours are pulled apart, and how
// far each cell is from level.)
function energy(T) {
  const h = T.h, was = T.was, solid = T.solid;
  let sum = 0;
  for (let y = 0; y < HIGH; y++) {
    for (let x = 0; x < WIDE; x++) {
      const i = y * WIDE + x;
      if (solid[i]) continue;
      const moved = h[i] - was[i];
      sum += moved * moved + SPRING * h[i] * was[i];
      if (x < WIDE - 1 && !solid[i + 1]) sum += PULL * (h[i] - h[i + 1]) * (was[i] - was[i + 1]);
      if (y < HIGH - 1 && !solid[i + WIDE]) sum += PULL * (h[i] - h[i + WIDE]) * (was[i] - was[i + WIDE]);
    }
  }
  return sum / 2;
}

// The height shown by one character: the mean of its two water cells.
function heightAt(T, col, row) {
  const i = row * 2 * WIDE + col;
  return (T.h[i] + T.h[i + WIDE]) / 2;
}

// What a height looks like. Crests are dots and round letters that get
// bigger and brighter; troughs are commas and cups that hang below the
// line, and are dim. So the shape says which is which, not only the colour.
const CRESTS = [".", ":", "o", "O"], TROUGHS = [",", ";", "u", "U"];
const STEPS = [0.035, 0.09, 0.19, 0.36];   // a height under the first of these shows as calm water
const CREST_LOOKS = ["#4f8fc4", "#7fbdf0", "#b5e0ff", "#ffffff"];
const TROUGH_LOOKS = ["#2c5074", "#2c5074", "#3a6c98", "#3a6c98"];
function glyph(v) {
  const size = v < 0 ? -v : v;
  if (!(size >= STEPS[0])) return { ch: " ", look: false };
  const level = size < STEPS[1] ? 0 : size < STEPS[2] ? 1 : size < STEPS[3] ? 2 : 3;
  return v > 0 ? { ch: CRESTS[level], look: CREST_LOOKS[level] } : { ch: TROUGHS[level], look: TROUGH_LOOKS[level] };
}

// Saving the walls: each row as text, "#" for wall and "." for water.
function packWalls(T) {
  const rows = [];
  for (let r = 0; r < TALL; r++) {
    let line = "";
    for (let c = 0; c < WIDE; c++) line += T.walls[r * WIDE + c] ? "#" : ".";
    rows.push(line);
  }
  return rows;
}
// Put saved walls into a tank. Anything that is not 20 rows of 50 is
// ignored. Gives true if the walls were used.
function unpackWalls(T, rows) {
  if (!Array.isArray(rows) || rows.length !== TALL || !rows.every((r) => typeof r === "string" && r.length === WIDE)) return false;
  for (let r = 0; r < TALL; r++) for (let c = 0; c < WIDE; c++) setWall(T, c, r, rows[r][c] === "#");
  return true;
}

// Everything the message row can say, so the checks can see each one fits.
const SAYS = {
  hint: "click the water to drop a pebble",
  keys: "arrows move the +. Space drops a pebble there",
  wall: "click draws or rubs out a wall",
  wallKeys: "arrows move the +. Space: a wall",
  paused: "waiting for you to come back to the desktop",
  onWall: "that is a wall. W lets you rub it out",
};

export const rules = {
  WIDE, TALL, HIGH, CELLS, PULL, SPRING, DAMPINGS, LIMIT, PEBBLE, RAIN_CHANCE, STILL, CRESTS, TROUGHS, STEPS, CREST_LOOKS, TROUGH_LOOKS, SAYS,
  newTank, setWall, isWall, countWalls, clearWalls, calm, drop, rainDrop, step, energy, heightAt, glyph, packWalls, unpackWalls,
};

// ---------------------------------------------------------------- drawing
const ROWS = 25;
const ROW_RULE_TOP = 1, FIELD_TOP = 2, ROW_RULE_BOTTOM = FIELD_TOP + TALL;   // rows 2 to 21 are the tank
const ROW_SAYS = 23, ROW_BUTTONS = 24;
const TICK_MS = 33, STEP_MS = 33;        // about 30 steps a second
const WALL_CHAR = "#", WALL_LOOK = "#cdbb8e", CURSOR_LOOK = "#ffd84d";

let screen = null, timer = null, rng = null;
let T = null;
let view = null;

function freshView(now) {
  return {
    damping: 2, rain: false, wallMode: false, paused: false,
    cursor: null,                        // { col, row } once the arrow keys are used
    dragged: false,                      // was a wall just drawn by dragging
    note: "",                            // said once, until the next key or click
    lastTick: now, owed: 0,
  };
}

function keep() {
  save(SAVE, { v: 1, walls: packWalls(T), damping: view.damping, rain: view.rain });
}

// Start the timer if there is something to move and it is not running.
function wake(now) {
  if (!screen || timer || view.paused) return;
  if (T.calm && !view.rain) return;
  view.lastTick = now;
  view.owed = 0;
  timer = setInterval(tick, TICK_MS);
}

// A pebble, or in wall mode a wall or no wall, at a character of the tank.
function poke(col, row, now) {
  if (view.wallMode) {
    setWall(T, col, row, !isWall(T, col, row));
    keep();
  } else if (!drop(T, col, row)) {
    view.note = SAYS.onWall;
  }
  wake(now);
}

function act(name, now) {
  if (!T || view.paused) return;
  if (name === "rain") view.rain = !view.rain;
  else if (name === "wall") view.wallMode = !view.wallMode;
  else if (name === "calm") { calm(T); view.rain = false; }
  else if (name === "less") view.damping = Math.max(0, view.damping - 1);
  else if (name === "more") view.damping = Math.min(DAMPINGS.length - 1, view.damping + 1);
  else if (name === "clear") clearWalls(T);
  else return;
  keep();
  wake(now);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  // Nothing moving and no rain: there is nothing to do, so the timer stops
  // until the next pebble.
  if (T.calm && !view.rain) {
    if (timer) { clearInterval(timer); timer = null; }
    return;
  }
  // Never try to catch up more than a tenth of a second after a stall.
  view.owed += Math.min(100, now - view.lastTick);
  view.lastTick = now;
  let done = 0;
  while (view.owed >= STEP_MS && done < 2) {
    view.owed -= STEP_MS;
    done++;
    if (view.rain && rng.next() < RAIN_CHANCE) rainDrop(T, rng);
    if (step(T, DAMPINGS[view.damping]) < STILL && !view.rain) { calm(T); break; }
  }
  if (view.owed > STEP_MS) view.owed = STEP_MS;
  if (done) draw();
  if (T.calm && !view.rain && timer) { clearInterval(timer); timer = null; }
}

function draw() {
  if (!screen) return;
  screen.clear();
  screen.line(0, "RIPPLE TANK", view.rain ? "raining" : T.calm ? "calm" : "rippling");
  screen.put(0, ROW_RULE_TOP, "┄".repeat(WIDE), true);
  screen.put(0, ROW_RULE_BOTTOM, "┄".repeat(WIDE), true);

  // The water and the walls. Characters next to each other that look the
  // same are written together, so a row is only a few pieces of text. (A
  // gap of level water does not end a piece: a space has no colour to show.)
  for (let r = 0; r < TALL; r++) {
    let text = "", look = false, from = 0;
    for (let c = 0; c < WIDE; c++) {
      let ch = " ", l = look;
      if (T.walls[r * WIDE + c]) { ch = WALL_CHAR; l = WALL_LOOK; }
      else if (!T.calm) { const g = glyph(heightAt(T, c, r)); ch = g.ch; if (ch !== " ") l = g.look; }
      if (l !== look) {
        if (text && look !== false) screen.put(from, FIELD_TOP + r, text, look);
        text = ""; look = l; from = c;
      }
      text += ch;
    }
    if (text && look !== false) screen.put(from, FIELD_TOP + r, text, look);
  }
  // The keyboard's marker.
  if (view.cursor) screen.put(view.cursor.col, FIELD_TOP + view.cursor.row, "+", CURSOR_LOOK);
  screen.area("tank", 0, FIELD_TOP, WIDE, TALL);

  let says = view.wallMode ? (view.cursor ? SAYS.wallKeys : SAYS.wall) : view.cursor ? SAYS.keys : SAYS.hint;
  if (view.paused) says = SAYS.paused;
  else if (view.note) says = view.note;
  screen.put(0, ROW_SAYS, says, true);
  // In wall mode, a way to take every wall away at once.
  if (view.wallMode && !view.paused && countWalls(T)) screen.button("clear", WIDE - 11, ROW_SAYS, "clear walls", true);

  screen.button("rain", 0, ROW_BUTTONS, view.rain ? "[rain]" : " rain ", !view.rain);
  screen.button("wall", 8, ROW_BUTTONS, view.wallMode ? "[wall]" : " wall ", !view.wallMode);
  screen.button("calm", 17, ROW_BUTTONS, "calm", true);
  screen.put(25, ROW_BUTTONS, "damping", true);
  screen.button("less", 34, ROW_BUTTONS, "less", true);
  screen.put(40, ROW_BUTTONS, String(view.damping + 1));
  screen.button("more", 43, ROW_BUTTONS, "more", true);
  screen.flush();
}

export const rippleTank = {
  id: "ripple-tank",
  title: "Ripple Tank",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    T = newTank();
    // The walls and the settings come back; the waves do not.
    const saved = load(SAVE, null);
    if (saved && typeof saved === "object") {
      unpackWalls(T, saved.walls);
      const damping = Math.floor(Number(saved.damping));
      if (Number.isFinite(damping)) view.damping = Math.max(0, Math.min(DAMPINGS.length - 1, damping));
      view.rain = saved.rain === true;
    }
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (view.paused) return;
      view.note = "";
      if (name === "tank") {
        view.cursor = null;
        // A click that ends a drag has already drawn its wall.
        if (!(view.wallMode && view.dragged)) poke(col, row - FIELD_TOP, at);
        view.dragged = false;
      } else if (name) act(name, at);
      draw();
    });
    // In wall mode, holding the mouse button and moving draws walls.
    screen.onMove((col, row, e) => {
      if (col === null || !e || e.buttons !== 1) { if (view) view.dragged = false; return; }
      if (!view.wallMode || view.paused || screen.areaAt(col, row) !== "tank") return;
      if (!isWall(T, col, row - FIELD_TOP)) { setWall(T, col, row - FIELD_TOP, true); keep(); draw(); }
      view.dragged = true;
    });
    // One pebble to begin with, so there is something to see at once.
    for (let tries = 0; tries < 20; tries++) {
      if (drop(T, 12 + rng.int(26), 5 + rng.int(10))) break;
    }
    wake(now);
    draw();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (T && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the water freezes as it is.
  pause() {
    if (!screen || view.paused) return;
    if (timer) { clearInterval(timer); timer = null; }
    view.paused = true;
    keep();
    draw();
  },

  // You are back: the waves carry on from where they froze.
  resume() {
    if (!screen || !view.paused) return;
    const now = Date.now();
    view.paused = false;
    wake(now);
    draw();
  },

  // The arrows move a marker and Space (or Enter) drops a pebble there, or
  // in wall mode draws or rubs out a wall. R is rain, W is wall mode, C is
  // calm, X takes every wall away. L and M are less and more damping, and
  // 1 to 5 set it.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    view.note = "";
    if (name === "r") act("rain", now);
    else if (name === "w") act("wall", now);
    else if (name === "c") act("calm", now);
    else if (name === "x") act("clear", now);
    else if (name === "l") act("less", now);
    else if (name === "m") act("more", now);
    else if (name >= "1" && name <= String(DAMPINGS.length)) { view.damping = Number(name) - 1; keep(); }
    else if (name === "left" || name === "right" || name === "up" || name === "down") {
      const c = view.cursor || { col: Math.floor(WIDE / 2), row: Math.floor(TALL / 2) };
      if (view.cursor) {
        if (name === "left") c.col = Math.max(0, c.col - 1);
        if (name === "right") c.col = Math.min(WIDE - 1, c.col + 1);
        if (name === "up") c.row = Math.max(0, c.row - 1);
        if (name === "down") c.row = Math.min(TALL - 1, c.row + 1);
      }
      view.cursor = c;
    } else if (name === "space" || name === "enter") {
      if (!view.cursor) view.cursor = { col: Math.floor(WIDE / 2), row: Math.floor(TALL / 2) };
      poke(view.cursor.col, view.cursor.row, now);
    }
    draw();
  },

  // Used by the checks to look inside. "T" is the tank itself.
  peek: () => ({ T, view, screen, tick, timer }),
};
