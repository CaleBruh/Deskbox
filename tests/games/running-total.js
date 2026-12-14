// The checks for Running Total.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time. (Set CHANCE to another number from 0 to 1 to try another way.)
  vm.runInContext("Math.random = function () { return " + (Number(process.env.CHANCE) || 0.37) + "; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { runningTotal: G } = await t.load("arcade/games/running-total.js");
  const R = G.rules;
  const GOOD = "#9be27a", BAD = "#ff9a4d";
  const saved = (key) => JSON.parse(t.store[key] || "null");
  const middle = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const plus = (n) => ({ op: "+", n }), minus = (n) => ({ op: "-", n }), times = (n) => ({ op: "x", n });
  // A run that has been dealt a sum and has finished showing it.
  const ready = (seed, level) => {
    const run = R.newRun(), rng = t.seeded(seed);
    if (level) run.level = level;
    R.deal(run, rng);
    R.advance(run, R.showMs(run.level), rng);
    return { run, rng };
  };
  // Type a number and answer it.
  const say = (run, n) => { String(n).split("").forEach((d) => R.type(run, d)); return R.answer(run); };

  t.section("Running Total: the rules");
  let run = R.newRun();
  t.check("a new run starts at level 1 with three lives, waiting to start", run.level === 1 && run.lives === 3 && run.cleared === 0 && run.phase === "idle" && run.items.length === 0);
  const counts = [], biggest = [];
  for (let L = 1; L <= 16; L++) { counts.push(R.countAt(L)); biggest.push(R.biggestAt(L)); }
  let quicker = true;
  for (let L = 1; L < 40; L++) if (R.paceMs(L + 1) > R.paceMs(L)) quicker = false;
  t.check("it starts with 4 numbers up to 5, and grows to 10 numbers up to 20", counts.join(" ") === "4 4 5 5 6 6 7 7 8 8 9 9 10 10 10 10" && biggest[0] === 5 && biggest[15] === 20 && R.countAt(999) === 10 && R.biggestAt(999) === 20, counts.join(" ") + " / " + biggest.join(" "));
  t.check("each number stays up a little less long level by level, down to a limit", quicker && R.paceMs(1) === 1500 && R.paceMs(999) === 650 && R.showMs(1) === R.LEAD_MS + 4 * (1500 + R.GAP_MS));

  // Thousands of sums at every level.
  const rng = t.seeded("sums");
  let below = 0, tooBig = 0, wrongLength = 0, earlyMinus = 0, earlyDouble = 0, twoDoubles = 0, firstDouble = 0, bigEarly = 0;
  let minusSeen = 0, doubleSeen = 0, sums = 0, longest = 0, widest = 0, largest = 0;
  for (let L = 1; L <= 30; L++) {
    for (let i = 0; i < 300; i++) {
      const items = R.makeSum(L, rng);
      sums++;
      if (items.length !== R.countAt(L)) wrongLength++;
      const totals = R.totalsOf(items);
      if (totals.some((v) => v < 0)) below++;
      largest = Math.max(largest, ...totals);
      if (String(Math.max(...totals)).length > R.MOST_DIGITS) tooBig++;
      const minuses = items.filter((it) => it.op === "-").length, doubles = items.filter((it) => it.op === "x").length;
      if (L < R.MINUS_FROM && minuses) earlyMinus++;
      if (L < R.DOUBLE_FROM && doubles) earlyDouble++;
      if (doubles > 1) twoDoubles++;
      if (items[0].op !== "+") firstDouble++;
      if (L <= 2 && items.some((it) => it.n > 6 || it.n < 1)) bigEarly++;
      if (items.some((it) => it.op !== "x" && (it.n < 1 || it.n > R.biggestAt(L)))) tooBig++;
      if (minuses) minusSeen++;
      if (doubles) doubleSeen++;
      longest = Math.max(longest, R.written(items).length);
      if (L >= 13) widest = Math.max(widest, R.written(items).length);
    }
  }
  t.check("the running total never goes below 0, at any number of any sum", below === 0, below + " of " + sums);
  t.check("levels 1 and 2 are small additions only: nothing above 6, no taking away", earlyMinus === 0 && bigEarly === 0 && earlyDouble === 0);
  t.check("taking away comes in at level 3, doubling at level 7: at most once, and never first", minusSeen > 3000 && doubleSeen > 1500 && twoDoubles === 0 && firstDouble === 0 && earlyDouble === 0, minusSeen + " " + doubleSeen);
  t.check("every sum has the right length and numbers in range, and its total fits the answer", wrongLength === 0 && tooBig === 0 && largest >= 100, "largest total " + largest);
  t.check("the whole sum written out fits the 50 columns, even the longest", longest <= 50 && widest >= 35, "longest " + longest);
  t.check("the sums are added up rightly", R.totalOf([plus(7), minus(3), times(2)]) === 8 && R.totalsOf([plus(7), minus(3), times(2), plus(1)]).join() === "7,4,8,9" && R.written([plus(7), minus(3), times(2)]) === "+7 -3 x2 = 8" && R.totalOf([]) === 0 && R.flashText(minus(12)) === "-12");
  t.check("the same seed deals the same sum", JSON.stringify(R.makeSum(12, t.seeded("x"))) === JSON.stringify(R.makeSum(12, t.seeded("x"))) && JSON.stringify(R.makeSum(12, t.seeded("x"))) !== JSON.stringify(R.makeSum(12, t.seeded("y"))));

  // The showing: a moment to get ready, then one number at a time.
  run = R.newRun();
  R.deal(run, rng);
  const seen = [];
  for (let ms = 0; ms < R.showMs(1) - 10; ms += 10) {
    const s = R.showing(run), mark = s.index < 0 ? "ready" : s.up ? String(s.index) : "-";
    if (seen[seen.length - 1] !== mark) seen.push(mark);
    R.advance(run, 10, rng);
  }
  const early = [R.type(run, "4"), R.answer(run), R.rubOut(run)];
  t.check("the numbers come one at a time, each in the place of the last, with a blank between", seen.join(" ") === "ready 0 - 1 - 2 - 3 -" && early.join() === "false,ignored,false" && run.phase === "show", seen.join(" "));
  t.check("then they are gone and the answer is asked for", R.advance(run, 10, rng) === "hide" && run.phase === "answer" && R.showing(run).index === -1);

  // Typing an answer.
  let m = ready("type");
  run = m.run;
  const typed = [R.type(run, "0"), run.typed, R.type(run, "0"), run.typed, R.type(run, "7"), run.typed, R.type(run, 1), R.type(run, "2"), R.type(run, "3"), run.typed, R.type(run, "4"), run.typed];
  t.check("digits are typed one by one, a leading 0 is replaced, and four digits is the most", typed.join() === "true,0,true,0,true,7,true,true,true,7123,false,7123", typed.join());
  t.check("only single digits can be typed", ["a", "10", "", "-", null, undefined, 1.5].every((d) => R.type(run, d) === false) && run.typed === "7123");
  const rubbed = [R.rubOut(run), run.typed, R.rubOut(run), R.rubOut(run), R.rubOut(run), run.typed, R.rubOut(run), R.answer(run)];
  t.check("rubbing out takes the last digit off; nothing typed cannot be answered", rubbed.join() === "true,712,true,true,true,,false,ignored" && run.phase === "answer");
  const total = R.totalOf(run.items);
  t.check("the right total clears the level", say(run, total) === "right" && run.phase === "right" && run.level === 2 && run.cleared === 1 && run.lives === 3 && run.said === total && R.type(run, "1") === false);
  const next = [R.advance(run, R.RIGHT_MS - 1, m.rng), R.advance(run, 1, m.rng)];
  t.check("after a moment the next sum is dealt", next.join() === ",next" && run.phase === "show" && run.items.length === R.countAt(2) && run.typed === "");

  m = ready("miss", 5);
  run = m.run;
  const oldSum = JSON.stringify(run.items);
  const missed = say(run, R.totalOf(run.items) + 1);
  t.check("a wrong total costs a life, and the same level is dealt again with a new sum", missed === "wrong" && run.lives === 2 && run.level === 5 && !run.lost &&
    R.advance(run, R.WRONG_MS, m.rng) === "retry" && run.phase === "show" && run.level === 5 && JSON.stringify(run.items) !== oldSum);
  R.advance(run, R.showMs(5), m.rng); say(run, R.totalOf(run.items));
  R.advance(run, R.RIGHT_MS, m.rng); R.advance(run, R.showMs(6), m.rng); say(run, R.totalOf(run.items) + 3);
  const twoLeft = run.lives;
  R.advance(run, R.WRONG_MS, m.rng); R.advance(run, R.showMs(6), m.rng); say(run, R.totalOf(run.items) + 3);
  const lostNow = run.lost && run.phase === "wrong";
  t.check("misses do not have to be in a row: the third one ends the run", twoLeft === 1 && lostNow && R.advance(run, R.WRONG_MS, m.rng) === "over" && run.phase === "over" && run.cleared === 5 && R.type(run, "1") === false && R.advance(run, 99999, m.rng) === null);
  m = ready("top", 999);
  t.check("the level stops at 999", say(m.run, R.totalOf(m.run.items)) === "right" && m.run.level === 999 && m.run.cleared === 999);

  // Putting a run away.
  const put = (phase) => {
    const mm = ready("away:" + phase, 6), r = mm.run;
    r.lives = 2; r.cleared = 5;
    if (phase === "show") { R.deal(r, mm.rng); R.advance(r, 2000, mm.rng); }
    if (phase === "typing") { R.type(r, "4"); }
    if (phase === "right") say(r, R.totalOf(r.items));
    if (phase === "wrong") say(r, R.totalOf(r.items) + 1);
    if (phase === "countdown") { R.settle(r); R.countDown(r); R.advance(r, 1000, mm.rng); }
    const was = { level: r.level, lives: r.lives };
    return R.settle(r) === "waiting" && r.phase === "waiting" && r.items.length === 0 && r.typed === "" && r.level === was.level && r.lives === was.lives;
  };
  t.check("put away at any moment, the sum is dropped and the level and lives are kept", put("show") && put("answer") && put("typing") && put("right") && put("wrong") && put("countdown"));
  m = ready("lost"); run = m.run; run.lives = 1;
  say(run, R.totalOf(run.items) + 1);
  const idle = R.newRun();
  t.check("a run that was just lost stays lost, and a game not yet started stays so", R.settle(run) === "over" && R.runToSave(run) === null && R.settle(idle) === "idle" && R.runToSave(idle) === null);
  m = ready("back", 8); run = m.run; run.lives = 2; run.cleared = 7; R.settle(run);
  const kept = R.runToSave(run), back = R.runFromSave(JSON.parse(JSON.stringify(kept)));
  R.countDown(back);
  const counting = [R.advance(back, R.COUNTDOWN_MS - 1, m.rng), R.advance(back, 1, m.rng)];
  t.check("a kept run comes back, counts down, and deals a new sum at the same level", JSON.stringify(kept) === '{"level":8,"lives":2,"cleared":7}' && back.level === 8 && back.lives === 2 && counting.join() === ",go" && back.phase === "show" && back.items.length === R.countAt(8));
  const junk = [null, 7, "run", [], {}, { level: 0, lives: 2 }, { level: 1000, lives: 2 }, { level: 4.5, lives: 2 }, { level: 5, lives: 0 }, { level: 5, lives: 4 }, { level: "5", lives: 2 }, { level: NaN, lives: 2 }];
  const mended = R.runFromSave({ level: 8, lives: 3, cleared: 99 });
  t.check("a damaged run is not brought back, and a bad number in a good one is put right", junk.every((j) => R.runFromSave(j) === null) && mended.level === 8 && mended.cleared === 0 && mended.phase === "waiting");
  t.check("a saved best is made safe", R.tidyBest(12) === 12 && R.tidyBest(12.7) === 12 && R.tidyBest(5000) === 999 && R.tidyBest(-4) === 0 && R.tidyBest("12") === 0 && R.tidyBest(null) === 0 && R.tidyBest(NaN) === 0 && R.tidyBest(Infinity) === 0);
  const longRun = Object.assign(R.newRun(), { level: 999, cleared: 999, lives: 1, said: 9999, items: [plus(20), plus(20), plus(20), plus(20), plus(20), plus(20), plus(20), times(2), plus(20), plus(20)], until: 3000 });
  const says = ["idle", "show", "answer", "right", "wrong", "over", "countdown", "waiting"].map((phase) => R.say(Object.assign({}, longRun, { phase }), { newBest: true }))
    .concat([R.say(Object.assign({}, longRun, { phase: "wrong", lost: true, lives: 0 })), R.say(Object.assign({}, longRun, { phase: "wrong", lives: 2, said: 1 }))]);
  t.check("everything it can say fits the row, at the longest numbers", says.every((s) => s.length > 0 && s.length <= 50) && says[8] === "you said 9999. the total was 320. the run is over" && R.written(longRun.items).length <= 50, says.map((s) => s.length).join());

  t.section("Running Total: test players");
  // A player made of the rules alone. "forget" is the share of numbers it
  // gets wrong in its head: it adds one too many or one too few, or forgets
  // to double. It knows the total is never below 0.
  const play = (seed, forget, mostRounds) => {
    const game = t.seeded("game:" + seed), mind = t.seeded("mind:" + seed);
    const r = R.newRun();
    let rounds = 0, misses = 0;
    R.deal(r, game);
    while (r.phase !== "over" && rounds < mostRounds) {
      R.advance(r, R.showMs(r.level), game);
      let head = 0;
      r.items.forEach((item) => {
        if (mind.next() >= forget) head = R.stepOf(head, item);
        else if (item.op !== "x") head = R.stepOf(head, { op: item.op, n: item.n + (mind.next() < 0.5 ? 1 : -1) });
      });
      R.advance(r, 2500, game);      // a moment to type it
      const said = say(r, Math.max(0, head));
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
  const p3 = many(0.03, 300), p8 = many(0.08, 300), p20 = many(0.2, 300);
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect memory: level " + perfect.cleared + " cleared after " + perfect.rounds + " rounds with " + perfect.misses + " misses, " + perfect.seconds + " s");
    [told("slips on 3% of numbers", p3), told("slips on 8% of numbers", p8), told("slips on 20% of numbers", p20)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player who never slips never misses and clears every level put to it", perfect.misses === 0 && perfect.cleared === 60 && perfect.level === 61 && !perfect.over);
  t.check("a player who slips on about one number in twelve is beaten, typically at level 3 to 12", p8.over && p8.middle >= 3 && p8.middle <= 12, told("8%", p8));
  t.check("a player who slips more ends sooner, one who slips less goes further", p20.over && p3.over && p20.middle < p8.middle && p8.middle < p3.middle, [p20.middle, p8.middle, p3.middle].join());
  t.check("a typical run lasts between half a minute and a quarter of an hour", p20.seconds >= 30 && p8.seconds >= 60 && p8.seconds <= 900 && p3.seconds <= 1800, [p20.seconds, p8.seconds, p3.seconds].join());

  t.section("Running Total: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const said = () => g.row(11).trim();
  // The big text as it should look on rows 4 to 8.
  const bigLooks = (text) => { const rows = R.bigRows(text), col = Math.floor((50 - rows[0].length) / 2); return rows.map((r) => (" ".repeat(col) + r).padEnd(50)); };
  const bigIs = (text) => bigLooks(text).every((r, i) => g.row(4 + i) === r);
  const bigBlank = () => [4, 5, 6, 7, 8].every((r) => g.row(r).trim() === "");
  const digitCol = (d) => d * 5 + 2;
  const watch = () => { let n = 0; while (T().run.phase !== "answer" && n++ < 3000) g.go(30); };
  t.check("it is 16 rows of 50, with its name and id", G.rows === 16 && g.rows().length === 16 && g.rows().every((r) => r.length === 50) && G.id === "running-total" && G.title === "Running Total");
  t.check("before the first run: the name, what to do, the rule about 0, the digits and a start button", /^RUNNING TOTAL +no best yet$/.test(g.row(0)) && /^level 1: 4 numbers +lives \*\*\*$/.test(g.row(1)) && g.row(2) === "┄".repeat(50) && bigBlank() &&
    said() === "add up the numbers as they flash by, from 0" && g.row(12).trim() === "the total starts at 0 and never goes below 0" && g.row(13).trim() === "[0]  [1]  [2]  [3]  [4]  [5]  [6]  [7]  [8]  [9]" && g.look(digitCol(5), 13) === true &&
    /^\[start\] +space or enter$/.test(g.row(14)) && timers.size === 1);
  g.go(3000); ["left", "right", "up", "down", "1", "x"].forEach((k) => g.tap(k)); g.click(digitCol(1), 13);
  t.check("nothing happens until you start", T().run.phase === "idle" && T().run.items.length === 0);
  g.tap("space");
  T().run.items = [plus(7), plus(3), minus(4), times(2)];
  g.go(30);
  t.check("Space starts the run: a moment to get ready first", T().run.phase === "show" && bigBlank() && g.row(9).trim() === "get ready" && said() === "keep the running total in your head" && g.row(14).trim() === "");
  // Watch the whole showing, frame by frame, as a player would.
  const frames = [];
  let n = 0;
  while (T().run.phase === "show" && n++ < 1000) {
    const shown = bigBlank() ? "" : ["+7", "+3", "-4", "x2"].find((f) => bigIs(f)) || "?";
    if (frames[frames.length - 1] !== shown) frames.push(shown);
    g.go(30);
  }
  t.check("on screen the numbers come one at a time, in big figures, with a blank between", frames.join(" ") === " +7  +3  -4  x2 " && n > 200, JSON.stringify(frames));
  t.check("then the answer is asked for", T().run.phase === "answer" && bigIs("_") && g.row(9).trim() === "your answer" && said() === "type the total, then press enter" && g.look(digitCol(5), 13) === false &&
    /^\[undo\]   \[answer\] +left: undo   enter: answer$/.test(g.row(14)) && /or: right moves a marker, space presses it$/.test(g.row(15)) && g.row(2) === "━".repeat(50));
  g.tap("1"); g.tap("9");
  const typedTwo = bigIs("19_");
  g.tap("left");
  const rubbedOne = bigIs("1_");
  g.tap("2"); g.tap("a"); g.tap("x");
  t.check("digit keys type, and the left arrow rubs out, in big figures", typedTwo && rubbedOne && T().run.typed === "12" && bigIs("12_"));
  g.tap("enter");
  t.check("Enter answers: the right total is shown big and in green, and the whole sum is written out", T().run.phase === "right" && bigIs("12") && g.look(Math.floor((50 - R.bigRows("12")[0].length) / 2) + 2, 4) === GOOD && g.row(9).trim() === "the total" && g.row(10).trim() === "+7 +3 -4 x2 = 12", g.row(10));
  t.check("it says the level is cleared, and the best is saved", said() === "right: level 1 cleared, a new best" && saved("runningTotalBest_v1") === 1 && /best level 1$/.test(g.row(0)) && /^level 1: 4 numbers/.test(g.row(1)) && T().run.level === 2, said());
  g.go(2300);
  t.check("then the next sum starts", T().run.phase === "show" && T().run.level === 2 && /^level 2: 4 numbers/.test(g.row(1)));

  // A miss, typed with the mouse.
  watch();
  T().run.items = [plus(5), plus(5), plus(1), plus(2)];
  g.click(digitCol(1), 13); g.click(digitCol(4), 13); g.click(digitCol(9), 13); g.click(1, 14);
  const byMouse = T().run.typed === "14";
  g.click(digitCol(2), 13); g.click(digitCol(2), 13);
  const clickAnswer = g.find("[answer]");
  g.click(clickAnswer.col + 2, clickAnswer.row);
  const firstBig = Math.floor((50 - R.bigRows("13")[0].length) / 2);
  t.check("clicks on the digits type, [undo] rubs out, [answer] answers", byMouse && T().run.phase === "wrong" && T().run.said === 1422);
  t.check("a miss shows the right total in orange and the sum, says what you said and costs a life", bigIs("13") && g.look(firstBig, 4) === BAD && g.row(10).trim() === "+5 +5 +1 +2 = 13" && said() === "you said 1422. the total was 13. 2 lives left" && /lives \*\*-$/.test(g.row(1)));
  g.tap("1"); g.tap("left"); g.tap("enter"); g.click(digitCol(3), 13);
  t.check("nothing can be changed once it is judged", T().run.phase === "wrong" && T().run.said === 1422);
  g.go(4300);
  // With the arrows alone.
  watch();
  T().run.items = [plus(2), plus(2), plus(2), plus(1)];
  g.tap("space");
  const shownMarker = g.row(13).slice(1, 4) === "{0}" && T().run.typed === "";
  for (let i = 0; i < 7; i++) g.tap("right");
  g.tap("space");
  for (let i = 0; i < 8; i++) g.tap("up");
  const onAnswer = g.row(13).indexOf("{") < 0 && g.find("{answer}") !== null;
  g.tap("down"); g.tap("up"); g.tap("space");
  t.check("with the arrows alone: a marker moves over the digits and [answer], round the end, and Space presses", shownMarker && onAnswer && T().run.phase === "right" && T().run.said === 7);
  g.go(2300); watch();
  G.key("5"); G.key("5"); G.key("5");
  t.check("a digit held down types once", T().run.typed === "5");
  G.keyUp("5");
  // Two more misses end the run.
  g.tap("enter");
  if (T().run.phase === "right") { g.go(2300); watch(); g.tap("9"); g.tap("9"); g.tap("9"); g.tap("9"); g.tap("enter"); }
  g.go(4300); watch(); g.tap("9"); g.tap("9"); g.tap("9"); g.tap("9"); g.tap("enter");
  t.check("the third miss is the end of the run", T().run.phase === "wrong" && T().run.lost && /the run is over$/.test(said()));
  g.go(4300);
  t.check("the run is over: it says how far you got, keeps the sum in sight and offers another go", T().run.phase === "over" && /^the run is over. you cleared \d+ levels?$/.test(said()) && g.row(10).trim().length > 10 && /^\[again\] +space or enter$/.test(g.row(14)) && saved("runningTotalRun_v1") === null);
  g.tap("1"); g.tap("left"); g.click(digitCol(1), 13);
  t.check("a stray key or click after the end changes nothing", T().run.phase === "over");
  g.click(2, 14);
  t.check("a click on [again] starts a new run at level 1", T().run.phase === "show" && T().run.level === 1 && T().run.lives === 3 && T().run.cleared === 0);
  // The longest things on screen.
  T().run.level = 999; T().run.cleared = 998; T().run.lives = 1;
  R.deal(T().run, t.seeded("long"));
  T().run.items = [plus(20), plus(20), plus(20), plus(20), plus(20), plus(20), plus(20), times(2), plus(20), plus(20)];
  watch();
  ["9", "9", "9", "9", "9"].forEach((k) => g.tap(k));
  const fourDigits = bigIs("9999_");
  g.tap("enter");
  t.check("the longest answer, total and sum fit the 50 columns", fourDigits && T().run.phase === "wrong" && g.row(10).trim() === "+20 +20 +20 +20 +20 +20 +20 x2 +20 +20 = 320" && said() === "you said 9999. the total was 320. the run is over" && /^level 999: 10 numbers +lives -{3}$/.test(g.row(1)) && g.rows().every((r) => r.length === 50), g.row(1));
  g.go(4300);
  g.tap("enter");
  t.check("Enter starts again too", T().run.phase === "show" && T().run.level === 1);
  G.stop();
  t.wipe();

  t.section("Running Total: pausing and saving");
  g = t.open(G);
  g.click(2, 14);
  // Clear two levels, miss once, then pause while a number is up.
  for (let i = 0; i < 2; i++) { watch(); g.tap(String(R.totalOf(T().run.items)).slice(0, 1)); String(R.totalOf(T().run.items)).slice(1).split("").forEach((d) => g.tap(d)); g.tap("enter"); g.go(2300); }
  watch(); g.tap("9"); g.tap("9"); g.tap("9"); g.tap("enter"); g.go(4300);
  g.go(1500);
  const oldItems = JSON.stringify(T().run.items);
  const upNow = !bigBlank() && T().run.phase === "show";
  G.pause();
  t.check("leaving the desktop takes the number down and says so", upNow && timers.size === 0 && T().timer === null && T().view.paused && bigBlank() && g.row(9).trim() === "" && /^PAUSED +until you are back on the desktop$/.test(g.row(11)) && T().run.phase === "waiting" && T().run.items.length === 0);
  t.check("the run is saved: its level and lives, but not the sum", JSON.stringify(saved("runningTotalRun_v1")) === '{"level":3,"lives":2,"cleared":2}');
  ["1", "left", "space", "enter"].forEach((k) => g.tap(k)); g.click(2, 14); g.click(digitCol(1), 13);
  t.clock.now += 3 * 60 * 60 * 1000;
  t.check("keys and clicks while paused do nothing", T().run.phase === "waiting" && T().view.paused);
  G.resume();
  const counted = [said()];
  g.go(1020); counted.push(said()); g.go(1020); counted.push(said());
  t.check("coming back, even hours later, counts down 3, 2, 1 with no number in sight", timers.size === 1 && counted.join("|") === "carrying on at level 3 in 3|carrying on at level 3 in 2|carrying on at level 3 in 1" && bigBlank(), counted.join("|"));
  g.go(1020);
  t.check("then a new sum is dealt from the start: never the old one, and no life lost", T().run.phase === "show" && JSON.stringify(T().run.items) !== oldItems && T().run.clock - T().run.shownAt < 200 && T().run.lives === 2 && T().run.level === 3);
  watch(); g.tap("4");
  G.pause(); G.resume(); g.go(3100);
  t.check("a pause in the middle of typing costs nothing either: a new sum, the same lives", T().run.phase === "show" && T().run.typed === "" && T().run.lives === 2);
  const clockWas = T().run.clock;
  t.clock.now += 60 * 1000; g.peek().tick();
  t.check("a slow moment moves the showing on by a quarter of a second at most", T().run.clock - clockWas === 250 && T().run.phase === "show");
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0 && JSON.stringify(saved("runningTotalRun_v1")) === '{"level":3,"lives":2,"cleared":2}');
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  t.check("opening it again brings the run back with a countdown", T().run.phase === "countdown" && T().run.level === 3 && T().run.lives === 2 && said() === "carrying on at level 3 in 3" && /best level 2$/.test(g.row(0)) && timers.size === 1);
  g.go(3100); watch();
  String(R.totalOf(T().run.items)).split("").forEach((d) => g.tap(d)); g.tap("enter");
  t.check("and it can be carried on and won", T().run.phase === "right" && T().run.level === 4 && saved("runningTotalBest_v1") === 3);
  G.stop();
  t.check("closing just after a right answer keeps the next level", JSON.stringify(saved("runningTotalRun_v1")) === '{"level":4,"lives":2,"cleared":3}' && timers.size === 0);

  t.store.runningTotalRun_v1 = "{ this is not a save";
  t.store.runningTotalBest_v1 = JSON.stringify({ level: "lots" });
  g = t.open(G);
  const junk1 = T().run.phase === "idle" && T().best === 0 && /no best yet$/.test(g.row(0));
  G.stop();
  t.store.runningTotalRun_v1 = JSON.stringify({ level: 4000, lives: -2, cleared: "x" });
  t.store.runningTotalBest_v1 = JSON.stringify(17);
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
