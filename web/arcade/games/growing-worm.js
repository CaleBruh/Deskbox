// Growing Worm: an arcade game made of text.
//
// Steer a worm around a walled field. Each thing it eats makes it one piece
// longer and a little faster. Running into a wall, or into itself, ends the
// run. The score is how long the worm got.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "growingWormBest_v1";
const SAVE_RUN = "growingWormRun_v1";    // a run that was hidden part-way

// ------------------------------------------------------------------ rules
// The field is 24 squares across and 16 down. A square is two characters
// wide, because a character is about twice as tall as it is wide; that way
// the worm moves at the same speed in every direction.
const WIDE = 24, HIGH = 16;
const START_LENGTH = 3;
const BONUS_EVERY = 5;        // every fifth meal, a bonus appears as well
const BONUS_STEPS = 45;       // and stays for this many steps
const BONUS_GROWS = 3;        // a bonus is worth three pieces

const MOVES = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPPOSITE = { up: "down", down: "up", left: "right", right: "left" };

const same = (a, b) => a && b && a.x === b.x && a.y === b.y;
const onWorm = (run, cell) => run.cells.some((c) => same(c, cell));

// A square with nothing on it, or null if the field is full.
function freeCell(run, rng) {
  const free = [];
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    const cell = { x, y };
    if (!onWorm(run, cell) && !same(run.food, cell) && !same(run.bonus, cell)) free.push(cell);
  }
  return free.length ? free[rng.int(free.length)] : null;
}

// A new run: a short worm in the middle, heading right, and one meal.
function newRun(rng) {
  const y = Math.floor(HIGH / 2), x = Math.floor(WIDE / 2);
  const cells = [];
  for (let i = 0; i < START_LENGTH; i++) cells.push({ x: x - i, y });
  const run = { cells, dir: "right", queue: [], food: null, bonus: null, bonusLeft: 0, grow: 0, meals: 0, steps: 0, over: null };
  run.food = freeCell(run, rng);
  return run;
}

// Ask the worm to turn. Turns wait in a short queue, so two quick presses
// (up, then left) both happen. A turn straight back on itself is ignored.
function turn(run, dir) {
  if (!MOVES[dir] || run.over) return false;
  const from = run.queue.length ? run.queue[run.queue.length - 1] : run.dir;
  if (dir === from || dir === OPPOSITE[from] || run.queue.length >= 2) return false;
  run.queue.push(dir);
  return true;
}

// Move the worm one square. Gives "ate", "bonus", "wall", "self", "full"
// or null for an ordinary step.
function step(run, rng) {
  if (run.over) return null;
  if (run.queue.length) run.dir = run.queue.shift();
  const head = { x: run.cells[0].x + MOVES[run.dir][0], y: run.cells[0].y + MOVES[run.dir][1] };
  if (head.x < 0 || head.x >= WIDE || head.y < 0 || head.y >= HIGH) { run.over = "wall"; return "wall"; }
  // The tail moves out of the way this step, unless the worm is growing.
  const body = run.grow > 0 ? run.cells : run.cells.slice(0, -1);
  if (body.some((c) => same(c, head))) { run.over = "self"; return "self"; }

  run.steps++;
  run.cells.unshift(head);
  let what = null;
  if (same(head, run.food)) {
    run.grow += 1;
    run.meals++;
    run.food = null;
    what = "ate";
  } else if (same(head, run.bonus)) {
    run.grow += BONUS_GROWS;
    run.bonus = null;
    what = "bonus";
  }
  if (run.grow > 0) run.grow--; else run.cells.pop();

  if (run.bonus && --run.bonusLeft <= 0) run.bonus = null;
  if (what === "ate") {
    run.food = freeCell(run, rng);
    if (!run.food) { run.over = "full"; return "full"; }
    if (run.meals % BONUS_EVERY === 0 && !run.bonus) {
      run.bonus = freeCell(run, rng);
      run.bonusLeft = BONUS_STEPS;
    }
  }
  return what;
}

// Milliseconds between steps: quicker as the worm gets longer.
function stepMs(length) {
  return Math.max(70, 170 - (length - START_LENGTH) * 3);
}

// Which way to turn for a click on a square: across the way it is going,
// toward the click.
function steerToward(run, x, y) {
  const head = run.cells[0];
  const from = run.queue.length ? run.queue[run.queue.length - 1] : run.dir;
  if (from === "left" || from === "right") return y < head.y ? "up" : y > head.y ? "down" : null;
  return x < head.x ? "left" : x > head.x ? "right" : null;
}

// Make a saved run safe to use, or give null if it is no good.
function tidyRun(saved) {
  if (!saved || typeof saved !== "object" || !Array.isArray(saved.cells) || saved.cells.length < START_LENGTH) return null;
  const inside = (c) => c && Number.isInteger(c.x) && Number.isInteger(c.y) && c.x >= 0 && c.x < WIDE && c.y >= 0 && c.y < HIGH;
  if (!saved.cells.every(inside) || !MOVES[saved.dir] || !inside(saved.food)) return null;
  return {
    cells: saved.cells.map((c) => ({ x: c.x, y: c.y })), dir: saved.dir, queue: [],
    food: { x: saved.food.x, y: saved.food.y },
    bonus: inside(saved.bonus) ? { x: saved.bonus.x, y: saved.bonus.y } : null,
    bonusLeft: Math.max(0, Math.floor(Number(saved.bonusLeft) || 0)),
    grow: Math.max(0, Math.floor(Number(saved.grow) || 0)),
    meals: Math.max(0, Math.floor(Number(saved.meals) || 0)),
    steps: Math.max(0, Math.floor(Number(saved.steps) || 0)),
    over: null,
  };
}

