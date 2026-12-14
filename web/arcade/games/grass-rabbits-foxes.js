// Grass, Rabbits, Foxes: a meadow made of text.
//
// Three things live in the meadow and each one feeds the next:
//   - grass grows back on bare ground;
//   - rabbits hop about and eat the grass. A well fed rabbit has young; one
//     that finds no grass starves;
//   - foxes go after rabbits they can see and eat them. A well fed fox has
//     a cub; one that catches nothing starves.
// A rabbit sitting in grass is hidden: a fox only sees rabbits that stand
// on bare ground. So when the rabbits have eaten the meadow bare the foxes
// catch them easily, and when the grass is thick the rabbits are safe and
// the foxes go hungry. Out of that come waves: more grass, then more
// rabbits, then more foxes, then fewer rabbits, and round again.
//
// You only watch and stir: add rabbits, add foxes, change the speed.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen, meterText } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "grassRabbitsFoxesMeadow_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 17, CELLS = WIDE * HIGH;

// Every number here was found by trying: with these, 30 meadows out of 30
// still had all three after 20000 steps (see the checks).
const SEEDS = 26;                 // grass seeds that fall each step; one that lands on bare ground grows

// An animal has "energy". It loses 1 each step and gains some by eating.
const RABBIT_START = 21;          // the energy of a rabbit that is added
const RABBIT_FULL = 42;           // a rabbit never holds more than this
const GRASS_MEAL = 14;            // what one cell of grass gives a rabbit
const RABBIT_BREED_AT = 28;       // a rabbit with this much may have young
const RABBIT_BREED_CHANCE = 0.04; // ...with this chance each step

const FOX_START = 36;
const FOX_FULL = 60;
const RABBIT_MEAL = 10;           // what one rabbit gives a fox
const FOX_BREED_AT = 36;
const FOX_BREED_CHANCE = 0.02;
const FOX_SIGHT = 3;              // how many cells away a fox can see a rabbit
const FOX_CATCH = 0.3;            // the chance that a pounce works

const START_GRASS = 0.35, START_RABBITS = 140, START_FOXES = 36;
const ADD_RABBITS = 10, ADD_FOXES = 3;

// The eight cells around a cell.
const NEAR = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

// The history lines: one mark for every 50 steps, 25 marks kept.
const HISTORY = 25, SAMPLE_EVERY = 50;
const BLOCKS = " ▁▂▃▄▅▆▇█";

// A meadow is:
//   grass    one number for each cell, row after row: 1 for grass, 0 for bare
//   animals  a list of { id, kind, x, y, e }: kind is "r" or "f", e is energy
//   at       for each cell, the animal standing there, or null
//   steps    how many steps it has lived
//   history  the counts every 50 steps, oldest first
function blankMeadow() {
  return {
    grass: new Array(CELLS).fill(0), at: new Array(CELLS).fill(null), animals: [],
    steps: 0, nextId: 1, history: { grass: [], rabbits: [], foxes: [] },
  };
}

// Put one animal on a cell. Gives the animal, or null if the cell is taken.
function place(M, kind, x, y, e) {
  const i = y * WIDE + x;
  if (x < 0 || x >= WIDE || y < 0 || y >= HIGH || M.at[i]) return null;
  const animal = { id: M.nextId++, kind, x, y, e, dead: false };
  M.at[i] = animal;
  M.animals.push(animal);
  return animal;
}

// Add up to n animals on free cells picked by chance. Gives how many went in.
function addAnimals(M, kind, n, rng) {
  const free = [];
  for (let i = 0; i < CELLS; i++) if (!M.at[i]) free.push(i);
  let done = 0;
  while (done < n && free.length) {
    const pick = rng.int(free.length), i = free[pick];
    free[pick] = free[free.length - 1];
    free.pop();
    place(M, kind, i % WIDE, Math.floor(i / WIDE), kind === "r" ? RABBIT_START : FOX_START);
    done++;
  }
  return done;
}

// The meadow you get at the start, and after "reset".
function newMeadow(rng) {
  const M = blankMeadow();
  for (let i = 0; i < CELLS; i++) if (rng.next() < START_GRASS) M.grass[i] = 1;
  addAnimals(M, "r", START_RABBITS, rng);
  addAnimals(M, "f", START_FOXES, rng);
  return M;
}

