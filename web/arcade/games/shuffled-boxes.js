// Shuffled Boxes: a memory game about following one thing with your eyes.
//
// Three boxes stand in a row. A dot drops into one of them and the lids
// close. Then the boxes swap places, two at a time: one slides over the
// top, the other slides underneath, so you can see them pass each other.
// When they stop, pick the box with the dot. Right answers bring more
// swaps, faster swaps, then four and five boxes, and then now and then two
// swaps at once. Three misses end the run.
//
// The dot really is in the box you see it go into: every picture is worked
// out from the same list of swaps that decides the answer.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "shuffledBoxesBest_v1";   // the highest level cleared
const SAVE_RUN = "shuffledBoxesRun_v1";     // a run that was put away part-way

// ------------------------------------------------------------------ rules
const MISSES = 3;           // this many misses end the run
const MOST_LEVEL = 999;
const MOST_SWAPS = 14;
const FOUR_FROM = 6;        // four boxes from this level
const FIVE_FROM = 11;       // five boxes from this level
const DOUBLE_FROM = 14;     // two swaps at once, now and then, from this level
const DOUBLE_SHARE = 0.3;   // how often a move is a double one, when it can be
const DROP_MS = 1800;       // the dot drops in and the lids close
const GAP_MS = 150;         // the boxes rest a moment between two swaps
const RIGHT_MS = 1500;      // how long the answer shows after a right pick
const WRONG_MS = 3000;      // and after a wrong one
const COUNTDOWN_MS = 3000;  // the 3, 2, 1 before a run carries on

// The parts of the drop, in thousandths of a second from its start.
const HOVER_TILL = 600;     // the dot hangs over the box
const FALL_TILL = 900;      // the dot is just above the box
const INSIDE_TILL = 1400;   // the dot sits in the open box; after this the lids are on

// How a box moves during one swap. The time is split three ways: it lifts
// up (or sinks down) out of the row, slides across, then settles into its
// new place. LANE is how many rows it moves up or down: the height of a
// box, so a box in a lane never touches a box standing in the row.
const LIFT_SHARE = 0.2;
const LANE = 3;
const BOX_W = 7, BOX_H = 3;

const boxesAt = (level) => (level >= FIVE_FROM ? 5 : level >= FOUR_FROM ? 4 : 3);
// 3 swaps at level 1, one more each level, up to 14.
const swapsAt = (level) => Math.min(MOST_SWAPS, 2 + Math.max(1, level));
// How long one swap takes: 0.9 seconds at first, a little less each level.
const moveMs = (level) => Math.max(340, 900 - 40 * (Math.max(1, level) - 1));

// Where the boxes stand: the column of the left edge of each place.
const pitchOf = (n) => (n >= 5 ? 10 : n === 4 ? 12 : 14);
const leftOf = (n) => Math.floor((50 - ((n - 1) * pitchOf(n) + BOX_W)) / 2);
const placeCol = (n, place) => leftOf(n) + place * pitchOf(n);

// Every pair of places that can swap, as [left place, right place].
function allPairs(n) {
  const pairs = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) pairs.push([a, b]);
  return pairs;
}
// Two swaps can happen at once only if their boxes never bump into each
// other. Boxes moving right all use the top lane and boxes moving left all
// use the bottom lane, so two boxes share a lane. That is safe when the two
// swaps are side by side (0-1 with 2-3), or when they cross over the same
// distance (0-2 with 1-3), because then the two boxes in a lane keep the
// same distance apart all the way.
function canGoTogether(p, q) {
  const [first, second] = p[0] < q[0] ? [p, q] : [q, p];
  if (first[0] === second[0] || first[1] === second[1] || first[1] === second[0] || first[0] === second[1]) return false;
  if (first[1] < second[0]) return true;                                          // side by side
  return second[1] > first[1] && first[1] - first[0] === second[1] - second[0];   // crossing, same length
}
// Every double move there is for n boxes.
function allDoubles(n) {
  const pairs = allPairs(n), doubles = [];
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) if (canGoTogether(pairs[i], pairs[j])) doubles.push([pairs[i], pairs[j]]);
  }
  return doubles;
}

