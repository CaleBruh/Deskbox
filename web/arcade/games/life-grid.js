// Life Grid: a sandbox made of text.
//
// A grid of cells, each alive or dead. Once a generation every cell looks
// at its eight neighbours:
//   - a live cell with two or three live neighbours stays alive;
//   - a dead cell with exactly three live neighbours comes alive;
//   - every other cell dies or stays dead.
// From those two rules come shapes that sit still, shapes that blink and
// shapes that crawl across the grid. You draw the starting cells and watch.
//
// The grid is 50 cells across and 32 down. Each character on screen shows
// two cells, one above the other, using the half-block characters, so the
// cells come out square. The edges join up: what leaves one side comes back
// on the other.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "lifeGrid_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 32;
const OLDEST = 99;                       // ages are not counted past this
const SPEEDS = [2, 4, 8, 15, 30];        // generations a second

// A grid is a list of rows. Each cell holds 0 for dead, or how many
// generations it has been alive (1 for newborn).
function blankGrid() {
  const grid = [];
  for (let y = 0; y < HIGH; y++) grid.push(new Array(WIDE).fill(0));
  return grid;
}

function neighbours(grid, x, y) {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const row = grid[(y + dy + HIGH) % HIGH];
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && row[(x + dx + WIDE) % WIDE]) n++;
    }
  }
  return n;
}

// The next generation, as a new grid.
function stepGrid(grid) {
  const next = [];
  for (let y = 0; y < HIGH; y++) {
    const row = new Array(WIDE);
    for (let x = 0; x < WIDE; x++) {
      const n = neighbours(grid, x, y), age = grid[y][x];
      row[x] = age ? (n === 2 || n === 3 ? Math.min(OLDEST, age + 1) : 0) : n === 3 ? 1 : 0;
    }
    next.push(row);
  }
  return next;
}

function countAlive(grid) {
  let n = 0;
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) if (grid[y][x]) n++;
  return n;
}

// The same cells alive in both grids? (Ages are not compared.)
function sameShape(a, b) {
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) if (!a[y][x] !== !b[y][x]) return false;
  return true;
}

function randomGrid(rng, density = 0.28) {
  const grid = blankGrid();
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) if (rng.next() < density) grid[y][x] = 1;
  return grid;
}

// Shapes to stamp onto the grid. "#" is a live cell.
const PATTERNS = [
  { id: "dot", rows: ["#"] },
  { id: "glider", rows: [".#.", "..#", "###"] },
  { id: "ship", rows: [".#..#", "#....", "#...#", "####."] },
  { id: "pulsar", rows: [
    "..###...###..", ".............", "#....#.#....#", "#....#.#....#", "#....#.#....#", "..###...###..", ".............",
    "..###...###..", "#....#.#....#", "#....#.#....#", "#....#.#....#", ".............", "..###...###..",
  ] },
  { id: "gun", rows: [
    "........................#...........",
    "......................#.#...........",
    "............##......##............##",
    "...........#...#....##............##",
    "##........#.....#...##..............",
    "##........#...#.##....#.#...........",
    "..........#.....#.......#...........",
    "...........#...#....................",
    "............##......................",
  ] },
  { id: "acorn", rows: [".#.....", "...#...", "##..###"] },
];

// Put a shape on the grid with its middle at (cx, cy). A single dot flips
// the cell; any other shape only ever adds cells.
function stamp(grid, pattern, cx, cy) {
  if (pattern.id === "dot") {
    const x = (cx + WIDE) % WIDE, y = (cy + HIGH) % HIGH;
    grid[y][x] = grid[y][x] ? 0 : 1;
    return;
  }
  const h = pattern.rows.length, w = pattern.rows[0].length;
  const left = cx - Math.floor(w / 2), top = cy - Math.floor(h / 2);
  pattern.rows.forEach((line, dy) => {
    for (let dx = 0; dx < w; dx++) {
      if (line[dx] === "#") grid[(top + dy + HIGH * 2) % HIGH][(left + dx + WIDE * 2) % WIDE] = 1;
    }
  });
}

// One row of text shows two rows of cells. This gives the character for
// each column, and the age that decides its colour (the younger of the two
// cells, so new growth stands out).
const HALF = [" ", "▀", "▄", "█"];
function textRow(grid, row) {
  const top = grid[row * 2], bottom = grid[row * 2 + 1];
  const chars = [], ages = [];
  for (let x = 0; x < WIDE; x++) {
    const a = top[x], b = bottom[x];
    chars.push(HALF[(a ? 1 : 0) + (b ? 2 : 0)]);
    ages.push(a && b ? Math.min(a, b) : a || b);
  }
  return { chars, ages };
}

