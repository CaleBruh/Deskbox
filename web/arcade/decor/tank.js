// A fish tank, drawn in text and in colour.
//
// Fish swim back and forth and turn at the glass, weed sways, bubbles rise
// from one corner and a snail crawls along the sand. Every fish has its own
// colours; the water is blue, the weed green, the coral red and the sand
// sandy. It is only for looking at: there is nothing to click.
//
// The first half of this file is the tank itself: plain sums with no
// drawing, so it can be tested. The second half draws it.
import { createScreen } from "../screen.js";
import { fresh } from "../random.js";

export const TANK_ROWS = 11;
const W = 50;
const SURFACE = 0;            // the row of ripples at the top
const TOP = 1, FLOOR = 8;     // fish swim in rows 1 to 7; row 8 is just above the sand
const SAND = 9, BASE = 10;    // the sand, and the bottom of the glass
const LEFT = 1, RIGHT = 48;   // the first and last columns inside the glass
const TICK_MS = 125;          // 8 pictures a second is plenty for fish
const MAX_STEP = 0.25;        // never jump further than this after a stall

// Each kind of fish, drawn facing right and facing left. "marks" says how
// each character of the right-facing fish is coloured: "." is the body
// colour, "x" is the fish's second colour (a stripe or the tail) and "e" is
// the eye, which is white. For a left-facing fish the marks are reversed.
const KINDS = [
  { right: "><>",      left: "<><",      marks: "x..",     slow: 3.0, fast: 6.0 },
  { right: ">=>",      left: "<=<",      marks: ".x.",     slow: 4.0, fast: 7.0 },
  { right: "><(('>",   left: "<'))><",   marks: "x.xxe.",  slow: 2.0, fast: 4.5 },
  { right: "><(((o>",  left: "<o)))><",  marks: "..x.xe.", slow: 1.5, fast: 3.5 },
  { right: ">-(o>",    left: "<o)-<",    marks: ".x.e.",   slow: 2.5, fast: 5.0 },
];
// Which kinds live in the tank: two of the small ones, one of each other.
const SHOAL = [0, 0, 1, 1, 2, 3, 4];

const WEED = [{ x: 5, height: 4 }, { x: 8, height: 2 }, { x: 29, height: 5 }, { x: 43, height: 3 }];
const AIR_STONE = 37;         // the column the bubbles rise from
const SNAIL = { from: 12, to: 24, speed: 0.3, right: "_@/", left: "\\@_" };

// ---- colours ---------------------------------------------------------------
// Each colour is red, green and blue, 0 to 255. They are bright, because the
// tank sits on a dark desktop.
const WHITE = [255, 255, 255];
// A fish's body colour and its second colour. There are more of these than
// fish, and no two fish in the tank get the same one.
const LIVERIES = [
  { name: "orange", body: [255, 147, 64],  mark: [255, 255, 255] },
  { name: "yellow", body: [255, 216, 77],  mark: [90, 184, 255] },
  { name: "red",    body: [255, 100, 112], mark: [255, 216, 77] },
  { name: "pink",   body: [255, 138, 209], mark: [183, 155, 255] },
  { name: "teal",   body: [69, 217, 200],  mark: [255, 255, 255] },
  { name: "purple", body: [183, 155, 255], mark: [255, 138, 209] },
  { name: "lime",   body: [166, 227, 87],  mark: [255, 216, 77] },
  { name: "blue",   body: [90, 169, 255],  mark: [255, 216, 77] },
];
const PAINT = {
  ripple: [90, 184, 255],     // the water's surface
  crest: [168, 220, 255],     // the lighter marks in it
  weed: [[79, 207, 127], [47, 168, 98]],  // two greens, one for each lean
  coral: [255, 111, 125],
  bubble: [205, 238, 255],
  shell: [224, 147, 90],      // the snail's shell
  snail: [217, 201, 160],     // the rest of the snail
  star: [255, 147, 64],       // the starfish on the sand
  sand: { ".": [216, 184, 119], ",": [196, 154, 90], ":": [232, 208, 154] },
  glass: [150, 180, 205],
};
const FAR = 0.5;              // far fish are drawn this faint
const GLASS = 0.6;

// A colour as the page wants it written. alpha 1 is solid, 0.5 is faint.
const rgb = (c, alpha = 1) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + alpha + ")";

