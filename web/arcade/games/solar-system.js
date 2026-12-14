// Solar System: a sandbox made of text.
//
// A sun sits in the middle and planets circle it, each on its own orbit.
// A planet close to the sun goes round quickly and one far out takes much
// longer, as real planets do. A planet can have moons, which circle the
// planet while the planet circles the sun.
//
// Nobody wins or loses. You add planets and moons, take them away, and
// speed time up, slow it down or stop it.
//
// A character on screen is about twice as tall as it is wide. So that an
// orbit looks like a circle and not a squashed egg, every orbit is drawn
// twice as many columns wide as it is rows high.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "solarSystemState_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 21;              // the box the system is drawn in
const CX = 25, CY = 10;                  // where the sun is
const ASPECT = 2;                        // a row is as tall as two columns are wide

// How far each orbit is from the sun, measured in rows. There is one
// planet at most on each orbit.
const ORBITS = [2, 3.3, 4.6, 5.9, 7.2, 8.5];
const YEAR_ONE = 80;                     // days in a year on the first orbit
// A moon's orbit round its planet, in rows, and how many days one trip takes.
const MOON_ORBITS = [0.75, 1.25], MOON_YEARS = [16, 36];
const MOST_PLANETS = ORBITS.length, MOST_MOONS = MOON_ORBITS.length;   // moons for each planet
const SPEEDS = [1, 2, 5, 10, 20, 40];    // days in one second
const SPEED_AT_FIRST = 3;
const DAY_LIMIT = 1e12;                  // a saved day count past this is not believed

// The planets there can be: a made-up name, the character it is drawn
// with, and its colour. A new planet takes the first one not in use.
const WORLDS = [
  { name: "Brask", glyph: "o", colour: "#62cbfb" },
  { name: "Ollumi", glyph: "O", colour: "#ff9a4d" },
  { name: "Tessiv", glyph: "0", colour: "#9be27a" },
  { name: "Quindle", glyph: "Q", colour: "#d58cff" },
  { name: "Yuvari", glyph: "e", colour: "#ff6470" },
  { name: "Ebbet", glyph: "a", colour: "#45d9c8" },
  { name: "Halcyr", glyph: "8", colour: "#e8c890" },
  { name: "Norrow", glyph: "c", colour: "#8f9bff" },
];
const MOON_MARKS = ["I", "II"];

// The part of a number after the point: 3.25 gives 0.25.
const frac = (v) => v - Math.floor(v);

// How many days a planet on an orbit takes to go round once. The further
// out, the longer: the real rule is "distance, cubed, then square-rooted".
// It is rounded to a whole number of days.
function yearOf(orbit) {
  return Math.round(YEAR_ONE * Math.pow(ORBITS[orbit] / ORBITS[0], 1.5));
}

// Where a planet is on a given day, in columns and rows (not rounded).
// "phase" is how far round it was on day 0, from 0 up to 1.
function planetPlace(planet, day) {
  const angle = 2 * Math.PI * frac(planet.phase + day / yearOf(planet.orbit));
  const r = ORBITS[planet.orbit];
  return { x: CX + ASPECT * r * Math.cos(angle), y: CY - r * Math.sin(angle) };
}

// Where a moon is: a small circle round wherever its planet is.
function moonPlace(planet, moon, day) {
  const middle = planetPlace(planet, day);
  const angle = 2 * Math.PI * frac(moon.phase + day / MOON_YEARS[moon.slot]);
  const r = MOON_ORBITS[moon.slot];
  return { x: middle.x + ASPECT * r * Math.cos(angle), y: middle.y - r * Math.sin(angle) };
}

// The character cell a place falls in.
const cellOf = (place) => ({ col: Math.round(place.x), row: Math.round(place.y) });

