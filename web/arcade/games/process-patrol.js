// Process Patrol: an arcade game made of text.
//
// The screen looks like a live table of the programs running on this Mac:
// a name, how much of the processor each is using, and a small meter. Most
// of them idle along. Now and then one "runs away": its number climbs and
// climbs, and its row starts hopping to other places in the table. Catch it
// (click its row, or move the marker there and press Space) before it gets
// to 100 and escapes. The sooner you catch it, the more it is worth. Picking
// a program that was doing nothing wrong costs points and a second of time.
// Three escapes end the run.
//
// The names are the real busiest programs on this Mac when there are enough
// of them, and made-up ones otherwise.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen, meterText } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";
import { facts } from "../desktop.js";

const SAVE_BEST = "processPatrolBest_v1";
const SAVE_RUN = "processPatrolRun_v1";  // a run that was hidden part-way

// ------------------------------------------------------------------ rules
const SLOTS = 10;                        // rows in the table
const NAME_W = 18;                       // the longest name that fits
const POOL = 16, MOST_POOL = 40;         // how many names a run has to draw on
const LEAST_REAL = 6;                    // real names are used when there are this many
const ESCAPES = 3;                       // this many escapes end the run
const WRONG_POINTS = 10, WRONG_S = 1;    // what a wrong pick costs: points, and seconds locked out
const CATCH_POINTS = 10;                 // a catch earns this, plus one for each point of CPU still to go
const PER_LEVEL = 5;                     // catches for each level
const CALM_TOP = 24;                     // a program doing nothing special stays under this
const HOP_FAR = 4;                       // the furthest a runaway hops, in rows

// It gets harder level by level: faster climbs, quicker hops, shorter
// rests, more decoys, from level 4 two runaways at once, and from level 14
// three. Even at its worst a runaway takes over two seconds to get away.
const climbAt = (level) => Math.min(36, 9 + 1.2 * level);              // CPU points a second
const hopEveryAt = (level) => Math.max(0.7, 1.9 - 0.08 * level);       // seconds between hops
const restAt = (level) => Math.max(1, 4 - 0.25 * level);               // seconds before the next one starts
const runawaysAt = (level) => (level >= 14 ? 3 : level >= 4 ? 2 : 1);
const decoysAt = (level) => Math.max(0, Math.min(3, level - 1));
const levelAt = (caught) => 1 + Math.floor(caught / PER_LEVEL);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Names for when the Mac has not told us enough real ones. All made up.
const MADE_UP = [
  "teapotd", "sock drawer", "napkin server", "cloudwatcher", "biscuitd", "paperclip helper", "lampkeeper", "moss grower",
  "kettle agent", "pencil sharpener", "doorbelld", "crumb sweeper", "pillow fluffer", "tidy shelf", "window duster",
  "snail mail", "button box", "yarn spinner", "pebble counter", "stamp album",
];

// A name made safe to show: plain letters and signs only, and cut to fit.
function cleanName(text) {
  let out = "";
  for (const ch of String(text === undefined || text === null ? "" : text)) {
    const code = ch.charCodeAt(0);
    if (ch.length === 1 && code >= 32 && code <= 126) out += ch;
  }
  return out.trim().slice(0, NAME_W).trim();
}

// The names a run draws on. procs: the list from the Mac, { name, cpu },
// busiest first. It may be empty, missing, or full of odd things.
function namePool(procs, rng) {
  const real = [];
  (Array.isArray(procs) ? procs : []).forEach((p) => {
    const name = cleanName(p && p.name);
    if (name && real.indexOf(name) < 0 && real.length < MOST_POOL) real.push(name);
  });
  const pool = real.length >= LEAST_REAL ? real : [];
  rng.shuffle(MADE_UP).forEach((name) => { if (pool.length < POOL && pool.indexOf(name) < 0) pool.push(name); });
  return pool;
}

// A program settles down to idling along.
function calm(p, rng) {
  p.kind = "calm";
  p.aim = rng.next() * CALM_TOP;         // the number it is drifting towards
  p.wait = 0.6 + rng.next() * 1.8;       // seconds until it picks another
  p.rate = 0; p.age = 0; p.span = 0; p.peak = 0; p.from = 0;
}

function newProc(name, rng) {
  const p = { name, cpu: 0 };
  calm(p, rng);
  p.cpu = p.aim;
  return p;
}

