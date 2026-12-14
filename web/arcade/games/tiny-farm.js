// Tiny Farm: an idle game made of text.
//
// A small field of plots. Sow a seed in a plot and it grows in real time,
// from ten minutes for cress to twelve hours for a melon, whether the game
// is open or not. A watered plot grows at full speed and a dry one at half;
// watering lasts four hours. When a crop is ripe it waits to be picked, and
// is sold for coins. Coins buy more plots, better soil, a market stall, a
// sprinkler, and new kinds of seed.
//
// If it is raining outside (the game reads the weather the Weather geeklet
// on this desktop already keeps), the rain waters the field.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { readWeather } from "../files.js";

const SAVE = "tinyFarm_v1";

// ------------------------------------------------------------------ rules
const WET_S = 4 * 3600;             // how long a watering lasts
const DRY_SPEED = 0.5;              // how fast a dry plot grows, next to a wet one
const WIDE = 8, MOST_PLOTS = 16;    // two rows of eight

// The crops. minutes: how long one takes to ripen when kept watered. seed:
// what the seed costs. sells: what the crop sells for. learn: what it costs
// to be able to buy that seed. ripe: how it is drawn when ripe, in two rows.
// (Quick crops make the most coins an hour; slow ones need the least
// looking after.)
const CROPS = [
  { id: "cress", name: "Cress", minutes: 10, seed: 1, sells: 4, learn: 0, colour: "#9be27a", ripe: ["\"\"\"\"", " || "] },
  { id: "radish", name: "Radish", minutes: 30, seed: 3, sells: 11, learn: 15, colour: "#ff6f91", ripe: [" \\/ ", " oo "] },
  { id: "carrot", name: "Carrot", minutes: 60, seed: 5, sells: 19, learn: 60, colour: "#ff9a3c", ripe: [" \\/ ", " VV "] },
  { id: "lettuce", name: "Lettuce", minutes: 120, seed: 8, sells: 33, learn: 200, colour: "#7fdc5a", ripe: [" __ ", "{##}"] },
  { id: "beans", name: "Beans", minutes: 240, seed: 14, sells: 60, learn: 600, colour: "#c5e06a", ripe: [" &8 ", " 8& "] },
  { id: "pumpkin", name: "Pumpkin", minutes: 480, seed: 25, sells: 110, learn: 1800, colour: "#ffb03a", ripe: [" ,_ ", "(@@)"] },
  { id: "melon", name: "Melon", minutes: 720, seed: 35, sells: 155, learn: 5000, colour: "#8fe3a0", ripe: [" ,_ ", "(00)"] },
];
// How a crop is drawn before it is ripe, by how far along it is.
const STAGES = [["    ", " .. "], ["    ", " ,, "], [" ,, ", " || "], [" \\/ ", " || "]];

// What coins can buy. first: what the first one costs. grows: how many
// times dearer each next one is. most: how many you can have.
// (Tuned with a simulation; the pace is given under RANKS.)
const SHOP = [
  { id: "plots", name: "two more plots", first: 20, grows: 1.8, most: (MOST_PLOTS - 4) / 2 },
  { id: "soil", name: "better soil", does: "grows 10% faster", first: 50, grows: 1.9, most: 8 },
  { id: "stall", name: "market stall", does: "sells for 15% more", first: 80, grows: 2, most: 15 },
  { id: "sprinkler", name: "sprinkler", does: "always watered", first: 300, grows: 1, most: 1 },
  { id: "seeds", name: "new seeds", most: CROPS.length - 1 },
];

// What the farm is called, by how much its crops have ever sold for.
const RANKS = [
  { from: 0, name: "window box" },
  { from: 15, name: "vegetable patch" },
  { from: 100, name: "allotment" },
  { from: 1400, name: "smallholding" },
  { from: 30000, name: "farm" },
  { from: 200000, name: "prize farm" },
];
// (From a simulation of one look every twelve hours: a vegetable patch on
// day one, a smallholding in about a week, a prize farm in about a month.
// Looking in every hour, a prize farm in about twelve days.)

