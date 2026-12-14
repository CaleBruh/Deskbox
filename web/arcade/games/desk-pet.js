// Desk Pet: a small text creature that lives on the desktop.
//
// It hatches from an egg, and then it needs feeding, playing with and rest.
// While it is looked after it grows, slowly, over days: hatchling, then
// youngster, then grown, then wise. It carries on living while the game is
// closed, and it can never die: a pet left alone only gets hungry and glum.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "deskPet_v1";

// ------------------------------------------------------------------ rules
const HOUR = 3600;
const AWAY_CAP = 8 * HOUR;    // time away counts for at most 8 hours
const STEP = 300;             // long stretches are worked out 5 minutes at a time
const AWAY_FLOOR = 15;        // while you are away, nothing falls below this
const HATCH_PATS = 5;         // pats needed to hatch the egg

// What changes in one hour, awake and asleep.
const AWAKE = { food: -12, mood: -10, rest: -8 };
const ASLEEP = { food: -6, mood: -2, rest: 30 };

// The pet grows with hours of good care. A stage starts at "from" hours.
const STAGES = [
  { name: "egg", from: 0 },
  { name: "hatchling", from: 0 },
  { name: "youngster", from: 2 },
  { name: "grown", from: 12 },
  { name: "wise", from: 48 },
];

// The colours a pet can be. One is picked when the egg is laid.
const COATS = [
  { name: "orange", body: "#ff9340" }, { name: "teal", body: "#45d9c8" },
  { name: "pink", body: "#ff8ad1" },   { name: "lime", body: "#a6e357" },
  { name: "blue", body: "#5aa9ff" },   { name: "yellow", body: "#ffd84d" },
];

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

function blank(now, coat = 0) {
  return { v: 1, born: now, last: now, hatched: false, warm: 0, coat, food: 70, mood: 70, rest: 70, care: 0, asleep: false, bond: 0 };
}

// Make whatever was saved safe to use.
function normalise(saved, now, coat = 0) {
  const s = blank(now, coat);
  if (!saved || typeof saved !== "object") return s;
  ["born", "last", "warm", "coat", "food", "mood", "rest", "care", "bond"].forEach((k) => {
    if (typeof saved[k] === "number" && isFinite(saved[k]) && saved[k] >= 0) s[k] = saved[k];
  });
  s.hatched = !!saved.hatched;
  s.asleep = !!saved.asleep;
  s.food = clamp(s.food, 0, 100); s.mood = clamp(s.mood, 0, 100); s.rest = clamp(s.rest, 0, 100);
  s.coat = Math.floor(s.coat) % COATS.length;
  if (s.last > now) s.last = now;
  return s;
}

// 0 egg, 1 hatchling, 2 youngster, 3 grown, 4 wise.
function stageIndex(s) {
  if (!s.hatched) return 0;
  const hours = s.care / HOUR;
  let at = 1;
  for (let i = 2; i < STAGES.length; i++) if (hours >= STAGES[i].from) at = i;
  return at;
}

// How fast it is growing right now: 1 when well looked after, 0.5 when
// getting by, 0 when neglected.
function growthRate(s) {
  if (!s.hatched) return 0;
  if (Math.min(s.food, s.mood, s.rest) >= 40) return 1;
  return (s.food + s.mood + s.rest) / 3 >= 30 ? 0.5 : 0;
}

// Move the pet on by some seconds. "floor" is the lowest its needs may fall
// (0 while you are watching, AWAY_FLOOR while you are away).
function advance(s, seconds, floor = 0) {
  let left = Math.max(0, seconds);
  while (left > 0) {
    const dt = Math.min(STEP, left);
    left -= dt;
    if (!s.hatched) continue;                       // an egg just waits
    s.care += growthRate(s) * dt;
    const rate = s.asleep ? ASLEEP : AWAKE;
    ["food", "mood", "rest"].forEach((k) => {
      const next = s[k] + (rate[k] * dt) / HOUR;
      // A need already under the floor is left where it is; it never rises
      // from being left alone, except rest while asleep.
      s[k] = rate[k] < 0 ? Math.min(s[k], Math.max(floor, next)) : Math.min(100, next);
    });
    // It puts itself to bed when worn out, and gets up when rested.
    if (!s.asleep && s.rest <= 10) s.asleep = true;
    else if (s.asleep && s.rest >= 100) s.asleep = false;
  }
  return s;
}

// The time the game was closed, or you were away from the desktop.
function away(s, now) {
  const seconds = Math.min(AWAY_CAP, Math.max(0, (now - s.last) / 1000));
  const before = stageIndex(s);
  advance(s, seconds, AWAY_FLOOR);
  s.last = now;
  return { seconds, grew: stageIndex(s) > before };
}