// The dots that mark an orbit: cells spaced evenly round it.
function trail(orbit) {
  const r = ORBITS[orbit], dots = Math.round(r * 5), cells = [], seen = {};
  for (let i = 0; i < dots; i++) {
    const angle = (2 * Math.PI * i) / dots;
    const col = Math.round(CX + ASPECT * r * Math.cos(angle)), row = Math.round(CY - r * Math.sin(angle));
    if (!seen[col + "," + row]) { seen[col + "," + row] = true; cells.push({ col, row }); }
  }
  return cells;
}

// A system with nothing circling the sun. "chosen" counts along the list
// that bodies() gives.
function emptySystem() {
  return { day: 0, speed: SPEED_AT_FIRST, held: false, chosen: 0, planets: [] };
}

// Every planet and moon in order: each planet from the sun outward, with
// its moons straight after it. p is which planet; m is which of its moons,
// or -1 for the planet itself.
function bodies(S) {
  const list = [];
  S.planets.forEach((planet, p) => {
    list.push({ p, m: -1 });
    planet.moons.forEach((moon, m) => list.push({ p, m }));
  });
  return list;
}

// The chosen body as { p, m, planet, moon }, or null if there is nothing.
function chosenBody(S) {
  const at = bodies(S)[S.chosen];
  if (!at) return null;
  const planet = S.planets[at.p];
  return { p: at.p, m: at.m, planet, moon: at.m < 0 ? null : planet.moons[at.m] };
}

// Make a planet (or one of its moons) the chosen one.
function chooseBody(S, planet, moon) {
  const p = S.planets.indexOf(planet), m = moon ? planet.moons.indexOf(moon) : -1;
  const at = bodies(S).findIndex((b) => b.p === p && b.m === m);
  S.chosen = Math.max(0, at);
}

// Step the choice on (by 1) or back (by -1), going round at the ends.
function chooseNext(S, by) {
  const n = bodies(S).length;
  if (!n) { S.chosen = 0; return; }
  S.chosen = (((S.chosen + by) % n) + n) % n;
}

function bodyName(S, body) {
  const name = WORLDS[body.planet.world].name;
  return body.moon ? name + " " + MOON_MARKS[body.m] : name;
}

// Add a planet on the nearest orbit to the sun that is free. It starts at
// a place on its orbit picked by chance, and becomes the chosen one.
// Gives the planet, or null if every orbit is taken.
function addPlanet(S, rng) {
  if (S.planets.length >= MOST_PLANETS) return null;
  let orbit = 0, world = 0;
  while (S.planets.some((p) => p.orbit === orbit)) orbit++;
  while (S.planets.some((p) => p.world === world)) world++;
  // Take away where it would be today, so that it starts at the chance place.
  const planet = { world, orbit, phase: frac(rng.next() - S.day / yearOf(orbit)), moons: [] };
  S.planets.push(planet);
  S.planets.sort((a, b) => a.orbit - b.orbit);
  chooseBody(S, planet, null);
  return planet;
}

// Add a moon to the chosen planet (or to the planet of the chosen moon).
// Gives the moon, or null if there is no planet or it has its two moons.
function addMoon(S, rng) {
  const body = chosenBody(S);
  if (!body || body.planet.moons.length >= MOST_MOONS) return null;
  let slot = 0;
  while (body.planet.moons.some((m) => m.slot === slot)) slot++;
  const moon = { slot, phase: frac(rng.next() - S.day / MOON_YEARS[slot]) };
  body.planet.moons.push(moon);
  body.planet.moons.sort((a, b) => a.slot - b.slot);
  chooseBody(S, body.planet, body.moon);      // the choice stays on what it was on
  return moon;
}

// Take away the chosen body. A planet takes its moons with it. Gives the
// name of what went, or null if there was nothing.
function removeChosen(S) {
  const body = chosenBody(S);
  if (!body) return null;
  const name = bodyName(S, body);
  if (body.moon) {
    body.planet.moons.splice(body.m, 1);
    chooseBody(S, body.planet, null);
  } else {
    S.planets.splice(body.p, 1);
    const next = S.planets[Math.min(body.p, S.planets.length - 1)];
    if (next) chooseBody(S, next, null); else S.chosen = 0;
  }
  return name;
}

