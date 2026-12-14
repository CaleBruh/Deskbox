// Fireworks: a night sky made of text.
//
// Click anywhere in the sky. A rocket goes up from the ground under that
// point, leaving a faint trail, and bursts at the height you clicked into a
// spray of coloured sparks. The sparks fly out, slow down, fall, fade from
// bright to dim and go out.
//
// There are five kinds of burst:
//   ring     a clean circle of sparks
//   ball     a filled ball of sparks
//   willow   slow sparks that droop and leave trails, like a willow tree
//   crackle  a few sparks that each burst again into smaller ones
//   twin     a ring of one colour around a ball of another
// "show" fires rockets by itself to a rhythm until you stop it, and
// "finale" fires a lot at once.
//
// A character on screen is about twice as tall as it is wide. So a spark
// that flies sideways is made to cover twice as many columns as a spark
// that flies up covers rows, and a burst comes out round.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, dayStamp } from "../random.js";

const SAVE = "fireworksCount_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 22;              // the sky, in characters
const GROUND = HIGH - 1;                 // rockets start on the bottom row
const LOWEST_BURST = HIGH - 6;           // a burst is never lower than this row
const ASPECT = 2;                        // a row is about as tall as two columns are wide
const GRAVITY = 5;                       // how fast sparks start to fall, in rows a second, each second
const MOST_SPARKS = 320;                 // never more sparks than this alive at once
const MOST_ROCKETS = 24;                 // never more rockets than this going up or waiting
const LONGEST = 3.2;                     // no spark lives longer than this, in seconds
const KINDS = ["ring", "ball", "willow", "crackle", "twin"];
const BEAT_MS = 420;                     // the show: one beat this often...
const RHYTHM = [1, 0, 1, 1, 0, 1, 0, 2]; // ...and this many rockets on each beat, round and round
const FINALE = 14;                       // rockets in a finale
// Two sums that are done for every spark on every step, under short names.
const round = Math.round, exp = Math.exp;

// The colours, as red, green and blue from 0 to 255. Each has three
// shades: bright when the spark is new, then fainter, then nearly gone.
const COLOURS = [
  [255, 100, 112],   // red
  [255, 154, 77],    // orange
  [255, 216, 77],    // gold
  [155, 226, 122],   // green
  [98, 203, 251],    // blue
  [213, 140, 255],   // violet
  [255, 255, 255],   // white
];
const FADE = [1, 0.62, 0.3];
const SHADES = COLOURS.map(([r, g, b]) => FADE.map((a) => "rgba(" + r + "," + g + "," + b + "," + a + ")"));
const ROCKET_LOOK = "rgba(255,236,184,1)", TRAIL_LOOK = "rgba(255,236,184,0.35)";

// The skyline: how tall the town is under each column, in half rows. A
// row of houses, a tower with a spire, a works with a chimney.
const ROOFS = "22233311555514422278711333336522224444166633311222";
// The skyline as rows of text, the same size as the sky, with spaces where
// the sky shows.
const SKYLINE = (() => {
  const rows = [];
  for (let y = 0; y < HIGH; y++) {
    let line = "";
    for (let x = 0; x < WIDE; x++) {
      const halves = Number(ROOFS[x]), up = (HIGH - 1 - y) * 2;    // half rows from the ground to the bottom of this row
      line += halves >= up + 2 ? "█" : halves === up + 1 ? "▄" : " ";
    }
    rows.push(line);
  }
  return rows;
})();
// The same skyline as one true or false for each cell, which is quicker
// to look up.
const ROOF = [];
for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) ROOF.push(SKYLINE[y][x] !== " ");
const isRoof = (col, row) => row >= 0 && row < HIGH && col >= 0 && col < WIDE && ROOF[row * WIDE + col];
// Is a cell open sky: inside the box and not part of the town?
const inSky = (col, row) => col >= 0 && col < WIDE && row >= 0 && row < HIGH && !ROOF[row * WIDE + col];

// A sky holds the rockets on their way up and the sparks in the air.
function newSky() {
  return { rockets: [], sparks: [] };
}
const busy = (S) => S.rockets.length > 0 || S.sparks.length > 0;

// Which kind a rocket will be: "wanted" is 1 to 5, or 0 for any.
function chooseKind(wanted, rng) {
  return wanted >= 1 && wanted <= KINDS.length ? wanted : 1 + rng.int(KINDS.length);
}

