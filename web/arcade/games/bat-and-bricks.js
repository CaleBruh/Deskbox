// Bat and Bricks: an arcade game made of text.
//
// Rows of bricks hang at the top. A ball bounces about; you slide a bat
// along the bottom to keep it in play. Each brick the ball hits breaks
// (tough ones take two hits). Break them all for the next level. Let the
// ball past the bat and you lose it; lose three and the run is over. Now
// and then a broken brick drops something worth catching.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "batAndBricksBest_v1";
const SAVE_RUN = "batAndBricksRun_v1";   // a run that was hidden part-way

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 16;              // what you can see, in characters
const BRICK_W = 5, ACROSS = 10;          // ten bricks across, each five characters wide
const TOP = 1, MOST_ROWS = 7;            // the bricks start one row down, so the ball can get behind them
const BAT_ROW = 15, BAT_W = 7, WIDE_BAT = 11;
const BAT_SPEED = 44;                    // columns a second, with a key held
const LIVES = 3, MOST_LIVES = 5;
const ASPECT = 2;                        // a row is about as tall as two columns are wide
const MAX_ANGLE = 60, LEAST_ANGLE = 9;   // how far from straight up the bat can send the ball, in degrees
const QUICKEN = 1.02, MOST_QUICK = 1.25; // each hit off the bat speeds the ball up a little, up to this
const SLOW = 0.7;                        // how fast a slowed ball goes
const WIDE_S = 15, SLOW_S = 10;          // how long the two helps last, in seconds
const DROP_CHANCE = 0.15, DROP_SPEED = 5;
const BRICK_POINTS = 10, CRACK_POINTS = 5, STREAK_POINTS = 2, MOST_STREAK = 10, CLEAR_POINTS = 100;

// It gets harder level by level: a faster ball, more rows, more tough bricks.
const speedAt = (level) => Math.min(14, 10 + 0.5 * level);            // rows a second
const rowsAt = (level) => Math.min(MOST_ROWS, 3 + Math.floor(level / 2));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// The bricks of a level: rows of ten, 0 for a gap, 1 for a brick, 2 for a
// tough one. Six shapes take turns; all are the same on the left and right.
const SHAPES = ["rows", "chequers", "hill", "pillars", "diamond", "scatter"];
function newBricks(level, rng) {
  const rows = rowsAt(level), shape = SHAPES[(level - 1) % SHAPES.length], half = ACROSS / 2, mid = Math.floor(rows / 2);
  const bricks = [];
  for (let r = 0; r < rows; r++) {
    const left = [];
    for (let c = 0; c < half; c++) {
      const d = half - 1 - c;            // how far this brick is from the middle
      let on = true;
      if (shape === "chequers") on = (r + c) % 2 === 0;
      else if (shape === "hill") on = d <= r;
      else if (shape === "pillars") on = r === 0 || c % 2 === 0;
      else if (shape === "diamond") on = Math.abs(r - mid) + d <= mid + 1;
      else if (shape === "scatter") on = rng.next() < 0.7;
      // Tough ones: the top row from level 2, and more of the rest as it goes on.
      const tough = level >= 2 && (r === 0 || rng.next() < Math.min(0.3, (level - 2) * 0.05));
      left.push(on ? (tough ? 2 : 1) : 0);
    }
    bricks.push(left.concat(left.slice().reverse()));
  }
  if (count(bricks) < 10) bricks[0] = new Array(ACROSS).fill(level >= 2 ? 2 : 1);
  return bricks;
}
function count(bricks) {
  let n = 0;
  bricks.forEach((row) => row.forEach((b) => { if (b > 0) n++; }));
  return n;
}

// The ball sits on the middle of the bat until it is launched.
function ready(run) {
  run.state = "ready";
  run.streak = 0;
  run.ball = { x: run.bat.x + (run.bat.w - 1) / 2, y: BAT_ROW - 1, vx: 0, vy: 0 };
}

