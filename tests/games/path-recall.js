// The checks for Path Recall.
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

  const { pathRecall: G } = await t.load("arcade/games/path-recall.js");
  const R = G.rules;
  const GOOD = "#9be27a", BAD = "#ff9a4d";
  const saved = (key) => JSON.parse(t.store[key] || "null");
  const middle = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];

  // Is this a proper path: the right length, every step to a dot beside
  // the last one, no dot used twice, all inside the grid?
  const proper = (path, steps, size) => {
    if (path.length !== steps + 1 || new Set(path).size !== path.length) return false;
    for (let i = 0; i < path.length; i++) {
      if (!Number.isInteger(path[i]) || path[i] < 0 || path[i] >= size.across * size.down) return false;
      if (i && !R.wayTo(path[i - 1], path[i], size)) return false;
    }
    return true;
  };
  // A run that has been dealt a path and has finished showing it.
  const ready = (seed, steps) => {
    const run = R.newRun(), rng = t.seeded(seed);
    if (steps) run.steps = steps;
    R.deal(run, rng);
    R.advance(run, R.showMs(run.steps), rng);
    return { run, rng };
  };
  const rightMove = (run) => R.wayTo(run.path[run.walked], run.path[run.walked + 1], run.size);
  // A step that is on the grid but is not the next step of the path.
  const wrongMove = (run) => Object.keys(R.MOVES).find((m) => m !== rightMove(run) && R.nextTo(run.path[run.walked], m, run.size) >= 0);
  const walkAll = (run) => { let said = "ok"; while (said === "ok") said = R.walk(run, rightMove(run)); return said; };

  t.section("Path Recall: the rules");
  let run = R.newRun();
  t.check("a new run starts at 4 steps, with no misses, waiting to start", run.steps === 4 && run.misses === 0 && run.longest === 0 && run.phase === "idle" && run.path.length === 0);
  const sizes = [];
  for (let s = 4; s <= 30; s++) sizes.push(R.sizeAt(s));
  t.check("the grid starts 5 by 5 and grows to 9 by 7, never shrinking", sizes[0].across === 5 && sizes[0].down === 5 && sizes[26].across === 9 && sizes[26].down === 7 && R.sizeAt(99).across === 9 && R.sizeAt(0).across === 5 &&
    sizes.every((z, i) => !i || (z.across >= sizes[i - 1].across && z.down >= sizes[i - 1].down)) && sizes.every((z, i) => z.across * z.down >= 2 * (i + 5)));
  let steady = true;
  for (let s = 4; s < 30; s++) if (R.stepMs(s + 1) > R.stepMs(s) || R.showMs(s + 1) <= R.showMs(s)) steady = false;
  t.check("longer paths are walked faster, down to a limit, but are still shown for longer in all", steady && R.stepMs(4) === 520 && R.stepMs(30) === 312 && R.stepMs(99) === 300 && R.showMs(4) === 700 + 4 * 520 + 900);

  const rng = t.seeded("paths");
  let bad = 0, made = 0, usedAll = new Set();
  for (let s = 4; s <= 30; s++) {
    for (let i = 0; i < 150; i++) {
      const p = R.makePath(s, R.sizeAt(s), rng);
      made++;
      if (!proper(p, s, R.sizeAt(s))) bad++;
      if (s === 4) usedAll.add(p.join());
    }
  }
  t.check("every path dealt has the right length, goes dot to dot, and never crosses itself", bad === 0 && made === 27 * 150, bad + " bad of " + made);
  t.check("paths are different each time, and the same for the same seed", usedAll.size > 100 && R.makePath(9, R.sizeAt(9), t.seeded("x")).join() === R.makePath(9, R.sizeAt(9), t.seeded("x")).join() && R.makePath(9, R.sizeAt(9), t.seeded("x")).join() !== R.makePath(9, R.sizeAt(9), t.seeded("y")).join());
  let snakes = true;
  for (let s = 4; s <= 30; s++) if (!proper(R.snake(s, R.sizeAt(s)), s, R.sizeAt(s))) snakes = false;
  // A random maker that always walks into the corner, so wandering fails.
  const stuck = { int: () => 0, pick: (list) => list[0], next: () => 0 };
  t.check("if wandering keeps failing, a plain winding path is used instead", snakes && proper(R.makePath(30, R.sizeAt(30), stuck), 30, R.sizeAt(30)));
  t.check("a step off the edge of the grid leads nowhere", R.nextTo(0, "left", R.SIZES[0]) === -1 && R.nextTo(0, "up", R.SIZES[0]) === -1 && R.nextTo(24, "right", R.SIZES[0]) === -1 && R.nextTo(24, "down", R.SIZES[0]) === -1 &&
    R.nextTo(4, "right", R.SIZES[0]) === -1 && R.nextTo(5, "left", R.SIZES[0]) === -1 && R.nextTo(12, "up", R.SIZES[0]) === 7 && R.nextTo(12, "right", R.SIZES[0]) === 13 && R.nextTo(12, "x", R.SIZES[0]) === -1);

  // The showing: one step at a time, then hidden.
  run = R.newRun();
  R.deal(run, rng);
  const seen = [R.shownSteps(run)];
  let hidAt = 0, early = [];
  for (let ms = 10; ms <= 6000 && !hidAt; ms += 10) {
    if (ms === 300) early = [R.walk(run, "left"), R.walk(run, "right"), R.walkTo(run, run.path[1])];
    const said = R.advance(run, 10, rng);
    if (said === "hide") hidAt = ms;
    else if (R.shownSteps(run) !== seen[seen.length - 1]) seen.push(R.shownSteps(run));
  }
  t.check("the path is shown one step at a time, then hidden", seen.join() === "0,1,2,3,4" && hidAt === R.showMs(4) && run.phase === "answer" && run.path.length === 5 && R.shownSteps(run) === 0, seen.join() + " hidden at " + hidAt);
  t.check("steps taken while it is being shown are ignored", early.join() === "ignored,ignored,ignored" && run.walked === 0 && run.misses === 0);

  // Walking it.
  let made1 = ready("walk");
  run = made1.run;
  const first = R.walk(run, rightMove(run));
  t.check("a right step is counted", first === "ok" && run.walked === 1 && run.phase === "answer" && run.misses === 0);
  const before = run.walked;
  // Put the player in a corner to try the edges.
  const corner = ready("corner"); corner.run.path = [0, 1, 6, 5, 10]; corner.run.size = R.SIZES[0];
  t.check("a step off the grid is not a step at all", R.walk(corner.run, "left") === "ignored" && R.walk(corner.run, "up") === "ignored" && corner.run.walked === 0 && corner.run.phase === "answer" && corner.run.misses === 0 && before === 1);
  const done = walkAll(run);
  t.check("walking the whole path is right: the next path is one step longer", done === "right" && run.phase === "right" && run.steps === 5 && run.longest === 4 && run.misses === 0 && run.walked === 4);
  const next = [R.advance(run, R.RIGHT_MS - 1, made1.rng), R.advance(run, 1, made1.rng)];
  t.check("after a moment the longer path is dealt and shown", next[0] === null && next[1] === "next" && run.phase === "show" && run.path.length === 6 && run.walked === 0 && proper(run.path, 5, run.size));

  made1 = ready("miss");
  run = made1.run;
  R.walk(run, rightMove(run));
  const wrongTo = R.nextTo(run.path[1], wrongMove(run), run.size);
  const oldPath = run.path.join();
  const missed = R.walk(run, wrongMove(run));
  t.check("a wrong step ends the round as a miss, and remembers where it went", missed === "wrong" && run.phase === "wrong" && run.misses === 1 && run.lost === false && run.wrong === wrongTo && run.walked === 1 && run.steps === 4 && R.walk(run, "left") === "ignored");
  const retry = [R.advance(run, R.WRONG_MS - 1, made1.rng), R.advance(run, 1, made1.rng)];
  t.check("then a new path of the same length is dealt", retry[0] === null && retry[1] === "retry" && run.phase === "show" && run.path.length === 5 && run.path.join() !== oldPath && run.misses === 1);
  R.advance(run, R.showMs(4), made1.rng);
  walkAll(run);
  R.advance(run, R.RIGHT_MS, made1.rng); R.advance(run, R.showMs(5), made1.rng);
  t.check("a right walk wipes the miss", run.misses === 0 && run.steps === 5 && run.phase === "answer");
  R.walk(run, wrongMove(run));
  R.advance(run, R.WRONG_MS, made1.rng); R.advance(run, R.showMs(5), made1.rng);
  const second = R.walk(run, wrongMove(run));
  const lostNow = run.lost && run.misses === 2 && run.phase === "wrong";
  const over = R.advance(run, R.WRONG_MS, made1.rng);
  t.check("two misses in a row at one length end the run", second === "wrong" && lostNow && over === "over" && run.phase === "over" && run.longest === 4 && R.walk(run, "left") === "ignored" && R.advance(run, 99999, made1.rng) === null);

  made1 = ready("top", 30);
  run = made1.run;
  t.check("paths stop growing at 30 steps", walkAll(run) === "right" && run.steps === 30 && run.longest === 30 && run.size.across === 9 && run.size.down === 7);

  made1 = ready("click");
  run = made1.run;
  const far = [...Array(25).keys()].find((c) => c !== run.path[0] && !R.wayTo(run.path[0], c, run.size));
  const clicks = [R.walkTo(run, far), R.walkTo(run, run.path[0]), R.walkTo(run, run.path[1])];
  t.check("a click on the next dot is a step; a click anywhere far away is nothing", clicks.join() === "ignored,ignored,ok" && run.walked === 1 && run.misses === 0);

  // Putting a run away.
  const put = (phase) => {
    const m = ready("away:" + phase, 7), r = m.run;
    r.misses = 1; r.longest = 6;
    if (phase === "show") { R.deal(r, m.rng); R.advance(r, 900, m.rng); }
    if (phase === "walking") R.walk(r, rightMove(r));
    if (phase === "right") walkAll(r);
    if (phase === "wrong") { r.misses = 0; R.walk(r, wrongMove(r)); }
    if (phase === "countdown") { R.settle(r); R.countDown(r); R.advance(r, 1000, m.rng); }
    const was = { steps: r.steps, misses: r.misses };
    const said = R.settle(r);
    return said === "waiting" && r.phase === "waiting" && r.path.length === 0 && r.walked === 0 && r.wrong === null && r.steps === was.steps && r.misses === was.misses && R.shownSteps(r) === 0;
  };
  t.check("put away at any moment, the round is dropped and the length and misses are kept", put("show") && put("answer") && put("walking") && put("right") && put("wrong") && put("countdown"));
  made1 = ready("lost"); run = made1.run; run.misses = 1;
  R.walk(run, wrongMove(run));
  const idle = R.newRun();
  t.check("a run that was just lost stays lost, and a game not yet started stays so", R.settle(run) === "over" && run.phase === "over" && R.runToSave(run) === null && R.settle(idle) === "idle" && R.runToSave(idle) === null);
  made1 = ready("back", 11); run = made1.run; run.misses = 1; run.longest = 10; R.settle(run);
  const kept = R.runToSave(run), back = R.runFromSave(JSON.parse(JSON.stringify(kept)));
  R.countDown(back);
  const counting = [R.advance(back, R.COUNTDOWN_MS - 1, made1.rng), R.advance(back, 1, made1.rng)];
  t.check("a kept run comes back, counts down, and deals a new path of the same length", JSON.stringify(kept) === '{"steps":11,"misses":1,"longest":10}' && back.steps === 11 && back.misses === 1 && back.longest === 10 && counting[0] === null && counting[1] === "go" && back.phase === "show" && proper(back.path, 11, back.size));
  const junk = [null, 7, "run", [], {}, { steps: 3, misses: 0 }, { steps: 31, misses: 0 }, { steps: 4.5, misses: 0 }, { steps: 5, misses: 2 }, { steps: 5, misses: -1 }, { steps: "5", misses: 0 }, { steps: NaN, misses: 0 }];
  const mended = R.runFromSave({ steps: 8, misses: 0, longest: 99 });
  t.check("a damaged run is not brought back, and a bad number in a good one is put right", junk.every((j) => R.runFromSave(j) === null) && mended.steps === 8 && mended.longest === 0 && mended.phase === "waiting");
  t.check("a saved best is made safe", R.tidyBest(12) === 12 && R.tidyBest(12.7) === 12 && R.tidyBest(999) === 30 && R.tidyBest(-4) === 0 && R.tidyBest(3) === 0 && R.tidyBest("12") === 0 && R.tidyBest(null) === 0 && R.tidyBest(NaN) === 0 && R.tidyBest({}) === 0 && R.tidyBest(Infinity) === 0);

  // Where the dots go.
  let fits = true, widest = 0, narrowest = 99;
  R.SIZES.forEach((size) => {
    const spots = [];
    for (let c = 0; c < size.across * size.down; c++) spots.push(R.spot(c, size));
    const L = R.layout(size);
    const cols = spots.map((s) => s.col), rows = spots.map((s) => s.row);
    if (Math.min(...cols) < 0 || Math.max(...cols) > 49 || Math.min(...rows) < R.FIELD_TOP || Math.max(...rows) >= R.FIELD_TOP + R.FIELD_ROWS) fits = false;
    if (new Set(spots.map((s) => s.col + ":" + s.row)).size !== spots.length || L.cellW < 4 || L.gap < 2 || L.left < 0 || L.left + L.cellW * size.across > 50) fits = false;
    widest = Math.max(widest, L.cellW * size.across); narrowest = Math.min(narrowest, L.cellW * size.across);
  });
  t.check("every grid fits its rows, fills at least 45 of the 50 columns, and each dot can be clicked", fits && narrowest >= 45 && widest <= 50, narrowest + " to " + widest);
  const longRun = Object.assign(R.newRun(), { steps: 30, longest: 30, misses: 1, walked: 28, path: R.snake(30, R.SIZES[4]), until: 3000 });
  const says = ["idle", "show", "answer", "right", "wrong", "over", "countdown", "waiting"].map((phase) => R.say(Object.assign({}, longRun, { phase }), { newBest: true }))
    .concat([R.say(Object.assign({}, longRun, { phase: "answer", walked: 0 })), R.say(Object.assign({}, longRun, { phase: "wrong", lost: true, misses: 2 })), R.say(Object.assign({}, longRun, { phase: "over", longest: 0 }))]);
  t.check("everything it can say fits the row, at the longest numbers", says.every((s) => s.length > 0 && s.length <= 50), says.map((s) => s.length).join());

  t.section("Path Recall: test players");
  // A player made of the rules alone. It watches, then walks. "forget" is
  // the share of steps where it goes a wrong way.
  const play = (seed, forget, mostRounds) => {
    const game = t.seeded("game:" + seed), mind = t.seeded("mind:" + seed);
    const r = R.newRun();
    let rounds = 0, misses = 0;
    R.deal(r, game);
    while (r.phase !== "over" && rounds < mostRounds) {
      R.advance(r, R.showMs(r.steps), game);
      let said = "ok";
      while (said === "ok") {
        R.advance(r, 600, game);      // a moment to think about each step
        said = R.walk(r, mind.next() < forget ? wrongMove(r) : rightMove(r));
      }
      if (said === "wrong") misses++;
      rounds++;
      R.advance(r, said === "right" ? R.RIGHT_MS : R.WRONG_MS, game);
    }
    return { longest: r.longest, rounds, misses, seconds: Math.round(r.clock / 1000), over: r.phase === "over", steps: r.steps };
  };
  const many = (forget, runs) => {
    const all = [];
    for (let i = 0; i < runs; i++) all.push(play(forget + ":" + i, forget, 400));
    return {
      over: all.every((a) => a.over), least: Math.min(...all.map((a) => a.longest)), most: Math.max(...all.map((a) => a.longest)),
      middle: middle(all.map((a) => a.longest)), seconds: middle(all.map((a) => a.seconds)), rounds: middle(all.map((a) => a.rounds)),
    };
  };
  const told = (name, m) => name + ": longest path " + m.least + " to " + m.most + " steps (middle " + m.middle + "), a run of " + m.rounds + " rounds lasting " + m.seconds + " s";
  const perfect = play("perfect", 0, 60);
  const p3 = many(0.03, 300), p10 = many(0.1, 300), p25 = many(0.25, 300);
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect memory: reaches " + perfect.longest + " steps in " + perfect.rounds + " rounds with " + perfect.misses + " misses, " + perfect.seconds + " s");
    [told("forgets 3% of steps", p3), told("forgets 10% of steps", p10), told("forgets 25% of steps", p25)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player with perfect memory never misses and reaches the longest path", perfect.misses === 0 && perfect.longest === 30 && perfect.steps === 30 && !perfect.over && perfect.rounds === 60);
  t.check("a player who forgets one step in ten is beaten, typically at 6 to 12 steps", p10.over && p10.middle >= 6 && p10.middle <= 12, told("10%", p10));
  t.check("a more forgetful player ends sooner, a less forgetful one goes further", p25.over && p3.over && p25.middle < p10.middle && p10.middle < p3.middle && p3.middle <= 30, [p25.middle, p10.middle, p3.middle].join());
  t.check("a typical run lasts between half a minute and ten minutes", p25.seconds >= 20 && p10.seconds >= 30 && p10.seconds <= 600 && p3.seconds <= 1200, [p25.seconds, p10.seconds, p3.seconds].join());

  t.section("Path Recall: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const field = () => g.rows().slice(2, 15).join("\n");
  const count = (chars) => Array.from(field()).filter((c) => chars.indexOf(c) >= 0).length;
  const at = (cell) => R.spot(cell, T().run.size);
  const charAt = (cell) => { const s = at(cell); return g.row(s.row)[s.col]; };
  const lookAt = (cell) => { const s = at(cell); return g.look(s.col, s.row); };
  const said = () => g.row(15).trim();
  // Wait until the path has been shown and hidden.
  const watch = () => { let n = 0; while (T().run.phase !== "answer" && n++ < 2000) g.go(30); };
  t.check("it is 17 rows of 50, with its name and id", G.rows === 17 && g.rows().length === 17 && g.rows().every((r) => r.length === 50) && G.id === "path-recall" && G.title === "Path Recall");
  t.check("before the first run: the name, 25 faint dots, what to do and a start button", /^PATH RECALL +no best yet$/.test(g.row(0)) && /^4 steps on 5 by 5 dots +misses 0 of 2$/.test(g.row(1)) && count(".") === 25 && count("So@─│") === 0 && g.look(5, 2) === true &&
    said() === "watch the path, then walk it again from memory" && /^\[start\] +space or enter$/.test(g.row(16)) && timers.size === 1, g.row(16));
  g.go(3000); ["left", "right", "up", "down", "a", "5"].forEach((k) => g.tap(k));
  t.check("nothing happens until you start, and the arrows do nothing yet", T().run.phase === "idle" && T().run.path.length === 0);
  g.tap("space");
  t.check("Space starts the run: the start of the path is shown as an S", T().run.phase === "show" && count("S") === 1 && count("oO") === 0 && charAt(T().run.path[0]) === "S" && said() === "watch the path" && g.row(16).trim() === "");
  const grew = [1];
  let frames = 0, peeked = false;
  while (T().run.phase === "show" && frames++ < 500) {
    if (frames === 20) { g.tap(rightMove(Object.assign({}, T().run, { walked: 0 }))); peeked = T().run.walked === 0 && T().run.phase === "show"; }
    g.go(30);
    const n = count("SoO");
    if (T().run.phase === "show" && n !== grew[grew.length - 1]) grew.push(n);
  }
  t.check("the path is walked on screen one step at a time, joined up by lines", grew.join() === "1,2,3,4,5" && peeked, grew.join());
  t.check("then it is hidden: only the @ at the start is left", T().run.phase === "answer" && count("SoO─│") === 0 && count("@") === 1 && charAt(T().run.path[0]) === "@" && count(".") === 24 && said() === "walk it from the @: arrow keys, or click a dot");

  // A path that uses all four arrows: right, down, left, left, up, up.
  const turns = [6, 7, 12, 11, 10, 5, 0];
  T().run.path = turns.slice();
  g.tap("right");
  t.check("a right step lights up in green, with a line, and the @ moves on", T().run.walked === 1 && charAt(6) === "S" && lookAt(6) === GOOD && charAt(7) === "@" && g.row(at(6).row).slice(at(6).col + 1, at(7).col) === "─".repeat(9) && g.look(at(6).col + 1, at(6).row) === GOOD && said() === "step 2 of 6");
  G.key("down"); G.key("down"); G.key("down");
  t.check("a key held down counts once", T().run.walked === 2 && T().run.phase === "answer" && charAt(12) === "@");
  G.keyUp("down");
  ["space", "enter", "a", "3"].forEach((k) => g.tap(k));
  t.check("Space, Enter, letters and digits do nothing in the middle of a walk", T().run.walked === 2 && T().run.phase === "answer" && T().run.misses === 0);
  g.tap("left"); g.tap("left"); g.tap("up");
  t.check("left and up walk too, and the lines go up and down as well", T().run.walked === 5 && charAt(5) === "@" && charAt(10) === "o" && lookAt(10) === GOOD && g.row(at(5).row + 1)[at(5).col] === "│" && g.row(at(5).row + 2)[at(5).col] === "│");
  g.tap("up");
  const bestKept = saved("pathRecallBest_v1");
  t.check("the last step finishes the walk: it says so and the best is saved", T().run.phase === "right" && said() === "right: 6 steps walked, a new best" && bestKept === 6 && T().best === 6 && /best 6 steps$/.test(g.row(0)) && count("@") === 1 && charAt(0) === "@" && lookAt(0) === GOOD && T().run.steps === 7);
  g.go(1300);
  t.check("then the next path, one step longer, starts to be shown", T().run.phase === "show" && T().run.path.length === 8 && /^7 steps on 6 by 5 dots +misses 0 of 2$/.test(g.row(1)) && count(".") + count("S") === 30);

  // The mouse.
  watch();
  const farDot = [...Array(30).keys()].find((c) => c !== T().run.path[0] && !R.wayTo(T().run.path[0], c, T().run.size));
  g.click(at(farDot).col, at(farDot).row);
  const afterFar = T().run.walked;
  g.click(at(T().run.path[1]).col - 2, at(T().run.path[1]).row);
  t.check("a click on the next dot is a step, a click on a far dot is nothing", afterFar === 0 && T().run.walked === 1 && T().run.phase === "answer" && charAt(T().run.path[1]) === "@");
  // A wrong step, by a click.
  const wrongCell = R.nextTo(T().run.path[1], wrongMove(T().run), T().run.size);
  const truth = T().run.path.slice();
  g.click(at(wrongCell).col, at(wrongCell).row);
  t.check("a wrong step ends the round and shows the true path, with an x where you went", T().run.phase === "wrong" && T().run.misses === 1 && charAt(wrongCell) === "x" && lookAt(wrongCell) === BAD && (truth[0] === wrongCell || charAt(truth[0]) === "S") && (truth[7] === wrongCell || charAt(truth[7]) === "E") &&
    truth.slice(2, 7).every((c) => c === wrongCell || charAt(c) === "o") && said() === "wrong step. here is the path. 1 miss of 2" && /misses 1 of 2$/.test(g.row(1)), said());
  g.go(3100);
  t.check("then a new path of the same length is shown", T().run.phase === "show" && T().run.path.length === 8 && T().run.path.join() !== truth.join() && T().run.misses === 1);
  watch();
  g.tap(wrongMove(T().run));
  const lastPath = T().run.path.slice();
  t.check("a second miss in a row is the end of the run", T().run.phase === "wrong" && T().run.lost && said() === "wrong step. here is the path. the run is over");
  g.go(3100);
  t.check("the run is over: it says how far you got, keeps the path up and offers another go", T().run.phase === "over" && said() === "the run is over. longest path: 6 steps" && /^\[again\] +space or enter$/.test(g.row(16)) && charAt(lastPath[0]) === "S" && count("x") === 1 && saved("pathRecallRun_v1") === null && saved("pathRecallBest_v1") === 6);
  g.click(at(3).col, at(3).row); g.tap("left");
  t.check("a stray click or arrow after the end changes nothing", T().run.phase === "over" && count("x") === 1);
  g.click(2, 16);
  t.check("a click on [again] starts a new run from 4 steps", T().run.phase === "show" && T().run.steps === 4 && T().run.misses === 0 && T().run.longest === 0 && /best 6 steps$/.test(g.row(0)));
  watch();
  g.tap(wrongMove(T().run)); g.go(3100); watch(); g.tap(wrongMove(T().run)); g.go(3100);
  t.check("a run with nothing walked says so and leaves the best alone", T().run.phase === "over" && said() === "the run is over. no path walked this time" && saved("pathRecallBest_v1") === 6);
  g.tap("enter");
  t.check("Enter starts again too", T().run.phase === "show" && T().run.steps === 4);
  // The largest grid and the longest numbers.
  watch();
  Object.assign(T().run, { steps: 30, size: R.SIZES[4], path: R.snake(30, R.SIZES[4]), walked: 0, misses: 1 });
  T().view.newBest = false;
  for (let i = 0; i < 29; i++) g.tap(rightMove(T().run));
  const nearEnd = said();
  g.tap(rightMove(T().run));
  t.check("the longest path on the largest grid fits, and so do the top rows", nearEnd === "step 30 of 30" && /^PATH RECALL +best 30 steps$/.test(g.row(0)) && /^30 steps on 9 by 7 dots +misses 0 of 2$/.test(g.row(1)) && said() === "right: 30 steps walked, a new best" && count("So@") === 31 && count(".") === 63 - 31 && g.rows().every((r) => r.length === 50));
  G.stop();
  t.wipe();

  t.section("Path Recall: pausing and saving");
  g = t.open(G);
  g.click(at(12).col, at(12).row);
  t.check("a click on the dots starts the first run too", T().run.phase === "show");
  // Get to 6 steps with one miss, then pause while a path is being shown.
  watch(); T().run.path = turns.slice(0, 5); T().run.walked = 0; ["right", "down", "left", "left"].forEach((k) => g.tap(k)); g.go(1300);
  watch(); g.tap(wrongMove(T().run)); g.go(3100);
  g.go(1500);
  const showing = T().run.phase === "show" && R.shownSteps(T().run) >= 1 && count("SoO") >= 2;
  const shownPath = T().run.path.join();
  G.pause();
  t.check("leaving the desktop takes the path down and says so", showing && timers.size === 0 && T().timer === null && T().view.paused && count("SoO@─│x") === 0 && /^PAUSED +until you are back on the desktop$/.test(g.row(15)) && T().run.phase === "waiting" && T().run.path.length === 0);
  t.check("the run is saved: its length and its miss, but not the path", JSON.stringify(saved("pathRecallRun_v1")) === '{"steps":5,"misses":1,"longest":4}');
  ["left", "space", "enter"].forEach((k) => g.tap(k)); g.click(2, 16); g.click(at(12).col, at(12).row);
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  t.check("keys and clicks while paused do nothing", T().run.phase === "waiting" && T().view.paused);
  G.resume();
  const counted = [said()];
  g.go(1020); counted.push(said()); g.go(1020); counted.push(said());
  t.check("coming back, even hours later, counts down 3, 2, 1", timers.size === 1 && counted.join("|") === "carrying on with 5 steps in 3|carrying on with 5 steps in 2|carrying on with 5 steps in 1" && T().run.phase === "countdown" && count("SoO@") === 0, counted.join("|"));
  g.go(1020);
  t.check("then a new path of the same length is dealt from its start: never the old one again, and no miss counted", T().run.phase === "show" && T().run.path.length === 6 && T().run.path.join() !== shownPath && R.shownSteps(T().run) === 0 && T().run.misses === 1 && T().run.steps === 5 && count("S") === 1 && count("oO") === 0);
  // A pause in the middle of walking.
  watch(); g.tap(rightMove(T().run));
  G.pause(); G.resume(); g.go(3100);
  t.check("a pause in the middle of a walk costs nothing either: a new path, the same misses", T().run.phase === "show" && T().run.walked === 0 && T().run.misses === 1 && T().run.steps === 5);
  // Time that jumps without a pause (the Mac was busy, or asleep).
  const clockWas = T().run.clock;
  t.clock.now += 60 * 1000; g.peek().tick();
  t.check("a slow moment moves the showing on by a quarter of a second at most", T().run.clock - clockWas === 250 && T().run.phase === "show");
  // Pause, then close, then open again.
  watch(); g.tap(rightMove(T().run));
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0 && JSON.stringify(saved("pathRecallRun_v1")) === '{"steps":5,"misses":1,"longest":4}');
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  t.check("opening it again brings the run back with a countdown", T().run.phase === "countdown" && T().run.steps === 5 && T().run.misses === 1 && T().run.longest === 4 && said() === "carrying on with 5 steps in 3" && /best 4 steps$/.test(g.row(0)) && timers.size === 1);
  g.go(3100); watch();
  for (let i = 0; i < 5; i++) g.tap(rightMove(T().run));
  t.check("and it can be carried on and won", T().run.phase === "right" && T().run.steps === 6 && saved("pathRecallBest_v1") === 5);
  G.stop();
  t.check("closing just after a right walk keeps the longer length", JSON.stringify(saved("pathRecallRun_v1")) === '{"steps":6,"misses":0,"longest":5}' && timers.size === 0);

  t.store.pathRecallRun_v1 = "{ this is not a save";
  t.store.pathRecallBest_v1 = JSON.stringify({ steps: "lots" });
  g = t.open(G);
  const junk1 = T().run.phase === "idle" && T().best === 0 && /no best yet$/.test(g.row(0)) && T().run.steps === 4;
  G.stop();
  t.store.pathRecallRun_v1 = JSON.stringify({ steps: 400, misses: -2, longest: "x" });
  t.store.pathRecallBest_v1 = JSON.stringify(17);
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh and keeps what it can read", junk1 && T().run.phase === "idle" && T().run.steps === 4 && T().best === 17 && /best 17 steps$/.test(g.row(0)) && g.rows().every((r) => r.length === 50));
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("left"); G.keyUp("left"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw && T().timer === null && T().screen === null);
  t.wipe();
};
