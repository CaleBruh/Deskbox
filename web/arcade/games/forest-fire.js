// Forest Fire: a sandbox made of text.
//
// A field of bare ground. Trees sprout on it by themselves and grow from a
// sapling into a full tree. Now and then lightning strikes. A tree that is
// struck burns, and a burning tree sets its neighbours alight. A full tree
// catches more easily than a sapling. A fire burns for a few steps and
// leaves ash, and the ash slowly turns back into bare ground where trees
// can sprout again. The wind leans the fire one way.
//
// Nobody wins or loses. You change how fast trees grow and how often
// lightning strikes, turn the wind, and strike a tree yourself with a click.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "forestFireField_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 20, CELLS = WIDE * HIGH;

// What a cell can be. A burning cell counts up, one number each step:
// FIRE, FIRE + 1, FIRE + 2, and then it is ASH.
const BARE = 0, SAPLING = 1, TREE = 2, FIRE = 3;
const BURN_STEPS = 3;                    // how many steps a tree burns for
const ASH = FIRE + BURN_STEPS;

const STEPS_A_SECOND = 10;

// The two things you can turn up and down. Each number is a chance for one
// step: that a bare cell sprouts, and that lightning strikes somewhere.
const GROWTH = [0.002, 0.004, 0.008, 0.016, 0.032];
const LIGHTNING = [0, 0.005, 0.015, 0.05, 0.12, 0.3];    // the first one is "off"
const GROWTH_AT_FIRST = 2, LIGHTNING_AT_FIRST = 3;

const SAPLING_GROWS = 0.008;             // the chance each step that a sapling becomes a full tree
const ASH_CLEARS = 0.06;                 // the chance each step that ash becomes bare ground
// The chance each step that a burning neighbour sets a cell alight.
const CATCH_TREE = 0.14, CATCH_SAPLING = 0.03;
// The wind changes that chance: more if the fire is blown toward the cell,
// less if it has to creep against the wind.
const DOWNWIND = 2.2, UPWIND = 0.35;
const MOST = 99999;                      // the biggest fire is not counted past this

// Where the wind blows to. dx and dy are the way it pushes the fire.
const WINDS = [
  { name: "calm", dx: 0, dy: 0 },
  { name: "to the north ^", dx: 0, dy: -1 },
  { name: "to the east >", dx: 1, dy: 0 },
  { name: "to the south v", dx: 0, dy: 1 },
  { name: "to the west <", dx: -1, dy: 0 },
];

const isBurning = (s) => s >= FIRE && s < ASH;

// An empty field with the settings it starts with. "cells" is the field,
// row after row. "spare" is a second field the same size, used as scrap
// paper by step.
//
// Each fire is counted by itself. A fire has a number: the number of the
// cell where it started, plus one. "owner" says which fire each burning
// cell belongs to, "size" is how many cells each fire has burnt so far,
// and "alive" is how many of its cells are burning now. When none are,
// that fire is over, and the next fire to start in the same cell counts
// from nothing. "biggest" is the most cells any one fire ever burnt.
function blankField() {
  return {
    cells: new Uint8Array(CELLS), spare: new Uint8Array(CELLS),
    growth: GROWTH_AT_FIRST, lightning: LIGHTNING_AT_FIRST, wind: 0,
    owner: new Uint16Array(CELLS), size: new Uint32Array(CELLS + 1), alive: new Uint16Array(CELLS + 1),
    biggest: 0,
  };
}

// Cell i has just caught fire, as part of the fire with this number.
function light(S, i, fire) {
  S.owner[i] = fire;
  S.alive[fire]++;
  S.size[fire]++;
  if (S.size[fire] > S.biggest) S.biggest = Math.min(MOST, S.size[fire]);
}

// A new fire starts in cell i.
function newFire(S, i) {
  const fire = i + 1;
  if (S.alive[fire] === 0) S.size[fire] = 0;     // the last fire from this cell is long over
  light(S, i, fire);
}

