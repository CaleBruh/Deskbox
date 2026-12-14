// Lemonade Stand: an idle game made of text, run by the real weather.
//
// You have a stand and one thing to decide: the price of a cup. The stand
// is open from 8 in the morning to 8 at night, real time, and sells by
// itself whether the game is open or not. How many people pass, and how
// much they will pay, depends on the real weather outside: the game reads
// the same weather the Weather geeklet on this desktop shows. On a hot day
// everyone wants lemonade; in the cold the stand sells hot lemon instead;
// in rain or snow hardly anyone comes by.
//
// Money buys a bigger sign, a better recipe, another jug and an awning.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { readWeather } from "../files.js";

const SAVE = "lemonadeStand_v1";

// ------------------------------------------------------------------ rules
const OPEN_H = 8, CLOSE_H = 20;     // opening hours, by the clock on this Mac
const AWAY_CAP_S = 3 * 86400;       // the stand runs itself for three days, no more
const PASSING = 30;                 // people an hour who pass a plain stand on a fine day
const TOP_PRICE = 2;                // nobody pays more than about this at a plain stand
const CUP_COST = 0.2;               // what a cup costs you to make
const SERVE = 20;                   // cups an hour one jug can pour
const PRICE_MIN = 0.25, PRICE_MAX = 9.95;

// The kinds of weather, and what share of the usual passers-by still come.
const KINDS = {
  sunny: { people: 1, words: "sunny" },
  fair: { people: 0.9, words: "fair" },
  cloudy: { people: 0.75, words: "cloudy" },
  fog: { people: 0.6, words: "foggy" },
  rain: { people: 0.4, words: "rain" },
  storm: { people: 0.2, words: "storm" },
  snow: { people: 0.35, words: "snow" },
};
// The weather codes the Weather geeklet's source uses, sorted into kinds.
const CODES = {
  sunny: [113], fair: [116], cloudy: [119, 122], fog: [143, 248, 260],
  rain: [176, 263, 266, 293, 296, 353, 281, 284, 311],
  storm: [200, 299, 302, 305, 308, 356, 359, 386, 389, 314],
  snow: [179, 182, 185, 227, 230, 317, 320, 323, 326, 329, 332, 335, 338, 350, 362, 365, 368, 371, 374, 377, 392, 395],
};
function kindOf(code) {
  const n = Number(code);
  return Object.keys(CODES).find((k) => CODES[k].indexOf(n) >= 0) || "cloudy";
}

// What money can buy. first: what the first one costs. grows: how many
// times dearer each next one is. most: how many you can have.
const SHOP = [
  { id: "sign", name: "bigger sign", does: "more people stop", first: 40, grows: 1.7, most: 99 },
  { id: "recipe", name: "better recipe", does: "they pay more", first: 60, grows: 1.8, most: 99 },
  { id: "jugs", name: "another jug", does: "serve more an hour", first: 50, grows: 1.7, most: 99 },
  { id: "awning", name: "awning", does: "less lost to rain", first: 150, grows: 3, most: 3 },
];

// What the stand is called, by how much it has ever earned.
const RANKS = [
  { from: 0, name: "cardboard box" },
  { from: 100, name: "table and jug" },
  { from: 500, name: "proper stand" },
  { from: 2000, name: "painted cart" },
  { from: 6000, name: "corner kiosk" },
  { from: 18000, name: "lemonade empire" },
];
// (Tuned with a simulation of one look a day with the best price: starting
// in winter the last name comes after about six weeks, in summer after
// about three. It is a slow game on purpose: one real day is one day.)

// Turn the line read from the weather file into { temp, kind, words }.
// Gives null if it is not a line of weather.
function parseWeather(text) {
  const part = String(text || "").trim().split("\t");
  if (part.length < 2 || part[0] === "" || !isFinite(Number(part[0])) || !isFinite(Number(part[1]))) return null;
  const temp = Math.max(-60, Math.min(140, Math.round(Number(part[0])))), kind = kindOf(part[1]);
  const words = (part[2] || KINDS[kind].words).replace(/[^A-Za-z ,]/g, "").trim().slice(0, 16).toLowerCase() || KINDS[kind].words;
  return { temp, kind, words, real: true };
}

