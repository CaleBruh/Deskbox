// Mine Field: a logic puzzle made of text.
//
// A field of covered cells hides some mines. Uncover a cell: if it is a
// mine the field is lost. If not, it shows how many of the eight cells
// around it are mines, and a cell with none around it opens its neighbours
// too. Mark the cells you believe are mines. The field is won when every
// cell that is not a mine has been uncovered.
//
// The mines are only placed after the first move, away from it, so the
// first move is always safe and always opens an area. And the game goes one
// step further than usual: it keeps making fields until its own solver can
// clear one from that first opening by logic alone. Such a field never
// needs a guess, and the screen says so.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "mineFieldState_v1";   // the field in progress, best times, wins and games

// ------------------------------------------------------------------ rules
const SIZES = [
  { w: 9, h: 9, mines: 10, name: "9 by 9" },
  { w: 16, h: 10, mines: 24, name: "16 by 10" },
  { w: 22, h: 12, mines: 48, name: "22 by 12" },
];
const MOST_TRIES = 400;          // fields tried before settling for an ordinary one
const MOST_WAIT_MS = 600;        // and never longer than this on a slow Mac
const CLOCK_STOPS = 5999000;     // the clock stops at 99:59

// The real time, for the limit above. (Date.now() is not used for it, so
// that the same seed gives the same field wherever there is no such clock.)
const realNow = () => (typeof performance !== "undefined" && performance && performance.now ? performance.now() : 0);

// The cells around each cell, worked out once for each size of field.
// Cells are numbered along each row, starting at 0 in the top left.
const tables = {};
function nearTable(w, h) {
  const key = w + "x" + h;
  if (tables[key]) return tables[key];
  const table = [];
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = Math.floor(i / w), list = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx || dy) && nx >= 0 && nx < w && ny >= 0 && ny < h) list.push(ny * w + nx);
      }
    }
    table.push(list);
  }
  tables[key] = table;
  return table;
}
const near = (w, h, i) => nearTable(w, h)[i];

// Scatter the mines. None goes on the first cell uncovered or on a cell
// next to it, so that first cell shows no number and opens an area.
// Gives a list with 1 for a mine and 0 for none.
function placeMines(w, h, count, start, rng) {
  const keepClear = near(w, h, start).concat([start]);
  const spots = [];
  for (let i = 0; i < w * h; i++) if (keepClear.indexOf(i) < 0) spots.push(i);
  const mines = new Array(w * h).fill(0);
  const n = Math.min(count, spots.length);
  for (let k = 0; k < n; k++) {
    const j = k + rng.int(spots.length - k);
    const swap = spots[k]; spots[k] = spots[j]; spots[j] = swap;
    mines[spots[k]] = 1;
  }
  return mines;
}

// The number each cell would show: how many mines are around it.
function numbersFor(w, h, mines) {
  const table = nearTable(w, h);
  return mines.map((m, i) => table[i].reduce((sum, j) => sum + mines[j], 0));
}

// Open a cell, and if it shows no number, the cells around it, and so on
// outward. "blocked" cells (the marked ones) are left alone. Changes "open"
// and gives the list of cells that were opened.
function spread(w, h, nums, open, blocked, start) {
  const table = nearTable(w, h), opened = [], stack = [start];
  while (stack.length) {
    const i = stack.pop();
    if (open[i] || (blocked && blocked[i])) continue;
    open[i] = 1;
    opened.push(i);
    if (nums[i] === 0) for (const j of table[i]) if (!open[j]) stack.push(j);
  }
  return opened;
}

