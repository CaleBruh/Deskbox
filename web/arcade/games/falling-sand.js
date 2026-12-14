// Falling Sand: a box of sand, water and stone, made of text.
//
// Pick a material and pour it into the box. Sand falls and piles up into
// slopes, and sinks through water. Water falls, then runs sideways until it
// lies level. Stone stays exactly where you put it, so you can build
// shelves, bowls and walls for the other two to land on. "Rub out" takes
// things away again. There is nothing to win: it is a toy.
//
// HOW THE MOUSE WORKS. The screen only tells a game about clicks and about
// the mouse moving; it does not say when the button goes down. But every
// "move" carries the browser's own mouse event, and that event says which
// buttons are held at that moment (event.buttons, where 1 is the main
// button). So:
//   - a click pours once where you clicked;
//   - a move with the button held starts a pour, draws a line from the last
//     place to this one, and the pour then carries on by itself, step after
//     step, for as long as the button stays down, even if the mouse is
//     still;
//   - a move with the button up, a click (which means the button was let
//     go), or the mouse leaving the box, ends the pour.
// One thing this cannot see: pressing the button and keeping the mouse
// perfectly still. Nothing is poured until the mouse moves a little or the
// button is let go.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the box and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "fallingSandBox_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 22;              // the box, in cells
const EMPTY = 0, SAND = 1, WATER = 2, STONE = 3;
const SINK = 0.5;                        // the chance each step that sand drops one cell through water
const RUN = 3;                           // how many cells water may run sideways in one step
const RAIN_DROPS = 1, RAIN_CHANCE = 0.35; // rain: one drop is tried each step, about one step in three

// What can be poured. "letter" is how a cell is written in a save.
const MATERIALS = [
  { id: "sand", name: "sand", cell: SAND, char: "▒", colour: "#e8c66a", letter: "s" },
  { id: "water", name: "water", cell: WATER, char: "~", colour: "#62cbfb", letter: "w" },
  { id: "stone", name: "stone", cell: STONE, char: "█", colour: "#9aa3ad", letter: "#" },
  { id: "rub", name: "rub out", cell: EMPTY, char: " ", colour: "", letter: "." },
];

// The box is one long list of cells, row after row. The cell at column x
// and row y is at place y * WIDE + x. Row 0 is the top.
function blankBox() {
  return new Uint8Array(WIDE * HIGH);
}
const cellAt = (box, x, y) => box[y * WIDE + x];

// How much of each material is in the box.
function countOf(box) {
  const n = [0, 0, 0, 0];
  for (let p = 0; p < box.length; p++) n[box[p]]++;
  return { empty: n[EMPTY], sand: n[SAND], water: n[WATER], stone: n[STONE] };
}

// Pour a material at one cell. Sand and water only go where there is room.
// Stone and "rub out" replace whatever is there. With the big brush the
// eight cells around it are done too (sand and water only into about half
// of them, so it looks poured and not stamped). Gives how many cells
// changed.
function pour(box, x, y, cell, big, rng) {
  let changed = 0;
  const reach = big ? 1 : 0;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= WIDE || ny < 0 || ny >= HIGH) continue;
      const p = ny * WIDE + nx, old = box[p];
      if (cell === EMPTY || cell === STONE) {
        if (old !== cell) { box[p] = cell; changed++; }
      } else if (old === EMPTY && ((dx === 0 && dy === 0) || rng.next() < 0.5)) {
        box[p] = cell; changed++;
      }
    }
  }
  return changed;
}

// Pour along a straight line from one cell to another, missing no column
// and no row out, so a fast drag of the mouse still makes a whole wall.
// (A sloping line of stone is made of cells that touch only at their
// corners. The rules for sand and water below do not let them through.)
function pourLine(box, x0, y0, x1, y1, cell, big, rng) {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy, x = x0, y = y0;
  let changed = pour(box, x, y, cell, big, rng);
  for (let guard = 0; guard < WIDE + HIGH && (x !== x1 || y !== y1); guard++) {
    const twice = 2 * err;
    if (twice > -dy) { err -= dy; x += sx; }
    if (twice < dx) { err += dx; y += sy; }
    changed += pour(box, x, y, cell, big, rng);
  }
  return changed;
}