// Weather to use when the real weather cannot be read: always the same for
// the same day, mild in spring and autumn, hot in summer, cold in winter.
function madeUpWeather(dayKey) {
  const part = dayKey.split("-").map(Number), n = part[0] * 372 + part[1] * 31 + part[2];
  const v = (k) => { const x = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const season = Math.cos(((part[1] - 7) / 12) * 2 * Math.PI);          // 1 in July, -1 in January
  const temp = Math.round(58 + season * 26 + (v(1) - 0.5) * 16);
  const roll = v(2), wet = temp <= 33 ? "snow" : "rain";
  const kind = roll < 0.4 ? "sunny" : roll < 0.6 ? "fair" : roll < 0.78 ? "cloudy" : roll < 0.83 ? "fog" : roll < 0.95 ? wet : temp <= 33 ? "snow" : "storm";
  return { temp, kind, words: KINDS[kind].words, real: false };
}

// How much people want a drink. Hot days: lots of lemonade. Mild days:
// least. Cold days: the stand sells hot lemon, and the colder the better.
const HOT_LEMON_BELOW = 45;
const drinkOf = (temp) => (temp < HOT_LEMON_BELOW ? "hot lemon" : "lemonade");
function thirst(temp) {
  if (temp < HOT_LEMON_BELOW) return Math.min(1, 0.6 + ((HOT_LEMON_BELOW - temp) / 45) * 0.4);
  return Math.max(0.5, Math.min(1.6, 0.5 + ((temp - 55) / 40) * 1.1));
}

// The share of the usual passers-by who still come in this weather. Each
// awning wins back a quarter of those the weather kept away.
const peopleShare = (s, w) => { const base = KINDS[w.kind].people; return base + (1 - base) * 0.25 * s.awning; };
// People an hour who pass and might stop.
const passing = (s, w) => PASSING * (1 + 0.25 * s.sign) * peopleShare(s, w) * thirst(w.temp);
// The price at which nobody at all would buy.
const ceiling = (s, w) => TOP_PRICE * (1 + 0.15 * s.recipe) * (0.7 + 0.3 * thirst(w.temp));
// The share of those passing who buy at the price.
const buying = (s, w) => Math.max(0, Math.min(1, 1 - s.price / ceiling(s, w)));
const capacity = (s) => SERVE * (1 + 0.5 * s.jugs);
// What an hour of trading comes to: cups wanted, cups sold, and profit.
function hourOf(s, w) {
  const wanted = passing(s, w) * buying(s, w), cups = Math.min(wanted, capacity(s));
  return { wanted, cups, profit: cups * (s.price - CUP_COST) };
}

const pad2 = (n) => (n < 10 ? "0" : "") + n;
const dayKey = (ms) => { const d = new Date(ms); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); };
const dayStart = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const isOpen = (ms) => { const h = new Date(ms).getHours(); return h >= OPEN_H && h < CLOSE_H; };
// Seconds the stand was open between two moments on the same day.
function openSeconds(from, to) {
  const start = dayStart(from), a = Math.max(from, start + OPEN_H * 3600000), b = Math.min(to, start + CLOSE_H * 3600000);
  return Math.max(0, (b - a) / 1000);
}

