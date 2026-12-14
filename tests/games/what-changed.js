// The checks for What Changed.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time.
  vm.runInContext("Math.random = function () { return 0.41; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { whatChanged: G } = await t.load("arcade/games/what-changed.js");
  const R = G.rules, S = R.SYMBOLS;

  t.section("What Changed: the symbols and the grids");
  const oneCell = (ch) => { const c = ch.codePointAt(0); return (c > 0x20 && c < 0x7f) || [0x25a0, 0x25cf, 0x25c6].indexOf(c) >= 0; };
  t.check("there are 44 symbols, none twice, each one cell wide, and no I, O or Q", S.length === 44 && new Set(S).size === S.length && S.every((s) => Array.from(s).length === 1 && oneCell(s)) && !S.some((s) => "IOQl".indexOf(s) >= 0), S.join(""));
  t.check("the look-alike groups catch the pairs people mix up", R.alike("0", "D") && R.alike("D", "0") && R.alike("1", "7") && R.alike("S", "5") && R.alike("B", "8") && R.alike("Z", "2") && R.alike("■", "●") && R.alike("A", "A") && !R.alike("A", "B") && !R.alike("0", "1") && !R.alike("#", "K"));
  const want = [[4, 3], [5, 3], [5, 4], [6, 4], [7, 4], [7, 5], [8, 5], [8, 5], [8, 5]];
  t.check("the grid starts 4 by 3 and grows with each level to 8 by 5, then stays", want.every((w, i) => R.sizeAt(i + 1).across === w[0] && R.sizeAt(i + 1).down === w[1]) && R.sizeAt(500).across === 8 && R.sizeAt(0).across === 4);
  const times = []; for (let lv = 1; lv <= 40; lv++) times.push(R.showMs(lv));
  const growing = times.slice(0, 7).every((ms, i) => i === 0 || ms > times[i - 1]), shrinking = times.slice(7, 18).every((ms, i) => ms < times[6 + i]);
  t.check("a few seconds to look: more for a bigger grid, then less each level, never under 3", times[0] >= 3000 && times[0] <= 5000 && growing && shrinking && times[17] === 3000 && times[39] === 3000 && Math.min.apply(null, times) === 3000, times.slice(0, 19).join());

  const deal = t.seeded("grids");
  let notOne = 0, wrongSpot = 0, twins = 0, lookAlike = 0, outside = 0, reused = 0, reusedSmall = 0, wrongSize = 0;
  const changedAt = new Array(40).fill(0), newSym = {};
  for (let k = 0; k < 6000; k++) {
    const level = 1 + (k % 9), r = R.makeRound(level, deal), size = R.sizeAt(level), d = R.differences(r);
    if (r.before.length !== size.across * size.down || r.after.length !== r.before.length || r.across !== size.across || r.showMs !== R.showMs(level)) wrongSize++;
    if (d.length !== 1) notOne++;
    else if (d[0] !== r.changed) wrongSpot++;
    if (new Set(r.before).size !== r.before.length) twins++;
    const was = r.before[r.changed], now = r.after[r.changed];
    if (R.alike(was, now)) lookAlike++;
    if (S.indexOf(now) < 0) outside++;
    if (r.before.indexOf(now) >= 0) { reused++; if (level < 7) reusedSmall++; }
    if (level >= 7) changedAt[r.changed]++;
    newSym[now] = true;
  }
  t.check("every round has exactly one changed cell, at the place the round says", notOne === 0 && wrongSpot === 0 && wrongSize === 0, notOne + " " + wrongSpot + " " + wrongSize);
  t.check("no symbol is in the first grid twice", twins === 0, twins);
  t.check("a symbol is never swapped for a look-alike, or for something not on the list", lookAlike === 0 && outside === 0, lookAlike + " " + outside);
  t.check("below 8 by 5 the new symbol is always one not already in the grid", reusedSmall === 0 && reused < 6000 * 0.1, reusedSmall + " small, " + reused + " in all");
  t.check("any of the 40 cells of the big grid can be the one that changes, about evenly", changedAt.every((n) => n > 10) && Math.max.apply(null, changedAt) < 3 * Math.min.apply(null, changedAt) && Object.keys(newSym).length >= 40, changedAt.join());

  t.section("What Changed: the rules");
  let rng = t.seeded("rules");
  let run = R.newRun();
  t.check("nothing can be picked before the run starts", run.phase === "idle" && R.choose(run, 0, 0) === "ignored" && R.advance(run, 1e9, rng) === null && R.runToSave(run) === null);
  R.begin(run, 1000, rng);
  const r1 = run.round;
  t.check("a run starts at level 1 with three lives, showing a 4 by 3 grid", run.phase === "show" && run.found === 0 && run.lives === 3 && R.levelOf(run) === 1 && r1.across === 4 && r1.down === 3 && run.until === 1000 + R.showMs(1));
  const early = R.choose(run, r1.changed, 1500);
  const a = R.advance(run, run.until - 1, rng), b = R.advance(run, run.until, rng), duringHide = R.choose(run, r1.changed, run.until - 1);
  const c = R.advance(run, run.until - 1, rng), d2 = R.advance(run, run.until, rng);
  t.check("it shows, hides for a moment, then asks; picks before that are ignored", early === "ignored" && a === null && b === "hide" && run.phase !== "show" && duringHide === "ignored" && c === null && d2 === "find" && run.phase === "find" && R.HIDE_MS >= 500 && R.HIDE_MS <= 1500);
  const junk = [R.choose(run, -1, 9000), R.choose(run, 12, 9000), R.choose(run, 1.5, 9000), R.choose(run, "3", 9000), R.choose(run, null, 9000)];
  t.check("a pick that is not a cell of the grid is ignored", junk.every((x) => x === "ignored") && run.phase === "find");
  const right = R.choose(run, r1.changed, 9000);
  t.check("picking the changed cell is right: found goes up, and it is shown for a moment", right === "right" && run.found === 1 && run.lives === 3 && run.phase === "told" && run.last.right && run.last.picked === r1.changed && run.until === 9000 + R.RIGHT_MS && R.choose(run, r1.changed, 9001) === "ignored");
  const n1 = R.advance(run, 9000 + R.RIGHT_MS, rng);
  t.check("then the next grid is bigger", n1 === "next" && run.phase === "show" && run.round.level === 2 && run.round.across === 5 && run.round.down === 3);
  let now = 20000;
  // Play the round on screen: pick right or wrong, then wait for what comes next.
  const round = (r, good, source) => {
    now = r.until; R.advance(r, now, source); now = r.until; R.advance(r, now, source);
    const pickAt = good ? r.round.changed : (r.round.changed + 1) % r.round.after.length;
    const out = R.choose(r, pickAt, now), phase = r.phase;
    now = r.until; const then = R.advance(r, now, source);
    return { out, phase, then };
  };
  const lv = run.round.level, oldGrid = run.round.before.join("");
  const m1 = round(run, false, rng);
  t.check("a wrong pick costs a life and is shown for longer; the same level comes again with a new grid", m1.out === "wrong" && m1.then === "next" && run.lives === 2 && run.found === 1 && run.round.level === lv && run.round.before.join("") !== oldGrid && R.WRONG_MS > R.RIGHT_MS);
  round(run, true, rng); const m2 = round(run, false, rng);
  const m3 = round(run, false, rng);
  t.check("the third miss ends the run, and then nothing more happens", m2.then === "next" && m3.out === "wrong" && m3.then === "over" && run.phase === "over" && run.found === 2 && run.lives === 0 && R.choose(run, 0, now) === "ignored" && R.advance(run, now + 1e6, rng) === null && R.runToSave(run) === null && R.carryOn(run, now) === false);

  // Putting the game away.
  const mid = (phase, found, lives) => {
    const r = R.newRun(), src = t.seeded("mid-" + phase + found + lives);
    R.begin(r, 0, src); r.found = found; r.lives = lives; R.deal(r, 0, src);
    if (phase === "show") return r;
    R.advance(r, r.until, src);
    if (phase === "hide") return r;
    R.advance(r, r.until, src);
    if (phase === "find") return r;
    R.choose(r, phase === "right" ? r.round.changed : (r.round.changed + 1) % r.round.after.length, 50000);
    return r;
  };
  const inShow = mid("show", 4, 2), inHide = mid("hide", 4, 2), inFind = mid("find", 4, 2), inRight = mid("right", 4, 2), inWrong = mid("wrong", 4, 2), inLast = mid("wrong", 4, 1);
  const shownGrid = inShow.round.before.join("");
  const s = [inShow, inHide, inFind, inRight, inWrong, inLast].map(R.settle);
  t.check("put away while a grid is up, hidden or being searched: it is dropped, and it is not a miss", s[0] === "waiting" && s[1] === "waiting" && s[2] === "waiting" && [inShow, inHide, inFind].every((r) => r.round === null && r.found === 4 && r.lives === 2) && JSON.stringify(R.runToSave(inShow)) === '{"found":4,"lives":2}');
  t.check("an answer already given still counts when the game is put away", s[3] === "waiting" && inRight.found === 5 && inRight.lives === 2 && s[4] === "waiting" && inWrong.lives === 1 && inWrong.found === 4 && s[5] === "over" && R.runToSave(inLast) === null);
  const again = t.seeded("again");
  const started = R.carryOn(inShow, 80000), soon = R.advance(inShow, 80000 + R.COUNTDOWN_MS - 1, again), go = R.advance(inShow, 80000 + R.COUNTDOWN_MS, again);
  t.check("coming back counts down, then shows a new grid at the same level, never the old one", started && soon === null && go === "go" && inShow.phase === "show" && inShow.round.level === 5 && inShow.round.before.join("") !== shownGrid && inShow.lives === 2 && R.COUNTDOWN_MS === 3000);
  const back = R.runFromSave({ found: 12, lives: 1 });
  const thrown = [null, "x", 5, [], {}, { found: -1, lives: 2 }, { found: 2.5, lives: 2 }, { found: "3", lives: 2 }, { found: 3, lives: 0 }, { found: 3, lives: 4 }, { found: 3 }, { found: 1e9, lives: 1 }].map(R.runFromSave);
  t.check("a saved run comes back as it was; a damaged one is thrown away", back && back.phase === "waiting" && back.found === 12 && back.lives === 1 && back.round === null && thrown.every((x) => x === null), thrown.map((x) => (x ? "X" : ".")).join(""));
  t.check("the saved best is checked too", R.tidyBest(null) === 0 && R.tidyBest("lots") === 0 && R.tidyBest(-3) === 0 && R.tidyBest(2.5) === 0 && R.tidyBest(17) === 17 && R.tidyBest(1e12) === R.MOST);
  const bigRound = R.makeRound(9, t.seeded("say"));
  const base = Object.assign(R.newRun(), { found: R.MOST, lives: 0, round: bigRound, until: 9e6, last: { picked: 0, right: false } });
  const said = ["idle", "show", "hide", "find", "told", "over", "countdown", "waiting"].map((phase) => R.say(Object.assign({}, base, { phase }), 0, true));
  said.push(R.say(Object.assign({}, base, { phase: "told", lives: 2 }), 0, true), R.say(Object.assign({}, base, { phase: "told", last: { picked: 0, right: true } }), 0, true), R.say(Object.assign({}, base, { phase: "over" }), 0, false));
  t.check("everything it can say fits its row, at the longest", said.every((x) => x.length > 0 && x.length <= 50) && new Set(said).size === said.length, said.map((x) => x.length).join());

  t.section("What Changed: test players");
  // A player who plays by the rules alone. Of the cells on screen it
  // forgets a share; that share grows as there is less time to look at
  // each cell (measured against level 1). If the changed cell was one it
  // remembered, it finds it; if not, it guesses among the cells it forgot.
  const playOut = (seed, forget, limit) => {
    const src = t.seeded(seed), mind = t.seeded(seed + "-mind"), r = R.newRun();
    let clock = 0;
    R.begin(r, clock, src);
    const firstPace = R.showMs(1) / 12;
    while (r.phase !== "over" && r.found < limit) {
      const cells = r.round.after.length, pace = r.round.showMs / cells;
      const share = Math.min(0.95, forget * (firstPace / pace));
      clock = r.until; R.advance(r, clock, src); clock = r.until; R.advance(r, clock, src);
      let pickAt = R.differences(r.round)[0];
      if (mind.next() < share) {
        const forgot = Math.max(1, Math.round(share * cells));
        if (mind.int(forgot) !== 0) pickAt = (pickAt + 1 + mind.int(cells - 1)) % cells;
      }
      clock += 1500;      // time to look and click
      R.choose(r, pickAt, clock);
      clock = r.until; R.advance(r, clock, src);
    }
    return { run: r, secs: Math.round(clock / 1000) };
  };
  const perfect = playOut("perfect", 0, 60);
  t.check("a player with perfect memory never misses: 60 grids, to the shortest look, in about ten minutes", perfect.run.found === 60 && perfect.run.lives === 3 && R.showMs(perfect.run.found + 1) === 3000 && perfect.secs > 300 && perfect.secs < 900, perfect.secs + " s");
  const trial = (forget) => {
    const out = [];
    for (let k = 0; k < 40; k++) out.push(playOut("p" + forget + "-" + k, forget, 1000));
    const got = out.map((o) => o.run.found).sort((x, y) => x - y), secs = out.map((o) => o.secs).sort((x, y) => x - y);
    return { low: got[0], mid: got[20], high: got[39], secs: secs[20] };
  };
  const p10 = trial(0.1), p25 = trial(0.25), p50 = trial(0.5);
  const told = (name, m) => name + ": found " + m.low + " to " + m.high + " (middle " + m.mid + "), about " + m.secs + " s a run";
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect memory: 60 grids without a miss in " + perfect.secs + " s");
    [told("forgets 10% of cells", p10), told("forgets 25% of cells", p25), told("forgets 50% of cells", p50)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player who forgets a quarter of the cells gets through about 5 to 15 grids in a few minutes", p25.mid >= 5 && p25.mid <= 15 && p25.secs >= 60 && p25.secs <= 300, told("25%", p25));
  t.check("a better memory goes further and a worse one stops sooner", p10.mid > p25.mid && p50.mid < p25.mid && p50.mid >= 1, told("10%", p10) + "; " + told("50%", p50));

  t.section("What Changed: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  // Where the symbol of cell i is on screen, for the grid now in the run.
  const spot = (i) => { const r = T().run.round, left = Math.floor((50 - r.across * 5) / 2), top = 3 + (5 - r.down); return { col: left + (i % r.across) * 5 + 2, row: top + Math.floor(i / r.across) * 2 }; };
  const shown = () => T().run.round.before.map((s, i) => { const p = spot(i); return g.row(p.row)[p.col]; }).join("");
  const gridEmpty = () => g.rows().slice(3, 13).every((r) => r.trim() === "");
  t.check("it is 16 rows of 50, with the name and the scores on the first row", G.rows === 16 && g.rows().length === 16 && g.rows().every((r) => r.length === 50) && G.id === "what-changed" && G.title === "What Changed" && /^WHAT CHANGED +found 0   best 0$/.test(g.row(0)));
  t.check("before the first run: what to do, a start button, no grid, one timer", T().run.phase === "idle" && g.row(14).trim() === "one symbol will change. find which one" && /^\[start\] +space or enter$/.test(g.row(15).trim()) && gridEmpty() && timers.size === 1);
  ["left", "up", "a", "5"].forEach((k) => g.tap(k)); g.go(500);
  const stillIdle = T().run.phase === "idle";
  g.tap("space");
  t.check("other keys do nothing; Space starts a run and the first grid is shown in full", stillIdle && T().run.phase === "show" && shown() === T().run.round.before.join("") && g.row(14).trim() === "look: remember these 12 symbols" && /━/.test(g.row(2)) && /^lives \*\*\* +level 1   4 by 3$/.test(g.row(1)));
  ["left", "space", "enter", "down"].forEach((k) => g.tap(k)); g.click(spot(0).col, spot(0).row);
  const looked = T().run.phase === "show" && T().view.marker === false;
  g.go(R.showMs(1) + 30);
  t.check("keys and clicks while looking pick nothing; then the grid hides for a moment", looked && T().run.phase === "hide" && gridEmpty() && g.row(14).trim() === "one of them is changing" && !/━/.test(g.row(2)));
  g.go(R.HIDE_MS + 30);
  const r1g = T().run.round;
  const afterShown = r1g.after.map((s, i) => { const p = spot(i); return g.row(p.row)[p.col]; }).join("");
  t.check("then the grid is back with exactly one symbol changed", T().run.phase === "find" && afterShown === r1g.after.join("") && afterShown !== r1g.before.join("") && g.row(14).trim() === "which one changed? click it, or arrows and space");
  g.tap("down");
  const mark = (i) => { const p = spot(i); return g.row(p.row).slice(p.col - 1, p.col + 2); };
  const firstMark = T().view.marker && T().view.x === 1 && T().view.y === 1 && mark(5) === "[" + r1g.after[5] + "]" && T().run.phase === "find";
  ["right", "right", "right", "right", "up", "up", "up"].forEach((k) => g.tap(k));
  const corner = T().view.x === 3 && T().view.y === 0 && mark(3) === "[" + r1g.after[3] + "]";
  t.check("the first arrow shows a marker in the middle; arrows move it and it stays inside the grid", firstMark && corner);
  // Walk the marker to the changed cell and press Space.
  const target = r1g.changed;
  while (T().view.x > target % 4) g.tap("left");
  while (T().view.y < Math.floor(target / 4)) g.tap("down");
  G.key("space"); G.key("space");
  t.check("Space picks the marked cell: right, marked in green with the old symbol under it", T().run.phase === "told" && T().run.found === 1 && T().run.lives === 3 && mark(target) === ">" + r1g.after[target] + "<" && g.look(spot(target).col, spot(target).row) === "#9be27a" && g.row(spot(target).row + 1).indexOf("was " + r1g.before[target]) === spot(target).col - 2 && g.row(14).trim() === "right: the " + r1g.before[target] + " became " + r1g.after[target] && /found 1   best 1$/.test(g.row(0)) && JSON.parse(t.store.whatChangedBest_v1) === 1);
  G.keyUp("space");
  g.go(R.RIGHT_MS + 30);
  t.check("a key held down counts once, and the next grid is bigger", T().run.phase === "show" && T().run.found === 1 && /level 2   5 by 3$/.test(g.row(1)) && T().run.round.before.length === 15);
  g.go(T().run.until - t.clock.now + 30); g.go(R.HIDE_MS + 30);
  const r2g = T().run.round, wrongCell = (r2g.changed + 1) % 15;
  g.click(spot(wrongCell).col - 2, spot(wrongCell).row + 1);      // the far corner of the cell's area
  t.check("a click on a wrong cell: a life is lost, the cell picked is bracketed and the right one marked in red", T().run.phase === "told" && T().run.lives === 2 && T().run.found === 1 && T().view.marker === false && mark(wrongCell) === "[" + r2g.after[wrongCell] + "]" && mark(r2g.changed) === ">" + r2g.after[r2g.changed] + "<" && g.look(spot(r2g.changed).col, spot(r2g.changed).row) === "#ff6470" && g.row(14).trim() === "no: the " + r2g.before[r2g.changed] + " became " + r2g.after[r2g.changed] + ", where it is marked" && /^lives \*\*- /.test(g.row(1)));
  g.go(R.WRONG_MS - 200);
  const stillTold = T().run.phase === "told";
  g.go(260);
  t.check("the miss stays up long enough to read, then the same size comes again", stillTold && T().run.phase === "show" && T().run.round.level === 2 && T().run.round.before.join("") !== r2g.before.join(""));
  const miss = () => { g.go(T().run.until - t.clock.now + 30); g.go(R.HIDE_MS + 30); const r = T().run.round; g.click(spot((r.changed + 1) % r.after.length).col, spot((r.changed + 1) % r.after.length).row); };
  miss(); const two = T().run.lives === 1; g.go(R.WRONG_MS + 30);
  miss(); const last = g.row(14).indexOf(". no lives left") > 0, lastR = T().run.round; g.go(R.WRONG_MS + 30);
  t.check("the third miss ends the run, with the score, the last answer still marked and an again button", two && last && T().run.phase === "over" && g.row(14).trim() === "the run is over: you found 1, a new best" && /^\[again\] +space or enter$/.test(g.row(15).trim()) && JSON.parse(t.store.whatChangedRun_v1 || "null") === null && mark(lastR.changed) === ">" + lastR.after[lastR.changed] + "<" && g.row(spot(lastR.changed).row + 1).indexOf("was " + lastR.before[lastR.changed]) >= 0);
  g.click(g.find("[again]").col + 2, 15);
  const viaClick = T().run.phase === "show" && T().run.found === 0 && T().run.lives === 3;
  G.stop(); t.store.whatChangedRun_v1 = "null";
  g = t.open(G); g.tap("enter");
  t.check("the again button and Enter both start a new run, with the best kept", viaClick && T().run.phase === "show" && T().best === 1);
  // The longest values: the biggest score, level and grid.
  Object.assign(T().run, { found: R.MOST - 1, lives: 1 }); T().run.round = R.makeRound(R.MOST, t.seeded("top")); T().run.until = t.clock.now + 30;
  g.go(60); g.go(R.HIDE_MS + 30);
  const bigR = T().run.round;
  g.click(spot(bigR.changed).col, spot(bigR.changed).row);
  const topFits = T().run.found === R.MOST && /found 99999   best 99999$/.test(g.row(0)) && g.rows().every((r) => r.length === 50) && bigR.after.every((s, i) => g.row(spot(i).row).indexOf(s) >= 0);
  g.go(R.RIGHT_MS + 30);
  t.check("at the longest (found 99999, level 100000, 8 by 5) every row still fits", topFits && /^lives \*-- +level 100000   8 by 5$/.test(g.row(1)) && g.rows().every((r) => r.length === 50), g.row(1));
  G.stop();
  t.wipe();

  t.section("What Changed: pausing and saving");
  t.store.whatChangedBest_v1 = "9";
  g = t.open(G);
  g.tap("space");
  Object.assign(T().run, { found: 6, lives: 2 });
  T().run.round = R.makeRound(7, t.seeded("pause")); T().run.until = t.clock.now + T().run.round.showMs;
  g.go(300);
  const wasUp = shown() === T().run.round.before.join(""), oldPause = T().run.round.before.join("");
  G.pause();
  t.check("leaving the desktop while the grid is up takes it down and says so", wasUp && timers.size === 0 && T().timer === null && gridEmpty() && T().run.phase === "waiting" && T().run.round === null && /^PAUSED +until you are back on the desktop$/.test(g.row(14)) && g.row(15).trim() === "the grid was put away. a new one will come");
  t.check("the run is saved: what was found and the lives, and nothing of the grid", t.store.whatChangedRun_v1 === '{"found":6,"lives":2}');
  ["space", "enter", "left", "down"].forEach((k) => g.tap(k)); g.click(25, 8); g.click(16, 15);
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  T().tick();
  t.check("keys, clicks and three hours away change nothing while it is paused", T().run.phase === "waiting" && T().run.found === 6 && T().run.lives === 2 && gridEmpty() && timers.size === 0);
  G.resume();
  const counting = T().run.phase === "countdown" && g.row(14).trim() === "a new grid at level 7 in 3" && gridEmpty() && timers.size === 1;
  g.go(1500);
  const midCount = g.row(14).trim() === "a new grid at level 7 in 2";
  g.go(1560);
  t.check("coming back counts down 3, 2, 1, then shows a new grid at the same level, with no life lost", counting && midCount && T().run.phase === "show" && T().run.round.level === 7 && T().run.round.before.join("") !== oldPause && T().run.lives === 2 && T().run.found === 6);
  g.go(T().run.until - t.clock.now + 30); g.go(R.HIDE_MS + 30); g.tap("right");
  const searching = T().run.phase === "find", searchedGrid = T().run.round.after.join("");
  G.pause();
  t.check("pausing while searching the changed grid is not a miss: the round is put away", searching && T().run.phase === "waiting" && T().run.lives === 2 && T().run.found === 6 && gridEmpty());
  G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0 && t.store.whatChangedRun_v1 === '{"found":6,"lives":2}');
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  const reopened = T().run.phase === "countdown" && T().run.found === 6 && T().run.lives === 2 && /found 6   best 9$/.test(g.row(0)) && gridEmpty();
  g.go(R.COUNTDOWN_MS + 60);
  t.check("opening it again counts down and carries on at the same level with a new grid", reopened && T().run.phase === "show" && T().run.round.after.join("") !== searchedGrid && T().run.round.level === 7);
  g.go(T().run.until - t.clock.now + 30); g.go(R.HIDE_MS + 30);
  g.click(spot(T().run.round.changed).col, spot(T().run.round.changed).row);
  const got = T().run.phase === "told" && T().run.found === 7;
  G.stop();
  t.check("closing just after a right answer keeps it", got && t.store.whatChangedRun_v1 === '{"found":7,"lives":2}' && JSON.parse(t.store.whatChangedBest_v1) === 9 && timers.size === 0);
  const loseOne = () => { g = t.open(G); g.go(R.COUNTDOWN_MS + 60); miss(); G.stop(); };
  loseOne(); const afterMiss = t.store.whatChangedRun_v1 === '{"found":7,"lives":1}';
  loseOne(); g = t.open(G);
  t.check("a miss made just before closing is kept, and a run lost that way does not come back", afterMiss && T().run.phase === "idle" && T().run.found === 0 && T().best === 9 && JSON.parse(t.store.whatChangedRun_v1 || "null") === null);
  G.stop();
  t.store.whatChangedRun_v1 = "{ not a save";
  t.store.whatChangedBest_v1 = JSON.stringify({ best: "lots" });
  g = t.open(G);
  const junk1 = T().run.phase === "idle" && T().best === 0 && /best 0$/.test(g.row(0));
  G.stop();
  t.store.whatChangedRun_v1 = JSON.stringify({ found: "many", lives: 9 });
  t.store.whatChangedBest_v1 = "14";
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh and keeps what it can read", junk1 && T().run.phase === "idle" && T().best === 14 && g.rows().every((r) => r.length === 50));
  G.pause();
  const idlePause = /^PAUSED /.test(g.row(14)) && T().run.phase === "idle" && g.row(15).trim() === "";
  G.resume(); g.go(4000);
  t.check("pausing when no run is going starts nothing", idlePause && T().run.phase === "idle" && /^\[start\]/.test(g.row(15).trim()) && timers.size === 1);
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("space"); G.keyUp("space"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw);
  t.wipe();
};