// The four things you can do. Each gives back a few words to show.
function pat(s) {
  s.bond++;
  if (!s.hatched) {
    s.warm++;
    if (s.warm >= HATCH_PATS) { s.hatched = true; return "the egg cracks open"; }
    return "the egg feels warmer";
  }
  if (s.asleep) return "it stirs in its sleep";
  s.mood = clamp(s.mood + 3, 0, 100);
  return s.mood >= 80 ? "it leans into your hand" : "it likes that";
}
function feed(s) {
  if (!s.hatched) return "eggs do not eat";
  if (s.asleep) return "it is asleep";
  if (s.food > 85) return "it is not hungry";
  s.food = clamp(s.food + 30, 0, 100);
  s.bond++;
  return "it eats it all up";
}
function play(s) {
  if (!s.hatched) return "eggs do not play";
  if (s.asleep) return "it is asleep";
  if (s.rest < 20) return "it is too tired to play";
  if (s.food < 15) return "it is too hungry to play";
  s.mood = clamp(s.mood + 25, 0, 100);
  s.rest = clamp(s.rest - 12, 0, 100);
  s.food = clamp(s.food - 5, 0, 100);
  s.bond++;
  return "it chases its own tail";
}
function nap(s) {
  if (!s.hatched) return "the egg is resting already";
  if (!s.asleep && s.rest > 90) return "it is wide awake";
  s.asleep = !s.asleep;
  return s.asleep ? "it curls up and sleeps" : "it wakes and stretches";
}

// Its face: asleep, happy, fine or glum.
function feeling(s) {
  if (s.asleep) return "asleep";
  const least = Math.min(s.food, s.mood, s.rest);
  if (least < 25) return "glum";
  return s.mood >= 70 && least >= 40 ? "happy" : "fine";
}
const EYES = { asleep: "-", happy: "^", fine: "o", glum: ";" };

// The picture: a list of rows. "E" is swapped for an eye. A blink shuts the
// eyes for a moment; a hop lifts the pet one row.
const SHAPES = [
  [" .-. ", "(   )", " `-' "],
  [" .-. ", "(E E)", " `-' "],
  [" .---. ", "( E E )", "(  v  )", " `-^-' "],
  ["\\ .---. /", " ( E E ) ", " (  w  ) ", " /`---'\\ "],
  ["   _*_   ", "\\ .---. /", " ( E E ) ", " (  w  ) ", " /`---'\\ "],
];
function petArt(s, blink) {
  const eye = blink && !s.asleep ? "-" : EYES[feeling(s)];
  return SHAPES[stageIndex(s)].map((row) => row.replace(/E/g, eye));
}

// "2h 05m of 12h" until the next stage, or a few words when there is none.
function growthText(s) {
  const at = stageIndex(s);
  if (at === 0) return "pat the egg to hatch it: " + s.warm + " of " + HATCH_PATS;
  if (at === STAGES.length - 1) return "fully grown, and wise with it";
  const h = Math.floor(s.care / HOUR), m = Math.floor((s.care % HOUR) / 60);
  const speed = growthRate(s) === 1 ? "" : growthRate(s) === 0.5 ? " (slowly)" : " (not growing: look after it)";
  return "care " + h + "h " + (m < 10 ? "0" : "") + m + "m of " + STAGES[at + 1].from + "h to " + STAGES[at + 1].name + speed;
}

function ageText(s, now) {
  const days = Math.floor((now - s.born) / 86400000);
  return days === 0 ? "new today" : days === 1 ? "1 day old" : days + " days old";
}

export const rules = {
  HOUR, AWAY_CAP, AWAY_FLOOR, HATCH_PATS, AWAKE, ASLEEP, STAGES, COATS, SHAPES,
  blank, normalise, stageIndex, growthRate, advance, away, pat, feed, play, nap, feeling, petArt, growthText, ageText,
};

// ---------------------------------------------------------------- drawing
const ROWS = 16;
const ROW_NEEDS = 1;                 // three rows: food, mood, rest
const PEN_TOP = 5, GROUND = 10;      // the pet stands on row 10
const ROW_GROUND = 11, ROW_SAYS = 12, ROW_BUTTONS = 14, ROW_GROWTH = 15;
const BAR = 30;
const BUTTONS = ["pat", "feed", "play", "nap"];
const NEEDS = [["FOOD", "food", "#ffb454"], ["MOOD", "mood", "#ff8ad1"], ["REST", "rest", "#7fc4ff"]];

let screen = null, timer = null, rng = null;
let S = null;
let view = null;

function freshView(now) {
  return { picked: 0, says: "", saysUntil: 0, x: 20, dir: 1, lastTick: now, lastSave: now, lastPat: 0, paused: false, hopUntil: 0 };
}

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 6000;
}

