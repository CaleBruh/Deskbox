// Night Sky: an idle collecting game made of text.
//
// The sky turns once a day, so each constellation is overhead for only a
// few hours, and those hours come one hour later every day. Some are only
// up on certain days of the week, and some only briefly. When one you have
// not found is overhead, click its stars to trace it and it is yours.
// Finding all twelve means coming back at different times on different
// days. Found constellations earn stardust, even while the game is closed,
// and stardust buys lenses that make the others easier to catch.
//
// The constellations are made up for this desktop; they are not real ones.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded } from "../random.js";

const SAVE = "nightSky_v1";

// ------------------------------------------------------------------ rules
const SKY_W = 50, SKY_H = 12;
const HOUR_MS = 3600000;
const AWAY_CAP = 8;                 // hours away that count for stardust
// The sky is six patches, three across and two down. Two constellations
// share a patch, and are never overhead at the same time.
const SLOTS = [[1, 0], [18, 0], [35, 0], [1, 6], [18, 6], [35, 6]];
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

// kind: "common" is up for 4 hours every day. "weekday" is up for 6 hours,
// but only on the days listed. "rare" is up for only 2 hours.
// base: the hour it rises on day 0; it rises one hour later each day.
// stars: where each star is inside its patch, as [column, row].
const CONSTELLATIONS = [
  { id: "kettle", name: "The Kettle", kind: "common", base: 0, slot: 0, stars: [[2, 2], [5, 0], [9, 0], [12, 2], [10, 4], [4, 4]] },
  { id: "key", name: "The Key", kind: "common", base: 4, slot: 1, stars: [[1, 2], [4, 2], [7, 2], [10, 1], [12, 2], [10, 3]] },
  { id: "lamp", name: "The Lamp", kind: "common", base: 8, slot: 2, stars: [[6, 0], [4, 2], [8, 2], [6, 3], [6, 5], [3, 5], [9, 5]] },
  { id: "mug", name: "The Mug", kind: "common", base: 12, slot: 3, stars: [[3, 1], [9, 1], [9, 4], [3, 4], [12, 2], [12, 3]] },
  { id: "cat", name: "The Cat", kind: "common", base: 16, slot: 4, stars: [[2, 0], [5, 1], [8, 0], [5, 3], [9, 4], [12, 3]] },
  { id: "kite", name: "The Kite", kind: "common", base: 20, slot: 5, stars: [[6, 0], [2, 2], [10, 2], [6, 4], [8, 5]] },
  { id: "bicycle", name: "The Bicycle", kind: "weekday", days: [0, 6], base: 12, slot: 0, stars: [[2, 3], [5, 1], [8, 3], [11, 1], [12, 4], [1, 5]] },
  { id: "umbrella", name: "The Umbrella", kind: "weekday", days: [1, 3, 5], base: 16, slot: 1, stars: [[1, 2], [4, 0], [9, 0], [12, 2], [6, 2], [6, 5], [3, 5]] },
  { id: "anchor", name: "The Anchor", kind: "weekday", days: [2, 4], base: 20, slot: 2, stars: [[6, 0], [6, 2], [6, 4], [2, 3], [10, 3], [4, 5], [8, 5]] },
  { id: "comet", name: "The Comet", kind: "rare", base: 0, slot: 3, stars: [[1, 4], [4, 3], [7, 2], [10, 1], [12, 0]] },
  { id: "crown", name: "The Crown", kind: "rare", base: 4, slot: 4, stars: [[1, 3], [3, 0], [6, 2], [9, 0], [12, 3]] },
  { id: "lighthouse", name: "The Lighthouse", kind: "rare", base: 8, slot: 5, stars: [[6, 0], [6, 2], [4, 4], [8, 4], [2, 1], [10, 1]] },
];

// Lenses, bought with stardust.
const LENSES = [
  { id: "wide", cost: 30, about: "all stay an hour longer at each end" },
  { id: "day", cost: 100, about: "the named-day ones come out every day" },
  { id: "deep", cost: 250, about: "the rare ones stay for 4 hours, not 2" },
];
const TRACE_DUST = 1, SHOOT_DUST = 5;

