// Two Back: a memory game for keeping things in mind.
//
// Letters appear one at a time at a steady pace. Press Space when a letter
// is the same as the one two steps before it. A round is 25 letters, and 8
// of them match. Do well (90 percent or more) and three back is offered:
// then a letter must be matched with the one three steps before, and so on
// up to five back. Do badly (under 80 percent) and the game drops back a
// level.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "twoBackBest_v1";   // best level, best score at each level, and the level to play next
const SAVE_RUN = "twoBackRun_v1";     // a round that was cut off, to be started again

// ------------------------------------------------------------------ rules

// The letters used. They were chosen to look clearly different, both as
// plain letters and in the large shapes drawn further down.
const LETTERS = "EHKLPSTZ".split("");
const LENGTH = 25;          // letters in a round
const MATCHES = 8;          // how many of them match
const FIRST = 2;            // two back is the first level
const TOP = 5;              // five back is the last
const LEAD_MS = 1500;       // a short wait before the first letter
const STEP_MS = 2500;       // a new letter every two and a half seconds
const ON_MS = 2000;         // each letter is shown for two seconds of that
const UP_AT = 90;           // a round at 90 percent or more opens the next level
const DOWN_BELOW = 80;      // a round under 80 percent drops back a level
const COUNTDOWN_MS = 3000;  // the 3, 2, 1 before a round starts again

// The letters for one round at a level (2 to 5). Exactly MATCHES of them
// are the same as the letter "level" steps before. Every other letter is
// chosen so that it is not, so there are no matches by accident.
function makeLetters(level, rng) {
  const places = [];
  for (let i = level; i < LENGTH; i++) places.push(i);
  const matchAt = {};
  rng.shuffle(places).slice(0, MATCHES).forEach((i) => { matchAt[i] = true; });
  const letters = [];
  for (let i = 0; i < LENGTH; i++) {
    if (matchAt[i]) letters.push(letters[i - level]);
    else letters.push(rng.pick(LETTERS.filter((l) => i < level || l !== letters[i - level])));
  }
  return letters;
}

// The places in a round whose letter matches the one "level" steps back.
function matchesIn(letters, level) {
  const out = [];
  for (let i = level; i < letters.length; i++) if (letters[i] === letters[i - level]) out.push(i);
  return out;
}

// How long a whole round takes.
const roundMs = () => LEAD_MS + LENGTH * STEP_MS;

// Which letter's turn it is this long after the round began: its place
// (0 to 24), -1 before the first, or LENGTH once the round is over. A
// letter's turn lasts until the next letter comes, so Space can be
// pressed while it is up or in the blank moment after it.
function stepAt(elapsed) {
  if (elapsed < LEAD_MS) return -1;
  return Math.min(LENGTH, Math.floor((elapsed - LEAD_MS) / STEP_MS));
}

// Which letter is on screen this long after the round began, or -1 when
// none is (before the first, in the gap after each one, after the last).
function shownAt(elapsed) {
  const i = stepAt(elapsed);
  if (i < 0 || i >= LENGTH) return -1;
  return elapsed - LEAD_MS - i * STEP_MS < ON_MS ? i : -1;
}

function newRun(level) {
  return {
    level: tidyLevel(level),  // how many steps back to match
    phase: "idle",            // idle, play, done, waiting, countdown
    letters: [],              // the round's letters
    pressed: [],              // true where Space was pressed for that letter
    closed: 0,                // letters whose turn is over and has been judged
    since: 0, until: 0,
    feedback: null,           // the last thing to say about a letter: { index, kind }
    result: null,             // the score of a round that is done
    verdict: null,            // "up", "top", "stay" or "down"
  };
}

const tidyLevel = (v) => (Number.isInteger(v) && v >= FIRST && v <= TOP ? v : FIRST);

// Put up a new round at the run's level.
function deal(run, now, rng) {
  run.letters = makeLetters(run.level, rng);
  run.pressed = new Array(LENGTH).fill(false);
  run.closed = 0;
  run.feedback = null;
  run.result = null;
  run.verdict = null;
  run.phase = "play";
  run.since = now;
}

// Start a round at a level.
function begin(run, level, now, rng) {
  run.level = tidyLevel(level);
  deal(run, now, rng);
}

// Space was pressed. Gives "hit" (it was a match), "false" (it was not:
// a false alarm) or "ignored" (no round, too early, or pressed already
// for this letter).
function press(run, now) {
  if (run.phase !== "play") return "ignored";
  const i = stepAt(now - run.since);
  if (i < run.level || i >= LENGTH || run.pressed[i]) return "ignored";
  run.pressed[i] = true;
  const kind = run.letters[i] === run.letters[i - run.level] ? "hit" : "false";
  run.feedback = { index: i, kind };
  return kind;
}