// Colour by age: newborn, young, settled, old.
const AGE_COLOURS = ["#d9ff9a", "#7fdc5a", "#45d9c8", "#5aa9ff"];
function ageColour(age) {
  return AGE_COLOURS[age <= 1 ? 0 : age <= 5 ? 1 : age <= 30 ? 2 : 3];
}

// Saving: each row as text, "." for dead and a letter for alive. Ages are
// not kept; everything comes back as newborn.
function pack(grid) {
  return grid.map((row) => row.map((c) => (c ? "#" : ".")).join(""));
}
function unpack(rows) {
  if (!Array.isArray(rows) || rows.length !== HIGH || !rows.every((r) => typeof r === "string" && r.length === WIDE)) return null;
  return rows.map((r) => Array.from(r).map((ch) => (ch === "#" ? 1 : 0)));
}

export const rules = {
  WIDE, HIGH, OLDEST, SPEEDS, PATTERNS, HALF, AGE_COLOURS,
  blankGrid, neighbours, stepGrid, countAlive, sameShape, randomGrid, stamp, textRow, ageColour, pack, unpack,
};

// ---------------------------------------------------------------- drawing
const ROWS = 22;
const ROW_RULE_TOP = 1, FIELD_TOP = 2, FIELD_ROWS = HIGH / 2, ROW_RULE_BOTTOM = FIELD_TOP + FIELD_ROWS;
const ROW_SAYS = 19, ROW_BUTTONS = 20, ROW_STAMPS = 21;
const TICK_MS = 33;

let screen = null, timer = null, rng = null;
let grid = null;
let view = null;

function freshView(now) {
  return { running: false, generation: 0, speed: 2, stamp: 0, says: "", cursor: null, lastTick: now, owed: 0, paused: false, lastSave: now };
}

function keep() {
  save(SAVE, { v: 1, cells: pack(grid), generation: view.generation, speed: view.speed, stamp: view.stamp });
}

// One generation on. Stops by itself when nothing is left, or nothing
// changes any more.
function advance() {
  const next = stepGrid(grid);
  const alive = countAlive(next);
  const still = sameShape(grid, next);
  grid = next;
  view.generation++;
  if (alive === 0) { view.running = false; view.says = "everything has died out"; }
  else if (still) { view.running = false; view.says = "it has settled: nothing changes any more"; }
}

function act(name) {
  if (!grid || view.paused) return;
  if (name === "run") {
    if (!view.running && countAlive(grid) === 0) { view.says = "nothing is alive yet: draw some cells first"; return; }
    view.running = !view.running;
    view.says = "";
    view.owed = 0;
  } else if (name === "step") {
    view.running = false;
    view.says = "";
    if (countAlive(grid) === 0) view.says = "nothing is alive yet: draw some cells first";
    else advance();
  } else if (name === "random") {
    grid = randomGrid(rng);
    view.generation = 0;
    view.says = "";
  } else if (name === "clear") {
    grid = blankGrid();
    view.generation = 0;
    view.running = false;
    view.says = "cleared";
  } else if (name === "slower") view.speed = Math.max(0, view.speed - 1);
  else if (name === "faster") view.speed = Math.min(SPEEDS.length - 1, view.speed + 1);
  else if (name.indexOf("stamp:") === 0) view.stamp = Math.max(0, PATTERNS.findIndex((p) => p.id === name.slice(6)));
  else return;
  keep();
}

// Put the chosen shape down at a cell.
function place(x, y) {
  if (!grid || view.paused) return;
  stamp(grid, PATTERNS[view.stamp], x, y);
  view.says = "";
  keep();
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (view.running) {
    // Never try to catch up more than a quarter of a second after a stall.
    view.owed += Math.min(250, now - view.lastTick);
    const gap = 1000 / SPEEDS[view.speed];
    let done = 0;
    while (view.running && view.owed >= gap && done < 2) { view.owed -= gap; done++; advance(); }
    if (now - view.lastSave >= 10000) { keep(); view.lastSave = now; }
  }
  view.lastTick = now;
  draw();
}