// Trade from s.last up to now. The weather w is used for today; for days
// that went by unseen, the weather the stand last knew. Gives what was
// sold and made in all.
function trade(s, now, w) {
  let from = Math.max(s.last, now - AWAY_CAP_S * 1000), cups = 0, profit = 0;
  if (!(from <= now)) from = now;
  const sell = (a, b, weather) => {
    const h = hourOf(s, weather), hours = openSeconds(a, b) / 3600;
    s.sold += h.cups * hours; s.made += h.profit * hours;
    s.money += h.profit * hours; s.earned += h.profit * hours;
    cups += h.cups * hours; profit += h.profit * hours;
  };
  // A day is closed when the date changes: its numbers become "yesterday".
  const closeDay = (nextDay) => { s.yesterday = { day: s.day, sold: s.sold, made: s.made, kind: s.weather.kind, temp: s.weather.temp }; s.day = nextDay; s.sold = 0; s.made = 0; };
  if (dayKey(from) !== s.day) closeDay(dayKey(from));
  let guard = 0;
  while (dayKey(from) !== dayKey(now) && guard++ < 6) {
    const next = dayStart(from) + 26 * 3600000;       // some time on the next day, whatever the clocks did
    sell(from, dayStart(from) + 24 * 3600000, s.weather);
    from = dayStart(next);
    closeDay(dayKey(from));
  }
  sell(from, now, w);
  s.weather = { temp: w.temp, kind: w.kind, words: w.words, real: !!w.real };
  s.last = now;
  return { cups, profit };
}

function costOf(s, id) {
  const item = SHOP.find((x) => x.id === id);
  return item && s[id] < item.most ? Math.ceil(item.first * Math.pow(item.grows, s[id])) : Infinity;
}

function buy(s, id) {
  const cost = costOf(s, id);
  if (!isFinite(cost) || s.money < cost) return false;
  s.money -= cost;
  s[id]++;
  return true;
}

// Change the price by some cents, keeping it sensible.
function reprice(s, cents) {
  s.price = Math.max(PRICE_MIN, Math.min(PRICE_MAX, Math.round((s.price * 100 + cents) / 5) * 5 / 100));
  return s.price;
}

function rankOf(earned) {
  let i = 0;
  while (i + 1 < RANKS.length && earned >= RANKS[i + 1].from) i++;
  return { ...RANKS[i], next: RANKS[i + 1] || null };
}

// The one thing most worth knowing, in words. "" when there is nothing.
function advice(s, w, now) {
  if (!isOpen(now)) return "closed for the night. it opens again at " + OPEN_H;
  const h = hourOf(s, w);
  if (buying(s, w) <= 0) return "nobody will pay that much today. lower the price";
  if (h.wanted > capacity(s) * 1.05) return "a queue! charge more, or buy another jug";
  if (buying(s, w) < 0.15) return "hardly anyone pays that much. try a lower price";
  if (s.price <= CUP_COST) return "you lose money on every cup at that price";
  if (!w.real) return "no real weather found, so this weather is made up";
  return "";
}

function blank(now) {
  const w = madeUpWeather(dayKey(now));
  return { v: 1, price: 1, money: 0, earned: 0, sign: 0, recipe: 0, jugs: 0, awning: 0, day: dayKey(now), sold: 0, made: 0, yesterday: null, weather: w, last: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now) {
  const s = blank(now);
  if (!saved || typeof saved !== "object") return s;
  const whole = (v, max) => (Number.isInteger(v) && v >= 0 ? Math.min(v, max) : 0);
  SHOP.forEach((item) => { s[item.id] = whole(saved[item.id], item.most); });
  const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : 0);
  s.price = typeof saved.price === "number" && isFinite(saved.price) ? saved.price : 1;
  reprice(s, 0);
  s.money = num(saved.money);
  s.earned = Math.max(s.money, num(saved.earned));
  if (typeof saved.last === "number" && saved.last > 0 && saved.last <= now) s.last = saved.last;
  if (typeof saved.day === "string" && /^\d{4}-\d\d-\d\d$/.test(saved.day) && saved.day <= dayKey(now)) { s.day = saved.day; s.sold = num(saved.sold); s.made = num(saved.made); }
  const okWeather = (w) => w && typeof w === "object" && isFinite(w.temp) && KINDS[w.kind];
  if (okWeather(saved.weather)) s.weather = { temp: Math.round(saved.weather.temp), kind: saved.weather.kind, words: String(saved.weather.words || KINDS[saved.weather.kind].words).slice(0, 16), real: !!saved.weather.real };
  const y = saved.yesterday;
  if (y && typeof y === "object" && typeof y.day === "string" && okWeather(y)) s.yesterday = { day: y.day.slice(0, 10), sold: num(y.sold), made: num(y.made), kind: y.kind, temp: Math.round(y.temp) };
  return s;
}