// Seconds of well-watered growing a crop needs in this soil, and what it
// sells for from this stall.
const need = (s, c) => CROPS[c].minutes * 60 * Math.pow(0.9, s.soil);
const valueOf = (s, c) => Math.round(CROPS[c].sells * (1 + 0.15 * s.stall));
const have = (s, id) => (id === "plots" ? (s.plots - 4) / 2 : id === "seeds" ? s.known - 1 : s[id]);

function costOf(s, id) {
  const item = SHOP.find((x) => x.id === id);
  if (!item || have(s, id) >= item.most) return Infinity;
  if (id === "seeds") return CROPS[s.known].learn;
  return Math.ceil(item.first * Math.pow(item.grows, have(s, id)));
}

function buy(s, id) {
  const cost = costOf(s, id);
  if (!isFinite(cost) || s.coins < cost) return false;
  s.coins -= cost;
  if (id === "plots") { s.plots += 2; s.field.push(null, null); }
  else if (id === "seeds") s.known++;
  else s[id]++;
  return true;
}

const isWet = (s, p, now) => !!s.sprinkler || (!!p && now < p.wetUntil);
const isRipe = (s, p) => !!p && p.grown >= need(s, p.c) - 1e-6;

// Bring every plot up to date: wet time counts in full, dry time at half.
function grow(s, now) {
  s.field.forEach((p) => {
    if (!p || now <= p.at) return;
    const wetEnd = s.sprinkler ? now : Math.max(p.at, Math.min(now, p.wetUntil));
    p.grown = Math.min(need(s, p.c), p.grown + (wetEnd - p.at) / 1000 + ((now - wetEnd) / 1000) * DRY_SPEED);
    p.at = now;
  });
}

// Seconds until a plot is ripe if nothing more is done to it.
function secondsLeft(s, p, now) {
  if (!p) return 0;
  const left = Math.max(0, need(s, p.c) - p.grown);
  if (s.sprinkler) return left;
  const wet = Math.max(0, (p.wetUntil - now) / 1000);
  return left <= wet ? left : wet + (left - wet) / DRY_SPEED;
}

// Sow a seed in a plot. A newly sown plot is watered. Gives false if it
// cannot be done.
function sow(s, i, c, now) {
  if (!Number.isInteger(i) || i < 0 || i >= s.plots || s.field[i]) return false;
  if (!Number.isInteger(c) || c < 0 || c >= s.known || s.coins < CROPS[c].seed) return false;
  s.coins -= CROPS[c].seed;
  s.field[i] = { c, grown: 0, at: now, wetUntil: now + WET_S * 1000 };
  return true;
}
function sowAll(s, c, now) {
  let count = 0;
  for (let i = 0; i < s.plots; i++) if (sow(s, i, c, now)) count++;
  return count;
}

// Water a plot (it must have something growing in it). Gives true if it
// was dry.
function water(s, i, now) {
  grow(s, now);
  const p = s.field[i];
  if (!p || isRipe(s, p)) return false;
  const wasDry = !isWet(s, p, now);
  p.wetUntil = now + WET_S * 1000;
  return wasDry;
}
function waterAll(s, now) {
  let count = 0;
  for (let i = 0; i < s.plots; i++) if (water(s, i, now)) count++;
  return count;
}

// Pick a ripe crop and sell it. Gives the coins (0 if it is not ripe).
function pick(s, i, now) {
  grow(s, now);
  const p = s.field[i];
  if (!isRipe(s, p)) return 0;
  const coins = valueOf(s, p.c);
  s.coins += coins;
  s.earned += coins;
  s.picked++;
  s.field[i] = null;
  return coins;
}
function pickAll(s, now) {
  let count = 0, coins = 0;
  for (let i = 0; i < s.plots; i++) { const got = pick(s, i, now); if (got) { count++; coins += got; } }
  return { count, coins };
}

