// Tank Keeper: a fish tank made of text, and yours to look after.
//
// Fish of four kinds swim about, each kind at its own depth and its own
// speed. You drop food in; the flakes sink and the fish come for them.
// Fed fish grow. A grown fish can be sold for shells, and shells buy more
// fish. A well-fed grown pair of the same kind sometimes has young. A
// clean tank of content fish also brings in a few shells by itself.
//
// Time is real. Fish get hungry over the hours and the water slowly goes
// murky, also while the game is closed: when you come back, the time you
// were away is worked out from the clock (three days at the most). Nothing
// ever dies. Hungry fish, and fish in murky water, sulk at the bottom and
// stop growing; feed them and clean the tank and they perk up at once.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the tank and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded } from "../random.js";

const SAVE = "tankKeeperTank_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 16;              // the picture of the tank, in characters
const LEFT = 1, RIGHT = 48;              // the first and last columns of water; the glass is at 0 and 49
const SURFACE = 0, TOP = 1, FLOOR = 13;  // fish swim in rows 1 to 13
const GRAVEL = 14, BASE = 15;            // the gravel, and the bottom of the glass
const MOST_FISH = 12;                    // the tank holds no more than this
const MOST_FLAKES = 24, FLAKES_A_FEED = 6;
const MOST_SHELLS = 99999;
const AWAY_CAP = 3 * 24 * 3600;          // time away counts for at most three days (in seconds)
const CHUNK = 300;                       // time away is worked through five minutes at a time
const HUNGRY_S = 12 * 3600;              // a full fish is empty twelve hours later
const FLAKE_FOOD = 0.34;                 // how much one flake fills a fish (1 is full)
const FULL = 0.95;                       // a fish this full leaves the flakes alone
const SULK_BELOW = 0.25;                 // a fish emptier than this sulks
const WELL_FED = 0.6;                    // a pair must both be at least this full to have young
const MURK_HOUR = 0.02, MURK_FISH_HOUR = 0.002;   // how much less clear the water gets in an hour, and how much more for each fish
const WASTE = 0.004;                     // a flake nobody ate clouds the water a little
const MURKY = 0.3;                       // water less clear than this makes every fish sulk
const CLEAN_ENOUGH = 0.5;                // water at least this clear: shells come in and pairs have young
const SHELLS_HOUR = 3;                   // shells an hour from each content fish
const YOUNG_HOUR = 0.25;                 // a ready pair has young about once in four hours
const SINK = 1.3;                        // rows a second a flake sinks
const RISE = 1.2;                        // rows a second a fish changes depth
const CHASE = 1.4;                       // how much faster a fish swims when it is after food
const SULK_SPEED = 0.12;                 // a sulking fish barely moves

