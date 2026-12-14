// Doubling Tiles: a number puzzle made of text.
//
// Numbered tiles sit on a board of 4 by 4 cells. An arrow key slides every
// tile as far as it can go that way. When two tiles with the same number
// run into each other they join into one tile worth twice as much, and the
// new value is added to the score. A tile joins at most once in a move.
// After every move that changed the board, a new small tile (a 2, and now
// and then a 4) appears in an empty cell. When no arrow can change the
// board any more, the game is over.
//
// There is no clock and nothing moves on its own, so there is no timer:
// the picture is only drawn again when something changes.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "doublingTilesState_v1";   // the board, the score, the best score, the largest tile ever

// ------------------------------------------------------------------ rules
const SIZE = 4;                 // cells along one side
const CELLS = SIZE * SIZE;
const FOUR_CHANCE = 0.1;        // a new tile is a 4 this often, otherwise a 2
const TOP_TILE = 131072;        // the largest tile a 4 by 4 board can ever hold (2 to the 17th)
const MOST_SCORE = 9999999;     // numbers stop here, so they always fit on screen
const MOST_MOVES = 9999999;
const DIRS = ["left", "right", "up", "down"];

// The board is a list of 16 numbers, row by row from the top left. 0 is an
// empty cell. For each direction, these are the four lines of cells that
// slide, each listed starting from the edge the tiles slide toward.
function linesFor(dir) {
  const lines = [];
  for (let k = 0; k < SIZE; k++) {
    const line = [];
    for (let j = 0; j < SIZE; j++) {
      if (dir === "left") line.push(k * SIZE + j);
      else if (dir === "right") line.push(k * SIZE + (SIZE - 1 - j));
      else if (dir === "up") line.push(j * SIZE + k);
      else line.push((SIZE - 1 - j) * SIZE + k);
    }
    lines.push(line);
  }
  return lines;
}
const LINES = {};
DIRS.forEach((dir) => { LINES[dir] = linesFor(dir); });

// A real tile: 2, 4, 8 and so on, up to the largest there can be.
const isTile = (v) => Number.isInteger(v) && v >= 2 && v <= TOP_TILE && (v & (v - 1)) === 0;

// Slide one line of numbers toward its start (the front of the list).
// The tiles close up, then two equal tiles side by side join, working from
// the front. A tile made by a join does not join again in the same move,
// so 2 2 4 gives 4 4 (not 8), and 2 2 2 2 gives 4 4.
// Gives the new line, the points scored and where the joins happened.
function slideLine(values) {
  const tiles = values.filter((v) => v);
  const line = [], joined = [];
  let gained = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (i + 1 < tiles.length && tiles[i] === tiles[i + 1]) {
      joined.push(line.length);
      line.push(tiles[i] * 2);
      gained += tiles[i] * 2;
      i++;                       // the second tile has been used up
    } else line.push(tiles[i]);
  }
  while (line.length < values.length) line.push(0);
  return { line, gained, joined };
}

// Slide the whole board one way. The board given is not changed. Gives the
// new board, the points scored, whether anything moved, and the cells
// where tiles joined.
function slide(board, dir) {
  const out = board.slice(), joined = [];
  let gained = 0;
  for (const cells of LINES[dir] || []) {
    const r = slideLine(cells.map((i) => board[i]));
    cells.forEach((i, j) => { out[i] = r.line[j]; });
    r.joined.forEach((j) => joined.push(cells[j]));
    gained += r.gained;
  }
  const moved = out.some((v, i) => v !== board[i]);
  return { board: out, gained, moved, joined };
}

// Can any arrow still change the board? Yes if there is an empty cell, or
// two equal tiles side by side across or down.
function canMove(board) {
  for (let i = 0; i < CELLS; i++) {
    if (!board[i]) return true;
    if (i % SIZE < SIZE - 1 && board[i] === board[i + 1]) return true;
    if (i + SIZE < CELLS && board[i] === board[i + SIZE]) return true;
  }
  return false;
}

// Put a new tile in a random empty cell. Gives the cell, or -1 if the
// board is full.
function addTile(board, rng) {
  const empty = [];
  for (let i = 0; i < CELLS; i++) if (!board[i]) empty.push(i);
  if (!empty.length) return -1;
  const at = empty[rng.int(empty.length)];
  board[at] = rng.next() < FOUR_CHANCE ? 4 : 2;
  return at;
}

const largestOf = (board) => Math.max(0, ...board);
const tileCount = (board) => board.filter((v) => v).length;

// A new game: an empty board with two tiles on it.
function newGame(rng) {
  const board = new Array(CELLS).fill(0);
  addTile(board, rng);
  addTile(board, rng);
  return { board, score: 0, moves: 0, over: false, prev: null, added: -1, joined: [], gained: 0 };
}

