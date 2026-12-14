// Mine Shaft: an idle digging game made of text.
//
// Click the rock (or press Space) to dig straight down, a metre at a time.
// Rock gets harder the deeper you go, and some of it holds ore. Coins from
// rubble and ore pay for a better pick, for diggers who dig by themselves
// (also while the game is closed), and for better drills for them.
//
// What is in the ground is worked out from the depth and a secret number
// kept in the save, so the rock below you is already decided and can be
// drawn before you reach it.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "mineShaft_v1";

// ------------------------------------------------------------------ rules
const AWAY_CAP_S = 8 * 3600;        // the diggers work 8 hours without you, no more
const ORE_CHANCE = 0.2;             // how much of the rock holds ore
const DIG_GAP_MS = 100;             // the fastest the pick can swing

// The ground, from the top down. block: what solid rock is drawn with.
// wall: what the sides of the shaft are drawn with.
const LAYERS = [
  { from: 0, name: "soil", block: "░", wall: ". , " },
  { from: 25, name: "clay", block: "░", wall: "~ - " },
  { from: 50, name: "sandstone", block: "▒", wall: ": .:" },
  { from: 80, name: "limestone", block: "▒", wall: "= -=" },
  { from: 120, name: "granite", block: "▓", wall: "#%+ " },
  { from: 170, name: "basalt", block: "▓", wall: "@&# " },
  { from: 230, name: "deep rock", block: "█", wall: "X#%+" },
  { from: 300, name: "the old dark", block: "█", wall: "#X@%" },
];

// Ore. from: the depth it first turns up at. worth: how many times the
// rock's hardness it sells for. Deeper kinds are rarer.
const ORES = [
  { id: "copper", from: 0, worth: 1, mark: "c", colour: "#ff9340" },
  { id: "iron", from: 15, worth: 2, mark: "i", colour: "#c9d3dd" },
  { id: "silver", from: 40, worth: 3, mark: "s", colour: "#ffffff" },
  { id: "gold", from: 80, worth: 5, mark: "g", colour: "#ffd84d" },
  { id: "ruby", from: 130, worth: 8, mark: "r", colour: "#ff6470" },
  { id: "diamond", from: 200, worth: 12, mark: "d", colour: "#7fd4ff" },
];

// The three things coins can buy. first: what the first one costs.
// grows: how many times dearer each next one is.
// (These numbers were tuned with a simulation: a player who looks in twice
// a day reaches granite on the first day, deep rock in about a week, and
// the last kind of ground in about a month.)
const SHOP = [
  { id: "pick", name: "better pick", first: 15, grows: 1.7 },
  { id: "diggers", name: "hire a digger", first: 50, grows: 1.5 },
  { id: "drills", name: "better drills", first: 400, grows: 2.5 },
];

// Four whole numbers in, one number from 0 up to 1 out. The same four
// always give the same answer.
function mix(a, b, c, d) {
  let h = 0x9e3779b9 ^ a;
  h = (Math.imul(h ^ (h >>> 15), 0x85ebca6b) + b) | 0;
  h = (Math.imul(h ^ (h >>> 13), 0xc2b2ae35) + c) | 0;
  h = (Math.imul(h ^ (h >>> 16), 0x27d4eb2f) + d) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x165667b1);
  h ^= h >>> 13;
  h = Math.imul(h, 0x9e3779b1);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// How many hits' worth of rock one metre is, at a depth.
const hardness = (depth) => Math.ceil(4 * Math.pow(1.08, depth));

function layerAt(depth) {
  let at = 0;
  LAYERS.forEach((l, i) => { if (depth >= l.from) at = i; });
  return { ...LAYERS[at], index: at, next: LAYERS[at + 1] || null };
}

// The ore in the metre at this depth, or null if it is plain rock.
function oreAt(seed, depth) {
  if (mix(seed, depth, 1, 0) >= ORE_CHANCE) return null;
  const kinds = ORES.filter((o) => depth >= o.from);
  const r = mix(seed, depth, 2, 0);
  return kinds[Math.floor(r * r * kinds.length)];
}