// The kinds of fish. cost: shells to buy a young one. sells: shells for a
// grown one. speed: columns a second. depth: where it likes to be, 0 for
// the top of the water to 1 for the bottom. growHours: hours of being
// content that it takes to grow up. Each has a small shape while young and
// a bigger one when grown, drawn facing right and facing left.
const KINDS = [
  { id: "pip", cost: 5, sells: 12, speed: 7, depth: 0.12, growHours: 2, colour: "#ffd84d",
    young: { right: "o>", left: "<o" }, grown: { right: "}o>", left: "<o{" } },
  { id: "bar", cost: 12, sells: 30, speed: 4.5, depth: 0.42, growHours: 5, colour: "#ff9a4d",
    young: { right: "}|>", left: "<|{" }, grown: { right: "}|#|>", left: "<|#|{" } },
  { id: "puff", cost: 30, sells: 75, speed: 2.5, depth: 0.68, growHours: 12, colour: "#d58cff",
    young: { right: "(o)>", left: "<(o)" }, grown: { right: "}(OO)>", left: "<(OO){" } },
  { id: "eel", cost: 60, sells: 160, speed: 3.5, depth: 0.96, growHours: 24, colour: "#9be27a",
    young: { right: "~~:>", left: "<:~~" }, grown: { right: "~~~~:>", left: "<:~~~~" } },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isGrown = (f) => f.growth >= 1;
const shapeOf = (f) => KINDS[f.kind][isGrown(f) ? "grown" : "young"][f.dir > 0 ? "right" : "left"];
const homeY = (kind) => TOP + KINDS[kind].depth * (FLOOR - TOP);

// A fish sulks when it is hungry or the water is murky. If not, it is content.
const isSulking = (T, f) => f.fed < SULK_BELOW || T.clean < MURKY;

// A new young fish, put somewhere in the water at its kind's own depth.
function newFish(kind, rng, fed = WELL_FED, growth = 0) {
  const f = { kind, fed, growth, x: 0, y: homeY(kind), dir: rng.next() < 0.5 ? -1 : 1, wantY: homeY(kind), turnIn: 2 + rng.next() * 5 };
  f.x = LEFT + rng.next() * (RIGHT - shapeOf(f).length + 1 - LEFT);
  return f;
}

// A new tank: two young pips, a little hungry, and a few shells.
function freshTank(now, rng) {
  return {
    v: 1, shells: 10, clean: 1, bank: 0, pick: 0, sold: 0, born: 0, eaten: 0, last: now,
    fish: [newFish(0, rng, 0.55, 0.3), newFish(0, rng, 0.55, 0.3)],
    flakes: [],
  };
}

// Drop food in at a column. Gives how many flakes went in (none if there
// is plenty in the water already).
function feed(T, col, rng) {
  let added = 0;
  for (let i = 0; i < FLAKES_A_FEED && T.flakes.length < MOST_FLAKES; i++) {
    // They go in one after another, a little spread out.
    T.flakes.push({ x: clamp(col + (rng.next() - 0.5) * 6, LEFT, RIGHT), y: SURFACE - i * 0.5, sway: rng.next() * 6.28 });
    added++;
  }
  return added;
}

// Buy a young fish of a kind. Gives "ok", "full" (no room) or "poor".
function buy(T, kind, rng) {
  if (!KINDS[kind]) return "poor";
  if (T.fish.length >= MOST_FISH) return "full";
  if (T.shells < KINDS[kind].cost) return "poor";
  T.shells -= KINDS[kind].cost;
  T.fish.push(newFish(kind, rng));
  return "ok";
}

// Sell one grown fish of a kind. Gives "ok", "none" (none of that kind is
// grown) or "last" (the tank is never left empty).
function sell(T, kind) {
  const at = T.fish.findIndex((f) => f.kind === kind && isGrown(f));
  if (at < 0) return "none";
  if (T.fish.length <= 1) return "last";
  T.fish.splice(at, 1);
  T.shells = Math.min(MOST_SHELLS, T.shells + KINDS[kind].sells);
  T.sold++;
  return "ok";
}

// Clean the tank. Gives false if it was clear already.
function clean(T) {
  if (T.clean >= 0.995) return false;
  T.clean = 1;
  return true;
}

// Is there a grown, well-fed pair of this kind, in water clean enough?
function pairReady(T, kind) {
  if (T.clean < CLEAN_ENOUGH) return false;
  return T.fish.filter((f) => f.kind === kind && isGrown(f) && f.fed >= WELL_FED).length >= 2;
}

const murkPerHour = (fishCount) => MURK_HOUR + MURK_FISH_HOUR * fishCount;

// Real time passes: so many seconds, a second while the game is open or
// days while it was closed (never more than three days are counted).
// Fish get hungrier, content fish grow and bring in shells, the water
// gets murkier, and a ready pair may have young. Nothing here moves a fish
// about; that is what step is for. Gives what happened:
// { seconds, shells, young, grown, kinds }.
function passTime(T, seconds, rng) {
  const out = { seconds: 0, shells: 0, young: 0, grown: 0, kinds: [] };
  let left = isFinite(seconds) ? clamp(seconds, 0, AWAY_CAP) : 0;
  out.seconds = left;
  while (left > 0) {
    const dt = Math.min(CHUNK, left), hours = dt / 3600;
    left -= dt;
    T.clean = Math.max(0, T.clean - murkPerHour(T.fish.length) * hours);
    for (let i = 0; i < T.fish.length; i++) {
      const f = T.fish[i];
      if (!isSulking(T, f)) {
        if (!isGrown(f)) {
          f.growth += hours / KINDS[f.kind].growHours;
          if (f.growth > 0.999999) {
            // Grown. Its shape is longer now, so keep its nose inside the glass.
            f.growth = 1;
            f.x = Math.min(f.x, RIGHT - shapeOf(f).length + 1);
            out.grown++;
          }
        }
        if (T.clean >= CLEAN_ENOUGH) T.bank += SHELLS_HOUR * hours;
      }
      f.fed = Math.max(0, f.fed - dt / HUNGRY_S);
    }
    const whole = Math.floor(T.bank);
    if (whole > 0) {
      T.bank -= whole;
      const got = Math.min(whole, MOST_SHELLS - T.shells);
      T.shells += got;
      out.shells += got;
    }
    for (let kind = 0; kind < KINDS.length; kind++) {
      if (T.fish.length >= MOST_FISH || !pairReady(T, kind)) continue;
      if (rng.next() < 1 - Math.exp(-YOUNG_HOUR * hours)) {
        T.fish.push(newFish(kind, rng));
        T.born++;
        out.young++;
        out.kinds.push(kind);
      }
    }
  }
  return out;
}

// One fish for a short time (dt, in seconds).
function moveFish(T, f, dt, rng) {
  const K = KINDS[f.kind], w = shapeOf(f).length, most = RIGHT - w + 1;
  // A fish with room for more goes for the nearest flake in the water.
  let food = null, near = 1e9;
  if (f.fed < FULL) {
    for (let i = 0; i < T.flakes.length; i++) {
      const k = T.flakes[i];
      if (k.y < SURFACE) continue;                      // not in the water yet
      const far = Math.abs(k.x - (f.x + (w - 1) / 2)) + 2 * Math.abs(k.y - f.y);
      if (far < near) { near = far; food = k; }
    }
  }
  if (food) {
    const dy = food.y - f.y;
    if (food.x >= f.x - 1 && food.x <= f.x + w && Math.abs(dy) < 0.75) {
      // Close enough: eaten.
      T.flakes.splice(T.flakes.indexOf(food), 1);
      f.fed = Math.min(1, f.fed + FLAKE_FOOD);
      T.eaten++;
    } else {
      // Turn towards it if it is ahead or behind, and swim; rise or sink to it.
      if (food.x < f.x - 0.5) f.dir = -1;
      else if (food.x > f.x + w - 0.5) f.dir = 1;
      const mouth = f.dir > 0 ? f.x + w - 1 : f.x, gap = Math.abs(food.x - mouth);
      if (food.x < f.x - 0.5 || food.x > f.x + w - 0.5) f.x += f.dir * Math.min(gap, K.speed * CHASE * dt);
      f.y += clamp(dy, -RISE * 2 * dt, RISE * 2 * dt);
    }
  } else {
    // Nothing to eat: swim along, and now and then turn or change depth.
    // A sulking fish sinks to the bottom and hardly moves.
    const sulk = isSulking(T, f);
    f.x += f.dir * K.speed * (sulk ? SULK_SPEED : 1) * dt;
    f.y += clamp((sulk ? FLOOR : f.wantY) - f.y, -RISE * dt, RISE * dt);
    f.turnIn -= dt;
    if (f.turnIn <= 0) {
      f.turnIn = 3 + rng.next() * 6;
      if (rng.next() < 0.3) f.dir = -f.dir;
      f.wantY = clamp(homeY(f.kind) + (rng.next() - 0.5) * 4, TOP, FLOOR);
    }
  }
  // It turns at the glass.
  if (f.x <= LEFT) { f.x = LEFT; f.dir = 1; }
  else if (f.x >= most) { f.x = most; f.dir = -1; }
  f.y = clamp(f.y, TOP, FLOOR);
}

// A short time passes in the water (dt, in seconds): flakes sink and fish
// swim. Hunger, growth and the rest belong to passTime.
function step(T, dt, rng) {
  let kept = 0;
  for (let i = 0; i < T.flakes.length; i++) {
    const k = T.flakes[i];
    k.y += SINK * dt;
    if (k.y > SURFACE) k.x = clamp(k.x + Math.sin(k.y * 2 + k.sway) * 0.6 * dt, LEFT, RIGHT);
    if (k.y < FLOOR + 0.5) T.flakes[kept++] = k;
    else T.clean = Math.max(0, T.clean - WASTE);        // it reached the gravel uneaten
  }
  T.flakes.length = kept;
  for (let i = 0; i < T.fish.length; i++) moveFish(T, T.fish[i], dt, rng);
}

// What to keep in a save: everything, with the numbers rounded.
function toSave(T) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return {
    v: 1, shells: T.shells, clean: r(T.clean), bank: r(T.bank), pick: T.pick, sold: T.sold, born: T.born, eaten: T.eaten, last: T.last,
    fish: T.fish.map((f) => ({ kind: f.kind, fed: r(f.fed), growth: r(f.growth), x: r(f.x), y: r(f.y), dir: f.dir })),
    flakes: T.flakes.map((k) => ({ x: r(k.x), y: r(k.y) })),
  };
}

