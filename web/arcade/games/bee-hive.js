// Bee Hive: an idle game made of text.
//
// The bees fly out to the flowers and fill the comb with honey, whether the
// game is open or not. But the comb only holds so much: when it is full
// they stop. So you come back, take the honey (click the hive or press
// Space), and spend it on more bees, a bigger comb, more flowers, or royal
// jelly. A bigger comb means you can stay away longer; more bees means it
// fills sooner.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";

const SAVE = "beeHive_v1";

// ------------------------------------------------------------------ rules
const BEE_RATE = 0.05;              // honey a second from one bee: 3 a minute
const FIRST_BEES = 3, FIRST_COMB = 30;
const COMB_GROWS = 1.5;             // each bigger comb holds this many times more
const FLOWER_ADDS = 0.5;            // each planting adds this much to what a bee brings

// What honey can buy. first: what the first one costs. grows: how many
// times dearer each next one is.
// (These numbers were tuned with a simulation: looking in twice a day it is
// a "small hive" on day two and the last kind after about a month; six
// times a day, after about twelve days.)
const SHOP = [
  { id: "bees", name: "another bee", does: "one more gatherer", first: 10, grows: 1.2 },
  { id: "comb", name: "bigger comb", does: "holds half again", first: 20, grows: 1.6 },
  { id: "flowers", name: "plant flowers", does: "each bee brings more", first: 60, grows: 1.7 },
  { id: "jelly", name: "royal jelly", does: "bees work double", first: 500, grows: 6 },
];

// What the hive is called, by how much honey has ever been taken from it.
const RANKS = [
  { from: 0, name: "wild swarm" },
  { from: 200, name: "small hive" },
  { from: 10000, name: "busy hive" },
  { from: 200000, name: "apiary" },
  { from: 4e6, name: "honey farm" },
  { from: 8e7, name: "golden meadow" },
];

const capOf = (s) => Math.round(FIRST_COMB * Math.pow(COMB_GROWS, s.comb));
// Honey a second, from all the bees together.
const rateOf = (s) => s.bees * BEE_RATE * (1 + FLOWER_ADDS * s.flowers) * Math.pow(2, s.jelly);
// Seconds until the comb is full (0 when it is).
const fullIn = (s) => { const room = capOf(s) - s.honey; return room <= 0 ? 0 : room / rateOf(s); };

function costOf(s, id) {
  const item = SHOP.find((x) => x.id === id);
  const have = id === "bees" ? s.bees - FIRST_BEES : s[id];
  return item ? Math.ceil(item.first * Math.pow(item.grows, have)) : Infinity;
}

function buy(s, id) {
  const cost = costOf(s, id);
  if (!isFinite(cost) || s.jars < cost) return false;
  s.jars -= cost;
  s[id]++;
  return true;
}

// The bees working for some seconds. They stop when the comb is full.
// Gives how much they made.
function gather(s, seconds) {
  const made = Math.max(0, Math.min(capOf(s) - s.honey, rateOf(s) * Math.max(0, seconds)));
  s.honey += made;
  return made;
}

// Take the honey out of the comb. Gives how much there was.
function harvest(s) {
  const got = s.honey;
  s.jars += got;
  s.taken += got;
  s.honey = 0;
  return got;
}

// Catch up on the time since the save was last touched. There is no limit
// on how long: the comb filling up is the limit.
function away(s, now) {
  const seconds = Math.max(0, (now - s.last) / 1000);
  s.last = now;
  const made = gather(s, seconds);
  return { seconds, made, full: s.honey >= capOf(s) };
}

function rankOf(taken) {
  let i = 0;
  while (i + 1 < RANKS.length && taken >= RANKS[i + 1].from) i++;
  return { ...RANKS[i], next: RANKS[i + 1] || null };
}

// How long, in a few characters: "40 s", "12 min", "3.5 h", "2 days".
function span(seconds) {
  if (seconds < 90) return Math.max(1, Math.round(seconds)) + " s";
  if (seconds < 5400) return Math.round(seconds / 60) + " min";
  if (seconds < 36 * 3600) return Math.round(seconds / 360) / 10 + " h";
  return Math.round(seconds / 86400) + " days";
}

// The one thing most worth knowing, in words. "" when there is nothing.
function advice(s) {
  if (s.honey >= capOf(s)) return "the comb is full. press Space to take the honey";
  if (s.taken === 0) return "the bees fill the comb. Space takes the honey";
  const whole = capOf(s) / rateOf(s);
  if (whole < 600) return "an empty comb fills in " + span(whole) + ". a bigger one helps";
  return "";
}