// The moves for one round. A move is a list of one or two pairs of places
// that swap at the same time. A double move counts as two swaps.
function makeMoves(level, rng) {
  const n = boxesAt(level), pairs = allPairs(n), doubles = allDoubles(n);
  const moves = [];
  let left = swapsAt(level);
  while (left > 0) {
    if (level >= DOUBLE_FROM && doubles.length && left >= 2 && rng.next() < DOUBLE_SHARE) {
      moves.push(rng.pick(doubles).map((pair) => pair.slice()));
      left -= 2;
    } else {
      moves.push([rng.pick(pairs).slice()]);
      left -= 1;
    }
  }
  return moves;
}
const swapsIn = (moves) => moves.reduce((sum, move) => sum + move.length, 0);

// "order" says which box stands in each place: order[place] = box. Boxes
// are numbered from 0 and never change; only their places do.
function applyMove(order, move) {
  const out = order.slice();
  move.forEach(([a, b]) => { out[a] = order[b]; out[b] = order[a]; });
  return out;
}
// The order after the first "count" moves, starting from boxes 0, 1, 2...
function orderAfter(n, moves, count) {
  let order = [];
  for (let i = 0; i < n; i++) order.push(i);
  for (let i = 0; i < count && i < moves.length; i++) order = applyMove(order, moves[i]);
  return order;
}

// A smooth start and a smooth stop for the slide.
const ease = (s) => (s < 0.5 ? 2 * s * s : 1 - 2 * (1 - s) * (1 - s));

// Where every box is drawn: a list, by box number, of { col, lift }. "col"
// is the column of the box's left edge; "lift" is how many rows it is above
// (less than 0) or below (more than 0) the row. "move" is the move under
// way (or null) and "t" how far through it is, from 0 to 1.
function spots(n, order, move, t) {
  const out = [];
  order.forEach((box, place) => { out[box] = { col: placeCol(n, place), lift: 0 }; });
  if (!move) return out;
  const p = Math.max(0, Math.min(1, t));
  move.forEach(([a, b]) => {
    // The box on the left goes right, over the top; the box on the right
    // goes left, underneath.
    [[order[a], a, b, -1], [order[b], b, a, 1]].forEach(([box, from, to, side]) => {
      const x0 = placeCol(n, from), x1 = placeCol(n, to);
      let col = x0, rows = LANE;
      if (p < LIFT_SHARE) rows = Math.round((LANE * p) / LIFT_SHARE);
      else if (p > 1 - LIFT_SHARE) { col = x1; rows = Math.round((LANE * (1 - p)) / LIFT_SHARE); }
      else col = Math.round(x0 + (x1 - x0) * ease((p - LIFT_SHARE) / (1 - 2 * LIFT_SHARE)));
      out[box] = { col, lift: side * rows };
    });
  });
  return out;
}

function newRun() {
  return {
    level: 1,
    misses: 0,
    cleared: 0,          // the highest level cleared in this run
    phase: "idle",       // idle, show, pick, right, wrong, over, waiting, countdown
    clock: 0,            // the game's own time, in thousandths of a second
    n: 3, ball: 0, moves: [], order: [], pace: 0, startedAt: 0, until: 0,
    picked: -1, lost: false,
  };
}

// Deal a new round for the run's level: the dot goes into a box, and the
// list of swaps is made. "order" is where the boxes end up.
function deal(run, rng) {
  run.n = boxesAt(run.level);
  run.ball = rng.int(run.n);
  run.moves = makeMoves(run.level, rng);
  run.order = orderAfter(run.n, run.moves, run.moves.length);
  run.pace = moveMs(run.level);
  run.picked = -1;
  run.lost = false;
  run.phase = "show";
  run.startedAt = run.clock;
  run.until = run.clock + DROP_MS + run.moves.length * (run.pace + GAP_MS);
}

// What is happening at this moment of the showing:
//   { stage: "drop", ms }               the dot is going in
//   { stage: "move", index, t }         move "index" is under way
//   { stage: "rest", done }             "done" moves are over; a short rest
function timeline(run) {
  const since = run.clock - run.startedAt;
  if (since < DROP_MS) return { stage: "drop", ms: Math.max(0, since) };
  const each = run.pace + GAP_MS, after = since - DROP_MS;
  const index = Math.floor(after / each), within = after - index * each;
  if (index >= run.moves.length) return { stage: "rest", done: run.moves.length };
  if (within >= run.pace) return { stage: "rest", done: index + 1 };
  return { stage: "move", index, t: within / run.pace };
}

// The place where the dot really is at the end.
const dotPlace = (run) => run.order.indexOf(run.ball);

