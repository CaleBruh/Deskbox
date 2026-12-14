// Sliding Tiles: a logic puzzle made of text.
//
// Numbered tiles sit in a square frame with one gap. Slide tiles into the
// gap until they are in order, reading left to right and top to bottom,
// with the gap last. Fewest moves wins.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "slidingTilesBest_v1";   // the best game at each size
const SAVE_GAME = "slidingTilesGame_v1";   // the puzzle you are part-way through

// ------------------------------------------------------------------ rules
const SIZES = [3, 4, 5];      // tiles along one side

// A board is a list of numbers, row by row. 0 is the gap.
function solvedBoard(n) {
  const board = [];
  for (let i = 1; i < n * n; i++) board.push(i);
  board.push(0);
  return board;
}

const isSolved = (board) => board.every((tile, i) => tile === (i === board.length - 1 ? 0 : i + 1));
const inPlace = (board) => board.filter((tile, i) => tile !== 0 && tile === i + 1).length;

// Slide the tile at "index" toward the gap, pushing any tiles between them
// along too. It must be in the gap's row or column. Gives how many tiles
// moved (0 if the click was no use).
function slideFrom(board, n, index) {
  const gap = board.indexOf(0);
  if (index === gap || index < 0 || index >= board.length) return 0;
  const gx = gap % n, gy = Math.floor(gap / n), x = index % n, y = Math.floor(index / n);
  if (gx !== x && gy !== y) return 0;
  const step = gy === y ? (x < gx ? -1 : 1) : (y < gy ? -n : n);
  let at = gap, moved = 0;
  while (at !== index) {
    board[at] = board[at + step];
    at += step;
    moved++;
  }
  board[index] = 0;
  return moved;
}

// Slide one tile in a direction: "left" moves the tile on the right of the
// gap to the left, into the gap. Gives 1 if a tile moved, 0 if none could.
function slideDir(board, n, dir) {
  const gap = board.indexOf(0), gx = gap % n, gy = Math.floor(gap / n);
  const from = dir === "left" ? (gx < n - 1 ? gap + 1 : -1)
    : dir === "right" ? (gx > 0 ? gap - 1 : -1)
    : dir === "up" ? (gy < n - 1 ? gap + n : -1)
    : dir === "down" ? (gy > 0 ? gap - n : -1) : -1;
  return from < 0 ? 0 : slideFrom(board, n, from);
}

// A mixed-up board. It is made by sliding tiles at random from the finished
// position, so it can always be solved.
function scramble(n, rng) {
  const board = solvedBoard(n);
  const dirs = ["left", "right", "up", "down"], back = { left: "right", right: "left", up: "down", down: "up" };
  let last = null;
  for (let made = 0; made < n * n * 20;) {
    const dir = dirs[rng.int(4)];
    if (dir === back[last]) continue;            // do not undo the move just made
    if (slideDir(board, n, dir)) { last = dir; made++; }
  }
  // Very rarely the mixing ends where it began. Make sure it does not.
  if (isSolved(board)) { slideDir(board, n, "right"); slideDir(board, n, "down"); }
  return board;
}

function newGame(n, rng) {
  return { n, board: scramble(n, rng), moves: 0, banked: 0, since: null, done: false };
}

// How long the puzzle has been worked on, not counting time paused.
function elapsed(game, now) {
  return game.banked + (game.since === null ? 0 : Math.max(0, now - game.since));
}

// Fewer moves is better; with the same moves, less time is better.
function isBetter(result, best) {
  if (!best) return true;
  return result.moves < best.moves || (result.moves === best.moves && result.ms < best.ms);
}

function timeText(ms) {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
}

// Make a saved puzzle safe to use, or give null if it is no good.
function tidyGame(saved) {
  if (!saved || typeof saved !== "object" || SIZES.indexOf(saved.n) < 0 || !Array.isArray(saved.board)) return null;
  const want = solvedBoard(saved.n).sort((a, b) => a - b).join();
  if (saved.board.slice().sort((a, b) => a - b).join() !== want) return null;
  return {
    n: saved.n, board: saved.board.slice(),
    moves: Math.max(0, Math.floor(Number(saved.moves) || 0)),
    banked: Math.max(0, Number(saved.banked) || 0),
    since: null,
    done: isSolved(saved.board),
  };
}

function tidyBest(saved) {
  const out = {};
  if (!saved || typeof saved !== "object") return out;
  SIZES.forEach((n) => {
    const b = saved[n];
    if (b && Number.isInteger(b.moves) && b.moves > 0 && typeof b.ms === "number" && b.ms >= 0) out[n] = { moves: b.moves, ms: b.ms };
  });
  return out;
}

export const rules = { SIZES, solvedBoard, isSolved, inPlace, slideFrom, slideDir, scramble, newGame, elapsed, isBetter, timeText, tidyGame, tidyBest };

