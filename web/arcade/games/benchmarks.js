// Benchmarks: a set of short tests behind the BENCHMARKS panel.
//
// Opening the panel shows a menu of tests. Choosing one shows that test,
// with a start button and a way back to the menu. Each test keeps its best
// score, and the closed panel lists those scores so that it reads like one
// more box of system figures.
//
// This file is the part every test shares: the menu, the status lines, the
// start and back buttons, the timer, saving, and pausing. Each test is a
// small file in the bench folder that says how one run goes and how to
// draw it in the 11 rows it is given.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";
import { COLS } from "../config.js";
import { typing } from "./bench/typing.js";
import { reaction } from "./bench/reaction.js";
import { aim } from "./bench/aim.js";
import { code } from "./bench/code.js";
import { grid } from "./bench/grid.js";
import { sums } from "./bench/sums.js";

const SAVE = "benchmarks_v1";

// The tests, in the order the menu shows them.
export const TESTS = [typing, reaction, aim, code, grid, sums];

// ---------------------------------------------------------------- records

// What is kept for each test: the best score, how many runs were started
// and finished, and the scores of the last 10 runs.
function tidyStats(saved) {
  const stats = {};
  TESTS.forEach((t) => {
    const s = saved && typeof saved === "object" && saved[t.id] && typeof saved[t.id] === "object" ? saved[t.id] : {};
    const number = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
    stats[t.id] = {
      best: number(s.best) ? s.best : null,
      runs: Number.isInteger(s.runs) && s.runs > 0 ? s.runs : 0,
      last: Array.isArray(s.last) ? s.last.filter(number).slice(-10) : [],
    };
  });
  return stats;
}
// Is score a better than score b for this test?
const isBetter = (test, a, b) => b === null || (test.lowerIsBetter ? a < b : a > b);
// Note a finished run. A run with no score (a failed one) still counts as
// a run. Gives true if it is a new best.
function record(stats, test, score) {
  const s = stats[test.id];
  s.runs++;
  if (score === null || score === undefined) return false;
  s.last.push(score);
  if (s.last.length > 10) s.last = s.last.slice(-10);
  if (!isBetter(test, score, s.best)) return false;
  s.best = score;
  return true;
}
const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

// One line in the info-panel style: label on the left, value on the right.
const lineText = (label, value) => label + " ".repeat(Math.max(1, COLS - label.length - value.length)) + value;

// The text of the closed panel, made from the saved scores.
export function panelText() {
  const stats = tidyStats(load(SAVE, null));
  const done = TESTS.filter((t) => stats[t.id].best !== null).length;
  return {
    label: "BENCHMARKS",
    value: done + " of " + TESTS.length + " run",
    body: TESTS.map((t) => lineText(t.label, stats[t.id].best === null ? "not run" : t.format(stats[t.id].best))).join("\n"),
  };
}

export const rules = { tidyStats, isBetter, record, average, lineText };

// ------------------------------------------------------------- the screen

const ROW_TITLE = 0, ROW_BEST = 1, ROW_AVERAGE = 2, ROW_STATUS = 3, ROW_METER = 4;
const ROW_BODY = 6;        // a test draws in rows 6 to 16
const ROW_MESSAGE = 17;
const ROW_BUTTONS = 19;
const ROWS = 20;
const MENU_ROW = 3;        // the first test in the menu; one every 2 rows
const IDLE_TICK = 250;     // between runs the timer only clears old notes
const KEY_LOCK_MS = 1000;  // keys are ignored for a moment after a run ends

let screen = null;
let timer = null;
let rng = null;
let stats = null;
let view = null;

function freshView() {
  return {
    phase: "menu",       // menu, ready, running or done
    test: null,          // the test on screen
    run: null,           // the run in progress, or the one just finished
    at: 0,               // the menu row the arrow keys are on
    focus: 0,            // which button the arrow keys are on
    note: "", noteUntil: 0,
    newBest: false,
    lockUntil: 0,
    paused: false,       // true while you are away from the desktop
  };
}

function setTimer(ms) {
  if (timer) clearInterval(timer);
  timer = setInterval(tick, ms);
}

function buttons() {
  if (view.phase === "ready") return ["start", "back"];
  if (view.phase === "done") return ["again", "back"];
  if (view.phase === "running") return ["stop"];
  return [];
}

function note(text, now, ms) {
  view.note = text;
  view.noteUntil = now + (ms || 4000);
}

// A run has ended: keep the score and show the result.
function finish(now) {
  view.phase = "done";
  view.newBest = record(stats, view.test, view.run.score);
  view.focus = 0;
  view.lockUntil = now + KEY_LOCK_MS;
  save(SAVE, stats);
  setTimer(IDLE_TICK);
}

function act(name, now) {
  if (!name) return;
  if (name.startsWith("open:")) {
    const test = TESTS.find((t) => t.id === name.slice(5));
    if (!test) return;
    view.at = TESTS.indexOf(test);
    view.test = test; view.run = null; view.phase = "ready"; view.focus = 0; view.note = "";
  } else if ((name === "start" || name === "again") && view.test && view.phase !== "running") {
    view.run = view.test.newRun(rng, now);
    view.phase = "running"; view.note = ""; view.newBest = false;
    setTimer(view.test.tickMs);
  } else if (name === "stop" && view.phase === "running") {
    view.run = null; view.phase = "ready"; view.focus = 0;
    setTimer(IDLE_TICK);
  } else if (name === "back" && view.phase !== "running") {
    view.test = null; view.run = null; view.phase = "menu"; view.note = "";
  } else if (view.phase === "running") {
    view.test.click(view.run, name, now, rng);
    if (view.run.done) finish(now);
  }
}