// A save made safe to use. Every number is checked. If it is not a tank
// at all, or has no fish that make sense, a fresh small tank is given.
function normalise(saved, now, rng) {
  if (!saved || typeof saved !== "object" || !Array.isArray(saved.fish)) return freshTank(now, rng);
  const num = (v, lo, hi, or) => (typeof v === "number" && isFinite(v) ? clamp(v, lo, hi) : or);
  const whole = (v, lo, hi, or) => Math.floor(num(v, lo, hi, or));
  const fish = [];
  saved.fish.forEach((s) => {
    if (fish.length >= MOST_FISH || !s || typeof s !== "object" || !Number.isInteger(s.kind) || !KINDS[s.kind]) return;
    const f = newFish(s.kind, rng, num(s.fed, 0, 1, 0.5), num(s.growth, 0, 1, 0));
    f.dir = s.dir === -1 ? -1 : s.dir === 1 ? 1 : f.dir;
    f.x = num(s.x, LEFT, RIGHT - shapeOf(f).length + 1, f.x);
    f.y = num(s.y, TOP, FLOOR, f.y);
    fish.push(f);
  });
  if (!fish.length) return freshTank(now, rng);
  const flakes = [];
  if (Array.isArray(saved.flakes)) saved.flakes.forEach((k) => {
    if (flakes.length < MOST_FLAKES && k && typeof k === "object" && typeof k.x === "number" && typeof k.y === "number" && isFinite(k.x) && isFinite(k.y)) flakes.push({ x: clamp(k.x, LEFT, RIGHT), y: clamp(k.y, -FLAKES_A_FEED, FLOOR), sway: rng.next() * 6.28 });
  });
  return {
    v: 1, fish, flakes,
    shells: whole(saved.shells, 0, MOST_SHELLS, 0),
    clean: num(saved.clean, 0, 1, 1),
    bank: num(saved.bank, 0, 1, 0),
    pick: whole(saved.pick, 0, KINDS.length - 1, 0),
    sold: whole(saved.sold, 0, 1e9, 0), born: whole(saved.born, 0, 1e9, 0), eaten: whole(saved.eaten, 0, 1e9, 0),
    // A time in the future (the clock was changed) counts as now.
    last: typeof saved.last === "number" && isFinite(saved.last) && saved.last > 0 && saved.last <= now ? saved.last : now,
  };
}

