// The checks for Word Breaker.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time.
  vm.runInContext("Math.random = function () { return 0.42; };", t.sandbox);
  // Count every timer the game starts. It should never start one.
  let intervals = 0;
  t.sandbox.setInterval = () => { intervals++; return intervals; };

  const { wordBreaker: G } = await t.load("arcade/games/word-breaker.js");
  const { dayStamp } = await t.load("arcade/random.js");
  const storage = await t.load("arcade/storage.js");
  const R = G.rules;
  const KEY = "wordBreakerState_v1";
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const DAY_MS = 24 * 60 * 60 * 1000;
  const todayIs = () => dayStamp(new Date(t.clock.now));
  // Marks written as five digits: 2 right place, 1 elsewhere, 0 not in it.
  const M = (answer, guess) => R.marksFor(answer, guess).join("");
  // A round with these guesses already made.
  const played = (answer, words) => R.replay(answer, words);

  // ------------------------------------------------------------ word lists
  t.section("Word Breaker: the word lists");
  const all = R.ANSWERS.concat(R.EXTRAS);
  console.log("     " + R.ANSWERS.length + " answer words, " + R.EXTRAS.length + " further words allowed as guesses");
  t.check("about 400 answer words and about 1500 further words", R.ANSWERS.length >= 380 && R.ANSWERS.length <= 430 && R.EXTRAS.length >= 1400 && R.EXTRAS.length <= 1700);
  t.check("every word is exactly five lowercase letters", all.every((w) => /^[a-z]{5}$/.test(w)), all.filter((w) => !/^[a-z]{5}$/.test(w)).join(" "));
  t.check("no word is repeated in a list or found in both", new Set(R.ANSWERS).size === R.ANSWERS.length && new Set(R.EXTRAS).size === R.EXTRAS.length && new Set(all).size === all.length,
    all.filter((w, i) => all.indexOf(w) !== i).join(" "));
  t.check("no answer is a plural made with s (any ending in s ends in ss or us)", R.ANSWERS.filter((w) => w.endsWith("s")).every((w) => /(ss|us)$/.test(w)), R.ANSWERS.filter((w) => /[^su]s$/.test(w)).join(" "));
  t.check("every answer and every further word can be guessed; anything else cannot",
    all.every(R.isWord) && ["zzzzz", "abcde", "", "ABOUT", "about ", "abou", "aboutt", "qwert", null, 12345, ["about"]].every((w) => !R.isWord(w)));

  // ------------------------------------------------------------ marks
  t.section("Word Breaker: marking a guess");
  t.check("the hidden word itself is all right-place marks", R.ANSWERS.every((w) => M(w, w) === "22222"));
  t.check("letters not in the word get no mark", M("crane", "stout") === "00000");
  t.check("a letter in the word but elsewhere is marked elsewhere", M("alarm", "aroma") === "21011");
  t.check("geese against sheep: the E in place first, then one more E, the third none", M("sheep", "geese") === "01210");
  t.check("geese against eagle: the last E in place; only one other E marked, the first", M("eagle", "geese") === "11002");
  t.check("sassy against chess: three S in the guess, two in the word: one in place, one elsewhere, one none", M("chess", "sassy") === "10020");
  t.check("llama against hello: both L marked elsewhere, both A none", M("hello", "llama") === "11000");
  t.check("tooth against otter: both T elsewhere, one O elsewhere, the second O none", M("otter", "tooth") === "11010");
  t.check("sleep against sheep", M("sheep", "sleep") === "20222");
  // The same rule worked out another way, by counting, over many pairs:
  // right-place marks exactly where the letters agree, and each letter
  // marked (either way) exactly as often as the smaller of its count in
  // the guess and in the word.
  const markRng = t.seeded("marks");
  let markOk = true, markWhy = "";
  for (let n = 0; n < 20000 && markOk; n++) {
    const answer = markRng.pick(R.ANSWERS), guess = markRng.pick(all), marks = R.marksFor(answer, guess);
    for (let i = 0; i < 5; i++) if ((marks[i] === 2) !== (guess[i] === answer[i])) { markOk = false; markWhy = answer + " " + guess; }
    for (const ch of new Set(guess)) {
      const marked = [0, 1, 2, 3, 4].filter((i) => guess[i] === ch && marks[i] > 0).length;
      const want = Math.min(guess.split(ch).length - 1, answer.split(ch).length - 1);
      if (marked !== want) { markOk = false; markWhy = answer + " " + guess; }
      // An elsewhere mark goes to the earlier copies of a letter first.
      const spare = [0, 1, 2, 3, 4].filter((i) => guess[i] === ch && marks[i] !== 2).map((i) => marks[i]);
      if (spare.join("") !== spare.slice().sort().reverse().join("")) { markOk = false; markWhy = answer + " " + guess + " order"; }
    }
  }
  t.check("20000 random pairs: the marks always follow the counting rule", markOk, markWhy);

  // ------------------------------------------------------------ a round
  t.section("Word Breaker: guessing");
  let r = R.newRound("crane");
  t.check("only single letters a to z can be typed, and only five", R.typeLetter(r, "A") === false && R.typeLetter(r, "ab") === false && R.typeLetter(r, "1") === false &&
    "stonex".split("").map((c) => R.typeLetter(r, c)).join() === "true,true,true,true,true,false" && r.entry === "stone");
  t.check("left rubs out one letter at a time, and nothing once empty", R.rubOut(r) && r.entry === "ston" && R.rubOut(r) && R.rubOut(r) && R.rubOut(r) && R.rubOut(r) && r.entry === "" && R.rubOut(r) === false);
  r.entry = "ston";
  t.check("four letters is not a guess", R.submit(r) === "short" && r.guesses.length === 0 && r.entry === "ston");
  r.entry = "stonq";
  t.check("a word not in the list is not a guess, and the letters stay to be mended", R.submit(r) === "unknown" && r.guesses.length === 0 && r.entry === "stonq");
  r.entry = "stone";
  t.check("a word in the list is guessed, marked, and the letters cleared", R.submit(r) === "ok" && r.guesses.length === 1 && r.guesses[0].marks.join("") === "00022" && r.entry === "");
  r.entry = "stone";
  t.check("the same word twice is not a second guess", R.submit(r) === "again" && r.guesses.length === 1);
  r.entry = "crane";
  t.check("guessing the word wins at once", R.submit(r) === "ok" && R.isWon(r) && R.isOver(r) && r.guesses.length === 2);
  t.check("nothing more can be typed or guessed after a win", R.typeLetter(r, "a") === false && R.rubOut(r) === false && R.submit(r) === "over");
  const eight = ["stone", "bloom", "fluid", "maple", "sweet", "pizza", "black", "dough"];
  r = played("crane", eight);
  t.check("eight wrong guesses end the word unsolved, and a ninth is not taken", r && r.guesses.length === 8 && !R.isWon(r) && R.isOver(r) && (r.entry = "crane", R.submit(r)) === "over");
  t.check("the eighth guess can still win", R.isWon(played("crane", eight.slice(0, 7).concat(["crane"]))));
  r = played("chess", ["sassy"]);
  let known = R.knowledge(r);
  t.check("what is known of each letter: S found, A and Y not in it, the rest not known", known.s === 2 && known.a === -1 && known.y === -1 && known.e === 0 && known.c === 0);
  r = played("chess", ["sassy", "dress"]);
  known = R.knowledge(r);
  t.check("a letter marked somewhere is never called absent, and a place found stays found", known.s === 2 && known.e === 2 && known.d === -1 && known.r === -1);
  t.check("a letter that is elsewhere is known to be in the word", R.knowledge(played("alarm", ["aroma"])).r === 1 && R.knowledge(played("alarm", ["aroma"])).o === -1);
  t.check("the hidden word always fits every guess's marks; a word that does not fit is ruled out",
    R.consistent("crane", played("crane", eight).guesses) && !R.consistent("stone", played("crane", ["stone"]).guesses.concat([{ word: "crane", marks: R.marksFor("crane", "crane") }])));

  // ------------------------------------------------------------ days
  t.section("Word Breaker: the daily word");
  t.check("days roll back over months, years and leap days", R.dayBefore("2027-01-01") === "2026-12-31" && R.dayBefore("2024-03-01") === "2024-02-29" && R.dayBefore("2026-03-01") === "2026-02-28" && R.dayBefore("2026-12-14") === "2026-12-13");
  t.check("day numbers go up by one a day, clock changes or not", R.dayNumber("2026-03-29") - R.dayNumber("2026-03-28") === 1 && R.dayNumber("2026-10-26") - R.dayNumber("2026-10-25") === 1 && R.dayNumber("1970-01-02") === 1);
  const days = [];
  for (let n = 0; n < R.ANSWERS.length; n++) {
    const d = new Date(2026, 0, 1 + n);
    days.push(R.dailyWord(dayStamp(d)));
  }
  t.check("the daily word is the same all day and an answer word", R.dailyWord("2026-12-14") === R.dailyWord("2026-12-14") && R.ANSWERS.indexOf(R.dailyWord("2026-12-14")) >= 0);
  t.check("one daily word for every answer before any comes back", new Set(days).size === R.ANSWERS.length && days.every((w) => R.ANSWERS.indexOf(w) >= 0));
  const pRng = t.seeded("practice");
  let avoids = true;
  for (let n = 0; n < 500; n++) { const w = R.pickPractice(pRng, ["crane", "stone"]); if (w === "crane" || w === "stone" || R.ANSWERS.indexOf(w) < 0) avoids = false; }
  t.check("a practice word is an answer word, never today's word or the last one", avoids);

  // ------------------------------------------------------------ counts
  t.section("Word Breaker: the counts");
  let st = R.newStats();
  t.check("a finished word is counted once, and only when finished",
    R.recordDaily(st, "2026-12-10", played("crane", ["stone"])) === false && R.recordDaily(st, "2026-12-10", played("crane", ["stone", "bloom", "crane"])) === true &&
    R.recordDaily(st, "2026-12-10", played("crane", ["crane"])) === false && st.tries.join() === "0,0,1,0,0,0,0,0" && st.streak === 1 && st.longest === 1);
  R.recordDaily(st, "2026-12-11", played("crane", ["crane"]));
  t.check("solved the next day: two days in a row", st.streak === 2 && st.longest === 2 && st.tries[0] === 1 && R.streakOn(st, "2026-12-11") === 2 && R.streakOn(st, "2026-12-12") === 2);
  t.check("a day missed ends the run", R.streakOn(st, "2026-12-13") === 0);
  R.recordDaily(st, "2026-12-13", played("crane", eight));
  t.check("a word not solved counts as missed and ends the run", st.missed === 1 && st.streak === 0 && st.longest === 2 && R.solvedCount(st) === 2 && R.playedCount(st) === 3 && R.streakOn(st, "2026-12-13") === 0);
  R.recordDaily(st, "2026-12-14", played("crane", ["stone", "crane"]));
  t.check("and the next solved day starts a new run", st.streak === 1 && st.longest === 2 && st.tries[1] === 1);
  st = R.newStats();
  R.recordPractice(st, played("crane", ["crane"])); R.recordPractice(st, played("crane", eight));
  t.check("practice words are counted apart from the daily ones", st.practicePlayed === 2 && st.practiceSolved === 1 && R.playedCount(st) === 0);
  t.check("bars are in proportion, at least one long for any count, and never too long",
    R.barWidth(0, 10, 15) === 0 && R.barWidth(1, 100, 15) === 1 && R.barWidth(10, 10, 15) === 15 && R.barWidth(5, 10, 15) === 8 && R.barWidth(1e9, 10, 15) === 15 && R.barWidth(5, 0, 15) === 0 && R.barWidth(NaN, 5, 15) === 0);

  // ------------------------------------------------------------ test players
  t.section("Word Breaker: test players");
  // The player always guesses a word that fits every mark so far, chosen
  // at random among the answer words that do. It plays every answer word.
  const playAll = (pool, seedText) => {
    const rng = t.seeded(seedText), tries = new Array(9).fill(0);
    let solved = 0, total = 0, fair = true;
    for (const answer of R.ANSWERS) {
      const round = R.newRound(answer);
      let left = pool.slice();
      while (!R.isOver(round)) {
        round.entry = rng.pick(left);
        if (R.submit(round) !== "ok") { fair = false; break; }
        const last = round.guesses[round.guesses.length - 1];
        left = left.filter((w) => w !== last.word && R.marksFor(w, last.word).join("") === last.marks.join(""));
        if (left.indexOf(answer) < 0 && !R.isWon(round)) fair = false;     // the answer must never be ruled out
      }
      if (R.isWon(round)) { solved++; total += round.guesses.length; tries[round.guesses.length - 1]++; } else tries[8]++;
    }
    return { solved, mean: total / Math.max(1, solved), tries, fair };
  };
  const easy = playAll(R.ANSWERS, "player"), hard = playAll(R.ANSWERS.concat(R.EXTRAS), "player all");
  const show = (p) => p.solved + " of " + R.ANSWERS.length + " (" + (100 * p.solved / R.ANSWERS.length).toFixed(1) + "%), " + p.mean.toFixed(2) + " tries on average; by tries 1-8: " + p.tries.slice(0, 8).join(" ") + ", missed " + p.tries[8];
  console.log("     guessing among answer words that fit: " + show(easy));
  console.log("     guessing among all allowed words that fit: " + show(hard));
  t.check("a player guessing only words that fit the marks solves at least 95 percent of all answer words in eight tries", easy.fair && easy.solved >= 0.95 * R.ANSWERS.length, show(easy));
  t.check("even guessing from every allowed word, it solves most of them", hard.fair && hard.solved >= 0.8 * R.ANSWERS.length, show(hard));

  // ------------------------------------------------------------ saving
  t.section("Word Breaker: reading a save");
  const day = "2026-12-14", word = R.dailyWord(day);
  const firstTry = R.ANSWERS.find((w) => w !== word);
  const goodSave = {
    mode: "practice", day, daily: { answer: word, guesses: [firstTry], entry: "ab" },
    practice: { answer: "crane", guesses: ["stone", "bloom"], entry: "cra" },
    stats: { tries: [1, 2, 3, 4, 5, 6, 7, 8], missed: 2, streak: 3, longest: 9, lastSolved: "2026-12-13", lastPlayed: "2026-12-13", practiceSolved: 4, practicePlayed: 6 },
  };
  let s = R.tidyState(copy(goodSave), day);
  t.check("today's guesses, the letters typed, the practice word and the counts all come back",
    s.mode === "practice" && s.daily.answer === word && s.daily.guesses.map((g) => g.word).join() === firstTry && s.daily.entry === "ab" &&
    s.practice.answer === "crane" && s.practice.guesses.length === 2 && s.practice.entry === "cra" && s.stats.tries.join() === "1,2,3,4,5,6,7,8" && s.stats.missed === 2 && s.stats.streak === 3 && s.stats.longest === 9 && s.stats.practiceSolved === 4);
  s = R.tidyState(copy(goodSave), "2026-12-15");
  t.check("the next day the daily guesses are dropped and there is a new word, but the counts stay",
    s.daily.answer === R.dailyWord("2026-12-15") && s.daily.guesses.length === 0 && s.daily.entry === "" && s.stats.tries[7] === 8 && s.practice.answer === "crane");
  const mend = (change, onDay) => { const v = copy(goodSave); change(v); return R.tidyState(v, onDay || day); };
  const dropped = [(v) => { v.daily.guesses = ["zzzzz"]; }, (v) => { v.daily.guesses = [word, firstTry]; }, (v) => { v.daily.guesses = new Array(9).fill(firstTry); },
    (v) => { v.daily.guesses = "stone"; }, (v) => { v.daily.guesses = [5]; }, (v) => { v.daily.guesses = [firstTry, firstTry]; }];
  t.check("damaged daily guesses are dropped: unknown words, guesses after a win, too many, repeats", dropped.every((f) => mend(f).daily.guesses.length === 0));
  t.check("a practice word that is not an answer word is dropped", mend((v) => { v.practice.answer = "zzzzz"; }).practice === null && mend((v) => { v.practice.answer = "stone"; v.practice.guesses = ["stone"]; }).practice !== null &&
    mend((v) => { v.practice.answer = "geese"; }).practice === null);
  t.check("typed letters that make no sense are dropped", mend((v) => { v.daily.entry = "ABCDEF"; }).daily.entry === "" && mend((v) => { v.daily.entry = 7; }).daily.entry === "" && mend((v) => { v.practice.entry = "abcdef"; }).practice.entry === "");
  const junkStats = mend((v) => { v.stats = { tries: [-1, "3", 2.5, 1e12, null], missed: -4, streak: 99, longest: "x", lastSolved: "2099-01-01", lastPlayed: "yesterday", practiceSolved: 50, practicePlayed: 3 }; });
  t.check("counts that make no sense become 0 or the most there can be; a day in the future is dropped",
    junkStats.stats.tries.join() === "0,0,0," + R.MOST + ",0,0,0,0" && junkStats.stats.missed === 0 && junkStats.stats.lastSolved === "" && junkStats.stats.streak === 0 && junkStats.stats.lastPlayed === "" && junkStats.stats.practiceSolved === 3);
  t.check("rubbish gives a fresh start on today's word", [null, 7, "x", [], {}, { mode: 4, daily: "x", stats: [] }].every((v) => { const f = R.tidyState(v, day); return f.mode === "daily" && f.daily.answer === word && f.daily.guesses.length === 0 && R.playedCount(f.stats) === 0 && f.practice === null; }));
  s = mend((v) => { v.daily.guesses = [firstTry, word]; v.stats.lastPlayed = "2026-12-13"; });
  t.check("a finished daily word that was somehow not counted is counted when read", s.stats.tries[1] === 3 && s.stats.lastPlayed === day && s.stats.streak === 4);
  s = R.tidyState(R.tidyState(copy(goodSave), day) && copy({ mode: "daily", day, daily: R.roundToSave(played(word, [word])), practice: null, stats: Object.assign(R.newStats(), { tries: [1, 0, 0, 0, 0, 0, 0, 0], lastPlayed: day, lastSolved: day, streak: 1, longest: 1 }) }), day);
  t.check("a word already counted is not counted again", s.stats.tries[0] === 1 && R.isWon(s.daily));

  // ------------------------------------------------------------ the screen
  t.section("Word Breaker: the screen");
  const writes = (g) => sum(g.root.children[0].children.map((line) => line.writes));
  const LETTER_COLS = [4, 8, 12, 16, 20];
  const typeWord = (g, w) => { w.split("").forEach((c) => g.tap(c)); g.tap("enter"); };
  // How many guesses the screen says have been made.
  const triesShown = (g) => { const m = g.row(1).match(/^try (\d) of 8|^solved in (\d)|^not solved/); return !m ? -1 : m[1] ? Number(m[1]) - 1 : m[2] ? Number(m[2]) : 8; };
  // The guesses as the screen shows them: letters, and the marks below.
  const readGuesses = (g) => {
    const out = [];
    for (let k = 0; k < triesShown(g); k++) {
      const row = 3 + 2 * k;
      out.push({ word: LETTER_COLS.map((c) => g.row(row)[c]).join("").toLowerCase(), marks: LETTER_COLS.map((c) => ({ "┃": 2, "•": 1, " ": 0 })[g.row(row + 1)[c]]) });
    }
    return out;
  };
  // A player that reads only the screen: it guesses a word that fits every
  // mark it can see, typing with the letter keys.
  const playOnScreen = (g, pickRng) => {
    let guard = 0;
    while (/^try/.test(g.row(1)) && guard++ < 12) {
      const seen = readGuesses(g);
      const fits = R.ANSWERS.filter((w) => seen.every((x) => x.word !== w) && R.consistent(w, seen));
      typeWord(g, fits.length ? pickRng.pick(fits) : "stone");
    }
    return readGuesses(g);
  };

  t.wipe();
  let g = t.open(G);
  const today = todayIs(), todayWord = R.dailyWord(today);
  t.check("it is 26 rows of 50", G.rows === 26 && g.rows().length === 26 && g.rows().every((row) => row.length === 50));
  t.check("the status line has the name and today's date", g.row(0) === "WORD BREAKER" + " ".repeat(50 - 12 - 21) + "daily word " + today, g.row(0));
  t.check("the second line says which try this is, and the practice count", /^try 1 of 8 +practice 0 of 0 solved$/.test(g.row(1)), g.row(1));
  t.check("eight empty tries, numbered, with a dot for each letter to come", g.row(3).startsWith("1   _   _   _   _   _") && g.row(17).startsWith("8   ·   ·   ·   ·   ·") && g.look(0, 3) === false && g.look(0, 5) === true);
  t.check("the counts and the chart are there", g.row(3).slice(27).trim() === "daily words" && /solved +0 of 0$/.test(g.row(4)) && /in a row +0 days$/.test(g.row(5)) && /longest run +0 days$/.test(g.row(6)) && /^1 +0$/.test(g.row(9).slice(27)) && /^x +0$/.test(g.row(17).slice(27)));
  t.check("the whole alphabet is there, not yet known", g.row(20).trim() === "A   B   C   D   E   F   G   H   I" && g.row(21).trim() === "J   K   L   M   N   O   P   Q   R" && g.row(22).trim() === "S   T   U   V   W   X   Y   Z" && g.look(8, 20) === "rgba(255,255,255,.6)");
  t.check("it says what to do, and the buttons are there", g.find("type a word, left rubs out, enter guesses") !== null && /^\[daily\] {2}practice +\[rub out\] {2}\[guess\] $/.test(g.row(25)), g.row(25));
  t.check("no timer is started", intervals === 0);

  t.section("Word Breaker: keys");
  const wrong = R.ANSWERS.find((w) => w !== todayWord && R.marksFor(todayWord, w).some((m) => m > 0) && R.marksFor(todayWord, w).some((m) => m === 0)) || "stone";
  "sto".split("").forEach((c) => g.tap(c));
  t.check("letters type into the first try", g.row(3).startsWith("1   S   T   O   _   _") && g.peek().round.entry === "sto");
  G.key("n"); G.key("n"); G.key("n");
  t.check("a held letter is typed once", g.peek().round.entry === "ston");
  G.keyUp("n");
  g.tap("left");
  G.key("left"); G.key("left"); G.key("left"); G.keyUp("left");
  t.check("left rubs out, and a held left keeps rubbing", g.peek().round.entry === "");
  g.tap("enter");
  t.check("Enter with too few letters says so", g.find("five letters first") !== null && g.peek().round.guesses.length === 0);
  typeWord(g, "qqqqq");
  t.check("a word not in the list says so and keeps the letters", g.find("qqqqq is not in the word list") !== null && g.peek().round.entry === "qqqqq" && g.peek().round.guesses.length === 0);
  for (let n = 0; n < 5; n++) g.tap("left");
  typeWord(g, wrong);
  let shown = readGuesses(g);
  t.check("a guess is shown in capitals with the right marks under it", shown.length === 1 && shown[0].word === wrong && shown[0].marks.join("") === M(todayWord, wrong), JSON.stringify(shown));
  const looks = LETTER_COLS.map((c) => g.look(c, 3)), marks = R.marksFor(todayWord, wrong);
  t.check("brightness agrees with the marks: right place white, elsewhere a little less, not in it faint",
    marks.every((m, i) => looks[i] === (m === 2 ? false : m === 1 ? "rgba(255,255,255,.75)" : true)) && marks.every((m, i) => m !== 2 || g.look(LETTER_COLS[i], 4) === "#8cc8ff"));
  const kn = R.knowledge(g.peek().round);
  const abcAt = (ch) => { const k = ch.charCodeAt(0) - 97; return { col: 7 + (k % 9) * 4, row: 20 + Math.floor(k / 9) }; };
  t.check("the alphabet: letters not in the word are small and faint, letters in it are capitals with their mark",
    "abcdefghijklmnopqrstuvwxyz".split("").every((ch) => {
      const p = abcAt(ch), letter = g.row(p.row)[p.col + 1], mark = g.row(p.row)[p.col + 2], look = g.look(p.col + 1, p.row);
      if (kn[ch] === -1) return letter === ch && look === true && mark === " ";
      if (kn[ch] === 0) return letter === ch.toUpperCase() && mark === " ";
      return letter === ch.toUpperCase() && look === false && mark === (kn[ch] === 2 ? "┃" : "•");
    }));
  typeWord(g, wrong);
  t.check("the same word again says so", g.find("you have tried " + wrong + " already") !== null && g.peek().round.guesses.length === 1);
  for (let n = 0; n < 5; n++) g.tap("left");
  let drawn = writes(g);
  ["3", "9", "0"].forEach((k) => g.tap(k));
  g.peek().tick(); g.go(5000);
  t.check("keys that mean nothing do nothing and draw nothing; time passing draws nothing", writes(g) === drawn && g.peek().round.entry === "");
  g.tap("space");
  t.check("the first Space shows the letter picker and says how it works", g.find("up and down pick a letter, space adds it") !== null && g.rows().slice(20, 23).join("").indexOf(">") >= 0 && g.peek().round.entry === "");
  const pickAt = () => g.peek().view.pick;
  const startPick = pickAt();
  g.tap("down"); g.tap("down"); g.tap("up");
  t.check("down and up move the picker through the alphabet", pickAt() === (startPick + 1) % 26 && g.row(abcAt("abcdefghijklmnopqrstuvwxyz"[pickAt()]).row)[abcAt("abcdefghijklmnopqrstuvwxyz"[pickAt()]).col] === ">");
  for (let n = 0; n < 30; n++) g.tap("up");
  t.check("it goes round from a to z and on", pickAt() === (startPick + 1 + 26 * 2 - 30) % 26);
  // Spell a word with the arrows and Space alone.
  const spell = (w) => w.split("").forEach((ch, i) => {
    const want = ch.charCodeAt(0) - 97;
    let guard = 0;
    while (pickAt() !== want && guard++ < 30) g.tap("down");
    g.tap(i % 2 ? "right" : "space");
  });
  const second = R.ANSWERS.filter((w) => w !== todayWord && w !== wrong && R.consistent(w, g.peek().round.guesses))[0] || "bloom";
  spell(second);
  g.tap("enter");
  t.check("the arrows, Space and right alone can spell and send a guess", readGuesses(g).length === 2 && readGuesses(g)[1].word === second);
  const pickRng = t.seeded("screen player");
  const result = playOnScreen(g, pickRng);
  t.check("a player reading only the screen solves today's word, and every mark it read was right",
    /^solved in \d /.test(g.row(1)) && result[result.length - 1].word === todayWord && result.every((x) => x.marks.join("") === M(todayWord, x.word)), g.row(1));
  const solvedIn = result.length;
  t.check("solving says so, counts the day, and lights up its bar in the chart",
    g.find("solved! a new word tomorrow. space: practice") !== null && /solved +1 of 1$/.test(g.row(4)) && /in a row +1 day$/.test(g.row(5)) &&
    g.row(8 + solvedIn).slice(27).startsWith(solvedIn + " " + "━".repeat(15)) && g.look(29, 8 + solvedIn) === "#8cc8ff" && /\[next\] +$/.test(g.row(25)));
  const entryWas = g.peek().round.entry;
  g.tap("a"); g.tap("left");
  t.check("letters do nothing once the word is finished", g.peek().round.entry === entryWas && g.peek().round.guesses.length === solvedIn);
  g.tap("space");
  t.check("Space then goes to a practice word, not today's", g.peek().state.mode === "practice" && g.peek().round.answer !== todayWord && g.peek().round.guesses.length === 0 && /^WORD BREAKER +practice word$/.test(g.row(0)) && /^ daily  \[practice\]/.test(g.row(25)));
  t.check("the chart still shows the daily counts", /solved +1 of 1$/.test(g.row(4)));
  const practiceWord = g.peek().round.answer;
  typeWord(g, practiceWord === "stone" ? "crane" : "stone");
  g.tap("2");
  t.check("2 part-way through a practice word asks first", g.peek().round.answer === practiceWord && g.find("press 2 again to give up this word") !== null);
  g.tap("left");
  g.tap("2");
  t.check("anything in between and it asks again", g.peek().round.answer === practiceWord && g.find("press 2 again") !== null);
  g.tap("2");
  t.check("2 twice gives a new practice word", g.peek().round.answer !== practiceWord && g.peek().round.guesses.length === 0);
  const p2 = g.peek().round.answer;
  g.tap("2");
  t.check("2 with no guesses made gives a new word at once", g.peek().round.answer !== p2);
  g.tap("1");
  t.check("1 goes back to today's word, finished as it was", g.peek().state.mode === "daily" && g.peek().round.answer === todayWord && /^solved in/.test(g.row(1)));
  g.tap("2");
  t.check("and 2 back to the practice word in progress", g.peek().state.mode === "practice" && g.peek().round.guesses.length === 0);
  // Lose a practice word on purpose.
  const pw = g.peek().round.answer;
  R.ANSWERS.filter((w) => w !== pw).slice(0, 8).forEach((w) => typeWord(g, w));
  t.check("eight wrong guesses: the word is shown and the practice count goes up", /^not solved +practice 0 of 1 solved$/.test(g.row(1)) && g.find("the word was " + pw + ". space: next word") !== null, g.row(1));
  g.tap("enter");
  t.check("Enter then gives the next practice word", g.peek().round.answer !== pw && g.peek().round.guesses.length === 0);
  G.stop();

  t.section("Word Breaker: the mouse");
  t.wipe();
  g = t.open(G);
  const clickLetter = (ch) => { const p = abcAt(ch); g.click(p.col + 1, p.row); };
  // A button: always looked for on the bottom row.
  const click = (word) => { const col = g.row(25).indexOf(word); g.click(col + 2, 25); };
  const mouseWord = R.ANSWERS.find((w) => w !== todayWord);
  mouseWord.split("").forEach(clickLetter);
  t.check("clicking letters of the alphabet types them", g.peek().round.entry === mouseWord && g.row(3).startsWith("1   " + mouseWord.toUpperCase().split("").join("   ")));
  clickLetter("z");
  t.check("a sixth letter is not taken", g.peek().round.entry === mouseWord && g.find("enter guesses, left rubs out") !== null);
  click("[rub out]");
  t.check("the rub out button rubs out", g.peek().round.entry === mouseWord.slice(0, 4));
  clickLetter(mouseWord[4]);
  click("[guess]");
  t.check("the guess button guesses", g.peek().round.guesses.length === 1);
  const pa = abcAt("q");
  g.move(pa.col + 2, pa.row);
  t.check("the picker follows the mouse over the alphabet", pickAt() === 16 && g.row(pa.row)[pa.col] === ">");
  click(" practice ");
  t.check("the practice button gives a practice word", g.peek().state.mode === "practice" && g.peek().round.answer !== todayWord);
  clickLetter("a");
  click("[daily]");
  t.check("the daily button goes back to today's word", g.peek().state.mode === "daily" && g.peek().round.guesses.length === 1);
  drawn = writes(g);
  g.click(30, 12); g.click(2, 18); g.click(49, 1);
  t.check("a click on nothing does nothing", writes(g) === drawn);
  G.stop();

  // ------------------------------------------------------------ pausing and closing
  t.section("Word Breaker: pausing, closing and reopening");
  t.wipe();
  g = t.open(G);
  typeWord(g, wrong);
  "ab".split("").forEach((c) => g.tap(c));
  const was = JSON.stringify(R.roundToSave(g.peek().round));
  G.pause();
  t.check("pausing says so and saves", g.find("waiting for you to come back to the desktop") !== null && JSON.stringify(JSON.parse(t.store[KEY]).daily) === was);
  ["c", "left", "enter", "2", "space"].forEach((k) => g.tap(k));
  clickLetter("x"); click("[rub out]");
  t.check("keys and clicks do nothing while paused", JSON.stringify(R.roundToSave(g.peek().round)) === was);
  t.clock.now += 3 * 60 * 60 * 1000;
  g.peek().tick();
  G.pause(); G.resume(); G.resume();
  t.check("coming back carries on where it was", g.find("waiting") === null && JSON.stringify(R.roundToSave(g.peek().round)) === was);
  G.pause();
  G.stop();
  t.check("pause then close leaves nothing running", g.peek().screen === null && intervals === 0);
  g = t.open(G);
  t.check("reopening the same day brings back the guess and the letters typed", JSON.stringify(R.roundToSave(g.peek().round)) === was && g.row(5).startsWith("2   A   B   _"));
  g.tap("2");
  typeWord(g, "stone");
  const practiceWas = JSON.stringify(R.roundToSave(g.peek().round));
  G.stop();
  g = t.open(G);
  t.check("a practice word in progress comes back too, in practice", g.peek().state.mode === "practice" && JSON.stringify(R.roundToSave(g.peek().round)) === practiceWas);
  g.tap("1");
  t.check("today's two typed letters are still waiting there", g.peek().round.entry === "ab");
  g.tap("left"); g.tap("left");
  playOnScreen(g, t.seeded("again"));
  t.check("today's word can be finished after reopening", /^solved in|^not solved/.test(g.row(1)));
  const statsWas = JSON.stringify(g.peek().state.stats);
  G.stop();
  t.clock.now += DAY_MS;
  g = t.open(G);
  const tomorrow = todayIs();
  t.check("the next day there is a new daily word, the counts are kept and the run carries on",
    g.peek().state.day === tomorrow && g.peek().state.daily.answer === R.dailyWord(tomorrow) && g.peek().state.daily.guesses.length === 0 && JSON.stringify(g.peek().state.stats) === statsWas &&
    g.find("daily word " + tomorrow) !== null && g.peek().state.mode === "daily", g.row(0));
  playOnScreen(g, t.seeded("tomorrow"));
  const won2 = R.isWon(g.peek().state.daily);
  t.check("solving two days running makes two days in a row", won2 && /in a row +2 days$/.test(g.row(5)) && /solved +2 of 2$/.test(g.row(4)), g.row(5));
  G.pause();
  t.clock.now += 2 * DAY_MS;
  G.resume();
  t.check("coming back after midnight gives the new day's word, and a missed day ends the run",
    g.peek().state.daily.answer === R.dailyWord(todayIs()) && g.peek().state.daily.guesses.length === 0 && /in a row +0 days$/.test(g.row(5)) && /longest run +\d days$/.test(g.row(6)));
  G.stop();
  G.stop();
  t.check("stop can be called twice, and keys after stop do no harm", (G.key("a"), G.key("enter"), G.pause(), G.resume(), g.peek().screen === null));

  // ------------------------------------------------------------ damaged saves and the longest lines
  t.section("Word Breaker: damaged saves and the longest lines");
  const rubbish = ["{{{", '"text"', "12", "[]", "null", '{"daily":{"guesses":["zzzzz"]}}', '{"mode":"practice","practice":{"answer":"qqqqq","guesses":7}}',
    '{"day":"' + todayIs() + '","daily":{"guesses":["stone","stone"],"entry":"<b>"},"stats":{"tries":"many","missed":-3,"streak":1e99,"lastSolved":"tomorrow"}}'];
  let harmless = true;
  rubbish.forEach((text) => {
    t.store[KEY] = text;
    try {
      const h = t.open(G);
      if (h.rows().length !== 26 || !/^WORD BREAKER/.test(h.row(0)) || h.rows().some((row) => /NaN|undefined|null|object|<b>/.test(row))) harmless = false;
      typeWord(h, "stone");
      if (h.peek().round.guesses.length !== 1) harmless = false;
      G.stop();
    } catch (e) { harmless = false; }
  });
  t.check("a damaged save does no harm", harmless);
  const big = R.MOST;
  t.store[KEY] = JSON.stringify({ mode: "daily", day: todayIs(), daily: { guesses: [] }, stats: { tries: [big, big, big, big, big, big, big, big], missed: big, streak: big, longest: big, lastSolved: dayStamp(new Date(t.clock.now - DAY_MS)), practiceSolved: big, practicePlayed: big } });
  g = t.open(G);
  t.check("the longest count lines fit, with room between",
    /^try 1 of 8 {3,}practice 99999 of 99999 solved$/.test(g.row(1)) && /^daily words/.test(g.row(3).slice(27)) && /in a row +99999 days$/.test(g.row(5)) && /longest run +99999 days$/.test(g.row(6)) && /^1 ━{15} 99999$/.test(g.row(9).slice(27)), g.rows().slice(1, 10).join(" / "));
  t.check("the solved count, at its largest, fits too", g.row(4).length === 50 && / {1,}\d+ of \d+$/.test(g.row(4)) && g.row(4).slice(27, 33) === "solved", g.row(4));
  const longest = R.ANSWERS.concat(R.EXTRAS).filter((w) => w !== R.dailyWord(todayIs())).slice(0, 8);
  longest.forEach((w) => typeWord(g, w));
  t.check("the longest end message fits", g.find("the word was " + R.dailyWord(todayIs()) + ". space: practice") !== null && g.rows().every((row) => row.length === 50));
  ["up and down pick a letter, space adds it", "type a word, left rubs out, enter guesses", "waiting for you to come back to the desktop", "solved! a new word tomorrow. space: practice", "the word was abcde. space: next word", "you have tried abcde already", "abcde is not in the word list"].forEach((m) => {
    if (m.length > 50) harmless = false;
  });
  t.check("every message is shorter than the row", harmless);
  G.stop();
  storage.stopStorage();
  t.check("nothing is left running at the end", intervals === 0 && g.peek().screen === null);
};