function newRun(rng, procs) {
  const pool = namePool(procs, rng);
  const run = {
    state: "play", score: 0, caught: 0, escapes: 0, wrong: 0, level: 1, time: 0,
    cursor: 0, lockFor: 0, nextIn: 2.5, decoyIn: 2, shuffleIn: 1.5,
    pool, rows: pool.slice(0, SLOTS).map((name) => newProc(name, rng)),
  };
  return run;
}

const countKind = (run, kind) => run.rows.filter((p) => p.kind === kind).length;

// One calm program, chosen by chance (or null if there is none).
function someCalm(run, rng) {
  const list = run.rows.filter((p) => p.kind === "calm");
  return list.length ? rng.pick(list) : null;
}

// A name from the pool that is not in the table just now.
function spareName(run, rng) {
  const spare = run.pool.filter((name) => !run.rows.some((p) => p.name === name));
  return spare.length ? rng.pick(spare) : rng.pick(run.pool);
}

// A runaway hops to another row not far off; the program that was there
// takes its place.
function hop(run, p, rng) {
  const i = run.rows.indexOf(p), to = [];
  for (let j = Math.max(0, i - HOP_FAR); j <= Math.min(SLOTS - 1, i + HOP_FAR); j++) if (j !== i) to.push(j);
  const j = rng.pick(to);
  run.rows[i] = run.rows[j];
  run.rows[j] = p;
  return j;
}

// A short time passes (seconds). Gives a list of what happened:
// { kind: "runaway" | "escaped" | "over", name }.
function step(run, seconds, rng) {
  const events = [];
  if (run.state !== "play") return events;
  run.time += seconds;
  if (run.lockFor > 0) run.lockFor = Math.max(0, run.lockFor - seconds);

  run.rows.slice().forEach((p) => {
    if (run.state !== "play") return;
    if (p.kind === "calm") {
      p.wait -= seconds;
      if (p.wait <= 0) { p.aim = rng.next() * CALM_TOP; p.wait = 0.6 + rng.next() * 1.8; }
      p.cpu += (p.aim - p.cpu) * Math.min(1, 2.5 * seconds);
    } else if (p.kind === "decoy") {
      // A decoy swells up and sinks back, wobbling as it goes. It never
      // hops, and it never gets to the top.
      p.age += seconds;
      if (p.age >= p.span) { calm(p, rng); return; }
      p.cpu = clamp(p.from + (p.peak - p.from) * Math.sin((Math.PI * p.age) / p.span) + 3 * Math.sin(p.age * 9), 0, 95);
    } else {
      p.cpu += p.rate * seconds;
      if (p.cpu >= 100) {
        // It got away. Another program takes its row.
        run.escapes++;
        events.push({ kind: "escaped", name: p.name });
        run.rows[run.rows.indexOf(p)] = newProc(spareName(run, rng), rng);
        if (run.escapes >= ESCAPES) { run.state = "over"; events.push({ kind: "over", name: p.name }); }
        return;
      }
      p.wait -= seconds;
      if (p.wait <= 0) { hop(run, p, rng); p.wait += hopEveryAt(run.level); if (p.wait <= 0) p.wait = hopEveryAt(run.level); }
    }
  });
  if (run.state !== "play") return events;

  // The quiet reshuffle: now and then a busier program moves up past its
  // neighbour, the way a real list keeps sorting itself.
  run.shuffleIn -= seconds;
  if (run.shuffleIn <= 0) {
    run.shuffleIn = 1 + rng.next() * 1.5;
    const pairs = [];
    for (let i = 0; i < SLOTS - 1; i++) {
      const a = run.rows[i], b = run.rows[i + 1];
      if (a.kind !== "runaway" && b.kind !== "runaway" && b.cpu > a.cpu) pairs.push(i);
    }
    if (pairs.length) { const i = rng.pick(pairs), a = run.rows[i]; run.rows[i] = run.rows[i + 1]; run.rows[i + 1] = a; }
  }

  // A new runaway, when there is room for one and the rest is over.
  if (countKind(run, "runaway") < runawaysAt(run.level)) {
    run.nextIn -= seconds;
    if (run.nextIn <= 0) {
      const p = someCalm(run, rng);
      if (p) {
        p.kind = "runaway";
        p.aim = 0;
        p.rate = climbAt(run.level) * (0.9 + 0.2 * rng.next());
        p.wait = hopEveryAt(run.level);
        events.push({ kind: "runaway", name: p.name });
      }
      run.nextIn = restAt(run.level) * (0.7 + 0.6 * rng.next());
    }
  }
  // A new decoy.
  if (countKind(run, "decoy") < decoysAt(run.level)) {
    run.decoyIn -= seconds;
    if (run.decoyIn <= 0) {
      const p = someCalm(run, rng);
      if (p) { p.kind = "decoy"; p.aim = 0; p.wait = 0; p.from = p.cpu; p.peak = 45 + rng.next() * 45; p.span = 2.5 + rng.next() * 3; p.age = 0; }
      run.decoyIn = 1 + rng.next() * 3;
    }
  }
  return events;
}

