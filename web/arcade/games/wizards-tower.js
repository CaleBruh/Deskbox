// Wizard's Tower: an idle game made of text.
//
// You brew potions in cauldrons. Each kind takes a real length of time, from
// one minute to eight hours, whether the game is open or not. When a potion
// is done it waits for you: collect it and it is sold for gold. Gold buys
// more cauldrons, a hotter fire, finer bottles, and new recipes.
//
// The thing to decide is what to put on before you go: a quick tonic if you
// are staying, a long elixir if you will be away all night.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";

const SAVE = "wizardsTower_v1";

// ------------------------------------------------------------------ rules
// The potions, all made up. minutes: how long one takes to brew. cost: the
// gold its ingredients cost. sells: what a finished one sells for. learn:
// what it costs to learn the recipe. short: its name under a cauldron.
// (They all make about the same gold a minute, between 4 and 5 or so. So
// what matters is never leaving a cauldron empty: put on something that
// will be done about when you are back.)
const RECIPES = [
  { id: "fizz", name: "Fizz tonic", short: "fizz", minutes: 1, cost: 2, sells: 6, learn: 0, colour: "#7fd4ff" },
  { id: "sleep", name: "Sleep draught", short: "sleep", minutes: 5, cost: 6, sells: 30, learn: 10, colour: "#b58cff" },
  { id: "frog", name: "Frog lotion", short: "frog", minutes: 15, cost: 15, sells: 90, learn: 60, colour: "#7fdc5a" },
  { id: "fog", name: "Bottled fog", short: "fog", minutes: 45, cost: 40, sells: 270, learn: 250, colour: "#c9d3dd" },
  { id: "luck", name: "Liquid luck", short: "luck", minutes: 120, cost: 100, sells: 700, learn: 1000, colour: "#ffd84d" },
  { id: "dragon", name: "Dragon breath", short: "dragon", minutes: 360, cost: 280, sells: 2000, learn: 4000, colour: "#ff7a3a" },
  { id: "star", name: "Star elixir", short: "star", minutes: 480, cost: 380, sells: 2700, learn: 15000, colour: "#ffffff" },
];
const MOST_POTS = 6;

// What gold can buy. first: what the first one costs. grows: how many times
// dearer each next one is. most: how many you can have.
const SHOP = [
  { id: "pots", name: "another cauldron", first: 25, grows: 2.5, most: MOST_POTS - 1 },
  { id: "fire", name: "hotter fire", does: "10% quicker", first: 40, grows: 1.8, most: 10 },
  { id: "bottles", name: "finer bottles", does: "sells 20% more", first: 60, grows: 1.9, most: 20 },
  { id: "recipe", name: "learn a recipe", most: RECIPES.length - 1 },
];

// What you are called, by how much gold your potions have ever sold for.
const RANKS = [
  { from: 0, name: "apprentice" },
  { from: 25, name: "potion maker" },
  { from: 300, name: "alchemist" },
  { from: 2000, name: "sorcerer" },
  { from: 10000, name: "archmage" },
  { from: 40000, name: "master of the tower" },
];
// (Tuned with a simulation of five minutes at the tower twice a day: potion
// maker on day one, sorcerer in about a week, master in about a month.
// Looking in every four hours, master in about ten days.)

// How long a potion takes with this fire, in seconds, and what it sells for
// in these bottles.
const brewSeconds = (s, r) => RECIPES[r].minutes * 60 * Math.pow(0.9, s.fire);
const valueOf = (s, r) => Math.round(RECIPES[r].sells * (1 + 0.2 * s.bottles));

// How many of each thing in the shop you have.
const have = (s, id) => (id === "pots" ? s.pots - 1 : id === "recipe" ? s.known - 1 : s[id]);

function costOf(s, id) {
  const item = SHOP.find((x) => x.id === id);
  if (!item || have(s, id) >= item.most) return Infinity;
  if (id === "recipe") return RECIPES[s.known].learn;
  return Math.ceil(item.first * Math.pow(item.grows, have(s, id)));
}

function buy(s, id) {
  const cost = costOf(s, id);
  if (!isFinite(cost) || s.gold < cost) return false;
  s.gold -= cost;
  if (id === "pots") { s.pots++; s.brews.push(null); }
  else if (id === "recipe") s.known++;
  else s[id]++;
  return true;
}