// Send a rocket up under a column, to burst at a row. "kind" is 1 to 5.
// "wait" is how many seconds it stands on the ground first (a finale sets
// its rockets off one after another). Gives the rocket, or null if there
// are too many already.
function launch(S, col, row, kind, rng, wait = 0) {
  if (S.rockets.length >= MOST_ROCKETS) return null;
  const x = Math.max(0, Math.min(WIDE - 1, Math.round(col)));
  const to = Math.max(0, Math.min(LOWEST_BURST, Math.round(row)));
  const colour = rng.int(COLOURS.length);
  const rocket = {
    x, y: GROUND, from: GROUND, to, kind,
    t: 0, time: 0.3 + 0.04 * (GROUND - to),      // a higher burst takes a little longer to reach
    wait: Math.max(0, wait),
    colour, other: (colour + 1 + rng.int(COLOURS.length - 1)) % COLOURS.length,   // a second colour, never the same
  };
  S.rockets.push(rocket);
  return rocket;
}

// One spark. "angle" is the way it flies and "speed" how fast, in rows a
// second. Sideways speed is doubled, because columns are half as wide as
// rows are tall: that is what makes a burst round.
function spark(x, y, angle, speed, life, colour, chars, more) {
  return Object.assign({
    x, y, vx: ASPECT * speed * Math.cos(angle), vy: speed * Math.sin(angle),
    age: 0, life, colour, chars,
    drag: 2.2,          // how quickly it slows down
    heavy: 0.7,         // how strongly it falls
    trail: null,        // a willow spark remembers the last cells it was in
    again: false,       // a crackle spark bursts again when it goes out
  }, more);
}

const FULL = Math.PI * 2;

// A rocket bursts at (x, y). The sparks all start at that point. If there
// is not room for all of them under the limit, the burst is made of fewer,
// still spread evenly. Gives how many sparks were made.
function burst(S, x, y, kind, colour, other, rng) {
  const room = Math.max(0, MOST_SPARKS - S.sparks.length);
  const name = KINDS[kind - 1];
  const made = [];
  const turn = rng.next() * FULL;      // so no two rings sit at quite the same angle
  if (name === "ring") {
    const n = Math.min(32, room);
    for (let i = 0; i < n; i++) made.push(spark(x, y, turn + (i / n) * FULL, 12, 1 + rng.next() * 0.2, colour, "Oo."));
  } else if (name === "ball") {
    const n = Math.min(48, room);
    // The square root spreads the sparks evenly over the whole ball
    // rather than crowding them in the middle.
    for (let i = 0; i < n; i++) made.push(spark(x, y, rng.next() * FULL, 12 * Math.sqrt(rng.next()), 0.8 + rng.next() * 0.6, colour, "*+."));
  } else if (name === "willow") {
    const n = Math.min(22, room);
    for (let i = 0; i < n; i++) {
      made.push(spark(x, y, turn + ((i + rng.next() * 0.6) / n) * FULL, 7 + rng.next() * 2, 2 + rng.next() * 0.6, colour, "*':", { drag: 1.5, heavy: 1.5, trail: [] }));
    }
  } else if (name === "crackle") {
    const n = Math.min(14, room);
    for (let i = 0; i < n; i++) {
      made.push(spark(x, y, turn + ((i + rng.next() * 0.5) / n) * FULL, 6 + rng.next() * 5, 0.55 + rng.next() * 0.35, colour, "*+.", { again: true }));
    }
  } else {
    // twin: a ring of one colour around a ball of another.
    const n = Math.min(44, room), outer = Math.round((n * 26) / 44);
    for (let i = 0; i < outer; i++) made.push(spark(x, y, turn + (i / outer) * FULL, 12.5, 1 + rng.next() * 0.2, colour, "Oo."));
    for (let i = outer; i < n; i++) made.push(spark(x, y, rng.next() * FULL, 6.5 * Math.sqrt(rng.next()), 0.8 + rng.next() * 0.5, other, "*+."));
  }
  for (const p of made) S.sparks.push(p);
  return made.length;
}

// A crackle spark has gone out: a few small sparks fly from where it was.
function crackle(S, p, rng) {
  const n = Math.min(5, Math.max(0, MOST_SPARKS - S.sparks.length));
  const turn = rng.next() * FULL;
  for (let i = 0; i < n; i++) {
    S.sparks.push(spark(p.x, p.y, turn + (i / n) * FULL, 3 + rng.next() * 2, 0.25 + rng.next() * 0.25, 6, "x+.", { drag: 3 }));
  }
  return n;
}

