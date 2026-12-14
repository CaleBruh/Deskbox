// The checks for Seen or New.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time.
  vm.runInContext("Math.random = function () { return 0.37; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { seenOrNew: G } = await t.load("arcade/games/seen-or-new.js");
  const R = G.rules, W = R.WORDS;
  const copy = (v) => JSON.parse(JSON.stringify(v));

  t.section("Seen or New: the words");
  t.check("there are at least 300 words, each of 4 to 8 small letters, none twice", W.length >= 300 && W.every((w) => /^[a-z]{4,8}$/.test(w)) && new Set(W).size === W.length, W.length + " words");
  const lengths = [4, 5, 6, 7, 8].map((n) => W.filter((w) => w.length === n).length);
  t.check("every length from 4 to 8 has at least 25 words", lengths.every((n) => n >= 25), lengths.join());

  t.section("Seen or New: the rules");
  let rng = t.seeded("seen");
  let run = R.newRun(rng);
  t.check("a new run has three lives, no score, and every word waiting in a shuffled deck", run.lives === 3 && run.score === 0 && run.streak === 0 && run.phase === "idle" && run.deck.length === W.length && new Set(run.deck).size === W.length && run.deck.join() !== W.map((w, i) => i).join());
  t.check("nothing can be answered before the run starts", R.answer(run, true, 0) === "ignored" && R.advance(run, 99999, rng) === null && run.history.length === 0);
  const first = R.begin(run, rng);
  t.check("the first word is always new", !!first && first.seen === false && first.ago === 0 && run.phase === "word" && run.deck.length === W.length - 1 && R.begin(run, rng) === null);
  const a1 = R.answer(run, false, 1000);
  t.check("a right answer scores one and adds to the streak", a1 === "right" && run.score === 1 && run.streak === 1 && run.lives === 3 && run.phase === "told" && run.history.length === 1 && run.last.right === true);
  t.check("the answer shows for a moment, and no second answer is taken meanwhile", R.answer(run, true, 1100) === "ignored" && R.advance(run, 1000 + R.RIGHT_MS - 1, rng) === null && R.advance(run, 1000 + R.RIGHT_MS, rng) === "next" && run.phase === "word");
  // Answer wrongly on purpose.
  const truth = run.current.seen;
  const a2 = R.answer(run, !truth, 2000);
  t.check("a wrong answer costs a life, ends the streak and shows for longer", a2 === "wrong" && run.lives === 2 && run.streak === 0 && run.longest === 1 && run.score === 1 && run.until === 2000 + R.WRONG_MS && R.WRONG_MS > R.RIGHT_MS);
  R.advance(run, 9000, rng); R.answer(run, !run.current.seen, 9000);
  R.advance(run, 19000, rng); R.answer(run, !run.current.seen, 19000);
  const stillTold = run.phase === "told" && run.lives === 0;
  const ended = R.advance(run, 29000, rng);
  t.check("the third wrong answer ends the run, and then nothing more happens", stillTold && ended === "over" && run.phase === "over" && run.score === 1 && R.answer(run, true, 30000) === "ignored" && R.advance(run, 99000, rng) === null && R.carryOn(run, rng) === null && R.runToSave(run) === null);

  // A long run answered perfectly, to look at what is dealt.
  rng = t.seeded("long");
  run = R.newRun(rng);
  R.begin(run, rng);
  let repeats = 0, backToBack = 0, wrongAgo = 0, far = 0, near = 0, newTwice = 0, now = 0, farthest = 0;
  const met = {};
  while (run.phase === "word") {
    const c = run.current, h = run.history;
    if (c.seen) {
      repeats++;
      if (c.word === h[h.length - 1]) backToBack++;
      if (c.ago !== h.length - h.lastIndexOf(c.word) || c.ago < 2 || !met[c.word]) wrongAgo++;
      if (c.ago > 50) far++;
      if (c.ago <= R.NEAR) near++;
      farthest = Math.max(farthest, c.ago);
    } else if (met[c.word]) newTwice++;
    met[c.word] = true;
    R.answer(run, c.seen, now); now += 2000; R.advance(run, now, rng);
  }
  const total = run.history.length, share = repeats / total;
  t.check("about four words in ten are repeats", share > 0.36 && share < 0.44, (share * 100).toFixed(1) + "% of " + total);
  t.check("a repeat is never the word just shown, and it knows how long ago it was seen", backToBack === 0 && wrongAgo === 0 && repeats > 100, backToBack + " " + wrongAgo);
  t.check("some repeats are from the last few words and some from long ago", near > 40 && far > 40 && farthest > 300, near + " near, " + far + " far, farthest " + farthest);
  t.check("a word is only ever new once", newTwice === 0);
  t.check("when every word has been used the run ends, with every answer counted", run.phase === "done" && run.deck.length === 0 && run.score === total && run.lives === 3 && run.longest === total && Object.keys(met).length === W.length && R.runToSave(run) === null);

  // Putting the game away in the middle of a word.
  rng = t.seeded("away");
  run = R.newRun(rng);
  R.begin(run, rng);
  for (let i = 0; i < 12; i++) { R.answer(run, run.current.seen, i * 1000); R.advance(run, i * 1000 + 900, rng); }
  while (run.current.seen) { R.answer(run, true, 50000); R.advance(run, 60000, rng); }
  const dropped = run.current.word, scoreWas = run.score, countWas = run.history.length;
  const savedMid = R.runToSave(run);
  const phase1 = R.settle(run);
  t.check("a new word left on screen is taken away, not counted, and put on the skipped list", phase1 === "waiting" && run.current === null && run.score === scoreWas && run.history.length === countWas && run.lives === 3 && run.skipped.join() === String(dropped) && run.history.indexOf(dropped) < 0);
  t.check("what is saved is the same before and after it is taken away", JSON.stringify(savedMid) === JSON.stringify(R.runToSave(run)) && savedMid.skipped.join() === String(dropped));
  R.carryOn(run, rng);
  let cameBack = false;
  now = 100000;
  while (run.phase === "word") { if (run.current.word === dropped) cameBack = true; R.answer(run, run.current.seen, now); now += 2000; R.advance(run, now, rng); }
  t.check("the skipped word never comes back, and the rest of the run goes on to the end", !cameBack && run.phase === "done" && run.history.indexOf(dropped) < 0 && new Set(run.history).size === W.length - 1);

  rng = t.seeded("away-2");
  run = R.newRun(rng);
  R.begin(run, rng);
  now = 0;
  while (!run.current.seen) { R.answer(run, false, now); now += 2000; R.advance(run, now, rng); }
  const before = copy(R.runToSave(run));
  R.settle(run);
  t.check("a repeat left on screen is not counted either, and nothing is skipped", run.phase === "waiting" && run.skipped.length === 0 && JSON.stringify(R.runToSave(run)) === JSON.stringify(before));
  R.carryOn(run, rng);
  R.answer(run, !run.current.seen, now);
  R.settle(run);
  t.check("put away while an answer is showing, the answer still counts", run.phase === "waiting" && run.lives === 2 && run.history.length === before.history.length + 1);
  R.carryOn(run, rng); R.answer(run, !run.current.seen, now); R.advance(run, now + 5000, rng); R.answer(run, !run.current.seen, now);
  t.check("put away just after the last life was lost, the run is over", R.settle(run) === "over" && R.runToSave(run) === null);

  // Saving.
  rng = t.seeded("save");
  run = R.newRun(rng);
  R.begin(run, rng);
  now = 0;
  for (let i = 0; i < 40; i++) { R.answer(run, i === 7 ? !run.current.seen : run.current.seen, now); now += 3000; R.advance(run, now, rng); }
  const kept = copy(R.runToSave(run));
  const back = R.runFromSave(copy(kept), t.seeded("other"));
  const usedUp = new Set(kept.history.concat(kept.skipped));
  t.check("a run that was put away comes back: same score, lives, streak and words seen", !!back && back.phase === "waiting" && back.score === 39 && back.lives === 2 && back.streak === kept.streak && back.longest === kept.longest && back.history.join() === kept.history.join() && back.skipped.join() === kept.skipped.join());
  t.check("its deck is every word not yet used, with none of the used ones", back.deck.length === W.length - usedUp.size && back.deck.every((w) => !usedUp.has(w)) && new Set(back.deck).size === back.deck.length);
  const hurt = (change) => { const s = copy(kept); change(s); return R.runFromSave(s, t.seeded("hurt")); };
  const thrown = [
    R.runFromSave(null, rng), R.runFromSave("x", rng), R.runFromSave({}, rng), R.runFromSave([], rng),
    hurt((s) => { s.history = "all"; }), hurt((s) => { s.history[3] = -1; }), hurt((s) => { s.history[3] = W.length; }), hurt((s) => { s.history[3] = 1.5; }), hurt((s) => { s.history[3] = "river"; }),
    hurt((s) => { s.skipped = null; }), hurt((s) => { s.skipped = [s.history[0]]; }), hurt((s) => { s.skipped = [W.length + 5]; }),
    hurt((s) => { s.lives = 0; }), hurt((s) => { s.lives = 4; }), hurt((s) => { s.lives = 3; }), hurt((s) => { s.score = 40; }), hurt((s) => { s.score = -1; }), hurt((s) => { s.score = "many"; }),
    hurt((s) => { s.history.push(1); }), hurt((s) => { while (s.history.length < W.length * 4 + 1) s.history.push(0); }),
  ];
  t.check("a damaged saved run is thrown away", thrown.every((r) => r === null), thrown.map((r) => (r === null ? "." : "X")).join(""));
  const mended = hurt((s) => { s.streak = 999; s.longest = "long"; });
  t.check("small damage is mended: a streak that cannot be right goes back to nothing", !!mended && mended.streak === 0 && mended.longest === 0 && mended.score === 39);
  t.check("the saved best is checked too", R.tidyBest(null) === 0 && R.tidyBest("lots") === 0 && R.tidyBest(-4) === 0 && R.tidyBest(2.5) === 0 && R.tidyBest(57) === 57 && R.tidyBest(1e12) === W.length * 4);

  // The longest things it can say.
  const longWord = W.indexOf(W.slice().sort((a, b) => b.length - a.length)[0]);
  const big = Object.assign(R.newRun(t.seeded("big")), { score: 99999, lives: 1 });
  const said = [];
  ["idle", "word", "waiting", "over", "done"].forEach((phase) => { said.push(R.say(Object.assign({}, big, { phase }), true)); said.push(R.say(Object.assign({}, big, { phase, history: [1] }), false)); });
  [true, false].forEach((seen) => [true, false].forEach((right) => said.push(R.say(Object.assign({}, big, { phase: "told", last: { word: longWord, seen, ago: 9999, right } }), true))));
  t.check("everything it can say fits its row", W[longWord].length === 8 && said.every((s) => s.length <= 50) && said.filter((s) => s.length > 0).length >= 12, said.map((s) => s.length).join());

  t.section("Seen or New: test players");
  // A player who knows only what the rules show: the words answered so
  // far. "forget" is the share of seen words taken for new ones, and
  // "mistake" the share of new words taken for seen ones.
  const playOut = (seed, forget, mistake) => {
    const deal = t.seeded(seed), mind = t.seeded(seed + "-mind"), r = R.newRun(deal);
    let clock = 0;
    R.begin(r, deal);
    while (r.phase === "word") {
      const known = r.history.indexOf(r.current.word) >= 0;
      const says = known ? mind.next() >= forget : mind.next() < mistake;
      const told = R.answer(r, says, clock);
      clock += 1500 + (told === "right" ? R.RIGHT_MS : R.WRONG_MS);      // a second and a half to think
      R.advance(r, clock, deal);
    }
    return { run: r, secs: Math.round(clock / 1000) };
  };
  const perfect = playOut("perfect", 0, 0);
  t.check("a player with perfect memory gets every word right and reaches the end", perfect.run.phase === "done" && perfect.run.lives === 3 && perfect.run.score === perfect.run.history.length && perfect.run.score > 600 && perfect.run.score < 760, perfect.run.score + " right in " + perfect.secs + " s");
  const trial = (forget, mistake) => {
    const out = [];
    for (let k = 0; k < 40; k++) out.push(playOut("p" + forget + "-" + k, forget, mistake));
    const scores = out.map((o) => o.run.score).sort((a, b) => a - b), secs = out.map((o) => o.secs).sort((a, b) => a - b);
    return { low: scores[0], mid: scores[20], high: scores[39], secs: secs[20], allOver: out.every((o) => o.run.phase === "over" && o.run.lives === 0) };
  };
  const p5 = trial(0.05, 0.01), p15 = trial(0.15, 0.03), p40 = trial(0.4, 0.1);
  const told = (name, m) => name + ": " + m.low + " to " + m.high + " right (middle " + m.mid + "), about " + m.secs + " s";
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect memory: " + perfect.run.score + " right, the whole list, in about " + perfect.secs + " s");
    [told("forgets 5%", p5), told("forgets 15%", p15), told("forgets 40%", p40)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player who forgets one word in twenty lasts a few minutes", p5.allOver && p5.mid >= 60 && p5.mid <= 220 && p5.secs >= 120, told("forgets 5%", p5));
  t.check("one who forgets more has a shorter run, but never a hopeless one", p15.allOver && p40.allOver && p15.mid < p5.mid && p40.mid < p15.mid && p40.mid >= 5 && p15.mid >= 20, told("15%", p15) + "; " + told("40%", p40));

  t.section("Seen or New: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const wordUp = () => g.row(3).trim().replace(/ /g, "");
  t.check("it is 9 rows of 50", G.rows === 9 && g.rows().length === 9 && g.rows().every((r) => r.length === 50) && G.id === "seen-or-new" && G.title === "Seen or New");
  t.check("before the first run: the name, three lives, what to do and a start button", T().run.phase === "idle" && /^SEEN OR NEW +score 0   best 0$/.test(g.row(0)) && /^lives \*\*\* +streak 0   word 0$/.test(g.row(1)) && g.row(3).trim() === "" && g.row(5).trim() === "have you seen each word before in this run?" && g.row(7).trim() === "[start]" && g.row(8).trim() === "space or enter" && timers.size === 1);
  g.tap("left"); g.tap("right"); g.tap("s"); g.tap("n"); g.go(2000);
  t.check("the answer keys do nothing until a run is started", T().run.phase === "idle" && T().run.history.length === 0);
  g.tap("space");
  const w1 = T().run.current.word;
  t.check("Space starts the run: the first word is up, spelled out, with the two answers under it", T().run.phase === "word" && wordUp() === W[w1] && g.row(3).trim() === W[w1].split("").join(" ") && g.look(g.row(3).indexOf(W[w1][0]), 3) === false && g.row(7).trim().replace(/ +/g, " ") === "[ new ] [ seen ]" && g.row(8).trim().replace(/ +/g, " ") === "left or n right or s" && / word 1$/.test(g.row(1)));
  g.go(5000);
  t.check("there is no hurry: the word waits as long as you like", T().run.phase === "word" && T().run.current.word === w1 && T().run.lives === 3);
  g.tap("left");
  t.check("the left arrow says new: right, shown in green, with the word gone dim", T().run.score === 1 && T().run.phase === "told" && g.row(5).trim() === 'right: "' + W[w1] + '" is new' && g.look(g.row(5).indexOf("right"), 5) === "#9be27a" && g.look(g.row(3).indexOf(W[w1][0]), 3) === true && /score 1   best 1$/.test(g.row(0)));
  g.tap("right"); g.tap("s"); g.tap("space"); g.tap("enter");
  t.check("keys pressed while the answer shows are not taken as the next answer", T().run.score === 1 && T().run.history.length === 1 && T().run.phase === "told");
  g.go(500);
  t.check("then the next word comes by itself", T().run.phase === "word" && T().run.current.word !== w1 && wordUp() === W[T().run.current.word] && g.row(5).trim() === "");

  // Put a chosen word up, new or seen, so each key can be tried.
  const putUp = (seen) => {
    const r = T().run;
    g.go(R.WRONG_MS + 100);
    if (seen) r.current = { word: r.history[0], seen: true, ago: r.history.length - r.history.lastIndexOf(r.history[0]) };
    else r.current = { word: r.deck.pop(), seen: false, ago: 0 };
    r.phase = "word";
    g.go(30);
    return r.current;
  };
  let c = putUp(true);
  g.tap("right");
  t.check("the right arrow says seen", T().run.score === 2 && T().run.streak === 2 && g.row(5).trim() === 'right: you saw "' + W[c.word] + '" ' + c.ago + " words ago");
  c = putUp(true); g.tap("s");
  const sKey = T().run.score === 3;
  c = putUp(false); g.tap("n");
  t.check("S says seen and N says new", sKey && T().run.score === 4 && T().run.streak === 4 && /streak 4 /.test(g.row(1)));
  c = putUp(false); g.click(11, 7);
  const clickNew = T().run.score === 5;
  c = putUp(true); g.click(36, 7);
  t.check("the two words on screen can be clicked instead", clickNew && T().run.score === 6 && T().run.lives === 3);
  c = putUp(false);
  g.click(25, 7); g.click(25, 3); g.click(2, 0);
  ["up", "down", "space", "enter", "x", "7"].forEach((k) => g.tap(k));
  t.check("clicks elsewhere and other keys do nothing while a word is up", T().run.phase === "word" && T().run.score === 6 && T().run.current.word === c.word);
  g.tap("right");
  t.check("a wrong answer costs a life and says what the word was, in red", T().run.lives === 2 && T().run.streak === 0 && T().run.score === 6 && /^lives \*\*- /.test(g.row(1)) && g.row(5).trim() === 'wrong: "' + W[c.word] + '" was new' && g.look(g.row(5).indexOf("wrong"), 5) === "#ff6470");
  g.go(R.WRONG_MS - 200);
  const stillShowing = T().run.phase === "told";
  g.go(300);
  t.check("it stays up long enough to read, then the run goes on", stillShowing && T().run.phase === "word");
  c = putUp(true);
  G.key("left"); G.key("left"); G.key("left"); g.go(R.WRONG_MS + 200); G.key("left"); G.key("left");
  t.check("a key held down counts once, however long it is held", T().run.lives === 1 && T().run.history.length === 8 && T().run.phase === "word" && g.row(5).trim() === "");
  G.keyUp("left");
  c = putUp(true);
  g.tap("n");
  t.check("the answer that takes the last life is shown first", T().run.lives === 0 && T().run.phase === "told" && /^lives --- /.test(g.row(1)) && g.row(5).trim() === 'wrong: you saw "' + W[c.word] + '" ' + c.ago + " words ago");
  g.go(R.WRONG_MS + 100);
  t.check("then the run is over: the score, the best, and a button to go again", T().run.phase === "over" && g.row(5).trim() === "the run is over: 6 right, a new best" && g.look(g.row(5).indexOf("the"), 5) === false && g.row(7).trim() === "[again]" && g.row(3).trim() === "" && /score 6   best 6$/.test(g.row(0)));
  t.check("the best is saved, and the finished run is not kept", JSON.parse(t.store.seenOrNewBest_v1) === 6 && JSON.parse(t.store.seenOrNewRun_v1 || "null") === null);
  g.tap("s"); g.tap("n"); g.tap("left"); g.tap("right");
  t.check("an answer key pressed a moment too late does not throw the result away", T().run.phase === "over" && T().run.score === 6);
  g.tap("enter");
  t.check("Enter starts again, with the best kept", T().run.phase === "word" && T().run.score === 0 && T().run.lives === 3 && T().run.history.length === 0 && /score 0   best 6$/.test(g.row(0)));
  g.tap("right"); g.go(R.WRONG_MS + 100); g.tap("right"); g.go(R.WRONG_MS + 100);
  while (T().run.phase === "word" && T().run.lives > 0) { g.tap(T().run.current.seen ? "left" : "right"); g.go(R.WRONG_MS + 100); }
  t.check("a worse run does not change the best", T().run.phase === "over" && T().run.score < 6 && JSON.parse(t.store.seenOrNewBest_v1) === 6 && g.row(5).trim() === "the run is over: " + T().run.score + " right");
  g.click(23, 7);
  t.check("the again button starts a run too", T().run.phase === "word" && T().run.score === 0);
  Object.assign(T().run, { score: 99999, streak: 99999 }); T().run.history = new Array(1619).fill(0); g.go(30);
  t.check("the top two rows fit at the largest numbers", /^SEEN OR NEW +score 99999   best 6$/.test(g.row(0)) && /^lives \*\*\* +streak 99999   word 1620$/.test(g.row(1)) && g.rows().every((r) => r.length === 50));
  G.stop();
  t.wipe();

  t.section("Seen or New: pausing and saving");
  g = t.open(G);
  g.click(23, 7);
  for (let i = 0; i < 9; i++) { g.tap(T().run.current.seen ? "right" : "left"); g.go(R.RIGHT_MS + 100); }
  g.tap(T().run.current.seen ? "left" : "right"); g.go(R.WRONG_MS + 100);       // one wrong on purpose
  putUp(false);
  const up = T().run.current.word, was = copy(R.runToSave(T().run));
  G.pause();
  t.check("leaving the desktop stops the timer, hides the word and says so", timers.size === 0 && T().timer === null && T().run.phase === "waiting" && g.row(3).trim() === "" && /^PAUSED +until you are back on the desktop$/.test(g.row(5)) && g.row(8).trim() === "the word on screen was not counted" && g.row(7).trim() === "");
  t.check("the word that was up is not counted: same score, same lives, and it will not come back", T().run.score === 9 && T().run.lives === 2 && T().run.history.length === 10 && T().run.skipped.indexOf(up) >= 0 && T().run.deck.indexOf(up) < 0);
  t.check("and the run is saved as it stands", JSON.stringify(JSON.parse(t.store.seenOrNewRun_v1)) === JSON.stringify(was) && was.skipped.indexOf(up) >= 0);
  g.tap("left"); g.tap("right"); g.tap("space"); g.click(11, 7); g.click(36, 7);
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  T().tick();
  t.check("keys, clicks and three hours away change nothing while it is paused", T().run.phase === "waiting" && T().run.score === 9 && T().run.lives === 2 && T().run.history.length === 10 && timers.size === 0);
  G.resume();
  const after = T().run.current;
  t.check("coming back puts up the next word, a different one, at no cost", timers.size === 1 && T().run.phase === "word" && !!after && after.word !== up && T().run.score === 9 && T().run.lives === 2 && wordUp() === W[after.word] && g.row(7).indexOf("[ new ]") >= 0);
  g.tap(after.seen ? "right" : "left");
  t.check("and the run plays on", T().run.score === 10 && T().run.history.length === 11);
  g.go(R.RIGHT_MS + 100);
  putUp(false);
  const up2 = T().run.current.word;
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0);
  const onDisk = JSON.parse(t.store.seenOrNewRun_v1);
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  t.check("opening it again carries on with the next word: score, lives and words seen are all back", T().run.phase === "word" && T().run.score === 10 && T().run.lives === 2 && T().run.history.join() === onDisk.history.join() && T().run.current.word !== up2 && T().run.skipped.indexOf(up2) >= 0 && wordUp() === W[T().run.current.word] && /score 10   best 10$/.test(g.row(0)));
  const up3 = T().run.current;
  G.stop();
  const onDisk2 = JSON.parse(t.store.seenOrNewRun_v1);
  t.check("closing in the middle of a word keeps the run, without that word", timers.size === 0 && onDisk2.score === 10 && onDisk2.lives === 2 && onDisk2.history.length === 11 && (up3.seen || onDisk2.skipped.indexOf(up3.word) >= 0));
  g = t.open(G);
  g.tap(T().run.current.seen ? "left" : "right");      // wrong: one life left
  g.go(300);
  G.stop();
  g = t.open(G);
  t.check("closing while an answer is showing keeps the answer", T().run.lives === 1 && T().run.score === 10 && T().run.history.length === 12 && T().run.phase === "word");
  g.tap(T().run.current.seen ? "left" : "right");      // wrong again: the last life
  G.stop();
  g = t.open(G);
  t.check("a run that was lost just before closing does not come back", T().run.phase === "idle" && T().run.score === 0 && T().run.lives === 3 && T().best === 10 && JSON.parse(t.store.seenOrNewRun_v1 || "null") === null);
  G.stop();

  t.store.seenOrNewRun_v1 = "{ this is not a save";
  t.store.seenOrNewBest_v1 = JSON.stringify({ score: "lots" });
  g = t.open(G);
  const junk1 = T().run.phase === "idle" && T().best === 0 && /best 0$/.test(g.row(0));
  G.stop();
  t.store.seenOrNewRun_v1 = JSON.stringify({ history: [1, 2, 99999], skipped: [], lives: 3, score: 3 });
  t.store.seenOrNewBest_v1 = "77";
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh, and keeps what it can read", junk1 && T().run.phase === "idle" && T().run.history.length === 0 && T().best === 77 && g.rows().every((r) => r.length === 50));
  G.pause();
  const idlePause = /^PAUSED /.test(g.row(5)) && g.row(8).trim() === "" && T().run.phase === "idle";
  G.resume();
  t.check("pausing when no run is going says so and starts nothing", idlePause && T().run.phase === "idle" && g.row(7).trim() === "[start]" && timers.size === 1);
  g.tap("space");
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("s"); G.keyUp("s"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw && T().timer === null);
  t.wipe();
};