// Coins for digging out the metre at this depth: a little for the rubble,
// and much more if there is ore in it.
function coinsAt(seed, depth) {
  const h = hardness(depth), ore = oreAt(seed, depth);
  return Math.ceil(h / 8) + (ore ? h * ore.worth : 0);
}

// (The "level + 1" makes sure every upgrade is a real step up.)
const pickPower = (level) => Math.max(level + 1, Math.ceil(Math.pow(1.4, level)));
const drillPower = (level) => Math.max(level + 1, Math.ceil(Math.pow(1.6, level)));
// What all the diggers together dig in a second.
const digRate = (s) => s.diggers * drillPower(s.drills);

function costOf(s, id) {
  const item = SHOP.find((x) => x.id === id);
  return item ? Math.round(item.first * Math.pow(item.grows, s[id])) : null;
}

function buy(s, id) {
  const cost = costOf(s, id);
  if (cost === null || s.coins < cost) return false;
  s.coins -= cost;
  s[id]++;
  return true;
}

function blank(now, seed) {
  return { v: 1, seed: seed >>> 0, depth: 0, left: hardness(0), coins: 0, pick: 0, diggers: 0, drills: 0, earned: 0, last: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now, seed) {
  const s = blank(now, seed);
  if (!saved || typeof saved !== "object" || !Number.isInteger(saved.seed) || saved.seed < 0) return s;
  s.seed = saved.seed >>> 0;
  const whole = (v, max) => (Number.isInteger(v) && v >= 0 ? Math.min(v, max) : 0);
  s.depth = whole(saved.depth, 2000);
  s.pick = whole(saved.pick, 200);
  s.diggers = whole(saved.diggers, 200);
  s.drills = whole(saved.drills, 200);
  const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : 0);
  s.coins = Math.floor(num(saved.coins));
  s.earned = Math.max(s.coins, Math.floor(num(saved.earned)));
  const h = hardness(s.depth);
  s.left = num(saved.left) > 0 && saved.left <= h ? saved.left : h;
  if (typeof saved.last === "number" && saved.last > 0 && saved.last <= now) s.last = saved.last;
  return s;
}

// The current metre has been dug out: collect it and move down one.
// Gives { coins, ore, layer }: layer is set when a new kind of ground starts.
function breakThrough(s) {
  const ore = oreAt(s.seed, s.depth), coins = coinsAt(s.seed, s.depth), before = layerAt(s.depth).index;
  s.coins += coins;
  s.earned += coins;
  s.depth++;
  s.left = hardness(s.depth);
  const after = layerAt(s.depth);
  return { coins, ore, layer: after.index > before ? after : null };
}

// One swing of your pick. It can finish the metre you are on, but never
// carries over into the next. Gives null, or what breaking through gave.
function hit(s) {
  s.left -= pickPower(s.pick);
  return s.left <= 0 ? breakThrough(s) : null;
}

// The diggers work for this many seconds. Gives { metres, coins, ores }.
function digFor(s, seconds) {
  const rate = digRate(s), out = { metres: 0, coins: 0, ores: 0, layer: null };
  if (!(rate > 0) || !(seconds > 0)) return out;
  let power = rate * seconds;
  while (power > 0 && out.metres < 20000) {
    if (power < s.left) { s.left -= power; break; }
    power -= s.left;
    const got = breakThrough(s);
    out.metres++;
    out.coins += got.coins;
    if (got.ore) out.ores++;
    if (got.layer) out.layer = got.layer;
  }
  return out;
}

// The diggers' work while the game was not being watched (8 hours at most).
function away(s, now) {
  const seconds = Math.min(AWAY_CAP_S, Math.max(0, (now - s.last) / 1000));
  s.last = now;
  return { seconds, ...digFor(s, seconds) };
}

// Big numbers written short: 950, 12.3k, 4.56M, 7.89B.
// (Capital M, so a million is not mistaken for metres.)
function short(n) {
  n = Math.floor(n);
  if (n < 10000) return String(n);
  if (n >= 1e18) return n.toExponential(1).replace("+", "");
  const units = [[1e15, "Q"], [1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "k"]];
  for (const [size, letter] of units) {
    if (n >= size) {
      const v = n / size;
      return (v >= 100 ? Math.floor(v) : v >= 10 ? Math.floor(v * 10) / 10 : Math.floor(v * 100) / 100) + letter;
    }
  }
  return String(n);
}