// What a catch is worth: more the earlier it is made.
const pointsFor = (cpu) => CATCH_POINTS + Math.max(0, 100 - Math.floor(cpu));

// Move the marker up (-1) or down (1). It goes round at the ends.
function moveCursor(run, by) {
  run.cursor = (run.cursor + by + SLOTS) % SLOTS;
}

// Pick the program in a row. Gives what happened: { kind: "caught", name,
// cpu, points, level } (level is set if that catch reached a new one),
// { kind: "wrong", name, lost }, { kind: "locked" }, or null.
function pick(run, index, rng) {
  if (run.state !== "play" || !Number.isInteger(index) || index < 0 || index >= SLOTS) return null;
  if (run.lockFor > 0) return { kind: "locked" };
  const p = run.rows[index];
  if (p.kind !== "runaway") {
    const lost = Math.min(run.score, WRONG_POINTS);
    run.score -= lost;
    run.wrong++;
    run.lockFor = WRONG_S;
    return { kind: "wrong", name: p.name, lost };
  }
  const cpu = Math.floor(p.cpu), points = pointsFor(p.cpu), before = run.level;
  run.score += points;
  run.caught++;
  run.level = levelAt(run.caught);
  calm(p, rng);
  return { kind: "caught", name: p.name, cpu, points, level: run.level > before ? run.level : 0 };
}

// A saved run made safe to use (or null if it cannot be).
function tidyRun(saved) {
  if (!saved || typeof saved !== "object" || saved.state !== "play") return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const num = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi;
  const or = (v, lo, hi, fallback) => (num(v, lo, hi) ? v : fallback);
  if (!whole(saved.score, 0, 1e9) || !whole(saved.caught, 0, 1e6) || !whole(saved.escapes, 0, ESCAPES - 1)) return null;
  if (!Array.isArray(saved.pool) || saved.pool.length <= SLOTS || saved.pool.length > MOST_POOL) return null;
  const pool = [];
  for (const name of saved.pool) {
    if (typeof name !== "string" || !name || cleanName(name) !== name || pool.indexOf(name) >= 0) return null;
    pool.push(name);
  }
  if (!Array.isArray(saved.rows) || saved.rows.length !== SLOTS) return null;
  const rows = [];
  for (const s of saved.rows) {
    if (!s || typeof s !== "object" || pool.indexOf(s.name) < 0 || rows.some((p) => p.name === s.name)) return null;
    if (!num(s.cpu, 0, 100) || ["calm", "decoy", "runaway"].indexOf(s.kind) < 0) return null;
    const p = { name: s.name, cpu: s.cpu, kind: s.kind, aim: 0, wait: 0, rate: 0, age: 0, span: 0, peak: 0, from: 0 };
    if (p.kind === "calm") { p.aim = or(s.aim, 0, CALM_TOP, 10); p.wait = or(s.wait, 0, 3, 1); }
    else if (p.kind === "decoy") {
      if (!num(s.span, 1, 10) || !num(s.age, 0, s.span) || !num(s.peak, 0, 95) || !num(s.from, 0, 95)) return null;
      p.span = s.span; p.age = s.age; p.peak = s.peak; p.from = s.from;
    } else {
      if (!num(s.rate, 1, 40) || s.cpu >= 100) return null;
      p.rate = s.rate; p.wait = or(s.wait, 0, 3, 1);
    }
    rows.push(p);
  }
  if (rows.filter((p) => p.kind === "runaway").length > 3) return null;
  return {
    state: "play", score: saved.score, caught: saved.caught, escapes: saved.escapes,
    wrong: whole(saved.wrong, 0, 1e6) ? saved.wrong : 0, level: levelAt(saved.caught), time: or(saved.time, 0, 1e7, 0),
    cursor: whole(saved.cursor, 0, SLOTS - 1) ? saved.cursor : 0, lockFor: or(saved.lockFor, 0, WRONG_S, 0),
    nextIn: or(saved.nextIn, -1, 10, 2), decoyIn: or(saved.decoyIn, -1, 10, 2), shuffleIn: or(saved.shuffleIn, -1, 10, 1),
    pool, rows,
  };
}