// A small red coral, two rows tall, standing on the sand.
const CORAL = { x: 32, rows: ["\\|/", " Y "] };
const STARFISH = 20;          // the column of the starfish

const between = (rng, low, high) => low + rng.next() * (high - low);

// The numbers 0 to n-1 in a jumbled order.
function jumbled(n, rng) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(i);
  for (let i = n - 1; i > 0; i--) {
    const j = rng.int(i + 1), keep = out[i];
    out[i] = out[j];
    out[j] = keep;
  }
  return out;
}

function newFish(kindIndex, rng) {
  const kind = KINDS[kindIndex], length = kind.right.length;
  return {
    kind: kindIndex,
    x: between(rng, LEFT, RIGHT - length + 1),
    y: TOP + rng.int(FLOOR - TOP),
    dir: rng.next() < 0.5 ? 1 : -1,
    speed: between(rng, kind.slow, kind.fast),
    far: rng.next() < 0.35,           // far fish are drawn faint, behind the weed
    livery: 0,                        // which colours it wears; set by newTank
    drift: between(rng, 2, 7),        // seconds until it changes depth
  };
}

function newTank(rng) {
  const sand = [];
  for (let c = LEFT; c <= RIGHT; c++) sand.push(rng.pick([".", ".", ".", ",", ":", "."]));
  sand[STARFISH - LEFT] = "*";
  const fish = SHOAL.map((k) => newFish(k, rng));
  // Hand out the colours so that no two fish match.
  const order = jumbled(LIVERIES.length, rng);
  fish.forEach((f, i) => { f.livery = order[i]; });
  return {
    t: 0,
    fish,
    bubbles: [],
    nextBubble: 0.5,
    snail: { x: SNAIL.from, dir: 1 },
    sand: sand.join(""),
  };
}

// Move everything on by dt seconds.
function step(tank, dt, rng) {
  dt = Math.max(0, Math.min(MAX_STEP, dt));
  tank.t += dt;

  tank.fish.forEach((f) => {
    const length = KINDS[f.kind].right.length;
    f.x += f.dir * f.speed * dt;
    // Turn round at the glass, and now and then for no reason at all.
    if (f.x <= LEFT) { f.x = LEFT; f.dir = 1; }
    else if (f.x >= RIGHT - length + 1) { f.x = RIGHT - length + 1; f.dir = -1; }
    else if (rng.next() < 0.04 * dt) f.dir = -f.dir;
    // Change depth by one row every few seconds.
    f.drift -= dt;
    if (f.drift <= 0) {
      f.drift = between(rng, 2, 7);
      f.y = Math.max(TOP, Math.min(FLOOR - 1, f.y + (rng.next() < 0.5 ? -1 : 1)));
    }
  });

  // Bubbles rise from the air stone and vanish at the surface.
  tank.nextBubble -= dt;
  if (tank.nextBubble <= 0) {
    tank.nextBubble = between(rng, 0.4, 1.6);
    if (tank.bubbles.length < 12) tank.bubbles.push({ x: AIR_STONE + rng.int(2), y: FLOOR });
  }
  tank.bubbles.forEach((b) => { b.y -= 2.5 * dt; });
  tank.bubbles = tank.bubbles.filter((b) => b.y >= TOP);

  // The snail goes to one end of its patch, then back.
  const s = tank.snail;
  s.x += s.dir * SNAIL.speed * dt;
  if (s.x >= SNAIL.to) { s.x = SNAIL.to; s.dir = -1; }
  else if (s.x <= SNAIL.from) { s.x = SNAIL.from; s.dir = 1; }
}

// The colour of each character of a fish, as it is drawn right now.
function fishColours(f) {
  const kind = KINDS[f.kind], livery = LIVERIES[f.livery], alpha = f.far ? FAR : 1;
  const marks = f.dir > 0 ? kind.marks : kind.marks.split("").reverse().join("");
  return marks.split("").map((m) => rgb(m === "x" ? livery.mark : m === "e" ? WHITE : livery.body, alpha));
}