// The player picks a place. Gives "right", "wrong" or "ignored".
function pick(run, place) {
  if (run.phase !== "pick" || !Number.isInteger(place) || place < 0 || place >= run.n) return "ignored";
  run.picked = place;
  if (run.order[place] === run.ball) {
    run.cleared = Math.max(run.cleared, run.level);
    run.level = Math.min(MOST_LEVEL, run.level + 1);
    run.phase = "right";
    run.until = run.clock + RIGHT_MS;
    return "right";
  }
  run.misses++;
  run.lost = run.misses >= MISSES;
  run.phase = "wrong";
  run.until = run.clock + WRONG_MS;
  return "wrong";
}

// Start the 3, 2, 1 before a run carries on.
function countDown(run) {
  run.phase = "countdown";
  run.until = run.clock + COUNTDOWN_MS;
}

// Let some time pass, and move on when a wait is over. Gives "stop" (the
// boxes have stopped: time to pick), "next", "retry", "over", "go" (the
// countdown ended) or null.
function advance(run, ms, rng) {
  run.clock += ms;
  if (["show", "right", "wrong", "countdown"].indexOf(run.phase) < 0 || run.clock < run.until) return null;
  if (run.phase === "show") { run.phase = "pick"; return "stop"; }
  if (run.phase === "right") { deal(run, rng); return "next"; }
  if (run.phase === "wrong") {
    if (run.lost) { run.phase = "over"; return "over"; }
    deal(run, rng);      // the same level again, with new swaps
    return "retry";
  }
  deal(run, rng);
  return "go";
}

// The game is being hidden or paused. A round is never frozen half way,
// and never shown twice: it is dropped, and a new round is dealt later, at
// no cost. Gives "over" if the run had just been lost, else the new phase.
function settle(run) {
  if (run.phase === "wrong" && run.lost) { run.phase = "over"; return "over"; }
  if (["show", "pick", "right", "wrong", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.n = boxesAt(run.level);
    run.moves = [];
    run.order = [];
    run.picked = -1;
  }
  return run.phase;
}

// What is worth keeping of a run, or null if there is no run to keep.
function runToSave(run) {
  if (run.phase !== "waiting") return null;
  return { level: run.level, misses: run.misses, cleared: run.cleared };
}
// A kept run, tidied and waiting to carry on. Null if it is no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object") return null;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!whole(saved.level, 1, MOST_LEVEL) || !whole(saved.misses, 0, MISSES - 1)) return null;
  const run = newRun();
  run.level = saved.level;
  run.misses = saved.misses;
  run.cleared = whole(saved.cleared, 0, saved.level) ? saved.cleared : 0;
  run.n = boxesAt(run.level);
  run.phase = "waiting";
  return run;
}

// A saved best, made safe: a whole number from 0 to the highest level.
function tidyBest(saved) {
  return typeof saved === "number" && Number.isFinite(saved) && saved >= 1 ? Math.min(MOST_LEVEL, Math.floor(saved)) : 0;
}

// What the message row says.
function say(run, extra) {
  const e = extra || {};
  const done = run.cleared === 1 ? "1 level" : run.cleared + " levels";
  if (run.phase === "idle") return "watch the dot go into a box, then follow it";
  if (run.phase === "show") return (e.stage === "drop" ? "the dot goes into box " + (run.ball + 1) : "follow the box with the dot");
  if (run.phase === "pick") return "which box has the dot? 1 to " + run.n + ", or click it";
  if (run.phase === "right") return "right: level " + run.cleared + " cleared" + (e.newBest ? ", a new best" : "");
  if (run.phase === "wrong") return "missed: the dot was in box " + (dotPlace(run) + 1) + ". " + (run.lost ? "the run is over" : run.misses + (run.misses === 1 ? " miss" : " misses") + " of " + MISSES);
  if (run.phase === "over") return "the run is over. you cleared " + done;
  if (run.phase === "countdown") return "carrying on at level " + run.level + " in " + Math.max(1, Math.ceil((run.until - run.clock) / 1000));
  return "level " + run.level + " is waiting";
}

export const rules = {
  MISSES, MOST_LEVEL, MOST_SWAPS, FOUR_FROM, FIVE_FROM, DOUBLE_FROM, DOUBLE_SHARE, DROP_MS, GAP_MS, RIGHT_MS, WRONG_MS, COUNTDOWN_MS,
  HOVER_TILL, FALL_TILL, INSIDE_TILL, LIFT_SHARE, LANE, BOX_W, BOX_H,
  boxesAt, swapsAt, moveMs, pitchOf, leftOf, placeCol, allPairs, canGoTogether, allDoubles, makeMoves, swapsIn,
  applyMove, orderAfter, ease, spots, newRun, deal, timeline, dotPlace, pick, countDown, advance, settle,
  runToSave, runFromSave, tidyBest, say,
};

