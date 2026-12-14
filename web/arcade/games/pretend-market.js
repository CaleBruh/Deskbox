// Pretend Market: an idle trading game made of text.
//
// Six made-up goods are bought and sold with play coins. Their prices move
// every 15 seconds, and keep moving while the game is closed. Buy when a
// price is low, sell when it is high, and your worth grows. A bigger store
// lets you hold more. Nothing here is real money or a real market.
//
// Prices are worked out from the time and a secret number kept in the save,
// not stored one by one. So the game can say what a price was an hour ago,
// or while it was closed, without having been running.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "pretendMarket_v1";

// ------------------------------------------------------------------ rules
const STEP_MS = 15000;              // prices change this often
const HOUR_STEPS = 240;             // an hour of price changes
const START_COINS = 100;
const BASE_STORE = 20, STORE_ADD = 10, STORE_LEVELS = 6;

// usual: the price it hovers around. swing: how wildly it moves.
const GOODS = [
  { id: "tea", name: "tea", usual: 10, swing: 0.9 },
  { id: "wool", name: "wool", usual: 22, swing: 0.8 },
  { id: "salt", name: "salt", usual: 48, swing: 1.0 },
  { id: "honey", name: "honey", usual: 105, swing: 0.9 },
  { id: "glass", name: "glass", usual: 230, swing: 1.1 },
  { id: "silk", name: "silk", usual: 500, swing: 1.0 },
];

// A price is its usual price pushed up and down by four waves: a quick
// wobble, and slower swings over minutes, an hour, and several hours.
const WAVES = [
  { every: 8, size: 0.08 },
  { every: 48, size: 0.16 },
  { every: 240, size: 0.26 },
  { every: 1440, size: 0.30 },
];

// Now and then there is news: one good becomes scarce or plentiful for a
// while. Each stretch of 160 price changes (40 minutes) may hold one.
const NEWS_EVERY = 160, NEWS_LASTS = 100, NEWS_CHANCE = 0.65, NEWS_SIZE = 0.4;

const RANKS = [
  { at: 0, name: "stallholder" },
  { at: 250, name: "trader" },
  { at: 1000, name: "merchant" },
  { at: 5000, name: "shipowner" },
  { at: 25000, name: "guild master" },
  { at: 100000, name: "magnate" },
];

const stepOf = (now) => Math.floor(now / STEP_MS);

// Four whole numbers in, one number from 0 up to 1 out. The same four
// always give the same answer, and nearby numbers give unrelated answers.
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

// One wave: a random height at every "every" steps, joined by smooth curves.
// Gives a number from -1 to 1.
function wave(seed, good, which, step) {
  const x = step / WAVES[which].every, k = Math.floor(x), f = x - k;
  const a = mix(seed, good, which, k) * 2 - 1, b = mix(seed, good, which, k + 1) * 2 - 1;
  return a + (b - a) * (1 - Math.cos(f * Math.PI)) / 2;
}

// The news at this step, if there is any:
// { good, dir (1 scarce, -1 plentiful), strength (0 to 1), phase }.
function newsAt(seed, step) {
  const block = Math.floor(step / NEWS_EVERY);
  if (mix(seed, 101, block, 0) > NEWS_CHANCE) return null;
  const t = step - (block * NEWS_EVERY + Math.floor(mix(seed, 104, block, 3) * 41));
  if (t < 0 || t >= NEWS_LASTS) return null;
  return {
    good: Math.floor(mix(seed, 102, block, 1) * GOODS.length),
    dir: mix(seed, 103, block, 2) < 0.5 ? -1 : 1,
    strength: t < 20 ? (t + 1) / 20 : t < 60 ? 1 : (NEWS_LASTS - t) / 40,
    phase: t < 20 ? "start" : t < 60 ? "peak" : "end",
  };
}

function newsText(news) {
  if (!news) return "";
  const name = GOODS[news.good].name;
  if (news.dir > 0) {
    return news.phase === "start" ? "news: " + name + " is running short. the price is rising"
      : news.phase === "peak" ? "news: " + name + " is scarce. the price is high"
      : "news: more " + name + " is arriving. the price is easing";
  }
  return news.phase === "start" ? "news: lots of " + name + " arrived. the price is falling"
    : news.phase === "peak" ? "news: there is far too much " + name + ". it is cheap"
    : "news: the spare " + name + " is selling. price recovering";
}

// The price of a good (by its place in the list) at a step. Always 1 or more.
function priceAt(seed, good, step) {
  let level = 0;
  for (let i = 0; i < WAVES.length; i++) level += WAVES[i].size * wave(seed, good, i, step);
  const news = newsAt(seed, step);
  if (news && news.good === good) level += news.dir * NEWS_SIZE * news.strength;
  return Math.max(1, Math.round(GOODS[good].usual * Math.exp(GOODS[good].swing * level)));
}

