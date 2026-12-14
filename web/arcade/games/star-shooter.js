// Star Shooter: an arcade game made of text.
//
// Your ship sits on the bottom row and slides left and right. Space fires
// a shot straight up. Rows of shapes drift down from the top: they slide
// sideways, step one row lower each time they touch an edge, and speed up
// as fewer of them are left. Some drop slow sparks that you must dodge.
// Clear a wave and the next one comes, in a new pattern. Every third wave
// is one giant shape that takes many hits. A spark costs one of three
// ships. If the shapes reach your row, the run is over.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "starShooterBest_v1";
const SAVE_RUN = "starShooterRun_v1";    // a run that was hidden part-way

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 16;              // what you can see, in characters
const SHIP_ROW = 15, SHIP_W = 3;         // the ship is three wide, on the bottom row
const SHIP_SPEED = 20;                   // columns a second, with a key held
const LIVES = 3;
const SHOT_SPEED = 28;                   // rows a second
const SHOT_GAP = 0.12;                   // the least time between two shots, in seconds
const SAFE_S = 1.5;                      // how long nothing can hurt you after a spark hits
const REST_S = 1.5;                      // the quiet moment between waves
const ACROSS = 8, PITCH = 5;             // eight shapes across, five columns from one to the next
const FORM_TOP = 1;                      // the row a new wave starts on
const QUICKEN = 1.5;                     // the last shape of a wave moves this much faster again
const GIANT_PACE = 2.2;                  // a giant crosses the screen faster than a wave does
const CRACK_POINTS = 5;                  // a hit that does not finish a shape off
const AIMED = 0.5;                       // how often a spark is dropped by the sparker nearest above you
const MOST_SHAPES = 40;

// The shapes. Each has two pictures that take turns as it slides along.
//   drifter: one hit.          sparker: one hit, drops sparks.
//   shell: two hits.           giant: many hits, drops sparks.
const KINDS = {
  drifter: { w: 3, h: 1, hits: 1, points: 10, sparks: false, looks: [["(o)"], ["(O)"]] },
  sparker: { w: 3, h: 1, hits: 1, points: 15, sparks: true, looks: [["\\v/"], ["-v-"]] },
  shell: { w: 3, h: 1, hits: 2, points: 25, sparks: false, looks: [["[#]"], ["[#]"]], cracked: [["[:]"], ["[:]"]] },
  giant: { w: 9, h: 3, hits: 8, points: 100, sparks: true, looks: [[" .-===-. ", "<{ (@) }>", " '-v-v-' "], [" .-===-. ", "<{ (o) }>", " '-V-V-' "]] },
};
const GIANT_DROPS = [3, 5];              // the two places under a giant that sparks fall from

// It gets harder wave by wave.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isGiantWave = (wave) => wave % 3 === 0;
const speedAt = (wave) => Math.min(5, 2 + 0.2 * (wave - 1));               // columns a second
const rowsAt = (wave) => Math.min(5, 3 + Math.floor(wave / 4));
const shotsAt = (wave) => (wave >= 8 ? 3 : wave >= 4 ? 2 : 1);             // how many shots may be in the air
const sparkGapAt = (wave) => Math.max(0.5, 1.7 - 0.12 * wave) * (isGiantWave(wave) ? 0.6 : 1);   // seconds
const sparkSpeedAt = (wave) => Math.min(9, 5 + 0.3 * wave);               // rows a second
const mostSparks = (wave) => Math.min(6, 2 + Math.floor(wave / 2));
const giantHits = (wave) => Math.min(20, 6 + 2 * Math.floor(wave / 3));
const giantPoints = (wave) => Math.min(500, 100 + 50 * Math.floor(wave / 3));
const bonusAt = (wave) => Math.min(250, 40 + 10 * wave);                   // for clearing a wave

