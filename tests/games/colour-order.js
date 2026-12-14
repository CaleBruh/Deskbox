// The checks for Colour Order.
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

  const { colourOrder: G } = await t.load("arcade/games/colour-order.js");
  const R = G.rules;
  const BAD = "#ff9a4d";
  const saved = (key) => JSON.parse(t.store[key] || "null");
  const middle = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  // A run that has been dealt a row and has finished showing it.
  const ready = (seed, level) => {
    const run = R.newRun(), rng = t.seeded(seed);
    if (level) run.level = level;
    R.deal(run, rng);
    R.advance(run, R.showMs(run.level), rng);
    return { run, rng };
  };
  // Answer rightly, or with the first block wrong.
  const answerRight = (run) => { let said = "ok"; while (said === "ok") said = R.place(run, run.row[run.answer.length]); return said; };
  const answerWrong = (run) => { let said = R.place(run, (run.row[0] + 1) % run.colours); while (said === "ok") said = R.place(run, run.row[run.answer.length]); return said; };

  t.section("Colour Order: the rules");
  const C = R.COLOURS;
  t.check("there are six colours, each with its own letter and its own colour", C.length === 6 && new Set(C.map((c) => c.key)).size === 6 && new Set(C.map((c) => c.colour)).size === 6 && C.every((c) => /^[a-z]$/.test(c.key) && c.name[0] === c.key && /^#[0-9a-f]{6}$/.test(c.colour)));
  let run = R.newRun();
  t.check("a new run starts at level 1 with no misses, waiting to start", run.level === 1 && run.misses === 0 && run.cleared === 0 && run.phase === "idle" && run.row.length === 0);
  const sizes = [];
  for (let L = 1; L <= 12; L++) sizes.push(R.blocksAt(L) + "/" + R.coloursAt(R.blocksAt(L)));
  t.check("it starts with 3 blocks from 4 colours and grows to 9 blocks from 6", sizes.join(" ") === "3/4 4/4 5/5 6/5 7/6 8/6 9/6 9/6 9/6 9/6 9/6 9/6" && R.blocksAt(999) === 9 && R.blocksAt(0) === 3, sizes.join(" "));
  let steady = true;
  for (let L = 1; L < 60; L++) {
    const a = R.showMs(L) / R.blocksAt(L), b = R.showMs(L + 1) / R.blocksAt(L + 1);
    if (b > a || R.showMs(L) < 1500 || R.showMs(L) > 6000) steady = false;
  }
  t.check("the row is shown for a few seconds, with less time for each block level by level, down to a limit", steady && R.showMs(1) === 900 + 3 * 620 && R.showMs(99) === 900 + 9 * 320 && R.showMs(7) > R.showMs(13));

  const rng = t.seeded("rows");
  let bad = 0, repeats = 0, firsts = new Set(), counts = [0, 0, 0, 0, 0, 0];
  for (let L = 1; L <= 9; L++) {
    for (let i = 0; i < 300; i++) {
      const blocks = R.blocksAt(L), colours = R.coloursAt(blocks), row = R.makeRow(blocks, colours, rng);
      if (row.length !== blocks || row.some((c) => !Number.isInteger(c) || c < 0 || c >= colours)) bad++;
      if (new Set(row).size < row.length) repeats++;
      if (L === 1) firsts.add(row.join(""));
      if (L === 9) row.forEach((c) => counts[c]++);
    }
  }
  t.check("every row dealt has the right length and only the colours in play", bad === 0, bad + " bad");
  t.check("colours can repeat, rows differ, and every colour comes up about as often", repeats > 1000 && firsts.size > 40 && counts.every((n) => n > 350 && n < 550), repeats + " " + firsts.size + " " + counts.join());
  t.check("the same seed deals the same row", R.makeRow(9, 6, t.seeded("x")).join() === R.makeRow(9, 6, t.seeded("x")).join() && R.makeRow(9, 6, t.seeded("x")).join() !== R.makeRow(9, 6, t.seeded("y")).join());
  t.check("judging marks exactly the places that differ", R.wrongPlaces([0, 1, 2, 3], [0, 1, 2, 3]).length === 0 && R.wrongPlaces([0, 1, 2, 3], [0, 2, 1, 3]).join() === "1,2" && R.wrongPlaces([0, 0, 0], [1, 1, 1]).join() === "0,1,2" && R.wrongPlaces([5], [5]).length === 0 && R.wrongPlaces([1, 2], [1]).join() === "1");

  // The showing.
  run = R.newRun();
  R.deal(run, rng);
  const early = [R.place(run, 0), R.undo(run)];
  const shown = [R.advance(run, R.showMs(1) - 1, rng), run.phase, R.advance(run, 1, rng), run.phase];
  t.check("the row is shown for its time, then hidden, and nothing can be placed while it shows", early.join() === "ignored,false" && shown.join() === ",show,hide,answer" && run.row.length === 3 && run.colours === 4 && run.answer.length === 0, shown.join());

  // Building the answer.
  let m = ready("build");
  run = m.run;
  const one = R.place(run, run.row[0]);
  t.check("a colour goes on the end of your row", one === "ok" && run.answer.length === 1 && run.answer[0] === run.row[0] && run.phase === "answer");
  t.check("a colour that is not in play, or is not a colour, is ignored", [4, 5, 6, -1, 1.5, "1", NaN, undefined].every((c) => R.place(run, c) === "ignored") && run.answer.length === 1);
  const took = [R.undo(run), run.answer.length, R.undo(run), run.answer.length];
  t.check("undo takes the last one back, and does nothing on an empty row", took.join() === "true,0,false,0");
  R.place(run, run.row[0]); R.place(run, (run.row[1] + 1) % 4); R.undo(run);
  const done = answerRight(run);
  t.check("the row is judged when it is full: all right clears the level, and a block taken back is not held against you", done === "right" && run.phase === "right" && run.level === 2 && run.cleared === 1 && run.misses === 0 && run.wrong.length === 0 && R.place(run, 0) === "ignored" && R.undo(run) === false);
  const next = [R.advance(run, R.RIGHT_MS - 1, m.rng), R.advance(run, 1, m.rng)];
  t.check("after a moment the next level is dealt: one more block", next[0] === null && next[1] === "next" && run.phase === "show" && run.row.length === 4 && run.answer.length === 0);

  m = ready("miss", 3);
  run = m.run;
  const oldRow = run.row.join();
  const missed = answerWrong(run);
  t.check("one wrong block makes the answer a miss, and the wrong place is marked", missed === "wrong" && run.phase === "wrong" && run.misses === 1 && run.lost === false && run.wrong.join() === "0" && run.level === 3 && run.answer.length === 5);
  const retry = [R.advance(run, R.WRONG_MS - 1, m.rng), R.advance(run, 1, m.rng)];
  t.check("then a new row is dealt at the same level", retry[0] === null && retry[1] === "retry" && run.phase === "show" && run.row.length === 5 && run.row.join() !== oldRow && run.misses === 1 && run.answer.length === 0);
  R.advance(run, R.showMs(3), m.rng);
  answerRight(run);
  R.advance(run, R.RIGHT_MS, m.rng); R.advance(run, R.showMs(4), m.rng);
  t.check("a right answer wipes the miss", run.misses === 0 && run.level === 4 && run.phase === "answer");
  answerWrong(run);
  R.advance(run, R.WRONG_MS, m.rng); R.advance(run, R.showMs(4), m.rng);
  const second = answerWrong(run);
  const lostNow = run.lost && run.misses === 2 && run.phase === "wrong";
  const over = R.advance(run, R.WRONG_MS, m.rng);
  t.check("two misses in a row at one level end the run", second === "wrong" && lostNow && over === "over" && run.phase === "over" && run.cleared === 3 && R.place(run, 0) === "ignored" && R.advance(run, 99999, m.rng) === null);
  m = ready("top", 999);
  t.check("the level stops at 999", answerRight(m.run) === "right" && m.run.level === 999 && m.run.cleared === 999 && m.run.row.length === 9);

  // Putting a run away.
  const put = (phase) => {
    const mm = ready("away:" + phase, 5), r = mm.run;
    r.misses = 1; r.cleared = 4;
    if (phase === "show") { R.deal(r, mm.rng); R.advance(r, 900, mm.rng); }
    if (phase === "building") { R.place(r, 0); R.place(r, 1); }
    if (phase === "right") answerRight(r);
    if (phase === "wrong") { r.misses = 0; answerWrong(r); }
    if (phase === "countdown") { R.settle(r); R.countDown(r); R.advance(r, 1000, mm.rng); }
    const was = { level: r.level, misses: r.misses };
    const said = R.settle(r);
    return said === "waiting" && r.phase === "waiting" && r.row.length === 0 && r.answer.length === 0 && r.wrong.length === 0 && r.level === was.level && r.misses === was.misses;
  };
  t.check("put away at any moment, the round is dropped and the level and misses are kept", put("show") && put("answer") && put("building") && put("right") && put("wrong") && put("countdown"));
  m = ready("lost"); run = m.run; run.misses = 1;
  answerWrong(run);
  const idle = R.newRun();
  t.check("a run that was just lost stays lost, and a game not yet started stays so", R.settle(run) === "over" && run.phase === "over" && R.runToSave(run) === null && R.settle(idle) === "idle" && R.runToSave(idle) === null);
  m = ready("back", 8); run = m.run; run.misses = 1; run.cleared = 7; R.settle(run);
  const kept = R.runToSave(run), back = R.runFromSave(JSON.parse(JSON.stringify(kept)));
  R.countDown(back);
  const counting = [R.advance(back, R.COUNTDOWN_MS - 1, m.rng), R.advance(back, 1, m.rng)];
  t.check("a kept run comes back, counts down, and deals a new row at the same level", JSON.stringify(kept) === '{"level":8,"misses":1,"cleared":7}' && back.level === 8 && back.misses === 1 && back.cleared === 7 && counting[0] === null && counting[1] === "go" && back.phase === "show" && back.row.length === 9);
  const junk = [null, 7, "run", [], {}, { level: 0, misses: 0 }, { level: 1000, misses: 0 }, { level: 4.5, misses: 0 }, { level: 5, misses: 2 }, { level: 5, misses: -1 }, { level: "5", misses: 0 }, { level: NaN, misses: 0 }];
  const mended = R.runFromSave({ level: 8, misses: 0, cleared: 99 });
  t.check("a damaged run is not brought back, and a bad number in a good one is put right", junk.every((j) => R.runFromSave(j) === null) && mended.level === 8 && mended.cleared === 0 && mended.phase === "waiting");
  t.check("a saved best is made safe", R.tidyBest(12) === 12 && R.tidyBest(12.7) === 12 && R.tidyBest(5000) === 999 && R.tidyBest(-4) === 0 && R.tidyBest(0) === 0 && R.tidyBest("12") === 0 && R.tidyBest(null) === 0 && R.tidyBest(NaN) === 0 && R.tidyBest({}) === 0 && R.tidyBest(Infinity) === 0);
  const longRun = Object.assign(R.newRun(), { level: 999, cleared: 999, misses: 1, colours: 6, row: [0, 1, 2, 3, 4, 5, 0, 1, 2], wrong: [0, 1, 2, 3, 4, 5, 6, 7, 8], until: 3000 });
  const says = ["idle", "show", "answer", "right", "wrong", "over", "countdown", "waiting"].map((phase) => R.say(Object.assign({}, longRun, { phase }), { newBest: true }))
    .concat([R.say(Object.assign({}, longRun, { phase: "wrong", lost: true, misses: 2 })), R.say(Object.assign({}, longRun, { phase: "wrong", wrong: [3] })), R.say(Object.assign({}, longRun, { phase: "over", cleared: 1 })), R.say(Object.assign({}, longRun, { phase: "over", cleared: 0 }))]);
  t.check("everything it can say fits the row, at the longest numbers", says.every((s) => s.length > 0 && s.length <= 50) && says[9] === "1 place wrong, marked x. 1 miss of 2" && says[10] === "the run is over. you cleared 1 level", says.map((s) => s.length).join());

  t.section("Colour Order: test players");
  // A player made of the rules alone. "forget" is the share of blocks it
  // cannot remember; for those it guesses among the colours in play.
  const play = (seed, forget, mostRounds) => {
    const game = t.seeded("game:" + seed), mind = t.seeded("mind:" + seed);
    const r = R.newRun();
    let rounds = 0, misses = 0;
    R.deal(r, game);
    while (r.phase !== "over" && rounds < mostRounds) {
      R.advance(r, R.showMs(r.level), game);
      let said = "ok";
      while (said === "ok") {
        R.advance(r, 700, game);      // a moment to find each key
        said = R.place(r, mind.next() < forget ? mind.int(r.colours) : r.row[r.answer.length]);
      }
      if (said === "wrong") misses++;
      rounds++;
      R.advance(r, said === "right" ? R.RIGHT_MS : R.WRONG_MS, game);
    }
    return { cleared: r.cleared, rounds, misses, seconds: Math.round(r.clock / 1000), over: r.phase === "over", level: r.level };
  };
  const many = (forget, runs) => {
    const all = [];
    for (let i = 0; i < runs; i++) all.push(play(forget + ":" + i, forget, 2000));
    return {
      over: all.every((a) => a.over), least: Math.min(...all.map((a) => a.cleared)), most: Math.max(...all.map((a) => a.cleared)),
      middle: middle(all.map((a) => a.cleared)), seconds: middle(all.map((a) => a.seconds)), rounds: middle(all.map((a) => a.rounds)),
    };
  };
  const told = (name, mm) => name + ": cleared " + mm.least + " to " + mm.most + " levels (middle " + mm.middle + "), a run of " + mm.rounds + " rounds lasting " + mm.seconds + " s";
  const perfect = play("perfect", 0, 60);
  const p5 = many(0.05, 300), p15 = many(0.15, 300), p30 = many(0.3, 300);
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect memory: level " + perfect.cleared + " cleared after " + perfect.rounds + " rounds with " + perfect.misses + " misses, " + perfect.seconds + " s");
    [told("forgets 5% of blocks", p5), told("forgets 15% of blocks", p15), told("forgets 30% of blocks", p30)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player with perfect memory never misses and clears every level put to it", perfect.misses === 0 && perfect.cleared === 60 && perfect.level === 61 && !perfect.over);
  t.check("a player who forgets about one block in seven is beaten, typically at level 3 to 8", p15.over && p15.middle >= 3 && p15.middle <= 8, told("15%", p15));
  t.check("a more forgetful player ends sooner, a less forgetful one goes further", p30.over && p5.over && p30.middle < p15.middle && p15.middle < p5.middle, [p30.middle, p15.middle, p5.middle].join());
  t.check("a typical run lasts between twenty seconds and ten minutes", p30.seconds >= 20 && p15.seconds >= 30 && p15.seconds <= 600 && p5.seconds <= 1200, [p30.seconds, p15.seconds, p5.seconds].join());

  t.section("Colour Order: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const said = () => g.row(16).trim();
  const blockCol = (i) => 7 + i * 5, paletteCol = (c) => 7 + c * 7;
  // The letters on the blocks of a row of the picture ("top" is 4 for the
  // row shown, 8 for yours, 12 for the palette), read off the screen.
  const letters = (top, pitch, n) => { let s = ""; for (let i = 0; i < n; i++) s += g.row(top + 1)[7 + i * pitch + 1]; return s; };
  const lettersOf = (list) => list.map((c) => C[c].key.toUpperCase()).join("");
  const watch = () => { let n = 0; while (T().run.phase !== "answer" && n++ < 2000) g.go(30); };
  const digitOf = (c) => String(c + 1);
  t.check("it is 18 rows of 50, with its name and id", G.rows === 18 && g.rows().length === 18 && g.rows().every((r) => r.length === 50) && G.id === "colour-order" && G.title === "Colour Order");
  t.check("before the first run: the name, empty places, the palette, what to do and a start button", /^COLOUR ORDER +no best yet$/.test(g.row(0)) && /^level 1: 3 blocks, 4 colours +misses 0 of 2$/.test(g.row(1)) && g.row(2) === "┄".repeat(50) && g.row(5).slice(0, 22) === "shown  │ │  │ │  │ │  " && g.row(9).slice(0, 22) === "yours  │ │  │ │  │ │  " &&
    letters(12, 7, 4) === "RYGB" && g.row(15).slice(7, 31).replace(/ +/g, " ") === " 1 2 3 4 " && said() === "remember the row of colours, then build it again" && /^\[start\] +space or enter$/.test(g.row(17)) && timers.size === 1, g.row(15));
  t.check("each palette block is drawn in its own colour, with its letter on it", [0, 1, 2, 3].every((c) => g.look(paletteCol(c), 12) === C[c].colour && g.look(paletteCol(c) + 1, 13) === C[c].colour && g.row(12).slice(paletteCol(c), paletteCol(c) + 3) === "▄▄▄" && g.row(13).slice(paletteCol(c), paletteCol(c) + 3) === "█" + C[c].key.toUpperCase() + "█" && g.row(14).slice(paletteCol(c), paletteCol(c) + 3) === "▀▀▀"));
  g.go(3000); ["left", "right", "up", "down", "1", "r"].forEach((k) => g.tap(k)); g.click(paletteCol(1), 13);
  t.check("nothing happens until you start", T().run.phase === "idle" && T().run.row.length === 0);
  g.tap("space");
  const row1 = T().run.row.slice();
  t.check("Space starts the run: the row is shown, letters and colours, and the meter is full", T().run.phase === "show" && letters(4, 5, 3) === lettersOf(row1) && row1.every((c, i) => g.look(blockCol(i), 4) === C[c].colour) && g.row(2) === "━".repeat(50) && said() === "remember this row" && g.row(17).trim() === "");
  g.go(1500);
  g.tap(digitOf(row1[0])); g.tap(C[row1[0]].key); g.tap("left"); g.click(paletteCol(0), 13);
  const half = g.row(2).indexOf("┄");
  t.check("the meter runs down while the row shows, and keys and clicks do nothing yet", half > 15 && half < 35 && T().run.answer.length === 0 && T().run.phase === "show", String(half));
  watch();
  t.check("then the row is hidden: only question marks, and the place to fill is marked", letters(4, 5, 3) === "???" && g.look(blockCol(0) + 1, 5) === true && g.row(9).slice(7, 22) === "│_│  │ │  │ │  " && g.look(blockCol(0), 9) === false && g.look(blockCol(1), 9) === true && g.row(2) === "┄".repeat(50) &&
    said() === "build it again: keys 1 to 4, or click a colour" && /^\[undo\] +left: undo   right, then space: choose$/.test(g.row(17)), g.row(9));

  // Every way of choosing a colour. The row is set by hand: G R B.
  T().run.row = [2, 0, 3];
  g.tap("3");
  t.check("a digit key adds its colour to your row", T().run.answer.join() === "2" && letters(8, 5, 1) === "G" && g.look(blockCol(0), 8) === C[2].colour && g.row(9).slice(12, 15) === "│_│");
  g.tap("left");
  const undone = T().run.answer.length;
  g.tap("g"); g.tap("5"); g.tap("6"); g.tap("0"); g.tap("p"); g.tap("w"); g.tap("z");
  t.check("the left arrow takes it back; a colour's own letter adds it; keys for colours not in play do nothing", undone === 0 && T().run.answer.join() === "2" && letters(8, 5, 1) === "G");
  G.key("1"); G.key("1"); G.key("1");
  t.check("a key held down counts once", T().run.answer.join() === "2,0" && T().run.phase === "answer");
  G.keyUp("1");
  g.click(2, 17);
  const afterUndo = T().run.answer.join();
  g.click(paletteCol(0) + 1, 12);
  t.check("a click on [undo] takes one back, and a click on a palette block adds it", afterUndo === "2" && T().run.answer.join() === "2,0" && letters(8, 5, 2) === "GR");
  g.tap("space");
  const shownMarker = g.row(15).slice(7, 10) === "[1]" && T().run.answer.length === 2;
  g.tap("right"); g.tap("down"); g.tap("down"); g.tap("down"); g.tap("up");
  const onBlue = g.row(15).slice(paletteCol(3), paletteCol(3) + 3) === "[4]" && g.row(15).slice(7, 10) === " 1 ";
  g.tap("space");
  t.check("with the arrows alone: right and down move a marker (round the end), up moves it back, Space adds", shownMarker && onBlue && T().run.phase === "right" && T().run.answer.join() === "2,0,3");
  t.check("a full row that is right: both rows are shown, every place marked =, and the best is saved", letters(4, 5, 3) === "GRB" && letters(8, 5, 3) === "GRB" && g.row(7).slice(7, 22).replace(/ /g, "") === "===" && g.look(blockCol(0) + 1, 7) === true && said() === "right: level 1 cleared, a new best" &&
    saved("colourOrderBest_v1") === 1 && /best level 1$/.test(g.row(0)) && /^level 1: 3 blocks/.test(g.row(1)) && T().run.level === 2, g.row(7));
  g.go(1600);
  t.check("then the next level is shown: one block more", T().run.phase === "show" && T().run.row.length === 4 && /^level 2: 4 blocks, 4 colours +misses 0 of 2$/.test(g.row(1)) && letters(4, 5, 4) === lettersOf(T().run.row));

  // A wrong answer.
  watch();
  T().run.row = [1, 1, 3, 0];
  ["2", "3", "4", "2"].forEach((k) => g.tap(k));
  t.check("a wrong answer shows both rows one above the other, with an x at each wrong place", T().run.phase === "wrong" && letters(4, 5, 4) === "YYBR" && letters(8, 5, 4) === "YGBY" && g.row(7).slice(7, 27).replace(/ /g, "") === "=x=x" && g.look(blockCol(1) + 1, 7) === BAD && g.look(blockCol(3) + 1, 7) === BAD && g.look(blockCol(0) + 1, 7) === true &&
    said() === "2 places wrong, marked x. 1 miss of 2" && /misses 1 of 2$/.test(g.row(1)) && T().run.wrong.join() === "1,3", g.row(7));
  g.tap("1"); g.tap("left"); g.tap("space");
  t.check("nothing can be changed once it is judged", T().run.answer.join() === "1,2,3,1" && T().run.phase === "wrong");
  g.go(3600);
  t.check("then a new row of the same length is shown", T().run.phase === "show" && T().run.row.length === 4 && T().run.misses === 1 && T().run.level === 2);
  watch();
  T().run.row = [0, 0, 0, 0];
  ["1", "1", "1", "2"].forEach((k) => g.tap(k));
  t.check("a second miss in a row is the end of the run", T().run.phase === "wrong" && T().run.lost && said() === "1 place wrong, marked x. the run is over");
  g.go(3600);
  t.check("the run is over: it says how far you got, leaves both rows up and offers another go", T().run.phase === "over" && said() === "the run is over. you cleared 1 level" && /^\[again\] +space or enter$/.test(g.row(17)) && letters(4, 5, 4) === "RRRR" && letters(8, 5, 4) === "RRRY" && saved("colourOrderRun_v1") === null && saved("colourOrderBest_v1") === 1);
  g.tap("1"); g.tap("left"); g.click(paletteCol(1), 13);
  t.check("a stray key or click after the end changes nothing", T().run.phase === "over" && letters(8, 5, 4) === "RRRY");
  g.click(3, 17);
  t.check("a click on [again] starts a new run at level 1", T().run.phase === "show" && T().run.level === 1 && T().run.misses === 0 && T().run.cleared === 0 && /best level 1$/.test(g.row(0)));
  watch(); T().run.row = [0, 0, 0]; ["2", "2", "2"].forEach((k) => g.tap(k)); g.go(3600); watch(); T().run.row = [0, 0, 0]; ["2", "2", "2"].forEach((k) => g.tap(k)); g.go(3600);
  t.check("a run with nothing cleared says so and leaves the best alone", T().run.phase === "over" && said() === "the run is over. you cleared 0 levels" && saved("colourOrderBest_v1") === 1);
  g.tap("enter");
  t.check("Enter starts again too", T().run.phase === "show" && T().run.level === 1);
  // The longest row, all six colours and the longest numbers.
  T().run.level = 998; T().run.misses = 1; T().run.until = T().run.clock;
  g.go(30); g.go(30);
  T().run.level = 999; R.deal(T().run, t.seeded("long")); T().run.row = [0, 1, 2, 3, 4, 5, 5, 4, 3];
  g.go(30);
  const wide = letters(4, 5, 9) === "RYGBPWWPB" && g.row(5).slice(47, 50) === "█B█" && letters(12, 7, 6) === "RYGBPW" && g.row(15).slice(7, 50).replace(/ +/g, " ").trim() === "1 2 3 4 5 6" && /^level 999: 9 blocks, 6 colours +misses 1 of 2$/.test(g.row(1));
  watch();
  ["r", "y", "g", "b", "p", "w"].forEach((k) => g.tap(k)); g.tap("6"); g.tap("5");
  g.click(paletteCol(3) - 1, 15);
  t.check("nine blocks from six colours fit the 50 columns, with every letter key, and so do the top rows", wide && T().run.phase === "right" && letters(8, 5, 9) === "RYGBPWWPB" && g.row(9).slice(47, 50) === "█B█" && /^COLOUR ORDER +best level 999$/.test(g.row(0)) && said() === "right: level 999 cleared, a new best" && g.rows().every((r) => r.length === 50), g.row(1));
  G.stop();
  t.wipe();

  t.section("Colour Order: pausing and saving");
  g = t.open(G);
  g.click(2, 17);
  t.check("a click on [start] starts the first run too", T().run.phase === "show");
  // Clear two levels, miss once, then pause while a row is being shown.
  for (let i = 0; i < 2; i++) { watch(); T().run.row.slice().forEach((c) => g.tap(digitOf(c))); g.go(1600); }
  watch(); g.tap(digitOf((T().run.row[0] + 1) % 5)); T().run.row.slice(1).forEach((c) => g.tap(digitOf(c))); g.go(3600);
  g.go(900);
  const shownRow = T().run.row.join();
  const showing = T().run.phase === "show" && letters(4, 5, 5) === lettersOf(T().run.row);
  G.pause();
  t.check("leaving the desktop takes the row down and says so", showing && timers.size === 0 && T().timer === null && T().view.paused && letters(4, 5, 5) === "     " && letters(8, 5, 5) === "     " && g.row(2) === "┄".repeat(50) && /^PAUSED +until you are back on the desktop$/.test(g.row(16)) && T().run.phase === "waiting" && T().run.row.length === 0 && g.row(17).trim() === "");
  t.check("the run is saved: its level and its miss, but not the row", JSON.stringify(saved("colourOrderRun_v1")) === '{"level":3,"misses":1,"cleared":2}');
  ["1", "left", "space", "enter", "r"].forEach((k) => g.tap(k)); g.click(2, 17); g.click(paletteCol(0), 13);
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  t.check("keys and clicks while paused do nothing", T().run.phase === "waiting" && T().view.paused);
  G.resume();
  const counted = [said()];
  g.go(1020); counted.push(said()); g.go(1020); counted.push(said());
  t.check("coming back, even hours later, counts down 3, 2, 1 with no row in sight", timers.size === 1 && counted.join("|") === "carrying on at level 3 in 3|carrying on at level 3 in 2|carrying on at level 3 in 1" && T().run.phase === "countdown" && letters(4, 5, 5) === "     ", counted.join("|"));
  g.go(1020);
  t.check("then a new row is dealt and shown for its full time: never the old one again, and no miss counted", T().run.phase === "show" && T().run.row.length === 5 && T().run.row.join() !== shownRow && T().run.until - T().run.clock > R.showMs(3) - 100 && T().run.misses === 1 && T().run.level === 3 && T().run.cleared === 2);
  // A pause in the middle of building an answer.
  watch(); g.tap("1"); g.tap("2");
  G.pause(); G.resume(); g.go(3100);
  t.check("a pause in the middle of an answer costs nothing either: a new row, the same misses", T().run.phase === "show" && T().run.answer.length === 0 && T().run.misses === 1 && T().run.level === 3);
  // Time that jumps without a pause (the Mac was busy, or asleep).
  const clockWas = T().run.clock;
  t.clock.now += 60 * 1000; g.peek().tick();
  t.check("a slow moment moves the showing on by a quarter of a second at most", T().run.clock - clockWas === 250 && T().run.phase === "show");
  // Pause, then close, then open again.
  watch(); g.tap("1");
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0 && JSON.stringify(saved("colourOrderRun_v1")) === '{"level":3,"misses":1,"cleared":2}');
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  t.check("opening it again brings the run back with a countdown", T().run.phase === "countdown" && T().run.level === 3 && T().run.misses === 1 && T().run.cleared === 2 && said() === "carrying on at level 3 in 3" && /best level 2$/.test(g.row(0)) && timers.size === 1);
  g.go(3100); watch();
  T().run.row.slice().forEach((c) => g.tap(C[c].key));
  t.check("and it can be carried on and won", T().run.phase === "right" && T().run.level === 4 && saved("colourOrderBest_v1") === 3);
  G.stop();
  t.check("closing just after a right answer keeps the next level", JSON.stringify(saved("colourOrderRun_v1")) === '{"level":4,"misses":0,"cleared":3}' && timers.size === 0);

  t.store.colourOrderRun_v1 = "{ this is not a save";
  t.store.colourOrderBest_v1 = JSON.stringify({ level: "lots" });
  g = t.open(G);
  const junk1 = T().run.phase === "idle" && T().best === 0 && /no best yet$/.test(g.row(0)) && T().run.level === 1;
  G.stop();
  t.store.colourOrderRun_v1 = JSON.stringify({ level: 4000, misses: -2, cleared: "x" });
  t.store.colourOrderBest_v1 = JSON.stringify(17);
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh and keeps what it can read", junk1 && T().run.phase === "idle" && T().run.level === 1 && T().best === 17 && /best level 17$/.test(g.row(0)) && g.rows().every((r) => r.length === 50));
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("1"); G.keyUp("1"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw && T().timer === null && T().screen === null);
  t.wipe();
};