// A field with a young forest already on it.
function randomField(rng) {
  const S = blankField();
  for (let i = 0; i < CELLS; i++) {
    const roll = rng.next();
    S.cells[i] = roll < 0.55 ? TREE : roll < 0.7 ? SAPLING : BARE;
  }
  return S;
}

// The chance that a cell catches from one burning neighbour in one step.
// dx and dy say which way the fire has to travel to reach the cell.
function catchChance(state, dx, dy, wind) {
  const base = state === TREE ? CATCH_TREE : state === SAPLING ? CATCH_SAPLING : 0;
  const w = WINDS[wind] || WINDS[0];
  const along = dx * w.dx + dy * w.dy;
  return Math.min(1, base * (along > 0 ? DOWNWIND : along < 0 ? UPWIND : 1));
}

// Lightning (or a click) at one cell. Only a sapling or a tree can be set
// alight: bare ground, ash and a cell already burning are left alone.
// Gives true if a fire started.
function strike(S, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= WIDE || y < 0 || y >= HIGH) return false;
  const i = y * WIDE + x, s = S.cells[i];
  if (s !== SAPLING && s !== TREE) return false;
  S.cells[i] = FIRE;
  newFire(S, i);
  return true;
}

// One step for the whole field. Every cell looks at the field as it was
// before the step, so the order the cells are visited in does not matter.
// Lightning picks its cell first, and only lights it if a sapling or a
// tree stood there before the step.
// Gives { lit, burning, struck }: how many cells caught from a neighbour,
// how many are burning now, and which cell lightning set alight (-1 if none).
function step(S, rng) {
  const from = S.cells, to = S.spare;
  const grow = GROWTH[S.growth];
  const bolt = rng.next() < LIGHTNING[S.lightning] ? rng.int(CELLS) : -1;
  let lit = 0, burning = 0, struck = -1;
  for (let y = 0, i = 0; y < HIGH; y++) {
    for (let x = 0; x < WIDE; x++, i++) {
      const s = from[i];
      let next = s;
      if (s === BARE) {
        if (rng.next() < grow) next = SAPLING;
      } else if (s === ASH) {
        if (rng.next() < ASH_CLEARS) next = BARE;
      } else if (s >= FIRE) {
        next = s + 1;                    // burning on; the last step leaves ash
        if (next === ASH && S.alive[S.owner[i]] > 0) S.alive[S.owner[i]]--;   // one cell fewer of its fire is burning
      } else if (i === bolt) {
        next = FIRE;                     // a sapling or a tree, struck by lightning
        struck = i;
      } else {
        // A sapling or a tree. "safe" is the chance that none of its
        // burning neighbours sets it alight this step. If one does, the
        // cell joins that neighbour's fire.
        let safe = 1, fire = -1;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= HIGH) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox;
            if ((!ox && !oy) || nx < 0 || nx >= WIDE) continue;
            if (!isBurning(from[ny * WIDE + nx])) continue;
            safe *= 1 - catchChance(s, -ox, -oy, S.wind);
            if (fire < 0) fire = S.owner[ny * WIDE + nx];
          }
        }
        if (safe < 1 && rng.next() >= safe) { next = FIRE; lit++; light(S, i, fire); }
        else if (s === SAPLING && rng.next() < SAPLING_GROWS) next = TREE;
      }
      if (isBurning(next)) burning++;
      to[i] = next;
    }
  }
  S.cells = to;
  S.spare = from;
  if (struck >= 0) newFire(S, struck);
  return { lit, burning, struck };
}

// How many cells there are of each kind.
function counts(S) {
  const n = { bare: 0, saplings: 0, trees: 0, burning: 0, ash: 0 };
  for (let i = 0; i < CELLS; i++) {
    const s = S.cells[i];
    if (s === BARE) n.bare++;
    else if (s === SAPLING) n.saplings++;
    else if (s === TREE) n.trees++;
    else if (s === ASH) n.ash++;
    else n.burning++;
  }
  return n;
}

