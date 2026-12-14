// Daily Maze: one maze a day, made of text.
//
// Every day there is one new maze, and it is the same maze all day. Walk
// the @ from the top left corner to the X in the bottom right. A clock
// starts with your first step and stops at the X. The best time for today
// is kept, and so is the number of days in a row you have got out. Once
// today's maze is done, "practice" gives fresh mazes that do not count.
//
// Hold an arrow key down and the @ slides along the corridor at a steady
// pace. The clock never runs while you are away or the game is closed.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh, daily, dayStamp } from "../random.js";

const SAVE_STATE = "dailyMazeState_v1";  // the day, where you are, the time so far, the best, days in a row

// ------------------------------------------------------------------ rules
const WIDE = 24, HIGH = 12;              // the maze, in cells
const BRANCHY = 0.1;                     // how often a new passage starts from an old place (more side turnings)
const MOST_MS = 99 * 60 * 1000 + 59900;  // the clock stops at 99:59.9
const MOST_STREAK = 99999;
const STEPS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

// A new maze. It remembers, for each cell, whether the way east and the way
// south are open (1) or walled (0). Cells are numbered along the rows.
// It is made by digging: start in one cell, keep breaking through to a cell
// not yet reached. That way every cell is reached exactly once, so there is
// one route, and only one, between any two cells.
function newMaze(rng, w = WIDE, h = HIGH) {
  const n = w * h, east = new Array(n).fill(0), south = new Array(n).fill(0), reached = new Array(n).fill(false);
  const first = rng.int(n), live = [first];
  reached[first] = true;
  while (live.length) {
    // Mostly carry on from the newest cell (long winding corridors), now
    // and then from an older one (side turnings).
    const k = rng.next() < BRANCHY ? rng.int(live.length) : live.length - 1;
    const c = live[k], x = c % w, y = Math.floor(c / w), ways = [];
    if (x > 0 && !reached[c - 1]) ways.push(c - 1);
    if (x < w - 1 && !reached[c + 1]) ways.push(c + 1);
    if (y > 0 && !reached[c - w]) ways.push(c - w);
    if (y < h - 1 && !reached[c + w]) ways.push(c + w);
    if (!ways.length) { live.splice(k, 1); continue; }
    const to = rng.pick(ways);
    if (to === c + 1) east[c] = 1;
    else if (to === c - 1) east[to] = 1;
    else if (to === c + w) south[c] = 1;
    else south[to] = 1;
    reached[to] = true;
    live.push(to);
  }
  return { w, h, east, south };
}

// The maze for a day (text such as 2026-12-14): the same every time.
const mazeFor = (day) => newMaze(daily("daily-maze", dateOf(day)));

// Is the way open from a cell in a direction ("up", "down", "left", "right")?
function canGo(maze, x, y, dir) {
  const i = y * maze.w + x;
  if (dir === "right") return x < maze.w - 1 && maze.east[i] === 1;
  if (dir === "left") return x > 0 && maze.east[i - 1] === 1;
  if (dir === "down") return y < maze.h - 1 && maze.south[i] === 1;
  if (dir === "up") return y > 0 && maze.south[i - maze.w] === 1;
  return false;
}

// The way from one cell to another, as a list of directions (or null if
// there is none, which never happens in a proper maze).
function solve(maze, fromX = 0, fromY = 0, toX = maze.w - 1, toY = maze.h - 1) {
  const n = maze.w * maze.h, came = new Array(n).fill(null), start = fromY * maze.w + fromX, goal = toY * maze.w + toX;
  const queue = [start];
  came[start] = "start";
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q], x = c % maze.w, y = Math.floor(c / maze.w);
    if (c === goal) break;
    Object.keys(STEPS).forEach((dir) => {
      const to = (y + STEPS[dir][1]) * maze.w + x + STEPS[dir][0];
      if (canGo(maze, x, y, dir) && came[to] === null) { came[to] = dir; queue.push(to); }
    });
  }
  if (came[goal] === null) return null;
  const path = [];
  let x = toX, y = toY;
  while (y * maze.w + x !== start) {
    const dir = came[y * maze.w + x];
    path.unshift(dir);
    x -= STEPS[dir][0]; y -= STEPS[dir][1];
  }
  return path;
}

