// Weather Box: a small landscape whose weather is the real weather outside.
//
// A hut and a few trees stand on a strip of ground under a wide sky. The
// sky does whatever the real sky is doing: clouds drift past at different
// speeds, rain falls in slanted strokes, snow drifts down, settles on the
// ground and melts again when it turns mild. The sun crosses the sky by
// day and the moon by night, by this Mac's own clock, and the stars come
// out when it is dark and clear. The wind bends the rain and the smoke
// from the hut.
//
// The real weather is read from the file the Weather panel on this desktop
// already keeps (see readWeather in files.js), when the box is opened and
// then at most every ten minutes. If it cannot be read the box says
// "weather not known" and shows a made-up mild day.
//
// There is nothing to win. The keys 1 to 5 let you try clear, cloud, rain,
// snow and storm yourself, 0 goes back to the real weather, and Space
// sends a gust of wind through.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the box and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded } from "../random.js";
import { readWeather } from "../files.js";

const SAVE = "weatherBoxState_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 18;              // the picture, in characters
const GROUND = 15;                       // the row of grass. Rows 0 to 14 are sky; 16 and 17 are earth
const DAWN = 6, DUSK = 18;               // the sun is up from six in the morning to six in the evening

// The kinds of weather and what each one puts in the sky.
//   clouds: how many. cover: how much of the sky is hidden (0 to 1).
//   rain, snow: how hard it comes down (0 is none). wind: how strong.
//   flash: is there lightning. mist: is there mist near the ground.
const KINDS = {
  clear: { words: "clear", clouds: 0, cover: 0, rain: 0, snow: 0, wind: 0.25 },
  fair: { words: "fair", clouds: 2, cover: 0.25, rain: 0, snow: 0, wind: 0.4 },
  cloud: { words: "cloudy", clouds: 5, cover: 0.7, rain: 0, snow: 0, wind: 0.6 },
  fog: { words: "foggy", clouds: 2, cover: 0.6, rain: 0, snow: 0, wind: 0.15, mist: true },
  rain: { words: "rain", clouds: 5, cover: 1, rain: 1, snow: 0, wind: 0.8 },
  snow: { words: "snow", clouds: 5, cover: 1, rain: 0, snow: 1, wind: 0.6 },
  storm: { words: "storm", clouds: 6, cover: 1, rain: 1.4, snow: 0, wind: 1.7, flash: true },
};

// The weather codes in the Weather panel's file, sorted into kinds.
// "sleet" is not a kind of its own: it counts as snow when it is cold
// enough to lie and as rain when it is not.
const CODES = {
  clear: [113],
  fair: [116],
  cloud: [119, 122],
  fog: [143, 248, 260],
  rain: [176, 185, 263, 266, 281, 284, 293, 296, 299, 302, 305, 308, 311, 314, 353, 356, 359],
  sleet: [182, 317, 320, 350, 362, 365, 374, 377],
  snow: [179, 227, 230, 323, 326, 329, 332, 335, 338, 368, 371, 392, 395],
  storm: [200, 386, 389],
};
const SLEET_IS_SNOW_AT = 34;             // degrees F
// How hard it is coming down: 1 light, 2 middling, 3 heavy.
const LIGHT = [176, 179, 182, 185, 263, 266, 281, 293, 311, 317, 323, 326, 353, 362, 368, 374, 386, 392];
const HEAVY = [230, 305, 308, 314, 320, 335, 338, 356, 359, 365, 371, 377, 389, 395];

function kindOf(code, temp) {
  const n = Number(code);
  const found = Object.keys(CODES).find((k) => CODES[k].indexOf(n) >= 0) || "cloud";
  if (found === "sleet") return Number(temp) <= SLEET_IS_SNOW_AT ? "snow" : "rain";
  return found;
}
const heavyOf = (code) => (HEAVY.indexOf(Number(code)) >= 0 ? 3 : LIGHT.indexOf(Number(code)) >= 0 ? 1 : 2);