// A short time passes ("seconds"). Gives a list of what happened: a
// { burst: [x, y], made } for every rocket that burst.
function step(S, seconds, rng) {
  const events = [];
  // The sparks: each one gets older, slows down, falls, and goes out when
  // its time is up or it reaches the ground.
  const sparks = S.sparks, were = sparks.length;
  let kept = 0;
  for (let k = 0; k < were; k++) {
    const p = sparks[k];
    p.age += seconds;
    if (p.age >= p.life) {
      if (p.again) crackle(S, p, rng);
      continue;
    }
    if (p.trail) {
      const cx = round(p.x), cy = round(p.y);
      const last = p.trail[p.trail.length - 1];
      if (!last || last[0] !== cx || last[1] !== cy) { p.trail.push([cx, cy]); if (p.trail.length > 4) p.trail.shift(); }
    }
    const slow = exp(-p.drag * seconds);
    p.vx *= slow;
    p.vy = p.vy * slow + GRAVITY * p.heavy * seconds;
    p.x += p.vx * seconds;
    p.y += p.vy * seconds;
    if (p.y >= HIGH) continue;                      // it has reached the ground
    sparks[kept++] = p;
  }
  // The small sparks a crackle made were added at the end: keep them too.
  for (let k = were; k < sparks.length; k++) sparks[kept++] = sparks[k];
  sparks.length = kept;

  // The rockets: each climbs fast at first and slows as it nears the row
  // it was sent to, and bursts exactly there.
  const rockets = S.rockets;
  let flying = 0;
  for (let k = 0; k < rockets.length; k++) {
    const r = rockets[k];
    if (r.wait > 0) { r.wait -= seconds; rockets[flying++] = r; continue; }
    r.t += seconds;
    if (r.t >= r.time) {
      const made = burst(S, r.x, r.to, r.kind, r.colour, r.other, rng);
      events.push({ burst: [r.x, r.to], kind: r.kind, made });
      continue;
    }
    const part = r.t / r.time;
    r.y = r.from - (r.from - r.to) * (1 - (1 - part) * (1 - part));
    rockets[flying++] = r;
  }
  rockets.length = flying;
  return events;
}

// Everything in the sky that is to be drawn, one cell at a time:
// plot(col, row, character, colour). Nothing outside the sky is ever
// plotted, and nothing in front of the skyline: rockets and sparks pass
// behind the town.
function picture(S, plot) {
  for (const r of S.rockets) {
    if (r.wait > 0) continue;
    const y = round(r.y);
    for (let back = 3; back >= 1; back--) if (y + back <= r.from && inSky(r.x, y + back)) plot(r.x, y + back, back === 1 ? ":" : ".", TRAIL_LOOK);
    if (inSky(r.x, y)) plot(r.x, y, "|", ROCKET_LOOK);
  }
  for (const p of S.sparks) {
    const part = p.age / p.life, stage = part < 0.35 ? 0 : part < 0.7 ? 1 : 2;
    const shades = SHADES[p.colour];
    if (p.trail) {
      const n = p.trail.length;
      for (let k = 0; k < n; k++) {
        const c = p.trail[k];
        if (inSky(c[0], c[1])) plot(c[0], c[1], k < n - 2 ? "." : ":", shades[2]);
      }
    }
    const x = round(p.x), y = round(p.y);
    if (inSky(x, y)) plot(x, y, p.chars[stage], shades[stage]);
  }
}

// Where and when the rockets of a finale go: spread across the sky, set
// off one after another over about a second and a half.
function finalePlan(rng) {
  const order = rng.shuffle(Array.from({ length: FINALE }, (unused, i) => i));
  return order.map((place, i) => ({
    col: 3 + Math.round((place * (WIDE - 7)) / (FINALE - 1)),
    row: 2 + rng.int(9),
    wait: i * 0.1 + rng.next() * 0.08,
  }));
}

// Where a rocket of the show goes.
function showSpot(rng) {
  return { col: 4 + rng.int(WIDE - 8), row: 2 + rng.int(9) };
}

// The saved count made safe to use. A count from another day starts again
// at 0. "today" is text such as 2026-12-14.
function tidyCount(saved, today) {
  const out = { day: today, count: 0, kind: 0 };
  if (!saved || typeof saved !== "object") return out;
  if (Number.isInteger(saved.kind) && saved.kind >= 0 && saved.kind <= KINDS.length) out.kind = saved.kind;
  if (saved.day === today && Number.isInteger(saved.count) && saved.count >= 0) out.count = Math.min(99999, saved.count);
  return out;
}

// Everything the message row can say, so the checks can see each one fits.
const SAYS = {
  hint: "click the sky to fire. 0 to 5 pick the burst",
  keys: "arrows move the +. Space fires a rocket there",
  show: "the show is on. press show again to stop it",
  full: "the sky is full. wait a moment",
  paused: "waiting for you to come back to the desktop",
};

