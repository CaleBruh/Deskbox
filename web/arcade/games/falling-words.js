// Falling Words: a typing game made of text.
//
// Words drop slowly down the screen, a few at a time. Type a word's letters
// to shoot it. The first letter you type locks on to the lowest word that
// starts with that letter; the letters you have typed turn into bright
// capitals; the last letter clears the word. A wrong letter does nothing,
// but it is counted, and the end of the run says how accurate you were. A
// word that reaches the ground costs one of three lives. The words get
// longer and fall faster as the score grows. The left arrow lets go of the
// word you are locked on to.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "fallingWordsBest_v1";   // { score, wpm }
const SAVE_RUN = "fallingWordsRun_v1";     // a run that was hidden part-way

// ------------------------------------------------------------------ words
// Ordinary words of 3 to 8 letters, written for this game.
const WORDS = (
  "ant arm bag bed box bus cap cat cow cup day dog ear egg eye fan fox gap hat hen " +
  "ice ink jam jar key kit leg lid map mud net nut oak owl pan pen pig rag rug sea " +
  "sun tap tin toy van web wig yak zip " +
  "acre aunt bake bell bird boat book cake camp coin corn desk dish door drum duck " +
  "edge farm fish flag frog gate gift goat hand hill home idea iron jump kite knee " +
  "lake lamp leaf lion milk moon nail nest nose oven page park pond quiz rain ring " +
  "road rope sail salt ship snow soap star tent tree unit vase wall wave wind wolf " +
  "wool yard yarn zone " +
  "apple arrow beach bread brick brush candy chair cloud clock dance dream eagle " +
  "earth field flame floor fruit glass grape grass green heart honey horse house " +
  "igloo juice kayak knife lemon light lunch maple mouse music night north ocean " +
  "onion paint paper peach piano plant queen quilt radio river round salad sheep " +
  "shirt snail spoon stone storm table tiger toast train uncle video voice water " +
  "whale wheel world youth zebra " +
  "anchor animal autumn basket bottle bridge button candle carrot castle cheese " +
  "circle cotton dinner doctor dragon engine family farmer flower forest friend " +
  "garden guitar hammer helmet island jacket jungle kettle kitten ladder letter " +
  "marble market mirror monkey napkin needle number orange oyster parrot pencil " +
  "pillow planet pocket puzzle rabbit rocket saddle school silver spider spring " +
  "square stream summer tomato tunnel turtle valley violin walnut window winter " +
  "wizard yellow zipper " +
  "airport balloon blanket cabinet captain chicken compass cottage cushion diamond " +
  "dolphin drawing evening feather fishing gallery giraffe holiday journey kitchen " +
  "lantern library machine morning mustard natural network orchard painter pancake " +
  "penguin picture pumpkin pyramid quarter rainbow sailing seaside shelter station " +
  "teacher thunder tractor uniform village volcano weather whisper " +
  "alphabet aquarium backpack birthday blizzard building calendar campfire carriage " +
  "children daylight dinosaur doorbell elephant envelope exercise festival firewood " +
  "fountain gardener goldfish handbook hospital interval inventor junction keyboard " +
  "kangaroo language lemonade mountain mushroom necklace notebook ornament overcoat " +
  "painting paradise platform postcard question raincoat sandwich scissors shoulder " +
  "snowball squirrel starfish sunshine teaspoon tomorrow triangle umbrella vineyard " +
  "windmill woodland workshop"
).split(" ");
const IS_WORD = new Set(WORDS);

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 14;              // what you can see; the last row is the ground
const LIVES = 3;
const LETTER_POINTS = 10;                // a cleared word scores this for each letter
const FIRST_S = 0.8;                     // how soon the first word comes
const QUICK_S = 0.6;                     // how soon the next comes once the screen is empty
const REST_S = 2.5;                      // a breather after a word lands
const APART = 1.2;                       // rows there must be between one word and the next
const WPM_WORDS = 15;                    // a run must clear this many words for its speed to count as a best
const MOST_WORDS = 9;

