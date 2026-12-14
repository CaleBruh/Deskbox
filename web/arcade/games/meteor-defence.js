// Meteor Defence: an arcade game made of text.
//
// Six small huts sit along the ground. Meteors fall from the top along
// slanted lines toward them. Click anywhere to send a shot from the middle
// of the ground to that spot, where it bursts into a ring that grows and
// then fades. A meteor touched by a burst is destroyed, and its own small
// burst can catch others. Shots take time to fly, so aim ahead. There are
// only so many shots for each wave. A meteor that lands on a hut destroys
// it. When all of a wave's meteors are gone, unused shots and standing huts
// score a bonus. Later waves bring more and faster meteors, and some that
// split in two half-way down. The run ends when no huts are left.
//
// With the keyboard: the arrow keys move a crosshair, Space fires at it.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "meteorDefenceBest_v1";
const SAVE_RUN = "meteorDefenceRun_v1";  // a run that was hidden part-way: where its wave began

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 16;              // what you can see, in characters
const GROUND = 15;                       // the row the huts stand on
const HUTS = [3, 10, 17, 30, 37, 44];    // the left column of each hut
const HUT_W = 3;
const BASE_X = 24.5, BASE_Y = 14;        // where shots start: just above the middle of the ground
const ASPECT = 2;                        // a row is about as tall as two columns are wide
const SHOT_SPEED = 20;                   // rows a second (two columns count as one row)
const SHOT_GAP = 0.12;                   // the least time between two shots, in seconds
// A burst grows to its full size, then fades. r is in rows.
const BURST = { r: 2.3, grow: 0.5, fade: 0.45 };
const SMALL = { r: 1.5, grow: 0.3, fade: 0.3 };     // the burst of a meteor that was caught
const REACH = 0.3;                       // how close to the ring counts as touched
const METEOR_POINTS = 10, CHAIN_POINTS = 20;        // a meteor caught by a shot, and by another meteor's burst
const SHOT_BONUS = 5, HUT_BONUS = 20;    // at the end of a wave, for each shot left and each hut standing
const MOST_SHOTS = 30;
const SPLIT_ROW = 7;                     // about where a splitting meteor splits
const SLANT = 22;                        // the furthest to one side of its hut a meteor may start, in columns
const AIMED = 0.75;                      // the share of meteors that pick a hut that is still standing
const REBUILD_EVERY = 3;                 // a hut is rebuilt after every third wave
const REBUILD_ORDER = [2, 3, 1, 4, 0, 5];           // the middle ones first
const AIM_X = 26, AIM_Y = 13;            // how fast the crosshair moves with a key held: columns and rows a second

// It gets harder wave by wave.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const countAt = (wave) => Math.min(30, 5 + Math.floor(1.5 * wave));    // meteors in the wave
const speedAt = (wave) => Math.min(6, 1 + 0.3 * wave);                // rows a second
const shotsAt = (wave) => Math.min(MOST_SHOTS, countAt(wave) + 4);
const splitShare = (wave) => (wave < 3 ? 0 : Math.min(0.4, 0.1 * (wave - 2)));
const spanAt = (wave) => 5 + 0.6 * countAt(wave);                     // seconds from the first meteor to the last

// How far apart two places are, in rows.
const dist = (ax, ay, bx, by) => Math.hypot((ax - bx) / ASPECT, ay - by);
// How long a shot takes to reach a place, in seconds.
const flight = (x, y) => Math.max(0.05, dist(BASE_X, BASE_Y, x, y) / SHOT_SPEED);
const hutsLeft = (run) => run.huts.filter(Boolean).length;

// Point a meteor at a hut from where it is now.
function head(run, m, to) {
  m.to = to;
  m.vy = speedAt(run.wave);
  m.vx = ((HUTS[to] + 1 - m.x) * m.vy) / (GROUND - m.y);
}

