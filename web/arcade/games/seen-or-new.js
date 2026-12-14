// Seen or New: a memory game made of words.
//
// Words appear one at a time. For each one, say whether it has already
// appeared in this run ("seen") or not ("new"). About four words in ten are
// repeats, and some of them come back after a long time. Three wrong
// answers end the run. The score is the number of right answers.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "seenOrNewBest_v1";   // the most right answers in one run
const SAVE_RUN = "seenOrNewRun_v1";     // a run that was put away part-way

// ------------------------------------------------------------------ rules

// The words. Ordinary ones, 4 to 8 letters, each here once.
const WORDS = (
  "river mountain forest meadow valley island desert canyon glacier volcano " +
  "lagoon prairie swamp cliff cave beach shore pond lake stream " +
  "brook hill ridge field garden orchard jungle tundra reef thunder " +
  "rain snow frost breeze storm cloud mist hail sleet drizzle " +
  "sunshine rainbow blizzard shadow twilight sunrise sunset morning evening midnight " +
  "autumn winter spring summer tiger zebra rabbit squirrel badger otter " +
  "beaver falcon sparrow pigeon parrot penguin dolphin whale salmon trout " +
  "lizard turtle spider beetle cricket donkey camel giraffe monkey panda " +
  "koala walrus heron goose moose hamster kitten puppy pony lamb " +
  "goat sheep wolf bear deer frog toad crab snail moth " +
  "wasp hornet lobster octopus ostrich raccoon hedgehog antelope buffalo bread " +
  "butter cheese honey pepper sugar pasta noodle carrot potato tomato " +
  "onion garlic celery spinach lettuce cabbage pumpkin melon lemon orange " +
  "banana cherry peach plum grape apple mango walnut almond peanut " +
  "biscuit cookie muffin pancake waffle sandwich omelet yogurt cereal pickle " +
  "mustard vinegar cinnamon ginger vanilla pudding custard toffee popcorn kitchen " +
  "bedroom attic cellar garage balcony window doorway chimney ceiling carpet " +
  "curtain cushion pillow blanket mattress mirror candle lantern shelf drawer " +
  "cupboard closet table chair bench stool sofa couch ladder bucket " +
  "basket kettle teapot saucer plate spoon fork knife napkin towel " +
  "sponge broom hammer wrench pliers chisel shovel rake anvil jacket " +
  "sweater trousers sandal slipper mitten glove scarf button zipper pocket " +
  "collar sleeve apron helmet ribbon necklace bracelet bicycle tractor trolley " +
  "wagon canoe kayak ferry anchor compass luggage suitcase ticket passport " +
  "tunnel bridge station airport runway rocket planet comet galaxy orbit " +
  "meteor engine pedal wheel saddle journey voyage harbor paper pencil " +
  "crayon marker eraser ruler notebook envelope stamp parcel puzzle marble " +
  "domino checkers kite balloon whistle trumpet violin guitar piano drum " +
  "flute banjo melody rhythm chorus story poem riddle secret legend " +
  "castle tower palace temple museum library theater market bakery village " +
  "cottage cabin barn fence gate path road street corner signal " +
  "statue fountain plaza picnic parade festival holiday birthday present circle " +
  "square triangle pattern purple yellow silver golden copper bronze crystal " +
  "diamond emerald pebble boulder gravel cement timber lumber plank barrel " +
  "bottle flask goblet pitcher thimble needle thread fabric cotton velvet " +
  "linen wool leather feather whisker antler tusk shell coral pearl " +
  "amber gentle quiet bright clever curious eager humble jolly lively " +
  "patient steady sturdy tender wander whisper giggle wiggle gallop tumble " +
  "scatter gather borrow follow listen travel explore discover imagine remember " +
  "wonder build carry climb dance dream float juggle paint polish " +
  "repair sketch stretch sweep weave"
).split(" ");

const LIVES = 3;
const REPEAT_SHARE = 0.4;   // about four words in ten have been seen before
const NEAR = 10;            // "not long ago" means one of the last 10 words
const RIGHT_MS = 450;       // how long "right" shows before the next word
const WRONG_MS = 1700;      // a wrong answer shows longer, so it can be read