// It gets harder as the score grows. The levels come quickly at first and
// more slowly later, so a run finds the speed of the person typing.
const levelAt = (score) => 1 + Math.floor(Math.sqrt(Math.max(0, score) / 70));
const speedAt = (level) => Math.min(3, 0.5 + 0.08 * (level - 1));                // rows a second
const gapAt = (level) => Math.max(0.45, 4.2 * Math.pow(0.9, level - 1));         // seconds between words
const lengthsAt = (level) => [Math.min(5, 3 + Math.floor((level - 1) / 4)), Math.min(8, 4 + Math.floor((level - 1) / 2))];
const mostAt = (level) => Math.min(8, 3 + Math.floor((level - 1) / 2));          // how many at once

function newRun() {
  return { state: "play", score: 0, lives: LIVES, words: [], lock: "", cleared: 0, landed: 0, letters: 0, wrong: 0, time: 0, busy: 0, spawnIn: FIRST_S, recent: [] };
}

// The word you are locked on to, or null. (No two words on screen start
// with the same letter, so the first letter is enough to say which.)
function locked(run) {
  if (!run.lock) return null;
  return run.words.find((w) => w.text[0] === run.lock && w.typed > 0) || null;
}

// Choose a word for now: the right length, a first letter that is not on
// screen already, and not one that was seen a moment ago.
function choose(run, rng) {
  const [lo, hi] = lengthsAt(levelAt(run.score));
  const taken = {};
  run.words.forEach((w) => { taken[w.text[0]] = true; });
  const free = WORDS.filter((w) => !taken[w[0]]);
  let list = free.filter((w) => w.length >= lo && w.length <= hi && !run.recent.includes(w));
  if (!list.length) list = free.filter((w) => w.length >= lo && w.length <= hi);
  if (!list.length) list = free;
  return list.length ? rng.pick(list) : null;
}

// Put a new word at the top, if there is room for one. Gives the word, or
// null if it has to wait.
function spawn(run, rng) {
  if (run.state !== "play") return null;
  if (run.words.length >= mostAt(levelAt(run.score))) return null;
  if (run.words.some((w) => w.y < APART)) return null;      // the last one has not moved out of the way yet
  const text = choose(run, rng);
  if (!text) return null;
  // One column is kept free at each side, for the mark that shows the lock.
  const word = { text, x: 1 + rng.int(WIDE - text.length - 1), y: 0, typed: 0 };
  run.words.push(word);
  run.recent.push(text);
  if (run.recent.length > 30) run.recent.shift();
  return word;
}

// A letter is typed. Gives "lock" (a new word is locked on to), "hit" (the
// next letter of it), "clear" (the word is finished), "wrong", or "none".
function type(run, letter) {
  if (run.state !== "play" || typeof letter !== "string" || !/^[a-z]$/.test(letter)) return "none";
  let word = locked(run);
  if (!word) {
    run.words.forEach((w) => { if (w.text[0] === letter && (!word || w.y > word.y)) word = w; });
    if (!word) { run.wrong++; return "wrong"; }
    run.words.forEach((w) => { w.typed = 0; });
    run.lock = letter;
    word.typed = 1;
    run.letters++;
    return "lock";
  }
  if (word.text[word.typed] !== letter) { run.wrong++; return "wrong"; }
  word.typed++;
  run.letters++;
  if (word.typed < word.text.length) return "hit";
  const points = LETTER_POINTS * word.text.length;
  run.words = run.words.filter((w) => w !== word);
  run.lock = "";
  run.cleared++;
  run.score += points;
  run.last = { text: word.text, x: word.x, y: word.y, points };
  if (!run.words.length) run.spawnIn = Math.min(run.spawnIn, QUICK_S);
  return "clear";
}

// Let go of the word you are locked on to. What you typed of it is lost.
function release(run) {
  const word = locked(run);
  run.lock = "";
  if (!word) return false;
  word.typed = 0;
  return true;
}