export const rules = {
  WIDE, HIGH, GROUND, LOWEST_BURST, ASPECT, GRAVITY, MOST_SPARKS, MOST_ROCKETS, LONGEST, KINDS, BEAT_MS, RHYTHM, FINALE,
  COLOURS, SHADES, ROCKET_LOOK, TRAIL_LOOK, ROOFS, SKYLINE, SAYS,
  isRoof, inSky, newSky, busy, chooseKind, launch, burst, crackle, step, picture, finalePlan, showSpot, tidyCount,
};

// ---------------------------------------------------------------- drawing
const ROWS = 26;
const FIELD_TOP = 1;                     // rows 1 to 22 are the sky
const ROW_SAYS = 23, ROW_BUTTONS = 24, ROW_KINDS = 25;
const TICK_MS = 33;
const SAVE_EVERY_MS = 3000;
const CURSOR_LOOK = "#ffd84d";
const KIND_WORDS = ["any", "1 ring", "2 ball", "3 willow", "4 crackle", "5 twin"];

let screen = null, timer = null, rng = null;
let S = null;
let view = null;

function freshView(now) {
  return {
    kind: 0,                             // 0 is any, 1 to 5 are the kinds
    show: false, beat: 0, beatOwed: 0,
    count: 0, day: "",                   // rockets fired today, and which day that is
    unsaved: false, lastSave: now,
    cursor: null,                        // { col, row } once the arrow keys are used
    note: "",                            // said once, until the next key or click
    paused: false, lastTick: now,
  };
}

function keep(now) {
  save(SAVE, { v: 1, day: view.day, count: view.count, kind: view.kind });
  view.unsaved = false;
  view.lastSave = now;
}

// Start the timer if there is something to move and it is not running.
function wake(now) {
  if (!screen || timer || view.paused) return;
  if (!busy(S) && !view.show) return;
  view.lastTick = now;
  timer = setInterval(tick, TICK_MS);
}

// Fire one rocket and count it. Gives false if the sky is full.
function fire(col, row, wait) {
  const rocket = launch(S, col, row, chooseKind(view.kind, rng), rng, wait);
  if (!rocket) return false;
  // Past midnight the count starts again.
  const today = dayStamp(new Date(Date.now()));
  if (today !== view.day) { view.day = today; view.count = 0; }
  view.count = Math.min(99999, view.count + 1);
  view.unsaved = true;
  return true;
}

function act(name, now) {
  if (!S || view.paused) return;
  if (name === "show") {
    view.show = !view.show;
    view.beat = 0;
    view.beatOwed = BEAT_MS;             // the first rocket goes at once
  } else if (name === "finale") {
    let any = false;
    finalePlan(rng).forEach((p) => { if (fire(p.col, p.row, p.wait)) any = true; });
    if (!any) view.note = SAYS.full;
  } else if (name.indexOf("kind:") === 0) {
    view.kind = Math.max(0, Math.min(KINDS.length, Number(name.slice(5)) || 0));
  } else return;
  keep(now);
  wake(now);
}

// A click in the sky, or Space at the marker.
function fireAt(col, row, now) {
  if (!S || view.paused) return;
  if (fire(col, row, 0)) keep(now);
  else view.note = SAYS.full;
  wake(now);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  // Nothing in the sky and no show: there is nothing to do, so the timer
  // stops until the next rocket.
  if (!busy(S) && !view.show) {
    if (timer) { clearInterval(timer); timer = null; }
    return;
  }
  // Never try to catch up more than a tenth of a second after a stall.
  const passed = Math.min(100, now - view.lastTick);
  view.lastTick = now;
  if (view.show) {
    view.beatOwed += passed;
    if (view.beatOwed >= BEAT_MS) {
      view.beatOwed -= BEAT_MS;
      for (let i = 0; i < RHYTHM[view.beat % RHYTHM.length]; i++) { const at = showSpot(rng); fire(at.col, at.row, 0); }
      view.beat++;
    }
  }
  step(S, passed / 1000, rng);
  if (view.unsaved && now - view.lastSave >= SAVE_EVERY_MS) keep(now);
  draw();
  if (!busy(S) && !view.show) {
    if (view.unsaved) keep(now);
    if (timer) { clearInterval(timer); timer = null; }
  }
}