// "plant": every cell that is not burning becomes a full tree.
function plant(S) {
  for (let i = 0; i < CELLS; i++) if (!isBurning(S.cells[i])) S.cells[i] = TREE;
}

// "clear": nothing but bare ground, no fires, and the biggest fire is
// counted from nothing again.
function clearField(S) {
  S.cells.fill(BARE);
  S.owner.fill(0); S.size.fill(0); S.alive.fill(0);
  S.biggest = 0;
}

// The fires burning now, as a list of { fire, size, burning }.
function fires(S) {
  const list = [];
  for (let fire = 0; fire <= CELLS; fire++) if (S.alive[fire] > 0) list.push({ fire, size: S.size[fire], burning: S.alive[fire] });
  return list;
}

// A tree picked by chance, as [x, y], or null if there is none.
function anyTree(S, rng) {
  const found = [];
  for (let i = 0; i < CELLS; i++) if (S.cells[i] === TREE || S.cells[i] === SAPLING) found.push(i);
  if (!found.length) return null;
  const i = rng.pick(found);
  return [i % WIDE, Math.floor(i / WIDE)];
}

// Saving: each row of the field as text, one letter for each cell.
const LETTERS = ".sT123a";               // bare, sapling, tree, three steps of fire, ash
function pack(S) {
  const rows = [];
  for (let y = 0; y < HIGH; y++) {
    let text = "";
    for (let x = 0; x < WIDE; x++) text += LETTERS[S.cells[y * WIDE + x]];
    rows.push(text);
  }
  // For the fires burning now: which fire each burning cell belongs to,
  // and how many cells each fire has burnt so far.
  const owners = [], sizes = [];
  for (let i = 0; i < CELLS; i++) if (isBurning(S.cells[i])) owners.push([i, S.owner[i]]);
  fires(S).forEach((f) => sizes.push([f.fire, f.size]));
  return { v: 1, rows, growth: S.growth, lightning: S.lightning, wind: S.wind, biggest: S.biggest, owners, sizes };
}

// Read a save back, trusting nothing in it. A field that is the wrong
// shape gives null. A setting or a count that makes no sense gets the
// value it has at first.
function unpack(saved) {
  if (!saved || typeof saved !== "object") return null;
  const rows = saved.rows;
  if (!Array.isArray(rows) || rows.length !== HIGH || !rows.every((r) => typeof r === "string" && r.length === WIDE)) return null;
  const S = blankField();
  for (let y = 0; y < HIGH; y++) {
    for (let x = 0; x < WIDE; x++) {
      const s = LETTERS.indexOf(rows[y][x]);
      S.cells[y * WIDE + x] = s < 0 ? BARE : s;
    }
  }
  const whole = (v, lo, hi, or) => (Number.isInteger(v) && v >= lo && v <= hi ? v : or);
  S.growth = whole(saved.growth, 0, GROWTH.length - 1, GROWTH_AT_FIRST);
  S.lightning = whole(saved.lightning, 0, LIGHTNING.length - 1, LIGHTNING_AT_FIRST);
  S.wind = whole(saved.wind, 0, WINDS.length - 1, 0);
  S.biggest = whole(saved.biggest, 0, MOST, 0);
  // The fires. A burning cell with no fire that makes sense starts a fire
  // of its own, and no fire is smaller than the cells it has burning.
  const pairs = (list) => (Array.isArray(list) ? list.filter((p) => Array.isArray(p) && p.length === 2) : []);
  pairs(saved.owners).forEach((p) => { if (whole(p[0], 0, CELLS - 1, -1) >= 0 && whole(p[1], 1, CELLS, 0) > 0) S.owner[p[0]] = p[1]; });
  for (let i = 0; i < CELLS; i++) {
    if (!isBurning(S.cells[i])) { S.owner[i] = 0; continue; }
    if (!S.owner[i]) S.owner[i] = i + 1;
    S.alive[S.owner[i]]++;
  }
  pairs(saved.sizes).forEach((p) => { if (whole(p[0], 1, CELLS, 0) > 0 && S.alive[p[0]] > 0) S.size[p[0]] = whole(p[1], 1, MOST, 0); });
  for (let fire = 1; fire <= CELLS; fire++) if (S.size[fire] < S.alive[fire]) S.size[fire] = S.alive[fire];
  return S;
}