// Six patterns take turns. All are the same on the left and the right.
const PATTERNS = ["ranks", "wedge", "chequer", "pairs", "ring", "wings"];
const patternAt = (wave) => (isGiantWave(wave) ? "giant" : PATTERNS[(wave - 1 - Math.floor(wave / 3)) % PATTERNS.length]);
function inPattern(name, r, c, rows) {
  const d = Math.abs(c - (ACROSS - 1) / 2);          // how far from the middle: 0.5, 1.5, 2.5 or 3.5
  if (name === "wedge") return d < ACROSS / 2 - Math.min(r, 3);
  if (name === "chequer") return (r + Math.floor(d)) % 2 === 0;
  if (name === "pairs") return c % 3 !== 2;
  if (name === "ring") return r === 0 || r === rows - 1 || c === 0 || c === ACROSS - 1;
  if (name === "wings") return d >= Math.min(r, 3);
  return true;
}

// The shapes of a wave. x and y say where each one is inside the pattern.
function formation(wave) {
  if (isGiantWave(wave)) return [{ x: 0, y: 0, kind: "giant", hp: giantHits(wave) }];
  // (Full ranks are a row shorter than the other patterns, so that no wave
  // has far more shapes than the one before it.)
  const name = patternAt(wave), rows = Math.max(3, rowsAt(wave) - (name === "ranks" ? 1 : 0)), shapes = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < ACROSS; c++) {
    if (!inPattern(name, r, c, rows)) continue;
    // Shells in the top row from wave 2 (and the third row later on);
    // sparkers in every second row.
    const kind = (wave >= 2 && r === 0) || (wave >= 7 && r === 2) ? "shell" : r % 2 === 1 ? "sparker" : "drifter";
    shapes.push({ x: c * PITCH, y: r, kind, hp: KINDS[kind].hits });
  }
  return shapes;
}

// The leftmost and rightmost columns the shapes take up, inside the pattern.
function span(shapes) {
  let lo = Infinity, hi = -Infinity;
  shapes.forEach((s) => { lo = Math.min(lo, s.x); hi = Math.max(hi, s.x + KINDS[s.kind].w - 1); });
  return { lo, hi };
}

// Where a shape is in the picture: its left column and top row.
const colOf = (run, s) => Math.round(run.form.x) + s.x;
const rowOf = (run, s) => run.form.y + s.y;
// The lowest row any shape reaches.
function lowest(run) {
  let low = -1;
  run.shapes.forEach((s) => { low = Math.max(low, rowOf(run, s) + KINDS[s.kind].h - 1); });
  return low;
}

function newWave(run, wave) {
  run.wave = wave;
  run.shapes = formation(wave);
  run.total = run.shapes.length;
  const { lo, hi } = span(run.shapes);
  // In the middle, heading right on odd waves and left on even ones.
  run.form = { x: (WIDE - (hi - lo + 1)) / 2 - lo, y: FORM_TOP, dir: wave % 2 ? 1 : -1 };
  run.shots = []; run.sparks = [];
  run.sparkIn = 1.5;
  run.restFor = 0; run.reload = 0;
  run.result = null;
  run.state = "play";
}

function newRun() {
  const run = { wave: 1, score: 0, lives: LIVES, kills: 0, time: 0, sparked: 0, ship: { x: (WIDE - SHIP_W) / 2 }, safeFor: 0 };
  newWave(run, 1);
  return run;
}

// How fast the shapes are sliding now: faster as fewer are left (or, for a
// giant, as it is worn down).
function formSpeed(run) {
  const base = speedAt(run.wave), first = run.shapes[0];
  if (!first) return base;
  if (first.kind === "giant") return base * GIANT_PACE * (2 - first.hp / giantHits(run.wave));
  return base * (1 + QUICKEN * (1 - run.shapes.length / Math.max(1, run.total)));
}

// The shape at a place in the picture, or null.
function shapeAt(run, col, row) {
  for (const s of run.shapes) {
    const k = KINDS[s.kind], dx = col - colOf(run, s), dy = row - rowOf(run, s);
    if (dx >= 0 && dx < k.w && dy >= 0 && dy < k.h && k.looks[0][dy][dx] !== " ") return s;
  }
  return null;
}