function count(M) {
  let grass = 0, rabbits = 0, foxes = 0;
  for (let i = 0; i < CELLS; i++) grass += M.grass[i];
  for (const a of M.animals) { if (a.kind === "r") rabbits++; else foxes++; }
  return { grass, rabbits, foxes };
}

// A free cell next to an animal, picked by chance, or -1 if there is none.
// With wantGrass, a cell with grass is picked if there is one.
function freeNear(M, a, rng, wantGrass) {
  let any = -1, anySeen = 0, green = -1, greenSeen = 0;
  for (let k = 0; k < 8; k++) {
    const x = a.x + NEAR[k][0], y = a.y + NEAR[k][1];
    if (x < 0 || x >= WIDE || y < 0 || y >= HIGH) continue;
    const i = y * WIDE + x;
    if (M.at[i]) continue;
    // Each cell seen takes the place of the last pick with a fair chance,
    // so every free cell is as likely as any other.
    anySeen++;
    if (rng.next() * anySeen < 1) any = i;
    if (wantGrass && M.grass[i]) {
      greenSeen++;
      if (rng.next() * greenSeen < 1) green = i;
    }
  }
  return green >= 0 ? green : any;
}

function moveTo(M, a, i) {
  M.at[a.y * WIDE + a.x] = null;
  a.x = i % WIDE;
  a.y = Math.floor(i / WIDE);
  M.at[i] = a;
}

// A parent with enough energy has one young on a free cell next to it. The
// young gets half of the parent's energy: nothing is made from nothing.
function breed(M, a, rng, tally) {
  const to = freeNear(M, a, rng, false);
  if (to < 0) return;
  const half = Math.floor(a.e / 2);
  a.e -= half;
  const young = place(M, a.kind, to % WIDE, Math.floor(to / WIDE), half);
  tally.births.push({ kind: a.kind, parent: a.id, young: young.id, gave: half });
  if (a.kind === "r") tally.rabbitsBorn++; else tally.foxesBorn++;
}

// Is another fox standing right next to this one?
function foxBeside(M, a) {
  for (let k = 0; k < 8; k++) {
    const x = a.x + NEAR[k][0], y = a.y + NEAR[k][1];
    if (x < 0 || x >= WIDE || y < 0 || y >= HIGH) continue;
    const other = M.at[y * WIDE + x];
    if (other && other.kind === "f") return true;
  }
  return false;
}

// The nearest rabbit a fox can see: within FOX_SIGHT cells and standing on
// bare ground. Gives { rabbit, far } or null. It looks at the ring of cells
// one step away first, then two, then three.
function rabbitInSight(M, fox, rng) {
  for (let far = 1; far <= FOX_SIGHT; far++) {
    let found = null, seen = 0;
    for (let dy = -far; dy <= far; dy++) {
      const y = fox.y + dy;
      if (y < 0 || y >= HIGH) continue;
      // The top and bottom rows of the ring are whole; the rows between
      // only have their two ends.
      const jump = dy === -far || dy === far ? 1 : 2 * far;
      for (let dx = -far; dx <= far; dx += jump) {
        const x = fox.x + dx;
        if (x < 0 || x >= WIDE) continue;
        const i = y * WIDE + x, other = M.at[i];
        if (other && other.kind === "r" && !M.grass[i]) {
          seen++;
          if (rng.next() * seen < 1) found = other;
        }
      }
    }
    if (found) return { rabbit: found, far };
  }
  return null;
}

function rabbitStep(M, a, rng, tally) {
  const hungry = a.e <= RABBIT_FULL - GRASS_MEAL;      // has room for a meal
  const here = a.y * WIDE + a.x;
  if (!(hungry && M.grass[here])) {
    // A hungry rabbit hops to grass if there is some next to it, and to any
    // free cell if not. A fed rabbit keeps to the grass, where it is
    // hidden: it only leaves a grassy cell for another grassy cell.
    const to = freeNear(M, a, rng, true);
    if (to >= 0 && (hungry || M.grass[to] || !M.grass[here])) moveTo(M, a, to);
  }
  const i = a.y * WIDE + a.x;
  if (hungry && M.grass[i]) {
    M.grass[i] = 0;
    a.e += GRASS_MEAL;
    tally.grazed++;
  }
  if (a.e <= 0) {
    a.dead = true;
    M.at[i] = null;
    tally.rabbitsStarved++;
    return;
  }
  if (a.e >= RABBIT_BREED_AT && rng.next() < RABBIT_BREED_CHANCE) breed(M, a, rng, tally);
}