// The sky is put together here first: one character and one colour for
// every cell. Writing it to the screen row by row afterwards is much
// quicker than writing hundreds of sparks one at a time.
const skyChar = new Array(WIDE * HIGH), skyLook = new Array(WIDE * HIGH);
function plot(col, row, ch, look) {
  const i = row * WIDE + col;
  skyChar[i] = ch;
  skyLook[i] = look;
}

function draw() {
  if (!screen) return;
  screen.clear();
  screen.line(0, "FIREWORKS", "fired today " + view.count);
  // The town first (dim), then the rockets and sparks, then the marker.
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) plot(x, y, SKYLINE[y][x], true);
  picture(S, plot);
  if (view.cursor) plot(view.cursor.col, view.cursor.row, "+", CURSOR_LOOK);
  // Cells next to each other with the same colour are written together.
  // (A gap of empty sky does not end a piece: a space has no colour to show.)
  for (let y = 0; y < HIGH; y++) {
    let text = "", look = null, from = 0;
    for (let x = 0; x < WIDE; x++) {
      const i = y * WIDE + x, ch = skyChar[i];
      if (ch !== " " && skyLook[i] !== look) {
        if (look !== null) screen.put(from, FIELD_TOP + y, text, look);
        text = ""; look = skyLook[i]; from = x;
      }
      if (look !== null) text += ch;
    }
    if (look !== null) screen.put(from, FIELD_TOP + y, text, look);
  }
  screen.area("sky", 0, FIELD_TOP, WIDE, HIGH);

  let says = view.show ? SAYS.show : view.cursor ? SAYS.keys : SAYS.hint;
  if (view.paused) says = SAYS.paused;
  else if (view.note) says = view.note;
  screen.put(0, ROW_SAYS, says, true);

  screen.button("show", 0, ROW_BUTTONS, view.show ? "[show]" : " show ", !view.show);
  screen.button("finale", 8, ROW_BUTTONS, "finale", true);
  // The kinds. The chosen one is bright and has a > in front of it.
  let col = 1;
  KIND_WORDS.forEach((word, k) => {
    if (k === view.kind) screen.put(col - 1, ROW_KINDS, ">");
    screen.button("kind:" + k, col, ROW_KINDS, word, k !== view.kind);
    col += word.length + 2;
  });
  screen.flush();
}

export const fireworks = {
  id: "fireworks",
  title: "Fireworks",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    S = newSky();
    const kept = tidyCount(load(SAVE, null), dayStamp(new Date(now)));
    view.day = kept.day; view.count = kept.count; view.kind = kept.kind;
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (view.paused) return;
      view.note = "";
      if (name === "sky") { view.cursor = null; fireAt(col, row - FIELD_TOP, at); }
      else if (name) act(name, at);
      draw();
    });
    // One rocket to begin with, so there is something to see at once. It
    // is a welcome, not one of yours, so it is not counted.
    launch(S, 12 + rng.int(26), 4 + rng.int(5), chooseKind(view.kind, rng), rng);
    wake(now);
    draw();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S && view) keep(Date.now());
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: everything in the sky hangs where it is.
  pause() {
    if (!screen || view.paused) return;
    if (timer) { clearInterval(timer); timer = null; }
    view.paused = true;
    keep(Date.now());
    draw();
  },

  // You are back: it carries on from where it stopped.
  resume() {
    if (!screen || !view.paused) return;
    view.paused = false;
    wake(Date.now());
    draw();
  },

  // The arrows move a marker and Space (or Enter) fires a rocket to it.
  // S starts and stops the show, F is the finale, and 0 to 5 pick the kind
  // of burst (0 is any).
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    view.note = "";
    if (name === "s") act("show", now);
    else if (name === "f") act("finale", now);
    else if (name >= "0" && name <= String(KINDS.length)) act("kind:" + name, now);
    else if (name === "left" || name === "right" || name === "up" || name === "down") {
      const c = view.cursor || { col: Math.floor(WIDE / 2), row: 7 };
      if (view.cursor) {
        if (name === "left") c.col = Math.max(0, c.col - 1);
        if (name === "right") c.col = Math.min(WIDE - 1, c.col + 1);
        if (name === "up") c.row = Math.max(0, c.row - 1);
        if (name === "down") c.row = Math.min(LOWEST_BURST, c.row + 1);
      }
      view.cursor = c;
    } else if (name === "space" || name === "enter") {
      if (!view.cursor) view.cursor = { col: Math.floor(WIDE / 2), row: 7 };
      fireAt(view.cursor.col, view.cursor.row, now);
    }
    draw();
  },

  // Used by the checks to look inside. "S" is the sky itself.
  peek: () => ({ S, view, screen, tick, timer }),
};