// A list with each thing in it once, in the order it first appears.
function once(list) {
  const out = [], have = {};
  list.forEach((v) => { if (!have[v]) { have[v] = true; out.push(v); } });
  return out;
}

// A new run. Words are kept as numbers: 5 means WORDS[5].
//   history  every word answered so far, in order (repeats are in it twice)
//   skipped  new words that were on screen when the game was put away:
//            they were not answered, so they are never shown again
//   deck     the words not yet used, shuffled; the next new word is the last
function newRun(rng) {
  return {
    history: [], skipped: [], deck: rng.shuffle(WORDS.map((w, i) => i)),
    lives: LIVES, score: 0, streak: 0, longest: 0,
    phase: "idle",     // idle, word, told, over, done, waiting
    current: null,     // the word on screen: { word, seen, ago }
    last: null,        // the word just answered: { word, seen, ago, right }
    until: 0,
  };
}

// Put up the next word. About four times in ten it is one that has been
// seen: half of those from the last few words, half from anywhere in the
// run, so some come back after a long time. The word that was shown last
// is never the very next one. Gives the word, or null when every word has
// been used, which ends the run.
function nextWord(run, rng) {
  const h = run.history;
  const justShown = h.length ? h[h.length - 1] : -1;
  const seen = once(h).filter((w) => w !== justShown);
  let word = -1, ago = 0;
  if (seen.length > 0 && rng.next() < REPEAT_SHARE) {
    const recent = once(h.slice(-NEAR)).filter((w) => w !== justShown);
    word = recent.length > 0 && rng.next() < 0.5 ? rng.pick(recent) : rng.pick(seen);
    ago = h.length - h.lastIndexOf(word);
  } else {
    if (run.deck.length === 0) { run.current = null; run.phase = "done"; return null; }
    word = run.deck.pop();
  }
  run.current = { word, seen: ago > 0, ago };
  run.phase = "word";
  return run.current;
}

// Start a run: the first word goes up.
function begin(run, rng) {
  if (run.phase !== "idle") return null;
  return nextWord(run, rng);
}

// The player answers: saysSeen is true for "seen", false for "new".
// Gives "right", "wrong" or "ignored".
function answer(run, saysSeen, now) {
  if (run.phase !== "word" || !run.current) return "ignored";
  const c = run.current, right = !!saysSeen === c.seen;
  run.history.push(c.word);
  run.last = { word: c.word, seen: c.seen, ago: c.ago, right };
  run.current = null;
  if (right) {
    run.score++;
    run.streak++;
    run.longest = Math.max(run.longest, run.streak);
  } else {
    run.lives--;
    run.streak = 0;
  }
  run.phase = "told";
  run.until = now + (right ? RIGHT_MS : WRONG_MS);
  return right ? "right" : "wrong";
}

// Move on once the answer has been shown for long enough. Gives "next",
// "over", "done", or null if nothing changed.
function advance(run, now, rng) {
  if (run.phase !== "told" || now < run.until) return null;
  if (run.lives <= 0) { run.phase = "over"; return "over"; }
  return nextWord(run, rng) ? "next" : "done";
}

// The game is being paused or closed. A word left on screen cannot be
// answered fairly later, so it is taken away and not counted. If it was a
// new word it goes on the skipped list, so it never comes back as "new"
// after the player has already looked at it. Gives the new phase.
function settle(run) {
  if (run.phase === "word") {
    if (run.current && !run.current.seen) run.skipped.push(run.current.word);
    run.current = null;
    run.phase = "waiting";
  } else if (run.phase === "told") {
    run.phase = run.lives <= 0 ? "over" : "waiting";
  }
  return run.phase;
}

// Carry on after a pause: the next word goes up.
function carryOn(run, rng) {
  if (run.phase !== "waiting") return null;
  return nextWord(run, rng);
}

// What is worth keeping of a run, or null if there is no run to keep. It
// is the same whether or not settle() has been called yet.
function runToSave(run) {
  if (["word", "told", "waiting"].indexOf(run.phase) < 0 || run.lives <= 0) return null;
  const skipped = run.skipped.slice();
  if (run.phase === "word" && run.current && !run.current.seen) skipped.push(run.current.word);
  return { history: run.history.slice(), skipped, lives: run.lives, score: run.score, streak: run.streak, longest: run.longest };
}