const byId = (id) => CONSTELLATIONS.find((c) => c.id === id);

// Which day it is, counted in whole local days.
function dayNumber(date) {
  return Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / 86400000);
}

// How many hours a constellation is up for, and how much a wide lens adds.
function hoursUp(c, lens) {
  const length = c.kind === "common" ? 4 : c.kind === "weekday" ? 6 : lens.deep ? 4 : 2;
  return length + (lens.wide ? 2 : 0);
}

// The hour it rises today (0 to 24, may be a fraction below zero wrapped).
function risesAt(c, date, lens) {
  return (((c.base + dayNumber(date) - (lens.wide ? 1 : 0)) % 24) + 24) % 24;
}

// Is it overhead at this moment?
function isUp(c, date, lens) {
  if (c.kind === "weekday" && !lens.day && c.days.indexOf(date.getDay()) < 0) return false;
  const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  return (((hour - risesAt(c, date, lens)) % 24) + 24) % 24 < hoursUp(c, lens);
}

// How long until it is next overhead, in milliseconds: 0 if it is up now,
// null if not within 40 days. It looks ahead a quarter of an hour at a time.
function nextUp(c, date, lens) {
  for (let step = 0; step <= 40 * 96; step++) {
    if (isUp(c, new Date(date.getTime() + step * 900000), lens)) return step * 900000;
  }
  return null;
}

// "now", "in 45m", "in 3h 15m", "in 5 days".
function waitText(ms) {
  if (ms === null) return "not for a long while";
  if (ms <= 0) return "now";
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return "in " + minutes + "m";
  if (minutes < 48 * 60) return "in " + Math.floor(minutes / 60) + "h " + (minutes % 60 < 10 ? "0" : "") + (minutes % 60) + "m";
  return "in " + Math.round(minutes / 1440) + " days";
}

// Where a star is in the sky: column and row.
function starAt(c, k) {
  return { x: SLOTS[c.slot][0] + c.stars[k][0], y: SLOTS[c.slot][1] + c.stars[k][1] };
}