// A few words of weather made safe to show: letters, spaces and commas
// only, lowercase, and cut at the end of a word so that it fits its row.
const MOST_WORDS = 30;
function tidyWords(text) {
  let words = String(text || "").replace(/[^A-Za-z ,]/g, "").replace(/ +/g, " ").trim().toLowerCase();
  if (words.length > MOST_WORDS) {
    words = words.slice(0, MOST_WORDS + 1);
    words = words.slice(0, Math.max(0, words.lastIndexOf(" ")));
    for (let i = 0; i < 3; i++) words = words.replace(/ (with|of|or|and|in|at)$/, "");
  }
  return words.replace(/[ ,]+$/, "");
}

// Turn the line read from the weather file into
// { temp, kind, heavy, words, real }. The line is the temperature in F, a
// weather code and a few words, with tabs between them. Gives null if it
// is not such a line (an empty answer, a missing number, plain rubbish).
function parseWeather(text) {
  if (typeof text !== "string") return null;
  const line = text.split("\n").map((l) => l.replace(/\r/g, "")).find((l) => l.trim() !== "");
  if (!line) return null;
  const part = line.split("\t").map((p) => p.trim());
  if (part.length < 2 || !/^-?\d{1,3}(\.\d+)?$/.test(part[0]) || !/^\d{1,4}$/.test(part[1])) return null;
  const temp = Math.max(-60, Math.min(140, Math.round(Number(part[0]))));
  const kind = kindOf(part[1], temp);
  return { temp, kind, heavy: heavyOf(part[1]), words: tidyWords(part[2]) || KINDS[kind].words, real: true };
}

// The day shown when the real weather is not known: mild, a few clouds.
function madeUp() {
  return { temp: 60, kind: "fair", heavy: 2, words: "mild", real: false };
}

// The weathers the player can try, on the keys 1 to 5 (0 is "real"), and
// a likely temperature for each, so that snow lies and later melts.
const PICKS = ["real", "clear", "cloud", "rain", "snow", "storm"];
const PICK_TEMP = { clear: 68, cloud: 55, rain: 48, snow: 27, storm: 61 };
function pickWeather(mode) {
  if (!PICK_TEMP[mode]) return null;
  return { temp: PICK_TEMP[mode], kind: mode, heavy: 2, words: KINDS[mode].words, real: false };
}

// Where the sun or the moon is at an hour of the day (0 to 24, so 13.5 is
// half past one). It rises on the left, is highest half-way and sets on
// the right. Gives { night, across, x, y }: across is 0 to 1, how much of
// the day (or of the night) has gone; x and y are the top left corner of
// its picture.
function skyAt(hour) {
  const h = (((Number(hour) || 0) % 24) + 24) % 24;
  const night = h < DAWN || h >= DUSK;
  const across = night ? ((h - DUSK + 24) % 24) / (24 - DUSK + DAWN) : (h - DAWN) / (DUSK - DAWN);
  return { night, across, x: Math.round(2 + across * 41), y: Math.round(6 - 5 * Math.sin(Math.PI * across)) };
}

// Cloud pictures. Spaces at the start of a row are see-through; spaces
// inside a cloud are part of it and hide what is behind.
const CLOUDS = [
  [" .--.", "(    ).", "(______)"],
  ["   .-~~-.", " .(      ).", "(__________)"],
  [" .-.", "(___)"],
  ["  .-. .-.", " (   '   )", "(_________)"],
];
const cloudWidth = (shape) => Math.max(...CLOUDS[shape].map((row) => row.length));

const MOST_WIND = 2.5;                   // the wind runs from -2.5 (hard to the left) to 2.5
const GUST = 1.5, GUST_S = 1.5;          // what a gust adds, and how many seconds it takes to die away
const RAIN_SPEED = 20, SLANT = 0.5;      // rows a second; columns sideways for each row down, at wind 1
const RAIN_A_SECOND = 22, MOST_DROPS = 110;
const SNOW_SPEED = 2.5, DRIFT = 1.2;     // rows a second; columns a second sideways, at wind 1
const SNOW_A_SECOND = 6, MOST_FLAKES = 100;
const SETTLE = 0.12;                     // how much one landed flake adds to the snow lying (0 to 100)
const FLASH_S = 0.25;                    // how long a flash of lightning lasts