// One move. Gives true if the board changed. A move that changes nothing
// is not a move: no tile is added and nothing is counted.
function play(game, dir, rng) {
  if (DIRS.indexOf(dir) < 0 || game.over) return false;
  const r = slide(game.board, dir);
  if (!r.moved) return false;
  // Keep the board as it was, so the move can be taken back (one move only).
  game.prev = { board: game.board.slice(), score: game.score, moves: game.moves };
  game.board = r.board;
  game.score = Math.min(MOST_SCORE, game.score + r.gained);
  game.moves = Math.min(MOST_MOVES, game.moves + 1);
  game.joined = r.joined;
  game.gained = r.gained;
  game.added = addTile(game.board, rng);
  game.over = !canMove(game.board);
  return true;
}

// Take back the last move. Only one: after that there is nothing to undo
// until another move is made.
function undo(game) {
  if (!game.prev) return false;
  game.board = game.prev.board.slice();
  game.score = game.prev.score;
  game.moves = game.prev.moves;
  game.prev = null;
  game.over = !canMove(game.board);
  game.added = -1;
  game.joined = [];
  game.gained = 0;
  return true;
}

// ---- saving

// A saved board, checked: 16 cells, each empty or a real tile, and at
// least one tile. Gives a copy, or null if it is no good.
function tidyBoard(b) {
  if (!Array.isArray(b) || b.length !== CELLS) return null;
  if (!b.every((v) => v === 0 || isTile(v))) return null;
  if (!b.some((v) => v)) return null;
  return b.slice();
}

const count = (v, most) => (Number.isInteger(v) && v >= 0 ? Math.min(v, most) : 0);

// What is kept, ready to be saved.
function toSave(game, best, largest) {
  return {
    board: game.board.slice(), score: game.score, moves: game.moves,
    prev: game.prev ? { board: game.prev.board.slice(), score: game.prev.score, moves: game.prev.moves } : null,
    best, largest,
  };
}

// Everything that was saved, with every field checked. "game" is null if
// there was no usable game in progress.
function tidyState(saved) {
  const state = { game: null, best: 0, largest: 0 };
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return state;
  state.best = count(saved.best, MOST_SCORE);
  if (isTile(saved.largest)) state.largest = saved.largest;
  const board = tidyBoard(saved.board);
  if (board) {
    const game = { board, score: count(saved.score, MOST_SCORE), moves: count(saved.moves, MOST_MOVES), over: !canMove(board), prev: null, added: -1, joined: [], gained: 0 };
    const p = saved.prev && typeof saved.prev === "object" ? saved.prev : null;
    const prevBoard = p ? tidyBoard(p.board) : null;
    if (prevBoard) game.prev = { board: prevBoard, score: count(p.score, MOST_SCORE), moves: count(p.moves, MOST_MOVES) };
    state.game = game;
    state.best = Math.max(state.best, game.score);
    state.largest = Math.max(state.largest, largestOf(board));
  }
  return state;
}