export const rules = { WIDE, HIGH, START_LENGTH, BONUS_EVERY, BONUS_STEPS, BONUS_GROWS, MOVES, newRun, turn, step, stepMs, steerToward, freeCell, tidyRun };

// ---------------------------------------------------------------- drawing
const ROWS = 21;
const ROW_TOP = 1, FIELD_TOP = 2, ROW_BOTTOM = FIELD_TOP + HIGH;   // rows 2 to 17 are the field
const ROW_SAYS = 19, ROW_BUTTONS = 20;
const HEAD = "#c8ff8a", BODY = ["#7fdc5a", "#55b847"], FOOD = "#ff6470", BONUS = "#ffd84d", WALL = "rgba(150,180,205,.6)";
const KEYS = { w: "up", a: "left", s: "down", d: "right" };
const ENDINGS = { wall: "it hit the wall", self: "it bit itself", full: "it filled the whole field" };

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

// mode: "idle" before the first run, "play", "wait" (stopped until you
// steer again), or "over".
function freshView(now) {
  return { mode: "idle", lastTick: now, owed: 0, newBest: false };
}

function begin(now) {
  run = newRun(rng);
  view.mode = "play";
  view.lastTick = now;
  view.owed = 0;
  view.newBest = false;
}

function finish() {
  view.mode = "over";
  if (run.cells.length > best) {
    best = run.cells.length;
    view.newBest = true;
    save(SAVE_BEST, best);
  }
  save(SAVE_RUN, null);
}

// A direction from the keys or the mouse.
function steer(dir, now) {
  if (!dir) return;
  if (view.mode === "wait") { view.mode = "play"; view.lastTick = now; view.owed = 0; }
  if (view.mode === "play") turn(run, dir);
}

function act(name, now) {
  if (name === "start" && (view.mode === "idle" || view.mode === "over")) begin(now);
  else if (name === "start" && view.mode === "wait") { view.mode = "play"; view.lastTick = now; view.owed = 0; }
}

function tick() {
  if (!screen) return;
  const now = Date.now();
  if (view.mode === "play") {
    // Never try to catch up more than a quarter of a second after a stall.
    view.owed += Math.min(250, now - view.lastTick);
    let moved = 0;
    while (view.mode === "play" && view.owed >= stepMs(run.cells.length) && moved < 3) {
      view.owed -= stepMs(run.cells.length);
      moved++;
      const what = step(run, rng);
      if (what === "wall" || what === "self" || what === "full") finish();
    }
  }
  view.lastTick = now;
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const length = run ? run.cells.length : START_LENGTH;
  screen.line(0, "GROWING WORM", "length " + length + "   best " + best);
  screen.put(0, ROW_TOP, "┌" + "─".repeat(WIDE * 2) + "┐", WALL);
  screen.put(0, ROW_BOTTOM, "└" + "─".repeat(WIDE * 2) + "┘", WALL);
  for (let y = 0; y < HIGH; y++) { screen.put(0, FIELD_TOP + y, "│", WALL); screen.put(WIDE * 2 + 1, FIELD_TOP + y, "│", WALL); }
  const cell = (c, text, look) => screen.put(1 + c.x * 2, FIELD_TOP + c.y, text, look);

  if (run) {
    if (run.food) cell(run.food, "<>", FOOD);
    // The bonus blinks when it is about to go.
    if (run.bonus && (run.bonusLeft > 12 || Math.floor(now / 150) % 2 === 0)) cell(run.bonus, "$$", BONUS);
    for (let i = run.cells.length - 1; i >= 1; i--) cell(run.cells[i], "oo", BODY[i % 2]);
    cell(run.cells[0], view.mode === "over" && run.over !== "full" ? "XX" : "OO", HEAD);
  }
  screen.area("field", 1, FIELD_TOP, WIDE * 2, HIGH);

  let says = "", button = "";
  if (view.mode === "idle") { says = "eat the <> to grow. mind the walls and your tail"; button = "start"; }
  else if (view.mode === "wait") { says = "stopped. steer to carry on"; button = "carry on"; }
  else if (view.mode === "over") { says = ENDINGS[run.over] + " at length " + run.cells.length + (view.newBest ? ": a new best" : ""); button = "again"; }
  else says = "arrows or W A S D to steer, or click where to turn";
  screen.put(0, ROW_SAYS, says, view.mode === "play");
  if (button) screen.button("start", 0, ROW_BUTTONS, "[" + button + "]");
  screen.flush();
}

export const growingWorm = {
  id: "growing-worm",
  title: "Growing Worm",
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
      if (name === "start") act("start", at);
      else if (name === "field" && run && (view.mode === "play" || view.mode === "wait")) {
        steer(steerToward(run, Math.floor((col - 1) / 2), row - FIELD_TOP), at);
      }
      draw(at);
    });
    timer = setInterval(tick, 30);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep a run that is under way, so it can be carried on next time.
    if (run && view && (view.mode === "play" || view.mode === "wait")) save(SAVE_RUN, run);
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the worm stops where it is and waits.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    if (view.mode === "play") { view.mode = "wait"; save(SAVE_RUN, run); }
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    view.lastTick = Date.now();
    view.owed = 0;
    timer = setInterval(tick, 30);
    draw(Date.now());
  },

  // Arrows or W A S D steer. Space or Enter starts, and carries on.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    const dir = MOVES[name] ? name : KEYS[name];
    if (dir && (view.mode === "play" || view.mode === "wait")) steer(dir, now);
    else if (name === "space" || name === "enter") act("start", now);
    draw(now);
  },

  peek: () => ({ run, view, screen, tick, timer, best }),
};
