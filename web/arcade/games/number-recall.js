// Number Recall: a memory game.
//
// Numbers appear on a grid, then hide. Pick their places in order: 1, then
// 2, then 3. Each level adds one more number. Three wrong picks end the run.
//
// The grid is laid out like the month in the CALENDAR panel it hides
// behind: a weekday header, then 5 rows of 7 places.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, seeded, dayStamp } from "../random.js";

const SAVE_BEST = "numberRecallBest_v1";        // best timed level; the old game's name
const SAVE_CHIMP = "numberRecallChimpBest_v1";  // best chimp level
const SAVE_DAILY = "numberRecallDaily_v1";      // today's puzzle: { day, best }
const SAVE_LAST = "numberRecallLast_v1";        // levels cleared in the last 10 games
const SAVE_RUN = "numberRecallRun_v1";          // a run that was hidden part-way
const SAVE_MODE = "numberRecallMode_v1";        // the mode last chosen

// ------------------------------------------------------------------ rules

const COLS = 7, ROWS_OF_PLACES = 5;
const PLACES = COLS * ROWS_OF_PLACES; // 35
const LIVES = 3;
const MODES = ["timed", "chimp", "daily"];
const CLEARED_MS = 900;    // how long "level cleared" shows
const WRONG_MS = 1800;     // how long the numbers are shown after a wrong pick
const COUNTDOWN_MS = 3000; // the 3, 2, 1 before a run carries on

// Level 1 shows 3 numbers; each level adds one, up to every place.
const numbersAt = (level) => Math.min(level + 2, PLACES);

// How long the numbers stay up in timed mode, in thousandths of a second.
// Level 1 is the same as in the old game (about 2 seconds for 3 numbers).
// After that there is a little less time for each number on every level.
function showMs(level) {
  const each = Math.max(240, 380 - 10 * (level - 1));
  return 900 + numbersAt(level) * each;
}

// Where the numbers go. places[0] is where 1 is, places[1] where 2 is, and
// so on. Today's puzzle takes its places from the date, so they are the
// same all day. The other modes are different every time.
function placesFor(mode, level, day, rng) {
  const all = [];
  for (let i = 0; i < PLACES; i++) all.push(i);
  const source = mode === "daily" ? seeded("number-recall:" + day + ":" + level) : rng;
  return source.shuffle(all).slice(0, numbersAt(level));
}

function newRun(mode) {
  return {
    mode: MODES.indexOf(mode) >= 0 ? mode : "timed",
    level: 1, lives: LIVES, cleared: 0,
    phase: "idle",   // idle, show, pick, cleared, wrong, over, waiting, countdown
    places: [], next: 1, until: 0, shownFor: 0, wrong: null,
  };
}

// Put up the numbers for the run's level.
function deal(run, now, day, rng) {
  run.places = placesFor(run.mode, run.level, day, rng);
  run.next = 1;
  run.wrong = null;
  run.phase = "show";
  run.shownFor = showMs(run.level);
  run.until = now + run.shownFor; // chimp mode does not use this
}

// The player picks a place. Gives "ok", "cleared", "wrong" or "ignored".
function pick(run, place, now) {
  const number = run.places.indexOf(place) + 1; // 0 means no number is there
  if (run.phase === "show") {
    // In chimp mode the numbers stay up until 1 is picked. Any other pick
    // made while the numbers are showing is ignored, in every mode.
    if (run.mode !== "chimp" || number !== 1) return "ignored";
    run.phase = "pick";
    run.next = 2;
    return "ok";
  }
  if (run.phase !== "pick" || number === 0 || number < run.next) return "ignored";
  if (number === run.next) {
    run.next++;
    if (run.next <= run.places.length) return "ok";
    run.cleared = run.level;
    run.phase = "cleared";
    run.until = now + CLEARED_MS;
    return "cleared";
  }
  run.lives--;
  run.wrong = { picked: number, needed: run.next };
  run.phase = "wrong";
  run.until = now + WRONG_MS;
  return "wrong";
}

// Move on when a wait is over. Gives "hide", "next", "retry", "over",
// "go" (the countdown ended) or null if nothing changed.
function advance(run, now, day, rng) {
  if (now < run.until) return null;
  if (run.phase === "show" && run.mode !== "chimp") { run.phase = "pick"; run.next = 1; return "hide"; }
  if (run.phase === "cleared") { run.level++; deal(run, now, day, rng); return "next"; }
  if (run.phase === "wrong") {
    if (run.lives <= 0) { run.phase = "over"; return "over"; }
    deal(run, now, day, rng); // the same level again, with new places
    return "retry";
  }
  if (run.phase === "countdown") { deal(run, now, day, rng); return "go"; }
  return null;
}