// "3h 05m" or "12m" for a number of seconds.
function spanText(seconds) {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60);
  return h ? h + "h " + String(m).padStart(2, "0") + "m" : m + "m";
}

// What to say about the time away, or "" if it was under a minute.
function awayText(got) {
  if (!got || got.seconds < 60) return "";
  const parts = [];
  if (got.shells) parts.push("+" + got.shells + " shells");
  if (got.young) parts.push(got.young + " young");
  if (got.grown) parts.push(got.grown + " grew up");
  return "away " + spanText(got.seconds) + ": " + (parts.length ? parts.join(", ") : "nothing new");
}

export const rules = {
  WIDE, HIGH, LEFT, RIGHT, SURFACE, TOP, FLOOR, GRAVEL, BASE, MOST_FISH, MOST_FLAKES, FLAKES_A_FEED, MOST_SHELLS, AWAY_CAP, CHUNK,
  HUNGRY_S, FLAKE_FOOD, FULL, SULK_BELOW, WELL_FED, MURK_HOUR, MURK_FISH_HOUR, WASTE, MURKY, CLEAN_ENOUGH, SHELLS_HOUR, YOUNG_HOUR, SINK, RISE, CHASE, SULK_SPEED, KINDS,
  isGrown, shapeOf, homeY, isSulking, newFish, freshTank, feed, buy, sell, clean, pairReady, murkPerHour, passTime, moveFish, step, toSave, normalise, spanText, awayText,
};