function moonCount(S) {
  let n = 0;
  S.planets.forEach((p) => { n += p.moons.length; });
  return n;
}

// The system the game shows on the first visit.
function newSystem(rng) {
  const S = emptySystem();
  for (let i = 0; i < 4; i++) addPlanet(S, rng);
  chooseBody(S, S.planets[2], null);
  addMoon(S, rng);
  chooseBody(S, S.planets[3], null);
  addMoon(S, rng);
  addMoon(S, rng);
  chooseBody(S, S.planets[0], null);
  return S;
}

// Time moves on by some days.
function advance(S, days) {
  S.day += days;
}

// Some seconds pass. Nothing moves while time is stopped.
function step(S, seconds) {
  if (!S.held) advance(S, seconds * SPEEDS[S.speed]);
}

// Every planet and moon with the cell it is in today, in the same order
// as bodies().
function placed(S) {
  return bodies(S).map((b) => {
    const planet = S.planets[b.p], moon = b.m < 0 ? null : planet.moons[b.m];
    const cell = cellOf(moon ? moonPlace(planet, moon, S.day) : planetPlace(planet, S.day));
    return { p: b.p, m: b.m, planet, moon, col: cell.col, row: cell.row };
  });
}

// Which body is nearest a cell that was clicked. Gives its place in the
// list, or -1 if nothing is within two columns and one row of the click.
function bodyNear(S, col, row) {
  let best = -1, bestFar = 99;
  placed(S).forEach((b, i) => {
    const dx = Math.abs(b.col - col), dy = Math.abs(b.row - row);
    if (dx > 2 || dy > 1) return;
    const far = dx + ASPECT * dy;
    if (far < bestFar) { bestFar = far; best = i; }
  });
  return best;
}

// What gets written to the save.
function toSave(S) {
  return {
    v: 1, day: S.day, speed: S.speed, held: S.held, chosen: S.chosen,
    planets: S.planets.map((p) => ({ world: p.world, orbit: p.orbit, phase: p.phase, moons: p.moons.map((m) => ({ slot: m.slot, phase: m.phase })) })),
  };
}

// Read a save back, trusting nothing in it. Something that is not a
// system at all gives null. A planet or a moon that makes no sense, or
// that would share an orbit or a name with another, is left out.
function tidy(saved) {
  if (!saved || typeof saved !== "object" || !Array.isArray(saved.planets)) return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const part = (v) => (Number.isFinite(v) ? frac(v) : 0);
  const S = emptySystem();
  if (Number.isFinite(saved.day) && saved.day >= 0 && saved.day < DAY_LIMIT) S.day = saved.day;
  if (whole(saved.speed, 0, SPEEDS.length - 1)) S.speed = saved.speed;
  S.held = saved.held === true;
  saved.planets.forEach((p) => {
    if (!p || typeof p !== "object" || !whole(p.orbit, 0, ORBITS.length - 1) || !whole(p.world, 0, WORLDS.length - 1)) return;
    if (S.planets.some((q) => q.orbit === p.orbit || q.world === p.world)) return;
    const planet = { world: p.world, orbit: p.orbit, phase: part(p.phase), moons: [] };
    (Array.isArray(p.moons) ? p.moons : []).forEach((m) => {
      if (!m || typeof m !== "object" || !whole(m.slot, 0, MOST_MOONS - 1) || planet.moons.some((q) => q.slot === m.slot)) return;
      planet.moons.push({ slot: m.slot, phase: part(m.phase) });
    });
    planet.moons.sort((a, b) => a.slot - b.slot);
    S.planets.push(planet);
  });
  S.planets.sort((a, b) => a.orbit - b.orbit);
  if (whole(saved.chosen, 0, bodies(S).length - 1)) S.chosen = saved.chosen;
  return S;
}