// A short time passes (seconds). Gives a list of what happened:
// "landed:<word>" and "over".
function step(run, seconds, rng) {
  const events = [];
  if (run.state !== "play") return events;
  const level = levelAt(run.score), fall = speedAt(level) * seconds;
  run.time += seconds;
  if (run.words.length) run.busy += seconds;
  run.words.forEach((w) => { w.y += fall; });
  const down = run.words.filter((w) => w.y >= HIGH - 1);
  if (down.length) {
    run.words = run.words.filter((w) => w.y < HIGH - 1);
    down.forEach((w) => {
      if (run.lock === w.text[0]) run.lock = "";
      run.lives--;
      run.landed++;
      run.fell = { text: w.text, x: w.x };
      events.push("landed:" + w.text);
    });
    run.spawnIn = Math.max(run.spawnIn, REST_S);
    if (run.lives <= 0) { run.lives = 0; run.state = "over"; run.lock = ""; events.push("over"); return events; }
  }
  run.spawnIn -= seconds;
  if (run.spawnIn <= 0) run.spawnIn = spawn(run, rng) ? gapAt(level) : 0;
  return events;
}

// How fast and how well the run was typed. A "word" is five letters, as
// typing speeds are always counted. Only the time there was something to
// type is counted, so waiting for the next word does not slow you down.
function wpm(run) {
  if (run.busy < 1 || run.letters < 1) return 0;
  return Math.min(999, Math.round((run.letters / 5) / (run.busy / 60)));
}
function accuracy(run) {
  const all = run.letters + run.wrong;
  return all > 0 ? Math.round((100 * run.letters) / all) : 100;
}

const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const num = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi;

// A saved run made safe to use (or null if it cannot be).
function tidyRun(saved) {
  if (!saved || typeof saved !== "object" || saved.state !== "play") return null;
  if (!whole(saved.score, 0, 1e9) || !whole(saved.lives, 1, LIVES)) return null;
  if (!Array.isArray(saved.words) || saved.words.length > MOST_WORDS) return null;
  const words = [], firsts = {};
  for (const w of saved.words) {
    if (!w || typeof w.text !== "string" || !IS_WORD.has(w.text) || firsts[w.text[0]]) return null;
    if (!whole(w.x, 1, WIDE - w.text.length - 1) || !num(w.y, 0, HIGH - 1) || w.y >= HIGH - 1) return null;
    firsts[w.text[0]] = true;
    words.push({ text: w.text, x: w.x, y: w.y, typed: whole(w.typed, 0, w.text.length - 1) ? w.typed : 0 });
  }
  const count = (v) => (whole(v, 0, 1e9) ? v : 0), time = (v) => (num(v, 0, 1e9) ? v : 0);
  const run = {
    state: "play", score: saved.score, lives: saved.lives, words, lock: "",
    cleared: count(saved.cleared), landed: count(saved.landed), letters: count(saved.letters), wrong: count(saved.wrong),
    time: time(saved.time), busy: time(saved.busy),
    spawnIn: num(saved.spawnIn, 0, 10) ? saved.spawnIn : gapAt(levelAt(saved.score)),
    recent: words.map((w) => w.text),
  };
  // Only the word that is locked on to may have letters typed.
  const held = typeof saved.lock === "string" ? words.find((w) => w.text[0] === saved.lock && w.typed > 0) : null;
  words.forEach((w) => { if (w !== held) w.typed = 0; });
  if (held) run.lock = held.text[0];
  return run;
}

// The saved bests made safe to use.
function tidyBest(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  return { score: whole(s.score, 0, 1e9) ? s.score : 0, wpm: whole(s.wpm, 0, 999) ? s.wpm : 0 };
}

// The right key to press next: the next letter of the locked word, or the
// first letter of the lowest word. null if there is nothing to type.
function nextKey(run) {
  if (run.state !== "play") return null;
  const word = locked(run);
  if (word) return word.text[word.typed];
  let low = null;
  run.words.forEach((w) => { if (!low || w.y > low.y) low = w; });
  return low ? low.text[0] : null;
}

// A simple typist, for the tests: it goes for the lowest word. "errors" is
// how often it hits a wrong key (0.1 is one key in ten). Gives the key it
// presses, or null if there is nothing to type. How fast it types is up to
// whoever calls it.
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
function typist(run, rng, errors = 0) {
  const right = nextKey(run);
  if (!right) return null;
  if (rng.next() >= errors) return right;
  let wrong = right;
  while (wrong === right) wrong = LETTERS[rng.int(26)];
  return wrong;
}