// The game is being hidden or paused. A round is never left frozen with
// its numbers showing, because that would give extra time to look. The
// round is dropped instead and the same level is dealt again later, at no
// cost. Gives "over" if the run had just been lost, else the new phase.
function settle(run) {
  if (run.phase === "cleared") run.level++;
  if (run.phase === "wrong" && run.lives <= 0) { run.phase = "over"; return "over"; }
  if (["show", "pick", "cleared", "wrong", "countdown", "waiting"].indexOf(run.phase) >= 0) {
    run.phase = "waiting";
    run.places = [];
    run.wrong = null;
  }
  return run.phase;
}

// What is worth keeping of a run, or null if there is no run to keep.
function runToSave(run) {
  if (run.phase !== "waiting") return null;
  return { mode: run.mode, level: run.level, lives: run.lives, cleared: run.cleared };
}
// A kept run, tidied, ready to count down and carry on. Null if no good.
function runFromSave(saved) {
  if (!saved || typeof saved !== "object" || MODES.indexOf(saved.mode) < 0) return null;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!whole(saved.level, 1, PLACES - 2) || !whole(saved.lives, 1, LIVES)) return null;
  const run = newRun(saved.mode);
  run.level = saved.level;
  run.lives = saved.lives;
  run.cleared = whole(saved.cleared, 0, saved.level) ? saved.cleared : saved.level - 1;
  run.phase = "waiting";
  return run;
}

// ---- records

function blankStats() {
  return { timed: 0, chimp: 0, daily: { day: "", best: 0 }, last: [] };
}
function tidyStats(timed, chimp, daily, last) {
  const whole = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(PLACES, Math.floor(Number(v))) : 0);
  const stats = blankStats();
  stats.timed = whole(timed);
  stats.chimp = whole(chimp);
  if (daily && typeof daily === "object" && typeof daily.day === "string") stats.daily = { day: daily.day, best: whole(daily.best) };
  if (Array.isArray(last)) stats.last = last.map(whole).slice(-10);
  return stats;
}
// A level was cleared: raise the best for that mode if it beats it.
function noteCleared(stats, mode, level, day) {
  if (mode === "daily") {
    if (stats.daily.day !== day) stats.daily = { day, best: 0 };
    stats.daily.best = Math.max(stats.daily.best, level);
  } else {
    stats[mode] = Math.max(stats[mode], level);
  }
}
// A run ended. Timed and chimp runs go on the list of the last 10 games.
function noteGame(stats, mode, cleared) {
  if (mode === "daily") return;
  stats.last.push(cleared);
  if (stats.last.length > 10) stats.last = stats.last.slice(-10);
}
// Today's best, which starts again each day.
const dailyBest = (stats, day) => (stats.daily.day === day ? stats.daily.best : 0);
function average(last) {
  if (!last.length) return null;
  return last.reduce((a, b) => a + b, 0) / last.length;
}

export const rules = {
  COLS, ROWS_OF_PLACES, PLACES, LIVES, MODES, CLEARED_MS, WRONG_MS, COUNTDOWN_MS,
  numbersAt, showMs, placesFor, newRun, deal, pick, advance, settle, runToSave, runFromSave,
  blankStats, tidyStats, noteCleared, noteGame, dailyBest, average,
};

// ------------------------------------------------------------ the screen

// Which row of the grid each thing is on.
const ROW_LEVEL = 0, ROW_LIVES = 1, ROW_BEST = 2, ROW_AVERAGE = 3, ROW_MODE = 4, ROW_METER = 5;
const ROW_HEADER = 7;          // Su Mo Tu ... like the calendar
const ROW_PLACES = 8;          // five rows of places: 8 to 12
const ROW_MESSAGE = 14;
const ROW_BUTTONS = 16;
const ROWS = 17;
const CELL_W = 7;              // each place is 7 characters wide, as in the calendar
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const TICK_MS = 100;

let screen = null;
let timer = null;
let rng = null;
let run = null;
let stats = null;
let view = null;

const today = () => dayStamp(new Date(Date.now()));