// A scratch list used by step: which cells have already moved this step.
const movedNow = new Uint8Array(WIDE * HIGH);

// May sand go into a cell? Into empty space, or into water (they swap).
const sandMayEnter = (c) => c === EMPTY || c === WATER;

// One grain of sand at place p (column x, row y). Gives 1 if it moved, or
// is still on its way down through water; 0 if it is at rest.
function moveSand(box, x, y, p, rng) {
  if (y === HIGH - 1) return 0;                        // on the floor of the box
  const below = p + WIDE, under = box[below];
  if (under === EMPTY) { box[below] = SAND; box[p] = EMPTY; return 1; }
  if (under === WATER) {
    // Sand sinks through water, more slowly than it falls through air.
    if (rng.next() < SINK) { box[below] = SAND; box[p] = WATER; movedNow[p] = 1; }
    return 1;
  }
  // Something solid is underneath: roll down to one side if there is room.
  // The cell beside the grain must be free as well as the one below that,
  // so sand cannot squeeze between two stones that touch at their corners.
  const first = rng.next() < 0.5 ? -1 : 1;
  for (let turn = 0; turn < 2; turn++) {
    const d = turn === 0 ? first : -first, nx = x + d;
    if (nx < 0 || nx >= WIDE) continue;
    const beside = box[p + d], there = box[below + d];
    if (!sandMayEnter(beside) || !sandMayEnter(there)) continue;
    if (there === WATER) {
      if (rng.next() < SINK) { box[below + d] = SAND; box[p] = WATER; movedNow[p] = 1; }
      return 1;
    }
    box[below + d] = SAND; box[p] = EMPTY;
    return 1;
  }
  return 0;
}

// How far to one side (d is -1 for left, 1 for right) the nearest place is
// where water could run along and then drop down. 0 if there is none.
function dropTo(box, x, y, p, d) {
  if (y === HIGH - 1) return 0;
  for (let i = 1; ; i++) {
    const nx = x + d * i;
    if (nx < 0 || nx >= WIDE || box[p + d * i] !== EMPTY) return 0;
    if (box[p + d * i + WIDE] === EMPTY) return i;
  }
}

// One drop of water. It falls if it can. If not, it looks both ways along
// its row for the nearest place where it could drop lower, and runs
// towards it. If there is no such place it stays where it is: that is what
// makes water end up level and then lie still.
function moveWater(box, x, y, p, rng) {
  if (y < HIGH - 1 && box[p + WIDE] === EMPTY) { box[p + WIDE] = WATER; box[p] = EMPTY; return 1; }
  const left = dropTo(box, x, y, p, -1), right = dropTo(box, x, y, p, 1);
  if (!left && !right) return 0;
  let d;
  if (left && right) d = left < right ? -1 : right < left ? 1 : rng.next() < 0.5 ? -1 : 1;
  else d = left ? -1 : 1;
  const to = p + d * Math.min(d < 0 ? left : right, RUN);
  box[to] = WATER; box[p] = EMPTY; movedNow[to] = 1;
  return 1;
}

// One step of the whole box. Rows are done from the bottom up, so a grain
// that falls is not moved twice. Nothing is ever made or lost by a step:
// the box has a solid floor and solid sides, and things only change
// places. Gives how many cells moved (0 means everything is at rest).
function step(box, rng) {
  let moves = 0;
  movedNow.fill(0);
  for (let y = HIGH - 1; y >= 0; y--) {
    // Go along the row from the left or from the right, by chance, so
    // nothing leans one way.
    const fromLeft = rng.next() < 0.5;
    for (let i = 0; i < WIDE; i++) {
      const x = fromLeft ? i : WIDE - 1 - i, p = y * WIDE + x, c = box[p];
      if (c === EMPTY || c === STONE || movedNow[p]) continue;
      moves += c === SAND ? moveSand(box, x, y, p, rng) : moveWater(box, x, y, p, rng);
    }
  }
  return moves;
}