// A shot has hit a shape.
function damage(run, shape, events) {
  shape.hp--;
  if (shape.hp > 0) { run.score += CRACK_POINTS; events.push("crack"); return; }
  const k = KINDS[shape.kind];
  run.last = { x: colOf(run, shape), y: rowOf(run, shape), w: k.w, h: k.h };
  run.shapes = run.shapes.filter((s) => s !== shape);
  run.score += shape.kind === "giant" ? giantPoints(run.wave) : k.points;
  run.kills++;
  events.push("pop");
  if (run.shapes.length) return;
  // The wave is cleared: a small bonus, and after a giant a ship comes back
  // if one has been lost.
  const bonus = bonusAt(run.wave), life = shape.kind === "giant" && run.lives < LIVES;
  run.score += bonus;
  if (life) run.lives++;
  run.result = { kind: "cleared", bonus, life };
  run.state = "cleared";
  run.restFor = REST_S;
  run.shots = []; run.sparks = [];
  events.push("cleared");
}

const canFire = (run) => run.state === "play" && run.reload <= 0 && run.shots.length < shotsAt(run.wave);

// Fire a shot from the middle of the ship. Gives true if one went off.
function fire(run) {
  if (!canFire(run)) return false;
  run.shots.push({ x: Math.round(run.ship.x) + 1, y: SHIP_ROW - 1 });
  run.reload = SHOT_GAP;
  return true;
}

// A short time passes (seconds). keys: which way the ship is being pushed.
// Gives a list of what happened: "pop", "crack", "cleared", "wave",
// "struck", "over".
function step(run, seconds, keys, rng) {
  const events = [];
  if (run.state !== "play" && run.state !== "cleared") return events;
  const push = (keys && keys.right ? 1 : 0) - (keys && keys.left ? 1 : 0);
  run.ship.x = clamp(run.ship.x + push * SHIP_SPEED * seconds, 0, WIDE - SHIP_W);
  run.time += seconds;
  if (run.reload > 0) run.reload = Math.max(0, run.reload - seconds);
  if (run.safeFor > 0) run.safeFor = Math.max(0, run.safeFor - seconds);
  // Between waves only the ship moves.
  if (run.state === "cleared") {
    run.restFor -= seconds;
    if (run.restFor <= 0) { newWave(run, run.wave + 1); events.push("wave"); }
    return events;
  }

  // The shapes slide along, and step down a row when they touch an edge.
  const reach = span(run.shapes);
  run.form.x += run.form.dir * formSpeed(run) * seconds;
  if (run.form.x + reach.hi > WIDE - 1) { run.form.x = WIDE - 1 - reach.hi; run.form.dir = -1; run.form.y++; }
  else if (run.form.x + reach.lo < 0) { run.form.x = -reach.lo; run.form.dir = 1; run.form.y++; }
  if (lowest(run) >= SHIP_ROW) {
    run.state = "over";
    run.result = { kind: "reached" };
    run.shots = []; run.sparks = [];
    events.push("over");
    return events;
  }

  // The shots fly up, a short way at a time so none can jump over a shape.
  const far = SHOT_SPEED * seconds, parts = Math.max(1, Math.ceil(far / 0.5));
  for (let i = 0; i <= parts && run.state === "play"; i++) {
    run.shots = run.shots.filter((shot) => {
      if (run.state !== "play") return false;
      if (i > 0) shot.y -= far / parts;      // (the first look is at where the shot is now)
      const hit = shapeAt(run, shot.x, Math.round(shot.y));
      if (hit) { damage(run, hit, events); return false; }
      return shot.y >= -0.5;
    });
  }
  if (run.state !== "play") return events;

  // Now and then a sparker lets a spark go: any one of them, or the one
  // nearest above the ship.
  run.sparkIn -= seconds;
  if (run.sparkIn <= 0) {
    const from = run.shapes.filter((s) => KINDS[s.kind].sparks);
    if (from.length && run.sparks.length < mostSparks(run.wave)) {
      const over = (s) => Math.abs(colOf(run, s) + (KINDS[s.kind].w - 1) / 2 - (run.ship.x + 1));
      const s = rng.next() < AIMED ? from.reduce((a, b) => (over(b) < over(a) ? b : a)) : rng.pick(from), k = KINDS[s.kind];
      run.sparked++;
      run.sparks.push({ x: colOf(run, s) + (s.kind === "giant" ? rng.pick(GIANT_DROPS) : 1), y: rowOf(run, s) + k.h, n: run.sparked });
    }
    run.sparkIn = sparkGapAt(run.wave) * (0.6 + 0.8 * rng.next());
  }
  // The sparks fall. One that reaches the ship costs a ship.
  const fall = sparkSpeedAt(run.wave) * seconds, shipCol = Math.round(run.ship.x);
  let struck = false;
  run.sparks = run.sparks.filter((k) => {
    k.y += fall;
    if (!struck && run.safeFor <= 0 && k.y >= SHIP_ROW - 0.5 && k.x >= shipCol && k.x < shipCol + SHIP_W) { struck = true; return false; }
    return k.y < HIGH - 0.5;
  });
  if (struck) {
    run.lives--;
    run.sparks = [];
    run.safeFor = SAFE_S;
    events.push("struck");
    if (run.lives <= 0) { run.lives = 0; run.state = "over"; run.result = { kind: "struck" }; run.shots = []; events.push("over"); }
  }
  return events;
}