// Put a potion on in a cauldron. Gives false if it cannot be done.
function brew(s, pot, r, now) {
  if (!Number.isInteger(pot) || pot < 0 || pot >= s.pots || s.brews[pot]) return false;
  if (!Number.isInteger(r) || r < 0 || r >= s.known || s.gold < RECIPES[r].cost) return false;
  s.gold -= RECIPES[r].cost;
  s.brews[pot] = { r, start: now, end: now + Math.round(brewSeconds(s, r) * 1000) };
  return true;
}

const isReady = (b, now) => !!b && now >= b.end;
const secondsLeft = (b, now) => (b ? Math.max(0, (b.end - now) / 1000) : 0);

// Take a finished potion out and sell it. Gives the gold (0 if not ready).
function collect(s, pot, now) {
  const b = s.brews[pot];
  if (!isReady(b, now)) return 0;
  const gold = valueOf(s, b.r);
  s.gold += gold;
  s.earned += gold;
  s.made++;
  s.brews[pot] = null;
  return gold;
}

function collectAll(s, now) {
  let count = 0, gold = 0;
  for (let i = 0; i < s.pots; i++) { const g = collect(s, i, now); if (g) { count++; gold += g; } }
  return { count, gold };
}

const readyCount = (s, now) => s.brews.filter((b) => isReady(b, now)).length;

function rankOf(earned) {
  let i = 0;
  while (i + 1 < RANKS.length && earned >= RANKS[i + 1].from) i++;
  return { ...RANKS[i], next: RANKS[i + 1] || null };
}

// How long, written short: "0:42", "12:05", "1h 05m".
function span(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 3600) return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  return Math.floor(s / 3600) + "h " + String(Math.floor((s % 3600) / 60)).padStart(2, "0") + "m";
}
// A brewing time in words: "1 min", "45 min", "2 h", "7.3 h".
function howLong(seconds) {
  if (seconds < 90) return Math.max(1, Math.round(seconds)) + " s";
  if (seconds < 5400) return Math.round(seconds / 60) + " min";
  return Math.round(seconds / 360) / 10 + " h";
}

// The one thing most worth knowing, in words.
function advice(s, now) {
  const ready = readyCount(s, now), pot = s.brews[s.sel], r = RECIPES[s.recipe];
  if (ready > 1) return ready + " potions are ready. press C to collect them all";
  if (isReady(pot, now)) return "this one is ready. press Space to collect it";
  if (ready === 1) return "a potion is ready. press C to collect it";
  if (!pot && s.gold < r.cost) return r.name + " needs " + r.cost + " gold of ingredients";
  if (!pot) return "press Space to brew " + r.name + " in this cauldron";
  const next = s.brews.filter(Boolean).reduce((least, b) => Math.min(least, secondsLeft(b, now)), Infinity);
  return "the next potion will be ready in " + span(next);
}