const pricesAt = (seed, step) => GOODS.map((g, i) => priceAt(seed, i, step));

// The last hour of one good: its lowest and highest price, and twelve
// prices five minutes apart (the last is now) for the little chart.
function lastHour(seed, good, step) {
  let low = Infinity, high = 0;
  for (let s = step - HOUR_STEPS; s <= step; s += 4) {
    const p = priceAt(seed, good, s);
    if (p < low) low = p;
    if (p > high) high = p;
  }
  const points = [];
  for (let i = 11; i >= 0; i--) points.push(priceAt(seed, good, step - i * 20));
  return { low, high, points };
}

// Twelve prices drawn as bars of eight heights.
const BARS = "▁▂▃▄▅▆▇█";
function chart(points, low, high) {
  return points.map((p) => BARS[high === low ? 3 : Math.max(0, Math.min(7, Math.floor((p - low) / (high - low) * 7.999)))]).join("");
}

function blank(now, seed) {
  return { v: 1, seed: seed >>> 0, coins: START_COINS, held: {}, level: 0, best: START_COINS, trades: 0, last: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now, seed) {
  const s = blank(now, seed);
  if (!saved || typeof saved !== "object" || !Number.isInteger(saved.seed) || saved.seed < 0) return s;
  s.seed = saved.seed >>> 0;
  if (Number.isInteger(saved.coins) && saved.coins >= 0) s.coins = saved.coins;
  if (Number.isInteger(saved.level) && saved.level >= 0) s.level = Math.min(STORE_LEVELS, saved.level);
  if (Number.isInteger(saved.trades) && saved.trades >= 0) s.trades = saved.trades;
  let room = BASE_STORE + STORE_ADD * s.level;
  GOODS.forEach((g) => {
    const h = saved.held && saved.held[g.id];
    if (h && Number.isInteger(h.n) && h.n > 0 && typeof h.paid === "number" && h.paid >= 0 && isFinite(h.paid)) {
      const n = Math.min(h.n, room);
      if (n > 0) { s.held[g.id] = { n, paid: h.paid * n / h.n }; room -= n; }
    }
  });
  s.best = typeof saved.best === "number" && isFinite(saved.best) && saved.best > s.coins ? saved.best : s.coins;
  if (typeof saved.last === "number" && saved.last > 0 && saved.last <= now) s.last = saved.last;
  return s;
}

const storeSize = (s) => BASE_STORE + STORE_ADD * s.level;
const heldCount = (s) => GOODS.reduce((sum, g) => sum + (s.held[g.id] ? s.held[g.id].n : 0), 0);
const goodsWorth = (s, prices) => GOODS.reduce((sum, g, i) => sum + (s.held[g.id] ? s.held[g.id].n * prices[i] : 0), 0);
const worth = (s, prices) => s.coins + goodsWorth(s, prices);

// What the next bigger store costs, or null if it cannot grow further.
function storeCost(s) {
  return s.level >= STORE_LEVELS ? null : Math.round(150 * Math.pow(2.5, s.level) / 10) * 10;
}

// How many of something you could buy at this price.
const canBuy = (s, price) => Math.max(0, Math.min(Math.floor(s.coins / price), storeSize(s) - heldCount(s)));

// Buy up to "count". Gives how many were bought.
function buy(s, good, count, price) {
  const n = Math.min(Math.floor(count), canBuy(s, price));
  if (!(n > 0)) return 0;
  const id = GOODS[good].id, h = s.held[id] || (s.held[id] = { n: 0, paid: 0 });
  h.n += n;
  h.paid += n * price;
  s.coins -= n * price;
  s.trades++;
  return n;
}

// Sell up to "count". Gives { n, got, gain }: how many, the coins for them,
// and how much more (or less) that was than you paid.
function sell(s, good, count, price) {
  const id = GOODS[good].id, h = s.held[id];
  const n = h ? Math.min(Math.floor(count), h.n) : 0;
  if (!(n > 0)) return { n: 0, got: 0, gain: 0 };
  const cost = h.paid * n / h.n;
  h.n -= n;
  h.paid -= cost;
  if (h.n === 0) delete s.held[id];
  s.coins += n * price;
  s.trades++;
  return { n, got: n * price, gain: Math.round(n * price - cost) };
}

function growStore(s) {
  const cost = storeCost(s);
  if (cost === null || s.coins < cost) return false;
  s.coins -= cost;
  s.level++;
  return true;
}

// If you have no goods and cannot afford even the cheapest, a friend lends
// you a little, so the game can never get stuck.
function rescue(s, prices) {
  if (heldCount(s) > 0 || s.coins >= Math.min(...prices)) return false;
  s.coins = Math.max(s.coins, 2 * Math.min(...prices));
  return true;
}

// Your rank goes by the most you have ever been worth.
function rankOf(best) {
  let at = 0;
  RANKS.forEach((r, i) => { if (best >= r.at) at = i; });
  return { name: RANKS[at].name, next: RANKS[at + 1] || null, index: at };
}

// "+12%" or "-8%": how far a price is from the usual.
function changeText(price, usual) {
  const pct = Math.round((price / usual - 1) * 100);
  return (pct > 0 ? "+" : "") + pct + "%";
}

export const rules = {
  STEP_MS, HOUR_STEPS, START_COINS, BASE_STORE, STORE_ADD, STORE_LEVELS, GOODS, WAVES, RANKS, NEWS_EVERY, NEWS_LASTS, BARS,
  stepOf, mix, wave, newsAt, newsText, priceAt, pricesAt, lastHour, chart, blank, normalise,
  storeSize, heldCount, goodsWorth, worth, storeCost, canBuy, buy, sell, growStore, rescue, rankOf, changeText,
};

// ---------------------------------------------------------------- drawing
const ROWS = 16;
const ROW_RANK = 1, ROW_HEAD = 3, ROW_GOODS = 4, ROW_ABOUT = 11, ROW_NEWS = 12, ROW_SAYS = 13, ROW_BUTTONS = 14, ROW_STORE = 15;
const UP = "#7fdc5a", DOWN = "#ff6470", GOLD = "#ffd84d", CHART = "#7fd4ff";
const BUTTONS = [["buy", "[buy]"], ["max", "[buy max]"], ["sell", "[sell]"], ["all", "[sell all]"], ["store", ""]];
const AWAY_MS = 5 * 60000;          // shorter breaks than this are not remarked on

let screen = null, timer = null;
let S = null;
let view = null;
let board = null;       // this step's prices and charts

// Work out the prices and charts once for each step, not for each picture.
function boardFor(now) {
  const step = stepOf(now);
  if (!board || board.step !== step || board.seed !== S.seed) {
    board = {
      step, seed: S.seed,
      prices: pricesAt(S.seed, step),
      hours: GOODS.map((g, i) => lastHour(S.seed, i, step)),
      news: newsAt(S.seed, step),
    };
  }
  return board;
}

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

// Coming back after a while: say how your goods did.
function sayAway(from, now) {
  if (now - from < AWAY_MS || heldCount(S) === 0) return;
  const then = goodsWorth(S, pricesAt(S.seed, stepOf(from))), today = goodsWorth(S, boardFor(now).prices);
  say("while away: goods worth " + then + " then, " + today + " now", now);
}

function act(name, now) {
  if (!S || view.paused) return;
  const b = boardFor(now), i = view.at, good = GOODS[i], price = b.prices[i];
  const rankBefore = rankOf(S.best).index;
  if (name.indexOf("good:") === 0) { view.at = Number(name.slice(5)); return; }
  if (name === "buy" || name === "max") {
    const n = buy(S, i, name === "max" ? Infinity : 1, price);
    if (n) say("bought " + n + " " + good.name + " for " + n * price + " coins", now);
    else say(heldCount(S) >= storeSize(S) ? "your store is full" : "you need " + price + " coins for " + good.name, now);
  } else if (name === "sell" || name === "all") {
    const out = sell(S, i, name === "all" ? Infinity : 1, price);
    if (!out.n) say("you have no " + good.name + " to sell", now);
    else say("sold " + out.n + " " + good.name + " for " + out.got + ": " + (out.gain > 0 ? out.gain + " more than you paid" : out.gain < 0 ? -out.gain + " less than you paid" : "what you paid"), now);
  } else if (name === "store") {
    const cost = storeCost(S);
    if (cost === null) say("your store cannot be made any bigger", now);
    else if (growStore(S)) say("your store now holds " + storeSize(S), now);
    else say("a bigger store costs " + cost + " coins", now);
  } else return;
  if (rescue(S, b.prices)) say("a friend lends you a few coins to start again", now);
  S.best = Math.max(S.best, worth(S, b.prices));
  const rank = rankOf(S.best);
  if (rank.index > rankBefore) say("you are now a " + rank.name, now);
  S.last = now;
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now(), b = boardFor(now);
  const rankBefore = rankOf(S.best).index;
  S.best = Math.max(S.best, worth(S, b.prices));
  if (rankOf(S.best).index > rankBefore) say("you are now a " + rankOf(S.best).name, now);
  S.last = now;
  if (now - view.lastSave >= 15000) { save(SAVE, S); view.lastSave = now; }
  draw(now);
}

const right = (endCol, row, text, look) => screen.put(endCol + 1 - text.length, row, text, look);

function draw(now) {
  if (!screen) return;
  const b = boardFor(now);
  screen.clear();
  screen.line(0, "PRETEND MARKET", "coins " + S.coins + "   worth " + worth(S, b.prices));
  const rank = rankOf(S.best);
  screen.put(0, ROW_RANK, "rank: " + rank.name + (rank.next ? ". next: " + rank.next.name + " at " + rank.next.at : ". there is no higher rank"), true);

  screen.put(2, ROW_HEAD, "good", true);
  right(14, ROW_HEAD, "price", true);
  right(21, ROW_HEAD, "change", true);
  right(27, ROW_HEAD, "you", true);
  right(34, ROW_HEAD, "paid", true);
  screen.put(37, ROW_HEAD, "last hour", true);
  GOODS.forEach((g, i) => {
    const row = ROW_GOODS + i, price = b.prices[i], h = S.held[g.id], hour = b.hours[i];
    if (view.at === i) screen.put(0, row, ">");
    screen.put(2, row, g.name);
    right(14, row, String(price));
    right(21, row, changeText(price, g.usual), price > g.usual ? UP : price < g.usual ? DOWN : true);
    if (h) {
      const each = h.paid / h.n;
      right(27, row, String(h.n));
      right(34, row, String(Math.round(each)), price > each ? UP : price < each ? DOWN : true);
    } else {
      right(27, row, "-", true);
      right(34, row, "-", true);
    }
    screen.put(37, row, chart(hour.points, hour.low, hour.high), CHART);
    screen.area("good:" + i, 0, row, screen.cols);
  });

  const g = GOODS[view.at], hour = b.hours[view.at];
  screen.put(0, ROW_ABOUT, g.name + ": usually about " + g.usual + ". last hour " + hour.low + " to " + hour.high, true);
  screen.put(0, ROW_NEWS, b.news ? newsText(b.news) : "no news just now", b.news ? (b.news.dir > 0 ? UP : DOWN) : true);

  let says;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else if (S.trades === 0) says = "buy low, sell high. prices move while this is shut";
  else says = "the next prices are in " + Math.ceil((STEP_MS - now % STEP_MS) / 1000) + "s";
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), true);

  let col = 0;
  BUTTONS.slice(0, 4).forEach(([name, text], k) => {
    screen.button(name, col, ROW_BUTTONS, text, view.keys && view.focus !== k);
    col += text.length + 2;
  });
  const cost = storeCost(S), store = "store " + heldCount(S) + " of " + storeSize(S);
  screen.put(0, ROW_STORE, store, true);
  const bigger = cost === null ? "as big as it can be" : "[bigger store: " + cost + " coins]";
  if (cost === null) screen.put(store.length + 3, ROW_STORE, bigger, true);
  else screen.button("store", store.length + 3, ROW_STORE, bigger, view.keys ? view.focus !== 4 : S.coins < cost);
  screen.flush();
}

