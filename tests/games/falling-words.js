// The checks for Falling Words.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time. (Set CHANCE to another number from 0 to 1 to try another way.)
  vm.runInContext("Math.random = function () { return " + (Number(process.env.CHANCE) || 0.42) + "; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { fallingWords: G } = await t.load("arcade/games/falling-words.js");
  const R = G.rules;
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const word = (text, x, y, typed) => ({ text, x, y, typed: typed || 0 });
  // A run with three words up and no more coming for a long while.
  const three = () => Object.assign(R.newRun(), { words: [word("pond", 5, 2), word("planet", 20, 6), word("sun", 30, 9)], spawnIn: 99 });

  t.section("Falling Words: the words");
  const W = R.WORDS;
  t.check("there are at least 250 words, each of 3 to 8 small letters, none twice", W.length >= 250 && W.every((w) => /^[a-z]{3,8}$/.test(w)) && new Set(W).size === W.length, W.length + " words");
  const firsts = [3, 4, 5, 6, 7, 8].map((n) => new Set(W.filter((w) => w.length === n).map((w) => w[0])).size);
  t.check("every length from 3 to 8 has words with at least 15 different first letters", firsts.every((n) => n >= 15), firsts.join());

  t.section("Falling Words: the rules");
  t.check("it starts slowly: half a row a second, short words, three at a time", R.levelAt(0) === 1 && R.speedAt(1) === 0.5 && near(R.gapAt(1), 4.2) && R.lengthsAt(1).join() === "3,4" && R.mostAt(1) === 3);
  t.check("the level goes up with the score, quickly at first", R.levelAt(-5) === 1 && R.levelAt(69) === 1 && R.levelAt(70) === 2 && R.levelAt(280) === 3 && R.levelAt(630) === 4);
  let steady = true;
  for (let L = 1; L < 80; L++) {
    const a = R.lengthsAt(L), b = R.lengthsAt(L + 1);
    if (R.speedAt(L + 1) < R.speedAt(L) || R.gapAt(L + 1) > R.gapAt(L) || R.mostAt(L + 1) < R.mostAt(L) || b[0] < a[0] || b[1] < a[1] || a[0] > a[1] || a[0] < 3 || a[1] > 8) steady = false;
  }
  t.check("words get longer, faster and closer together level by level, up to a limit", steady && R.speedAt(99) === 3 && R.gapAt(99) === 0.45 && R.lengthsAt(99).join() === "5,8" && R.mostAt(99) === 8 && R.mostAt(99) < R.MOST_WORDS);

  const rng = t.seeded("falling");
  let run = R.newRun();
  t.check("a new run has three lives, no score and an empty sky", run.lives === 3 && run.score === 0 && run.words.length === 0 && run.state === "play" && run.lock === "" && R.nextKey(run) === null);
  let ticks = 0;
  while (!run.words.length && ticks++ < 100) R.step(run, 1 / 30, rng);
  const first = run.words[0];
  t.check("the first word comes within a second, at the top, clear of the edges", !!first && ticks <= 30 && first.y === 0 && first.x >= 1 && first.x + first.text.length <= 49 && first.text.length <= 4 && first.typed === 0);
  R.step(run, 1, rng);
  t.check("it drops half a row a second", near(first.y, 0.5) && near(run.time, ticks / 30 + 1));

  // A long spell with nobody typing, and the score pushed up as it goes.
  const crowd = R.newRun(), crowdRng = t.seeded("crowd");
  let twins = 0, tooMany = 0, outside = 0, sameRow = 0, seen = 0, mostSeen = 0;
  for (let i = 0; i < 30 * 900; i++) {
    crowd.lives = 3;
    if (i % 600 === 599) crowd.score += 500;
    R.step(crowd, 1 / 30, crowdRng);
    const ws = crowd.words;
    if (new Set(ws.map((w) => w.text[0])).size !== ws.length) twins++;
    if (ws.length > R.mostAt(R.levelAt(crowd.score))) tooMany++;
    if (new Set(ws.map((w) => Math.floor(w.y))).size !== ws.length) sameRow++;
    ws.forEach((w) => { if (w.x < 1 || w.x + w.text.length > 49 || w.y < 0 || w.y >= 13) outside++; });
    mostSeen = Math.max(mostSeen, ws.length);
    seen += ws.length;
  }
  t.check("no two words on screen ever start with the same letter", twins === 0 && seen > 10000, twins + " times");
  t.check("there are only ever a few at once, each on a row of its own, inside the picture", tooMany === 0 && sameRow === 0 && outside === 0 && mostSeen >= 6 && mostSeen <= 8, [tooMany, sameRow, outside, mostSeen].join());

  run = three();
  const locked = R.type(run, "p");
  t.check("the first letter locks on to the lowest word that starts with it", locked === "lock" && R.locked(run).text === "planet" && R.locked(run).typed === 1 && run.lock === "p" && run.words[0].typed === 0 && run.letters === 1);
  const hit = R.type(run, "l"), miss = R.type(run, "x"), other = R.type(run, "s");
  t.check("the next right letter counts; a wrong one is ignored but counted, even if it starts another word", hit === "hit" && miss === "wrong" && other === "wrong" && R.locked(run).text === "planet" && R.locked(run).typed === 2 && run.wrong === 2 && run.letters === 2 && run.words[2].typed === 0);
  const rest = ["a", "n", "e", "t"].map((k) => R.type(run, k));
  t.check("the last letter clears the word: ten points a letter", rest.join() === "hit,hit,hit,clear" && run.score === 60 && run.cleared === 1 && run.words.length === 2 && run.lock === "" && R.locked(run) === null && run.letters === 6 && run.last.text === "planet" && run.last.points === 60);
  t.check("a letter that starts no word is counted as wrong, and only small letters are letters", R.type(run, "z") === "wrong" && run.wrong === 3 && R.type(run, "7") === "none" && R.type(run, "left") === "none" && R.type(run, "P") === "none" && run.wrong === 3);
  R.type(run, "s"); R.type(run, "u");
  const let1 = R.release(run), let2 = R.release(run);
  t.check("letting go drops the word and what was typed of it, so another can be picked", let1 === true && let2 === false && run.lock === "" && run.words.every((w) => w.typed === 0) && R.type(run, "p") === "lock" && R.locked(run).text === "pond");

  run = three(); run.words[2].y = 12.95; R.type(run, "s");
  const landed = R.step(run, 0.1, rng);
  t.check("a word that reaches the ground costs a life, and takes the lock with it", landed.join() === "landed:sun" && run.lives === 2 && run.landed === 1 && run.words.length === 2 && run.lock === "" && run.state === "play" && run.fell.text === "sun");
  t.check("after that there is a breather before the next word", run.spawnIn >= R.REST_S - 0.11 && R.REST_S === 2.5);
  run.words[0].y = 12.95; R.step(run, 0.1, rng); run.words[0].y = 12.95;
  const last = R.step(run, 0.1, rng);
  t.check("the third one ends the run, and then nothing more happens", last.join() === "landed:planet,over" && run.lives === 0 && run.state === "over" && R.step(run, 1, rng).length === 0 && R.type(run, "a") === "none" && R.spawn(run, rng) === null && R.nextKey(run) === null);

  const idle = R.newRun(), idleRng = t.seeded("idle");
  let firstLoss = 0;
  while (idle.state === "play" && idle.time < 200) { R.step(idle, 1 / 30, idleRng); if (!firstLoss && idle.lives < 3) firstLoss = idle.time; }
  t.check("left alone, the first word takes about 27 seconds to land and the run lasts about 35", firstLoss > 26 && firstLoss < 28 && idle.time > 32 && idle.time < 40 && idle.score === 0, Math.round(firstLoss) + " s, " + Math.round(idle.time) + " s");

  const quick = Object.assign(R.newRun(), { words: [word("sun", 5, 3)], spawnIn: 3 });
  ["s", "u", "n"].forEach((k) => R.type(quick, k));
  t.check("clearing the screen brings the next word sooner", quick.words.length === 0 && quick.spawnIn === R.QUICK_S && R.QUICK_S < 1);

  const lengthsSeen = [0, 70 * 16, 70 * 64, 70 * 400].map((score) => {
    const r = Object.assign(R.newRun(), { score }), pick = t.seeded("len" + score), [lo, hi] = R.lengthsAt(R.levelAt(score));
    let sum = 0, ok = true;
    for (let i = 0; i < 300; i++) { r.words = []; const w = R.spawn(r, pick); if (!w || w.text.length < lo || w.text.length > hi) ok = false; else sum += w.text.length; }
    return { ok, mean: sum / 300 };
  });
  t.check("the words that come are the right length for the level, and longer as it goes on", lengthsSeen.every((s) => s.ok) && lengthsSeen[0].mean < 3.8 && lengthsSeen[1].mean > lengthsSeen[0].mean + 0.4 && lengthsSeen[2].mean > lengthsSeen[1].mean + 0.8 && lengthsSeen[3].mean > 6, lengthsSeen.map((s) => s.mean.toFixed(2)).join());

  const sums = Object.assign(R.newRun(), { letters: 150, wrong: 50, busy: 60 });
  t.check("speed is five letters to a word, a minute; accuracy is right letters out of all typed", R.wpm(sums) === 30 && R.accuracy(sums) === 75 && R.wpm(R.newRun()) === 0 && R.accuracy(R.newRun()) === 100 && R.wpm(Object.assign(R.newRun(), { letters: 99999, busy: 2 })) === 999);

  // Saving.
  run = Object.assign(R.newRun(), { words: [word("garden", 5, 2), word("planet", 20, 6), word("sun", 30, 9)], spawnIn: 2, score: 340, lives: 2, cleared: 9, letters: 41, wrong: 3, time: 50, busy: 44 });
  R.type(run, "p"); R.type(run, "l");
  const back = R.tidyRun(copy(run));
  t.check("a run that was put away comes back as it was, lock and all", !!back && back.score === 340 && back.lives === 2 && back.cleared === 9 && back.letters === 43 && back.wrong === 3 && back.lock === "p" && R.locked(back).text === "planet" && R.locked(back).typed === 2 && JSON.stringify(back.words) === JSON.stringify(run.words) && back.spawnIn === 2 && back.time === 50 && back.busy === 44 && back.state === "play");
  const hurt = (change) => { const s = copy(run); change(s); return R.tidyRun(s); };
  const thrown = [
    R.tidyRun(null), R.tidyRun("x"), R.tidyRun({}), R.tidyRun({ state: "play" }),
    hurt((s) => { s.state = "over"; }), hurt((s) => { s.lives = 0; }), hurt((s) => { s.lives = 9; }), hurt((s) => { s.score = -1; }), hurt((s) => { s.score = 1.5; }),
    hurt((s) => { s.words = "none"; }), hurt((s) => { s.words[0].text = "zzzzzz"; }), hurt((s) => { s.words[0].x = 48; }), hurt((s) => { s.words[0].y = 13; }), hurt((s) => { s.words[0].y = "high"; }),
    hurt((s) => { s.words[2].text = "pig"; }), hurt((s) => { s.words[0].text = "constructor"; }), hurt((s) => { while (s.words.length < 12) s.words.push(s.words[0]); }), hurt((s) => { s.words[1] = null; }),
  ];
  t.check("a damaged saved run is thrown away", thrown.every((r) => r === null), thrown.map((r) => (r === null ? "." : "X")).join(""));
  const mended = hurt((s) => { s.words[0].typed = 3; s.words[1].typed = 77; s.lock = "q"; s.cleared = "many"; s.busy = -4; s.spawnIn = 1e9; delete s.wrong; });
  t.check("small damage is mended: no lock, no stray typed letters, sums back to nothing", !!mended && mended.lock === "" && mended.words.every((w) => w.typed === 0) && mended.cleared === 0 && mended.busy === 0 && mended.wrong === 0 && mended.spawnIn > 0 && mended.spawnIn < 10);
  const b1 = R.tidyBest(null), b2 = R.tidyBest({ score: "lots", wpm: 5000 }), b3 = R.tidyBest({ score: 120, wpm: 33 });
  t.check("the saved bests are checked too", b1.score === 0 && b1.wpm === 0 && b2.score === 0 && b2.wpm === 0 && b3.score === 120 && b3.wpm === 33);

  t.section("Falling Words: a test typist");
  // The typist presses keys at a set speed, some of them wrong.
  const playOut = (seed, speed, errors, limit = 3600) => {
    const fall = t.seeded(seed), hands = t.seeded(seed + "-hands"), r = R.newRun(), each = 60 / (speed * 5);
    let wait = each;
    while (r.state === "play" && r.time < limit) {
      R.step(r, 1 / 30, fall);
      wait -= 1 / 30;
      while (wait <= 0) {
        const k = R.typist(r, hands, errors);
        if (!k) { wait = each / 2; break; }       // nothing to type: look again in a moment
        R.type(r, k);
        wait += each;
      }
    }
    return r;
  };
  const clean = playOut("clean", 30, 0), messy = playOut("messy", 30, 0.2);
  t.check("it types what it should, with the share of wrong keys it is told to make", clean.wrong === 0 && R.accuracy(clean) === 100 && clean.cleared > 40 && R.accuracy(messy) >= 76 && R.accuracy(messy) <= 84, R.accuracy(messy) + "% right");
  const trial = (speed) => {
    const runs = [];
    for (let k = 0; k < 8; k++) runs.push(playOut("typist-" + speed + "-" + k, speed, 0.05));
    const secs = runs.map((r) => r.time).sort((a, b) => a - b), mean = (f) => Math.round(runs.reduce((a, r) => a + f(r), 0) / runs.length);
    return { least: Math.round(secs[0]), middle: Math.round((secs[3] + secs[4]) / 2), most: Math.round(secs[7]), score: mean((r) => r.score), words: mean((r) => r.cleared), level: mean((r) => R.levelAt(r.score)), shown: mean((r) => R.wpm(r)) };
  };
  const slow = trial(10), t20 = trial(20), t40 = trial(40), t70 = trial(70), t120 = trial(120);
  const told = (name, m) => name + ": " + m.least + " to " + m.most + " s (middle " + m.middle + "), score " + m.score + ", " + m.words + " words, level " + m.level + ", shown as " + m.shown + " wpm";
  if (process.env.QUIET !== "1") [told("10 wpm", slow), told("20 wpm", t20), told("40 wpm", t40), told("70 wpm", t70), told("120 wpm", t120)].forEach((line) => console.log("     measured " + line));
  t.check("a beginner at 10 words a minute still plays for over a minute", slow.least >= 60, told("10 wpm", slow));
  t.check("at 20 words a minute a run lasts two to three and a half minutes", t20.least >= 110 && t20.middle >= 120 && t20.middle <= 215, told("20 wpm", t20));
  t.check("at 40 it lasts three to five minutes", t40.middle >= 180 && t40.middle <= 300 && t40.middle > t20.middle, told("40 wpm", t40));
  t.check("at 70 it lasts five to seven minutes, and scores far more", t70.middle >= 290 && t70.middle <= 430 && t70.middle > t40.middle && t70.score > 2 * t40.score && t40.score > 2 * t20.score, told("70 wpm", t70));
  t.check("even a very fast typist is beaten in the end", t120.most < 900, told("120 wpm", t120));
  t.check("the speed shown at the end is close to the speed typed", Math.abs(t20.shown - 20) <= 4 && Math.abs(t40.shown - 40) <= 6 && Math.abs(t70.shown - 70) <= 8, [t20.shown, t40.shown, t70.shown].join());

  t.section("Falling Words: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  // Put these words up, with no more coming, and draw.
  const put = (words) => { const r = T().run; r.words = words; r.lock = ""; r.spawnIn = 99; g.go(30); };
  t.check("it is 18 rows of 50", G.rows === 18 && g.rows().length === 18 && g.rows().every((r) => r.length === 50) && G.id === "falling-words" && G.title === "Falling Words");
  t.check("before the first run: the name, the ground, what to do and a start button", T().view.mode === "idle" && /^FALLING WORDS +score 0   best 0$/.test(g.row(0)) && /^lives \*\*\* +level 1$/.test(g.row(1)) && g.row(15) === "_".repeat(50) && g.row(16).trim() === "type each word before it reaches the ground" && g.row(17).trim() === "[start]" && timers.size === 1);
  g.go(3000);
  t.check("nothing happens until you start", T().run.words.length === 0 && T().run.time === 0);
  g.tap("space"); g.go(1500);
  const shown = T().run.words[0];
  t.check("Space starts the run, and the first word appears near the top", T().view.mode === "play" && !!shown && g.row(2 + Math.floor(shown.y)).slice(shown.x, shown.x + shown.text.length) === shown.text && g.row(17).trim() === "" && g.row(16).trim() === "type a word's letters to shoot it down");

  put([word("planet", 10, 3.2), word("sun", 30, 6.5)]);
  g.tap("p"); g.tap("l");
  t.check("typed letters turn into bright capitals, with a mark beside the word", g.row(5).slice(9, 16) === ">PLanet" && g.look(9, 5) === "#ffd84d" && g.look(10, 5) === "#ffd84d" && g.look(11, 5) === "#ffd84d" && g.look(12, 5) === false && g.row(8).slice(29, 33) === " sun" && g.look(30, 8) === false && g.row(16).trim() === "keep typing. left arrow: let go of the word");
  g.tap("x"); g.tap("s");
  t.check("wrong letters change nothing on screen but are counted", T().run.wrong === 2 && g.row(5).slice(9, 16) === ">PLanet" && g.row(8).slice(29, 33) === " sun");
  G.key("a"); G.key("a"); G.key("a");
  t.check("a key held down counts once", T().run.words[0].typed === 3 && T().run.wrong === 2 && g.row(5).slice(9, 16) === ">PLAnet");
  G.keyUp("a");
  g.tap("7"); g.tap("up"); g.tap("down"); g.tap("right"); g.tap("space");
  t.check("digits, the other arrows and Space do nothing during a run", T().run.wrong === 2 && T().run.words[0].typed === 3 && T().view.mode === "play");
  g.tap("left");
  t.check("the left arrow lets go of the word", T().run.lock === "" && g.row(5).slice(9, 16) === " planet" && g.look(10, 5) === false);
  g.tap("s"); g.tap("u");
  const lockedSun = g.row(8).slice(29, 33);
  g.tap("n");
  t.check("finishing a word clears it and scores, with the points shown for a moment", lockedSun === ">SUn" && T().run.cleared === 1 && T().run.score === 30 && /score 30   best 0$/.test(g.row(0)) && g.row(8).slice(30, 33) === "+30" && g.look(30, 8) === "#9be27a" && T().run.words.length === 1);
  g.go(900);
  t.check("and then they fade", g.row(8).trim() === "" && /words 1 /.test(g.row(1)));
  put([word("garden", 12, 9.5), word("moon", 30, 10.5)]);
  t.check("a word close to the ground is shown in orange", g.look(12, 11) === false && g.row(12).slice(30, 34) === "moon" && g.look(30, 12) === "#ff9a4d");
  put([word("river", 20, 12.99), word("box", 3, 4)]);
  g.tap("r"); g.go(60);
  t.check("a word that lands costs a life and says so, and shows red on the ground for a moment", T().run.lives === 2 && /^lives \*\*- /.test(g.row(1)) && g.row(16).trim() === '"river" landed. 2 lives left' && g.row(15).slice(19, 26) === "_river_" && g.look(20, 15) === "#ff6470" && T().run.lock === "" && T().view.mode === "play");
  g.go(3000);
  t.check("the note goes away again", g.row(16).trim() === "type a word's letters to shoot it down" && g.row(15) === "_".repeat(50));

  // The end of a run.
  Object.assign(T().run, { lives: 1, score: 420, cleared: 16, letters: 95, wrong: 5, busy: 60 });
  put([word("tiger", 8, 12.99)]);
  g.go(30);
  const kept = JSON.parse(t.store.fallingWordsBest_v1 || "null");
  t.check("the last life ends the run: words, speed and accuracy are shown", T().view.mode === "over" && T().run.state === "over" && g.row(16).trim() === "the run is over: 16 words, 19 wpm, 95% right" && /^lives --- /.test(g.row(1)), g.row(16));
  t.check("the best score and best speed are kept, and the finished run is not", !!kept && kept.score === 420 && kept.wpm === 19 && /best 420$/.test(g.row(0)) && /^\[again\] +a new best score and speed$/.test(g.row(17).trim()) && JSON.parse(t.store.fallingWordsRun_v1 || "null") === null);
  g.tap("space"); g.tap("a");
  t.check("a key pressed a moment too late does not throw the result away", T().view.mode === "over" && T().run.score === 420);
  g.go(700); g.tap("enter");
  t.check("Enter starts again", T().view.mode === "play" && T().run.score === 0 && T().run.lives === 3 && T().run.words.length === 0 && /best 420$/.test(g.row(0)));
  Object.assign(T().run, { lives: 1, score: 100, cleared: 3, letters: 12, wrong: 0, busy: 5 });
  put([word("tiger", 8, 12.99)]); g.go(30);
  t.check("a short or worse run does not change the bests", T().view.mode === "over" && JSON.parse(t.store.fallingWordsBest_v1).score === 420 && JSON.parse(t.store.fallingWordsBest_v1).wpm === 19 && /^\[again\] +best speed 19 wpm$/.test(g.row(17).trim()));

  // The longest things it can say.
  const big = Object.assign(R.newRun(), { score: 999999, cleared: 9999, letters: 99999, wrong: 1, busy: 60, lives: 3, lock: "p" });
  const said = [
    R.say("idle", big), R.say("wait", big), R.say("play", big), R.say("play", Object.assign({}, big, { lock: "" })), R.say("play", big, { landed: "umbrella" }), R.say("play", Object.assign({}, big, { lives: 1 }), { landed: "umbrella" }),
    R.say("over", big, { newScore: true, newSpeed: true }), R.say("over", big, { newScore: true }), R.say("over", big, { newSpeed: true }), R.say("over", Object.assign({}, big, { cleared: 1 })),
  ];
  t.check("everything it can say fits its row", said.every((s) => s.says.length > 0 && s.says.length <= 50 && s.button.length + 2 <= 13 && 14 + s.extra.length <= 50 && 14 + "best speed 999 wpm".length <= 50), said.map((s) => s.says.length).join());
  g.go(700); g.tap("space");
  Object.assign(T().run, { score: 999999, cleared: 9999, letters: 99900, wrong: 1, busy: 60 }); T().best.score = 999999;
  put([word("umbrella", 41, 5), word("ant", 1, 7)]); g.tap("u");
  t.check("the top two rows fit at the largest numbers, and a word fits at either edge", /^FALLING WORDS +score 999999   best 999999$/.test(g.row(0)) && /^lives \*\*\* +wpm 999 +words 9999 +level \d+$/.test(g.row(1)) && g.row(7).slice(40, 50) === ">Umbrella " && g.row(9).slice(0, 5) === " ant ");
  G.stop();
  t.wipe();

  t.section("Falling Words: pausing and saving");
  g = t.open(G);
  g.click(2, 17);
  t.check("the start button starts a run too", T().view.mode === "play");
  Object.assign(T().run, { score: 250, cleared: 6, letters: 30, wrong: 2, lives: 2 });
  put([word("planet", 10, 3), word("sun", 30, 6), word("orchard", 20, 8)]);
  g.tap("p"); g.tap("l"); g.go(600);
  const before = copy(T().run);
  G.pause();
  t.check("leaving the desktop stops everything and says so", timers.size === 0 && T().timer === null && T().view.mode === "wait" && g.row(16).trim() === "stopped. press Space to carry on" && g.row(17).trim() === "[carry on]" && g.row(5).slice(9, 16) === ">PLanet");
  t.check("and the run is saved as it stands", JSON.stringify(JSON.parse(t.store.fallingWordsRun_v1).words) === JSON.stringify(before.words) && JSON.parse(t.store.fallingWordsRun_v1).score === 250);
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  G.resume();
  g.go(3000);
  t.check("after a long time away nothing has moved, and it still waits", timers.size === 1 && T().view.mode === "wait" && JSON.stringify(T().run.words) === JSON.stringify(before.words) && T().run.time === before.time && T().run.lives === 2);
  g.tap("l"); g.tap("x"); g.tap("left");
  t.check("keys typed while it waits are not counted", T().run.wrong === 2 && T().run.letters === before.letters && T().run.lock === "p");
  g.tap("space"); g.go(300);
  const moved = T().run.words[0].y - before.words[0].y;
  t.check("Space carries on from where it was, with no jump", T().view.mode === "play" && moved > 0.05 && moved < 0.3 && T().run.lock === "p" && T().run.words.length === 3, String(moved));
  g.tap("a");
  const closing = copy(T().run);
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0);
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  t.check("opening it again brings the run back, waiting: same words, score, lives and lock", T().view.mode === "wait" && JSON.stringify(T().run.words) === JSON.stringify(closing.words) && T().run.score === 250 && T().run.lives === 2 && T().run.lock === "p" && T().run.cleared === 6 && T().run.wrong === 2 && g.row(5).slice(9, 16) === ">PLAnet" && g.row(17).trim() === "[carry on]");
  g.go(2000);
  t.check("and it does not move until you say", JSON.stringify(T().run.words) === JSON.stringify(closing.words));
  g.click(25, 8); g.go(90);
  t.check("a click on the picture carries on", T().view.mode === "play" && T().run.words[0].y > closing.words[0].y);
  const open2 = copy(T().run);
  G.stop();
  t.check("closing in the middle of a run keeps it as well", JSON.stringify(JSON.parse(t.store.fallingWordsRun_v1).words) === JSON.stringify(open2.words) && timers.size === 0);

  t.store.fallingWordsRun_v1 = "{ this is not a save";
  t.store.fallingWordsBest_v1 = JSON.stringify({ score: "lots", wpm: -3 });
  g = t.open(G);
  const junk1 = T().view.mode === "idle" && T().best.score === 0 && T().best.wpm === 0 && /best 0$/.test(g.row(0));
  G.stop();
  t.store.fallingWordsRun_v1 = JSON.stringify({ state: "play", score: 10, lives: 3, words: [{ text: "notaword", x: 5, y: 2, typed: 0 }] });
  t.store.fallingWordsBest_v1 = JSON.stringify({ score: 77, wpm: 21 });
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh, and keeps what it can read", junk1 && T().view.mode === "idle" && T().run.words.length === 0 && T().best.score === 77 && T().best.wpm === 21 && g.rows().every((r) => r.length === 50));
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("a"); G.keyUp("a"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw && T().timer === null);
  t.wipe();
};