function foxStep(M, a, rng, tally) {
  // A fox that is full does not hunt.
  const seen = a.e <= FOX_FULL - RABBIT_MEAL ? rabbitInSight(M, a, rng) : null;
  if (seen && seen.far === 1) {
    // The rabbit is next to the fox: pounce. If it works, the fox eats the
    // rabbit and stands where it was.
    if (rng.next() < FOX_CATCH) {
      const r = seen.rabbit, i = r.y * WIDE + r.x;
      tally.meals.push({ fox: a.id, from: [a.x, a.y], rabbit: r.id, at: [r.x, r.y] });
      r.dead = true;
      M.at[i] = null;
      moveTo(M, a, i);
      a.e = Math.min(FOX_FULL, a.e + RABBIT_MEAL);
      tally.rabbitsEaten++;
    }
  } else if (seen) {
    // One cell toward the rabbit: slantwise if it can, else along or up.
    const sx = Math.sign(seen.rabbit.x - a.x), sy = Math.sign(seen.rabbit.y - a.y);
    const ways = [[sx, sy], [sx, 0], [0, sy]];
    for (const [dx, dy] of ways) {
      if (!dx && !dy) continue;
      const x = a.x + dx, y = a.y + dy;
      if (x < 0 || x >= WIDE || y < 0 || y >= HIGH || M.at[y * WIDE + x]) continue;
      moveTo(M, a, y * WIDE + x);
      break;
    }
  } else {
    const to = freeNear(M, a, rng, false);
    if (to >= 0) moveTo(M, a, to);
  }
  if (a.e <= 0) {
    a.dead = true;
    M.at[a.y * WIDE + a.x] = null;
    tally.foxesStarved++;
    return;
  }
  // Foxes want room: no cub while another fox is right beside this one.
  if (a.e >= FOX_BREED_AT && rng.next() < FOX_BREED_CHANCE && !foxBeside(M, a)) breed(M, a, rng, tally);
}

// One step of the whole meadow. Gives a tally of what happened, which the
// checks use: how much grass grew and was eaten, who was born, who starved,
// and every meal a fox had.
function step(M, rng) {
  const tally = {
    grew: 0, grazed: 0, rabbitsBorn: 0, rabbitsStarved: 0, rabbitsEaten: 0, foxesBorn: 0, foxesStarved: 0,
    births: [], meals: [],
  };
  // Grass: a few seeds fall on cells picked by chance. (That is about 3
  // bare cells in every 100 turning green each step.)
  for (let k = 0; k < SEEDS; k++) {
    const i = rng.int(CELLS);
    if (!M.grass[i]) { M.grass[i] = 1; tally.grew++; }
  }
  // Each animal that was here when the step began has one turn. The young
  // born during the step wait for the next one.
  const list = M.animals, turns = list.length;
  for (let k = 0; k < turns; k++) {
    const a = list[k];
    if (a.dead) continue;           // eaten earlier in this same step
    a.e -= 1;
    if (a.kind === "r") rabbitStep(M, a, rng, tally);
    else foxStep(M, a, rng, tally);
  }
  // Drop the dead from the list.
  let kept = 0;
  for (let k = 0; k < list.length; k++) if (!list[k].dead) list[kept++] = list[k];
  list.length = kept;
  M.steps++;
  if (M.steps % SAMPLE_EVERY === 0) record(M);
  return tally;
}

// Add the counts as they are now to the history lines.
function record(M) {
  const now = count(M), h = M.history;
  h.grass.push(now.grass); h.rabbits.push(now.rabbits); h.foxes.push(now.foxes);
  if (h.grass.length > HISTORY) { h.grass.shift(); h.rabbits.shift(); h.foxes.shift(); }
}

// A list of counts as a row of blocks of different heights, the newest at
// the right. The tallest block is the biggest count in the list (or
// "least", if every count is smaller than that). A count of 0 is a gap.
function historyLine(list, least = 8, width = HISTORY) {
  const shown = list.slice(-width);
  let most = least;
  for (const v of shown) if (v > most) most = v;
  let text = "";
  for (const v of shown) text += v <= 0 ? " " : BLOCKS[Math.max(1, Math.min(8, Math.ceil((v / most) * 8)))];
  return text.padStart(width, " ");
}