// ---------------------------------------------------------------- drawing
const ROWS = 21;
const ROW_WATER = 1, TANK_TOP = 2;       // rows 2 to 17 are the tank
const ROW_SAYS = TANK_TOP + HIGH, ROW_KINDS = ROW_SAYS + 1, ROW_BUTTONS = ROW_KINDS + 1;
const TICK_MS = 66;                      // fifteen pictures a second is plenty for fish
const SAVE_EVERY_MS = 10000, SAYS_MS = 8000, AWAY_SAYS_MS = 20000;
const BUTTONS = ["feed", "add", "sell", "clean"];
const BUTTON_COL = [1, 8, 24, 43];       // where each button starts; the marker goes just before it
const COLOUR = { wave: "#5a9fd4", weed: "#5fbf7a", gravel: "#d8b877", flake: "#ffb86b", bubble: "#cdeeff", murk: "#8f9a6a" };
const WEEDS = [{ x: 5, high: 4 }, { x: 8, high: 2 }, { x: 39, high: 5 }, { x: 43, high: 3 }];
const BUBBLES_AT = 30;                   // the column the bubbles rise in
// The gravel and the specks of murk are the same every time.
const GRAVEL_TEXT = (() => { const r = seeded("tank keeper gravel"); let s = ""; for (let x = LEFT; x <= RIGHT; x++) s += r.pick([".", ":", ",", ".", "o"]); return s; })();
const SPECKS = (() => { const r = seeded("tank keeper murk"), list = []; for (let i = 0; i < 70; i++) list.push({ x: LEFT + r.int(RIGHT - LEFT + 1), y: TOP + r.int(FLOOR - TOP + 1), ch: r.pick([".", ",", "'"]) }); return list; })();

let screen = null, timer = null, rng = null;
let T = null;                            // the tank: everything that is saved
let view = null;

// focus: which button the arrow keys are on. t: a clock for the weed and
// the bubbles, which stands still while paused. down: the keys that are
// held, so that a held key is only counted once.
function freshView(now) {
  return { down: {}, focus: 0, says: "", saysUntil: 0, paused: false, lastTick: now, lastSave: now, t: 0 };
}

function say(text, now, ms = SAYS_MS) {
  view.says = text;
  view.saysUntil = now + ms;
}

function keep() {
  save(SAVE, toSave(T));
}

// Count the real time since T.last, and say so if it was a minute or more.
function catchUp(now, tell) {
  const got = passTime(T, (now - T.last) / 1000, rng);
  T.last = now;
  if (tell && awayText(got)) say(awayText(got), now, AWAY_SAYS_MS);
  return got;
}