// The solver: one round of what a careful player can work out from the
// picture alone. It is told which cells are open, the numbers on the open
// cells, and which covered cells are already known to be mines. It gives
// the cells it can now be sure are safe and the ones it can be sure are
// mines. Two empty lists mean it is stuck: only a guess would go on.
//
// Each number is a small fact: "of these covered cells, exactly so many
// are mines". The solver uses three ideas.
//   1. A number with no mines left to find: the covered cells around it
//      are all safe.
//   2. A number that needs as many mines as it has covered cells: they are
//      all mines.
//   3. Two numbers side by side. If one needs so many more mines than the
//      other that they only fit in the cells the other does not touch,
//      those cells are all mines, and the cells only the other touches are
//      all safe. And if every cell of one is also a cell of the other and
//      both need the same number, the other's extra cells are all safe.
function deduce(w, h, open, nums, known) {
  const table = nearTable(w, h), n = w * h;
  const safe = [], mines = [], found = new Array(n).fill(0);
  const note = (i, what) => {
    if (found[i]) return;
    found[i] = what;
    (what === 1 ? safe : mines).push(i);
  };

  // The fact each open number gives, and ideas 1 and 2.
  const facts = new Array(n).fill(null), numbered = [];
  for (let i = 0; i < n; i++) {
    if (!open[i]) continue;
    let need = nums[i];
    const cells = [];
    for (const j of table[i]) {
      if (open[j]) continue;
      if (known[j]) need--;
      else cells.push(j);
    }
    if (!cells.length) continue;
    if (need === 0) cells.forEach((j) => note(j, 1));
    else if (need === cells.length) cells.forEach((j) => note(j, 2));
    facts[i] = { cells, need };
    numbered.push(i);
  }
  if (safe.length || mines.length) return { safe, mines };

  // Idea 3: every pair of numbers close enough to share a covered cell.
  for (const a of numbered) {
    const A = facts[a], ax = a % w, ay = Math.floor(a / w);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const bx = ax + dx, by = ay + dy;
        if ((!dx && !dy) || bx < 0 || bx >= w || by < 0 || by >= h) continue;
        const B = facts[by * w + bx];
        if (!B) continue;
        const onlyB = B.cells.filter((c) => A.cells.indexOf(c) < 0);
        if (!onlyB.length || onlyB.length === B.cells.length) continue;   // nothing to learn, or nothing shared
        const onlyA = A.cells.filter((c) => B.cells.indexOf(c) < 0);
        const more = B.need - A.need;
        if (more === onlyB.length) {
          onlyB.forEach((c) => note(c, 2));
          onlyA.forEach((c) => note(c, 1));
        } else if (!onlyA.length && more === 0) {
          onlyB.forEach((c) => note(c, 1));
        }
      }
    }
  }
  return { safe, mines };
}

// Can the solver clear this whole field, starting from one cell, without
// ever being stuck? This is what "no guessing needed" means.
function canClear(w, h, mines, start) {
  if (mines[start]) return false;
  const n = w * h, nums = numbersFor(w, h, mines);
  const open = new Array(n).fill(0), known = new Array(n).fill(0);
  let left = n - mines.reduce((a, b) => a + b, 0);
  left -= spread(w, h, nums, open, null, start).length;
  while (left > 0) {
    const d = deduce(w, h, open, nums, known);
    if (!d.safe.length && !d.mines.length) return false;
    d.mines.forEach((i) => { known[i] = 1; });
    d.safe.forEach((i) => { left -= spread(w, h, nums, open, null, i).length; });
  }
  return true;
}

// Make the field once the first cell is known. Fields are made until one
// can be cleared by logic alone. If that takes too long, the last ordinary
// field is used, and "noGuess" says which kind it is.
function makeField(w, h, count, start, rng, tries = MOST_TRIES) {
  const began = realNow();
  let mines = null, made = 0;
  while (made < tries) {
    mines = placeMines(w, h, count, start, rng);
    made++;
    if (canClear(w, h, mines, start)) return { mines, noGuess: true, tries: made };
    if (realNow() - began > MOST_WAIT_MS) break;
  }
  if (!mines) mines = placeMines(w, h, count, start, rng);
  return { mines, noGuess: false, tries: made };
}

// A field nobody has touched yet. It has no mines until the first move.
function newGame(size) {
  const s = SIZES[size] || SIZES[0], n = s.w * s.h;
  return {
    size: SIZES[size] ? size : 0, w: s.w, h: s.h, count: s.mines,
    mines: null, nums: null,
    open: new Array(n).fill(0), marks: new Array(n).fill(0),
    opened: 0,                 // how many cells are uncovered
    state: "ready",            // "ready", then "play", then "won" or "lost"
    noGuess: false, hit: -1,   // hit is the mine that ended it
    banked: 0, since: null,    // the clock: time so far, and when it was last started
  };
}

// Put the mines in. The first move does this; the checks use it too.
function setMines(game, mines, noGuess) {
  game.mines = mines.slice();
  game.nums = numbersFor(game.w, game.h, game.mines);
  game.count = game.mines.reduce((a, b) => a + b, 0);
  game.noGuess = !!noGuess;
  game.state = "play";
}

// Uncover a cell. Gives true if anything happened.
function uncover(game, i, rng) {
  if (!Number.isInteger(i) || i < 0 || i >= game.w * game.h) return false;
  if (game.state === "ready") {
    const made = makeField(game.w, game.h, game.count, i, rng);
    setMines(game, made.mines, made.noGuess);
  }
  if (game.state !== "play" || game.open[i] || game.marks[i]) return false;
  if (game.mines[i]) {
    game.state = "lost";
    game.hit = i;
    return true;
  }
  game.opened += spread(game.w, game.h, game.nums, game.open, game.marks, i).length;
  if (game.opened === game.w * game.h - game.count) {
    game.state = "won";
    game.marks = game.mines.slice();       // the mines are all marked for you
  }
  return true;
}