// What gets written to the save.
function pack(M) {
  const rows = [];
  for (let y = 0; y < HIGH; y++) {
    let line = "";
    for (let x = 0; x < WIDE; x++) line += M.grass[y * WIDE + x] ? "," : ".";
    rows.push(line);
  }
  const of = (kind) => M.animals.filter((a) => a.kind === kind).map((a) => [a.x, a.y, a.e]);
  return {
    v: 1, grass: rows, rabbits: of("r"), foxes: of("f"), steps: M.steps,
    history: { grass: M.history.grass.slice(), rabbits: M.history.rabbits.slice(), foxes: M.history.foxes.slice() },
  };
}

// A saved meadow made safe to use, or null if it cannot be. Nothing in a
// save is trusted: every number is checked.
function unpack(saved) {
  if (!saved || typeof saved !== "object") return null;
  const rows = saved.grass;
  if (!Array.isArray(rows) || rows.length !== HIGH || !rows.every((r) => typeof r === "string" && r.length === WIDE)) return null;
  const M = blankMeadow();
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) M.grass[y * WIDE + x] = rows[y][x] === "," ? 1 : 0;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const put = (list, kind, full) => {
    if (!Array.isArray(list)) return;
    for (const a of list.slice(0, CELLS)) {
      if (!Array.isArray(a) || !whole(a[0], 0, WIDE - 1) || !whole(a[1], 0, HIGH - 1) || !whole(a[2], 1, full)) continue;
      place(M, kind, a[0], a[1], a[2]);    // a second animal on the same cell is dropped
    }
  };
  put(saved.rabbits, "r", RABBIT_FULL);
  put(saved.foxes, "f", FOX_FULL);
  M.steps = whole(saved.steps, 0, 999999999) ? saved.steps : 0;
  const h = saved.history;
  if (h && typeof h === "object") {
    const tidy = (list) => (Array.isArray(list) ? list.slice(-HISTORY).map((v) => (whole(v, 0, CELLS) ? v : 0)) : []);
    const g = tidy(h.grass), r = tidy(h.rabbits), f = tidy(h.foxes);
    // The three lines must be the same length, or none is kept.
    if (g.length === r.length && r.length === f.length) M.history = { grass: g, rabbits: r, foxes: f };
  }
  return M;
}

// Everything the message row can say. Kept here so the checks can see
// that each one fits the row.
const SAYS = {
  hint: "R: rabbits   F: foxes   up and down: speed",
  paused: "waiting for you to come back to the desktop",
  noRabbits: "no rabbits are left. R or click here adds ten",
  noFoxes: "no foxes are left. F or click here adds three",
  nobody: "no animals are left. R or click here: rabbits",
  rabbitsIn: "ten rabbits hop in",
  foxesIn: "three foxes slink in",
  fewIn: "the meadow is nearly full: only some came in",
  full: "the meadow is full",
  sure: "press reset again to start a new meadow",
  fresh: "a new meadow",
};

export const rules = {
  WIDE, HIGH, CELLS, SEEDS, RABBIT_START, RABBIT_FULL, GRASS_MEAL, RABBIT_BREED_AT, RABBIT_BREED_CHANCE,
  FOX_START, FOX_FULL, RABBIT_MEAL, FOX_BREED_AT, FOX_BREED_CHANCE, FOX_SIGHT, FOX_CATCH,
  START_GRASS, START_RABBITS, START_FOXES, ADD_RABBITS, ADD_FOXES, HISTORY, SAMPLE_EVERY, BLOCKS, SAYS,
  blankMeadow, place, addAnimals, newMeadow, count, freeNear, rabbitInSight, foxBeside, step, record, historyLine, pack, unpack,
};