function blank(now) {
  // Enough gold for a first few tonics.
  return { v: 1, gold: 10, earned: 0, made: 0, pots: 1, fire: 0, bottles: 0, known: 1, recipe: 0, sel: 0, brews: [null], last: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now) {
  const s = blank(now);
  if (!saved || typeof saved !== "object") return s;
  const whole = (v, lo, hi) => (Number.isInteger(v) && v >= lo ? Math.min(v, hi) : lo);
  s.pots = whole(saved.pots, 1, MOST_POTS);
  s.fire = whole(saved.fire, 0, 10);
  s.bottles = whole(saved.bottles, 0, 20);
  s.known = whole(saved.known, 1, RECIPES.length);
  s.recipe = whole(saved.recipe, 0, s.known - 1);
  s.sel = whole(saved.sel, 0, s.pots - 1);
  const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : 0);
  s.gold = Math.floor(num(saved.gold));
  s.earned = Math.floor(num(saved.earned));
  s.made = Math.floor(num(saved.made));
  if (typeof saved.last === "number" && saved.last > 0 && saved.last <= now) s.last = saved.last;
  s.brews = [];
  for (let i = 0; i < s.pots; i++) {
    const b = Array.isArray(saved.brews) ? saved.brews[i] : null;
    // A brew that would end more than a day from now can only be a damaged save.
    const ok = b && typeof b === "object" && Number.isInteger(b.r) && b.r >= 0 && b.r < RECIPES.length && typeof b.end === "number" && isFinite(b.end) && b.end > 0 && b.end < now + 86400000;
    s.brews.push(ok ? { r: b.r, start: typeof b.start === "number" && b.start <= b.end ? b.start : b.end, end: b.end } : null);
  }
  // Left with no gold and nothing brewing, you are given the price of a tonic.
  if (s.gold < RECIPES[0].cost && !s.brews.some(Boolean)) s.gold = RECIPES[0].cost;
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
  RECIPES, MOST_POTS, SHOP, RANKS,
  brewSeconds, valueOf, have, costOf, buy, brew, isReady, secondsLeft, collect, collectAll, readyCount, rankOf, span, howLong, advice, blank, normalise, short,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const POT_W = 8, POT_COL = 1;
const ROW_BUBBLES = 3, ROW_RIM = 4, ROW_BOWL = 5, ROW_FIRE = 6, ROW_NAME = 7, ROW_TIME = 8, ROW_MARK = 9;
const ROW_RECIPE = 10, ROW_FACTS = 11, ROW_SAYS = 12, ROW_SHOP = 14;
const DIM = "rgba(255,255,255,.3)", IRON = "rgba(255,255,255,.6)", FLAME = "#ff9d2e", GOLD = "#ffd84d";
const BUBBLES = ["  .  o  ", " o   .  ", "   . o  ", "  o  .  "];
const TICK_MS = 500;

let screen = null, timer = null;
let S = null;
let view = null;

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

function act(name, now) {
  if (!S || view.paused) return;
  const before = rankOf(S.earned).name;
  if (name.indexOf("pot:") === 0) {
    // A click on a cauldron chooses it, and collects or brews.
    S.sel = Math.max(0, Math.min(S.pots - 1, Number(name.slice(4)) || 0));
    use(now);
  } else if (name === "use") use(now);
  else if (name === "all") {
    const got = collectAll(S, now);
    say(got.count ? got.count + (got.count === 1 ? " potion" : " potions") + " sold for " + short(got.gold) + " gold" : "nothing is ready yet", now);
  } else if (name === "recipe:next") { S.recipe = (S.recipe + 1) % S.known; view.saysUntil = 0; }
  else if (name === "recipe:back") { S.recipe = (S.recipe + S.known - 1) % S.known; view.saysUntil = 0; }
  else if (name === "sel:next") { S.sel = (S.sel + 1) % S.pots; view.saysUntil = 0; }
  else if (name === "sel:back") { S.sel = (S.sel + S.pots - 1) % S.pots; view.saysUntil = 0; }
  else if (name.indexOf("buy:") === 0) {
    const id = name.slice(4), item = SHOP.find((x) => x.id === id);
    if (!item) return;
    const cost = costOf(S, id), learning = id === "recipe" && isFinite(cost) ? RECIPES[S.known].name : "";
    if (!isFinite(cost)) say(id === "recipe" ? "you know every recipe" : "you cannot have any more of those", now);
    else if (buy(S, id)) {
      say(id === "pots" ? "a new cauldron. you have " + S.pots
        : id === "fire" ? "a hotter fire. " + RECIPES[S.recipe].name + " now takes " + howLong(brewSeconds(S, S.recipe))
        : id === "bottles" ? "finer bottles. " + RECIPES[S.recipe].name + " now sells for " + short(valueOf(S, S.recipe))
        : "you learned " + learning, now);
      if (id === "recipe") S.recipe = S.known - 1;
    } else say("that costs " + short(cost) + " gold", now);
  } else return;
  const after = rankOf(S.earned).name;
  if (after !== before) say("you are now " + (/^[aeiou]/.test(after) ? "an " : "a ") + after, now);
  S.last = now;
  save(SAVE, S);
}

// Space on the chosen cauldron: collect what is ready, or put a potion on.
function use(now) {
  const b = S.brews[S.sel], r = RECIPES[S.recipe];
  if (isReady(b, now)) { const b2 = RECIPES[b.r]; say(b2.name + " sold for " + short(collect(S, S.sel, now)) + " gold", now); }
  else if (b) say(RECIPES[b.r].name + " needs " + span(secondsLeft(b, now)) + " more", now);
  else if (brew(S, S.sel, S.recipe, now)) say(r.name + " is on. ready in " + span(brewSeconds(S, S.recipe)), now);
  else say(r.name + " needs " + r.cost + " gold of ingredients", now);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (now - view.lastSave >= 15000) { S.last = now; save(SAVE, S); view.lastSave = now; }
  draw(now);
}

function drawPots(now) {
  const beat = Math.floor(now / 500);
  for (let i = 0; i < MOST_POTS; i++) {
    const col = POT_COL + i * POT_W, b = S.brews[i];
    if (i >= S.pots) { screen.put(col + 2, ROW_BOWL, "....", DIM); continue; }
    const ready = isReady(b, now), r = b ? RECIPES[b.r] : null, chosen = i === S.sel;
    if (b && !ready) screen.put(col, ROW_BUBBLES, BUBBLES[(beat + i) % BUBBLES.length], r.colour);
    if (ready) screen.put(col, ROW_BUBBLES, (beat + i) % 2 ? "  *  *  " : "   *    ", GOLD);
    screen.put(col + 1, ROW_RIM, "(", IRON);
    screen.put(col + 2, ROW_RIM, b ? ((beat + i) % 2 ? "~-~-" : "-~-~") : "    ", b ? r.colour : DIM);
    screen.put(col + 6, ROW_RIM, ")", IRON);
    screen.put(col + 2, ROW_BOWL, "\\__/", IRON);
    if (b && !ready) screen.put(col + 2, ROW_FIRE, (beat + i) % 2 ? "^^^^" : "^'^'", FLAME);
    const name = b ? r.short : "empty";
    screen.put(col + Math.floor((POT_W - name.length) / 2), ROW_NAME, name, chosen ? "#ffffff" : true);
    const when = ready ? "ready!" : b ? span(secondsLeft(b, now)) : "";
    screen.put(col + Math.floor((POT_W - when.length) / 2), ROW_TIME, when, ready ? GOLD : true);
    if (chosen) screen.put(col + 2, ROW_MARK, "^^^^", "#ffffff");
    screen.area("pot:" + i, col, ROW_BUBBLES, POT_W, ROW_MARK - ROW_BUBBLES + 1);
  }
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const rank = rankOf(S.earned), r = RECIPES[S.recipe];
  screen.line(0, "WIZARD'S TOWER", "gold " + short(S.gold));
  const what = rank.name + (rank.next ? ". next: " + rank.next.name + " at " + short(rank.next.from) : "");
  screen.put(0, 1, what.slice(0, screen.cols), true);

  drawPots(now);

  // The recipe that Space would put on, with arrows to change it.
  screen.put(0, ROW_RECIPE, "brew:", true);
  screen.button("recipe:back", 6, ROW_RECIPE, "<");
  screen.put(8, ROW_RECIPE, r.name, r.colour);
  screen.button("recipe:next", 9 + r.name.length, ROW_RECIPE, ">");
  const takes = "takes " + howLong(brewSeconds(S, S.recipe));
  screen.put(screen.cols - takes.length, ROW_RECIPE, takes, true);
  screen.put(0, ROW_FACTS, "costs " + r.cost + " gold to put on, sells for " + short(valueOf(S, S.recipe)), S.gold < r.cost ? DIM : true);

  let says;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else says = advice(S, now);
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), true);

  SHOP.forEach((item, i) => {
    const row = ROW_SHOP + i, cost = costOf(S, item.id), dim = S.gold < cost, price = isFinite(cost) ? short(cost) : "done";
    const about = item.id === "pots" ? "you have " + S.pots + " of " + MOST_POTS
      : item.id === "recipe" ? (isFinite(cost) ? "next: " + RECIPES[S.known].name : "you know them all")
      : item.does;
    screen.put(0, row, (i + 1) + " " + item.name, dim);
    screen.put(20, row, about, true);
    if (item.id === "fire" || item.id === "bottles") screen.put(37, row, "x" + S[item.id], true);
    screen.put(screen.cols - price.length, row, price, dim);
    screen.area("buy:" + item.id, 0, row, screen.cols);
  });
  screen.flush();
}

export const wizardsTower = {
  id: "wizards-tower",
  title: "Wizard's Tower",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    S = normalise(load(SAVE, null), now);
    view = { says: "", saysUntil: 0, lastSave: now, paused: false };
    const done = readyCount(S, now);
    if (done && S.last < now - 60000) say("while you were away " + done + (done === 1 ? " potion" : " potions") + " finished brewing", now);
    S.last = now;
    save(SAVE, S);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { if (name) act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) { S.last = Date.now(); save(SAVE, S); }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The potions go on brewing, as when the game is closed.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    S.last = Date.now();
    save(SAVE, S);
    view.paused = true;
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    view.lastSave = now;
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // Left and right choose a cauldron; up and down choose a recipe. Space or
  // Enter collects from it or brews in it. C collects everything that is
  // ready. 1 to 4 buy from the list.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "space" || name === "enter") act("use", now);
    else if (name === "c") act("all", now);
    else if (name === "right") act("sel:next", now);
    else if (name === "left") act("sel:back", now);
    else if (name === "down") act("recipe:next", now);
    else if (name === "up") act("recipe:back", now);
    else if (name >= "1" && name <= String(SHOP.length)) act("buy:" + SHOP[Number(name) - 1].id, now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer }),
};
