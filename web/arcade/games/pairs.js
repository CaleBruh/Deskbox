// Pairs: a memory game made of text.
//
// Cards lie face down. Turn over two at a time. If they match they stay
// up; if not they turn back, and you have to remember where they were.
// Find every pair in as few turns as you can.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "pairsBest_v1";   // the best game at each size
const SAVE_SIZE = "pairsSize_v1";   // the size you last chose

// ------------------------------------------------------------------ rules
const SIZES = [
  { id: "small", across: 4, down: 3 },    // 6 pairs
  { id: "medium", across: 6, down: 4 },   // 12 pairs
  { id: "large", across: 8, down: 5 },    // 20 pairs
];
const MISS_MS = 900;      // how long two cards that do not match stay up

// What is on the cards: two characters and a colour. No two cards show the
// same characters. Brackets are not used, because the cards themselves are
// drawn with brackets.
const FACES = [
  ["<>", "#ff6470"], ["##", "#ffd84d"], ["@@", "#45d9c8"], ["$$", "#a6e357"], ["%%", "#ff8ad1"],
  ["&&", "#5aa9ff"], ["**", "#ff9340"], ["++", "#b79bff"], ["==", "#ffffff"], ["??", "#ff6470"],
  ["!!", "#45d9c8"], ["~~", "#ffd84d"], ["^^", "#ff8ad1"], ["oo", "#a6e357"], ["xx", "#5aa9ff"],
  ["//", "#ff9340"], ["::", "#b79bff"], ["88", "#ffd84d"], ["HH", "#45d9c8"], ["vv", "#ff6470"],
];

const sizeById = (id) => SIZES.find((s) => s.id === id) || SIZES[0];
const pairsIn = (size) => (size.across * size.down) / 2;