// ---------------------------------------------------------------- drawing
const ROWS = 23;
const FIELD_TOP = 1;                     // rows 1 to 17 are the meadow
const ROW_SAYS = FIELD_TOP + HIGH;       // 18
const ROW_GRASS = 19, ROW_RABBITS = 20, ROW_FOXES = 21;
const ROW_BUTTONS = 22;
const TICK_MS = 33;
const SPEEDS = [2, 4, 8, 15, 30];        // steps a second
const NOTE_MS = 2500, SURE_MS = 3000, SAVE_EVERY_MS = 10000;
const GRASS = "#5cae5a", RABBIT = "#f4ead0", FOX = "#ff9a4d";
const GRASS_CHAR = ",", RABBIT_CHAR = "r", FOX_CHAR = "F";
// What a full meter stands for.
const METER_W = 12, RABBITS_FULL_METER = 400, FOXES_FULL_METER = 100;
// The buttons, left to right, with the column each one starts at. The
// column before each is kept free for the keyboard's marker.
const BUTTONS = [
  { name: "rabbits", col: 1, text: "add rabbits" },
  { name: "foxes", col: 14, text: "add foxes" },
  { name: "slower", col: 25, text: "slower" },
  { name: "faster", col: 34, text: "faster" },
  { name: "reset", col: 42, text: "reset" },
];
const SPEED_COL = 32;                    // the speed number sits between "slower" and "faster"

let screen = null, timer = null, rng = null;
let M = null;
let view = null;

function freshView(now) {
  return {
    speed: 2, lastTick: now, owed: 0, lastSave: now, paused: false,
    note: "", noteUntil: 0, sureUntil: 0,
    focus: 0, showFocus: false,          // which button the keyboard is on
    dirty: true,                         // does the picture need drawing again
  };
}

function keep() {
  save(SAVE, Object.assign(pack(M), { speed: view.speed }));
}

function say(text, now) {
  view.note = text;
  view.noteUntil = now + NOTE_MS;
}

function act(name, now) {
  if (!M || view.paused) return;
  if (name !== "reset") view.sureUntil = 0;
  if (name === "rabbits" || name === "foxes") {
    const want = name === "rabbits" ? ADD_RABBITS : ADD_FOXES;
    const came = addAnimals(M, name === "rabbits" ? "r" : "f", want, rng);
    say(came === want ? (name === "rabbits" ? SAYS.rabbitsIn : SAYS.foxesIn) : came ? SAYS.fewIn : SAYS.full, now);
  } else if (name === "slower") view.speed = Math.max(0, view.speed - 1);
  else if (name === "faster") view.speed = Math.min(SPEEDS.length - 1, view.speed + 1);
  else if (name === "reset") {
    // Asked twice within a few seconds, so a slip does not wipe the meadow.
    if (now < view.sureUntil) {
      M = newMeadow(rng);
      view.sureUntil = 0;
      view.owed = 0;
      say(SAYS.fresh, now);
    } else {
      view.sureUntil = now + SURE_MS;
    }
  } else return;
  view.dirty = true;
  keep();
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  // Never try to catch up more than a tenth of a second after a stall.
  view.owed += Math.min(100, now - view.lastTick);
  view.lastTick = now;
  const gap = 1000 / SPEEDS[view.speed];
  let done = 0;
  while (view.owed >= gap && done < 2) { view.owed -= gap; step(M, rng); done++; }
  if (view.owed > gap) view.owed = gap;
  if (done) view.dirty = true;
  // A note or a "sure?" that has run out needs the message row drawn again.
  if (view.noteUntil && now >= view.noteUntil) { view.noteUntil = 0; view.dirty = true; }
  if (view.sureUntil && now >= view.sureUntil) { view.sureUntil = 0; view.dirty = true; }
  if (now - view.lastSave >= SAVE_EVERY_MS) { keep(); view.lastSave = now; }
  if (view.dirty) draw(now);
}

// One meter row: the name, the count, a meter, and the history line.
function meterRow(row, name, value, percent, history, least, colour) {
  screen.put(0, row, name, colour);
  screen.put(8, row, String(value).padStart(3, " "));
  screen.put(12, row, meterText(percent, METER_W), colour);
  screen.put(WIDE - HISTORY, row, historyLine(history, least), colour);
}