// Begin a wave: decide when and where each meteor will come, and hand out
// the shots.
function newWave(run, wave, rng) {
  run.wave = wave;
  // What the run looked like as this wave began. This is what gets saved.
  run.start = { wave, score: run.score, huts: run.huts.slice(), stopped: run.stopped };
  run.shotsLeft = shotsAt(wave);
  const live = [];
  run.huts.forEach((up, i) => { if (up) live.push(i); });
  const queue = [];
  for (let i = 0; i < countAt(wave); i++) {
    const to = live.length && rng.next() < AIMED ? rng.pick(live) : rng.int(HUTS.length);
    const x = clamp(HUTS[to] + 1 + (rng.next() * 2 - 1) * SLANT, 1, WIDE - 2);
    const splits = rng.next() < splitShare(wave);
    // A splitting meteor has a second hut in mind for its other half.
    let also = -1, splitAt = 0;
    if (splits) { also = rng.int(HUTS.length - 1); if (also >= to) also++; splitAt = SPLIT_ROW - 1 + 2 * rng.next(); }
    queue.push({ at: 0.5 + rng.next() * spanAt(wave), x, to, also, splitAt });
  }
  queue.sort((a, b) => a.at - b.at);
  queue[0].at = 0.5;                     // the first one comes straight away
  run.queue = queue;
  run.meteors = []; run.shots = []; run.bursts = [];
  run.clock = 0; run.reload = 0;
  run.result = null;
  run.state = "play";
}

function newRun(rng) {
  const run = { wave: 1, score: 0, huts: HUTS.map(() => true), stopped: 0, fired: 0, nextId: 0 };
  newWave(run, 1, rng);
  return run;
}

// Send a shot to a place. Gives true if one went off.
function fire(run, x, y) {
  if (run.state !== "play" || run.shotsLeft <= 0 || run.reload > 0) return false;
  if (typeof x !== "number" || typeof y !== "number" || !isFinite(x) || !isFinite(y)) return false;
  const tx = clamp(Math.round(x), 0, WIDE - 1), ty = clamp(Math.round(y), 0, GROUND - 1);
  run.shots.push({ tx, ty, t: 0, T: flight(tx, ty) });
  run.shotsLeft--;
  run.fired++;
  run.reload = SHOT_GAP;
  return true;
}

// Where a shot is now.
const shotAt = (s) => ({ x: BASE_X + (s.tx - BASE_X) * (s.t / s.T), y: BASE_Y + (s.ty - BASE_Y) * (s.t / s.T) });
// How big a burst is now, in rows, and whether it is fading.
const sizeOf = (b) => (b.small ? SMALL : BURST);
const radius = (b) => { const k = sizeOf(b); return b.age < k.grow ? (k.r * b.age) / k.grow : k.r; };
const fading = (b) => b.age >= sizeOf(b).grow;

// A short time passes (seconds). Gives a list of what happened: "hit",
// "chain", "split", "hut:<which>", "thud", "burst", "cleared", "over".
function step(run, seconds) {
  const events = [];
  if (run.state !== "play") return events;
  run.clock += seconds;
  if (run.reload > 0) run.reload = Math.max(0, run.reload - seconds);

  // New meteors arrive at the top.
  while (run.queue.length && run.queue[0].at <= run.clock) {
    const q = run.queue.shift(), m = { id: ++run.nextId, x: q.x, y: 0, from: 0, also: q.also, splitAt: q.splitAt };
    head(run, m, q.to);
    run.meteors.push(m);
  }

  // The meteors fall. Some split in two; some land.
  const after = [];
  run.meteors.forEach((m) => {
    m.x += m.vx * seconds; m.y += m.vy * seconds;
    if (m.splitAt > 0 && m.y >= m.splitAt && m.y < GROUND - 1) {
      [m.to, m.also].forEach((to) => {
        const half = { id: ++run.nextId, x: m.x, y: m.y, from: m.y, also: -1, splitAt: 0 };
        head(run, half, to);
        after.push(half);
      });
      events.push("split");
    } else if (m.y >= GROUND - 0.5) {
      if (run.huts[m.to]) { run.huts[m.to] = false; events.push("hut:" + m.to); }
      else events.push("thud");
    } else after.push(m);
  });
  run.meteors = after;
  if (hutsLeft(run) === 0) {
    run.state = "over";
    run.result = { kind: "over" };
    events.push("over");
    return events;
  }

  // The shots fly. One that arrives becomes a burst.
  run.shots = run.shots.filter((s) => {
    s.t += seconds;
    if (s.t < s.T) return true;
    run.bursts.push({ x: s.tx, y: s.ty, age: 0, small: false });
    events.push("burst");
    return false;
  });

  // The bursts grow and fade. Any meteor they touch is destroyed, and
  // leaves a small burst of its own.
  run.bursts.forEach((b) => { b.age += seconds; });
  run.bursts = run.bursts.filter((b) => b.age < sizeOf(b).grow + sizeOf(b).fade);
  const made = [];
  run.bursts.forEach((b) => {
    const r = radius(b) + REACH;
    run.meteors = run.meteors.filter((m) => {
      if (dist(m.x, m.y, b.x, b.y) > r) return true;
      run.score += b.small ? CHAIN_POINTS : METEOR_POINTS;
      run.stopped++;
      made.push({ x: m.x, y: m.y, age: 0, small: true });
      events.push(b.small ? "chain" : "hit");
      return false;
    });
  });
  run.bursts = run.bursts.concat(made);

  // The wave is over when the sky is empty.
  if (!run.queue.length && !run.meteors.length && !run.shots.length && !run.bursts.length) {
    const huts = hutsLeft(run), bonus = run.shotsLeft * SHOT_BONUS + huts * HUT_BONUS;
    run.score += bonus;
    // After every third wave one fallen hut is put up again.
    let rebuilt = -1;
    if (run.wave % REBUILD_EVERY === 0) rebuilt = REBUILD_ORDER.find((i) => !run.huts[i]);
    if (rebuilt === undefined) rebuilt = -1;
    if (rebuilt >= 0) run.huts[rebuilt] = true;
    run.result = { kind: "cleared", shots: run.shotsLeft, huts, bonus, rebuilt };
    run.state = "cleared";
    events.push("cleared");
  }
  return events;
}