// Money: $0.85, $171.20, $12.3k.
function money(v) {
  if (v < 10000) return "$" + (Math.floor(v * 100 + 1e-6) / 100).toFixed(2);
  const units = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "k"]];
  for (const [size, letter] of units) if (v >= size) { const n = v / size; return "$" + (n >= 100 ? Math.floor(n) : Math.floor(n * 10) / 10) + letter; }
  return "$" + Math.floor(v);
}

export const rules = {
  OPEN_H, CLOSE_H, AWAY_CAP_S, PASSING, TOP_PRICE, CUP_COST, SERVE, PRICE_MIN, PRICE_MAX, KINDS, CODES, SHOP, RANKS, HOT_LEMON_BELOW,
  kindOf, parseWeather, madeUpWeather, drinkOf, thirst, peopleShare, passing, ceiling, buying, capacity, hourOf,
  dayKey, dayStart, isOpen, openSeconds, trade, costOf, buy, reprice, rankOf, advice, blank, normalise, money,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const SKY_COL = 1, SKY_ROW = 3, ROW_WORDS = 7, ROW_TEMP = 8;
const STAND_COL = 17, STAND_ROW = 4;
const QUEUE_COLS = [34, 38, 42, 46], QUEUE_ROW = 6;
const ROW_TODAY = 9, ROW_HOUR = 10, ROW_SAYS = 11, ROW_PRICE = 12, ROW_SHOP = 14;
const DIM = "rgba(255,255,255,.3)", SUN = "#ffd84d", CLOUD = "#c9d3dd", WET = "#7fd4ff", LEMON = "#ffe55c", WOOD = "#c8a46a", GOOD = "#7fdc5a";
const TICK_MS = 500, WEATHER_EVERY_MS = 10 * 60000;

// The sky, three rows of it, for each kind of weather. Two pictures each,
// shown in turn.
const SKIES = {
  sunny: [[" \\ | / ", "-- O --", " / | \\ "], ["  \\|/  ", " --O-- ", "  /|\\  "]],
  fair: [["  \\ /  .-. ", " - O .(   )", "  / \\(___._)"], ["   |   .-. ", " --O-.(   )", "   | (___._)"]],
  cloudy: [["    .--.   ", " .-(    ). ", "(___.__)__)"], ["   .--.    ", ".-(    ).  ", "(___.__)__)"]],
  fog: [["_ - _ - _ -", " _ - _ - _ ", "_ - _ - _ -"], [" _ - _ - _ ", "_ - _ - _ -", " _ - _ - _ "]],
  rain: [[" .-(    ). ", "(___.__)__)", " ' ' ' ' ' "], [" .-(    ). ", "(___.__)__)", "' ' ' ' '  "]],
  storm: [[" .-(    ). ", "(___.__)__)", " ' /_ ' ' '"], [" .-(    ). ", "(___.__)__)", "' ' / ' '  "]],
  snow: [[" .-(    ). ", "(___.__)__)", " * . * . * "], [" .-(    ). ", "(___.__)__)", " . * . * . "]],
};
const SKY_LOOK = { sunny: SUN, fair: SUN, cloudy: CLOUD, fog: CLOUD, rain: WET, storm: WET, snow: "#ffffff" };

let screen = null, timer = null;
let S = null;
let view = null;

const weatherNow = () => view.weather || S.weather;

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

function sayAway(gone, now) {
  if (gone.cups >= 1) say("while you were away: " + Math.floor(gone.cups) + " cups, " + money(gone.profit), now);
}

// Ask for the real weather. The answer comes a moment later.
function askWeather(now) {
  view.askedAt = now;
  try { Promise.resolve(readWeather()).then((text) => lemonadeStand.weatherIs(text), () => {}); } catch (e) {}
}

function act(name, now) {
  if (!S || view.paused) return;
  const before = rankOf(S.earned).name;
  trade(S, now, weatherNow());
  if (name.indexOf("price:") === 0) {
    reprice(S, Number(name.slice(6)) || 0);
    const h = hourOf(S, weatherNow());
    say("at " + money(S.price) + " about " + Math.round(h.cups) + " cups an hour, " + money(h.profit) + " an hour", now);
  } else if (name.indexOf("buy:") === 0) {
    const item = SHOP.find((x) => x.id === name.slice(4));
    if (!item) return;
    const cost = costOf(S, item.id);
    if (!isFinite(cost)) say("the awning is as big as it can be", now);
    else if (buy(S, item.id)) {
      const w = weatherNow();
      say(item.id === "sign" ? "a bigger sign: " + Math.round(passing(S, w)) + " people an hour pass now"
        : item.id === "recipe" ? "a better recipe: some will pay up to " + money(ceiling(S, w))
        : item.id === "jugs" ? "another jug: you can serve " + Math.round(capacity(S)) + " an hour"
        : "an awning: " + Math.round(peopleShare(S, w) * 100) + "% still come in this weather", now);
    } else say("that costs " + money(cost), now);
  } else return;
  const after = rankOf(S.earned).name;
  if (after !== before) say("your " + before + " is now a " + after, now);
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now(), before = rankOf(S.earned).name;
  trade(S, now, weatherNow());
  const after = rankOf(S.earned).name;
  if (after !== before) say("your " + before + " is now a " + after, now);
  if (now - view.askedAt >= WEATHER_EVERY_MS) askWeather(now);
  if (now - view.lastSave >= 15000) { save(SAVE, S); view.lastSave = now; }
  draw(now);
}

function drawScene(now) {
  const w = weatherNow(), open = isOpen(now), beat = Math.floor(now / 1000);
  // The sky.
  SKIES[w.kind][beat % 2].forEach((line, i) => screen.put(SKY_COL, SKY_ROW + i, line, SKY_LOOK[w.kind]));
  screen.put(SKY_COL, ROW_WORDS, w.words, true);
  screen.put(SKY_COL, ROW_TEMP, w.temp + "°F" + (w.real ? "" : " (made up)"), true);
  // The stand, with its sign.
  const centre = (text) => { const left = Math.floor((12 - text.length) / 2); return " ".repeat(left) + text + " ".repeat(12 - text.length - left); };
  screen.put(STAND_COL, STAND_ROW, " ____________ ", WOOD);
  screen.put(STAND_COL, STAND_ROW + 1, "|            |", WOOD);
  screen.put(STAND_COL, STAND_ROW + 2, "|            |", WOOD);
  screen.put(STAND_COL, STAND_ROW + 3, "|____________|", WOOD);
  screen.put(STAND_COL, STAND_ROW + 4, " ||        || ", WOOD);
  screen.put(STAND_COL + 1, STAND_ROW + 1, centre(drinkOf(w.temp).toUpperCase()), LEMON);
  screen.put(STAND_COL + 1, STAND_ROW + 2, centre(open ? money(S.price) : "CLOSED"), open ? "#ffffff" : DIM);
  // The people waiting: more of them the busier it is.
  if (open) {
    const h = hourOf(S, w), waiting = h.cups <= 0 ? 0 : Math.min(QUEUE_COLS.length, Math.max(1, Math.round(h.wanted / 8)));
    for (let i = 0; i < waiting; i++) {
      const col = QUEUE_COLS[i], step = (beat + i) % 2;
      screen.put(col, QUEUE_ROW, " o ", "#ffffff");
      screen.put(col, QUEUE_ROW + 1, i === 0 && step ? "c|\\" : "/|\\", "#ffffff");
      screen.put(col, QUEUE_ROW + 2, step ? "/ \\" : " | ", "#ffffff");
    }
  }
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const w = weatherNow(), rank = rankOf(S.earned), h = hourOf(S, w), open = isOpen(now);
  screen.line(0, "LEMONADE STAND", money(S.money));
  const what = rank.name + (rank.next ? ". next: " + rank.next.name + " at " + money(rank.next.from).replace(/\.00$/, "") : "");
  screen.put(0, 1, what.slice(0, screen.cols), true);

  drawScene(now);

  screen.put(0, ROW_TODAY, "today: " + Math.floor(S.sold) + " cups, " + money(S.made), true);
  if (S.yesterday) { const y = "yesterday: " + Math.floor(S.yesterday.sold) + ", " + money(S.yesterday.made); if (y.length + 24 < screen.cols) screen.put(screen.cols - y.length, ROW_TODAY, y, true); }
  const hour = open ? Math.round(passing(S, w)) + " pass an hour, " + Math.round(buying(S, w) * 100) + "% buy; you can serve " + Math.round(capacity(S)) : "open " + OPEN_H + " to " + CLOSE_H + ", every day";
  screen.put(0, ROW_HOUR, hour.slice(0, screen.cols), true);
  let says;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else says = advice(S, w, now);
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), true);

  // The price, with something to click either side of it.
  const price = money(S.price);
  screen.put(0, ROW_PRICE, "price a cup", true);
  screen.button("price:-25", 13, ROW_PRICE, "<<");
  screen.button("price:-5", 16, ROW_PRICE, "<");
  screen.put(19, ROW_PRICE, price, "#ffffff");
  screen.button("price:5", 20 + price.length, ROW_PRICE, ">");
  screen.button("price:25", 22 + price.length, ROW_PRICE, ">>");
  screen.put(screen.cols - 13, ROW_PRICE, "or arrow keys", true);

  SHOP.forEach((item, i) => {
    const row = ROW_SHOP + i, cost = costOf(S, item.id), dim = S.money < cost, price2 = isFinite(cost) ? money(cost).replace(/\.00$/, "") : "done";
    screen.put(0, row, (i + 1) + " " + item.name, dim);
    screen.put(17, row, item.does, true);
    screen.put(37, row, "x" + S[item.id], true);
    screen.put(screen.cols - price2.length, row, price2, dim);
    screen.area("buy:" + item.id, 0, row, screen.cols);
  });
  screen.flush();
}