export const rules = {
  WIDE, HIGH, CELLS, BARE, SAPLING, TREE, FIRE, BURN_STEPS, ASH, STEPS_A_SECOND, GROWTH, LIGHTNING, GROWTH_AT_FIRST, LIGHTNING_AT_FIRST,
  SAPLING_GROWS, ASH_CLEARS, CATCH_TREE, CATCH_SAPLING, DOWNWIND, UPWIND, MOST, WINDS, LETTERS,
  isBurning, blankField, randomField, catchChance, light, newFire, strike, step, counts, plant, clearField, fires, anyTree, pack, unpack,
};

// ---------------------------------------------------------------- drawing
const ROWS = 26;
const ROW_FACTS = 1, ROW_SETTINGS = 2, FIELD_TOP = 3;    // rows 3 to 22 are the field
const ROW_SAYS = FIELD_TOP + HIGH, ROW_RATES = ROW_SAYS + 1, ROW_BUTTONS = ROW_SAYS + 2;
const TICK_MS = 33, STEP_MS = 1000 / STEPS_A_SECOND, SAYS_MS = 3000, SAVE_EVERY_MS = 10000;

// What each kind of cell looks like: a character and a colour. Bare ground
// is left blank. The shapes differ as well as the colours.
const LOOKS = [
  null,
  { ch: ",", colour: "#a9e08c" },        // sapling: light green
  { ch: "^", colour: "#3fbf5f" },        // tree: green
  { ch: "w", colour: "#ffb03d" },        // just caught: orange
  { ch: "W", colour: "#ff7a2e" },        // burning hard: deeper orange
  { ch: "*", colour: "#ff4d4d" },        // dying down: red
  { ch: ":", colour: "#8d8d8d" },        // ash: grey
];

let screen = null, timer = null, rng = null;
let S = null;
let view = null;

function freshView(now) {
  // "steps" counts the steps done since the game was opened, for the checks.
  return { lastTick: now, owed: 0, lastSave: now, paused: false, says: "", saysUntil: 0, down: {}, steps: 0 };
}

function keep() {
  save(SAVE, pack(S));
}

function say(text, now) {
  view.says = text;
  view.saysUntil = now + SAYS_MS;
}