// The maze as rows of text, drawn with box lines. Each cell is one
// character, at column 2x+1 and row 2y+1; the walls are in between.
const LINES = [" ", "│", "─", "└", "│", "│", "┌", "├", "─", "┘", "─", "┴", "┐", "┤", "┬", "┼"];
function picture(maze) {
  const w = maze.w, h = maze.h;
  // Is there a wall along the top of cell (x, y)? And along its left side?
  const above = (x, y) => y === 0 || y === h || maze.south[(y - 1) * w + x] !== 1;
  const beside = (x, y) => x === 0 || x === w || maze.east[y * w + x - 1] !== 1;
  const rows = [];
  for (let j = 0; j <= 2 * h; j++) {
    let text = "";
    for (let i = 0; i <= 2 * w; i++) {
      const x = Math.floor(i / 2), y = Math.floor(j / 2);
      if (i % 2 === 1 && j % 2 === 1) text += " ";
      else if (j % 2 === 1) text += beside(x, y) ? "│" : " ";
      else if (i % 2 === 1) text += above(x, y) ? "─" : " ";
      else {
        // A corner: which of the four walls that meet here are there?
        const up = y > 0 && beside(x, y - 1), down = y < h && beside(x, y);
        const left = x > 0 && above(x - 1, y), right = x < w && above(x, y);
        text += LINES[(up ? 1 : 0) + (right ? 2 : 0) + (down ? 4 : 0) + (left ? 8 : 0)];
      }
    }
    rows.push(text);
  }
  return rows;
}

// A walk through a maze: where the marker is, the time so far, and which
// cells it has been through (a text of 0s and 1s, one for each cell).
function newWalk(maze) {
  return { x: 0, y: 0, ms: 0, started: false, done: false, trail: "1" + "0".repeat(maze.w * maze.h - 1) };
}

// One step. Gives true if the marker moved. Reaching the far corner ends
// the walk.
function move(maze, walk, dir) {
  if (walk.done || !STEPS[dir] || !canGo(maze, walk.x, walk.y, dir)) return false;
  walk.x += STEPS[dir][0];
  walk.y += STEPS[dir][1];
  walk.started = true;
  const at = walk.y * maze.w + walk.x;
  walk.trail = walk.trail.slice(0, at) + "1" + walk.trail.slice(at + 1);
  if (walk.x === maze.w - 1 && walk.y === maze.h - 1) walk.done = true;
  return true;
}

// The clock: time passes on a walk that is under way.
function addTime(walk, ms) {
  if (walk.started && !walk.done && ms > 0) walk.ms = Math.min(MOST_MS, walk.ms + ms);
}

// 83400 -> "1:23.4"
function timeText(ms) {
  const tenths = Math.floor(Math.max(0, Math.min(MOST_MS, ms)) / 100);
  const m = Math.floor(tenths / 600), s = Math.floor(tenths / 10) % 60;
  return m + ":" + String(s).padStart(2, "0") + "." + (tenths % 10);
}

// Days are written like 2026-12-14.
const isDay = (text) => typeof text === "string" && /^\d{4}-\d\d-\d\d$/.test(text);
function dateOf(day) {
  const p = day.split("-").map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}