export const pretendMarket = {
  id: "pretend-market",
  title: "Pretend Market",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    S = normalise(load(SAVE, null), now, fresh().int(2147483647));
    board = null;
    view = { at: 0, focus: 0, keys: false, says: "", saysUntil: 0, paused: false, lastSave: now };
    sayAway(S.last, now);
    S.last = now;
    save(SAVE, S);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { if (name) act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, 1000);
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

  // You left the desktop. Prices keep moving, as they do when it is closed.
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
    view.lastSave = now;
    sayAway(S.last, now);
    S.last = now;
    timer = setInterval(tick, 1000);
    draw(now);
  },

  // Up and down choose a good. Left and right choose a button, and Space or
  // Enter presses it. B buys one, M buys all you can, S sells one, A sells
  // all, U makes the store bigger.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "up") view.at = (view.at + GOODS.length - 1) % GOODS.length;
    else if (name === "down") view.at = (view.at + 1) % GOODS.length;
    else if (name === "left") { view.keys = true; view.focus = (view.focus + BUTTONS.length - 1) % BUTTONS.length; }
    else if (name === "right") { view.keys = true; view.focus = (view.focus + 1) % BUTTONS.length; }
    else if (name === "space" || name === "enter") { view.keys = true; act(BUTTONS[view.focus][0], now); }
    else if (name === "b") act("buy", now);
    else if (name === "m") act("max", now);
    else if (name === "s") act("sell", now);
    else if (name === "a") act("all", now);
    else if (name === "u") act("store", now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer, board }),
};