function blank(now) {
  return { v: 1, bees: FIRST_BEES, comb: 0, flowers: 0, jelly: 0, honey: 0, jars: 0, taken: 0, last: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now) {
  const s = blank(now);
  if (!saved || typeof saved !== "object") return s;
  const whole = (v, max) => (Number.isInteger(v) && v >= 0 ? Math.min(v, max) : 0);
  s.bees = Math.max(FIRST_BEES, whole(saved.bees, 500));
  s.comb = whole(saved.comb, 80);
  s.flowers = whole(saved.flowers, 200);
  s.jelly = whole(saved.jelly, 40);
  const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : 0);
  s.honey = Math.min(capOf(s), num(saved.honey));
  s.jars = num(saved.jars);
  s.taken = Math.max(s.jars, num(saved.taken));
  if (typeof saved.last === "number" && saved.last > 0 && saved.last <= now) s.last = saved.last;
  return s;
}

// Big numbers written short: 950, 12.3k, 4.56M, 7.89B.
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
// A rate that may not be whole: 0.7, 12.5, 340, 12.3k.
function amount(v) {
  const one = Math.round(v * 10) / 10;
  return one < 100 && one !== Math.round(one) ? one.toFixed(1) : short(Math.round(v));
}

export const rules = {
  BEE_RATE, FIRST_BEES, FIRST_COMB, COMB_GROWS, FLOWER_ADDS, SHOP, RANKS,
  capOf, rateOf, fullIn, costOf, buy, gather, harvest, away, rankOf, span, advice, blank, normalise, short, amount,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const ROW_ROOF = 3, ROW_COMB = 4, COMB_ROWS = 4, COMB_COLS = 5, ROW_BASE = 8;
const HIVE_L = 3, HIVE_R = 20;                 // the hive's walls
const DOOR = { col: 21, row: 6 };              // where the bees come and go
const ROW_HEADS = 8, ROW_STEMS = 9, ROW_GROUND = 10;
const FLOWER_COLS = [27, 30, 33, 36, 39, 42, 45, 48];
const ROW_COMB_SAYS = 11, ROW_SAYS = 12, ROW_SHOP = 14;
const GOLD = "#ffd84d", AMBER = "#ffb03a", GREEN = "#7fdc5a", DIM = "rgba(255,255,255,.3)", WALL = "rgba(255,255,255,.6)";
const PETALS = ["#ff8fc8", "#ffd84d", "#b89cff", "#ffffff"], HEADS = ["*", "@", "o", "*"];
const TRIP_S = 6;                               // a bee's round trip, in seconds
const TICK_MS = 200;

let screen = null, timer = null;
let S = null;
let view = null;

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

function sayAway(gone, now) {
  if (gone.full && gone.made >= 1) say("the comb filled up while you were away", now);
  else if (gone.made >= 1) say("while you were away the bees made " + short(gone.made) + " honey", now);
}

function act(name, now) {
  if (!S || view.paused) return;
  if (name === "harvest") {
    const before = rankOf(S.taken).name, got = harvest(S), after = rankOf(S.taken).name;
    if (got < 1) { S.jars -= got; S.taken -= got; S.honey = got; say("there is no honey to take yet", now); return; }
    say(after !== before ? "the " + before + " is now " + (/^[aeiou]/.test(after) ? "an " : "a ") + after
      : "you took " + short(got) + " honey from the comb", now);
  } else if (name.indexOf("buy:") === 0) {
    const item = SHOP.find((x) => x.id === name.slice(4));
    if (!item) return;
    const cost = costOf(S, item.id);
    if (buy(S, item.id)) {
      say(item.id === "bees" ? S.bees + " bees now bring " + amount(rateOf(S) * 60) + " honey a minute"
        : item.id === "comb" ? "the comb now holds " + short(capOf(S))
        : item.id === "flowers" ? "more flowers. " + amount(rateOf(S) * 60) + " honey a minute now"
        : "royal jelly. " + amount(rateOf(S) * 60) + " honey a minute now", now);
    } else say("that costs " + short(cost) + " honey", now);
  } else return;
  S.last = now;
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  gather(S, Math.min(5000, Math.max(0, now - view.lastTick)) / 1000);
  view.lastTick = now;
  S.last = now;
  if (now - view.lastSave >= 15000) { save(SAVE, S); view.lastSave = now; }
  draw(now);
}

function drawScene(now) {
  const cap = capOf(S), full = S.honey >= cap;
  // The hive: a roof, a base, two walls, and the comb inside.
  screen.put(HIVE_L, ROW_ROOF, "." + "-".repeat(HIVE_R - HIVE_L - 1) + ".", WALL);
  screen.put(HIVE_L, ROW_BASE, "'" + "-".repeat(HIVE_R - HIVE_L - 1) + "'", WALL);
  for (let r = 0; r < COMB_ROWS; r++) {
    screen.put(HIVE_L, ROW_COMB + r, "|", WALL);
    screen.put(HIVE_R, ROW_COMB + r, ROW_COMB + r === DOOR.row ? ":" : "|", WALL);
  }
  // The comb fills from the bottom row up.
  const cells = COMB_ROWS * COMB_COLS, filled = Math.min(cells, Math.floor((S.honey / cap) * cells + 1e-9));
  for (let i = 0; i < cells; i++) {
    const r = COMB_ROWS - 1 - Math.floor(i / COMB_COLS), c = i % COMB_COLS;
    const col = HIVE_L + 1 + c * 3 + (r % 2), has = i < filled;
    screen.put(col, ROW_COMB + r, has ? "{#}" : "{ }", has ? GOLD : DIM);
  }
  // The meadow: grass along the ground, and flowers standing in it.
  let grass = "";
  for (let col = 23; col < screen.cols; col++) grass += ",.'.\",.'"[(col * 7) % 8];
  screen.put(23, ROW_GROUND, grass, "rgba(127,220,90,.55)");
  const flowers = Math.min(FLOWER_COLS.length, 2 + S.flowers);
  for (let k = 0; k < flowers; k++) {
    screen.put(FLOWER_COLS[k], ROW_HEADS, HEADS[k % 4], PETALS[k % 4]);
    screen.put(FLOWER_COLS[k], ROW_STEMS, "|", GREEN);
  }
  // The bees. With the comb full they sit on the roof and wait.
  const bees = Math.min(8, S.bees);
  for (let i = 0; i < bees; i++) {
    if (full) { screen.put(HIVE_L + 2 + i * 2, ROW_ROOF - 1, "%", AMBER); continue; }
    const p = ((now / 1000 / TRIP_S + i / bees) % 1 + 1) % 1, flowerCol = FLOWER_COLS[i % flowers];
    let col, row, loaded = false;
    if (p < 0.42) { const u = p / 0.42; col = DOOR.col + (flowerCol - DOOR.col) * u; row = DOOR.row + u - Math.sin(u * Math.PI) * 2.6; }
    else if (p < 0.5) { col = flowerCol; row = ROW_HEADS - 1; loaded = true; }
    else if (p < 0.92) { const u = (p - 0.5) / 0.42; col = flowerCol + (DOOR.col - flowerCol) * u; row = ROW_HEADS - 1 - u - Math.sin(u * Math.PI) * 1.4; loaded = true; }
    else continue;                                  // inside, unloading
    screen.put(Math.round(col), Math.max(2, Math.min(ROW_HEADS - 1, Math.round(row))), "%", loaded ? AMBER : GOLD);
  }
  screen.area("harvest", 0, 2, HIVE_R + 3, ROW_BASE - 1);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const rank = rankOf(S.taken), cap = capOf(S), rate = rateOf(S);
  screen.line(0, "BEE HIVE", "honey " + short(S.jars));
  const what = rank.name + (rank.next ? ". next: " + rank.next.name + " at " + short(rank.next.from) : "");
  const speed = "+" + amount(rate * 60) + " a minute";
  screen.put(0, 1, what.length + speed.length < screen.cols ? what : rank.name, true);
  screen.put(screen.cols - speed.length, 1, speed, true);

  drawScene(now);

  const left = fullIn(S), when = left <= 0 ? "full" : "full in " + span(left);
  screen.put(0, ROW_COMB_SAYS, "in the comb: " + short(S.honey) + " of " + short(cap), true);
  screen.put(screen.cols - when.length, ROW_COMB_SAYS, when, left <= 0 ? AMBER : true);
  let says;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else says = advice(S);
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), true);

  SHOP.forEach((item, i) => {
    const row = ROW_SHOP + i, cost = costOf(S, item.id), dim = S.jars < cost, price = short(cost);
    screen.put(0, row, (i + 1) + " " + item.name, dim);
    screen.put(17, row, item.does, true);
    screen.put(38, row, "x" + S[item.id], true);
    screen.put(screen.cols - price.length, row, price, dim);
    screen.area("buy:" + item.id, 0, row, screen.cols);
  });
  screen.flush();
}

export const beeHive = {
  id: "bee-hive",
  title: "Bee Hive",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    S = normalise(load(SAVE, null), now);
    view = { says: "", saysUntil: 0, lastTick: now, lastSave: now, paused: false };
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

  // You left the desktop. The bees carry on, as when the game is closed.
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

  // Space or Enter takes the honey. 1 to 4 buy from the list.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "space" || name === "enter") act("harvest", now);
    else if (name >= "1" && name <= String(SHOP.length)) act("buy:" + SHOP[Number(name) - 1].id, now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer }),
};