export const rules = {
  WIDE, HIGH, CX, CY, ASPECT, ORBITS, YEAR_ONE, MOON_ORBITS, MOON_YEARS, MOST_PLANETS, MOST_MOONS, SPEEDS, SPEED_AT_FIRST, DAY_LIMIT, WORLDS, MOON_MARKS,
  frac, yearOf, planetPlace, moonPlace, cellOf, trail, emptySystem, bodies, chosenBody, chooseBody, chooseNext, bodyName,
  addPlanet, addMoon, removeChosen, moonCount, newSystem, advance, step, placed, bodyNear, toSave, tidy,
};

// ---------------------------------------------------------------- drawing
const ROWS = 26;
const ROW_CHOSEN = 1, ROW_FACTS = 2, BOX_TOP = 3;        // rows 3 to 23 are the box
const ROW_SAYS = BOX_TOP + HIGH, ROW_BUTTONS = ROW_SAYS + 1;
const TICK_MS = 33, SAYS_MS = 3000, SAVE_EVERY_MS = 10000;
const SUN = "#ffd84d", MOON = "#c9d1dc";
// The dots of each orbit never change, so they are worked out once.
const TRAILS = ORBITS.map((r, orbit) => trail(orbit));

let screen = null, timer = null, rng = null;
let S = null;
let view = null;

function freshView(now) {
  return { lastTick: now, lastSave: now, paused: false, says: "", saysUntil: 0, down: {} };
}

function keep() {
  save(SAVE, toSave(S));
}

function say(text, now) {
  view.says = text;
  view.saysUntil = now + SAYS_MS;
}

// The timer runs only while there is something to move: not while you are
// away from the desktop, and not while time is stopped.
function setTimer() {
  const wanted = !!screen && !view.paused && !S.held;
  if (wanted && !timer) {
    view.lastTick = Date.now();
    timer = setInterval(tick, TICK_MS);
  } else if (!wanted && timer) {
    clearInterval(timer);
    timer = null;
  }
}

const days = (n) => (n === 1 ? "1 day" : n + " days");

// Everything the keys and the buttons can do.
function act(name, now) {
  if (!S || view.paused) return;
  if (name === "planet") {
    const planet = addPlanet(S, rng);
    if (planet) say(WORLDS[planet.world].name + " joins: " + yearOf(planet.orbit) + " days to its year", now);
    else say("all " + MOST_PLANETS + " orbits are taken", now);
  } else if (name === "moon") {
    const body = chosenBody(S);
    if (!body) say("add a planet first", now);
    else if (addMoon(S, rng)) say(WORLDS[body.planet.world].name + " has a new moon", now);
    else say(WORLDS[body.planet.world].name + " has its " + MOST_MOONS + " moons already", now);
  } else if (name === "remove") {
    const gone = removeChosen(S);
    say(gone ? gone + " is gone" : "there is nothing to remove", now);
  } else if (name === "previous" || name === "next") {
    chooseNext(S, name === "next" ? 1 : -1);
  } else if (name === "faster" || name === "slower") {
    const to = S.speed + (name === "faster" ? 1 : -1);
    if (to < 0) say("time cannot go any slower", now);
    else if (to >= SPEEDS.length) say("time cannot go any faster", now);
    else { S.speed = to; say(days(SPEEDS[to]) + " a second", now); }
  } else if (name === "hold") {
    S.held = !S.held;
    view.saysUntil = 0;
    setTimer();
  } else return;
  keep();
}