// A simple player, for the tests. It uses the marker and the keys only, as
// you would: it gives back "up", "down", "pick" or null, one key at a time.
// notice: it only spots a runaway once its number has climbed this high.
// fooled: a careless player, who goes after a decoy that is higher still.
function pilot(run, notice = 40, fooled = false) {
  if (run.state !== "play" || run.lockFor > 0) return null;
  let at = -1;
  run.rows.forEach((p, i) => {
    const looks = p.kind === "runaway" || (fooled && p.kind === "decoy");
    if (looks && p.cpu >= notice && (at < 0 || p.cpu > run.rows[at].cpu)) at = i;
  });
  if (at < 0) return null;
  if (at === run.cursor) return "pick";
  const down = (at - run.cursor + SLOTS) % SLOTS;    // rows to go if it heads down, going round
  return down <= SLOTS - down ? "down" : "up";
}

export const rules = {
  SLOTS, NAME_W, POOL, MOST_POOL, LEAST_REAL, ESCAPES, WRONG_POINTS, WRONG_S, CATCH_POINTS, PER_LEVEL, CALM_TOP, HOP_FAR, MADE_UP,
  climbAt, hopEveryAt, restAt, runawaysAt, decoysAt, levelAt,
  cleanName, namePool, calm, newProc, newRun, countKind, spareName, hop, step, pointsFor, moveCursor, pick, tidyRun, pilot,
};

// ---------------------------------------------------------------- drawing
const ROWS = 15;
const ROW_FACTS = 1, ROW_HEAD = 2, TABLE_TOP = 3;   // rows 3 to 12 are the table
const ROW_SAYS = 13, ROW_BUTTONS = 14;
const NAME_COL = 2, CPU_COL = 21, CPU_W = 5, METER_COL = 28, METER_W = 22;
const WARM = "#ffd84d", HOT = "#ff6470", GOOD = "#9be27a", BAD = "#ff9a4d";
const TICK_MS = 30, AGAIN_AFTER_MS = 500, NOTE_MS = 2500;
const CONTROLS = { up: "up", w: "up", down: "down", s: "down", space: "go", enter: "go" };

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

// mode: "idle" before the first run, "play", "wait" (stopped until you
// press again) or "over".
function freshView(now) {
  return { mode: "idle", lastTick: now, newBest: false, goHeld: false, overAt: 0, note: "", noteLook: true, noteUntil: 0 };
}

function note(text, look, now) {
  view.note = text;
  view.noteLook = look;
  view.noteUntil = now + NOTE_MS;
}