function tick() {
  const now = Date.now();
  if (view.phase === "running") {
    view.test.tick(view.run, now, rng);
    if (view.run.done) finish(now);
    draw(now);
  } else if (view.note && now >= view.noteUntil) {
    view.note = "";
    draw(now);
  }
}

const centre = (row, text, dim) => screen.put(Math.floor((COLS - text.length) / 2), row, text, dim);

function drawMenu() {
  const done = TESTS.filter((t) => stats[t.id].best !== null).length;
  screen.line(ROW_TITLE, "BENCHMARKS", done + " of " + TESTS.length + " run");
  TESTS.forEach((t, i) => {
    const row = MENU_ROW + i * 2, s = stats[t.id];
    const value = s.best === null ? "not run" : t.format(s.best);
    if (view.at === i) screen.put(0, row, ">");
    screen.put(2, row, t.label);
    screen.put(COLS - value.length, row, value, s.best === null);
    screen.area("open:" + t.id, 0, row, COLS, 2);
  });
  if (view.paused) screen.line(ROW_MESSAGE, "PAUSED", "until you are back on the desktop");
  else centre(ROW_MESSAGE, "click a test, or use the arrows and press space", true);
}

function drawTest(now) {
  const t = view.test, s = stats[t.id], run = view.run;
  screen.line(ROW_TITLE, "TEST", t.title);
  screen.line(ROW_BEST, "BEST", s.best === null ? "not run yet" : t.format(s.best));
  const mean = average(s.last);
  screen.line(ROW_AVERAGE, "AVERAGE", mean === null ? "no runs yet" : t.format(Math.round(mean)) + " over the last " + s.last.length);

  if (run) {
    const status = t.status(run, now);
    screen.line(ROW_STATUS, status[0], status[1]);
    screen.meter(ROW_METER, Math.max(0, Math.min(100, t.progress(run, now))));
    t.draw(screen, run, now, ROW_BODY);
  } else {
    screen.line(ROW_STATUS, "RUNS", String(s.runs));
    screen.meter(ROW_METER, 0);
    t.how.forEach((text, i) => centre(ROW_BODY + 2 + i, text, true));
  }

  if (view.paused) screen.line(ROW_MESSAGE, "PAUSED", "until you are back on the desktop");
  else if (view.note && now < view.noteUntil) centre(ROW_MESSAGE, view.note);
  else if (view.phase === "done") centre(ROW_MESSAGE, t.summary(run) + (view.newBest ? ".  new best" : ""));
  else if (view.phase === "running" && t.message) centre(ROW_MESSAGE, t.message(run, now), true);

  buttons().forEach((name, i) => {
    const col = 2 + i * 10;
    if (view.phase !== "running" && view.focus === i) screen.put(col - 1, ROW_BUTTONS, ">");
    screen.button(name, col, ROW_BUTTONS, name);
  });
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  if (view.phase === "menu") drawMenu();
  else drawTest(now);
  screen.flush();
}

export const benchmarks = {
  id: "benchmarks",
  title: "Benchmarks",
  rows: ROWS, // how many rows of text the game uses
  rules,
  tests: TESTS,

  start(root) {
    rng = fresh();
    view = freshView();
    stats = tidyStats(load(SAVE, null));
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const t = Date.now(); act(name, t); draw(t); });
    setTimer(IDLE_TICK);
    draw(Date.now());
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (stats) save(SAVE, stats);
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. A test against the clock cannot be paused
  // fairly, so that run is dropped. A test with no clock keeps its place.
  pause() {
    if (!screen || view.paused) return;
    if (timer) { clearInterval(timer); timer = null; }
    view.paused = true;
    if (view.phase === "running") {
      if (view.test.timed) { view.run = null; view.phase = "ready"; view.focus = 0; view.dropped = true; }
      else if (view.test.pause) view.test.pause(view.run);
    }
    draw(Date.now());
  },
  resume() {
    if (!screen || !view.paused) return;
    const now = Date.now();
    view.paused = false;
    if (view.dropped) { view.dropped = false; note("that run was stopped when you left the desktop", now, 6000); }
    if (view.phase === "running" && view.test.resume) view.test.resume(view.run, now, rng);
    setTimer(view.phase === "running" ? view.test.tickMs : IDLE_TICK);
    draw(now);
  },

  // In the menu, up and down choose a test and Space opens it. Before and
  // after a run, left and right choose a button and Space presses it.
  // During a run every key goes to the test.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    if (view.phase === "menu") {
      if (name === "up") view.at = Math.max(0, view.at - 1);
      else if (name === "down") view.at = Math.min(TESTS.length - 1, view.at + 1);
      else if (name === "space" || name === "enter") act("open:" + TESTS[view.at].id, now);
    } else if (view.phase === "running") {
      view.test.key(view.run, name, now, rng);
      if (view.run.done) finish(now);
    } else if (now >= view.lockUntil) {
      const list = buttons();
      if (name === "left") view.focus = Math.max(0, view.focus - 1);
      else if (name === "right") view.focus = Math.min(list.length - 1, view.focus + 1);
      else if (name === "space" || name === "enter") act(list[view.focus], now);
    }
    draw(now);
  },

  // Used by the tests to look inside.
  peek: () => ({ stats, view, screen, tick, timer }),
};