function blank(now) {
  return { v: 1, found: {}, traced: {}, dust: 0, lens: {}, caught: 0, last: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now) {
  const s = blank(now);
  if (!saved || typeof saved !== "object") return s;
  CONSTELLATIONS.forEach((c) => {
    if (saved.found && saved.found[c.id]) s.found[c.id] = true;
    const t = saved.traced && saved.traced[c.id];
    if (Array.isArray(t) && !s.found[c.id]) s.traced[c.id] = t.filter((k, i) => Number.isInteger(k) && k >= 0 && k < c.stars.length && t.indexOf(k) === i);
  });
  LENSES.forEach((l) => { if (saved.lens && saved.lens[l.id]) s.lens[l.id] = true; });
  if (typeof saved.dust === "number" && isFinite(saved.dust) && saved.dust >= 0) s.dust = saved.dust;
  if (Number.isInteger(saved.caught) && saved.caught >= 0) s.caught = saved.caught;
  if (typeof saved.last === "number" && saved.last > 0 && saved.last <= now) s.last = saved.last;
  return s;
}

const foundCount = (s) => CONSTELLATIONS.filter((c) => s.found[c.id]).length;
// Stardust an hour: one for each constellation found.
const dustRate = (s) => foundCount(s);

// Stardust for the time since the game was last looked at (8 hours at most).
function away(s, now) {
  const hours = Math.min(AWAY_CAP, Math.max(0, (now - s.last) / HOUR_MS));
  const gain = hours * dustRate(s);
  s.dust += gain;
  s.last = now;
  return { hours, gain };
}

// Trace one star. Gives "star", "found", or null if that star cannot be
// traced (not overhead, already traced, or already found).
function trace(s, id, k, date) {
  const c = byId(id);
  if (!c || s.found[id] || k < 0 || k >= c.stars.length || !isUp(c, date, s.lens)) return null;
  const done = s.traced[id] || (s.traced[id] = []);
  if (done.indexOf(k) >= 0) return null;
  done.push(k);
  s.dust += TRACE_DUST;
  if (done.length < c.stars.length) return "star";
  s.found[id] = true;
  delete s.traced[id];
  return "found";
}

function buyLens(s, id) {
  const lens = LENSES.find((l) => l.id === id);
  if (!lens || s.lens[id] || s.dust < lens.cost) return false;
  s.dust -= lens.cost;
  s.lens[id] = true;
  return true;
}

// The next constellation you have not found, and how long until it is up.
function nextNew(s, date) {
  let best = null;
  CONSTELLATIONS.forEach((c) => {
    if (s.found[c.id]) return;
    const wait = nextUp(c, date, s.lens);
    if (wait !== null && (!best || wait < best.wait)) best = { c, wait };
  });
  return best;
}

export const rules = {
  SKY_W, SKY_H, SLOTS, CONSTELLATIONS, LENSES, AWAY_CAP, TRACE_DUST, SHOOT_DUST, DAY_NAMES,
  byId, dayNumber, hoursUp, risesAt, isUp, nextUp, waitText, starAt, blank, normalise, foundCount, dustRate, away, trace, buyLens, nextNew,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const SKY_TOP = 2, ROW_RULE = 14, ROW_SAYS = 15, ROW_LENS = 16, ROW_BUTTONS = 17;
const GOLD = "#ffd84d", TRACED = "#7fd4ff", NEW = "#ffffff", STREAK = "#cfe8ff";
const FAINT = ["rgba(255,255,255,.22)", "rgba(255,255,255,.5)"];
const TICK_MS = 100;

let screen = null, timer = null, rng = null;
let S = null;
let view = null;
let backdrop = [];      // the faint stars behind everything

function makeBackdrop() {
  const r = seeded("night-sky-backdrop"), stars = [];
  for (let i = 0; i < 46; i++) stars.push({ x: r.int(SKY_W), y: r.int(SKY_H), ch: r.pick([".", ".", ".", "'"]), phase: r.next() * 6.28, rate: 0.6 + r.next() });
  return stars;
}

function freshView(now) {
  return { list: false, says: "", saysUntil: 0, marker: null, shoot: null, nextShoot: now + 8000 + rng.int(12000), lastTick: now, lastSave: now, paused: false };
}

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

// The stars that can be traced right now: [{ id, k }].
function traceable(date) {
  const out = [];
  CONSTELLATIONS.forEach((c) => {
    if (S.found[c.id] || !isUp(c, date, S.lens)) return;
    const done = S.traced[c.id] || [];
    c.stars.forEach((star, k) => { if (done.indexOf(k) < 0) out.push({ id: c.id, k }); });
  });
  return out;
}

function act(name, now) {
  if (!S || view.paused) return;
  const date = new Date(now);
  if (name === "list") view.list = !view.list;
  else if (name === "shoot" && view.shoot) {
    view.shoot = null;
    S.dust += SHOOT_DUST;
    S.caught++;
    say("you caught a shooting star: " + SHOOT_DUST + " stardust", now);
  } else if (name.indexOf("star:") === 0) {
    const [, id, k] = name.split(":");
    const what = trace(S, id, Number(k), date), c = byId(id);
    if (what === "found") say("you found " + c.name + ". it now earns stardust", now);
    else if (what === "star") say("tracing a new constellation: " + S.traced[id].length + " of " + c.stars.length + " stars", now);
    else return;
    view.marker = null;
  } else if (name.indexOf("buy:") === 0) {
    const lens = LENSES.find((l) => l.id === name.slice(4));
    if (!lens) return;
    if (S.lens[lens.id]) say("you already have the " + lens.id + " lens", now);
    else if (buyLens(S, lens.id)) say(lens.id + " lens: " + lens.about, now);
    else say("the " + lens.id + " lens costs " + lens.cost + " stardust", now);
  } else return;
  S.last = now;
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  // Stardust trickles in while you watch, the same as while you are away.
  S.dust += (Math.min(60000, Math.max(0, now - view.lastTick)) / HOUR_MS) * dustRate(S);
  view.lastTick = now;
  S.last = now;
  // Shooting stars cross the sky now and then.
  if (view.shoot && now >= view.shoot.until) view.shoot = null;
  if (!view.shoot && !view.list && now >= view.nextShoot) {
    view.shoot = { y: rng.int(SKY_H), from: rng.int(20), start: now, until: now + 2600 };
    view.nextShoot = now + 15000 + rng.int(25000);
  }
  if (now - view.lastSave >= 15000) { save(SAVE, S); view.lastSave = now; }
  draw(now);
}

// Where the shooting star's head is.
const shootX = (now) => view.shoot.from + Math.floor((now - view.shoot.start) / 90);

function drawSky(now, date) {
  backdrop.forEach((b) => {
    screen.put(b.x, SKY_TOP + b.y, b.ch, FAINT[Math.sin(now / 1000 * b.rate + b.phase) > 0.3 ? 1 : 0]);
  });
  CONSTELLATIONS.forEach((c) => {
    if (!isUp(c, date, S.lens)) return;
    const done = S.traced[c.id] || [];
    c.stars.forEach((star, k) => {
      const at = starAt(c, k);
      // Blank the cells beside a star, so it stands clear of the backdrop.
      screen.put(at.x - 1, SKY_TOP + at.y, " ");
      screen.put(at.x + 1, SKY_TOP + at.y, " ");
      if (S.found[c.id]) screen.put(at.x, SKY_TOP + at.y, "*", GOLD);
      else if (done.indexOf(k) >= 0) screen.put(at.x, SKY_TOP + at.y, "*", TRACED);
      else {
        screen.put(at.x, SKY_TOP + at.y, Math.floor(now / 500) % 2 ? "*" : "+", NEW);
        screen.area("star:" + c.id + ":" + k, at.x - 1, SKY_TOP + at.y, 3);
      }
    });
  });
  if (view.marker) {
    const c = byId(view.marker.id), at = starAt(c, view.marker.k);
    screen.put(at.x - 1, SKY_TOP + at.y, "[");
    screen.put(at.x + 1, SKY_TOP + at.y, "]");
  }
  if (view.shoot) {
    const head = shootX(now);
    for (let i = 0; i < 4; i++) {
      const x = head - i;
      if (x >= 0 && x < SKY_W) screen.put(x, SKY_TOP + view.shoot.y, "*=--"[i], STREAK);
    }
    screen.area("shoot", Math.max(0, head - 5), SKY_TOP + Math.max(0, view.shoot.y - 1), 8, 3);
  }
}

// The list: one line for each constellation, and when it is next overhead.
function drawList(date) {
  CONSTELLATIONS.forEach((c, i) => {
    const row = SKY_TOP + i, found = !!S.found[c.id];
    const wait = nextUp(c, date, S.lens);
    const when = wait === 0 ? "overhead now" : "up " + waitText(wait);
    screen.put(0, row, found ? "*" : ".", found ? GOLD : true);
    screen.put(2, row, found ? c.name : "not yet found", !found);
    const kind = c.kind === "weekday" ? c.days.map((d) => DAY_NAMES[d]).join(" ") : c.kind === "rare" ? "rare" : "";
    screen.put(18, row, kind, true);
    screen.put(SKY_W - when.length, row, when, wait === 0 && !found ? NEW : true);
  });
}

function draw(now) {
  if (!screen) return;
  const date = new Date(now);
  screen.clear();
  screen.line(0, "NIGHT SKY", "found " + foundCount(S) + " of " + CONSTELLATIONS.length + "   stardust " + Math.floor(S.dust));
  const up = CONSTELLATIONS.filter((c) => isUp(c, date, S.lens));
  // Name what is overhead if the names fit on the line; if not, count them.
  const fresh0 = up.filter((c) => !S.found[c.id]).length;
  const names = up.filter((c) => S.found[c.id]).map((c) => c.name);
  if (fresh0) names.unshift(fresh0 === 1 ? "a new one" : fresh0 + " new ones");
  let over = "overhead: " + (names.length ? names.join(", ") : "nothing just now");
  if (over.length > SKY_W) over = "overhead: " + up.length + " constellations, " + fresh0 + " of them new";
  screen.put(0, 1, over, true);

  if (view.list) drawList(date); else drawSky(now, date);
  screen.put(0, ROW_RULE, "┄".repeat(SKY_W), true);

  let says = "";
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else if (foundCount(S) === CONSTELLATIONS.length) says = "the whole sky is yours";
  else if (traceable(date).length) says = "click the blinking stars to trace a new one";
  else {
    const next = nextNew(S, date);
    says = next ? "nothing new overhead. the next is up " + waitText(next.wait) : "";
  }
  screen.put(0, ROW_SAYS, says.slice(0, SKY_W), true);

  let col = 0;
  screen.put(0, ROW_LENS, "lens:", true); col = 7;
  LENSES.forEach((l) => {
    const text = S.lens[l.id] ? l.id + " yes" : l.id + " " + l.cost;
    screen.button("buy:" + l.id, col, ROW_LENS, text, S.lens[l.id] || S.dust < l.cost);
    col += text.length + 3;
  });
  screen.button("list", 0, ROW_BUTTONS, view.list ? "[sky]" : "[list]");
  const rate = "earning " + dustRate(S) + " stardust an hour";
  screen.put(SKY_W - rate.length, ROW_BUTTONS, rate, true);
  screen.flush();
}

export const nightSky = {
  id: "night-sky",
  title: "Night Sky",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    backdrop = makeBackdrop();
    S = normalise(load(SAVE, null), now);
    view = freshView(now);
    const gone = away(S, now);
    if (gone.gain >= 1) say("while you were away: " + Math.floor(gone.gain) + " stardust", now);
    save(SAVE, S);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { if (name) act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) {
      // If it was paused, the time it was paused from still stands.
      if (!view || !view.paused) S.last = Date.now();
      save(SAVE, S);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: stardust keeps coming, as when the game is closed.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    S.last = now;
    save(SAVE, S);
    view.paused = true;
    view.shoot = null;
    draw(now);
  },

  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    const gone = away(S, now);
    if (gone.gain >= 1) say("while you were away: " + Math.floor(gone.gain) + " stardust", now);
    save(SAVE, S);
    view.lastTick = now;
    view.lastSave = now;
    view.nextShoot = now + 8000 + rng.int(12000);
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // Left and right move a marker between the stars you can trace. Space or
  // Enter traces the marked star, or catches a shooting star if one is
  // crossing. L shows the list. 1, 2 and 3 buy the lenses.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now(), stars = traceable(new Date(now));
    if (name === "left" || name === "right") {
      if (stars.length) {
        const at = view.marker ? stars.findIndex((s) => s.id === view.marker.id && s.k === view.marker.k) : -1;
        const next = at < 0 ? 0 : (at + (name === "right" ? 1 : stars.length - 1)) % stars.length;
        view.marker = stars[next];
        view.list = false;
      }
    } else if (name === "space" || name === "enter") {
      if (view.shoot) act("shoot", now);
      else if (stars.length) {
        const target = view.marker && stars.some((s) => s.id === view.marker.id && s.k === view.marker.k) ? view.marker : stars[0];
        act("star:" + target.id + ":" + target.k, now);
        const left = traceable(new Date(now));
        view.marker = left.length ? left[0] : null;
      }
    } else if (name === "l") act("list", now);
    else if (name >= "1" && name <= String(LENSES.length)) act("buy:" + LENSES[Number(name) - 1].id, now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer, backdrop }),
};