// The score of a round: hits, misses and false alarms, and the share of
// letters judged rightly. Only letters from the "level + 1"th on can be
// judged, since the first ones have nothing to match.
function score(letters, pressed, level) {
  let hits = 0, misses = 0, falseAlarms = 0;
  for (let i = level; i < letters.length; i++) {
    const match = letters[i] === letters[i - level];
    if (match && pressed[i]) hits++;
    else if (match) misses++;
    else if (pressed[i]) falseAlarms++;
  }
  const judged = letters.length - level, right = judged - misses - falseAlarms;
  return { hits, misses, falseAlarms, matches: hits + misses, judged, right, percent: Math.floor((100 * right) / judged) };
}

// What a score means for the level: "up" (the next level is offered),
// "top" (as good, at the last level), "down" (drop back a level) or
// "stay".
function verdict(level, percent) {
  if (percent >= UP_AT) return level < TOP ? "up" : "top";
  if (percent < DOWN_BELOW && level > FIRST) return "down";
  return "stay";
}

// Move on as time passes. Each letter whose turn is over is judged: a
// match that was not pressed is a miss. Gives "go" (a countdown ended),
// "miss", "done" (the round is over), or null.
function advance(run, now, rng) {
  if (run.phase === "countdown") {
    if (now < run.until) return null;
    deal(run, now, rng);
    return "go";
  }
  if (run.phase !== "play") return null;
  const step = stepAt(now - run.since);
  let missed = false;
  while (run.closed < step) {
    const i = run.closed;
    if (i >= run.level && run.letters[i] === run.letters[i - run.level] && !run.pressed[i]) {
      run.feedback = { index: i, kind: "miss" };
      missed = true;
    }
    run.closed++;
  }
  if (run.closed >= LENGTH) {
    run.result = score(run.letters, run.pressed, run.level);
    run.verdict = verdict(run.level, run.result.percent);
    run.phase = "done";
    return "done";
  }
  return missed ? "miss" : null;
}

// The level to play after a round that is done.
const nextLevel = (run) => (run.verdict === "down" ? run.level - 1 : run.level);

// The game is being paused or closed. A round that was going is thrown
// away: its letters are never shown again and nothing of it is scored.
// A new round at the same level comes later. Gives the new phase.
function settle(run) {
  if (["play", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.letters = [];
    run.pressed = [];
    run.closed = 0;
    run.feedback = null;
  }
  return run.phase;
}

// Carry on after a pause: count down, then deal a new round.
function carryOn(run, now) {
  if (run.phase !== "waiting") return false;
  run.phase = "countdown";
  run.until = now + COUNTDOWN_MS;
  return true;
}

// What is worth keeping of a round that was cut off: only its level.
function runToSave(run) {
  return run.phase === "waiting" ? { level: run.level } : null;
}
// A kept round, checked, waiting to start again. Null if it is no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object" || !Number.isInteger(saved.level) || saved.level < FIRST || saved.level > TOP) return null;
  const run = newRun(saved.level);
  run.phase = "waiting";
  return run;
}

// ---- records

// best: the highest level played to the end (0 for none yet).
// at: the level to play next.
// scores: the best percent at each level, or null if not played.
function blankRecords() {
  return { best: 0, at: FIRST, scores: { 2: null, 3: null, 4: null, 5: null } };
}
function tidyRecords(saved) {
  const rec = blankRecords();
  if (!saved || typeof saved !== "object") return rec;
  const pct = (v) => (Number.isInteger(v) && v >= 0 && v <= 100 ? v : null);
  if (saved.scores && typeof saved.scores === "object" && !Array.isArray(saved.scores)) for (let lv = FIRST; lv <= TOP; lv++) rec.scores[lv] = pct(saved.scores[lv]);
  for (let lv = FIRST; lv <= TOP; lv++) if (rec.scores[lv] !== null) rec.best = lv;
  // The best level is worked out from the scores, so a damaged one cannot
  // claim a level never played.
  rec.at = tidyLevel(saved.at);
  return rec;
}
// A round was played to the end.
function noteRound(rec, level, percent) {
  rec.best = Math.max(rec.best, level);
  rec.scores[level] = rec.scores[level] === null ? percent : Math.max(rec.scores[level], percent);
}