// A saved run made safe to use (or null if it cannot be). Shots and sparks
// that were in the air are gone, so nothing can hit you as you come back.
function tidyRun(saved) {
  if (!saved || typeof saved !== "object" || saved.state !== "play") return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const num = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi;
  if (!whole(saved.wave, 1, 9999) || !whole(saved.score, 0, 1e9) || !whole(saved.lives, 1, LIVES)) return null;
  if (!saved.ship || !num(saved.ship.x, 0, WIDE - SHIP_W)) return null;
  const F = saved.form, S = saved.shapes;
  if (!F || !num(F.x, -WIDE, WIDE) || !whole(F.y, 0, SHIP_ROW) || (F.dir !== 1 && F.dir !== -1)) return null;
  if (!Array.isArray(S) || S.length < 1 || S.length > MOST_SHAPES) return null;
  const giant = isGiantWave(saved.wave), shapes = [], places = {};
  for (const s of S) {
    if (!s || !Object.prototype.hasOwnProperty.call(KINDS, s.kind) || (s.kind === "giant") !== giant) return null;
    const most = giant ? giantHits(saved.wave) : KINDS[s.kind].hits;
    if (!whole(s.x, 0, (ACROSS - 1) * PITCH) || !whole(s.y, 0, 4) || !whole(s.hp, 1, most) || places[s.x + "," + s.y]) return null;
    if (giant ? s.x !== 0 || s.y !== 0 : s.x % PITCH !== 0) return null;
    places[s.x + "," + s.y] = true;
    shapes.push({ x: s.x, y: s.y, kind: s.kind, hp: s.hp });
  }
  if (giant && shapes.length !== 1) return null;
  const run = {
    wave: saved.wave, score: saved.score, lives: saved.lives, kills: whole(saved.kills, 0, 1e9) ? saved.kills : 0, time: num(saved.time, 0, 1e9) ? saved.time : 0,
    sparked: 0, ship: { x: saved.ship.x }, safeFor: 0, shapes, total: whole(saved.total, shapes.length, MOST_SHAPES) ? saved.total : shapes.length,
    form: { x: F.x, y: F.y, dir: F.dir }, shots: [], sparks: [], sparkIn: 1.5, restFor: 0, reload: 0, result: null, state: "play",
  };
  // Every shape must be inside the picture and above the ship.
  const reach = span(shapes);
  if (run.form.x + reach.lo < 0 || run.form.x + reach.hi > WIDE - 1 || lowest(run) >= SHIP_ROW) return null;
  return run;
}