// The wind at a moment: it blows one way (dir is 1 or -1), now harder and
// now softer, between a quarter and one and a quarter times the strength
// that goes with the kind of weather.
function windAt(kind, t, dir) {
  return KINDS[kind].wind * dir * (0.75 + 0.3 * Math.sin(t / 9) + 0.2 * Math.sin(t / 3.7 + 1));
}

// The stroke a raindrop is drawn with: upright in still air, leaning the
// way the wind pushes it.
function rainChar(wind) {
  return Math.abs(wind) < 0.35 ? "|" : wind > 0 ? "\\" : "/";
}

// How fast lying snow melts, in points a second. Not at all at freezing or
// below; faster the warmer it is; twice as fast in rain.
function meltRate(temp, kind) {
  if (!(temp > 32)) return 0;
  return (temp - 32) * 0.03 * (KINDS[kind] && KINDS[kind].rain ? 2 : 1);
}

// How deep the snow is on one column of the ground, from how much lies
// (0 to 100): 0 none, 1 a thin cover, 2 deep. Some columns are covered
// sooner than others, so the cover grows patch by patch.
function snowDepth(x, lying) {
  if (!(lying > 0)) return 0;
  const patch = ((x * 37) % WIDE) / WIDE * 55;
  return lying > 45 + patch ? 2 : lying > patch ? 1 : 0;
}

// How many of the stars can be seen at night: all of them in a clear sky,
// fewer the more cloud there is, none when it is overcast.
const STAR_COUNT = 26;
const starsShowing = (kind) => Math.round(STAR_COUNT * (1 - KINDS[kind].cover));

// A bolt of lightning: a list of { x, y, ch } from the clouds to the ground.
function makeBolt(rng) {
  const bolt = [];
  let x = 6 + rng.int(38);
  for (let y = 3; y < GROUND; y++) {
    const turn = rng.int(3) - 1;
    x = Math.max(0, Math.min(WIDE - 1, x + turn));
    bolt.push({ x, y, ch: turn < 0 ? "/" : turn > 0 ? "\\" : "|" });
  }
  return bolt;
}

// Change the weather of a world. The clouds are only made afresh when the
// kind of weather changes. Rain and snow already in the air fall out.
function setWeather(W, weather, rng) {
  const kind = KINDS[weather.kind] ? weather.kind : "fair", changed = kind !== W.kind;
  W.kind = kind;
  W.heavy = weather.heavy >= 1 && weather.heavy <= 3 ? Math.round(weather.heavy) : 2;
  W.temp = isFinite(weather.temp) ? Number(weather.temp) : 60;
  if (!changed) return;
  const K = KINDS[kind];
  W.dir = rng.next() < 0.5 ? -1 : 1;
  W.clouds = [];
  for (let i = 0; i < K.clouds; i++) {
    const shape = rng.int(CLOUDS.length);
    // Spread along the sky, each at its own height and with its own speed.
    W.clouds.push({ shape, x: Math.round((i + rng.next() * 0.8) * (WIDE / K.clouds)) - 4, y: rng.int(5), speed: 0.5 + rng.next() * 1.5 });
  }
  W.flashFor = 0; W.bolt = [];
  W.nextFlash = 0.6 + rng.next() * 1.5;      // a storm shows what it is quite soon
}

function newWorld(weather, rng, lying = 0) {
  const W = { kind: "", heavy: 2, temp: 60, t: rng.next() * 60, dir: 1, wind: 0, gust: 0, clouds: [], drops: [], flakes: [], rainOwed: 0, snowOwed: 0, lying: Math.max(0, Math.min(100, Number(lying) || 0)), flashFor: 0, bolt: [], nextFlash: 1, flashes: 0 };
  setWeather(W, weather, rng);
  W.wind = windAt(W.kind, W.t, W.dir);
  return W;
}