const ripeCount = (s) => s.field.filter((p) => isRipe(s, p)).length;
const emptyCount = (s) => s.field.filter((p) => !p).length;
const dryCount = (s, now) => s.field.filter((p) => p && !isRipe(s, p) && !isWet(s, p, now)).length;

// Does the weather line (see files.js) say it is wet out?
const isRaining = (text) => /rain|drizzle|shower|thunder|sleet|snow/i.test(String(text || "").split("\t").slice(2).join(" "));

function rankOf(earned) {
  let i = 0;
  while (i + 1 < RANKS.length && earned >= RANKS[i + 1].from) i++;
  return { ...RANKS[i], next: RANKS[i + 1] || null };
}

// How long, in a few characters: "40 s", "12 min", "3.5 h".
function span(seconds) {
  if (seconds < 90) return Math.max(1, Math.round(seconds)) + " s";
  if (seconds < 5400) return Math.round(seconds / 60) + " min";
  return Math.round(seconds / 360) / 10 + " h";
}

// The one thing most worth knowing, in words. "" when there is nothing.
function advice(s, now) {
  const ripe = ripeCount(s), empty = emptyCount(s), dry = dryCount(s, now);
  if (ripe) return ripe + (ripe === 1 ? " crop is" : " crops are") + " ripe. press H to pick " + (ripe === 1 ? "it" : "them all");
  if (empty && s.coins >= CROPS[s.seed].seed) return empty + (empty === 1 ? " plot is" : " plots are") + " empty. press A to sow " + (empty === 1 ? "it" : "them all");
  if (dry) return dry + (dry === 1 ? " plot is" : " plots are") + " dry and growing slowly. press W";
  if (empty) return CROPS[s.seed].name + " seed costs " + CROPS[s.seed].seed + ". you have " + Math.floor(s.coins);
  return "";
}

function blank(now) {
  return { v: 1, coins: 8, earned: 0, picked: 0, plots: 4, soil: 0, stall: 0, sprinkler: 0, known: 1, seed: 0, sel: 0, field: [null, null, null, null], last: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now) {
  const s = blank(now);
  if (!saved || typeof saved !== "object") return s;
  const whole = (v, lo, hi) => (Number.isInteger(v) && v >= lo ? Math.min(v, hi) : lo);
  s.plots = Math.min(MOST_PLOTS, 4 + 2 * Math.floor((whole(saved.plots, 4, MOST_PLOTS) - 4) / 2));
  s.soil = whole(saved.soil, 0, 8);
  s.stall = whole(saved.stall, 0, 15);
  s.sprinkler = saved.sprinkler ? 1 : 0;
  s.known = whole(saved.known, 1, CROPS.length);
  s.seed = whole(saved.seed, 0, s.known - 1);
  s.sel = whole(saved.sel, 0, s.plots - 1);
  const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : 0);
  s.coins = Math.floor(num(saved.coins));
  s.earned = Math.floor(num(saved.earned));
  s.picked = Math.floor(num(saved.picked));
  if (typeof saved.last === "number" && saved.last > 0 && saved.last <= now) s.last = saved.last;
  s.field = [];
  for (let i = 0; i < s.plots; i++) {
    const p = Array.isArray(saved.field) ? saved.field[i] : null;
    const ok = p && typeof p === "object" && Number.isInteger(p.c) && p.c >= 0 && p.c < CROPS.length && typeof p.at === "number" && p.at > 0 && p.at <= now;
    s.field.push(ok ? { c: p.c, grown: Math.min(need(s, p.c), num(p.grown)), at: p.at, wetUntil: typeof p.wetUntil === "number" && isFinite(p.wetUntil) ? Math.min(p.wetUntil, p.at + WET_S * 1000) : 0 } : null);
  }
  // Left with no coins and an empty field, you are given a few seeds' worth.
  if (s.coins < CROPS[0].seed && !s.field.some(Boolean)) s.coins = 4 * CROPS[0].seed;
  return s;
}