// A kept run, checked all over, waiting to carry on. Null if it is no good.
// The words not yet used are shuffled again.
function runFromSave(saved, rng) {
  if (!saved || typeof saved !== "object") return null;
  const isWord = (v) => Number.isInteger(v) && v >= 0 && v < WORDS.length;
  const h = saved.history, sk = saved.skipped;
  if (!Array.isArray(h) || !Array.isArray(sk) || h.length > WORDS.length * 4 || sk.length > WORDS.length) return null;
  if (!h.every(isWord) || !sk.every(isWord)) return null;
  if (once(sk).length !== sk.length || sk.some((w) => h.indexOf(w) >= 0)) return null;
  const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!whole(saved.lives, 1, LIVES) || !whole(saved.score, 0, h.length)) return null;
  // Every answer was either right (a point) or wrong (a life).
  if (h.length - saved.score !== LIVES - saved.lives) return null;
  const run = newRun(rng);
  const gone = {};
  h.concat(sk).forEach((w) => { gone[w] = true; });
  run.deck = run.deck.filter((w) => !gone[w]);
  run.history = h.slice();
  run.skipped = sk.slice();
  run.lives = saved.lives;
  run.score = saved.score;
  run.streak = whole(saved.streak, 0, saved.score) ? saved.streak : 0;
  run.longest = whole(saved.longest, run.streak, saved.score) ? saved.longest : run.streak;
  run.phase = "waiting";
  return run;
}

// The saved best is a whole number, and nothing else will do.
function tidyBest(saved) {
  return Number.isInteger(saved) && saved > 0 ? Math.min(saved, WORDS.length * 4) : 0;
}

// The one line that says what is going on.
function say(run, newBest) {
  if (run.phase === "idle") return "have you seen each word before in this run?";
  if (run.phase === "word") return run.history.length === 0 ? "the first word is always new" : "";
  if (run.phase === "told" && run.last) {
    const l = run.last, name = '"' + WORDS[l.word] + '"';
    if (l.seen) return (l.right ? "right" : "wrong") + ": you saw " + name + " " + l.ago + " words ago";
    return (l.right ? "right: " : "wrong: ") + name + (l.right ? " is new" : " was new");
  }
  if (run.phase === "over") return "the run is over: " + run.score + " right" + (newBest ? ", a new best" : "");
  if (run.phase === "done") return "every word used: " + run.score + " right" + (newBest ? ", a new best" : "");
  if (run.phase === "waiting") return "carrying on with the next word";
  return "";
}

export const rules = {
  WORDS, LIVES, REPEAT_SHARE, NEAR, RIGHT_MS, WRONG_MS,
  once, newRun, nextWord, begin, answer, advance, settle, carryOn, runToSave, runFromSave, tidyBest, say,
};

// ------------------------------------------------------------ the screen

const ROWS = 9;
const ROW_WORD = 3, ROW_SAYS = 5, ROW_BUTTONS = 7, ROW_HELP = 8;
const COL_NEW = 9, COL_SEEN = 33;      // where the two answer words are
const GREEN = "#9be27a", RED = "#ff6470";
const TICK_MS = 100;

let screen = null, timer = null, rng = null;
let run = null, view = null;
let best = 0;

function freshView() {
  // "dropped" is true when a word was on screen at the moment of a pause.
  return { paused: false, dropped: false, newBest: false, held: {} };
}

const inRun = () => run.phase === "word" || run.phase === "told" || run.phase === "waiting";

// Keep the run as it stands, or wipe the saved one if there is none.
function keep() {
  save(SAVE_RUN, runToSave(run));
}

function startRun() {
  run = newRun(rng);
  view.newBest = false;
  begin(run, rng);
  keep();
}

function give(saysSeen, now) {
  const result = answer(run, saysSeen, now);
  if (result === "ignored") return;
  if (run.score > best) { best = run.score; view.newBest = true; save(SAVE_BEST, best); }
  keep();
}