// Draw the tank, back to front, so that nearer things cover farther ones.
function drawTank(screen, tank) {
  screen.clear();
  const inside = (col) => col >= LEFT && col <= RIGHT;
  const fishAt = (f) => {
    const kind = KINDS[f.kind], text = f.dir > 0 ? kind.right : kind.left;
    const colours = fishColours(f), x = Math.round(f.x);
    for (let i = 0; i < text.length; i++) if (inside(x + i)) screen.put(x + i, f.y, text[i], colours[i]);
  };

  // The water's surface: ripples that drift along.
  const shift = Math.floor(tank.t * 1.5);
  for (let c = LEFT; c <= RIGHT; c++) {
    const crest = (c * 3 + shift) % 7 === 0;
    screen.put(c, SURFACE, crest ? "-" : "~", rgb(crest ? PAINT.crest : PAINT.ripple, 0.85));
  }

  tank.fish.filter((f) => f.far).forEach(fishAt);

  // Coral. A space in it is see-through.
  CORAL.rows.forEach((line, k) => {
    for (let i = 0; i < line.length; i++) if (line[i] !== " ") screen.put(CORAL.x + i, FLOOR - 1 + k, line[i], rgb(PAINT.coral));
  });

  // Weed sways: each stalk leans one way, then the other.
  const sway = Math.floor(tank.t * 1.2);
  WEED.forEach((w) => {
    for (let k = 0; k < w.height; k++) {
      const lean = (k + sway + w.x) % 2;
      screen.put(w.x + lean, FLOOR - k, lean ? ")" : "(", rgb(PAINT.weed[lean]));
    }
  });

  // Bubbles grow as they rise.
  tank.bubbles.forEach((b) => {
    const row = Math.round(b.y);
    screen.put(b.x + (row % 2), row, b.y > 5.5 ? "." : b.y > 3 ? "o" : "O", rgb(PAINT.bubble, 0.9));
  });

  // The snail: a brown shell on a pale body.
  const snailText = tank.snail.dir > 0 ? SNAIL.right : SNAIL.left, snailX = Math.round(tank.snail.x);
  for (let i = 0; i < snailText.length; i++) {
    if (inside(snailX + i)) screen.put(snailX + i, FLOOR, snailText[i], rgb(snailText[i] === "@" ? PAINT.shell : PAINT.snail));
  }

  tank.fish.filter((f) => !f.far).forEach(fishAt);

  // Sand, with a starfish lying on it, then the glass over everything.
  for (let i = 0; i < tank.sand.length; i++) {
    const ch = tank.sand[i];
    screen.put(LEFT + i, SAND, ch, rgb(ch === "*" ? PAINT.star : PAINT.sand[ch] || PAINT.sand["."]));
  }
  const glass = rgb(PAINT.glass, GLASS);
  for (let r = SURFACE; r <= SAND; r++) { screen.put(0, r, "│", glass); screen.put(W - 1, r, "│", glass); }
  screen.put(0, BASE, "└" + "─".repeat(W - 2) + "┘", glass);
  screen.flush();
}

export const rules = {
  W, TOP, FLOOR, SAND, BASE, LEFT, RIGHT, TICK_MS, MAX_STEP, KINDS, SHOAL, WEED, AIR_STONE, SNAIL,
  LIVERIES, PAINT, FAR, CORAL, STARFISH, rgb, fishColours, newTank, step, drawTank,
};

let screen = null;
let timer = null;
let rng = null;
let tank = null;
let lastTick = 0;
let ticks = 0, tickMs = 0;

function tick() {
  if (!screen) return;
  const now = Date.now();
  const began = typeof performance !== "undefined" ? performance.now() : 0;
  step(tank, (now - lastTick) / 1000, rng);
  lastTick = now;
  drawTank(screen, tank);
  if (typeof performance !== "undefined") { ticks++; tickMs += performance.now() - began; }
}

export const fishTank = {
  rows: TANK_ROWS,
  rules,
  start(root) {
    fishTank.stop();
    rng = fresh();
    tank = newTank(rng);
    screen = createScreen(root, TANK_ROWS);
    lastTick = Date.now();
    ticks = 0; tickMs = 0;
    drawTank(screen, tank);
    timer = setInterval(tick, TICK_MS);
  },
  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (screen) { screen.destroy(); screen = null; }
  },
  // How long one picture takes to work out and draw, for the desktop report.
  report: () => (ticks ? { ticks, averageMs: Math.round((tickMs / ticks) * 1000) / 1000 } : null),
  peek: () => ({ screen, timer, tank, tick }),
};