// ------------------------------------------------------------ the screen
const ROWS = 17;
const ROW_STATUS = 0, ROW_FACTS = 1, ROW_METER = 2;
const ROW_BOX = 7;         // the top of a box standing in the row: rows 7 to 9
const ROW_TOP_LANE = ROW_BOX - LANE;   // rows 4 to 6, for boxes going over
const ROW_PLACES = 13;     // the number of each place, under the bottom lane
const ROW_SAYS = 15, ROW_BUTTONS = 16;
const WIDE = 50;
const DOT = "●";      // a round dot, one cell wide in Menlo
const DOT_COLOUR = "#ffd84d", GOOD = "#9be27a", BAD = "#ff9a4d";
const TICK_MS = 30;
const STALL_MS = 100;      // a slow moment counts as this much time at most

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = 0;

function freshView(now) {
  return {
    paused: false,     // true while you are away from the desktop
    lastTick: now,
    newBest: false,
    cursor: 1,         // the place the arrow keys are on
    held: {},          // keys that are down, so a held key counts once
  };
}

function begin() {
  run = newRun();
  view.newBest = false;
  deal(run, rng);
}

// A place was picked, by a key or a click.
function choose(place) {
  if (pick(run, place) !== "right") return;
  view.newBest = run.cleared > best;
  if (view.newBest) { best = run.cleared; save(SAVE_BEST, best); }
}

const waitingToStart = () => run.phase === "idle" || run.phase === "over";

function act(name) {
  if (!name || view.paused) return;
  if (name === "start") { if (waitingToStart()) begin(); }
  else if (name.indexOf("box:") === 0 && run.phase === "pick") choose(Number(name.slice(4)));
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  const ms = Math.max(0, Math.min(STALL_MS, now - view.lastTick));
  view.lastTick = now;
  const said = advance(run, ms, rng);
  if (said === "over") save(SAVE_RUN, null);
  if (said === "stop") view.cursor = Math.floor(run.n / 2);   // start in the middle
  draw();
}

// One box. "inside" is the 5 characters in its middle row; "open" leaves
// the lid off; "look" is how it is drawn (plain, dim or a colour).
function box(col, top, open, inside, look, insideLook) {
  screen.put(col, top, open ? "│     │" : "┌─────┐", look);
  screen.put(col, top + 1, "│", look);
  screen.put(col + 1, top + 1, inside, insideLook === undefined ? look : insideLook);
  screen.put(col + 6, top + 1, "│", look);
  screen.put(col, top + 2, "└─────┘", look);
}