// Mark a covered cell as a mine, or take the mark off again.
function mark(game, i) {
  if (game.state !== "play" || !Number.isInteger(i) || i < 0 || i >= game.w * game.h || game.open[i]) return false;
  game.marks[i] = game.marks[i] ? 0 : 1;
  return true;
}

// An uncovered number with exactly that many marks around it: uncover the
// rest of the cells around it in one go. If a mark was wrong, this can hit
// a mine.
function openAround(game, i) {
  if (game.state !== "play" || !Number.isInteger(i) || !game.open[i] || !game.nums[i]) return false;
  const around = near(game.w, game.h, i);
  if (around.filter((j) => game.marks[j]).length !== game.nums[i]) return false;
  let did = false;
  for (const j of around) {
    if (game.state === "play" && !game.open[j] && !game.marks[j]) did = uncover(game, j) || did;
  }
  return did;
}

// Mines not yet marked. It goes below nothing if too many cells are marked.
const minesLeft = (game) => game.count - game.marks.reduce((a, b) => a + b, 0);

// How long the field has been worked on, not counting time paused or closed.
function elapsed(game, now) {
  return Math.min(CLOCK_STOPS, game.banked + (game.since === null ? 0 : Math.max(0, now - game.since)));
}

function timeText(ms) {
  const s = Math.floor(Math.max(0, Math.min(CLOCK_STOPS, ms)) / 1000);
  return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
}

// ---- saving

// A field in progress as plain text and numbers.
function toSave(game, now) {
  if (game.state !== "play") return null;
  return { size: game.size, mines: game.mines.join(""), open: game.open.join(""), marks: game.marks.join(""), noGuess: game.noGuess, ms: elapsed(game, now) };
}

// A saved field, checked. Gives null if it is damaged in any way.
function fromSave(s) {
  if (!s || typeof s !== "object" || !Number.isInteger(s.size) || !SIZES[s.size]) return null;
  const game = newGame(s.size), n = game.w * game.h;
  const shape = new RegExp("^[01]{" + n + "}$");
  if (![s.mines, s.open, s.marks].every((text) => typeof text === "string" && shape.test(text))) return null;
  const mines = s.mines.split("").map(Number), open = s.open.split("").map(Number), marks = s.marks.split("").map(Number);
  if (mines.reduce((a, b) => a + b, 0) !== game.count) return null;
  const opened = open.reduce((a, b) => a + b, 0);
  if (opened === 0 || opened >= n - game.count) return null;                    // not begun, or already won
  for (let i = 0; i < n; i++) if (open[i] && (mines[i] || marks[i])) return null;   // an open mine, or a mark on an open cell
  setMines(game, mines, s.noGuess === true);
  game.open = open;
  game.marks = marks;
  game.opened = opened;
  const ms = Number(s.ms);
  game.banked = Number.isFinite(ms) && ms > 0 ? Math.min(CLOCK_STOPS, ms) : 0;
  return game;
}

// Everything that is saved, with every field checked.
function tidyState(saved) {
  const state = { size: 0, best: [0, 0, 0], wins: [0, 0, 0], games: [0, 0, 0], field: null };
  if (!saved || typeof saved !== "object") return state;
  if (Number.isInteger(saved.size) && SIZES[saved.size]) state.size = saved.size;
  const count = (v) => (Number.isInteger(v) && v > 0 ? Math.min(v, 999999) : 0);
  SIZES.forEach((s, k) => {
    if (Array.isArray(saved.best) && Number.isFinite(saved.best[k]) && saved.best[k] > 0) state.best[k] = Math.min(CLOCK_STOPS, Math.floor(saved.best[k]));
    if (Array.isArray(saved.games)) state.games[k] = count(saved.games[k]);
    if (Array.isArray(saved.wins)) state.wins[k] = Math.min(state.games[k], count(saved.wins[k]));
  });
  state.field = fromSave(saved.field);
  if (state.field) state.size = state.field.size;
  return state;
}