function newLevel(run, level, rng) {
  run.level = level;
  run.bricks = newBricks(level, rng);
  run.left = count(run.bricks);
  run.speed = speedAt(level);
  run.wideFor = 0; run.slowFor = 0;
  run.drops = [];
  run.bat = { x: (WIDE - BAT_W) / 2, w: BAT_W };
  run.result = null;
  ready(run);
}

function newRun(rng) {
  const run = { level: 1, score: 0, lives: LIVES, broken: 0, bats: 0 };
  newLevel(run, 1, rng);
  return run;
}

// Send the ball off the bat at an angle (degrees from straight up, to the
// right if more than 0), at the speed it has now.
function send(run, angle) {
  const a = (clamp(angle, -MAX_ANGLE, MAX_ANGLE) * Math.PI) / 180;
  run.ball.vx = ASPECT * run.speed * Math.sin(a);
  run.ball.vy = -run.speed * Math.cos(a);
}

// Let the ball go.
function launch(run, rng) {
  if (run.state !== "ready") return false;
  send(run, (rng.int(2) ? 1 : -1) * (15 + rng.next() * 20));
  run.state = "fly";
  return true;
}

// Put the middle of the bat at a column (the mouse does this).
function moveBat(run, middle) {
  run.bat.x = clamp(middle - (run.bat.w - 1) / 2, 0, WIDE - run.bat.w);
}

// The brick at a place in the picture, as [row, column] of the bricks, or
// null if there is none there.
function brickAt(run, x, y) {
  const r = Math.round(y) - TOP, c = Math.floor(Math.round(x) / BRICK_W);
  return r >= 0 && r < run.bricks.length && c >= 0 && c < ACROSS && run.bricks[r][c] > 0 ? [r, c] : null;
}

// The ball has hit a brick.
function hit(run, at, rng, events) {
  const [r, c] = at;
  run.bricks[r][c]--;
  if (run.bricks[r][c] > 0) { run.score += CRACK_POINTS; events.push("crack"); return; }
  run.left--;
  run.broken++;
  run.score += BRICK_POINTS + STREAK_POINTS * Math.min(MOST_STREAK, run.streak);
  run.streak++;
  events.push("brick");
  // Now and then something drops out of it: a wider bat, a slower ball, or
  // (seldom) another ball to spare.
  if (run.left > 0 && rng.next() < DROP_CHANCE) {
    const roll = rng.next(), kind = roll < 0.15 && run.lives < MOST_LIVES ? "+" : roll < 0.6 ? "W" : "S";
    run.drops.push({ x: c * BRICK_W + 2, y: r + TOP, kind });
  }
  if (run.left === 0) {
    // A cleared level earns points, and a ball to spare if there is room for one.
    const bonus = CLEAR_POINTS * run.level, spare = run.lives < MOST_LIVES;
    run.score += bonus;
    if (spare) run.lives++;
    run.result = { kind: "cleared", bonus, spare };
    run.state = "cleared";
    run.drops = [];
    events.push("cleared");
  }
}