const NAMES = { 1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six" };
const named = (n) => NAMES[n] || String(n);

// The one line that says what is going on.
function say(run, now) {
  const n = run.level;
  if (run.phase === "idle") return "space when a letter matches the one " + n + " back";
  if (run.phase === "countdown") return "a new round of " + n + " back in " + Math.max(1, Math.ceil((run.until - now) / 1000));
  if (run.phase === "waiting") return "a new round of " + n + " back is waiting";
  if (run.phase === "play") {
    const i = stepAt(now - run.since);
    if (i < 0) return "get ready: " + LENGTH + " letters, " + n + " back";
    if (i < n) return "remember it: nothing to match yet";
    return "the same as " + n + " back? press space";
  }
  if (run.phase === "done") {
    const p = run.result.percent + "%. ";
    if (run.verdict === "up") return p + "well done: " + named(n + 1) + " back is open";
    if (run.verdict === "top") return p + "well done, at the top level";
    if (run.verdict === "down") return p + "dropping back to " + named(n - 1) + " back";
    return p + (run.result.percent >= DOWN_BELOW ? "close. " : "") + "try " + named(n) + " back again";
  }
  return "";
}

// The words under the letter, after Space or a missed match.
function feedbackText(kind) {
  if (kind === "hit") return "yes, a match";
  if (kind === "false") return "no, not a match";
  if (kind === "miss") return "missed: the last one matched";
  return "";
}

export const rules = {
  LETTERS, LENGTH, MATCHES, FIRST, TOP, LEAD_MS, STEP_MS, ON_MS, UP_AT, DOWN_BELOW, COUNTDOWN_MS,
  makeLetters, matchesIn, roundMs, stepAt, shownAt, newRun, tidyLevel, deal, begin, press, score, verdict,
  advance, nextLevel, settle, carryOn, runToSave, runFromSave, blankRecords, tidyRecords, noteRound, say, feedbackText,
};

// ------------------------------------------------------------ the screen

// The letters as they are shown: five rows of five cells each.
const BIG = {
  E: ["█████", "█    ", "████ ", "█    ", "█████"],
  H: ["█   █", "█   █", "█████", "█   █", "█   █"],
  K: ["█   █", "█  █ ", "███  ", "█  █ ", "█   █"],
  L: ["█    ", "█    ", "█    ", "█    ", "█████"],
  P: ["████ ", "█   █", "████ ", "█    ", "█    "],
  S: [" ████", "█    ", " ███ ", "    █", "████ "],
  T: ["█████", "  █  ", "  █  ", "  █  ", "  █  "],
  Z: ["█████", "   █ ", "  █  ", " █   ", "█████"],
};

const ROWS = 14;
const ROW_COUNT = 1, ROW_METER = 2;
const ROW_STAGE = 4;               // rows 4 to 8: the big letter, or the score
const ROW_FEEDBACK = 9, ROW_SAYS = 10, ROW_BUTTONS = 12, ROW_RECORDS = 13;
const GREEN = "#9be27a", RED = "#ff6470";
const TICK_MS = 50;

let screen = null, timer = null, rng = null;
let run = null, view = null, records = null;

function freshView() {
  // "focus" is which button Space presses at the end of a round: 0 for
  // the first, 1 for the second.
  return { paused: false, held: {}, focus: 0 };
}

// The buttons under a round that is done (or before the first), as
// [name, text]. "next" goes up a level; "again" plays the level shown.
function buttons() {
  if (run.phase === "idle") return [["again", "[start: " + run.level + " back]"]];
  if (run.phase !== "done") return [];
  const after = nextLevel(run);
  const again = ["again", (after === run.level ? "[again: " : "[start: ") + after + " back]"];
  return run.verdict === "up" ? [["next", "[next: " + (run.level + 1) + " back]"], again] : [again];
}

function startRound(level, now) {
  records.at = level;
  save(SAVE_BEST, records);
  view.focus = 0;
  begin(run, level, now, rng);
}

// A named thing was clicked, or its key was pressed.
function act(name, now) {
  if (view.paused || !name) return;
  if (name === "match") press(run, now);
  else if (name === "next" && run.phase === "done" && run.verdict === "up") startRound(run.level + 1, now);
  else if (name === "again" && (run.phase === "done" || run.phase === "idle")) startRound(run.phase === "done" ? nextLevel(run) : run.level, now);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (advance(run, now, rng) === "done") {
    noteRound(records, run.level, run.result.percent);
    records.at = nextLevel(run);
    save(SAVE_BEST, records);
    save(SAVE_RUN, null);
  }
  draw(now);
}

const centre = (text) => Math.floor((50 - text.length) / 2);

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "TWO BACK", "level " + run.level + " back   best " + (records.best ? records.best + " back" : "none"));

  const playing = run.phase === "play" && !view.paused;
  const step = playing ? stepAt(now - run.since) : -1;
  if (playing) {
    // Count only what is known so far: a miss is only a miss once that
    // letter's turn is over.
    let hits = 0, misses = 0, falseAlarms = 0;
    for (let i = run.level; i < LENGTH; i++) {
      const match = run.letters[i] === run.letters[i - run.level];
      if (run.pressed[i] && match) hits++;
      else if (run.pressed[i]) falseAlarms++;
      else if (match && i < run.closed) misses++;
    }
    screen.line(ROW_COUNT, step < 0 ? "letter -- of " + LENGTH : "letter " + (Math.min(step, LENGTH - 1) + 1) + " of " + LENGTH, "hits " + hits + "  misses " + misses + "  false alarms " + falseAlarms, true);
    screen.meter(ROW_METER, (100 * run.closed) / LENGTH);
  } else {
    screen.put(0, ROW_COUNT, LENGTH + " letters a round, " + MATCHES + " of them match", true);
    screen.meter(ROW_METER, 0);
  }

  // The stage: the letter while playing, the score once a round is done.
  if (playing) {
    const i = shownAt(now - run.since);
    if (i >= 0) BIG[run.letters[i]].forEach((text, r) => screen.put(22, ROW_STAGE + r, text));
    const fb = run.feedback;
    if (fb && step < LENGTH && (fb.kind === "miss" ? fb.index === step - 1 : fb.index === step)) {
      const words = feedbackText(fb.kind);
      screen.put(centre(words), ROW_FEEDBACK, words, fb.kind === "hit" ? GREEN : RED);
    }
  } else if (run.phase === "done" && !view.paused) {
    const r = run.result;
    const lines = [
      "hits " + r.hits + " of " + r.matches,
      "misses " + r.misses + "   false alarms " + r.falseAlarms,
      r.right + " of " + r.judged + " right: " + r.percent + "%",
    ];
    lines.forEach((text, k) => screen.put(centre(text), ROW_STAGE + k, text));
  }

  if (view.paused) {
    screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
    if (run.phase === "waiting") screen.put(centre("the round was put away. a new one will come"), ROW_BUTTONS, "the round was put away. a new one will come", true);
  } else {
    const says = say(run, now);
    const look = run.phase === "done" ? (run.verdict === "up" || run.verdict === "top" ? GREEN : run.verdict === "down" ? RED : false) : run.phase !== "play";
    screen.put(centre(says), ROW_SAYS, says, look);
    if (run.phase === "play") {
      screen.button("match", 21, ROW_BUTTONS, "[match]", step < run.level || step >= LENGTH);
    } else {
      const list = buttons();
      const texts = list.map((b) => b[1]);
      let col = centre(texts.join("   "));
      list.forEach((b, k) => {
        if (list.length > 1 && view.focus === k) screen.put(col - 1, ROW_BUTTONS, ">");
        screen.button(b[0], col, ROW_BUTTONS, b[1], list.length > 1 && view.focus !== k);
        col += b[1].length + 3;
      });
    }
  }

  // The best score at each level, along the bottom.
  const best = [];
  for (let lv = FIRST; lv <= TOP; lv++) best.push(lv + ":" + (records.scores[lv] === null ? "--" : records.scores[lv] + "%"));
  screen.put(0, ROW_RECORDS, "best per level   " + best.join("  "), true);
  screen.flush();
}