// Everything the keys and the buttons can do.
function act(name, now, x, y) {
  if (!S || view.paused) return;
  if (name === "grow-less" || name === "grow-more") {
    const to = S.growth + (name === "grow-more" ? 1 : -1);
    if (to < 0) say("trees cannot grow any slower", now);
    else if (to >= GROWTH.length) say("trees cannot grow any faster", now);
    else { S.growth = to; say("growth " + (to + 1) + " of " + GROWTH.length, now); }
  } else if (name === "bolt-less" || name === "bolt-more") {
    const to = S.lightning + (name === "bolt-more" ? 1 : -1);
    if (to < 0) say("lightning is off already", now);
    else if (to >= LIGHTNING.length) say("the storm cannot get any worse", now);
    else { S.lightning = to; say(to ? "lightning " + to + " of " + (LIGHTNING.length - 1) : "lightning off: only you can start a fire", now); }
  } else if (name === "wind") {
    S.wind = (S.wind + 1) % WINDS.length;
    say(S.wind ? "the wind blows " + WINDS[S.wind].name.slice(0, -2) : "the wind has dropped", now);
  } else if (name === "plant") {
    plant(S);
    say("planted: a full forest", now);
  } else if (name === "clear") {
    clearField(S);
    say("cleared. trees will sprout by themselves", now);
  } else if (name === "strike") {
    const at = anyTree(S, rng);
    if (at) { strike(S, at[0], at[1]); say("lightning!", now); }
    else say("there is nothing to burn yet", now);
  } else if (name === "field") {
    if (strike(S, x, y)) say("lightning!", now);
    else say("nothing there to burn: click a tree", now);
  } else return;
  keep();
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  // Never try to catch up more than a tenth of a second after a stall.
  view.owed += Math.min(100, Math.max(0, now - view.lastTick));
  view.lastTick = now;
  let done = 0;
  while (view.owed >= STEP_MS && done < 2) { view.owed -= STEP_MS; done++; step(S, rng); }
  if (done) {
    view.steps += done;
    if (now - view.lastSave >= SAVE_EVERY_MS) { keep(); view.lastSave = now; }
    draw(now);
  }
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const n = counts(S);
  screen.line(0, "FOREST FIRE", "trees " + (n.trees + n.saplings) + "   burning " + n.burning);
  screen.line(ROW_FACTS, "biggest fire " + S.biggest, "wind " + WINDS[S.wind].name);
  screen.line(ROW_SETTINGS, "growth " + (S.growth + 1) + " of " + GROWTH.length,
    S.lightning ? "lightning " + S.lightning + " of " + (LIGHTNING.length - 1) : "lightning off", true);

  // The field. Cells next to each other that are the same are written in
  // one go, so a row is only a few pieces of text.
  for (let y = 0; y < HIGH; y++) {
    let x = 0;
    while (x < WIDE) {
      const s = S.cells[y * WIDE + x];
      let end = x + 1;
      while (end < WIDE && S.cells[y * WIDE + end] === s) end++;
      if (LOOKS[s]) screen.put(x, FIELD_TOP + y, LOOKS[s].ch.repeat(end - x), LOOKS[s].colour);
      x = end;
    }
  }
  screen.area("field", 0, FIELD_TOP, WIDE, HIGH);

  const says = view.paused ? "waiting for you to come back to the desktop"
    : now < view.saysUntil ? view.says : "click a tree to strike it. Space strikes one too";
  screen.put(0, ROW_SAYS, says, true);

  screen.put(0, ROW_RATES, "growth", true);
  screen.button("grow-less", 8, ROW_RATES, "less");
  screen.button("grow-more", 14, ROW_RATES, "more");
  screen.put(25, ROW_RATES, "lightning", true);
  screen.button("bolt-less", 36, ROW_RATES, "less");
  screen.button("bolt-more", 42, ROW_RATES, "more");

  screen.button("strike", 0, ROW_BUTTONS, "strike");
  screen.button("wind", 8, ROW_BUTTONS, "wind");
  screen.button("plant", 14, ROW_BUTTONS, "plant");
  screen.button("clear", 21, ROW_BUTTONS, "clear");
  screen.flush();
}

// Which key does what. Up and down: growth. Left and right: lightning.
const KEYS = {
  up: "grow-more", down: "grow-less", right: "bolt-more", left: "bolt-less",
  space: "strike", w: "wind", p: "plant", c: "clear",
};

export const forestFire = {
  id: "forest-fire",
  title: "Forest Fire",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    S = unpack(load(SAVE, null));
    if (!S) {
      // The first visit: a young forest, with one tree already alight.
      S = randomField(rng);
      const at = anyTree(S, rng);
      if (at) strike(S, at[0], at[1]);
    }
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "field") act("field", at, col, row - FIELD_TOP);
      else if (name) act(name, at);
      draw(at);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the field freezes as it is.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.paused = true;
    view.down = {};
    keep();
    draw(Date.now());
  },

  // You are back: it carries on from where it froze.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    view.lastTick = now;
    view.owed = 0;
    view.lastSave = now;
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // Up and down: trees grow faster or slower. Right and left: more or less
  // lightning. Space: lightning strikes a tree somewhere. W turns the wind,
  // P plants a full forest and C clears the field. A key that is held down
  // counts once.
  key(name) {
    if (!screen || view.paused || !KEYS[name] || view.down[name]) return;
    view.down[name] = true;
    const now = Date.now();
    act(KEYS[name], now);
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.down[name];
  },

  // Used by the checks to look inside.
  peek: () => ({ S, view, screen, tick, timer }),
};