// Big numbers written short: 950, 12.3k, 4.56M.
function short(n) {
  n = Math.floor(n);
  if (n < 10000) return String(n);
  const units = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "k"]];
  for (const [size, letter] of units) if (n >= size) { const v = n / size; return (v >= 100 ? Math.floor(v) : Math.floor(v * 10) / 10) + letter; }
  return String(n);
}

export const rules = {
  WET_S, DRY_SPEED, WIDE, MOST_PLOTS, CROPS, STAGES, SHOP, RANKS,
  need, valueOf, have, costOf, buy, isWet, isRipe, grow, secondsLeft, sow, sowAll, water, waterAll, pick, pickAll,
  ripeCount, emptyCount, dryCount, isRaining, rankOf, span, advice, blank, normalise, short,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const PLOT_W = 6, FIELD_COL = 1, FIELD_ROW = 3, PLOT_ROWS = 3;
const ROW_ABOUT = 9, ROW_SEED = 10, ROW_SAYS = 11, ROW_SHOP = 13;
const DIM = "rgba(255,255,255,.3)", WET = "#6fb6ff", DRY = "#b08a5a", SHOOT = "#9be27a";
const TICK_MS = 1000, WEATHER_EVERY_MS = 10 * 60000;

let screen = null, timer = null;
let S = null;
let view = null;

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

function askWeather(now) {
  view.askedAt = now;
  try { Promise.resolve(readWeather()).then((text) => tinyFarm.weatherIs(text), () => {}); } catch (e) {}
}

// What Space does on the chosen plot: pick it, sow it, water it, or say
// how long it has to go.
function use(now) {
  grow(S, now);
  const p = S.field[S.sel], crop = CROPS[S.seed];
  if (isRipe(S, p)) say(CROPS[p.c].name.toLowerCase() + " picked and sold for " + pick(S, S.sel, now), now);
  else if (!p) say(sow(S, S.sel, S.seed, now) ? crop.name.toLowerCase() + " sown. ripe in " + span(need(S, S.seed)) : crop.name + " seed costs " + crop.seed + ". you have " + Math.floor(S.coins), now);
  else if (water(S, S.sel, now)) say("watered. ripe in " + span(secondsLeft(S, p, now)), now);
  else say(CROPS[p.c].name.toLowerCase() + ": ripe in " + span(secondsLeft(S, p, now)), now);
}

function act(name, now) {
  if (!S || view.paused) return;
  const before = rankOf(S.earned).name;
  grow(S, now);
  if (name.indexOf("plot:") === 0) { S.sel = Math.max(0, Math.min(S.plots - 1, Number(name.slice(5)) || 0)); use(now); }
  else if (name === "use") use(now);
  else if (name === "pickall") { const got = pickAll(S, now); say(got.count ? got.count + (got.count === 1 ? " crop" : " crops") + " sold for " + short(got.coins) + " coins" : "nothing is ripe yet", now); }
  else if (name === "sowall") { const n = sowAll(S, S.seed, now); say(n ? n + (n === 1 ? " plot" : " plots") + " sown with " + CROPS[S.seed].name.toLowerCase() : emptyCount(S) ? CROPS[S.seed].name + " seed costs " + CROPS[S.seed].seed + ". you have " + Math.floor(S.coins) : "there are no empty plots", now); }
  else if (name === "waterall") { const n = waterAll(S, now); say(S.sprinkler ? "the sprinkler keeps everything watered" : n ? n + (n === 1 ? " plot" : " plots") + " watered" : "nothing needs watering", now); }
  else if (name === "seed:next") { S.seed = (S.seed + 1) % S.known; view.saysUntil = 0; }
  else if (name === "seed:back") { S.seed = (S.seed + S.known - 1) % S.known; view.saysUntil = 0; }
  else if (name.indexOf("move:") === 0) {
    const to = S.sel + Number(name.slice(5));
    if (to >= 0 && to < S.plots) S.sel = to;
    view.saysUntil = 0;
  } else if (name.indexOf("buy:") === 0) {
    const id = name.slice(4), item = SHOP.find((x) => x.id === id);
    if (!item) return;
    const cost = costOf(S, id), learning = id === "seeds" && isFinite(cost) ? CROPS[S.known].name.toLowerCase() : "";
    if (!isFinite(cost)) say(id === "seeds" ? "you have every kind of seed" : id === "sprinkler" ? "you already have a sprinkler" : "you cannot have any more of those", now);
    else if (buy(S, id)) {
      say(id === "plots" ? "two more plots. you have " + S.plots
        : id === "soil" ? "better soil. " + CROPS[S.seed].name.toLowerCase() + " now takes " + span(need(S, S.seed))
        : id === "stall" ? "a better stall. " + CROPS[S.seed].name.toLowerCase() + " now sells for " + valueOf(S, S.seed)
        : id === "sprinkler" ? "a sprinkler. the field is always watered now"
        : "you can now sow " + learning, now);
      if (id === "seeds") S.seed = S.known - 1;
    } else say("that costs " + short(cost) + " coins", now);
  } else return;
  const after = rankOf(S.earned).name;
  if (after !== before) say("your " + before + " is now " + (/^[aeiou]/.test(after) ? "an " : "a ") + after, now);
  S.last = now;
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  grow(S, now);
  if (now - view.askedAt >= WEATHER_EVERY_MS) askWeather(now);
  if (now - view.lastSave >= 15000) { S.last = now; save(SAVE, S); view.lastSave = now; }
  draw(now);
}

function drawField(now) {
  for (let i = 0; i < MOST_PLOTS; i++) {
    const col = FIELD_COL + (i % WIDE) * PLOT_W, row = FIELD_ROW + Math.floor(i / WIDE) * PLOT_ROWS;
    if (i >= S.plots) { screen.put(col + 1, row + 2, "....", DIM); continue; }
    const p = S.field[i], chosen = i === S.sel, wet = isWet(S, p, now);
    if (p) {
      const ripe = isRipe(S, p), crop = CROPS[p.c], f = p.grown / need(S, p.c);
      const art = ripe ? crop.ripe : STAGES[Math.min(STAGES.length - 1, Math.floor(f * STAGES.length))];
      screen.put(col + 1, row, art[0], ripe ? crop.colour : SHOOT);
      screen.put(col + 1, row + 1, art[1], ripe ? crop.colour : SHOOT);
    }
    // The soil: blue and wavy when watered, brown when dry. The chosen plot has a frame.
    screen.put(col + 1, row + 2, p && wet ? "~~~~" : "....", p ? (wet ? WET : DRY) : DIM);
    if (chosen) { screen.put(col, row + 2, "[", "#ffffff"); screen.put(col + 5, row + 2, "]", "#ffffff"); }
    screen.area("plot:" + i, col, row, PLOT_W, PLOT_ROWS);
  }
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const rank = rankOf(S.earned), crop = CROPS[S.seed], p = S.field[S.sel];
  screen.line(0, "TINY FARM", "coins " + short(S.coins));
  const what = rank.name + (rank.next ? ". next: " + rank.next.name + " at " + short(rank.next.from) : "");
  screen.put(0, 1, what.slice(0, screen.cols), true);
  // (On a line of its own: beside the farm's name there is not always room.)
  if (view.raining) { const wet = "raining outside: watered"; screen.put(screen.cols - wet.length, 2, wet, WET); }

  drawField(now);

  const about = !p ? "this plot is empty"
    : isRipe(S, p) ? "this plot: " + CROPS[p.c].name.toLowerCase() + ", ripe"
    : "this plot: " + CROPS[p.c].name.toLowerCase() + ", ripe in " + span(secondsLeft(S, p, now)) + (isWet(S, p, now) ? ", watered" : ", dry");
  screen.put(0, ROW_ABOUT, about, true);

  // The seed that would be sown, with arrows to change it.
  screen.put(0, ROW_SEED, "seed:", true);
  screen.button("seed:back", 6, ROW_SEED, "<");
  screen.put(8, ROW_SEED, crop.name, crop.colour);
  screen.button("seed:next", 9 + crop.name.length, ROW_SEED, ">");
  const facts = span(need(S, S.seed)) + ", costs " + crop.seed + ", sells " + valueOf(S, S.seed);
  screen.put(screen.cols - facts.length, ROW_SEED, facts, S.coins < crop.seed ? DIM : true);

  let says;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else says = advice(S, now);
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), true);

  SHOP.forEach((item, i) => {
    const row = ROW_SHOP + i, cost = costOf(S, item.id), dim = S.coins < cost, price = isFinite(cost) ? short(cost) : "done";
    const about2 = item.id === "plots" ? "you have " + S.plots + " of " + MOST_PLOTS
      : item.id === "seeds" ? (isFinite(cost) ? "next: " + CROPS[S.known].name.toLowerCase() : "you have them all")
      : item.does;
    screen.put(0, row, (i + 1) + " " + item.name, dim);
    screen.put(17, row, about2, true);
    if (item.id === "soil" || item.id === "stall") screen.put(37, row, "x" + S[item.id], true);
    screen.put(screen.cols - price.length, row, price, dim);
    screen.area("buy:" + item.id, 0, row, screen.cols);
  });
  screen.flush();
}