// A gust of wind, the way the wind is already blowing.
function gust(W) {
  W.gust = Math.max(-GUST * 1.5, Math.min(GUST * 1.5, W.gust + GUST * W.dir));
  if (KINDS[W.kind].flash) W.nextFlash = Math.min(W.nextFlash, 0.15);   // and in a storm it brings lightning
}

// A short time passes (dt, in seconds).
function step(W, dt, rng) {
  const K = KINDS[W.kind];
  W.t += dt;
  W.gust *= Math.exp(-dt / GUST_S);
  if (Math.abs(W.gust) < 0.01) W.gust = 0;
  W.wind = Math.max(-MOST_WIND, Math.min(MOST_WIND, windAt(W.kind, W.t, W.dir) + W.gust));

  // Clouds drift with the wind and come back round from the other side.
  for (let i = 0; i < W.clouds.length; i++) {
    const c = W.clouds[i], w = cloudWidth(c.shape);
    c.x += c.speed * W.wind * dt;
    if (c.x > WIDE) c.x = -w;
    else if (c.x < -w) c.x = WIDE;
  }

  // Rain. New drops start along the top (and a little to the side the
  // wind blows from, so the slanted rain still reaches every column).
  if (K.rain) {
    W.rainOwed += RAIN_A_SECOND * K.rain * W.heavy * dt;
    const lean = Math.abs(W.wind) * SLANT * GROUND;
    while (W.rainOwed >= 1) {
      W.rainOwed--;
      if (W.drops.length < MOST_DROPS) W.drops.push({ x: rng.next() * (WIDE + lean) - (W.wind > 0 ? lean : 0), y: -rng.next() * 2 });
    }
  } else W.rainOwed = 0;
  let kept = 0;
  for (let i = 0; i < W.drops.length; i++) {
    const d = W.drops[i];
    d.y += RAIN_SPEED * dt;
    d.x += W.wind * SLANT * RAIN_SPEED * dt;
    if (d.y < GROUND) W.drops[kept++] = d;       // a drop that reaches the ground is gone
  }
  W.drops.length = kept;

  // Snow. A flake sways as it falls. One that lands adds to the snow lying.
  if (K.snow) {
    W.snowOwed += SNOW_A_SECOND * K.snow * W.heavy * dt;
    const lean = Math.abs(W.wind) * DRIFT * (GROUND / SNOW_SPEED);
    while (W.snowOwed >= 1) {
      W.snowOwed--;
      if (W.flakes.length < MOST_FLAKES) W.flakes.push({ x: rng.next() * (WIDE + lean) - (W.wind > 0 ? lean : 0), y: -rng.next() * 2, sway: rng.next() * 6.28 });
    }
  } else W.snowOwed = 0;
  kept = 0;
  for (let i = 0; i < W.flakes.length; i++) {
    const f = W.flakes[i];
    f.y += SNOW_SPEED * dt;
    f.x += (W.wind * DRIFT + Math.sin(W.t * 2 + f.sway) * 0.8) * dt;
    if (f.y < GROUND) W.flakes[kept++] = f;
    else if (f.x >= 0 && f.x < WIDE) W.lying = Math.min(100, W.lying + SETTLE);
  }
  W.flakes.length = kept;

  // Lying snow melts once it has stopped snowing, if it is warm enough.
  if (!K.snow && W.lying > 0) W.lying = Math.max(0, W.lying - meltRate(W.temp, W.kind) * dt);

  // Lightning, every few seconds in a storm.
  if (K.flash) {
    W.nextFlash -= dt;
    if (W.nextFlash <= 0) { W.flashFor = FLASH_S; W.bolt = makeBolt(rng); W.nextFlash = 3 + rng.next() * 6; W.flashes++; }
  }
  if (W.flashFor > 0) {
    W.flashFor -= dt;
    if (W.flashFor <= 0) { W.flashFor = 0; W.bolt = []; }
  }
}

// What was saved, made safe to use.
function tidy(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  const lying = Number(s.lying);
  return { mode: PICKS.indexOf(s.mode) >= 0 ? s.mode : "real", lying: isFinite(lying) ? Math.max(0, Math.min(100, lying)) : 0 };
}