// Throw away a round that was going, and keep its level. Used when the
// game is closed and when it is paused.
function putAway() {
  settle(run);
  save(SAVE_RUN, runToSave(run));
}

export const twoBack = {
  id: "two-back",
  title: "Two Back",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView();
    records = tidyRecords(load(SAVE_BEST, null));
    // A round that was cut off is started again, fresh, after a 3, 2, 1.
    const kept = runFromSave(load(SAVE_RUN, null));
    if (kept) { run = kept; carryOn(run, now); }
    else run = newRun(records.at);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const t = Date.now(); act(name, t); draw(t); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (run && screen) putAway();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The round is thrown away, so no letter waits on
  // screen and nothing half-played is scored.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    view.held = {};
    draw(Date.now());
  },

  // You are back: a round that was cut off counts down 3, 2, 1 and starts
  // again with new letters.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    carryOn(run, now);
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // Space says "match" during a round. Between rounds, Space or Enter
  // presses the button marked with ">", and left and right choose it.
  // A key that is held down counts once.
  key(name) {
    if (!screen || view.paused) return;
    if (view.held[name]) return;
    view.held[name] = true;
    const now = Date.now();
    if (run.phase === "play") {
      if (name === "space") act("match", now);
    } else if (run.phase === "idle" || run.phase === "done") {
      const list = buttons();
      if (name === "left") view.focus = 0;
      else if (name === "right") view.focus = list.length - 1;
      else if ((name === "space" || name === "enter") && list.length) act(list[Math.min(view.focus, list.length - 1)][0], now);
    }
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  // Used by the tests to look inside.
  peek: () => ({ run, view, records, screen, tick, timer }),
};