// A named thing was clicked, or its key was pressed.
function act(name, now) {
  if (view.paused || !name) return;
  if (name === "new") give(false, now);
  else if (name === "seen") give(true, now);
  else if (name === "start" && !inRun()) startRun();
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  const what = advance(run, now, rng);
  if (what === "over" || what === "done") keep();
  draw();
}

function draw() {
  if (!screen) return;
  screen.clear();
  screen.line(0, "SEEN OR NEW", "score " + run.score + "   best " + best);
  const lives = "*".repeat(Math.max(0, run.lives)) + "-".repeat(LIVES - Math.max(0, run.lives));
  screen.line(1, "lives " + lives, "streak " + run.streak + "   word " + (run.history.length + (run.phase === "word" ? 1 : 0)), true);
  screen.put(6, 1, lives);

  // The word, with its letters spaced out so it is easy to read.
  const shown = run.phase === "word" && run.current ? run.current.word : run.phase === "told" && run.last ? run.last.word : -1;
  if (shown >= 0 && !view.paused) {
    const text = WORDS[shown].split("").join(" ");
    screen.put(Math.floor((screen.cols - text.length) / 2), ROW_WORD, text, run.phase === "told");
  }

  if (view.paused) {
    screen.line(ROW_SAYS, "PAUSED", "until you are back on the desktop");
    if (view.dropped) screen.put(8, ROW_HELP, "the word on screen was not counted", true);
  } else {
    const says = say(run, view.newBest);
    let look = true;       // dim, unless it is an answer or the end
    if (run.phase === "told" && run.last) look = run.last.right ? GREEN : RED;
    if (run.phase === "over" || run.phase === "done") look = false;
    screen.put(Math.floor((screen.cols - says.length) / 2), ROW_SAYS, says, look);
  }

  if (view.paused) {
    // No buttons while paused: nothing can be answered.
  } else if (inRun()) {
    const off = run.phase !== "word";
    screen.button("new", COL_NEW, ROW_BUTTONS, "[ new ]", off);
    screen.button("seen", COL_SEEN, ROW_BUTTONS, "[ seen ]", off);
    screen.put(COL_NEW - 1, ROW_HELP, "left or n", true);
    screen.put(COL_SEEN - 1, ROW_HELP, "right or s", true);
  } else {
    const word = run.phase === "idle" ? "[start]" : "[again]";
    screen.button("start", Math.floor((screen.cols - word.length) / 2), ROW_BUTTONS, word);
    screen.put(17, ROW_HELP, "space or enter", true);
  }
  screen.flush();
}

export const seenOrNew = {
  id: "seen-or-new",
  title: "Seen or New",
  rows: ROWS,
  rules,

  start(root) {
    rng = fresh();
    view = freshView();
    best = tidyBest(load(SAVE_BEST, 0));
    // A run that was put away carries on with the next word. The word that
    // was on screen when it was put away is not counted.
    const kept = runFromSave(load(SAVE_RUN, null), rng);
    if (kept) { run = kept; carryOn(run, rng); keep(); }
    else run = newRun(rng);
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { act(name, Date.now()); draw(); });
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (run && screen) { keep(); settle(run); }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The word is taken down and not counted.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    keep();
    view.dropped = run.phase === "word";
    settle(run);
    view.paused = true;
    view.held = {};
    draw();
  },

  // You are back: the next word goes up.
  resume() {
    if (!screen || timer) return;
    view.paused = false;
    view.dropped = false;
    carryOn(run, rng);
    keep();
    timer = setInterval(tick, TICK_MS);
    draw();
  },

  // Left or N says "new", right or S says "seen". Space or Enter starts a
  // run. A key that is held down counts once.
  key(name) {
    if (!screen || view.paused) return;
    if (view.held[name]) return;
    view.held[name] = true;
    const now = Date.now();
    if (name === "left" || name === "n") act("new", now);
    else if (name === "right" || name === "s") act("seen", now);
    else if (name === "space" || name === "enter") act("start", now);
    draw();
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  // Used by the tests to look inside.
  peek: () => ({ run, view, screen, tick, timer, best }),
};