function draw(now) {
  if (!screen) return;
  view.dirty = false;
  screen.clear();
  screen.line(0, "GRASS, RABBITS, FOXES", "step " + M.steps);

  // The meadow. Cells next to each other that look the same are written
  // together, so a row is only a few pieces of text.
  for (let y = 0; y < HIGH; y++) {
    let x = 0;
    while (x < WIDE) {
      const i = y * WIDE + x, a = M.at[i];
      const ch = a ? (a.kind === "r" ? RABBIT_CHAR : FOX_CHAR) : M.grass[i] ? GRASS_CHAR : " ";
      if (ch === " ") { x++; continue; }
      let end = x + 1, text = ch;
      while (end < WIDE) {
        const j = y * WIDE + end, b = M.at[j];
        const next = b ? (b.kind === "r" ? RABBIT_CHAR : FOX_CHAR) : M.grass[j] ? GRASS_CHAR : " ";
        if (next !== ch) break;
        text += next;
        end++;
      }
      screen.put(x, FIELD_TOP + y, text, ch === GRASS_CHAR ? GRASS : ch === RABBIT_CHAR ? RABBIT : FOX);
      x = end;
    }
  }

  const n = count(M);
  // The message row. When the rabbits or the foxes have died out it says
  // so, and a click on it brings some back.
  let says = SAYS.hint, press = null, dim = true;
  if (view.paused) says = SAYS.paused;
  else if (now < view.sureUntil) { says = SAYS.sure; dim = false; }
  else if (now < view.noteUntil) says = view.note;
  else if (n.rabbits === 0 && n.foxes === 0) { says = SAYS.nobody; press = "rabbits"; dim = false; }
  else if (n.rabbits === 0) { says = SAYS.noRabbits; press = "rabbits"; dim = false; }
  else if (n.foxes === 0) { says = SAYS.noFoxes; press = "foxes"; dim = false; }
  screen.put(0, ROW_SAYS, says, dim);
  if (press) screen.area(press, 0, ROW_SAYS, WIDE);

  meterRow(ROW_GRASS, "grass", n.grass, (n.grass * 100) / CELLS, M.history.grass, 8, GRASS);
  meterRow(ROW_RABBITS, "rabbits", n.rabbits, (n.rabbits * 100) / RABBITS_FULL_METER, M.history.rabbits, 8, RABBIT);
  meterRow(ROW_FOXES, "foxes", n.foxes, (n.foxes * 100) / FOXES_FULL_METER, M.history.foxes, 8, FOX);

  BUTTONS.forEach((b, k) => {
    if (view.showFocus && view.focus === k) screen.put(b.col - 1, ROW_BUTTONS, ">");
    screen.button(b.name, b.col, ROW_BUTTONS, b.text, !(b.name === "reset" && now < view.sureUntil));
  });
  screen.put(SPEED_COL, ROW_BUTTONS, String(view.speed + 1));
  screen.flush();
}

export const grassRabbitsFoxes = {
  id: "grass-rabbits-foxes",
  title: "Grass, Rabbits, Foxes",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    const saved = load(SAVE, null);
    M = unpack(saved);
    if (M) {
      // A speed that is not a number at all becomes the usual one.
      const speed = Math.floor(Number(saved.speed));
      if (Number.isFinite(speed)) view.speed = Math.max(0, Math.min(SPEEDS.length - 1, speed));
    } else M = newMeadow(rng);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name) act(name, at);
      draw(at);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (M && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the meadow freezes as it is.
  pause() {
    if (!screen || view.paused) return;
    if (timer) { clearInterval(timer); timer = null; }
    view.paused = true;
    keep();
    draw(Date.now());
  },

  // You are back: it carries on from where it froze.
  resume() {
    if (!screen || !view.paused) return;
    const now = Date.now();
    view.paused = false;
    view.lastTick = now;
    view.lastSave = now;
    view.owed = 0;
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // R adds rabbits and F adds foxes. Up and down (or 1 to 5) change the
  // speed. N, pressed twice, starts a new meadow. With the arrows and Space
  // alone: left and right pick a button and Space presses it.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "r") act("rabbits", now);
    else if (name === "f") act("foxes", now);
    else if (name === "up") act("faster", now);
    else if (name === "down") act("slower", now);
    else if (name === "n") act("reset", now);
    else if (name >= "1" && name <= String(SPEEDS.length)) { view.speed = Number(name) - 1; view.sureUntil = 0; keep(); }
    else if (name === "left" || name === "right") {
      if (view.showFocus) view.focus = (view.focus + (name === "left" ? BUTTONS.length - 1 : 1)) % BUTTONS.length;
      view.showFocus = true;
    } else if (name === "space" || name === "enter") {
      view.showFocus = true;
      act(BUTTONS[view.focus].name, now);
    }
    draw(now);
  },

  // Used by the checks to look inside. "M" is the meadow itself.
  peek: () => ({ M, view, screen, tick, timer, speeds: SPEEDS }),
};