export const rules = {
  WIDE, HIGH, GROUND, DAWN, DUSK, KINDS, CODES, LIGHT, HEAVY, SLEET_IS_SNOW_AT, MOST_WORDS, PICKS, PICK_TEMP, CLOUDS,
  STAR_COUNT, MOST_WIND, GUST, GUST_S, RAIN_SPEED, SLANT, RAIN_A_SECOND, MOST_DROPS, SNOW_SPEED, DRIFT, SNOW_A_SECOND, MOST_FLAKES, SETTLE, FLASH_S,
  kindOf, heavyOf, tidyWords, parseWeather, madeUp, pickWeather, skyAt, cloudWidth, windAt, rainChar, meltRate, snowDepth, starsShowing, makeBolt,
  setWeather, newWorld, gust, step, tidy,
};

// ---------------------------------------------------------------- drawing
const ROWS = 22;
const ROW_FROM = 1, TOP = 2;             // rows 2 to 19 are the picture
const ROW_SAYS = TOP + HIGH, ROW_BUTTONS = ROW_SAYS + 1;
const TICK_MS = 50;                      // twenty pictures a second
const ASK_EVERY_MS = 10 * 60000;         // ask for the real weather at most this often
const SAVE_EVERY_MS = 10000;

const SUN = ["\\ | /", "- O -", "/ | \\"];
const MOON = [" ,-", "(  ", " `-"];
const PINE = ["  ^", " /^\\", "/^^^\\", "  |"];
const OAK = [" .@@.", "(@@@@)", " `||'", "  ||"];
const HUT = ["  _____[]", " /      \\", "/________\\", "| []  _  |", "|____|_|_|"];
const HUT_X = 27, HUT_Y = GROUND - HUT.length;     // the hut's top left corner
const TREES = [{ pic: PINE, x: 3 }, { pic: OAK, x: 12 }, { pic: PINE, x: 42 }];
const COLOUR = {
  sun: "#ffd84d", moon: "#e8f0ff", rain: "#62cbfb", snow: "#ffffff", bolt: "#fff7c2",
  leaf: "#6fbf73", hut: "#d9b38c", lamp: "#ffd84d", grass: "#7fbf6a", grey: "#b9c2cc", dark: "#7d8690",
};
// The stars, the grass and the earth are the same every time.
const STARS = (() => { const r = seeded("weather box stars"), list = []; for (let i = 0; i < STAR_COUNT; i++) list.push({ x: r.int(WIDE), y: r.int(9), beat: r.int(50) }); return list; })();
const GRASS = (() => { const r = seeded("weather box grass"); let s = ""; for (let x = 0; x < WIDE; x++) s += r.pick(['"', ",", ".", "'", '"', ","]); return s; })();
const EARTH = (() => { const r = seeded("weather box earth"), rows = []; for (let y = 0; y < HIGH - GROUND - 1; y++) { let s = ""; for (let x = 0; x < WIDE; x++) s += r.next() < 0.22 ? r.pick([".", ":", ","]) : " "; rows.push(s); } return rows; })();

let screen = null, timer = null, rng = null;
let W = null;                            // the sky and everything in it
let S = null;                            // what is saved: the chosen mode
let view = null;

// real: the last real weather read, or null. known: "asking" until the
// first answer, then "file" or "unknown". down: the keys that are held,
// so that a held key is only counted once.
function freshView(now) {
  return { down: {}, real: null, known: "asking", askedAt: now, paused: false, lastTick: now, lastSave: now, savedLying: -1, asks: 0 };
}

// The weather to show now: the real one (or a made-up mild day if it is
// not known), or the one the player picked.
function weatherNow() {
  return S.mode === "real" ? view.real || madeUp() : pickWeather(S.mode);
}

function keep() {
  save(SAVE, { v: 1, mode: S.mode, lying: Math.round(W.lying) });
  view.savedLying = Math.round(W.lying);
}

// Ask for the real weather. The answer comes a moment later.
function ask(now) {
  view.askedAt = now;
  view.asks++;
  try { Promise.resolve(readWeather()).then((text) => weatherBox.weatherIs(text), () => weatherBox.weatherIs("")); } catch (e) { weatherBox.weatherIs(""); }
}