function dayBefore(day) {
  const d = dateOf(day);
  return dayStamp(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
}

// What is kept: today's walk, today's best time (0 for none yet), how many
// days in a row the maze was finished, and the last day it was.
function newState(day, maze) {
  return Object.assign({ day, best: 0, streak: 0, lastDone: "" }, newWalk(maze));
}

// Back to the start of today's maze, to try for a better time.
function restart(state, maze) {
  Object.assign(state, newWalk(maze));
}

// Today's maze has just been finished. Gives true if that is a new best.
function finish(state) {
  const better = state.best === 0 || state.ms < state.best;
  if (better) state.best = Math.max(1, Math.round(state.ms));
  if (state.lastDone !== state.day) {
    // One more day in a row if yesterday was done too; otherwise a new count.
    state.streak = Math.min(MOST_STREAK, (state.lastDone === dayBefore(state.day) ? state.streak : 0) + 1);
    state.lastDone = state.day;
  }
  return better;
}

// How many days in a row, as it stands on a day: a missed day ends it.
function streakOn(state, today) {
  return state.lastDone === today || state.lastDone === dayBefore(today) ? state.streak : 0;
}

// A new day: a new maze, and the old walk and best time are dropped. The
// count of days is kept, for streakOn to judge.
function rollOver(state, today, maze) {
  if (state.day === today) return state;
  return Object.assign(newState(today, maze), { streak: state.streak, lastDone: state.lastDone });
}

// A saved state made safe to use. Whatever was saved, this gives a proper
// state for today.
function tidyState(saved, today, maze) {
  const state = newState(today, maze), n = maze.w * maze.h;
  if (!saved || typeof saved !== "object") return state;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const num = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi;
  if (whole(saved.streak, 1, MOST_STREAK) && isDay(saved.lastDone) && saved.lastDone <= today) { state.streak = saved.streak; state.lastDone = saved.lastDone; }
  if (saved.day !== today) return state;           // another day's walk is no use today
  if (num(saved.best, 1, MOST_MS) && state.lastDone === today) state.best = Math.round(saved.best);
  if (saved.started !== true || !whole(saved.x, 0, maze.w - 1) || !whole(saved.y, 0, maze.h - 1) || !num(saved.ms, 0, MOST_MS)) return state;
  const atEnd = saved.x === maze.w - 1 && saved.y === maze.h - 1;
  if ((saved.done === true) !== atEnd) return state;
  if (atEnd && state.lastDone !== today) return state;
  state.x = saved.x; state.y = saved.y; state.ms = saved.ms; state.started = true; state.done = atEnd;
  if (atEnd && !state.best) state.best = Math.max(1, Math.round(state.ms));
  // The trail is only for show. If it makes no sense, start it again here.
  const at = state.y * maze.w + state.x;
  if (typeof saved.trail === "string" && saved.trail.length === n && /^[01]+$/.test(saved.trail) && saved.trail[0] === "1" && saved.trail[at] === "1") state.trail = saved.trail;
  else state.trail = state.trail.slice(0, at) + "1" + state.trail.slice(at + 1);
  return state;
}

// A simple player, for the tests: it keeps its left hand on the wall. Told
// where it is and which way it faces, it gives the way to step next.
const TURN_LEFT = { up: "left", left: "down", down: "right", right: "up" };
const TURN_RIGHT = { up: "right", right: "down", down: "left", left: "up" };
function leftHand(maze, x, y, facing) {
  let dir = TURN_LEFT[facing];
  for (let i = 0; i < 4; i++) {
    if (canGo(maze, x, y, dir)) return dir;
    dir = TURN_RIGHT[dir];
  }
  return null;
}

export const rules = {
  WIDE, HIGH, BRANCHY, MOST_MS, MOST_STREAK, STEPS,
  newMaze, mazeFor, canGo, solve, picture, newWalk, move, addTime, timeText, isDay, dateOf, dayBefore,
  newState, restart, finish, streakOn, rollOver, tidyState, leftHand,
};

// ---------------------------------------------------------------- drawing
const MAZE_TOP = 1, MAZE_ROWS = 2 * HIGH + 1;       // rows 1 to 25 are the maze
const ROW_SAYS = MAZE_TOP + MAZE_ROWS, ROW_BUTTONS = ROW_SAYS + 1;
const ROWS = ROW_BUTTONS + 1;
const WALL = "#7d8b9a", MARK = "#ffd84d", EXIT = "#9be27a", GOOD = "#9be27a";
const TICK_MS = 30;
const SLIDE_AFTER_MS = 170, SLIDE_MS = 60;          // a held arrow: a short wait, then a step this often
const NOTE_MS = 4000, DAY_CHECK_MS = 1000;
const MOVES = { up: "up", w: "up", down: "down", s: "down", left: "left", a: "left", right: "right", d: "right" };
const BUTTON_TEXT = { restart: "restart", again: "again", practice: "practice", another: "another", today: "today's maze" };

let screen = null, timer = null, rng = null;
let maze = null, mazeRows = null;        // today's maze, and its picture
let state = null;                        // what is kept
let practice = null;                     // a practice walk, with its own maze, or null
let view = null;

const today = () => dayStamp(new Date(Date.now()));
const walkNow = () => practice || state;
const mazeNow = () => (practice ? practice.maze : maze);

function keep() {
  save(SAVE_STATE, state);
}

function note(text, now) {
  view.note = text;
  view.noteUntil = now + NOTE_MS;
}

// Make sure the maze and the state are today's. Gives true if the day had
// changed.
function checkDay(now) {
  view.dayCheckAt = now;
  const day = today();
  if (state && state.day === day) return false;
  maze = mazeFor(day);
  mazeRows = picture(maze);
  state = state ? rollOver(state, day, maze) : tidyState(load(SAVE_STATE, null), day, maze);
  return true;
}

// Add the time that has passed since the last look to the clock. Never
// more than a tenth of a second, so a stall does not become a jump; and
// nothing while the clock is waiting for a step.
function settle(now) {
  if (!view.paused && !view.waiting) addTime(walkNow(), Math.min(100, now - view.lastTick));
  view.lastTick = now;
}

// One step of the marker (a key press, or a slide).
function stepTo(dir, now) {
  const walk = walkNow();
  if (!move(mazeNow(), walk, dir) || !walk.done) return;
  view.pick = 0;
  if (practice) { view.says = "out in " + timeText(walk.ms) + ". practice does not count"; return; }
  const better = finish(state), days = streakOn(state, state.day);
  view.says = "out in " + timeText(state.ms) + (better ? ": today's best" : "") + ". " + days + (days === 1 ? " day" : " days") + " in a row";
  keep();
}

// The buttons there are just now.
function buttons() {
  const walk = walkNow();
  if (practice) return ["another", "today"];
  if (walk.done) return ["again", "practice"];
  return walk.started ? ["restart"] : [];
}

function press(name, now) {
  if (buttons().indexOf(name) < 0) return;
  settle(now);
  view.says = ""; view.noteUntil = 0; view.pick = 0;
  view.waiting = false;
  if (name === "restart" || name === "again") { restart(state, maze); keep(); }
  else if (name === "practice" || name === "another") {
    const m = newMaze(rng);
    practice = Object.assign(newWalk(m), { maze: m, rows: picture(m) });
  } else if (name === "today") practice = null;
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now(), walk = walkNow();
  settle(now);
  // A held arrow slides the marker along at a steady pace.
  if (view.held.length && !walk.done) {
    let steps = 0;
    while (now >= view.nextSlide && steps < 3) { stepTo(MOVES[view.held[view.held.length - 1]], now); view.nextSlide += SLIDE_MS; steps++; }
    if (now >= view.nextSlide) view.nextSlide = now + SLIDE_MS;
  }
  // Midnight: a new maze, unless today's walk is still under way.
  let newDay = false;
  if (now - view.dayCheckAt >= DAY_CHECK_MS && !(state.started && !state.done)) {
    newDay = checkDay(now);
    if (newDay) { keep(); if (!practice) { view.says = ""; note("a new day, a new maze", now); } }
  }
  // Only draw when something on screen can have changed: the clock is
  // running, the marker is sliding, or a note is up (or has just run out).
  const noteWas = view.noteUntil > 0;
  if (noteWas && now >= view.noteUntil) view.noteUntil = 0;
  if (newDay || noteWas || view.held.length || (walk.started && !walk.done && !view.waiting)) draw(now);
}

function draw(now) {
  if (!screen) return;
  const walk = walkNow(), m = mazeNow(), rows = practice ? practice.rows : mazeRows;
  screen.clear();
  screen.line(0, "DAILY MAZE", "time " + timeText(walk.ms) + "   " + (practice ? "practice" : "best " + (state.best ? timeText(state.best) : "-:--.-")));

  rows.forEach((text, r) => screen.put(0, MAZE_TOP + r, text, WALL));
  for (let i = 0; i < walk.trail.length; i++) {
    if (walk.trail[i] === "1") screen.put(2 * (i % m.w) + 1, MAZE_TOP + 2 * Math.floor(i / m.w) + 1, ".", true);
  }
  if (!walk.done) screen.put(2 * m.w - 1, MAZE_TOP + 2 * m.h - 1, "X", EXIT);
  screen.put(2 * walk.x + 1, MAZE_TOP + 2 * walk.y + 1, "@", MARK);

  let says, look = true;
  if (view.paused) { says = "waiting for you to come back to the desktop"; look = false; }
  else if (now < view.noteUntil) { says = view.note; look = false; }
  else if (walk.done) { says = view.says; look = GOOD; }
  else if (view.waiting) says = "the clock starts again with your next step";
  else if (practice) says = "a practice maze: it does not count";
  else if (!walk.started) { says = "arrows or w a s d: from the top left to the X"; look = false; }
  else says = "hold an arrow to slide along a corridor";
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), look);

  // The buttons. When the walk is done, left and right choose one and
  // Space presses it: the chosen one has the brackets.
  let col = 0;
  buttons().forEach((name, i) => {
    const chosen = !walk.done || i === view.pick;
    const text = chosen ? "[" + BUTTON_TEXT[name] + "]" : " " + BUTTON_TEXT[name] + " ";
    screen.button(name, col, ROW_BUTTONS, text, !chosen);
    col += text.length + 1;
  });
  const days = streakOn(state, state.day), right = days + (days === 1 ? " day" : " days") + " in a row";
  screen.put(screen.cols - right.length, ROW_BUTTONS, right, true);
  screen.flush();
}