export const rules = {
  SIZE, CELLS, FOUR_CHANCE, TOP_TILE, MOST_SCORE, DIRS, LINES,
  isTile, slideLine, slide, canMove, addTile, largestOf, tileCount, newGame, play, undo, tidyBoard, toSave, tidyState,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const ROW_BOARD = 3;                 // the board is on rows 3 to 14: three rows for each cell
const ROW_SAYS = 16, ROW_BUTTONS = 17;
const BOX_W = 7, GAP = 1;            // each cell is 7 wide: two sides and room for 5 digits
const BOARD_W = SIZE * BOX_W + (SIZE - 1) * GAP;

// How a tile looks. Bigger tiles get more weight in three ways at once:
//   the number itself, always written in full;
//   brightness and colour: 2 and 4 are pale, 8 and 16 plain white, then a
//     ramp of our own from cool blue through violet to warm coral;
//   the box: thin lines up to 64, heavy lines from 128, double lines from
//     2048.
// An empty cell is a faint box drawn with broken lines.
const LOOKS = {
  2: "rgba(255,255,255,.5)", 4: "rgba(255,255,255,.72)", 8: false, 16: false,
  32: "#c4e2ff", 64: "#97ccff", 128: "#a5b1ff", 256: "#bb9cff",
  512: "#d690ff", 1024: "#ff8ed6", 2048: "#ff8aa6", 4096: "#ff9478",
};
const lookOf = (v) => (v in LOOKS ? LOOKS[v] : "#ff9e6a");
const BOXES = {
  empty: ["┌┄┄┄┄┄┐", "┆", "└┄┄┄┄┄┘"],
  light: ["┌─────┐", "│", "└─────┘"],
  heavy: ["┏━━━━━┓", "┃", "┗━━━━━┛"],
  double: ["╔═════╗", "║", "╚═════╝"],
};
const boxOf = (v) => (!v ? BOXES.empty : v >= 2048 ? BOXES.double : v >= 128 ? BOXES.heavy : BOXES.light);

// A number placed in the middle of five spaces.
function centred(v) {
  const s = String(v), left = Math.ceil((5 - s.length) / 2);
  return " ".repeat(left) + s + " ".repeat(5 - s.length - left);
}

let screen = null, rng = null;
let game = null;
let best = 0, largest = 0;     // the best score and the largest tile ever made
let view = null;

const keep = () => save(SAVE, toSave(game, best, largest));

// Note a new best score or a new largest tile.
function record() {
  best = Math.max(best, game.score);
  largest = Math.max(largest, largestOf(game.board));
}

function deal() {
  game = newGame(rng);
  view.bestBefore = best;
  view.says = "";
  record();
  keep();
}

function slideTo(dir) {
  if (game.over) { view.says = "no moves left. u undoes, n is a new game"; return; }
  if (!play(game, dir, rng)) { view.says = "nothing can slide that way"; return; }
  record();
  keep();
}

function act(name) {
  if (!name || view.paused) return;
  const asked = view.confirm;
  view.confirm = "";
  view.says = "";
  if (name === "new") {
    // Starting again part-way through a game with points needs asking twice.
    if (game.score > 0 && !game.over && asked !== "new") { view.confirm = "new"; return; }
    deal();
  } else if (name === "undo") {
    if (undo(game)) { view.says = "took back the last move"; keep(); }
    else view.says = game.moves ? "only the last move can be taken back" : "nothing to take back yet";
  } else if (name.indexOf("dir:") === 0) slideTo(name.slice(4));
}

function draw() {
  if (!screen) return;
  screen.clear();
  screen.line(0, "DOUBLING TILES", "score " + game.score + "   best " + best);
  screen.line(1, "largest " + largestOf(game.board) + ", ever " + largest, "moves " + game.moves, true);

  const left = Math.floor((screen.cols - BOARD_W) / 2);
  game.board.forEach((v, i) => {
    const col = left + (i % SIZE) * (BOX_W + GAP), row = ROW_BOARD + Math.floor(i / SIZE) * 3;
    const box = boxOf(v), look = v ? lookOf(v) : true;
    screen.put(col, row, box[0], look);
    // The one tile with six digits (131072, the largest there can be) uses
    // the right side of its box as well.
    const middle = !v ? "     " + box[1] : v > 99999 ? String(v) : centred(v) + box[1];
    screen.put(col, row + 1, box[1] + middle, look);
    screen.put(col, row + 2, box[2], look);
  });

  let says = "", dim = true;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (view.confirm) { says = "press n again to give up this game"; dim = false; }
  else if (game.over) {
    says = view.says || "no moves left. " + (game.score > view.bestBefore ? "a new best! " : "") + "space: new game";
    dim = false;
  } else if (view.says) says = view.says;
  else if (game.moves === 0) says = "arrows slide the tiles. u undoes, n new game";
  screen.put(0, ROW_SAYS, says, dim);

  screen.button("undo", 0, ROW_BUTTONS, "[undo]", !game.prev);
  screen.button("new", 8, ROW_BUTTONS, "[new game]");
  [["left", "[ ← ]"], ["up", "[ ↑ ]"], ["down", "[ ↓ ]"], ["right", "[ → ]"]].forEach(([dir, text], k) => {
    screen.button("dir:" + dir, 27 + k * 6, ROW_BUTTONS, text, game.over);
  });
  screen.flush();
}

export const doublingTiles = {
  id: "doubling-tiles",
  title: "Doubling Tiles",
  rows: ROWS,
  rules,

  start(root) {
    rng = fresh();
    const saved = tidyState(load(SAVE, null));
    best = saved.best;
    largest = saved.largest;
    view = { says: "", confirm: "", paused: false, held: {}, bestBefore: best };
    // Carry on with the game you left, if there is one.
    game = saved.game || newGame(rng);
    record();
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { if (name) { act(name); draw(); } });
    keep();
    draw();
  },

  stop() {
    if (game && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. Nothing here runs on its own, so there is nothing
  // to stop; the board is saved and the screen says so.
  pause() {
    if (!screen || view.paused) return;
    view.paused = true;
    view.confirm = "";
    view.held = {};
    keep();
    draw();
  },

  resume() {
    if (!screen || !view.paused) return;
    view.paused = false;
    draw();
  },

  // The arrows slide the tiles. U takes back the last move. N starts a new
  // game (asked twice if the score is not zero). Once the game is over,
  // Space or Enter starts the next.
  //
  // A held arrow keeps sliding, but any other key counts once until it is
  // let go, so that holding N does not answer its own question.
  key(name) {
    if (!screen || view.paused) return;
    const arrow = DIRS.indexOf(name) >= 0;
    if (!arrow) {
      if (view.held[name]) return;
      view.held[name] = true;
    }
    if (arrow) act("dir:" + name);
    else if (name === "u") act("undo");
    else if (name === "n") act("new");
    else if ((name === "space" || name === "enter") && game.over) act("new");
    else return;               // any other key changes nothing, so nothing is drawn
    draw();
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  // Nothing moves on its own, so a tick has nothing to do.
  peek: () => ({ game, view, screen, best, largest, tick() {} }),
};