// The ball moves on a very short way (so it can never jump through a brick).
function advance(run, seconds, rng, events) {
  const b = run.ball, f = run.slowFor > 0 ? SLOW : 1;
  let nx = b.x + b.vx * f * seconds, ny = b.y + b.vy * f * seconds;
  // The side walls and the top.
  if (nx < 0) { nx = -nx; b.vx = -b.vx; }
  if (nx > WIDE - 1) { nx = 2 * (WIDE - 1) - nx; b.vx = -b.vx; }
  if (ny < 0) { ny = -ny; b.vy = -b.vy; }
  // A brick: it bounces off the side it came at.
  const there = brickAt(run, nx, ny);
  if (there) {
    const side = brickAt(run, nx, b.y), above = brickAt(run, b.x, ny);
    if (side && !above) { b.vx = -b.vx; nx = b.x; hit(run, side, rng, events); }
    else if (above && !side) { b.vy = -b.vy; ny = b.y; hit(run, above, rng, events); }
    else { b.vx = -b.vx; b.vy = -b.vy; nx = b.x; ny = b.y; hit(run, above || there, rng, events); }
    if (run.state !== "fly") { b.x = nx; b.y = ny; return; }
  }
  // The bat: where on it the ball lands decides which way it goes.
  const line = BAT_ROW - 0.5;
  if (b.vy > 0 && ny >= line && b.y < line) {
    const middle = run.bat.x + (run.bat.w - 1) / 2, reach = (run.bat.w - 1) / 2 + 0.75;
    if (Math.abs(nx - middle) <= reach) {
      let angle = ((nx - middle) / reach) * MAX_ANGLE;
      if (Math.abs(angle) < LEAST_ANGLE) angle = LEAST_ANGLE * (b.vx < 0 ? -1 : 1);   // never straight up and down
      run.speed = Math.min(speedAt(run.level) * MOST_QUICK, run.speed * QUICKEN);
      send(run, angle);
      ny = line - (ny - line);
      run.streak = 0;
      run.bats++;
      events.push("bat");
    }
  }
  b.x = nx; b.y = ny;
  // Past the bat: the ball is lost.
  if (b.y > HIGH - 0.5) {
    run.lives--;
    run.drops = [];
    run.wideFor = 0; run.slowFor = 0;
    run.bat.x = clamp(run.bat.x + (run.bat.w - BAT_W) / 2, 0, WIDE - BAT_W); run.bat.w = BAT_W;
    run.speed = speedAt(run.level);
    if (run.lives > 0) { ready(run); events.push("lost"); }
    else { run.state = "over"; run.result = { kind: "over" }; events.push("over"); }
  }
}

// A short time passes (seconds). keys: which way the bat is being pushed.
// Gives a list of what happened: "brick", "crack", "bat", "caught:W",
// "lost", "cleared", "over".
function step(run, seconds, keys, rng) {
  const events = [];
  if (run.state !== "fly" && run.state !== "ready") return events;
  const push = (keys && keys.right ? 1 : 0) - (keys && keys.left ? 1 : 0);
  run.bat.x = clamp(run.bat.x + push * BAT_SPEED * seconds, 0, WIDE - run.bat.w);
  // The two helps wear off.
  if (run.wideFor > 0) { run.wideFor -= seconds; if (run.wideFor <= 0) { run.wideFor = 0; run.bat.x = clamp(run.bat.x + (run.bat.w - BAT_W) / 2, 0, WIDE - BAT_W); run.bat.w = BAT_W; } }
  if (run.slowFor > 0) run.slowFor = Math.max(0, run.slowFor - seconds);
  // Things dropping: caught by the bat, or gone off the bottom.
  run.drops = run.drops.filter((d) => {
    d.y += DROP_SPEED * seconds;
    if (d.y >= BAT_ROW - 0.5 && d.y < BAT_ROW + 0.5 && d.x >= run.bat.x - 1 && d.x <= run.bat.x + run.bat.w) {
      if (d.kind === "W") { const middle = run.bat.x + (run.bat.w - 1) / 2; run.bat.w = WIDE_BAT; run.wideFor = WIDE_S; moveBat(run, middle); }
      else if (d.kind === "S") run.slowFor = SLOW_S;
      else if (run.lives < MOST_LIVES) run.lives++;
      run.score += BRICK_POINTS;
      events.push("caught:" + d.kind);
      return false;
    }
    return d.y < HIGH;
  });
  if (run.state === "ready") { ready(run); return events; }
  const far = Math.max(Math.abs(run.ball.vx), Math.abs(run.ball.vy)) * seconds, parts = Math.max(1, Math.ceil(far / 0.4));
  for (let i = 0; i < parts && run.state === "fly"; i++) advance(run, seconds / parts, rng, events);
  return events;
}