// A simple player, for the tests: it lines up under the lowest shape, a
// little ahead of where it is going, and fires; and it steps out from under
// any spark it sees coming.
//   skill.slop:  how many columns its aim may be off (a careless player)
//   skill.sight: how many rows above the ship it notices a spark
//   skill.pace:  the least time it leaves between two shots, in seconds
//   skill.miss:  the share of sparks it never notices at all (0 to 1)
// memo: an object it keeps its count of shots in.
function pilot(run, memo = {}, skill = {}) {
  const out = { left: false, right: false, fire: false };
  if (run.state !== "play" && run.state !== "cleared") return out;
  const slop = skill.slop || 0, sight = skill.sight === undefined ? 5 : skill.sight, pace = skill.pace || 0;
  const mid = run.ship.x + 1;
  // Is a spark about to come down on a ship standing here?
  const noticed = (k) => ((k.n || 0) * 37) % 100 >= (skill.miss || 0) * 100;
  const unsafe = (x) => run.safeFor <= 0 && run.sparks.some((k) => noticed(k) && Math.abs(k.x - x) <= 2 && SHIP_ROW - k.y <= sight && k.y < SHIP_ROW + 0.5);
  if (unsafe(mid)) {
    // Step to the nearest place that is clear.
    for (let d = 1; d < WIDE; d++) {
      const okLeft = mid - d >= 1 && !unsafe(mid - d), okRight = mid + d <= WIDE - 2 && !unsafe(mid + d);
      if (okLeft || okRight) { if (okRight && !okLeft) out.right = true; else if (okLeft && !okRight) out.left = true; else if (mid < WIDE / 2) out.right = true; else out.left = true; break; }
    }
    return out;
  }
  if (run.state !== "play") return out;
  let target = null;
  run.shapes.forEach((s) => {
    const k = KINDS[s.kind], row = rowOf(run, s) + k.h - 1, cx = colOf(run, s) + (k.w - 1) / 2;
    if (!target || row > target.row || (row === target.row && Math.abs(cx - mid) < Math.abs(target.cx - mid))) target = { row, cx };
  });
  if (!target) return out;
  // Aim where the shape will be when the shot gets up to it.
  const flight = Math.max(0, SHIP_ROW - 1 - target.row) / SHOT_SPEED;
  const wobble = slop ? slop * Math.sin((memo.shots || 0) * 2.4 + 1) : 0;
  const aim = clamp(target.cx + run.form.dir * formSpeed(run) * flight + wobble, 1, WIDE - 2);
  if (Math.abs(aim - mid) <= 0.55) {
    if (canFire(run) && run.time >= (memo.nextAt || 0)) { out.fire = true; memo.shots = (memo.shots || 0) + 1; memo.nextAt = run.time + pace; }
  } else {
    const dir = aim > mid ? 1 : -1;
    if (!unsafe(mid + dir * 1.5)) { if (dir > 0) out.right = true; else out.left = true; }
  }
  return out;
}

// What the game says under the picture, and the word on its button.
function say(mode, run, info = {}) {
  const shot = run.kills + (run.kills === 1 ? " shape shot" : " shapes shot");
  if (mode === "idle") return { says: "shoot the shapes before they reach your row", button: "start", extra: "" };
  if (mode === "wait") return { says: "stopped. press Space to carry on", button: "carry on", extra: "" };
  if (mode === "over") {
    const why = run.result && run.result.kind === "reached" ? "they reached you" : "no ships left";
    return { says: why + ": wave " + run.wave + ", " + shot, button: "again", extra: info.newBest ? "a new best" : "" };
  }
  if (run.state === "cleared") return { says: "wave " + run.wave + " cleared: " + run.result.bonus + " points" + (run.result.life ? " and a ship back" : ""), button: "", extra: "" };
  if (info.note) return { says: info.note, button: "", extra: "" };
  return { says: "left and right: move. Space: fire", button: "", extra: "" };
}
// What is said for a moment as a wave begins, if anything.
function waveNote(wave) {
  if (isGiantWave(wave)) return "a giant: it takes " + giantHits(wave) + " hits";
  if (wave === 4) return "two shots at a time from now on";
  if (wave === 8) return "three shots at a time from now on";
  return "";
}

export const rules = {
  WIDE, HIGH, SHIP_ROW, SHIP_W, SHIP_SPEED, LIVES, SHOT_SPEED, SHOT_GAP, SAFE_S, REST_S, ACROSS, PITCH, FORM_TOP, QUICKEN, GIANT_PACE, CRACK_POINTS, AIMED, MOST_SHAPES, KINDS, GIANT_DROPS, PATTERNS,
  isGiantWave, speedAt, rowsAt, shotsAt, sparkGapAt, sparkSpeedAt, mostSparks, giantHits, giantPoints, bonusAt, patternAt, inPattern, formation, span, colOf, rowOf, lowest,
  newWave, newRun, formSpeed, shapeAt, damage, canFire, fire, step, tidyRun, pilot, say, waveNote,
};

