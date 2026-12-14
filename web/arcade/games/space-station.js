// Space Station: an idle building game made of text.
//
// You run a small station. Labs make science, and science pays for more
// modules. But a lab needs power and somebody to work in it; the crew need
// cabins and air; air comes from gardens, which need power too. Build too
// much of one thing and the rest runs short and slows down, so the game is
// keeping the station in balance as it grows.
//
// Click the station (or press Space) to run an experiment by hand. The labs
// carry on while the game is closed, for up to eight hours.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";

const SAVE = "spaceStation_v1";

// ------------------------------------------------------------------ rules
const AWAY_CAP_S = 8 * 3600;        // the labs work 8 hours without you, no more
const WORK_GAP_MS = 100;            // the fastest experiments can be run by hand
// What the station has before anything is added: the core, and you.
const CORE = { power: 3, air: 2, crew: 1 };
const SOLAR_POWER = 4, GARDEN_AIR = 3, CABIN_CREW = 2;
const GARDEN_USES = 2, CABIN_USES = 1, LAB_USES = 3;    // power
const LAB_RATE = 0.05;              // science a second from one working lab: 3 a minute

// What science can buy. first: what the first one costs. grows: how many
// times dearer each next one is.
// (These numbers were tuned with a simulation: a player who looks in twice
// a day has a "station" on day one, an "orbital lab" in about three days, a
// "star port" in about a week, and the last kind in about a month.)
const SHOP = [
  { id: "solar", name: "solar panel", does: "+4 power", first: 10, grows: 1.25 },
  { id: "gardens", name: "air garden", does: "+3 air, -2 power", first: 15, grows: 1.3 },
  { id: "cabins", name: "crew cabin", does: "+2 crew, -1 power", first: 25, grows: 1.35 },
  { id: "labs", name: "science lab", does: "science, -3 power", first: 40, grows: 1.5 },
  { id: "research", name: "research", does: "labs make double", first: 500, grows: 6 },
];

// What the station is called, by how much science it has ever made.
const RANKS = [
  { from: 0, name: "outpost" },
  { from: 1000, name: "station" },
  { from: 25000, name: "research base" },
  { from: 500000, name: "orbital lab" },
  { from: 1e7, name: "star port" },
  { from: 2.5e8, name: "deep space hub" },
];

// How the station is running. A share is 1 when there is enough, and less
// when there is not: short of power, the gardens and labs slow down; short
// of air, the crew do.
function rates(s) {
  const powerMade = CORE.power + s.solar * SOLAR_POWER;
  const powerUsed = s.gardens * GARDEN_USES + s.cabins * CABIN_USES + s.labs * LAB_USES;
  const powerShare = powerUsed > powerMade ? powerMade / powerUsed : 1;
  const crew = CORE.crew + s.cabins * CABIN_CREW;
  const airMade = CORE.air + s.gardens * GARDEN_AIR * powerShare;
  const airShare = crew > airMade ? airMade / crew : 1;
  const staffed = Math.min(s.labs, crew);         // every lab needs one of the crew
  const boost = Math.pow(2, s.research);
  return { powerMade, powerUsed, powerShare, crew, airMade, airUsed: crew, airShare, staffed, boost, hand: boost, science: staffed * LAB_RATE * boost * powerShare * airShare };
}

function costOf(s, id) {
  const item = SHOP.find((x) => x.id === id);
  return item ? Math.ceil(item.first * Math.pow(item.grows, s[id])) : Infinity;
}

function buy(s, id) {
  const cost = costOf(s, id);
  if (!isFinite(cost) || s.science < cost) return false;
  s.science -= cost;
  s[id]++;
  return true;
}

function rankOf(earned) {
  let i = 0;
  while (i + 1 < RANKS.length && earned >= RANKS[i + 1].from) i++;
  return { ...RANKS[i], next: RANKS[i + 1] || null };
}

// The one thing most worth fixing, in words. "" when all is well.
function advice(s) {
  const r = rates(s), pct = (share) => Math.round(share * 100) + "%";
  if (s.labs === 0) return "click the station, or press Space, to experiment";
  if (r.powerShare < 1) return "short of power: all at " + pct(r.powerShare) + ". add solar panels";
  if (r.airShare < 1) return "short of air: crew at " + pct(r.airShare) + ". add an air garden";
  if (s.labs > r.crew) return (s.labs - r.crew) + (s.labs - r.crew === 1 ? " lab stands" : " labs stand") + " empty. add a crew cabin";
  if (r.crew > s.labs + 1) return (r.crew - s.labs) + " crew have nothing to do. add a science lab";
  return "";
}

function gain(s, amount) {
  s.science += amount;
  s.earned += amount;
  return amount;
}

// One experiment by hand.
const work = (s) => gain(s, rates(s).hand);
// The labs working for some seconds.
const passFor = (s, seconds) => gain(s, rates(s).science * Math.max(0, seconds));

// Catch up on the time since the save was last touched.
function away(s, now) {
  const seconds = Math.min(AWAY_CAP_S, Math.max(0, (now - s.last) / 1000));
  s.last = now;
  return { seconds, science: passFor(s, seconds) };
}