// What the game says under the picture, and the word on its button.
function say(mode, run, info = {}) {
  if (mode === "idle") return { says: "type each word before it reaches the ground", button: "start", extra: "" };
  if (mode === "wait") return { says: "stopped. press Space to carry on", button: "carry on", extra: "" };
  if (mode === "over") {
    const extra = info.newScore && info.newSpeed ? "a new best score and speed" : info.newScore ? "a new best score" : info.newSpeed ? "a new best speed" : "";
    return { says: "the run is over: " + run.cleared + (run.cleared === 1 ? " word, " : " words, ") + wpm(run) + " wpm, " + accuracy(run) + "% right", button: "again", extra };
  }
  if (info.landed) return { says: '"' + info.landed + '" landed. ' + run.lives + (run.lives === 1 ? " life left" : " lives left"), button: "", extra: "" };
  if (run.lock) return { says: "keep typing. left arrow: let go of the word", button: "", extra: "" };
  return { says: "type a word's letters to shoot it down", button: "", extra: "" };
}

export const rules = {
  WORDS, WIDE, HIGH, LIVES, LETTER_POINTS, FIRST_S, QUICK_S, REST_S, APART, WPM_WORDS, MOST_WORDS,
  levelAt, speedAt, gapAt, lengthsAt, mostAt, newRun, locked, choose, spawn, type, release, step, wpm, accuracy, tidyRun, tidyBest, nextKey, typist, say,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const ROW_FACTS = 1, FIELD_TOP = 2;      // rows 2 to 15 are the picture
const ROW_SAYS = 16, ROW_BUTTONS = 17;
const TYPED = "#ffd84d", GOOD = "#9be27a", BAD = "#ff9a4d", LOST = "#ff6470";
const NEAR = 3;                          // a word this close to the ground is shown in orange
const TICK_MS = 30, AGAIN_AFTER_MS = 600, NOTE_MS = 2500, POP_MS = 600;

let screen = null, timer = null, rng = null;
let run = null;
let view = null;
let best = { score: 0, wpm: 0 };

// mode: "idle" before the first run, "play", "wait" (stopped until you
// press again) or "over".
function freshView(now) {
  return { mode: "idle", lastTick: now, newScore: false, newSpeed: false, held: {}, overAt: 0, landed: "", noteUntil: 0, pops: [] };
}

function begin(now) {
  run = newRun();
  view.mode = "play";
  view.lastTick = now;
  view.newScore = false; view.newSpeed = false;
  view.landed = ""; view.noteUntil = 0; view.pops = [];
}

// The run is over: keep the score and the speed if they are the best.
function finish(now) {
  view.mode = "over";
  view.overAt = now;
  const speed = wpm(run);
  if (run.score > best.score) { best.score = run.score; view.newScore = true; }
  if (run.cleared >= WPM_WORDS && speed > best.wpm) { best.wpm = speed; view.newSpeed = true; }
  if (view.newScore || view.newSpeed) save(SAVE_BEST, best);
  save(SAVE_RUN, null);
}

// Start, start again, or carry on. Not straight after a run ends, so a key
// pressed a moment too late does not throw the result away.
function go(now) {
  if (view.mode === "idle" || (view.mode === "over" && now - view.overAt >= AGAIN_AFTER_MS)) begin(now);
  else if (view.mode === "wait") { view.mode = "play"; view.lastTick = now; }
}

function tick() {
  if (!screen) return;
  const now = Date.now();
  if (view.mode === "play") {
    // Never try to catch up more than a tenth of a second after a stall.
    const events = step(run, Math.min(100, now - view.lastTick) / 1000, rng);
    events.forEach((e) => {
      if (e.indexOf("landed:") === 0) {
        // The word shows on the ground for a moment, in red.
        view.landed = e.slice(7); view.noteUntil = now + NOTE_MS;
        view.pops.push({ x: run.fell.x, row: HIGH - 1, text: run.fell.text, colour: LOST, until: now + 2 * POP_MS });
      }
      else if (e === "over") finish(now);
    });
  }
  view.lastTick = now;
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "FALLING WORDS", "score " + run.score + "   best " + best.score);

  // Lives: a star for each one left, a dash for each one lost.
  screen.put(0, ROW_FACTS, "lives", true);
  screen.put(6, ROW_FACTS, "*".repeat(run.lives), run.lives === 1 ? BAD : false);
  screen.put(6 + run.lives, ROW_FACTS, "-".repeat(LIVES - run.lives), true);
  if (run.letters > 0 && run.busy >= 3) screen.put(12, ROW_FACTS, "wpm " + wpm(run), true);
  if (run.cleared > 0) screen.put(22, ROW_FACTS, "words " + run.cleared, true);
  const level = "level " + levelAt(run.score);
  screen.put(screen.cols - level.length, ROW_FACTS, level, true);

  // The ground, then the words. A locked word has a mark beside it, and the
  // letters typed so far are bright capitals.
  screen.put(0, FIELD_TOP + HIGH - 1, "_".repeat(WIDE), true);
  view.pops = view.pops.filter((p) => now < p.until);
  view.pops.forEach((p) => screen.put(p.x, FIELD_TOP + p.row, p.text, p.colour));
  const held = locked(run);
  run.words.forEach((w) => {
    const row = Math.min(HIGH - 2, Math.floor(w.y)), low = row >= HIGH - 1 - NEAR;
    screen.put(w.x, FIELD_TOP + row, w.text, low ? BAD : false);
    if (w === held) {
      screen.put(w.x, FIELD_TOP + row, w.text.slice(0, w.typed).toUpperCase(), TYPED);
      screen.put(w.x - 1, FIELD_TOP + row, ">", TYPED);
    }
  });
  // Anywhere in the picture can be clicked to start or carry on.
  screen.area("field", 0, FIELD_TOP, WIDE, HIGH);

  const words = say(view.mode, run, { landed: now < view.noteUntil ? view.landed : "", newScore: view.newScore, newSpeed: view.newSpeed });
  screen.put(0, ROW_SAYS, words.says.slice(0, screen.cols), view.mode === "play" && now >= view.noteUntil);
  if (words.button) screen.button("start", 0, ROW_BUTTONS, "[" + words.button + "]");
  if (words.extra) screen.put(14, ROW_BUTTONS, words.extra, GOOD);
  else if (view.mode !== "play" && best.wpm > 0) screen.put(14, ROW_BUTTONS, "best speed " + best.wpm + " wpm", true);
  screen.flush();
}