function freshView() {
  return {
    at: 17,              // the place the arrow keys are on (the middle one)
    showMarker: false,   // the marker appears once an arrow key is used
    focus: 0,            // 0 = the grid, 1 to 4 = start, timed, chimp, daily
    paused: false,       // true while you are away from the desktop
  };
}

function saveStats() {
  save(SAVE_BEST, stats.timed);
  save(SAVE_CHIMP, stats.chimp);
  save(SAVE_DAILY, stats.daily);
  save(SAVE_LAST, stats.last);
}

function begin(mode, now) {
  run = newRun(mode);
  save(SAVE_MODE, run.mode);
  deal(run, now, today(), rng);
}

function finish() {
  noteGame(stats, run.mode, run.cleared);
  saveStats();
  save(SAVE_RUN, null);
}

function choose(place, now) {
  const result = pick(run, place, now);
  if (result === "cleared") {
    noteCleared(stats, run.mode, run.level, today());
    saveStats();
  }
}

const inRound = () => ["idle", "over"].indexOf(run.phase) < 0;

function act(name, now) {
  if (!name) return;
  if (name.startsWith("place:")) {
    if (inRound()) choose(Number(name.slice(6)), now);
    // A click on the grid starts the first run. After a run is lost it
    // does nothing, so a stray click cannot wipe the "game over" line.
    else if (run.phase === "idle") begin(run.mode, now);
  } else if (name === "start") {
    begin(run.mode, now);
  } else if (MODES.indexOf(name) >= 0) {
    // Choosing a mode drops any run in progress and waits for a start.
    run = newRun(name);
    save(SAVE_MODE, name);
    save(SAVE_RUN, null);
  }
}

function tick() {
  const now = Date.now();
  if (advance(run, now, today(), rng) === "over") finish();
  draw(now);
}

// The text of one place: 7 characters, the number right-aligned as in the
// calendar. With the marker on it, it is wrapped in brackets like today's
// date in the calendar.
function placeText(content, marked) {
  return marked ? "   [" + content.padStart(2) + "]" : content.padStart(6) + " ";
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const count = numbersAt(run.level);
  const day = today();
  screen.line(ROW_LEVEL, "LEVEL", run.level + "  (" + count + " numbers)");
  screen.line(ROW_LIVES, "LIVES", run.lives + " of " + LIVES);
  const best = run.mode === "daily" ? dailyBest(stats, day) : stats[run.mode];
  screen.line(ROW_BEST, run.mode === "daily" ? "BEST TODAY" : "BEST", best ? "level " + best : "none yet");
  const mean = average(stats.last);
  screen.line(ROW_AVERAGE, "AVERAGE", mean === null ? "no games yet" : "level " + mean.toFixed(1) + " over the last " + stats.last.length + (stats.last.length === 1 ? " game" : " games"));
  screen.line(ROW_MODE, "MODE", run.mode === "daily" ? "daily puzzle for " + day : run.mode);

  // The thin meter: time left to look, in the timed modes.
  const looking = run.phase === "show" && run.mode !== "chimp";
  screen.meter(ROW_METER, looking ? Math.max(0, Math.min(100, ((run.until - now) / run.shownFor) * 100)) : 0);

  screen.put(0, ROW_HEADER, WEEKDAYS.map((d) => d.padStart(6) + " ").join(""), true);

  // The places.
  const numbersUp = run.phase === "show" || run.phase === "wrong" || run.phase === "cleared";
  for (let place = 0; place < PLACES; place++) {
    const col = (place % COLS) * CELL_W, row = ROW_PLACES + Math.floor(place / COLS);
    const number = run.places.indexOf(place) + 1;
    const marked = view.showMarker && view.focus === 0 && view.at === place;
    let content = "", dim = false;
    if (number) {
      const picked = number < run.next;
      if (numbersUp && !(run.phase === "show" && picked)) content = String(number);
      else if (picked) { content = String(number); dim = true; } // already picked: shown faintly
      else if (run.phase === "pick") content = "--";              // hidden, but still marked
    }
    if (content || marked) screen.put(col, row, placeText(content, marked), dim && !marked);
    screen.area("place:" + place, col, row, CELL_W, 1);
  }

  // One line saying what is going on.
  let message = "", dimMessage = false;
  if (view.paused) {
    screen.line(ROW_MESSAGE, "PAUSED", "until you are back on the desktop");
  } else if (run.phase === "idle") { message = "click start, or press space"; dimMessage = true; }
  else if (run.phase === "show") message = run.mode === "chimp" ? "pick 1 when you are ready" : "remember where the numbers are";
  else if (run.phase === "pick") message = run.next === 1 ? "pick 1, then 2, then 3, and so on" : "now pick " + run.next;
  else if (run.phase === "cleared") message = "level " + run.level + " cleared";
  else if (run.phase === "wrong") message = "that was " + run.wrong.picked + ", you needed " + run.wrong.needed + (run.lives > 0 ? "" : ".  no lives left");
  else if (run.phase === "over") message = "game over.  you cleared " + run.cleared + (run.cleared === 1 ? " level" : " levels");
  else if (run.phase === "countdown") message = "carrying on at level " + run.level + " in " + Math.max(1, Math.ceil((run.until - now) / 1000));
  else if (run.phase === "waiting") { message = "level " + run.level + " is waiting"; dimMessage = true; }
  if (message) screen.put(Math.floor((50 - message.length) / 2), ROW_MESSAGE, message, dimMessage);

  // The buttons: start, and the three modes. The mode in use is bright.
  const mark = (n) => (view.focus === n ? ">" : " ");
  const startText = inRound() ? "restart" : run.phase === "over" ? "again" : "start";
  screen.put(1, ROW_BUTTONS, mark(1));
  screen.button("start", 2, ROW_BUTTONS, startText);
  MODES.forEach((mode, i) => {
    const col = 20 + i * 10;
    screen.put(col - 1, ROW_BUTTONS, mark(2 + i));
    screen.button(mode, col, ROW_BUTTONS, mode, run.mode !== mode);
  });
  screen.flush();
}