function tick() {
  if (!screen || view.paused || S.held) return;
  const now = Date.now();
  // Never count more than a tenth of a second for one tick, so a slow
  // moment does not become a jump.
  step(S, Math.min(100, Math.max(0, now - view.lastTick)) / 1000);
  view.lastTick = now;
  if (now - view.lastSave >= SAVE_EVERY_MS) { keep(); view.lastSave = now; }
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "SOLAR SYSTEM", "day " + Math.floor(S.day));

  // The chosen planet or moon: its name and how long it takes to go round.
  const body = chosenBody(S);
  if (!body) {
    screen.put(0, ROW_CHOSEN, "no planets: press A to add one", true);
  } else {
    const world = WORLDS[body.planet.world];
    if (body.moon) {
      screen.put(0, ROW_CHOSEN, "* " + bodyName(S, body), MOON);
      screen.line(ROW_CHOSEN, "", "goes round " + world.name + " in " + MOON_YEARS[body.moon.slot] + " days");
    } else {
      screen.put(0, ROW_CHOSEN, world.glyph + " " + world.name, world.colour);
      screen.line(ROW_CHOSEN, "", "its year is " + yearOf(body.planet.orbit) + " days");
    }
  }
  const moons = moonCount(S);
  screen.line(ROW_FACTS, S.planets.length + " of " + MOST_PLANETS + " planets, " + (moons === 1 ? "1 moon" : moons + " moons"),
    S.held ? "time is stopped" : days(SPEEDS[S.speed]) + " a second", true);

  // The box: the dotted orbits first, then the sun, then the marks round
  // the chosen one, then the moons, and the planets on top.
  S.planets.forEach((planet) => TRAILS[planet.orbit].forEach((c) => screen.put(c.col, BOX_TOP + c.row, ".", true)));
  screen.put(CX - 1, BOX_TOP + CY, "(@)", SUN);
  const all = placed(S);
  const marked = all[S.chosen];
  if (marked) {
    screen.put(marked.col - 1, BOX_TOP + marked.row, "[");
    screen.put(marked.col + 1, BOX_TOP + marked.row, "]");
  }
  all.forEach((b) => { if (b.moon) screen.put(b.col, BOX_TOP + b.row, "*", MOON); });
  all.forEach((b) => { if (!b.moon) screen.put(b.col, BOX_TOP + b.row, WORLDS[b.planet.world].glyph, WORLDS[b.planet.world].colour); });
  screen.area("box", 0, BOX_TOP, WIDE, HIGH);

  const says = view.paused ? "waiting for you to come back to the desktop"
    : now < view.saysUntil ? view.says
    : S.held ? "time is stopped. Space starts it again"
    : "left and right choose. up and down change speed";
  screen.put(0, ROW_SAYS, says, true);

  screen.button("hold", 0, ROW_BUTTONS, S.held ? "[go]" : "[stop]");
  screen.put(8, ROW_BUTTONS, "add", true);
  screen.button("planet", 12, ROW_BUTTONS, "planet");
  screen.button("moon", 19, ROW_BUTTONS, "moon");
  screen.button("remove", 26, ROW_BUTTONS, "remove");
  screen.button("slower", 35, ROW_BUTTONS, "slower");
  screen.button("faster", 43, ROW_BUTTONS, "faster");
  screen.flush();
}

// Which key does what.
const KEYS = {
  left: "previous", right: "next", up: "faster", down: "slower", space: "hold",
  a: "planet", p: "planet", m: "moon", x: "remove", r: "remove",
};

export const solarSystem = {
  id: "solar-system",
  title: "Solar System",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    S = tidy(load(SAVE, null)) || newSystem(rng);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "box") {
        // A click on a planet or a moon chooses it.
        const near = view.paused ? -1 : bodyNear(S, col, row - BOX_TOP);
        if (near >= 0) { S.chosen = near; keep(); }
      } else if (name) act(name, at);
      draw(at);
    });
    setTimer();
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: everything stays where it is.
  pause() {
    if (!screen || view.paused) return;
    view.paused = true;
    view.down = {};
    setTimer();
    keep();
    draw(Date.now());
  },

  // You are back: it carries on from the same day.
  resume() {
    if (!screen || !view.paused) return;
    view.paused = false;
    view.lastSave = Date.now();
    setTimer();
    draw(Date.now());
  },

  // Left and right choose a planet or a moon. Up and down make time go
  // faster and slower, and Space stops and starts it. A adds a planet, M
  // adds a moon to the chosen planet, and X removes the chosen one. A key
  // that is held down counts once, except left and right.
  key(name) {
    if (!screen || view.paused || !KEYS[name]) return;
    if (view.down[name] && name !== "left" && name !== "right") return;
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