export const lemonadeStand = {
  id: "lemonade-stand",
  title: "Lemonade Stand",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    S = normalise(load(SAVE, null), now);
    view = { says: "", saysUntil: 0, lastSave: now, paused: false, weather: null, askedAt: 0, source: "not asked yet" };
    sayAway(trade(S, now, S.weather), now);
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
    const now = Date.now(), w = parseWeather(text);
    view.source = w ? "the Weather geeklet's file" : "made up (the weather file could not be read)";
    trade(S, now, weatherNow());              // settle up to now under the old weather first
    view.weather = w || madeUpWeather(dayKey(now));
    S.weather = { ...view.weather };
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) {
      if (!view || !view.paused) trade(S, Date.now(), weatherNow());
      save(SAVE, S);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The stand carries on, as when the game is closed.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    trade(S, now, weatherNow());
    save(SAVE, S);
    view.paused = true;
    draw(now);
  },

  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    sayAway(trade(S, now, weatherNow()), now);
    save(SAVE, S);
    view.lastSave = now;
    timer = setInterval(tick, TICK_MS);
    askWeather(now);
    draw(now);
  },

  // Left and right change the price by 5 cents, up and down by 25.
  // 1 to 4 buy from the list.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "right") act("price:5", now);
    else if (name === "left") act("price:-5", now);
    else if (name === "up") act("price:25", now);
    else if (name === "down") act("price:-25", now);
    else if (name >= "1" && name <= String(SHOP.length)) act("buy:" + SHOP[Number(name) - 1].id, now);
    draw(now);
  },

  // For the report from the real desktop: where the weather came from.
  report: () => (view && S ? { weatherFrom: view.source, weather: weatherNow(), price: S.price } : null),
  peek: () => ({ S, view, screen, tick, timer }),
};