// After a level is cleared: on to the next.
function next(run, rng) {
  if (run.state !== "cleared") return false;
  newLevel(run, run.level + 1, rng);
  return true;
}

// A saved run made safe to use (or null if it cannot be). The ball goes
// back on the bat, and anything that was dropping or wearing off is gone.
function tidyRun(saved) {
  if (!saved || typeof saved !== "object") return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!whole(saved.level, 1, 9999) || !whole(saved.score, 0, 1e9) || !whole(saved.lives, 1, MOST_LIVES)) return null;
  const B = saved.bricks;
  if (!Array.isArray(B) || B.length < 1 || B.length > MOST_ROWS) return null;
  if (!B.every((row) => Array.isArray(row) && row.length === ACROSS && row.every((b) => whole(b, 0, 2)))) return null;
  const bricks = B.map((row) => row.slice());
  if (count(bricks) < 1) return null;
  const run = { level: saved.level, score: saved.score, lives: saved.lives, broken: whole(saved.broken, 0, 1e9) ? saved.broken : 0, bats: whole(saved.bats, 0, 1e9) ? saved.bats : 0 };
  run.bricks = bricks;
  run.left = count(bricks);
  run.speed = speedAt(run.level);
  run.wideFor = 0; run.slowFor = 0;
  run.drops = [];
  run.bat = { x: (WIDE - BAT_W) / 2, w: BAT_W };
  run.result = null;
  ready(run);
  return run;
}

// Where the ball will next come down to the bat, if nothing gets in its
// way (it bounces off the side walls on the way).
function landing(run) {
  const b = run.ball;
  if (b.vy <= 0) return b.x;
  const t = (BAT_ROW - 0.5 - b.y) / b.vy, span = WIDE - 1;
  let x = (b.x + b.vx * t) % (2 * span);
  if (x < 0) x += 2 * span;
  return x > span ? 2 * span - x : x;
}

// A simple player, for the tests: it slides the bat under where the ball is
// coming down, a little off-centre so the ball does not go straight up and
// down for ever. slop: how many columns off it may be (a careless player).
// lean: how far off-centre it dares to take the ball, in columns for each step.
function aim(run, slop = 0, lean = 0.9) {
  const where = ((run.bats * 3 + run.broken + run.level) % 5) - 2;  // -2 to 2: where on the bat to take it this time
  return (run.ball.vy > 0 ? landing(run) : run.ball.x) - where * lean + slop;
}
// want: where it last decided the middle of the bat should be (if it only
// looks now and then); worked out afresh if not given.
function pilot(run, slop = 0, want) {
  if (run.state === "ready") return { left: false, right: false, launch: true };
  const middle = run.bat.x + (run.bat.w - 1) / 2, to = want === undefined ? aim(run, slop) : want;
  return { left: middle > to + 0.6, right: middle < to - 0.6, launch: false };
}

export const rules = {
  WIDE, HIGH, BRICK_W, ACROSS, TOP, MOST_ROWS, BAT_ROW, BAT_W, WIDE_BAT, BAT_SPEED, LIVES, MOST_LIVES, ASPECT, MAX_ANGLE, LEAST_ANGLE, QUICKEN, MOST_QUICK, SLOW, WIDE_S, SLOW_S,
  DROP_CHANCE, DROP_SPEED, BRICK_POINTS, CRACK_POINTS, STREAK_POINTS, MOST_STREAK, CLEAR_POINTS, SHAPES,
  speedAt, rowsAt, newBricks, count, ready, newLevel, newRun, send, launch, moveBat, brickAt, hit, advance, step, next, tidyRun, landing, aim, pilot,
};