// Rain: now and then a drop of water appears in the top row, where it is
// empty (about ten drops a second). This is the only way anything comes
// into the box by itself. Gives how many drops were added.
function rain(box, rng) {
  let added = 0;
  for (let i = 0; i < RAIN_DROPS; i++) {
    if (rng.next() >= RAIN_CHANCE) continue;
    const x = rng.int(WIDE);
    if (box[x] === EMPTY) { box[x] = WATER; added++; }
  }
  return added;
}

// The picture a first visit starts with: a stone shelf with sand about to
// land on it, and a stone bowl with water about to fall into it.
function starter() {
  const box = blankBox();
  const fill = (x0, x1, y0, y1, cell) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) box[y * WIDE + x] = cell; };
  fill(5, 19, 11, 11, STONE);            // the shelf
  fill(8, 16, 1, 5, SAND);
  fill(27, 43, 16, 16, STONE);           // the bowl: a floor and two sides
  fill(27, 27, 13, 15, STONE);
  fill(43, 43, 13, 15, STONE);
  fill(31, 39, 1, 5, WATER);
  return box;
}

// Saving: each row as text, one letter for each cell.
const LETTERS = MATERIALS.reduce((all, m) => { all[m.cell] = m.letter; return all; }, []);
function pack(box) {
  const rows = [];
  for (let y = 0; y < HIGH; y++) {
    let text = "";
    for (let x = 0; x < WIDE; x++) text += LETTERS[box[y * WIDE + x]];
    rows.push(text);
  }
  return rows;
}
// Gives a box, or null if what was saved is not a picture of the right
// size. A letter it does not know becomes an empty cell.
function unpack(rows) {
  if (!Array.isArray(rows) || rows.length !== HIGH || !rows.every((r) => typeof r === "string" && r.length === WIDE)) return null;
  const box = blankBox();
  rows.forEach((text, y) => {
    for (let x = 0; x < WIDE; x++) {
      const cell = LETTERS.indexOf(text[x]);
      box[y * WIDE + x] = cell > 0 ? cell : EMPTY;
    }
  });
  return box;
}

export const rules = {
  WIDE, HIGH, EMPTY, SAND, WATER, STONE, SINK, RUN, RAIN_DROPS, RAIN_CHANCE, MATERIALS,
  blankBox, cellAt, countOf, pour, pourLine, step, rain, starter, pack, unpack,
};

// ---------------------------------------------------------------- drawing
const ROWS = 26;
const ROW_PICK = 1, FIELD_TOP = 2;       // rows 2 to 23 are the box
const ROW_SAYS = FIELD_TOP + HIGH, ROW_BUTTONS = ROW_SAYS + 1;
const TICK_MS = 33, STEP_MS = 33;        // about 30 steps a second
const SAVE_EVERY_MS = 10000;
const MARK = "#ffffff";                  // the colour of the keyboard's marker

let screen = null, timer = null, rng = null;
let box = null;
let view = null;

// material: which of MATERIALS is chosen. hold: the cell the mouse is
// pouring at, while its button is down. space: is Space held. marker: the
// cell the arrow keys have moved to. still: nothing in the box is moving,
// so there is no work to do. undo: the picture from before "clear". down:
// the keys that are held, so that a held key is only counted once.
function freshView(now) {
  return { down: {}, material: 0, big: false, rain: false, hold: null, space: false, marker: null, still: false, undo: null, says: "", paused: false, lastTick: now, owed: 0, lastSave: now, unsaved: false, steps: 0 };
}

function keep() {
  save(SAVE, { v: 1, cells: pack(box), material: view.material, big: view.big, rain: view.rain });
  view.unsaved = false;
}

// Something in the box was changed by hand: wake it up.
function touched(changed) {
  if (!changed) return;
  view.still = false;
  view.unsaved = true;
  view.undo = null;
  view.says = "";
}

function pourAt(x, y) {
  touched(pour(box, x, y, MATERIALS[view.material].cell, view.big, rng));
}