function act(name, now, col) {
  if (!T || view.paused) return;
  const K = KINDS[T.pick];
  if (name === "feed" || name === "water") {
    const where = name === "water" ? col : 8 + rng.int(34);
    if (!feed(T, where, rng)) say("that is plenty of food for now", now);
  } else if (name === "add") {
    const how = buy(T, T.pick, rng);
    say(how === "ok" ? "a young " + K.id + " joins the tank" : how === "full" ? "the tank is full: it holds " + MOST_FISH + " fish" : "a " + K.id + " costs " + K.cost + " shells", now);
  } else if (name === "sell") {
    const how = sell(T, T.pick);
    say(how === "ok" ? "sold a grown " + K.id + " for " + K.sells + " shells" : how === "last" ? "the tank needs at least one fish in it" : "no grown " + K.id + " to sell yet", now);
  } else if (name === "clean") {
    say(clean(T) ? "the water is clear again" : "the water is clear already", now);
  } else if (name.indexOf("kind:") === 0) {
    T.pick = clamp(Math.floor(Number(name.slice(5)) || 0), 0, KINDS.length - 1);
  } else return;
  keep();
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  // Never try to catch up more than a tenth of a second of swimming after a stall.
  const dt = Math.min(100, Math.max(0, now - view.lastTick)) / 1000;
  view.lastTick = now;
  view.t += dt;
  step(T, dt, rng);
  // Hunger, growth and the rest go by the real clock, about once a second.
  if (now - T.last >= 1000) {
    const got = catchUp(now, false);
    if (got.young) say("new in the tank: a young " + KINDS[got.kinds[0]].id, now);
    else if (got.grown) say("one of the fish has grown up", now);
  } else if (now < T.last) T.last = now;                // the clock was put back
  if (now - view.lastSave >= SAVE_EVERY_MS) { keep(); view.lastSave = now; }
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "TANK KEEPER", "shells " + T.shells + "  fish " + T.fish.length + " of " + MOST_FISH);
  const sulking = T.fish.filter((f) => isSulking(T, f)).length, peckish = T.fish.filter((f) => f.fed < 0.5).length;
  screen.line(ROW_WATER, "water " + Math.round(T.clean * 100) + "% clear" + (T.clean < MURKY ? ": murky" : ""),
    sulking ? sulking + " sulking" : peckish ? peckish + " peckish" : "all content", true);

  // The glass, the surface, the gravel and the base.
  const beat = Math.floor(view.t * 2);
  for (let y = SURFACE; y <= GRAVEL; y++) { screen.put(0, TANK_TOP + y, "|", true); screen.put(WIDE - 1, TANK_TOP + y, "|", true); }
  for (let x = LEFT; x <= RIGHT; x++) screen.put(x, TANK_TOP + SURFACE, (x + beat) % 4 < 2 ? "~" : "-", COLOUR.wave);
  screen.put(LEFT, TANK_TOP + GRAVEL, GRAVEL_TEXT, COLOUR.gravel);
  screen.put(0, TANK_TOP + BASE, "+" + "-".repeat(WIDE - 2) + "+", true);

  // Murk: the less clear the water, the more specks hang in it.
  const specks = Math.round((1 - T.clean) * SPECKS.length);
  for (let i = 0; i < specks; i++) screen.put(SPECKS[i].x, TANK_TOP + SPECKS[i].y, SPECKS[i].ch, COLOUR.murk);
  // Weed that sways, and a string of bubbles.
  WEEDS.forEach((w) => { for (let i = 0; i < w.high; i++) screen.put(w.x, TANK_TOP + FLOOR - i, (i + beat) % 2 ? "(" : ")", COLOUR.weed); });
  for (let k = 0; k < 3; k++) {
    const y = FLOOR - ((view.t * 2.5 + k * 4.3) % (FLOOR - TOP + 1));
    screen.put(BUBBLES_AT + (Math.floor(y) % 2), TANK_TOP + Math.floor(y), k === 1 ? "." : "o", COLOUR.bubble);
  }
  // Food, then the fish in front of everything. A sulking fish is dim.
  T.flakes.forEach((k) => { if (k.y >= SURFACE) screen.put(Math.round(k.x), TANK_TOP + Math.floor(k.y), ",", COLOUR.flake); });
  T.fish.forEach((f) => screen.put(Math.round(f.x), TANK_TOP + Math.round(f.y), shapeOf(f), isSulking(T, f) ? true : KINDS[f.kind].colour));
  screen.area("water", LEFT, TANK_TOP + SURFACE, RIGHT - LEFT + 1, FLOOR + 1);

  const K = KINDS[T.pick], mine = T.fish.filter((f) => f.kind === T.pick), grown = mine.filter(isGrown).length;
  if (view.paused) screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
  else if (now < view.saysUntil) screen.put(0, ROW_SAYS, view.says);
  else if (T.clean < MURKY) screen.put(0, ROW_SAYS, "the water is murky: clean it and they perk up", true);
  else if (T.fish.some((f) => f.fed < SULK_BELOW)) screen.put(0, ROW_SAYS, "hungry fish sulk at the bottom: feed them", true);
  else screen.put(0, ROW_SAYS, K.id + ": " + mine.length + " here, " + grown + " grown. click the water to feed", true);

  // The kinds to choose from, each in its own colour, with what one costs.
  let col = 0;
  KINDS.forEach((k, i) => {
    const text = i === T.pick ? "[" + k.id + " " + k.cost + "]" : " " + k.id + " " + k.cost + " ";
    screen.button("kind:" + i, col, ROW_KINDS, text, k.colour);
    col += text.length + 2;
  });
  // The buttons. The marker shows which one Space presses.
  const full = T.fish.length >= MOST_FISH;
  const words = ["feed", "add " + K.id + " (" + K.cost + ")", "sell " + K.id + " (+" + K.sells + ")", "clean"];
  const faint = [false, full || T.shells < K.cost, grown === 0 || T.fish.length <= 1, T.clean >= 0.995];
  BUTTONS.forEach((name, i) => {
    if (view.focus === i) screen.put(BUTTON_COL[i] - 1, ROW_BUTTONS, ">");
    screen.button(name, BUTTON_COL[i], ROW_BUTTONS, words[i], faint[i]);
  });
  screen.flush();
}