function draw() {
  if (!screen) return;
  screen.clear();
  const dealt = run.moves.length > 0 && !view.paused;
  // Straight after a right answer the run is already on the next level,
  // but the boxes on screen belong to the level just cleared.
  const level = dealt && run.phase === "right" ? run.cleared : run.level;
  const n = dealt ? run.n : boxesAt(run.level);
  const swaps = dealt ? swapsIn(run.moves) : swapsAt(run.level);
  screen.line(ROW_STATUS, "SHUFFLED BOXES", best ? "best level " + best : "no best yet");
  screen.line(ROW_FACTS, "level " + level + ": " + n + " boxes, " + swaps + " swaps", "misses " + run.misses + " of " + MISSES, true);

  let meter = 0, stage = null;
  const picking = dealt && run.phase === "pick";
  const judged = dealt && (run.phase === "right" || run.phase === "wrong" || run.phase === "over");
  if (dealt && run.phase === "show") {
    const now = timeline(run);
    stage = now.stage;
    if (now.stage === "drop") {
      // The dot hangs over its box, drops in, and then the lids close.
      const col = placeCol(n, run.ball);
      const open = now.ms < INSIDE_TILL;
      for (let place = 0; place < n; place++) {
        const inside = open && place === run.ball && now.ms >= FALL_TILL;
        box(placeCol(n, place), ROW_BOX, open, inside ? "  " + DOT + "  " : "     ", false, inside ? DOT_COLOUR : false);
      }
      if (now.ms < HOVER_TILL) screen.put(col + 3, ROW_BOX - 2, DOT, DOT_COLOUR);
      else if (now.ms < FALL_TILL) screen.put(col + 3, ROW_BOX - 1, DOT, DOT_COLOUR);
    } else {
      // The boxes, closed, where the swaps have put them. Boxes that stand
      // still are drawn first, then the ones moving over and under them.
      const moving = now.stage === "move";
      const order = orderAfter(n, run.moves, moving ? now.index : now.done);
      const at = spots(n, order, moving ? run.moves[now.index] : null, moving ? now.t : 0);
      const still = at.map((s, b) => b).filter((b) => at[b].lift === 0);
      const lifted = at.map((s, b) => b).filter((b) => at[b].lift !== 0);
      still.concat(lifted).forEach((b) => box(at[b].col, ROW_BOX + at[b].lift, false, "     ", false));
      meter = ((moving ? now.index + now.t : now.done) / run.moves.length) * 100;
    }
  } else if (picking || judged) {
    const right = run.phase === "right";
    for (let place = 0; place < n; place++) {
      const col = placeCol(n, place);
      if (picking) {
        box(col, ROW_BOX, false, "     ", place !== view.cursor);
      } else if (run.order[place] === run.ball) {
        box(col, ROW_BOX, true, "  " + DOT + "  ", right ? GOOD : false, right ? GOOD : DOT_COLOUR);
      } else if (place === run.picked) {
        box(col, ROW_BOX, true, "empty", BAD);
      } else {
        box(col, ROW_BOX, false, "     ", true);
      }
    }
  } else {
    // No round in play: the boxes stand closed and faint.
    for (let place = 0; place < n; place++) box(placeCol(n, place), ROW_BOX, false, "     ", true);
  }
  screen.meter(ROW_METER, meter);

  // The number of each place, and the cursor or the place you picked.
  for (let place = 0; place < n; place++) {
    const col = placeCol(n, place) + 2;
    const marked = (picking && view.cursor === place) || (judged && run.picked === place);
    screen.put(col, ROW_PLACES, marked ? "[" + (place + 1) + "]" : " " + (place + 1) + " ", !(picking || judged) || (!marked && !picking));
    if (picking) screen.area("box:" + place, placeCol(n, place), ROW_TOP_LANE, BOX_W, ROW_PLACES - ROW_TOP_LANE + 1);
  }

  if (view.paused) {
    screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
  } else {
    const text = say(run, { newBest: view.newBest, stage });
    screen.put(Math.floor((WIDE - text.length) / 2), ROW_SAYS, text, run.phase === "idle" || run.phase === "waiting");
  }
  if (!view.paused && waitingToStart()) {
    screen.button("start", 0, ROW_BUTTONS, run.phase === "over" ? "[again]" : "[start]");
    screen.line(ROW_BUTTONS, "", "space or enter", true);
  } else if (picking) {
    screen.line(ROW_BUTTONS, "", "left and right, then space: pick", true);
  }
  screen.flush();
}

// Make a run that was in progress wait, and keep it. Used when the game is
// closed and when it is paused.
function putAway() {
  settle(run);
  save(SAVE_RUN, runToSave(run));
}

export const shuffledBoxes = {
  id: "shuffled-boxes",
  title: "Shuffled Boxes",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    best = tidyBest(load(SAVE_BEST, 0));
    // A run that was put away comes back with a 3, 2, 1 countdown and then
    // a new round at the same level.
    run = runFromSave(load(SAVE_RUN, null)) || newRun();
    if (run.phase === "waiting") countDown(run);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { act(name); draw(); });
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (screen) { putAway(); screen.destroy(); screen = null; }
  },

  // You left the desktop. The round is dropped, so the pause can never be
  // used to catch up with the boxes.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    view.held = {};
    draw();
  },

  // You are back: a run counts down 3, 2, 1 and deals a new round.
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    view.lastTick = Date.now();
    if (run.phase === "waiting") countDown(run);
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  // Once the boxes stop: left and right move the cursor, Space or Enter
  // picks the box above it, and a digit picks that box at once. Space or
  // Enter also starts a run.
  key(name) {
    if (!screen || view.paused || view.held[name]) return;
    view.held[name] = true;
    if (waitingToStart()) {
      if (name === "space" || name === "enter") act("start");
    } else if (run.phase === "pick") {
      if (name === "left") view.cursor = Math.max(0, view.cursor - 1);
      else if (name === "right") view.cursor = Math.min(run.n - 1, view.cursor + 1);
      else if (name === "space" || name === "enter") choose(view.cursor);
      else if (/^[1-9]$/.test(name)) choose(Number(name) - 1);
    }
    draw();
  },
  keyUp(name) { if (view) delete view.held[name]; },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer, best }),
};