// After a wave is cleared: on to the next.
function next(run, rng) {
  if (run.state !== "cleared") return false;
  newWave(run, run.wave + 1, rng);
  return true;
}

// What to save for a run: how it stood when its wave began (or, if the wave
// has just been cleared, how the next one will begin). null if it is over.
function keep(run) {
  if (!run || run.state === "over") return null;
  if (run.state === "cleared") return { wave: run.wave + 1, score: run.score, huts: run.huts.slice(), stopped: run.stopped };
  return { wave: run.start.wave, score: run.start.score, huts: run.start.huts.slice(), stopped: run.start.stopped };
}

// A saved run made safe to use (or null if it cannot be). It comes back at
// the start of its wave, with a new set of meteors.
function tidyRun(saved, rng) {
  if (!saved || typeof saved !== "object") return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!whole(saved.wave, 1, 9999) || !whole(saved.score, 0, 1e9)) return null;
  if (!Array.isArray(saved.huts) || saved.huts.length !== HUTS.length || !saved.huts.every((h) => h === true || h === false) || !saved.huts.some(Boolean)) return null;
  const run = { wave: saved.wave, score: saved.score, huts: saved.huts.slice(), stopped: whole(saved.stopped, 0, 1e9) ? saved.stopped : 0, fired: 0, nextId: 0 };
  newWave(run, saved.wave, rng);
  return run;
}

// Move the crosshair with the arrow keys (the keyboard's way to aim).
function moveAim(aim, keys, seconds) {
  const dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), dy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  aim.x = clamp(aim.x + dx * AIM_X * seconds, 0, WIDE - 1);
  aim.y = clamp(aim.y + dy * AIM_Y * seconds, 0, GROUND - 1);
  return aim;
}

// Is this meteor going to hurt a hut that is still standing?
const threatens = (run, m) => !!run.huts[m.to] || (m.splitAt > 0 && m.also >= 0 && !!run.huts[m.also]);