export const rules = {
  SIZES, MOST_TRIES, CLOCK_STOPS, near, placeMines, numbersFor, spread, deduce, canClear, makeField,
  newGame, setMines, uncover, mark, openAround, minesLeft, elapsed, timeText, toSave, fromSave, tidyState,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const ROW_FIELD = 3;                 // the field is on rows 3 to 14 at its largest
const ROW_SAYS = 16, ROW_BUTTONS = 17;
const CLOCK_MS = 250;                // how often the clock is looked at while it runs

// Each cell is two characters: a gap (or the marker) and then one sign.
//   a covered cell         a shaded block
//   an open cell           its number, or a faint dot for none
//   a cell you marked      !
//   after a mine goes off  X for that mine, * for the others, ? for a wrong mark
// Higher numbers are drawn in warmer colours, as a second clue: a 1 is
// plain white, and from 2 upward they run from pale sand to orange.
const COVER = "rgba(255,255,255,.6)";
const WARM = [true, false, "#ffe9a8", "#ffcf6b", "#ffb04d", "#ff9257", "#ff7d6b", "#ff7d6b", "#ff7d6b"];
const MARK = "#62cbfb", MINE = "#ff6470", MARKER = "#9be27a";

let screen = null, timer = null, rng = null;
let game = null;
let stats = null;        // { size, best, wins, games }
let view = null;

function keep(now) {
  save(SAVE, { size: game.size, best: stats.best, wins: stats.wins, games: stats.games, field: toSave(game, now) });
}

// The clock only runs while a field is being played and you are here.
// While it runs, a timer looks at it four times a second and redraws when
// the seconds change. At all other times there is no timer at all.
function startClock(now) {
  if (!screen || view.paused || game.state !== "play") return;
  if (game.since === null) game.since = now;
  if (!timer) timer = setInterval(tick, CLOCK_MS);
}
function stopClock(now) {
  if (game && game.since !== null) { game.banked = elapsed(game, now); game.since = null; }
  if (timer) { clearInterval(timer); timer = null; }
}

function deal(size, now) {
  stopClock(now);
  game = newGame(size);
  stats.size = game.size;
  view.at = Math.floor(game.h / 2) * game.w + Math.floor(game.w / 2);
  view.says = "";
  view.newBest = false;
  keep(now);
}

// A move was made. See whether it started the field or ended it.
function settle(was, now) {
  if (was === "ready" && game.state !== "ready") {
    stats.games[game.size]++;
    startClock(now);
  }
  if (game.state === "won" || game.state === "lost") {
    stopClock(now);
    if (game.state === "won") {
      stats.wins[game.size]++;
      const b = stats.best[game.size], ms = Math.max(1, game.banked);
      view.newBest = !b || ms < b;
      if (view.newBest) stats.best[game.size] = ms;
    }
  }
  keep(now);
}

function act(name, now) {
  if (!name || view.paused) return;
  const asked = view.confirm;
  view.confirm = "";
  view.says = "";
  const over = game.state === "won" || game.state === "lost";
  if (name === "new" || name.indexOf("size:") === 0) {
    const size = name === "new" ? game.size : Number(name.slice(5));
    // Giving up a field part-way needs the same thing asked twice.
    if (game.state === "play" && asked !== name) { view.confirm = name; return; }
    deal(size, now);
  } else if (name.indexOf("cell:") === 0) {
    const i = Number(name.slice(5));
    if (over || !(i >= 0 && i < game.w * game.h)) return;
    view.at = i;
    const was = game.state;
    if (game.open[i] ? openAround(game, i) : uncover(game, i, rng)) settle(was, now);
  } else if (name === "mark") {
    if (game.state === "ready") view.says = "uncover a cell first";
    else if (mark(game, view.at)) keep(now);
  }
}

// Called four times a second while the clock runs. Draws only when the
// time on screen would change.
function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (timeText(elapsed(game, now)) !== view.shown) draw(now);
}

const fieldLeft = () => Math.floor((screen.cols - game.w * 2) / 2);