export const dailyMaze = {
  id: "daily-maze",
  title: "Daily Maze",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    state = null; practice = null;
    view = { paused: false, waiting: false, lastTick: now, held: [], nextSlide: 0, goHeld: false, pick: 0, says: "", note: "", noteUntil: 0, dayCheckAt: now };
    checkDay(now);
    // A walk that was left part-way: its clock waits for the next step.
    view.waiting = state.started && !state.done;
    if (state.done) view.says = "out in " + timeText(state.ms) + " today. try again, or practice";
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name && !view.paused) press(name, at);
      draw(at);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep where today's walk has got to. A practice maze is not kept.
    if (state && view) {
      settle(Date.now());
      keep();
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the clock stops.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    settle(now);
    view.paused = true;
    view.held = []; view.goHeld = false;
    keep();
    draw(now);
  },

  // You are back. The clock starts again with your next step.
  resume() {
    if (!screen || timer) return;
    const now = Date.now(), walk = walkNow();
    view.paused = false;
    view.lastTick = now;
    view.held = []; view.goHeld = false;
    view.waiting = walk.started && !walk.done;
    // Away past midnight: today's maze is a new one.
    if (checkDay(now)) { view.says = ""; if (!practice) { view.waiting = false; note("a new day, a new maze", now); } keep(); }
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  // The arrows (or W, A, S, D) step the marker, and slide it while held.
  // Once out, left and right choose a button and Space or Enter presses
  // it. R starts today's maze again, P is a practice maze, T is today's.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now(), dir = MOVES[name], walk = walkNow();
    if (dir) {
      // A held key sends itself again and again: only the first counts.
      // The timer does the sliding.
      if (view.held.indexOf(name) < 0) {
        view.held.push(name);
        if (walk.done) {
          const n = buttons().length;
          if (dir === "left" || dir === "right") view.pick = (view.pick + (dir === "left" ? n - 1 : 1)) % n;
        } else {
          settle(now);
          view.waiting = false;
          view.noteUntil = 0;
          stepTo(dir, now);
          view.nextSlide = now + SLIDE_AFTER_MS;
        }
      }
    } else if (name === "space" || name === "enter") {
      const newPress = !view.goHeld;
      view.goHeld = true;
      if (newPress && walk.done) press(buttons()[view.pick], now);
    } else if (name === "r") press(walk.done ? "again" : "restart", now);
    else if (name === "p") press(practice ? "another" : "practice", now);
    else if (name === "t") press("today", now);
    draw(now);
  },

  keyUp(name) {
    if (!view) return;
    if (name === "space" || name === "enter") view.goHeld = false;
    const at = view.held.indexOf(name);
    if (at >= 0) {
      view.held.splice(at, 1);
      // Another arrow still held carries on from here at the same pace.
      view.nextSlide = Date.now() + SLIDE_MS;
    }
  },

  peek: () => ({ state, maze, practice, view, screen, tick, timer }),
};