// A new game: every face twice, shuffled.
function newGame(sizeId, rng) {
  const size = sizeById(sizeId), n = pairsIn(size);
  const faces = [];
  for (let i = 0; i < FACES.length; i++) faces.push(i);
  // Pick which faces to use, then lay out two of each.
  for (let i = faces.length - 1; i > 0; i--) { const j = rng.int(i + 1); [faces[i], faces[j]] = [faces[j], faces[i]]; }
  const deck = [];
  faces.slice(0, n).forEach((f) => { deck.push(f, f); });
  for (let i = deck.length - 1; i > 0; i--) { const j = rng.int(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return {
    size: size.id,
    cards: deck.map((face) => ({ face, up: false, found: false })),
    first: null,          // the card turned over and waiting for its partner
    miss: null,           // two cards that did not match, still showing
    missUntil: 0,
    turns: 0,
    found: 0,
    banked: 0,            // milliseconds played before the last pause
    since: null,          // when the clock last started, or null if stopped
    done: false,
  };
}

// How long the game has been played, not counting time paused.
function elapsed(game, now) {
  return game.banked + (game.since === null ? 0 : Math.max(0, now - game.since));
}

// Turn two cards that did not match back over.
function settle(game) {
  if (!game.miss) return false;
  game.miss.forEach((i) => { game.cards[i].up = false; });
  game.miss = null;
  return true;
}

// Turn a card over. Gives "first", "match", "miss", "done", or null when
// the card cannot be turned (already up, found, or the game is over).
function flip(game, index, now) {
  const card = game.cards[index];
  if (!card || game.done) return null;
  settle(game);     // a new card sends the last two back at once
  if (card.up || card.found) return null;
  if (game.since === null && game.turns === 0 && game.first === null) game.since = now;   // the clock starts on the first card
  card.up = true;
  if (game.first === null) { game.first = index; return "first"; }

  const other = game.cards[game.first];
  const pair = [game.first, index];
  game.first = null;
  game.turns++;
  if (other.face !== card.face) {
    game.miss = pair;
    game.missUntil = now + MISS_MS;
    return "miss";
  }
  other.found = card.found = true;
  game.found++;
  if (game.found < game.cards.length / 2) return "match";
  game.done = true;
  game.banked = elapsed(game, now);
  game.since = null;
  return "done";
}

// Fewer turns is better; with the same turns, less time is better.
function isBetter(result, best) {
  if (!best) return true;
  return result.turns < best.turns || (result.turns === best.turns && result.ms < best.ms);
}

function timeText(ms) {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
}

function tidyBest(saved) {
  const out = {};
  if (!saved || typeof saved !== "object") return out;
  SIZES.forEach((size) => {
    const b = saved[size.id];
    if (b && Number.isInteger(b.turns) && b.turns >= pairsIn(size) && typeof b.ms === "number" && b.ms >= 0) out[size.id] = { turns: b.turns, ms: b.ms };
  });
  return out;
}

export const rules = { SIZES, FACES, MISS_MS, sizeById, pairsIn, newGame, elapsed, settle, flip, isBetter, timeText, tidyBest };

// ---------------------------------------------------------------- drawing
const ROWS = 15;
const ROW_CARDS = 3;                 // cards are on rows 3, 5, 7, 9 and 11
const ROW_SAYS = 13, ROW_BUTTONS = 14;
const CARD_W = 4, CARD_GAP = 2;
const FOUND_ALPHA = "rgba(255,255,255,.35)";

let screen = null, timer = null, rng = null;
let game = null;
let view = null;
let best = {};

function freshView() {
  return { says: "", marker: null, newBest: false, paused: false };
}

function deal(sizeId) {
  game = newGame(sizeId, rng);
  view.says = "";
  view.newBest = false;
  view.marker = view.marker === null ? null : 0;
  save(SAVE_SIZE, game.size);
}

// Where card number i is drawn.
function cardSpot(i) {
  const size = sizeById(game.size);
  const width = size.across * CARD_W + (size.across - 1) * CARD_GAP;
  const left = Math.floor((screen.cols - width) / 2);
  return { col: left + (i % size.across) * (CARD_W + CARD_GAP), row: ROW_CARDS + Math.floor(i / size.across) * 2 };
}

function turnCard(i, now) {
  if (!game || view.paused) return;
  const what = flip(game, i, now);
  if (what === "match") view.says = "a pair";
  else if (what === "miss") view.says = "no match";
  else if (what === "first") view.says = "";
  else if (what === "done") {
    const result = { turns: game.turns, ms: game.banked };
    view.newBest = isBetter(result, best[game.size]);
    if (view.newBest) { best[game.size] = result; save(SAVE_BEST, best); }
    view.says = "all " + game.found + " pairs in " + game.turns + " turns and " + timeText(game.banked) + (view.newBest ? ": a new best" : "");
  }
}

function act(name, now) {
  if (view.paused) return;
  if (name === "new") deal(game.size);
  else if (name.indexOf("size:") === 0) deal(name.slice(5));
  else if (name.indexOf("card:") === 0) turnCard(Number(name.slice(5)), now);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (game.miss && now >= game.missUntil) { settle(game); if (view.says === "no match") view.says = ""; }
  draw(now);
}

function draw(now) {
  if (!screen) return;
  const size = sizeById(game.size), total = pairsIn(size);
  screen.clear();
  screen.line(0, "PAIRS", "turns " + game.turns + "   time " + timeText(elapsed(game, now)));
  const b = best[game.size];
  screen.line(1, "found " + game.found + " of " + total, b ? "best " + b.turns + " turns, " + timeText(b.ms) : "no best yet", true);

  game.cards.forEach((card, i) => {
    const { col, row } = cardSpot(i), face = FACES[card.face], marked = view.marker === i;
    const open = marked ? "{" : "[", close = marked ? "}" : "]";
    if (card.found) {
      // A found pair stays face up, drawn faint so the cards left stand out.
      screen.put(col, row, marked ? "{" : " ", marked ? undefined : true);
      screen.put(col + 1, row, face[0], FOUND_ALPHA);
      screen.put(col + 3, row, marked ? "}" : " ", marked ? undefined : true);
    } else if (card.up) {
      screen.put(col, row, open);
      screen.put(col + 1, row, face[0], face[1]);
      screen.put(col + 3, row, close);
    } else {
      screen.put(col, row, open + "  " + close, !marked);
    }
    screen.area("card:" + i, col, row, CARD_W);
  });

  const says = view.paused ? "waiting for you to come back to the desktop"
    : view.says || (game.turns === 0 && game.first === null ? "turn over two cards. find every pair" : "");
  screen.put(0, ROW_SAYS, says, !game.done);

  let col = 0;
  screen.button("new", col, ROW_BUTTONS, "[new game]"); col += 12;
  SIZES.forEach((s) => {
    const text = s.id === game.size ? "[" + s.id + "]" : " " + s.id + " ";
    screen.button("size:" + s.id, col, ROW_BUTTONS, text, s.id !== game.size);
    col += text.length + 1;
  });
  screen.flush();
}

export const pairs = {
  id: "pairs",
  title: "Pairs",
  rows: ROWS,
  rules,

  start(root) {
    rng = fresh();
    best = tidyBest(load(SAVE_BEST, null));
    view = freshView();
    game = newGame(sizeById(load(SAVE_SIZE, "small")).id, rng);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      if (name) { if (name.indexOf("card:") === 0) view.marker = null; act(name, Date.now()); }
      draw(Date.now());
    });
    timer = setInterval(tick, 200);
    draw(Date.now());
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the clock stops, and any card that is face up
  // without its partner goes back down, so nothing can be studied.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    if (game.since !== null) { game.banked = elapsed(game, now); game.since = null; }
    settle(game);
    if (game.first !== null) { game.cards[game.first].up = false; game.first = null; }
    view.paused = true;
    draw(now);
  },

  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    view.says = "";
    // The clock carries on only if a game was under way.
    if (!game.done && (game.turns > 0 || game.banked > 0)) game.since = now;
    timer = setInterval(tick, 200);
    draw(now);
  },

  // The arrows move a marker and Space or Enter turns that card.
  // N deals a new game. 1, 2 and 3 choose small, medium and large.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now(), size = sizeById(game.size), count = game.cards.length;
    if (name === "left" || name === "right" || name === "up" || name === "down") {
      if (view.marker === null) view.marker = 0;
      else {
        const x = view.marker % size.across, y = Math.floor(view.marker / size.across);
        const nx = name === "left" ? (x + size.across - 1) % size.across : name === "right" ? (x + 1) % size.across : x;
        const ny = name === "up" ? (y + size.down - 1) % size.down : name === "down" ? (y + 1) % size.down : y;
        view.marker = Math.min(count - 1, ny * size.across + nx);
      }
    } else if (name === "space" || name === "enter") {
      if (game.done) act("new", now);
      else { if (view.marker === null) view.marker = 0; act("card:" + view.marker, now); }
    } else if (name === "n") act("new", now);
    else if (name >= "1" && name <= String(SIZES.length)) act("size:" + SIZES[Number(name) - 1].id, now);
    draw(now);
  },

  peek: () => ({ game, view, screen, tick, timer, best }),
};