function choose(mode) {
  if (!W || view.paused || PICKS.indexOf(mode) < 0) return;
  S.mode = mode;
  setWeather(W, weatherNow(), rng);
  keep();
}

const hourOf = (now) => { const d = new Date(now); return d.getHours() + d.getMinutes() / 60; };

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  // Never try to catch up more than a tenth of a second after a stall.
  step(W, Math.min(100, Math.max(0, now - view.lastTick)) / 1000, rng);
  view.lastTick = now;
  if (now - view.askedAt >= ASK_EVERY_MS) ask(now);
  if (now - view.lastSave >= SAVE_EVERY_MS) { view.lastSave = now; if (Math.round(W.lying) !== view.savedLying) keep(); }
  draw(now);
}

// Put a picture on the screen. Spaces at the start of a row are skipped.
function stamp(pic, x, y, look) {
  pic.forEach((row, i) => {
    const from = row.length - row.trimStart().length;
    screen.put(x + from, y + i, row.slice(from), look);
  });
}

function draw(now) {
  if (!screen) return;
  const w = weatherNow(), K = KINDS[W.kind], sky = skyAt(hourOf(now)), night = sky.night;
  screen.clear();
  screen.line(0, "WEATHER BOX", w.words + "  " + w.temp + "F");
  const from = S.mode !== "real" ? "your pick. 0: back to the real weather"
    : view.known === "file" ? "from the Weather panel's file"
    : view.known === "asking" ? "asking the Weather panel" : "weather not known: a made-up mild day";
  screen.line(ROW_FROM, from, night ? "night" : "day", true);

  // The stars: fewer the more cloud there is. Each twinkles now and then.
  if (night) {
    const showing = starsShowing(W.kind), beat = Math.floor(W.t * 2);
    for (let i = 0; i < showing; i++) {
      const s = STARS[i], bright = (beat + s.beat) % 9 === 0;
      screen.put(s.x, TOP + s.y, bright ? "*" : ".", !bright);
    }
  }
  // The sun or the moon, unless the sky is covered over.
  if (K.cover < 0.9) stamp(night ? MOON : SUN, sky.x, TOP + sky.y, night ? COLOUR.moon : K.cover >= 0.5 ? true : COLOUR.sun);

  // The clouds: white on a fair day, grey when it is overcast, dark in a
  // storm, lit up white by lightning.
  const cloudLook = W.flashFor > 0 ? false : night ? true : K.flash ? COLOUR.dark : K.cover >= 0.7 ? COLOUR.grey : false;
  W.clouds.forEach((c) => stamp(CLOUDS[c.shape], Math.round(c.x), TOP + c.y, cloudLook));

  // Mist lies low and creeps along.
  if (K.mist) {
    const creep = Math.floor(W.t * 1.2);
    for (let y = GROUND - 4; y < GROUND; y++) for (let x = 0; x < WIDE; x++) if ((x + creep + y * 3) % 7 < 3) screen.put(x, TOP + y, "-", true);
  }
  // Smoke from the hut's chimney when it is cool enough for a fire. The
  // wind bends it.
  if (W.temp < 60) {
    for (let k = 0; k < 3; k++) {
      const x = HUT_X + 7 + Math.round(W.wind * (k + 1) * 0.7 + Math.sin(W.t * 1.3 + k) * 0.6);
      screen.put(x, TOP + HUT_Y - 1 - k, k === 0 ? "." : k === 1 ? "o" : "O", true);
    }
  }
  // The trees and the hut. At night they are dim and the window is lit.
  const snowy = W.lying > 30;
  TREES.forEach((tree) => {
    stamp(tree.pic, tree.x, TOP + GROUND - tree.pic.length, night ? true : COLOUR.leaf);
    if (snowy) stamp(tree.pic.slice(0, 1), tree.x, TOP + GROUND - tree.pic.length, COLOUR.snow);
  });
  stamp(HUT, HUT_X, TOP + HUT_Y, night ? true : COLOUR.hut);
  if (snowy) stamp(HUT.slice(0, 1), HUT_X, TOP + HUT_Y, COLOUR.snow);
  if (night) screen.put(HUT_X + 2, TOP + HUT_Y + 3, "[]", COLOUR.lamp);

  // The ground: grass, with snow lying on it where it has settled.
  screen.put(0, TOP + GROUND, GRASS, night ? true : COLOUR.grass);
  for (let x = 0; x < WIDE; x++) {
    const deep = snowDepth(x, W.lying);
    if (deep) screen.put(x, TOP + GROUND, deep > 1 ? "█" : "▄", COLOUR.snow);
  }
  EARTH.forEach((row, i) => screen.put(0, TOP + GROUND + 1 + i, row, true));

  // Rain and snow fall in front of everything.
  const stroke = rainChar(W.wind);
  W.drops.forEach((d) => { const y = Math.floor(d.y); if (y >= 0) screen.put(Math.floor(d.x), TOP + y, stroke, COLOUR.rain); });
  W.flakes.forEach((f) => { const y = Math.floor(f.y); if (y >= 0) screen.put(Math.floor(f.x), TOP + y, f.sway > 3.14 ? "*" : ".", COLOUR.snow); });
  if (W.flashFor > 0) W.bolt.forEach((b) => screen.put(b.x, TOP + b.y, b.ch, COLOUR.bolt));
  screen.area("sky", 0, TOP, WIDE, HIGH);

  if (view.paused) screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
  else screen.put(0, ROW_SAYS, "Space: a gust of wind. left, right: try a weather", true);
  let col = 0;
  PICKS.forEach((mode) => {
    const chosen = mode === S.mode, text = chosen ? "[" + mode + "]" : " " + mode + " ";
    screen.button("pick:" + mode, col, ROW_BUTTONS, text, !chosen);
    col += text.length + 1;
  });
  screen.flush();
}