function draw() {
  if (!screen) return;
  screen.clear();
  screen.line(0, "LIFE GRID", "generation " + view.generation + "   alive " + countAlive(grid));
  screen.put(0, ROW_RULE_TOP, "┄".repeat(WIDE), true);
  screen.put(0, ROW_RULE_BOTTOM, "┄".repeat(WIDE), true);
  for (let r = 0; r < FIELD_ROWS; r++) {
    const { chars, ages } = textRow(grid, r);
    for (let x = 0; x < WIDE; x++) if (chars[x] !== " ") screen.put(x, FIELD_TOP + r, chars[x], ageColour(ages[x]));
  }
  // The keyboard's marker: a grey half block on a dead cell, white on a live one.
  if (view.cursor) {
    const { x, y } = view.cursor, r = Math.floor(y / 2);
    const top = grid[r * 2][x], bottom = grid[r * 2 + 1][x];
    if (grid[y][x]) screen.put(x, FIELD_TOP + r, HALF[(top ? 1 : 0) + (bottom ? 2 : 0)], "#ffffff");
    else if (!top && !bottom) screen.put(x, FIELD_TOP + r, HALF[y % 2 ? 2 : 1], true);
  }
  screen.area("field", 0, FIELD_TOP, WIDE, FIELD_ROWS);

  const says = view.paused ? "waiting for you to come back to the desktop"
    : view.says || (view.running ? "running at " + SPEEDS[view.speed] + " generations a second" : "click the grid to draw. Space runs it");
  screen.put(0, ROW_SAYS, says, true);

  let col = 0;
  const button = (name, text, dim) => { screen.button(name, col, ROW_BUTTONS, text, dim); col += text.length + 2; };
  button("run", view.running ? "[stop]" : "[run]");
  button("step", "step", true);
  button("random", "random", true);
  button("clear", "clear", true);
  col += 2;
  button("slower", "slower", true);
  screen.put(col, ROW_BUTTONS, String(view.speed + 1)); col += 3;
  button("faster", "faster", true);

  col = 0;
  screen.put(0, ROW_STAMPS, "draw:", true); col = 6;
  PATTERNS.forEach((p, i) => {
    const text = i === view.stamp ? "[" + p.id + "]" : " " + p.id + " ";
    screen.button("stamp:" + p.id, col, ROW_STAMPS, text, i !== view.stamp);
    col += text.length;
  });
  screen.flush();
}

export const lifeGrid = {
  id: "life-grid",
  title: "Life Grid",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    const saved = load(SAVE, null);
    grid = saved ? unpack(saved.cells) : null;
    if (grid) {
      view.generation = Math.max(0, Math.floor(Number(saved.generation) || 0));
      view.speed = Math.max(0, Math.min(SPEEDS.length - 1, Math.floor(Number(saved.speed) || 0)));
      view.stamp = Math.max(0, Math.min(PATTERNS.length - 1, Math.floor(Number(saved.stamp) || 0)));
    } else {
      grid = randomGrid(rng);    // something to watch on the first visit
    }
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name, e, rect) => {
      if (name === "field") {
        // Which half of the character was clicked: the upper or lower cell.
        let lower = 0;
        if (e && rect && rect.height) lower = ((e.clientY - rect.top) / (rect.height / ROWS)) - row >= 0.5 ? 1 : 0;
        view.cursor = null;
        place(col, (row - FIELD_TOP) * 2 + lower);
      } else if (name) act(name);
      draw();
    });
    // Holding the mouse button and moving paints cells, with the dot only.
    screen.onMove((col, row, e, rect) => {
      if (col === null || !e || e.buttons !== 1 || PATTERNS[view.stamp].id !== "dot" || view.paused) return;
      if (screen.areaAt(col, row) !== "field") return;
      const lower = rect && rect.height && ((e.clientY - rect.top) / (rect.height / ROWS)) - row >= 0.5 ? 1 : 0;
      const y = (row - FIELD_TOP) * 2 + lower;
      if (!grid[y][col]) { grid[y][col] = 1; draw(); }
    });
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (grid && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the grid freezes as it is.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.paused = true;
    keep();
    draw();
  },

  // You are back: it carries on from where it froze.
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    view.lastTick = Date.now();
    view.owed = 0;
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  // Space runs and stops. N is the next generation. R random, C clear.
  // The arrows move a marker and Enter draws there. P picks the next shape.
  // 1 to 5 set the speed.
  key(name) {
    if (!screen || view.paused) return;
    if (name === "space") act("run");
    else if (name === "n") act("step");
    else if (name === "r") act("random");
    else if (name === "c") act("clear");
    else if (name === "p") act("stamp:" + PATTERNS[(view.stamp + 1) % PATTERNS.length].id);
    else if (name >= "1" && name <= String(SPEEDS.length)) { view.speed = Number(name) - 1; keep(); }
    else if (name === "left" || name === "right" || name === "up" || name === "down") {
      const c = view.cursor || { x: Math.floor(WIDE / 2), y: Math.floor(HIGH / 2) };
      if (view.cursor) {
        if (name === "left") c.x = (c.x + WIDE - 1) % WIDE;
        if (name === "right") c.x = (c.x + 1) % WIDE;
        if (name === "up") c.y = (c.y + HIGH - 1) % HIGH;
        if (name === "down") c.y = (c.y + 1) % HIGH;
      }
      view.cursor = c;
    } else if (name === "enter") {
      const c = view.cursor || { x: Math.floor(WIDE / 2), y: Math.floor(HIGH / 2) };
      view.cursor = c;
      place(c.x, c.y);
    }
    draw();
  },

  peek: () => ({ grid, view, screen, tick, timer }),
  // For the tests: swap in a grid.
  poke(next) { grid = next; },
};