const FOCUS = ["grid", "start", "timed", "chimp", "daily"];

// Make a run that was in progress wait, and keep it. Used when the game is
// closed and when it is paused.
function putAway() {
  if (settle(run) === "over") finish();
  else save(SAVE_RUN, runToSave(run));
}

export const numberRecall = {
  id: "number-recall",
  title: "Number Recall",
  rows: ROWS, // how many rows of text the game uses
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView();
    stats = tidyStats(load(SAVE_BEST, 0), load(SAVE_CHIMP, 0), load(SAVE_DAILY, null), load(SAVE_LAST, []));

    // A run that was hidden part-way comes back with a 3, 2, 1 countdown
    // and then the same level, with the numbers in new places.
    const kept = runFromSave(load(SAVE_RUN, null));
    if (kept) {
      run = kept;
      run.phase = "countdown";
      run.until = now + COUNTDOWN_MS;
    } else {
      run = newRun(load(SAVE_MODE, "timed"));
    }

    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const t = Date.now(); act(name, t); draw(t); });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (run) putAway();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The numbers are taken down so that the pause
  // cannot be used to study them.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    putAway();
    view.paused = true;
    draw(Date.now());
  },

  // You are back: a run counts down 3, 2, 1 and deals its level again.
  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    if (run.phase === "waiting") { run.phase = "countdown"; run.until = now + COUNTDOWN_MS; }
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // The arrow keys move a marker over the places and Space picks one.
  // Going down off the last row reaches the buttons, where left and right
  // choose one and Space presses it. Enter always starts a run.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    const col = view.at % COLS, row = Math.floor(view.at / COLS);
    if (view.focus === 0) {
      if (name === "left" && col > 0) view.at--;
      else if (name === "right" && col < COLS - 1) view.at++;
      else if (name === "up" && row > 0) view.at -= COLS;
      else if (name === "down") {
        if (row < ROWS_OF_PLACES - 1) view.at += COLS;
        else view.focus = 1;
      } else if (name === "space") act(inRound() ? "place:" + view.at : "start", now);
    } else {
      if (name === "left") view.focus = Math.max(1, view.focus - 1);
      else if (name === "right") view.focus = Math.min(4, view.focus + 1);
      else if (name === "up") view.focus = 0;
      else if (name === "space") act(FOCUS[view.focus], now);
    }
    if (name === "enter") act("start", now);
    else if (name === "t") act("timed", now);
    else if (name === "c") act("chimp", now);
    else if (name === "d") act("daily", now);
    if (["left", "right", "up", "down"].indexOf(name) >= 0) view.showMarker = true;
    draw(now);
  },

  // Used by the tests to look inside.
  peek: () => ({ run, stats, view, screen, tick, timer }),
};