function blank(now) {
  return { v: 1, solar: 0, gardens: 0, cabins: 0, labs: 0, research: 0, science: 0, earned: 0, last: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now) {
  const s = blank(now);
  if (!saved || typeof saved !== "object") return s;
  const whole = (v, max) => (Number.isInteger(v) && v >= 0 ? Math.min(v, max) : 0);
  ["solar", "gardens", "cabins", "labs"].forEach((k) => { s[k] = whole(saved[k], 400); });
  s.research = whole(saved.research, 40);
  const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : 0);
  s.science = num(saved.science);
  s.earned = Math.max(s.science, num(saved.earned));
  if (typeof saved.last === "number" && saved.last > 0 && saved.last <= now) s.last = saved.last;
  return s;
}

// The modules that hang under the station, in the order they are drawn:
// lab, garden, cabin, and round again, until each kind runs out.
function hung(s) {
  const left = { labs: s.labs, gardens: s.gardens, cabins: s.cabins }, out = [];
  while (left.labs + left.gardens + left.cabins > 0) {
    ["labs", "gardens", "cabins"].forEach((k) => { if (left[k] > 0) { left[k]--; out.push(k); } });
  }
  return out;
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
// A rate or an amount that may not be whole: 0.7, 12.5, 340, 12.3k.
function amount(v) {
  const one = Math.round(v * 10) / 10;
  return one < 100 && one !== Math.round(one) ? one.toFixed(1) : short(Math.round(v));
}

export const rules = {
  AWAY_CAP_S, WORK_GAP_MS, LAB_RATE, CORE, SOLAR_POWER, GARDEN_AIR, CABIN_CREW, GARDEN_USES, CABIN_USES, LAB_USES, SHOP, RANKS,
  rates, costOf, buy, rankOf, advice, work, passFor, away, blank, normalise, hung, short, amount,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const ROW_PANELS = 3, ROW_MASTS = 4, ROW_SPINE = 5, ROW_STRUTS = 6, ROW_HUNG = 7;
const ROW_POWER = 9, ROW_AIR = 10, ROW_CREW = 11, ROW_SAYS = 12, ROW_SHOP = 13;
const SLOTS = 12, SLOT_W = 4, FIRST_COL = 1;
const CORE_COL = 22, CORE_TEXT = "[CORE]";
const DIM = "rgba(255,255,255,.3)", SOLAR = "#ffd84d", GARDEN = "#7fdc5a", CABIN = "#c9d3dd", LAB = "#7fd4ff", GOOD = "#7fdc5a", BAD = "#ff6470";
const TICK_MS = 250;

let screen = null, timer = null;
let S = null;
let view = null;

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

function sayAway(gone, now) {
  if (gone.science >= 1) say("while you were away the labs made " + short(gone.science), now);
}

// Say so when the station has grown into the next kind.
function sayRank(before, now) {
  const after = rankOf(S.earned).name;
  if (after !== before) say("the " + before + " has grown into " + (/^[aeiou]/.test(after) ? "an " : "a ") + after, now);
}

function act(name, now) {
  if (!S || view.paused) return;
  const before = rankOf(S.earned).name;
  if (name === "work") {
    if (now - view.lastWork < WORK_GAP_MS) return;
    view.lastWork = now;
    view.zapUntil = now + 200;
    work(S);
    sayRank(before, now);
  } else if (name.indexOf("buy:") === 0) {
    const item = SHOP.find((x) => x.id === name.slice(4));
    if (!item) return;
    const cost = costOf(S, item.id);
    if (buy(S, item.id)) {
      const r = rates(S);
      say(item.id === "solar" ? "solar panel added. power: " + r.powerMade + " made, " + r.powerUsed + " used"
        : item.id === "gardens" ? "air garden added. air: " + amount(r.airMade) + " made, " + r.airUsed + " used"
        : item.id === "cabins" ? "crew cabin added. the crew is now " + r.crew
        : item.id === "labs" ? "science lab added. " + amount(r.science * 60) + " science a minute"
        : "research done. a lab now makes " + short(r.boost * LAB_RATE * 60) + " a minute", now);
    } else say("that costs " + short(cost) + " science", now);
  } else return;
  S.last = now;
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now(), before = rankOf(S.earned).name;
  passFor(S, Math.min(5000, Math.max(0, now - view.lastTick)) / 1000);
  view.lastTick = now;
  sayRank(before, now);
  S.last = now;
  if (now - view.lastSave >= 15000) { save(SAVE, S); view.lastSave = now; }
  draw(now);
}

// A number from 0 up to 1 that is always the same for the same place.
const speck = (col, row) => { const v = Math.sin(col * 12.9898 + row * 78.233) * 43758.5453; return v - Math.floor(v); };

function drawStation(now) {
  const r = rates(S), beat = Math.floor(now / 500);
  const slotCol = (i) => FIRST_COL + i * SLOT_W;
  // Solar panels stand on top.
  const panels = S.solar > SLOTS ? SLOTS - 1 : S.solar;
  for (let i = 0; i < panels; i++) {
    screen.put(slotCol(i), ROW_PANELS, "[#]", SOLAR);
    screen.put(slotCol(i) + 1, ROW_MASTS, "|", DIM);
  }
  if (S.solar > SLOTS) screen.put(slotCol(SLOTS - 1), ROW_PANELS, ("+" + (S.solar - panels)).slice(0, 4), SOLAR);
  // The long beam everything is fixed to, with the core in the middle.
  screen.put(FIRST_COL, ROW_SPINE, "=".repeat(SLOTS * SLOT_W), "rgba(255,255,255,.55)");
  screen.put(CORE_COL, ROW_SPINE, CORE_TEXT, "#ffffff");
  screen.put(beat % 2 ? CORE_COL - 1 : CORE_COL + CORE_TEXT.length, ROW_SPINE, "*", now < view.zapUntil ? "#ffffff" : SOLAR);
  // Labs, gardens and cabins hang underneath.
  const list = hung(S), shown = list.length > SLOTS ? SLOTS - 1 : list.length;
  let labsSeen = 0;
  for (let i = 0; i < shown; i++) {
    const kind = list[i], col = slotCol(i);
    screen.put(col + 1, ROW_STRUTS, "|", DIM);
    if (kind === "gardens") screen.put(col, ROW_HUNG, "(%)", GARDEN);
    else if (kind === "cabins") screen.put(col, ROW_HUNG, "[o]", CABIN);
    else {
      // A lab with nobody in it is dark. A working one flickers.
      const busy = labsSeen++ < r.staffed;
      screen.put(col, ROW_HUNG, busy ? (r.science > 0 && (beat + i) % 2 ? "<+>" : "<*>") : "< >", busy ? LAB : DIM);
    }
  }
  if (list.length > SLOTS) screen.put(slotCol(SLOTS - 1), ROW_HUNG, ("+" + (list.length - shown)).slice(0, 4), CABIN);
  // A few far-off stars, which come and go. They are put in last, and only
  // where there is clear space, so one is never mistaken for part of the
  // station.
  const clear = (col, row) => col < 0 || col >= screen.cols || screen.charAt(col, row) === " ";
  for (let row = 2; row <= 8; row++) {
    for (let col = 0; col < screen.cols; col++) {
      const v = speck(col, row);
      if (v < 0.05 && (Math.floor(now / 1500 + v * 140) % 4) !== 0 && clear(col - 1, row) && clear(col, row) && clear(col + 1, row)) screen.put(col, row, v < 0.025 ? "." : "'", DIM);
    }
  }
  screen.area("work", 0, 2, screen.cols, 7);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const r = rates(S), rank = rankOf(S.earned);
  screen.line(0, "SPACE STATION", "science " + short(S.science));
  const what = rank.name + (rank.next ? ". next: " + rank.next.name + " at " + short(rank.next.from) : "");
  const rate = r.science > 0 ? "+" + amount(r.science * 60) + " a minute" : "";
  screen.put(0, 1, what, true);
  if (what.length + rate.length < screen.cols) screen.put(screen.cols - rate.length, 1, rate, true);

  drawStation(now);

  const state = (ok) => [ok ? "ok" : "short", ok ? GOOD : BAD];
  const power = state(r.powerShare >= 1), air = state(r.airShare >= 1);
  screen.put(0, ROW_POWER, "power  " + short(r.powerMade) + " made, " + short(r.powerUsed) + " used", true);
  screen.put(screen.cols - power[0].length, ROW_POWER, power[0], power[1]);
  screen.put(0, ROW_AIR, "air    " + amount(r.airMade) + " made, " + short(r.airUsed) + " used", true);
  screen.put(screen.cols - air[0].length, ROW_AIR, air[0], air[1]);
  screen.put(0, ROW_CREW, "crew   " + short(r.crew) + (S.labs ? "     labs with crew: " + short(r.staffed) + " of " + short(S.labs) : ""), true);

  let says;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else says = advice(S);
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), true);

  SHOP.forEach((item, i) => {
    const row = ROW_SHOP + i, cost = costOf(S, item.id), dim = S.science < cost, price = short(cost);
    screen.put(0, row, (i + 1) + " " + item.name, dim);
    screen.put(15, row, item.does, true);
    screen.put(34, row, "x" + S[item.id], true);
    screen.put(screen.cols - price.length, row, price, dim);
    screen.area("buy:" + item.id, 0, row, screen.cols);
  });
  screen.flush();
}

export const spaceStation = {
  id: "space-station",
  title: "Space Station",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    S = normalise(load(SAVE, null), now);
    view = { says: "", saysUntil: 0, zapUntil: 0, lastWork: 0, lastTick: now, lastSave: now, paused: false };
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

  // You left the desktop. The labs carry on, as when the game is closed.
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

  // Space or Enter runs an experiment. 1 to 5 buy from the list.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "space" || name === "enter") act("work", now);
    else if (name >= "1" && name <= String(SHOP.length)) act("buy:" + SHOP[Number(name) - 1].id, now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer }),
};