function act(name, now) {
  if (!S || view.paused) return;
  const before = stageIndex(S);
  if (name === "pat" || name === "pet") {
    if (now - view.lastPat < 300) return;    // a held key must not count as a hundred pats
    view.lastPat = now;
    say(pat(S), now);
    view.hopUntil = now + 400;
  } else if (name === "feed") say(feed(S), now);
  else if (name === "play") { say(play(S), now); view.hopUntil = now + 1500; }
  else if (name === "nap") say(nap(S), now);
  else return;
  if (stageIndex(S) > before && before > 0) say("it has grown into a " + STAGES[stageIndex(S)].name, now);
  S.last = now;
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  const before = stageIndex(S);
  advance(S, Math.min(60, (now - view.lastTick) / 1000));
  view.lastTick = now;
  S.last = now;
  if (stageIndex(S) > before) say("it has grown into a " + STAGES[stageIndex(S)].name, now);
  // It wanders about its pen when awake and in a fair mood.
  if (S.hatched && !S.asleep && feeling(S) !== "glum" && rng.next() < 0.5) {
    const width = SHAPES[stageIndex(S)][0].length;
    if (rng.next() < 0.06) view.dir = -view.dir;
    view.x += view.dir;
    if (view.x <= 1) { view.x = 1; view.dir = 1; }
    if (view.x >= screen.cols - width - 1) { view.x = screen.cols - width - 1; view.dir = -1; }
  }
  if (now - view.lastSave >= 10000) { save(SAVE, S); view.lastSave = now; }
  draw(now);
}

function draw(now) {
  if (!screen) return;
  const stage = stageIndex(S), coat = COATS[S.coat].body;
  screen.clear();
  screen.line(0, "DESK PET", STAGES[stage].name + ", " + ageText(S, now));
  NEEDS.forEach(([label, key, colour], i) => {
    // An egg has no needs yet, so its bars are empty.
    const value = Math.round(S[key]), filled = S.hatched ? Math.round((value * BAR) / 100) : 0;
    screen.put(0, ROW_NEEDS + i, label);
    screen.put(6, ROW_NEEDS + i, "━".repeat(filled), S.hatched ? colour : true);
    screen.put(6 + filled, ROW_NEEDS + i, "┄".repeat(BAR - filled), true);
    const right = S.hatched ? value + "%" : "--";
    screen.put(screen.cols - right.length, ROW_NEEDS + i, right, value < 25 && S.hatched ? "#ff6470" : undefined);
  });

  // The pet. It blinks every few seconds and hops when patted or playing.
  const blink = now % 4000 < 200;
  const art = petArt(S, blink);
  const hop = now < view.hopUntil && Math.floor(now / 200) % 2 === 0 ? 1 : 0;
  const top = GROUND - art.length + 1 - hop;
  art.forEach((line, i) => {
    for (let c = 0; c < line.length; c++) if (line[c] !== " ") screen.put(view.x + c, top + i, line[c], coat);
  });
  if (S.asleep) screen.put(view.x + art[0].length + 1, top, Math.floor(now / 1000) % 2 ? "z Z" : "Z z", true);
  screen.area("pet", 0, PEN_TOP, screen.cols, GROUND - PEN_TOP + 1);
  screen.put(0, ROW_GROUND, "┄".repeat(screen.cols), true);

  const says = view.paused ? "waiting for you to come back to the desktop" : now < view.saysUntil ? view.says : "";
  screen.put(0, ROW_SAYS, says, true);

  let col = 0;
  BUTTONS.forEach((name, i) => {
    const label = name === "nap" && S.asleep ? "wake" : name;
    const text = (i === view.picked ? "[" : " ") + label + (i === view.picked ? "]" : " ");
    screen.button(name, col, ROW_BUTTONS, text, i !== view.picked);
    col += text.length + 2;
  });
  screen.put(0, ROW_GROWTH, growthText(S), true);
  screen.flush();
}

export const deskPet = {
  id: "desk-pet",
  title: "Desk Pet",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    S = normalise(load(SAVE, null), now, rng.int(COATS.length));
    view = freshView(now);
    const gone = away(S, now);
    if (gone.grew) say("it grew into a " + STAGES[stageIndex(S)].name + " while you were away", now);
    else if (gone.seconds >= 600 && S.hatched) say(feeling(S) === "glum" ? "it missed you" : "it is pleased to see you", now);
    save(SAVE, S);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, 250);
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

  // You left the desktop: the pet carries on by itself, as when closed.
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
    const gone = away(S, now);
    if (gone.grew) say("it grew into a " + STAGES[stageIndex(S)].name + " while you were away", now);
    save(SAVE, S);
    view.lastTick = now;
    view.lastSave = now;
    timer = setInterval(tick, 250);
    draw(now);
  },

  // Space pats. Left and right choose a button, Enter presses it.
  // P pats, F feeds, G plays a game, N naps or wakes.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    if (name === "left") view.picked = (view.picked + BUTTONS.length - 1) % BUTTONS.length;
    else if (name === "right") view.picked = (view.picked + 1) % BUTTONS.length;
    else if (name === "enter") act(BUTTONS[view.picked], now);
    else if (name === "space" || name === "p") act("pat", now);
    else if (name === "f") act("feed", now);
    else if (name === "g") act("play", now);
    else if (name === "n") act("nap", now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer }),
};