export const rules = {
  AWAY_CAP_S, ORE_CHANCE, DIG_GAP_MS, LAYERS, ORES, SHOP,
  mix, hardness, layerAt, oreAt, coinsAt, pickPower, drillPower, digRate, costOf, buy, blank, normalise, breakThrough, hit, digFor, away, short,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const VIEW_TOP = 3, VIEW_ROWS = 9, ABOVE = 3;      // three dug metres show above the one being dug
const ROW_ABOUT = 12, ROW_SAYS = 13, ROW_SHOP = 15;
const WALL_L = 7, SHAFT = 18, WALL_R = 27, WALL_W = 11, SHAFT_W = 9, NOTE = 39;
const WALL_LOOK = "rgba(255,255,255,.3)", ROCK_LOOK = "rgba(255,255,255,.55)", GRASS = "#7fdc5a";
const TICK_MS = 250;

let screen = null, timer = null;
let S = null;
let view = null;

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

// Tell the player what a metre gave, if it is worth telling.
function tell(got, now) {
  if (!got) return;
  if (got.layer) say("you have reached the " + got.layer.name.replace(/^the /, ""), now);
  else if (got.ore) say("found " + got.ore.id + ": " + short(got.coins) + " coins", now);
}

function sayAway(gone, now) {
  if (gone.metres > 0) say("the diggers dug " + gone.metres + " m and earned " + short(gone.coins) + " coins", now);
}

function act(name, now) {
  if (!S || view.paused) return;
  if (name === "dig") {
    if (now - view.lastDig < DIG_GAP_MS) return;
    view.lastDig = now;
    view.swingUntil = now + 160;
    tell(hit(S), now);
  } else if (name.indexOf("buy:") === 0) {
    const item = SHOP.find((x) => x.id === name.slice(4));
    if (!item) return;
    const cost = costOf(S, item.id);
    if (buy(S, item.id)) {
      say(item.id === "pick" ? "your pick now hits for " + short(pickPower(S.pick))
        : item.id === "diggers" ? "you now have " + S.diggers + (S.diggers === 1 ? " digger" : " diggers")
        : "each digger now digs " + short(drillPower(S.drills)) + " a second", now);
    } else say("that costs " + short(cost) + " coins", now);
  } else return;
  S.last = now;
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  const got = digFor(S, Math.min(5000, Math.max(0, now - view.lastTick)) / 1000);
  view.lastTick = now;
  if (got.layer) say("you have reached the " + got.layer.name.replace(/^the /, ""), now);
  S.last = now;
  if (now - view.lastSave >= 15000) { save(SAVE, S); view.lastSave = now; }
  draw(now);
}

// One metre of the picture. depth -1 is the grass at the top.
function drawMetre(row, depth, now) {
  if (depth < -1) return;
  if (depth === -1) {
    screen.put(WALL_L, row, "\"'\"'\"'\"'\"'\"", GRASS);
    screen.put(WALL_R, row, "\"'\"'\"'\"'\"'\"", GRASS);
    // Before the first metre is dug you stand on the grass.
    if (S.depth > 0) screen.put(SHAFT + 3, row, "|=|", true);
    else screen.put(SHAFT + 3, row, now < view.swingUntil ? "o_" : "o/");
    return;
  }
  const layer = layerAt(depth), label = depth + " m";
  screen.put(6 - label.length, row, label, depth !== S.depth);
  let left = "", right = "";
  for (let x = 0; x < WALL_W; x++) {
    left += layer.wall[Math.floor(mix(S.seed, depth, 7, x) * layer.wall.length)];
    right += layer.wall[Math.floor(mix(S.seed, depth, 8, x) * layer.wall.length)];
  }
  screen.put(WALL_L, row, left, WALL_LOOK);
  screen.put(WALL_R, row, right, WALL_LOOK);
  const ore = oreAt(S.seed, depth);
  if (depth < S.depth) {
    // Already dug: the ladder, and you on the last rung with your pick.
    if (depth === S.depth - 1) screen.put(SHAFT + 3, row, now < view.swingUntil ? "o_" : "o/");
    else screen.put(SHAFT + 3, row, "|=|", true);
  } else if (depth === S.depth) {
    // The metre being dug: it wears away from both ends as it weakens.
    const h = hardness(depth), cells = Math.max(1, Math.ceil(S.left / h * SHAFT_W)), start = Math.floor((SHAFT_W - cells) / 2);
    screen.put(SHAFT + start, row, layer.block.repeat(cells));
    if (ore) screen.put(SHAFT + 4, row, ore.mark, ore.colour);
    screen.put(NOTE, row, (short(Math.ceil(S.left)) + " left").slice(0, 11), true);
  } else {
    screen.put(SHAFT, row, layer.block.repeat(SHAFT_W), ROCK_LOOK);
    if (ore) {
      screen.put(SHAFT + 4, row, ore.mark, ore.colour);
      screen.put(NOTE, row, ore.id, ore.colour);
    }
  }
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "MINE SHAFT", "depth " + S.depth + " m   coins " + short(S.coins));
  const layer = layerAt(S.depth), rate = digRate(S);
  const where = layer.name + (layer.next ? ". next: " + layer.next.name + " at " + layer.next.from + " m" : "");
  screen.put(0, 1, where, true);
  const auto = rate ? "diggers: " + short(rate) + " a second" : "";
  if (where.length + auto.length < screen.cols) screen.put(screen.cols - auto.length, 1, auto, true);

  for (let i = 0; i < VIEW_ROWS; i++) drawMetre(VIEW_TOP + i, S.depth - ABOVE + i, now);
  screen.area("dig", 0, VIEW_TOP, screen.cols, VIEW_ROWS);

  const ore = oreAt(S.seed, S.depth);
  screen.put(0, ROW_ABOUT, "this metre: " + layer.name + (ore ? " with " + ore.id : "") + ", worth " + short(coinsAt(S.seed, S.depth)), true);
  let says;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else if (S.depth === 0 && S.earned === 0) says = "click the rock, or press Space, to dig";
  else says = "";
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), true);

  SHOP.forEach((item, i) => {
    const row = ROW_SHOP + i, cost = costOf(S, item.id), dim = S.coins < cost;
    const now2 = item.id === "pick" ? "hits " + short(pickPower(S.pick)) + " > " + short(pickPower(S.pick + 1))
      : item.id === "diggers" ? "you have " + S.diggers
      : "each digs " + short(drillPower(S.drills)) + " > " + short(drillPower(S.drills + 1));
    const price = short(cost) + " coins";
    screen.put(0, row, (i + 1) + " " + item.name, dim);
    screen.put(17, row, now2, true);
    screen.put(screen.cols - price.length, row, price, dim);
    screen.area("buy:" + item.id, 0, row, screen.cols);
  });
  screen.flush();
}

export const mineShaft = {
  id: "mine-shaft",
  title: "Mine Shaft",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    S = normalise(load(SAVE, null), now, fresh().int(2147483647));
    view = { says: "", saysUntil: 0, swingUntil: 0, lastDig: 0, lastTick: now, lastSave: now, paused: false };
    sayAway(away(S, now), now);
    save(SAVE, S);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { if (name) act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) {
      if (!view || !view.paused) S.last = Date.now();
      save(SAVE, S);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The diggers carry on, as when the game is closed.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    S.last = now;
    save(SAVE, S);
    view.paused = true;
    draw(now);
  },

  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    sayAway(away(S, now), now);
    save(SAVE, S);
    view.lastTick = now;
    view.lastSave = now;
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // Space or Enter swings the pick. 1, 2 and 3 buy from the shop.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "space" || name === "enter") act("dig", now);
    else if (name >= "1" && name <= String(SHOP.length)) act("buy:" + SHOP[Number(name) - 1].id, now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer }),
};