// ---------------------------------------------------------------- drawing
const ROWS = 20;
const ROW_FACTS = 1, FIELD_TOP = 2;      // rows 2 to 17 are the picture
const ROW_SAYS = 18, ROW_BUTTONS = 19;
const COLOURS = { drifter: "#62cbfb", sparker: "#ff9a4d", shell: "#e8f0ff", giant: "#d58cff" };
const SHIP = "#e8f0ff", SHOT = "#ffffff", SPARK = "#ffd84d", GOOD = "#9be27a", BAD = "#ff9a4d", STAR = "rgba(255,255,255,.3)";
const TICK_MS = 30, AGAIN_AFTER_MS = 500, NOTE_MS = 2500, POP_MS = 180, BLINK_MS = 150;
const CONTROLS = { left: "left", a: "left", right: "right", d: "right", space: "fire", up: "fire", w: "fire", enter: "go" };

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

// mode: "idle" before the first run, "play", "wait" (stopped until you
// press again) or "over".
function freshView(now) {
  const stars = [];
  for (let i = 0; i < 12; i++) stars.push({ x: rng.int(WIDE), y: rng.int(HIGH - 1) });
  return { mode: "idle", lastTick: now, newBest: false, keys: { left: false, right: false, fire: false, go: false }, goTo: null, overAt: 0, note: "", noteUntil: 0, pops: [], stars };
}

function begin(now) {
  run = newRun();
  view.mode = "play";
  view.lastTick = now;
  view.newBest = false;
  view.note = ""; view.noteUntil = 0; view.pops = [];
}

// The run is over: keep the score if it is the best.
function finish(now) {
  view.mode = "over";
  view.overAt = now;
  if (run.score > best) {
    best = run.score;
    view.newBest = true;
    save(SAVE_BEST, best);
  }
  save(SAVE_RUN, null);
}

// Start, start again, or carry on. Not straight after a run ends, so a
// press meant as a shot does not throw the result away.
function go(now) {
  if (view.mode === "idle" || (view.mode === "over" && now - view.overAt >= AGAIN_AFTER_MS)) begin(now);
  else if (view.mode === "wait") { view.mode = "play"; view.lastTick = now; }
}

// Save the run as it stands. If a wave has just been cleared, it is kept
// at the start of the next one.
function putAway() {
  if (run.state === "cleared") newWave(run, run.wave + 1);
  save(SAVE_RUN, run);
}

// Which way the ship is pushed: a key held down, or else toward the place
// the mouse was last moved to.
function steering() {
  if (view.keys.left || view.keys.right || view.goTo === null) return view.keys;
  const mid = run.ship.x + (SHIP_W - 1) / 2;
  return { left: mid > view.goTo + 0.4, right: mid < view.goTo - 0.4 };
}