// A simple player, for the tests: it picks the lowest meteor that is heading
// for a standing hut and aims ahead of it, at the place the meteor will have
// reached by the time the shot has flown there and burst. It gives the place
// to fire at, as { x, y }, or null to wait.
//   skill.err:  how far off its aim may be, in rows (a poor aim)
//   skill.pace: the least time it leaves between two shots, in seconds
// memo: an object it keeps its plans in, so it does not fire twice at a
// meteor that a burst is already on its way to.
function pilot(run, memo, rng, skill = {}) {
  if (run.state !== "play" || run.shotsLeft <= 0 || run.reload > 0) return null;
  const err = skill.err || 0, pace = skill.pace === undefined ? 0.3 : skill.pace;
  if (!memo.plans || memo.wave !== run.wave) { memo.plans = []; memo.wave = run.wave; memo.readyAt = 0; }
  if (run.clock < memo.readyAt) return null;
  memo.plans = memo.plans.filter((p) => p.until > run.clock);
  const threats = run.meteors.filter((m) => threatens(run, m)).sort((a, b) => b.y - a.y);
  for (const m of threats) {
    const covered = memo.plans.some((p) => { const t = Math.max(0, p.at - run.clock); return dist(m.x + m.vx * t, m.y + m.vy * t, p.x, p.y) <= BURST.r * 0.8; });
    if (covered) continue;
    // Work out where to meet it: guess a time, see how long the shot would
    // take to get there, and guess again.
    let t = 0.5, x = m.x, y = m.y;
    for (let i = 0; i < 6; i++) { x = m.x + m.vx * t; y = m.y + m.vy * t; t = flight(x, y) + BURST.grow * 0.5; }
    if (y < 1.5) continue;               // still too high up to aim at
    const ax = clamp(Math.round(x + err * ASPECT * (rng.next() * 2 - 1)), 0, WIDE - 1), ay = clamp(Math.round(y + err * (rng.next() * 2 - 1)), 0, GROUND - 1);
    const arrive = run.clock + flight(ax, ay);
    memo.plans.push({ x: ax, y: ay, at: arrive + BURST.grow, until: arrive + BURST.grow + BURST.fade });
    memo.readyAt = run.clock + pace;
    return { x: ax, y: ay };
  }
  return null;
}

// What the game says under the picture, the word on its button, and a note
// beside the button.
function say(mode, run, info = {}) {
  if (mode === "idle") return { says: "click where a shot should burst. save the huts", button: "start", extra: "" };
  if (mode === "wait") return { says: "stopped. press Space to carry on", button: "carry on", extra: "" };
  if (mode === "over") return { says: "no huts left: wave " + run.wave + ", " + run.stopped + (run.stopped === 1 ? " meteor stopped" : " meteors stopped"), button: "again", extra: info.newBest ? "a new best" : "" };
  if (mode === "down") {
    const r = run.result;
    return { says: "wave " + run.wave + " clear: " + r.shots + (r.shots === 1 ? " shot +" : " shots +") + r.shots * SHOT_BONUS + ", " + r.huts + (r.huts === 1 ? " hut +" : " huts +") + r.huts * HUT_BONUS, button: "next wave", extra: r.rebuilt >= 0 ? "a hut is rebuilt" : "" };
  }
  if (info.note) return { says: info.note, button: "", extra: "" };
  if (run.shotsLeft <= 0) return { says: "no shots left for this wave", button: "", extra: "" };
  return { says: "click, or aim with the arrows and press Space", button: "", extra: "" };
}

export const rules = {
  WIDE, HIGH, GROUND, HUTS, HUT_W, BASE_X, BASE_Y, ASPECT, SHOT_SPEED, SHOT_GAP, BURST, SMALL, REACH, METEOR_POINTS, CHAIN_POINTS, SHOT_BONUS, HUT_BONUS, MOST_SHOTS, SPLIT_ROW, SLANT, AIMED, REBUILD_EVERY, REBUILD_ORDER, AIM_X, AIM_Y,
  countAt, speedAt, shotsAt, splitShare, spanAt, dist, flight, hutsLeft, head, newWave, newRun, fire, shotAt, radius, fading, step, next, keep, tidyRun, moveAim, threatens, pilot, say,
};

// ---------------------------------------------------------------- drawing
const ROWS = 20;
const ROW_FACTS = 1, FIELD_TOP = 2;      // rows 2 to 17 are the picture
const ROW_SAYS = 18, ROW_BUTTONS = 19;
const HUT = "#9be27a", BASE = "#e8f0ff", METEOR = "#ff9a4d", SPLITTER = "#ff6470", RING = "#ffd84d", FADE = "#ff9a4d", SHOT = "#ffffff", CROSS = "#62cbfb", GOOD = "#9be27a", BAD = "#ff6470";
const TRAIL = 3;                         // how many rows of trail a meteor leaves
const TICK_MS = 30, AGAIN_AFTER_MS = 500, NOTE_MS = 2000, POP_MS = 450;
const CONTROLS = { left: "left", right: "right", up: "up", down: "down", space: "fire", enter: "go" };
const NUDGE = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