function begin(now) {
  run = newRun(rng, facts().procs);
  view.mode = "play";
  view.lastTick = now;
  view.newBest = false;
  view.note = ""; view.noteUntil = 0;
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

// Start, or carry on. Not straight after a run ends, so a key still held
// does not skip what happened.
function go(now) {
  if (view.mode === "idle" || (view.mode === "over" && now - view.overAt >= AGAIN_AFTER_MS)) begin(now);
  else if (view.mode === "wait") { view.mode = "play"; view.lastTick = now; }
}

// Pick the program in a row, and say what came of it.
function choose(index, now) {
  const got = pick(run, index, rng);
  if (!got) return;
  if (got.kind === "caught") note("caught " + got.name + " at " + got.cpu + "%: +" + got.points + (got.level ? ". level " + got.level : ""), GOOD, now);
  else if (got.kind === "wrong") note(got.name + " was fine: -" + got.lost + ", wait 1s", BAD, now);
}

function tick() {
  if (!screen) return;
  const now = Date.now();
  if (view.mode === "play") {
    // Never try to catch up more than a tenth of a second after a stall.
    const events = step(run, Math.min(100, now - view.lastTick) / 1000, rng);
    events.forEach((e) => {
      if (e.kind === "escaped") note(e.name + " got away", HOT, now);
      else if (e.kind === "over") finish(now);
    });
  }
  view.lastTick = now;
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "PROCESS PATROL", "score " + run.score + "   best " + best);
  screen.put(0, ROW_FACTS, "escaped " + "x".repeat(run.escapes) + ".".repeat(Math.max(0, ESCAPES - run.escapes)), run.escapes === ESCAPES - 1 ? BAD : true);
  screen.put(14, ROW_FACTS, "caught " + run.caught, true);
  const level = "level " + run.level;
  screen.put(screen.cols - level.length, ROW_FACTS, level, true);

  screen.put(NAME_COL, ROW_HEAD, "PROGRAM", true);
  screen.put(CPU_COL + CPU_W - 4, ROW_HEAD, "%CPU", true);
  const live = view.mode === "play" || view.mode === "wait";
  run.rows.forEach((p, i) => {
    const row = TABLE_TOP + i, cpu = clamp(p.cpu, 0, 100);
    const look = cpu >= 80 ? HOT : cpu >= 50 ? WARM : false;
    // The marker: ">" on the row the keys will pick, "x" while locked out.
    if (live && i === run.cursor) screen.put(0, row, run.lockFor > 0 ? "x" : ">", run.lockFor > 0 ? BAD : false);
    screen.put(NAME_COL, row, p.name.slice(0, NAME_W), look);
    screen.put(CPU_COL, row, cpu.toFixed(1).padStart(CPU_W), look);
    screen.put(METER_COL, row, meterText(cpu, METER_W), look || true);
    screen.area("row:" + i, 0, row, screen.cols);
  });

  let says = "", look = true, button = "";
  if (view.mode === "idle") { says = "catch each runaway before it gets to 100"; look = false; button = "start"; }
  else if (view.mode === "wait") { says = "stopped. press Space to carry on"; look = false; button = "carry on"; }
  else if (view.mode === "over") { says = "three got away. caught " + run.caught + (view.newBest ? ": a new best" : ""); look = false; button = "again"; }
  else if (now < view.noteUntil) { says = view.note; look = view.noteLook; }
  else says = "click a row, or up and down then Space";
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), look);
  if (button) screen.button("start", 0, ROW_BUTTONS, "[" + button + "]");
  else screen.put(0, ROW_BUTTONS, "the one that climbs and hops is the runaway", true);
  screen.flush();
}

export const processPatrol = {
  id: "process-patrol",
  title: "Process Patrol",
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
    else run = newRun(rng, facts().procs);   // something to look at before the first run
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "start") go(at);
      else if (name && name.indexOf("row:") === 0) {
        // A click on a row picks it. Before a run, it starts one.
        if (view.mode === "play") { run.cursor = Number(name.slice(4)); choose(run.cursor, at); }
        else go(at);
      }
      draw(at);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep a run that is under way, so it can be carried on next time.
    if (run && view && (view.mode === "play" || view.mode === "wait")) save(SAVE_RUN, run);
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the table freezes where it is and waits.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.goHeld = false;
    if (view.mode === "play") { view.mode = "wait"; save(SAVE_RUN, run); }
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    view.lastTick = Date.now();
    view.goHeld = false;
    timer = setInterval(tick, TICK_MS);
    draw(Date.now());
  },

  // Up and down (or W and S) move the marker, and keep moving it while
  // held. A new press of Space or Enter picks the marked row; before a run
  // or after one, it starts or carries on.
  key(name) {
    if (!screen) return;
    const now = Date.now(), control = CONTROLS[name];
    if (control === "go") {
      const newPress = !view.goHeld;
      view.goHeld = true;
      if (newPress) { if (view.mode === "play") choose(run.cursor, now); else go(now); }
    } else if (control && view.mode === "play") moveCursor(run, control === "up" ? -1 : 1);
    draw(now);
  },

  keyUp(name) {
    if (view && CONTROLS[name] === "go") view.goHeld = false;
  },

  peek: () => ({ run, view, screen, tick, timer, best }),
};