function tick() {
  if (!screen) return;
  const now = Date.now();
  if (view.mode === "play") {
    // Never try to catch up more than a tenth of a second after a stall.
    const events = step(run, Math.min(100, now - view.lastTick) / 1000, steering(), rng);
    events.forEach((e) => {
      if (e === "pop") view.pops.push({ x: run.last.x + Math.floor((run.last.w - 3) / 2), row: run.last.y + Math.floor(run.last.h / 2), until: now + POP_MS });
      else if (e === "struck") { view.note = "hit by a spark. " + run.lives + (run.lives === 1 ? " ship left" : " ships left"); view.noteUntil = now + NOTE_MS; }
      else if (e === "wave") { view.note = waveNote(run.wave); view.noteUntil = view.note ? now + NOTE_MS : 0; }
      else if (e === "over") finish(now);
    });
  }
  view.lastTick = now;
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "STAR SHOOTER", "score " + run.score + "   best " + best);

  // Ships: an A for each one left, a dash for each one lost.
  screen.put(0, ROW_FACTS, "ships", true);
  screen.put(6, ROW_FACTS, "A".repeat(run.lives), run.lives === 1 ? BAD : false);
  screen.put(6 + run.lives, ROW_FACTS, "-".repeat(LIVES - run.lives), true);
  const giant = run.shapes[0] && run.shapes[0].kind === "giant" ? run.shapes[0] : null;
  if (giant) screen.put(12, ROW_FACTS, "giant " + "#".repeat(giant.hp), COLOURS.giant);
  const wave = "wave " + run.wave;
  screen.put(screen.cols - wave.length, ROW_FACTS, wave, true);

  view.stars.forEach((s) => screen.put(s.x, FIELD_TOP + s.y, ".", STAR));
  run.sparks.forEach((k) => screen.put(k.x, FIELD_TOP + Math.round(k.y), "*", SPARK));
  // The shapes. Their picture changes with every column they slide.
  const beat = Math.abs(Math.round(run.form.x)) % 2;
  run.shapes.forEach((s) => {
    const k = KINDS[s.kind], looks = k.cracked && s.hp < k.hits ? k.cracked : k.looks;
    looks[beat].forEach((text, dy) => {
      // (Written a character at a time, so the gaps in a giant do not hide the stars.)
      for (let dx = 0; dx < text.length; dx++) if (text[dx] !== " ") screen.put(colOf(run, s) + dx, FIELD_TOP + rowOf(run, s) + dy, text[dx], COLOURS[s.kind]);
    });
  });
  view.pops = view.pops.filter((p) => now < p.until);
  view.pops.forEach((p) => screen.put(p.x, FIELD_TOP + p.row, ".:.", true));
  run.shots.forEach((shot) => screen.put(shot.x, FIELD_TOP + clamp(Math.round(shot.y), 0, HIGH - 1), "|", SHOT));
  // The ship. It blinks while nothing can hurt it, and is a wreck at the end.
  const col = Math.round(run.ship.x), wrecked = run.state === "over" && run.result && run.result.kind === "struck";
  const blink = run.safeFor > 0 && view.mode === "play" && Math.floor(now / BLINK_MS) % 2 === 0;
  screen.put(col, FIELD_TOP + SHIP_ROW, wrecked ? ".:." : blink ? "< >" : "<A>", wrecked ? true : SHIP);
  // A click on the picture fires (or starts, or carries on).
  screen.area("field", 0, FIELD_TOP, WIDE, HIGH);

  const words = say(view.mode, run, { newBest: view.newBest, note: now < view.noteUntil ? view.note : "" });
  screen.put(0, ROW_SAYS, words.says.slice(0, screen.cols), view.mode === "play" && run.state === "play" && now >= view.noteUntil);
  if (words.button) screen.button("start", 0, ROW_BUTTONS, "[" + words.button + "]");
  if (words.extra) screen.put(14, ROW_BUTTONS, words.extra, GOOD);
  screen.flush();
}

export const starShooter = {
  id: "star-shooter",
  title: "Star Shooter",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    best = Math.max(0, Math.floor(Number(load(SAVE_BEST, 0)) || 0));
    view = freshView(now);
    // A run that was hidden part-way waits where it was left.
    run = tidyRun(load(SAVE_RUN, null));
    if (run) view.mode = "wait";
    else run = newRun();          // something to look at before the first run
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "start") go(at);
      else if (name === "field") { if (view.mode === "play") fire(run); else go(at); }
      draw(at);
    });
    // The ship heads for the mouse while it is over the picture.
    screen.onMove((col, row) => {
      if (!view) return;
      view.goTo = col !== null && row >= FIELD_TOP && row < FIELD_TOP + HIGH ? col : null;
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep a run that is under way, so it can be carried on next time.
    if (run && view && (view.mode === "play" || view.mode === "wait")) putAway();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: everything stops where it is and waits.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.keys = { left: false, right: false, fire: false, go: false };
    view.goTo = null;
    if (view.mode === "play") { view.mode = "wait"; putAway(); }
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    view.lastTick = Date.now();
    view.keys = { left: false, right: false, fire: false, go: false };
    timer = setInterval(tick, TICK_MS);
    draw(Date.now());
  },

  // Left and right (or A and D) slide the ship while held. A new press of
  // Space (or the up arrow, or W) fires one shot; it also starts and carries
  // on. Enter starts and carries on.
  key(name) {
    if (!screen) return;
    const now = Date.now(), control = CONTROLS[name];
    if (control === "fire" || control === "go") {
      const newPress = !view.keys[control];
      view.keys[control] = true;
      if (newPress) { if (control === "fire" && view.mode === "play") fire(run); else go(now); }
    } else if (control) { view.keys[control] = true; view.goTo = null; }
    draw(now);
  },

  keyUp(name) {
    if (view && CONTROLS[name]) view.keys[CONTROLS[name]] = false;
  },

  peek: () => ({ run, view, screen, tick, timer, best }),
};