// ---------------------------------------------------------------- drawing
const ROWS = 15;
const ROW_TILES = 3;                 // tiles are on rows 3, 5, 7, 9 and 11
const ROW_SAYS = 13, ROW_BUTTONS = 14;
const TILE_W = 4, TILE_GAP = 2;
const IN_PLACE = "#7fdc5a", SOLVED = "#ffd84d";

let screen = null, timer = null, rng = null;
let game = null;
let view = null;
let best = {};

const keep = (now) => save(SAVE_GAME, { n: game.n, board: game.board, moves: game.moves, banked: elapsed(game, now) });

function deal(n, now) {
  game = newGame(n, rng);
  view.says = "";
  view.newBest = false;
  keep(now);
}

// Where the tile at position i is drawn.
function tileSpot(i) {
  const width = game.n * TILE_W + (game.n - 1) * TILE_GAP;
  const left = Math.floor((screen.cols - width) / 2);
  return { col: left + (i % game.n) * (TILE_W + TILE_GAP), row: ROW_TILES + Math.floor(i / game.n) * 2 };
}

// Tiles moved (by a click or a key): count them, start the clock, and see
// whether that finished it.
function moved(count, now) {
  if (!count) return;
  if (game.since === null) game.since = now;     // the clock starts on the first move
  game.moves += count;
  view.says = "";
  if (isSolved(game.board)) {
    game.done = true;
    game.banked = elapsed(game, now);
    game.since = null;
    const result = { moves: game.moves, ms: game.banked };
    view.newBest = isBetter(result, best[game.n]);
    if (view.newBest) { best[game.n] = result; save(SAVE_BEST, best); }
    view.says = "in order in " + game.moves + " moves and " + timeText(game.banked) + (view.newBest ? ": a new best" : "");
  }
  keep(now);
}

function act(name, now) {
  if (view.paused) return;
  if (name === "new") deal(game.n, now);
  else if (name.indexOf("size:") === 0) deal(Number(name.slice(5)), now);
  else if (name.indexOf("tile:") === 0 && !game.done) moved(slideFrom(game.board, game.n, Number(name.slice(5))), now);
}

function tick() {
  if (!screen || view.paused) return;
  draw(Date.now());
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "SLIDING TILES", "moves " + game.moves + "   time " + timeText(elapsed(game, now)));
  const b = best[game.n];
  screen.line(1, "in place " + inPlace(game.board) + " of " + (game.n * game.n - 1), b ? "best " + b.moves + " moves, " + timeText(b.ms) : "no best yet", true);

  game.board.forEach((tile, i) => {
    const { col, row } = tileSpot(i);
    if (tile === 0) screen.put(col, row, " .. ", true);
    else {
      const text = "[" + (tile < 10 ? " " : "") + tile + "]";
      screen.put(col, row, text, game.done ? SOLVED : tile === i + 1 ? IN_PLACE : undefined);
    }
    screen.area("tile:" + i, col, row, TILE_W);
  });

  const says = view.paused ? "waiting for you to come back to the desktop"
    : view.says || (game.moves === 0 ? "click a tile in line with the gap, or use arrows" : "");
  screen.put(0, ROW_SAYS, says, !game.done);

  let col = 0;
  screen.button("new", col, ROW_BUTTONS, "[new puzzle]"); col += 14;
  SIZES.forEach((n) => {
    const label = n + " by " + n, text = n === game.n ? "[" + label + "]" : " " + label + " ";
    screen.button("size:" + n, col, ROW_BUTTONS, text, n !== game.n);
    col += text.length + 1;
  });
  screen.flush();
}

export const slidingTiles = {
  id: "sliding-tiles",
  title: "Sliding Tiles",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    best = tidyBest(load(SAVE_BEST, null));
    view = { says: "", newBest: false, paused: false };
    // Carry on with the puzzle you left, unless it was finished.
    game = tidyGame(load(SAVE_GAME, null));
    if (!game || game.done) game = newGame(game ? game.n : 4, rng);
    keep(now);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { if (name) act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, 250);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (game) {
      const now = Date.now();
      if (game.since !== null) { game.banked = elapsed(game, now); game.since = null; }
      keep(now);
    }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the clock stops. The tiles stay as they are.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    if (game.since !== null) { game.banked = elapsed(game, now); game.since = null; }
    keep(now);
    view.paused = true;
    draw(now);
  },

  // You are back. The clock starts again with your next move.
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    timer = setInterval(tick, 250);
    draw(Date.now());
  },

  // An arrow slides a tile that way into the gap. N is a new puzzle.
  // 3, 4 and 5 choose the size. Space or Enter starts again once solved.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "left" || name === "right" || name === "up" || name === "down") {
      if (!game.done) moved(slideDir(game.board, game.n, name), now);
    } else if (name === "n") act("new", now);
    else if ((name === "space" || name === "enter") && game.done) act("new", now);
    else if (SIZES.indexOf(Number(name)) >= 0) act("size:" + name, now);
    draw(now);
  },

  peek: () => ({ game, view, screen, tick, timer, best }),
};