// ---------------------------------------------------------------- drawing
const ROWS = 20;
const ROW_FACTS = 1, FIELD_TOP = 2;      // rows 2 to 17 are the picture
const ROW_SAYS = 18, ROW_BUTTONS = 19;
const BRICK_COLOURS = ["#ff6470", "#ff9a4d", "#ffd84d", "#9be27a", "#62cbfb", "#8f9bff", "#d58cff"];
const TOUGH = "#e8f0ff", BALL = "#ffffff", BAT = "#e8f0ff", GOOD = "#9be27a", BAD = "#ff9a4d", DROP = { W: "#62cbfb", S: "#9be27a", "+": "#ffd84d" };
const TICK_MS = 30, AGAIN_AFTER_MS = 500, LOST_SAYS_MS = 2500;
const CONTROLS = { left: "left", a: "left", right: "right", d: "right", space: "go", up: "go", w: "go", enter: "go" };
const CAUGHT = { W: "a wider bat for a while", S: "a slower ball for a while", "+": "a ball to spare" };

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

// mode: "idle" before the first run, "play", "wait" (stopped until you
// press again), "down" (a level cleared, with more to come) or "over".
function freshView(now) {
  return { mode: "idle", lastTick: now, newBest: false, keys: { left: false, right: false, go: false }, downAt: 0, lostAt: 0, note: "", noteUntil: 0 };
}

function begin(now) {
  run = newRun(rng);
  view.mode = "play";
  view.lastTick = now;
  view.newBest = false;
  view.lostAt = 0; view.note = "";
}

// The run is over: keep the score if it is the best.
function finish() {
  view.mode = "over";
  if (run.score > best) {
    best = run.score;
    view.newBest = true;
    save(SAVE_BEST, best);
  }
  save(SAVE_RUN, null);
}

// Start, carry on, launch the ball, or go on to the next level. Not
// straight after a level or a run ends, so a key still held does not skip
// what happened.
function go(now) {
  if (view.mode === "idle" || (view.mode === "over" && now - view.downAt >= AGAIN_AFTER_MS)) begin(now);
  else if (view.mode === "down" && now - view.downAt >= AGAIN_AFTER_MS) { next(run, rng); view.mode = "play"; view.lastTick = now; view.lostAt = 0; }
  else if (view.mode === "wait") { view.mode = "play"; view.lastTick = now; }
  else if (view.mode === "play") launch(run, rng);
}