function act(name) {
  if (!box || view.paused) return;
  if (name.indexOf("pick:") === 0) {
    view.material = Math.max(0, MATERIALS.findIndex((m) => m.id === name.slice(5)));
  } else if (name === "clear") {
    // The same button brings the picture back, until something new is poured.
    if (view.undo) { box = view.undo; view.undo = null; view.says = "brought back"; }
    else if (countOf(box).empty === WIDE * HIGH) { view.says = "the box is empty already"; return; }
    else { const before = box; box = blankBox(); view.undo = before; view.says = "cleared. the same button brings it back"; }
    view.still = false;
  } else if (name === "rain") {
    view.rain = !view.rain;
    view.says = view.rain ? "rain is falling from the top" : "the rain has stopped";
  } else if (name === "brush") {
    view.big = !view.big;
  } else return;
  keep();
}

// The marker the arrow keys move. It starts near the top, in the middle.
function markerNow() {
  if (!view.marker) view.marker = { x: Math.floor(WIDE / 2), y: 2 };
  return view.marker;
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  // Never try to catch up more than a tenth of a second after a stall.
  view.owed += Math.min(100, Math.max(0, now - view.lastTick));
  view.lastTick = now;
  let changed = false;
  for (let done = 0; view.owed >= STEP_MS && done < 3; done++) {
    view.owed -= STEP_MS;
    // Pouring carries on while the mouse button or Space is held.
    if (view.hold) pourAt(view.hold.x, view.hold.y);
    if (view.space && view.marker) pourAt(view.marker.x, view.marker.y);
    if (view.rain && rain(box, rng)) { view.still = false; view.unsaved = true; }
    // A box where nothing moves any more costs nothing.
    if (view.still) continue;
    view.still = step(box, rng) === 0;
    view.steps++;
    changed = true;
  }
  if (view.owed >= STEP_MS) view.owed = 0;
  if (changed) { view.unsaved = true; draw(); }
  if (view.unsaved && now - view.lastSave >= SAVE_EVERY_MS) { keep(); view.lastSave = now; }
}

function draw() {
  if (!screen) return;
  screen.clear();
  const n = countOf(box);
  screen.line(0, "FALLING SAND", "sand " + n.sand + "  water " + n.water + "  stone " + n.stone);

  // The materials to pick from, each with a sample of how it looks.
  let col = 0;
  MATERIALS.forEach((m, i) => {
    const chosen = i === view.material;
    const text = (chosen ? "[" : " ") + (i + 1) + " " + (m.cell === EMPTY ? "" : m.char + " ") + m.name + (chosen ? "]" : " ");
    screen.button("pick:" + m.id, col, ROW_PICK, text, !chosen);
    if (m.cell !== EMPTY) screen.put(col + 3, ROW_PICK, m.char, m.colour);
    col += text.length + 1;
  });

  // The box, in runs of the same material so each row is only a few pieces.
  for (let y = 0; y < HIGH; y++) {
    let x = 0;
    while (x < WIDE) {
      const c = box[y * WIDE + x];
      if (c === EMPTY) { x++; continue; }
      let end = x;
      while (end < WIDE && box[y * WIDE + end] === c) end++;
      const m = MATERIALS[c - 1];
      screen.put(x, FIELD_TOP + y, m.char.repeat(end - x), m.colour);
      x = end;
    }
  }
  // The keyboard's marker: a plus sign in an empty cell, or the cell's own
  // character turned white.
  if (view.marker) {
    const c = box[view.marker.y * WIDE + view.marker.x];
    screen.put(view.marker.x, FIELD_TOP + view.marker.y, c === EMPTY ? "+" : MATERIALS[c - 1].char, MARK);
  }
  screen.area("field", 0, FIELD_TOP, WIDE, HIGH);

  if (view.paused) screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
  else screen.put(0, ROW_SAYS, view.says || "hold the mouse to pour, or arrows and hold Space", true);

  screen.button("clear", 0, ROW_BUTTONS, view.undo ? "bring back" : "clear", !view.undo);
  screen.button("rain", 14, ROW_BUTTONS, view.rain ? "[rain on]" : "rain off", !view.rain);
  screen.button("brush", 27, ROW_BUTTONS, view.big ? "[big brush]" : "small brush", !view.big);
  screen.flush();
}