export const fallingWords = {
  id: "falling-words",
  title: "Falling Words",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    best = tidyBest(load(SAVE_BEST, null));
    view = freshView(now);
    // A run that was hidden part-way waits where it was left.
    run = tidyRun(load(SAVE_RUN, null));
    if (run) view.mode = "wait";
    else run = newRun();
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const at = Date.now();
      if (name === "start" || name === "field") go(at);
      draw(at);
    });
    timer = setInterval(tick, TICK_MS);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    // Keep a run that is under way, so it can be carried on next time.
    if (run && view && (view.mode === "play" || view.mode === "wait")) save(SAVE_RUN, run);
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the words stop where they are and wait.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    view.held = {};
    if (view.mode === "play") { view.mode = "wait"; save(SAVE_RUN, run); }
    draw(Date.now());
  },

  resume() {
    if (!screen || timer) return;
    view.lastTick = Date.now();
    view.held = {};
    timer = setInterval(tick, TICK_MS);
    draw(Date.now());
  },

  // A letter types. The left arrow lets go of the word. Space or Enter
  // starts, starts again and carries on. A key that is held down counts
  // once.
  key(name) {
    if (!screen) return;
    const now = Date.now();
    if (view.held[name]) return;
    view.held[name] = true;
    if (name === "space" || name === "enter") go(now);
    else if (view.mode === "play") {
      if (name === "left") release(run);
      else if (/^[a-z]$/.test(name)) {
        const what = type(run, name);
        if (what === "clear") view.pops.push({ x: run.last.x, row: Math.min(HIGH - 2, Math.floor(run.last.y)), text: "+" + run.last.points, colour: GOOD, until: now + POP_MS });
      }
    }
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  peek: () => ({ run, view, screen, tick, timer, best }),
};