function tick() {
  if (!screen) return;
  const now = Date.now();
  if (view.mode === "play") {
    // Never try to catch up more than a tenth of a second after a stall.
    const events = step(run, Math.min(100, now - view.lastTick) / 1000, view.keys, rng);
    events.forEach((e) => {
      if (e === "lost") { view.lostAt = now; view.noteUntil = 0; }
      else if (e.indexOf("caught:") === 0) { view.note = CAUGHT[e.slice(7)]; view.noteUntil = now + LOST_SAYS_MS; }
      else if (e === "cleared") { view.downAt = now; view.mode = "down"; }
      else if (e === "over") { view.downAt = now; finish(); }
    });
  }
  view.lastTick = now;
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "BAT AND BRICKS", "score " + (run ? run.score : 0) + "   best " + best);
  if (run) {
    screen.put(0, ROW_FACTS, "balls " + "o".repeat(Math.max(0, run.lives)), run.lives === 1 ? BAD : true);
    if (run.wideFor > 0) screen.put(14, ROW_FACTS, "wide " + Math.ceil(run.wideFor) + "s", DROP.W);
    if (run.slowFor > 0) screen.put(24, ROW_FACTS, "slow " + Math.ceil(run.slowFor) + "s", DROP.S);
    if (run.streak > 1) screen.put(34, ROW_FACTS, "x" + run.streak, GOOD);
    const level = "level " + run.level;
    screen.put(screen.cols - level.length, ROW_FACTS, level, true);

    run.bricks.forEach((row, r) => row.forEach((b, c) => {
      if (b > 0) screen.put(c * BRICK_W, FIELD_TOP + TOP + r, b > 1 ? "[###]" : "[===]", b > 1 ? TOUGH : BRICK_COLOURS[r % BRICK_COLOURS.length]);
    }));
    run.drops.forEach((d) => screen.put(Math.round(d.x) - 1, FIELD_TOP + Math.round(d.y), "(" + d.kind + ")", DROP[d.kind]));
    screen.put(Math.round(run.bat.x), FIELD_TOP + BAT_ROW, "=".repeat(run.bat.w), BAT);
    if (run.state !== "over") screen.put(clamp(Math.round(run.ball.x), 0, WIDE - 1), FIELD_TOP + clamp(Math.round(run.ball.y), 0, HIGH - 1), "o", BALL);
  }
  // Anywhere in the picture can be clicked: it starts, launches, carries on.
  screen.area("field", 0, FIELD_TOP, WIDE, HIGH);

  let says = "", button = "";
  if (view.mode === "idle") { says = "break the bricks. do not let the ball past the bat"; button = "start"; }
  else if (view.mode === "wait") { says = "stopped. press Space to carry on"; button = "carry on"; }
  else if (view.mode === "down") { says = "level " + run.level + " cleared: " + run.result.bonus + " points" + (run.result.spare ? " and a spare ball" : ""); button = "next level"; }
  else if (view.mode === "over") { says = "out of balls: level " + run.level + ", " + run.broken + " bricks" + (view.newBest ? ". a new best" : ""); button = "again"; }
  else if (now < view.noteUntil) says = "caught: " + view.note;
  else if (run.state === "ready" && view.lostAt && now - view.lostAt < LOST_SAYS_MS) says = "ball lost. " + run.lives + " left. Space: launch";
  else if (run.state === "ready") says = "Space: launch. left and right, or the mouse: bat";
  else says = "left and right, or the mouse: move the bat";
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), view.mode === "play" && now >= view.noteUntil);
  if (button) screen.button("start", 0, ROW_BUTTONS, "[" + button + "]");
  screen.flush();
}

export const batAndBricks = {
  id: "bat-and-bricks",
  title: "Bat and Bricks",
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
    else run = newRun(rng);       // something to look at before the first run
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "start" || name === "field") go(at);
      draw(at);
    });
    // The bat follows the mouse while it is over the picture.
    screen.onMove((col, row, e, rect) => {
      if (col === null || !run || view.mode !== "play" || row < FIELD_TOP || row >= FIELD_TOP + HIGH) return;
      const exact = e && rect && rect.width ? ((e.clientX - rect.left) / rect.width) * screen.cols - 0.5 : col;
      moveBat(run, exact);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep a run that is under way, so it can be carried on next time. If a
    // level has just been cleared, it is kept at the start of the next one.
    if (run && view) {
      if (view.mode === "down") { next(run, rng); save(SAVE_RUN, run); }
      else if (view.mode === "play" || view.mode === "wait") save(SAVE_RUN, run);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: everything stops where it is and waits.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.keys = { left: false, right: false, go: false };
    if (view.mode === "play") { view.mode = "wait"; save(SAVE_RUN, run); }
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    view.lastTick = Date.now();
    view.keys = { left: false, right: false, go: false };
    timer = setInterval(tick, TICK_MS);
    draw(Date.now());
  },

  // Left and right (or A and D) slide the bat while held. A new press of
  // Space, Enter, the up arrow or W starts, launches the ball, carries on,
  // and goes on to the next level.
  key(name) {
    if (!screen) return;
    const now = Date.now(), control = CONTROLS[name];
    if (control === "go") {
      const newPress = !view.keys.go;
      view.keys.go = true;
      if (newPress) go(now);
    } else if (control) view.keys[control] = true;
    draw(now);
  },

  keyUp(name) {
    if (view && CONTROLS[name]) view.keys[CONTROLS[name]] = false;
  },

  peek: () => ({ run, view, screen, tick, timer, best }),
};