export const tinyFarm = {
  id: "tiny-farm",
  title: "Tiny Farm",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    S = normalise(load(SAVE, null), now);
    view = { says: "", saysUntil: 0, lastSave: now, paused: false, askedAt: 0, raining: false };
    const before = ripeCount(S), away = now - S.last;
    grow(S, now);
    const ripened = ripeCount(S) - before;
    if (ripeCount(S) && away > 60000) say("while you were away " + (ripened > 0 ? ripened + (ripened === 1 ? " crop ripened" : " crops ripened") : "your crops waited to be picked"), now);
    S.last = now;
    save(SAVE, S);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { if (name) act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, TICK_MS);
    askWeather(now);
    draw(now);
  },

  // The answer to askWeather: one line from the weather file, or "".
  weatherIs(text) {
    if (!screen || !S) return;
    const now = Date.now();
    view.raining = isRaining(text);
    if (view.raining) waterAll(S, now);         // the rain does the watering
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) { const now = Date.now(); if (!view || !view.paused) grow(S, now); S.last = now; save(SAVE, S); }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The crops go on growing, as when the game is closed.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    grow(S, now);
    S.last = now;
    save(SAVE, S);
    view.paused = true;
    draw(now);
  },

  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    grow(S, now);
    view.lastSave = now;
    timer = setInterval(tick, TICK_MS);
    askWeather(now);
    draw(now);
  },

  // Arrows move from plot to plot. Space or Enter picks, sows or waters the
  // chosen plot. S changes the seed. A sows every empty plot, H picks
  // everything ripe, W waters everything. 1 to 5 buy from the list.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "space" || name === "enter") act("use", now);
    else if (name === "h") act("pickall", now);
    else if (name === "a") act("sowall", now);
    else if (name === "w") act("waterall", now);
    else if (name === "s") act("seed:next", now);
    else if (name === "right") act("move:1", now);
    else if (name === "left") act("move:-1", now);
    else if (name === "down") act("move:" + WIDE, now);
    else if (name === "up") act("move:-" + WIDE, now);
    else if (name >= "1" && name <= String(SHOP.length)) act("buy:" + SHOP[Number(name) - 1].id, now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer }),
};