// mode: "idle" before the first run, "play", "wait" (stopped until you
// press again), "down" (a wave cleared, with more to come) or "over".
function freshView(now) {
  return { mode: "idle", lastTick: now, newBest: false, keys: { left: false, right: false, up: false, down: false, fire: false, go: false }, aim: { x: 25, y: 6 }, downAt: 0, note: "", noteUntil: 0, pops: [] };
}

function begin(now) {
  run = newRun(rng);
  view.mode = "play";
  view.lastTick = now;
  view.newBest = false;
  view.note = ""; view.noteUntil = 0; view.pops = [];
}

// The run is over: keep the score if it is the best.
function finish(now) {
  view.mode = "over";
  view.downAt = now;
  if (run.score > best) {
    best = run.score;
    view.newBest = true;
    save(SAVE_BEST, best);
  }
  save(SAVE_RUN, null);
}

// Start, start again, carry on, or go on to the next wave. Not straight
// after a wave or a run ends, so a press meant as a shot does not skip
// what happened.
function go(now) {
  if (view.mode === "idle" || (view.mode === "over" && now - view.downAt >= AGAIN_AFTER_MS)) begin(now);
  else if (view.mode === "down" && now - view.downAt >= AGAIN_AFTER_MS) { next(run, rng); view.mode = "play"; view.lastTick = now; view.pops = []; }
  else if (view.mode === "wait") { view.mode = "play"; view.lastTick = now; }
}

function tick() {
  if (!screen) return;
  const now = Date.now();
  if (view.mode === "play") {
    // Never try to catch up more than a tenth of a second after a stall.
    const seconds = Math.min(100, now - view.lastTick) / 1000;
    moveAim(view.aim, view.keys, seconds);
    const events = step(run, seconds);
    events.forEach((e) => {
      if (e.indexOf("hut:") === 0) {
        const left = hutsLeft(run);
        view.pops.push({ x: HUTS[Number(e.slice(4))], until: now + POP_MS });
        view.note = "a hut is lost. " + left + " left"; view.noteUntil = now + NOTE_MS;
      } else if (e === "cleared") { view.downAt = now; view.mode = "down"; }
      else if (e === "over") finish(now);
    });
  }
  view.lastTick = now;
  draw(now);
}

// Draw the ring of a burst: stars while it grows, dots while it fades.
function drawBurst(b) {
  const r = radius(b), ch = fading(b) ? "." : "*", colour = fading(b) ? FADE : RING;
  const tall = Math.ceil(r), wide = Math.ceil(r * ASPECT);
  for (let dy = -tall; dy <= tall; dy++) for (let dx = -wide; dx <= wide; dx++) {
    const row = Math.round(b.y) + dy, d = Math.hypot(dx / ASPECT, dy);
    if (row < 0 || row >= GROUND) continue;
    if (r < 0.75 ? d <= r : Math.abs(d - r) <= 0.45) screen.put(Math.round(b.x) + dx, FIELD_TOP + row, ch, colour);
  }
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "METEOR DEFENCE", "score " + run.score + "   best " + best);

  // Shots: a mark for each one left, a dot for each one used.
  const all = shotsAt(run.wave), have = clamp(run.shotsLeft, 0, all);
  screen.put(0, ROW_FACTS, "shots", true);
  screen.put(6, ROW_FACTS, "|".repeat(have), have <= 3 ? BAD : false);
  screen.put(6 + have, ROW_FACTS, ".".repeat(all - have), true);
  const wave = "wave " + run.wave;
  screen.put(screen.cols - wave.length, ROW_FACTS, wave, true);

  // The ground, the huts (rubble where one has fallen) and the launcher.
  screen.put(0, FIELD_TOP + GROUND, "_".repeat(WIDE), true);
  HUTS.forEach((x, i) => screen.put(x, FIELD_TOP + GROUND, run.huts[i] ? "/n\\" : "._.", run.huts[i] ? HUT : true));
  screen.put(Math.floor(BASE_X), FIELD_TOP + GROUND, "/\\", BASE);
  view.pops = view.pops.filter((p) => now < p.until);
  view.pops.forEach((p) => screen.put(p.x, FIELD_TOP + GROUND, "***", BAD));

  // The meteors, each with a short faint trail that shows which way it leans.
  run.meteors.forEach((m) => {
    const lean = m.vx / m.vy, mark = lean > 0.4 ? "\\" : lean < -0.4 ? "/" : "|";
    for (let k = TRAIL; k >= 1; k--) {
      const y = m.y - k;
      if (y >= m.from) screen.put(Math.round(m.x - lean * k), FIELD_TOP + Math.round(y), mark, true);
    }
  });
  run.meteors.forEach((m) => screen.put(Math.round(m.x), FIELD_TOP + clamp(Math.round(m.y), 0, GROUND - 1), m.splitAt > 0 ? "8" : "o", m.splitAt > 0 ? SPLITTER : METEOR));
  // Shots on their way, each with a faint mark where it will burst.
  run.shots.forEach((s) => {
    const at = shotAt(s);
    screen.put(s.tx, FIELD_TOP + s.ty, "x", true);
    screen.put(Math.round(at.x), FIELD_TOP + clamp(Math.round(at.y), 0, GROUND - 1), "^", SHOT);
  });
  run.bursts.forEach(drawBurst);
  if (view.mode === "play") screen.put(Math.round(view.aim.x), FIELD_TOP + Math.round(view.aim.y), "+", CROSS);
  // Anywhere in the picture can be clicked.
  screen.area("field", 0, FIELD_TOP, WIDE, HIGH);

  const words = say(view.mode, run, { newBest: view.newBest, note: now < view.noteUntil ? view.note : "" });
  screen.put(0, ROW_SAYS, words.says.slice(0, screen.cols), view.mode === "play" && now >= view.noteUntil && run.shotsLeft > 0);
  if (words.button) screen.button("start", 0, ROW_BUTTONS, "[" + words.button + "]");
  if (words.extra) screen.put(14, ROW_BUTTONS, words.extra, GOOD);
  screen.flush();
}