export const fallingSand = {
  id: "falling-sand",
  title: "Falling Sand",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    const saved = load(SAVE, null);
    box = saved && typeof saved === "object" ? unpack(saved.cells) : null;
    if (box) {
      view.material = Math.max(0, Math.min(MATERIALS.length - 1, Math.floor(Number(saved.material) || 0)));
      view.big = saved.big === true;
      view.rain = saved.rain === true;
    } else {
      box = starter();         // something to watch on the first visit
    }
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      if (!view || view.paused) return;
      view.hold = null;        // a click means the button has been let go
      if (name === "field") { view.marker = null; pourAt(col, row - FIELD_TOP); }
      else if (name) act(name);
      draw();
    });
    // See the top of this file for how holding the button is worked out.
    screen.onMove((col, row, e) => {
      if (!view) return;
      const held = col !== null && !!e && (e.buttons & 1) === 1 && !view.paused && row >= FIELD_TOP && row < FIELD_TOP + HIGH;
      if (!held) { view.hold = null; return; }
      const x = col, y = row - FIELD_TOP, from = view.hold || { x, y };
      touched(pourLine(box, from.x, from.y, x, y, MATERIALS[view.material].cell, view.big, rng));
      view.hold = { x, y };
      view.marker = null;
      // No drawing here: the mouse can move far more often than the screen
      // should be drawn. The next tick draws it.
    });
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (screen && box && view) keep();
    if (screen) { screen.destroy(); screen = null; }
    if (view) { view.hold = null; view.space = false; view.down = {}; }
  },

  // You left the desktop: everything in the box hangs where it is.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.paused = true;
    view.hold = null; view.space = false; view.down = {};
    keep();
    draw();
  },

  // You are back: it all carries on falling from where it hung.
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    view.down = {};
    view.lastTick = Date.now();
    view.owed = 0;
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  // 1 to 4 pick a material, and Enter steps on to the next one. The arrows
  // move a marker, and Space pours there for as long as it is held. C
  // clears (and brings back), R turns the rain on and off, B changes the
  // brush.
  key(name) {
    if (!screen || view.paused) return;
    // A held key repeats. The arrows and Space are meant to be held; any
    // other key counts once until it is let go.
    const held = name === "space" || name === "left" || name === "right" || name === "up" || name === "down";
    if (!held) { if (view.down[name]) return; view.down[name] = true; }
    if (name >= "1" && name <= String(MATERIALS.length)) act("pick:" + MATERIALS[Number(name) - 1].id);
    else if (name === "left" || name === "right" || name === "up" || name === "down") {
      const isNew = !view.marker, m = markerNow(), was = { x: m.x, y: m.y };
      if (!isNew) {
        if (name === "left") m.x = Math.max(0, m.x - 1);
        if (name === "right") m.x = Math.min(WIDE - 1, m.x + 1);
        if (name === "up") m.y = Math.max(0, m.y - 1);
        if (name === "down") m.y = Math.min(HIGH - 1, m.y + 1);
      }
      // Moving with Space held draws as it goes.
      if (view.space) touched(pourLine(box, was.x, was.y, m.x, m.y, MATERIALS[view.material].cell, view.big, rng));
    } else if (name === "space") {
      const m = markerNow();
      if (!view.space) pourAt(m.x, m.y);       // a held key repeats: only the first press pours here
      view.space = true;
    } else if (name === "enter") act("pick:" + MATERIALS[(view.material + 1) % MATERIALS.length].id);
    else if (name === "c") act("clear");
    else if (name === "r") act("rain");
    else if (name === "b") act("brush");
    draw();
  },

  keyUp(name) {
    if (!view) return;
    if (name === "space") view.space = false;
    delete view.down[name];
  },

  peek: () => ({ box, view, screen, tick, timer }),
  // For the checks: swap in a box.
  poke(next) { box = next; if (view) { view.still = false; view.undo = null; } },
};