export const weatherBox = {
  id: "weather-box",
  title: "Weather Box",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    S = tidy(load(SAVE, null));
    view = freshView(now);
    W = newWorld(weatherNow(), rng, S.lying);
    view.savedLying = Math.round(W.lying);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      if (!view || view.paused) return;
      if (name === "sky") gust(W);
      else if (name) choose(name.slice(5));
      draw(Date.now());
    });
    timer = setInterval(tick, TICK_MS);
    ask(now);
    draw(now);
  },

  // The answer to ask(): one line from the weather file, or "". An answer
  // that comes while the box is paused is kept and shown on coming back.
  weatherIs(text) {
    if (!screen || !view) return;
    view.real = parseWeather(text);
    view.known = view.real ? "file" : "unknown";
    if (view.paused) return;
    if (S.mode === "real") setWeather(W, weatherNow(), rng);
    draw(Date.now());
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (screen && W && S && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the sky stands still.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.paused = true;
    view.down = {};
    keep();
    draw(Date.now());
  },

  // You are back: it carries on from where it stood.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    view.lastTick = now;
    if (S.mode === "real") setWeather(W, weatherNow(), rng);    // an answer that came meanwhile
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // 1 to 5 try clear, cloud, rain, snow and storm; 0 is the real weather.
  // Left and right step through the same six. Space or Enter is a gust.
  key(name) {
    if (!screen || view.paused) return;
    // A held key repeats: count it once until it is let go.
    if (view.down[name]) return;
    view.down[name] = true;
    if (name >= "0" && name <= "5") choose(PICKS[Number(name)]);
    else if (name === "left" || name === "right") {
      const at = PICKS.indexOf(S.mode) + (name === "left" ? PICKS.length - 1 : 1);
      choose(PICKS[at % PICKS.length]);
    } else if (name === "space" || name === "enter") gust(W);
    else return;
    draw(Date.now());
  },

  keyUp(name) {
    if (view) delete view.down[name];
  },

  // For the report from the real desktop: where the weather came from.
  report: () => (view && S ? { weatherFrom: view.known, mode: S.mode, weather: weatherNow() } : null),
  peek: () => ({ W, S, view, screen, tick, timer }),
};