export const meteorDefence = {
  id: "meteor-defence",
  title: "Meteor Defence",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    best = Math.max(0, Math.floor(Number(load(SAVE_BEST, 0)) || 0));
    view = freshView(now);
    // A run that was hidden part-way waits at the start of its wave.
    run = tidyRun(load(SAVE_RUN, null), rng);
    if (run) view.mode = "wait";
    else run = newRun(rng);       // something to look at before the first run
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "start") go(at);
      else if (name === "field") {
        // A click on the picture fires there (or starts, or carries on).
        if (view.mode === "play") { view.aim = { x: col, y: clamp(row - FIELD_TOP, 0, GROUND - 1) }; fire(run, view.aim.x, view.aim.y); }
        else go(at);
      }
      draw(at);
    });
    // The crosshair follows the mouse while it is over the picture.
    screen.onMove((col, row) => {
      if (!view || col === null || view.mode !== "play" || row < FIELD_TOP || row >= FIELD_TOP + GROUND) return;
      view.aim = { x: col, y: row - FIELD_TOP };
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep a run that is under way: it comes back at the start of its wave.
    if (run && view && (view.mode === "play" || view.mode === "wait" || view.mode === "down")) save(SAVE_RUN, keep(run));
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: everything stops where it is and waits.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.keys = { left: false, right: false, up: false, down: false, fire: false, go: false };
    if (view.mode === "play") view.mode = "wait";
    if (view.mode === "wait" || view.mode === "down") save(SAVE_RUN, keep(run));
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    view.lastTick = Date.now();
    view.keys = { left: false, right: false, up: false, down: false, fire: false, go: false };
    timer = setInterval(tick, TICK_MS);
    draw(Date.now());
  },

  // The arrow keys move the crosshair: one step for a tap, and it slides
  // while a key is held. A new press of Space fires at it; it also starts,
  // carries on and goes on to the next wave. So does Enter.
  key(name) {
    if (!screen) return;
    const now = Date.now(), control = CONTROLS[name];
    if (!control) return;
    const newPress = !view.keys[control];
    view.keys[control] = true;
    if (control === "fire" || control === "go") {
      if (newPress) { if (control === "fire" && view.mode === "play") fire(run, view.aim.x, view.aim.y); else go(now); }
    } else if (newPress && view.mode === "play") {
      view.aim.x = clamp(Math.round(view.aim.x) + NUDGE[control][0], 0, WIDE - 1);
      view.aim.y = clamp(Math.round(view.aim.y) + NUDGE[control][1], 0, GROUND - 1);
    }
    draw(now);
  },

  keyUp(name) {
    if (view && CONTROLS[name]) view.keys[CONTROLS[name]] = false;
  },

  peek: () => ({ run, view, screen, tick, timer, best }),
};