function draw(now) {
  if (!screen) return;
  screen.clear();
  const n = game.w * game.h;
  const over = game.state === "won" || game.state === "lost";
  const time = timeText(elapsed(game, now));
  view.shown = time;

  screen.line(0, "MINE FIELD", "mines " + minesLeft(game) + "   time " + time);
  const kind = game.state === "ready" ? "first move is safe" : game.noGuess ? "no guessing needed" : "may need a guess";
  const b = stats.best[game.size];
  const record = (b ? "best " + timeText(b) : "no best yet") + "   won " + Math.min(9999, stats.wins[game.size]) + " of " + Math.min(9999, stats.games[game.size]);
  screen.line(1, kind, record, true);

  const left = fieldLeft();
  for (let i = 0; i < n; i++) {
    const col = left + (i % game.w) * 2, row = ROW_FIELD + Math.floor(i / game.w);
    let sign = "▒", look = COVER;
    if (game.state === "lost" && i === game.hit) { sign = "X"; look = MINE; }
    else if (game.open[i]) { sign = game.nums[i] ? String(game.nums[i]) : "."; look = WARM[game.nums[i]]; }
    else if (game.state === "lost" && game.mines[i] && !game.marks[i]) { sign = "*"; look = MINE; }
    else if (game.state === "lost" && game.marks[i] && !game.mines[i]) { sign = "?"; look = true; }
    else if (game.marks[i]) { sign = "!"; look = MARK; }
    screen.put(col + 1, row, sign, look);
    if (view.showMarker && !over && i === view.at) screen.put(col, row, ">", MARKER);
    screen.area("cell:" + i, col, row, 2);
  }

  let says = "", dim = true;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (view.confirm) { says = "do that again to give up this field"; dim = false; }
  else if (game.state === "won") { says = "cleared in " + time + (view.newBest ? ": a new best" : "") + ". space: new field"; dim = false; }
  else if (game.state === "lost") { says = "that was a mine. space or n for a new field"; dim = false; }
  else if (view.says) says = view.says;
  else if (game.state === "ready") says = "arrows and space, or click: uncover a cell";
  else says = "space uncovers, f marks, n is a new field";
  screen.put(0, ROW_SAYS, says, dim);

  let col = 0;
  screen.button("new", col, ROW_BUTTONS, "[new field]"); col += 14;
  SIZES.forEach((s, k) => {
    const text = k === game.size ? "[" + s.name + "]" : " " + s.name + " ";
    screen.button("size:" + k, col, ROW_BUTTONS, text, k !== game.size);
    col += text.length + 1;
  });
  screen.flush();
}

export const mineField = {
  id: "mine-field",
  title: "Mine Field",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    const saved = tidyState(load(SAVE, null));
    stats = { size: saved.size, best: saved.best, wins: saved.wins, games: saved.games };
    view = { at: 0, showMarker: false, says: "", confirm: "", newBest: false, paused: false, shown: "", held: {} };
    // Carry on with the field you left, if there is one.
    game = saved.field || newGame(saved.size);
    view.at = Math.floor(game.h / 2) * game.w + Math.floor(game.w / 2);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { const t = Date.now(); act(name, t); draw(t); });
    // The marker follows the mouse over the field, so F can mark the cell
    // the mouse is on.
    screen.onMove((col, row) => {
      if (col === null || view.paused) return;
      const name = screen.areaAt(col, row);
      if (!name || name.indexOf("cell:") !== 0) return;
      const i = Number(name.slice(5));
      if (i === view.at && view.showMarker) return;
      view.at = i;
      view.showMarker = true;
      draw(Date.now());
    });
    startClock(now);
    keep(now);
    draw(now);
  },

  stop() {
    const now = Date.now();
    if (game) { stopClock(now); keep(now); }
    if (timer) { clearInterval(timer); timer = null; }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the clock stops. The field stays as it is.
  pause() {
    if (!screen || view.paused) return;
    const now = Date.now();
    stopClock(now);
    view.paused = true;
    view.confirm = "";
    view.held = {};
    keep(now);
    draw(now);
  },

  // You are back: the clock carries on from where it stopped.
  resume() {
    if (!screen || !view.paused) return;
    const now = Date.now();
    view.paused = false;
    startClock(now);
    draw(now);
  },

  // The arrow keys move the marker. Space (or Enter) uncovers the cell it
  // is on, or opens around a number whose mines are all marked. F marks a
  // cell or takes the mark off. N is a new field and 1, 2 and 3 choose the
  // size. Once a field is over, Space starts the next.
  //
  // A key that is held down sends itself again and again. That is handy
  // for the arrows, but every other key counts once until it is let go, so
  // that holding F does not flip a mark on and off.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    const x = view.at % game.w, y = Math.floor(view.at / game.w);
    const over = game.state === "won" || game.state === "lost";
    const arrow = name === "left" || name === "right" || name === "up" || name === "down";
    if (!arrow) {
      if (view.held[name]) return;
      view.held[name] = true;
    }
    if (arrow) {
      if (name === "left" && x > 0) view.at--;
      else if (name === "right" && x < game.w - 1) view.at++;
      else if (name === "up" && y > 0) view.at -= game.w;
      else if (name === "down" && y < game.h - 1) view.at += game.w;
      view.showMarker = true;
      view.confirm = "";
    } else if (name === "space" || name === "enter") {
      if (over) act("new", now);
      else { view.showMarker = true; act("cell:" + view.at, now); }
    } else if (name === "f") {
      view.showMarker = true;
      act("mark", now);
    } else if (name === "n") act("new", now);
    else if (name === "1" || name === "2" || name === "3") act("size:" + (Number(name) - 1), now);
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  peek: () => ({ game, view, stats, screen, tick, timer }),
};