export const tankKeeper = {
  id: "tank-keeper",
  title: "Tank Keeper",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    T = normalise(load(SAVE, null), now, rng);
    view = freshView(now);
    catchUp(now, true);          // the time the game was closed
    keep();
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const at = Date.now(); if (name) act(name, at, col); draw(at); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (screen && T && view) {
      // If it was paused, the time it was paused from still stands.
      if (!view.paused) catchUp(Date.now(), false);
      keep();
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the picture stands still. The hours go on
  // passing for the fish, just as when the game is closed.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    catchUp(now, false);
    keep();
    view.paused = true;
    view.down = {};
    draw(now);
  },

  // You are back: the time away is counted, and the fish swim on.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    catchUp(now, true);
    keep();
    view.lastTick = now;
    view.lastSave = now;
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // Left and right move the marker along the buttons and Space or Enter
  // presses the one it is on (it starts on "feed"). Up and down, or 1 to
  // 4, choose the kind of fish. F, A, S and C are feed, add, sell, clean.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    // A held key repeats. The arrows may; any other key counts once until
    // it is let go, so holding one does not buy or sell fish after fish.
    if (name !== "left" && name !== "right" && name !== "up" && name !== "down") {
      if (view.down[name]) return;
      view.down[name] = true;
    }
    if (name === "left") view.focus = (view.focus + BUTTONS.length - 1) % BUTTONS.length;
    else if (name === "right") view.focus = (view.focus + 1) % BUTTONS.length;
    else if (name === "up") act("kind:" + ((T.pick + KINDS.length - 1) % KINDS.length), now);
    else if (name === "down") act("kind:" + ((T.pick + 1) % KINDS.length), now);
    else if (name === "space" || name === "enter") act(BUTTONS[view.focus], now);
    else if (name >= "1" && name <= String(KINDS.length)) act("kind:" + (Number(name) - 1), now);
    else if (name === "f") act("feed", now);
    else if (name === "a") act("add", now);
    else if (name === "s") act("sell", now);
    else if (name === "c") act("clean", now);
    else return;
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.down[name];
  },

  peek: () => ({ T, view, screen, tick, timer }),
  // For the checks: swap in a tank.
  poke(next) { T = next; },
};
