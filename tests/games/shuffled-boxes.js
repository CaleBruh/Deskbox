// The checks for Shuffled Boxes.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time. (Set CHANCE to another number from 0 to 1 to try another way.)
  vm.runInContext("Math.random = function () { return " + (Number(process.env.CHANCE) || 0.61) + "; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { shuffledBoxes: G } = await t.load("arcade/games/shuffled-boxes.js");
  const R = G.rules;
  const GOOD = "#9be27a", BAD = "#ff9a4d", DOT = "●";
  const saved = (key) => JSON.parse(t.store[key] || "null");
  const middle = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const roundTime = (run) => R.DROP_MS + run.moves.length * (run.pace + R.GAP_MS);
  // A run that has been dealt a round and has finished showing it.
  const ready = (seed, level) => {
    const run = R.newRun(), rng = t.seeded(seed);
    if (level) run.level = level;
    R.deal(run, rng);
    R.advance(run, roundTime(run), rng);
    return { run, rng };
  };
  const wrongPlace = (run) => (R.dotPlace(run) + 1) % run.n;

  t.section("Shuffled Boxes: the rules");
  let run = R.newRun();
  t.check("a new run starts at level 1 with no misses, waiting to start", run.level === 1 && run.misses === 0 && run.cleared === 0 && run.phase === "idle" && run.moves.length === 0);
  const ladder = [];
  for (let L = 1; L <= 16; L++) ladder.push(R.boxesAt(L) + "/" + R.swapsAt(L));
  let quicker = true;
  for (let L = 1; L < 40; L++) if (R.moveMs(L + 1) > R.moveMs(L)) quicker = false;
  t.check("it starts with 3 boxes and 3 swaps, then more swaps, then 4 boxes at level 6 and 5 at level 11", ladder.join(" ") === "3/3 3/4 3/5 3/6 3/7 4/8 4/9 4/10 4/11 4/12 5/13 5/14 5/14 5/14 5/14 5/14" && R.boxesAt(999) === 5 && R.swapsAt(999) === 14, ladder.join(" "));
  t.check("the swaps get faster level by level, from 0.9 seconds down to a limit", quicker && R.moveMs(1) === 900 && R.moveMs(999) === 340 && R.moveMs(15) === 340 && R.moveMs(10) === 540);
  t.check("every pair of places can swap", R.allPairs(3).length === 3 && R.allPairs(4).length === 6 && R.allPairs(5).length === 10 && R.allPairs(3).every(([a, b]) => a < b));
  const d4 = R.allDoubles(4).map((d) => JSON.stringify(d)).sort();
  t.check("two swaps go together only if they cannot bump: side by side, or crossing the same distance", JSON.stringify(d4) === JSON.stringify(["[[0,1],[2,3]]", "[[0,2],[1,3]]"]) && R.allDoubles(3).length === 0 && R.allDoubles(5).length > 4 &&
    !R.canGoTogether([0, 3], [1, 2]) && !R.canGoTogether([0, 4], [1, 2]) && !R.canGoTogether([0, 2], [1, 4]) && R.canGoTogether([1, 3], [0, 2]) && R.canGoTogether([0, 1], [3, 4]) && !R.canGoTogether([0, 1], [1, 2]) && !R.canGoTogether([0, 2], [0, 3]), d4.join(" "));

  // Many rounds at every level.
  const rng = t.seeded("moves");
  let wrongCount = 0, badPlace = 0, earlyDouble = 0, doubles = 0, unsafe = 0, rounds = 0;
  const pairUse = {};
  for (let L = 1; L <= 30; L++) {
    for (let i = 0; i < 200; i++) {
      const moves = R.makeMoves(L, rng), n = R.boxesAt(L);
      rounds++;
      if (R.swapsIn(moves) !== R.swapsAt(L)) wrongCount++;
      moves.forEach((move) => {
        if (move.some(([a, b]) => !(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && a < b && b < n))) badPlace++;
        if (move.length === 2) { doubles++; if (L < R.DOUBLE_FROM) earlyDouble++; if (!R.canGoTogether(move[0], move[1])) unsafe++; }
        if (L >= 20 && move.length === 1) pairUse[move[0].join()] = (pairUse[move[0].join()] || 0) + 1;
      });
    }
  }
  const uses = Object.values(pairUse);
  t.check("every round has exactly the swaps of its level, all between real places", wrongCount === 0 && badPlace === 0, wrongCount + " " + badPlace);
  t.check("two swaps at once come in at level 14, now and then, and are always safe ones", earlyDouble === 0 && unsafe === 0 && doubles > 800, doubles + " doubles");
  t.check("in single swaps, every pair of places comes up about as often as the others", uses.length === 10 && Math.min(...uses) > Math.max(...uses) * 0.6, uses.join());
  t.check("swapping works box by box, and a swap done twice undoes itself", R.applyMove([0, 1, 2], [[0, 2]]).join() === "2,1,0" && R.applyMove([3, 1, 0, 2], [[0, 2], [1, 3]]).join() === "0,2,3,1" &&
    R.applyMove(R.applyMove([0, 1, 2, 3, 4], [[1, 4]]), [[1, 4]]).join() === "0,1,2,3,4" && R.orderAfter(3, [[[0, 1]], [[1, 2]]], 2).join() === "1,2,0" && R.orderAfter(3, [[[0, 1]], [[1, 2]]], 1).join() === "1,0,2");

  // The pictures of every move there is, frame by frame.
  let overlaps = 0, outside = 0, jumps = 0, notAtRest = 0, notPassing = 0, frames = 0, biggestJump = 0;
  const box = (s) => ({ x0: s.col, x1: s.col + R.BOX_W, y0: s.lift, y1: s.lift + R.BOX_H });
  const touch = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  for (let n = 3; n <= 5; n++) {
    const all = R.allPairs(n).map((p) => [p]).concat(R.allDoubles(n));
    const order = [];
    for (let i = 0; i < n; i++) order.push((i + 1) % n);    // the boxes not in their first order
    all.forEach((move) => {
      const steps = Math.ceil(R.moveMs(999) / 30);
      let last = null;
      for (let k = 0; k <= steps; k++) {
        const at = R.spots(n, order, move, k / steps);
        frames++;
        for (let a = 0; a < n; a++) {
          if (at[a].col < 0 || at[a].col + R.BOX_W > 50 || Math.abs(at[a].lift) > R.LANE) outside++;
          for (let b = a + 1; b < n; b++) if (touch(box(at[a]), box(at[b]))) overlaps++;
          if (last) {
            const jump = Math.abs(at[a].col - last[a].col);
            biggestJump = Math.max(biggestJump, jump);
            if (jump > 12 || Math.abs(at[a].lift - last[a].lift) > 2) jumps++;
          }
        }
        last = at;
      }
      const before = R.spots(n, order, null, 0), atStart = R.spots(n, order, move, 0), atEnd = R.spots(n, order, move, 1), after = R.spots(n, R.applyMove(order, move), null, 0);
      if (JSON.stringify(before) !== JSON.stringify(atStart) || JSON.stringify(atEnd) !== JSON.stringify(after)) notAtRest++;
      const half = R.spots(n, order, move, 0.5);
      move.forEach(([a, b]) => { const over = half[order[a]], under = half[order[b]]; if (!(over.lift === -R.LANE && under.lift === R.LANE && over.col === under.col)) notPassing++; });
    });
  }
  t.check("no two boxes ever touch, in any frame of any move, with 3, 4 or 5 boxes", overlaps === 0 && outside === 0 && frames > 300, overlaps + " " + outside + " " + frames);
  t.check("each move starts where the boxes stand and ends where the swap puts them", notAtRest === 0);
  t.check("half way, the box going right is over the top and the one going left is underneath", notPassing === 0);
  t.check("the slide is smooth: even at the fastest, a swap takes over 10 frames and no box jumps more than 12 columns", jumps === 0 && R.moveMs(999) / 30 > 10, "biggest jump " + biggestJump);

  // The showing.
  run = R.newRun();
  R.deal(run, rng);
  const seen = [];
  for (let ms = 0; ms < roundTime(run) - 5; ms += 5) {
    const s = R.timeline(run), mark = s.stage === "move" ? "m" + s.index : s.stage === "rest" ? "r" + s.done : "drop";
    if (seen[seen.length - 1] !== mark) seen.push(mark);
    R.advance(run, 5, rng);
  }
  const early = R.pick(run, 0);
  t.check("first the dot drops in, then the swaps come one at a time with a rest between", seen.join(" ") === "drop m0 r1 m1 r2 m2 r3" && early === "ignored" && run.phase === "show", seen.join(" "));
  t.check("then the boxes stop and a box can be picked", R.advance(run, 5, rng) === "stop" && run.phase === "pick");

  let m = ready("right");
  run = m.run;
  const dotWas = run.ball;
  t.check("only a real place can be picked", [-1, 3, 1.5, "1", NaN, null, undefined].every((p) => R.pick(run, p) === "ignored") && run.phase === "pick");
  t.check("the box that holds the dot is the one its swaps lead to", R.orderAfter(3, run.moves, run.moves.length)[R.dotPlace(run)] === dotWas);
  t.check("picking it clears the level", R.pick(run, R.dotPlace(run)) === "right" && run.phase === "right" && run.level === 2 && run.cleared === 1 && run.misses === 0 && R.pick(run, 0) === "ignored");
  const next = [R.advance(run, R.RIGHT_MS - 1, m.rng), R.advance(run, 1, m.rng)];
  t.check("after a moment the next round is dealt, with one more swap", next.join() === ",next" && run.phase === "show" && R.swapsIn(run.moves) === 4);

  m = ready("miss", 7);
  run = m.run;
  const missed = R.pick(run, wrongPlace(run));
  t.check("picking another box is a miss, and the same level is dealt again", missed === "wrong" && run.misses === 1 && !run.lost && run.level === 7 && R.advance(run, R.WRONG_MS, m.rng) === "retry" && run.phase === "show" && run.level === 7);
  R.advance(run, roundTime(run), m.rng); R.pick(run, R.dotPlace(run));
  R.advance(run, R.RIGHT_MS, m.rng); R.advance(run, roundTime(run), m.rng); R.pick(run, wrongPlace(run));
  const oneLeft = run.misses === 2;
  R.advance(run, R.WRONG_MS, m.rng); R.advance(run, roundTime(run), m.rng); R.pick(run, wrongPlace(run));
  t.check("misses do not have to be in a row: the third one ends the run", oneLeft && run.lost && R.advance(run, R.WRONG_MS, m.rng) === "over" && run.phase === "over" && run.cleared === 7 && R.pick(run, 0) === "ignored" && R.advance(run, 99999, m.rng) === null);
  m = ready("top", 999);
  t.check("the level stops at 999", R.pick(m.run, R.dotPlace(m.run)) === "right" && m.run.level === 999 && m.run.cleared === 999 && m.run.n === 5);

  // Putting a run away.
  const put = (phase) => {
    const mm = ready("away:" + phase, 9), r = mm.run;
    r.misses = 1; r.cleared = 8;
    if (phase === "show") { R.deal(r, mm.rng); R.advance(r, 2500, mm.rng); }
    if (phase === "right") R.pick(r, R.dotPlace(r));
    if (phase === "wrong") R.pick(r, wrongPlace(r));
    if (phase === "countdown") { R.settle(r); R.countDown(r); R.advance(r, 1000, mm.rng); }
    const was = { level: r.level, misses: r.misses };
    return R.settle(r) === "waiting" && r.phase === "waiting" && r.moves.length === 0 && r.order.length === 0 && r.level === was.level && r.misses === was.misses;
  };
  t.check("put away at any moment, the round is dropped and the level and misses are kept", put("show") && put("pick") && put("right") && put("wrong") && put("countdown"));
  m = ready("lost"); run = m.run; run.misses = 2;
  R.pick(run, wrongPlace(run));
  const idle = R.newRun();
  t.check("a run that was just lost stays lost, and a game not yet started stays so", R.settle(run) === "over" && R.runToSave(run) === null && R.settle(idle) === "idle" && R.runToSave(idle) === null);
  m = ready("back", 12); run = m.run; run.misses = 2; run.cleared = 11; R.settle(run);
  const kept = R.runToSave(run), back = R.runFromSave(JSON.parse(JSON.stringify(kept)));
  R.countDown(back);
  const counting = [R.advance(back, R.COUNTDOWN_MS - 1, m.rng), R.advance(back, 1, m.rng)];
  t.check("a kept run comes back, counts down, and deals a new round at the same level", JSON.stringify(kept) === '{"level":12,"misses":2,"cleared":11}' && back.level === 12 && back.misses === 2 && counting.join() === ",go" && back.phase === "show" && back.n === 5);
  const junk = [null, 7, "run", [], {}, { level: 0, misses: 0 }, { level: 1000, misses: 0 }, { level: 4.5, misses: 0 }, { level: 5, misses: 3 }, { level: 5, misses: -1 }, { level: "5", misses: 0 }, { level: NaN, misses: 0 }];
  const mended = R.runFromSave({ level: 8, misses: 0, cleared: 99 });
  t.check("a damaged run is not brought back, and a bad number in a good one is put right", junk.every((j) => R.runFromSave(j) === null) && mended.level === 8 && mended.cleared === 0 && mended.phase === "waiting" && mended.n === 4);
  t.check("a saved best is made safe", R.tidyBest(12) === 12 && R.tidyBest(12.7) === 12 && R.tidyBest(5000) === 999 && R.tidyBest(-4) === 0 && R.tidyBest("12") === 0 && R.tidyBest(null) === 0 && R.tidyBest(NaN) === 0 && R.tidyBest(Infinity) === 0);
  const longRun = Object.assign(R.newRun(), { level: 999, cleared: 999, misses: 2, n: 5, ball: 4, order: [4, 0, 1, 2, 3], until: 3000 });
  const says = ["idle", "show", "pick", "right", "wrong", "over", "countdown", "waiting"].map((phase) => R.say(Object.assign({}, longRun, { phase }), { newBest: true }))
    .concat([R.say(Object.assign({}, longRun, { phase: "show" }), { stage: "drop" }), R.say(Object.assign({}, longRun, { phase: "wrong", lost: true, misses: 3 })), R.say(Object.assign({}, longRun, { phase: "wrong", misses: 1 }))]);
  t.check("everything it can say fits the row, at the longest numbers", says.every((s) => s.length > 0 && s.length <= 50) && says[9] === "missed: the dot was in box 1. the run is over" && says[10] === "missed: the dot was in box 1. 1 miss of 3", says.map((s) => s.length).join());

  t.section("Shuffled Boxes: test players");
  // A player made of the rules alone. It follows the box with the dot
  // through every swap. "lose" is the share of swaps of that box where it
  // loses sight of it: then it is not sure which of the two boxes it went
  // to, and goes on following one of them at random.
  const play = (seed, lose, mostRounds) => {
    const game = t.seeded("game:" + seed), mind = t.seeded("mind:" + seed);
    const r = R.newRun();
    let rounds = 0, misses = 0;
    R.deal(r, game);
    while (r.phase !== "over" && rounds < mostRounds) {
      let place = r.ball;            // it saw the dot go in
      r.moves.forEach((move) => move.forEach(([a, b]) => {
        if (place !== a && place !== b) return;
        const other = place === a ? b : a;
        place = mind.next() < lose ? (mind.next() < 0.5 ? place : other) : other;
      }));
      R.advance(r, roundTime(r), game);
      R.advance(r, 1500, game);      // a moment to pick
      const said = R.pick(r, place);
      if (said === "wrong") misses++;
      rounds++;
      R.advance(r, said === "right" ? R.RIGHT_MS : R.WRONG_MS, game);
    }
    return { cleared: r.cleared, rounds, misses, seconds: Math.round(r.clock / 1000), over: r.phase === "over", level: r.level };
  };
  const many = (lose, runs) => {
    const all = [];
    for (let i = 0; i < runs; i++) all.push(play(lose + ":" + i, lose, 2000));
    return {
      over: all.every((a) => a.over), least: Math.min(...all.map((a) => a.cleared)), most: Math.max(...all.map((a) => a.cleared)),
      middle: middle(all.map((a) => a.cleared)), seconds: middle(all.map((a) => a.seconds)), rounds: middle(all.map((a) => a.rounds)),
    };
  };
  const told = (name, mm) => name + ": cleared " + mm.least + " to " + mm.most + " levels (middle " + mm.middle + "), a run of " + mm.rounds + " rounds lasting " + mm.seconds + " s";
  const perfect = play("perfect", 0, 60);
  const p5 = many(0.05, 300), p15 = many(0.15, 300), p35 = many(0.35, 300);
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect eyes: level " + perfect.cleared + " cleared after " + perfect.rounds + " rounds with " + perfect.misses + " misses, " + perfect.seconds + " s");
    [told("loses sight on 5% of its box's swaps", p5), told("loses sight on 15% of its box's swaps", p15), told("loses sight on 35% of its box's swaps", p35)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player who never loses sight never misses and clears every level put to it", perfect.misses === 0 && perfect.cleared === 60 && perfect.level === 61 && !perfect.over);
  t.check("a player who loses sight on about one swap in seven is beaten, typically at level 4 to 15", p15.over && p15.middle >= 4 && p15.middle <= 15, told("15%", p15));
  t.check("a player who loses sight more ends sooner, one who loses it less goes further", p35.over && p5.over && p35.middle < p15.middle && p15.middle < p5.middle, [p35.middle, p15.middle, p5.middle].join());
  t.check("a typical run lasts between half a minute and a quarter of an hour", p35.seconds >= 30 && p15.seconds >= 60 && p15.seconds <= 900 && p5.seconds <= 1800, [p35.seconds, p15.seconds, p5.seconds].join());

  t.section("Shuffled Boxes: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const said = () => g.row(15).trim();
  const boxRows = [4, 5, 6, 7, 8, 9, 10, 11, 12];
  // Every box on the screen, found by its bottom edge, which every box has
  // whether it is open or shut: a list of { col, row } of its top-left.
  const boxesSeen = () => {
    const found = [];
    boxRows.forEach((r) => { const text = g.row(r); let c = text.indexOf("└─────┘"); while (c >= 0) { found.push({ col: c, row: r - 2 }); c = text.indexOf("└─────┘", c + 1); } });
    return found;
  };
  const dotSeen = () => { for (const r of boxRows) { const c = g.row(r).indexOf(DOT); if (c >= 0) return { col: c, row: r }; } return null; };
  const placeCol = (n, p) => R.placeCol(n, p);
  const toPick = () => { let n = 0; while (T().run.phase !== "pick" && n++ < 3000) g.go(30); };
  t.check("it is 17 rows of 50, with its name and id", G.rows === 17 && g.rows().length === 17 && g.rows().every((r) => r.length === 50) && G.id === "shuffled-boxes" && G.title === "Shuffled Boxes");
  t.check("before the first run: the name, three faint shut boxes with their numbers, what to do and a start button", /^SHUFFLED BOXES +no best yet$/.test(g.row(0)) && /^level 1: 3 boxes, 3 swaps +misses 0 of 3$/.test(g.row(1)) && g.row(2) === "┄".repeat(50) &&
    boxesSeen().length === 3 && g.row(7).trim() === "┌─────┐       ┌─────┐       ┌─────┐" && g.look(7, 7) === true && g.row(13).trim().replace(/ +/g, " ") === "1 2 3" && said() === "watch the dot go into a box, then follow it" && /^\[start\] +space or enter$/.test(g.row(16)) && timers.size === 1, g.row(7));
  g.go(3000); ["left", "right", "1", "2", "enter_x"].forEach((k) => g.tap(k)); g.click(placeCol(3, 1) + 3, 8);
  t.check("nothing happens until you start", T().run.phase === "idle" && T().run.moves.length === 0);
  g.tap("space");
  const ball = T().run.ball;
  const hover = dotSeen();
  t.check("Space starts a round: the boxes are open and the dot hangs over one of them", T().run.phase === "show" && hover && hover.row === 5 && hover.col === placeCol(3, ball) + 3 && g.row(7).trim() === "│     │       │     │       │     │" && said() === "the dot goes into box " + (ball + 1) && g.look(hover.col, 5) === "#ffd84d" && g.row(16).trim() === "");
  g.go(600);
  const falling = dotSeen();
  g.go(450);
  const inside = dotSeen(), insideRow = g.row(8);
  g.go(450);
  t.check("then it drops into that box, and the lids close over it", falling.row === 6 && inside.row === 8 && inside.col === hover.col && insideRow.slice(placeCol(3, ball), placeCol(3, ball) + 7) === "│  " + DOT + "  │" && dotSeen() === null && g.row(7).trim() === "┌─────┐       ┌─────┐       ┌─────┐");
  // Watch the swaps frame by frame.
  let dotLater = 0, over = 0, under = 0, between = 0, still = 0;
  const restCols = [0, 1, 2].map((p) => placeCol(3, p));
  ["1", "2", "3", "space", "left"].forEach((k) => g.tap(k)); g.click(placeCol(3, 0) + 3, 8);
  const keysIgnored = T().run.phase === "show";
  while (T().run.phase === "show") {
    g.go(30);
    if (dotSeen()) dotLater++;
    const seenNow = boxesSeen();
    if (seenNow.length === 3) still++;
    if (seenNow.some((b) => b.row === 4)) over++;
    if (seenNow.some((b) => b.row === 10)) under++;
    if (seenNow.some((b) => (b.row === 4 || b.row === 10) && restCols.indexOf(b.col) < 0)) between++;
  }
  t.check("while they swap, the dot is never in sight, and all three boxes always are", dotLater === 0 && still > 50 && keysIgnored, dotLater + " " + still);
  t.check("one box slides over the top and the other underneath, through the places between", over > 10 && under > 10 && between > 10, [over, under, between].join());
  t.check("when they stop: pick a box; the cursor starts on the middle one", T().run.phase === "pick" && g.row(13).slice(placeCol(3, 1) + 2, placeCol(3, 1) + 5) === "[2]" && said() === "which box has the dot? 1 to 3, or click it" && /left and right, then space: pick$/.test(g.row(16)) && g.look(placeCol(3, 1), 7) === false && g.look(placeCol(3, 0), 7) === true && g.row(2) === "┄".repeat(50));
  g.tap("right"); g.tap("right"); g.tap("right");
  const atEnd = g.row(13).slice(placeCol(3, 2) + 2, placeCol(3, 2) + 5) === "[3]";
  g.tap("left"); g.tap("left"); g.tap("left"); g.tap("up"); g.tap("down");
  t.check("left and right move the cursor and stop at the ends", atEnd && T().view.cursor === 0 && g.row(13).slice(placeCol(3, 0) + 2, placeCol(3, 0) + 5) === "[1]" && T().run.phase === "pick");
  g.tap("4"); g.tap("9"); g.tap("0"); g.tap("a");
  t.check("digits for boxes that are not there do nothing", T().run.phase === "pick");
  const real = R.dotPlace(T().run);
  for (let i = 0; i < real; i++) g.tap("right");
  g.tap("space");
  const dotNow = dotSeen();
  t.check("Space picks the box over the cursor: right, so that box opens to show the dot, in green", T().run.phase === "right" && dotNow && dotNow.col === placeCol(3, real) + 3 && g.look(dotNow.col, dotNow.row) === GOOD && g.look(placeCol(3, real), 9) === GOOD && boxesSeen().length === 3);
  t.check("it says the level is cleared, and the best is saved", said() === "right: level 1 cleared, a new best" && saved("shuffledBoxesBest_v1") === 1 && /best level 1$/.test(g.row(0)) && /^level 1: 3 boxes, 3 swaps/.test(g.row(1)) && T().run.level === 2);
  g.go(1600);
  t.check("then the next round starts, with one more swap", T().run.phase === "show" && /^level 2: 3 boxes, 4 swaps/.test(g.row(1)));

  // A miss, picked with a digit.
  toPick();
  let truth = R.dotPlace(T().run), wrong = (truth + 1) % 3;
  g.tap(String(wrong + 1));
  t.check("a digit picks that box at once; a wrong one opens empty and the dot's box is opened too", T().run.phase === "wrong" && g.row(8).slice(placeCol(3, wrong), placeCol(3, wrong) + 7) === "│empty│" && g.look(placeCol(3, wrong) + 1, 8) === BAD &&
    g.row(8).slice(placeCol(3, truth), placeCol(3, truth) + 7) === "│  " + DOT + "  │" && g.row(13).slice(placeCol(3, wrong) + 2, placeCol(3, wrong) + 5) === "[" + (wrong + 1) + "]");
  t.check("it says where the dot was and counts the miss", said() === "missed: the dot was in box " + (truth + 1) + ". 1 miss of 3" && /misses 1 of 3$/.test(g.row(1)));
  g.tap("1"); g.tap("space"); g.click(placeCol(3, truth) + 3, 8);
  t.check("nothing can be changed once it is picked", T().run.phase === "wrong" && T().run.picked === wrong);
  g.go(3100);
  // With the mouse.
  toPick();
  truth = R.dotPlace(T().run);
  g.click(placeCol(3, truth) + 3, 4);
  t.check("a click anywhere in a box's column picks it", T().run.phase === "right" && T().run.picked === truth);
  g.go(1600); toPick();
  truth = R.dotPlace(T().run);
  G.key("left"); G.key("left"); G.key("left");
  const heldOnce = T().view.cursor === 0;
  G.keyUp("left");
  G.key(String(((truth + 1) % 3) + 1)); G.key(String(truth + 1)); G.keyUp(String(truth + 1));
  t.check("a key held down counts once", heldOnce && T().run.phase === "wrong" && T().run.misses === 2);
  G.keyUp(String(((truth + 1) % 3) + 1));
  g.go(3100); toPick();
  g.tap(String(((R.dotPlace(T().run) + 1) % 3) + 1));
  t.check("the third miss is the end of the run", T().run.phase === "wrong" && T().run.lost && /the run is over$/.test(said()));
  g.go(3100);
  t.check("the run is over: it says how far you got, still shows where the dot was, and offers another go", T().run.phase === "over" && said() === "the run is over. you cleared 2 levels" && dotSeen() !== null && /^\[again\] +space or enter$/.test(g.row(16)) && saved("shuffledBoxesRun_v1") === null);
  g.tap("1"); g.tap("left"); g.click(placeCol(3, 0) + 3, 8);
  t.check("a stray key or click after the end changes nothing", T().run.phase === "over");
  g.click(2, 16);
  t.check("a click on [again] starts a new run at level 1", T().run.phase === "show" && T().run.level === 1 && T().run.misses === 0 && T().run.cleared === 0);

  // A player made of eyes alone: it reads nothing but the screen, frame by
  // frame, follows the box it saw the dot go into, and picks it. If the
  // pictures ever moved a box in a way the rules did not, it would miss.
  const watchAndPick = () => {
    let tracked = null, prev = null, velocity = null, frames = 0, allThere = 0, twoAtOnce = 0;
    const n = T().run.n;
    const perms = (list) => (list.length <= 1 ? [list] : list.flatMap((x, i) => perms(list.slice(0, i).concat(list.slice(i + 1))).map((p) => [x].concat(p))));
    const orders = perms([...Array(n).keys()]);
    while (T().run.phase === "show" && frames++ < 5000) {
      const now = boxesSeen(), dot = dotSeen();
      if (now.length === n) allThere++;
      if (now.filter((b) => b.row !== 7).length === 4) twoAtOnce++;
      if (dot) tracked = now.findIndex((b) => dot.col >= b.col && dot.col < b.col + 7);
      else if (prev && tracked !== null && now.length === n) {
        // Match the boxes of the last frame to this one, the way an eye
        // does: each box is where it was heading.
        let bestCost = Infinity, bestOrder = null;
        orders.forEach((o) => {
          let cost = 0;
          o.forEach((j, i) => { const guess = { col: prev[i].col + velocity[i].col, row: prev[i].row + velocity[i].row }; cost += Math.abs(now[j].col - guess.col) + 3 * Math.abs(now[j].row - guess.row); });
          if (cost < bestCost) { bestCost = cost; bestOrder = o; }
        });
        const moved = [];
        bestOrder.forEach((j, i) => { moved[j] = { col: now[j].col - prev[i].col, row: now[j].row - prev[i].row }; });
        tracked = bestOrder[tracked];
        velocity = moved;
        prev = now;
        g.go(30);
        continue;
      }
      prev = now;
      velocity = now.map(() => ({ col: 0, row: 0 }));
      g.go(30);
    }
    const end = boxesSeen().sort((a, b) => a.col - b.col);
    const trackedBox = prev[tracked];
    const place = end.findIndex((b) => b.col === trackedBox.col);
    g.tap(String(place + 1));
    return { right: T().run.phase === "right", allThere: allThere >= frames - 2, twoAtOnce };
  };
  let eyesRight = 0, eyesRounds = 0, eyesAll = true, eyesDoubles = 0;
  const levels = [1, 3, 5, 6, 8, 10, 11, 13, 14, 16, 20, 40, 999];
  levels.forEach((L, i) => {
    for (let k = 0; k < 4; k++) {
      T().run.level = L; T().run.misses = 0;
      R.deal(T().run, t.seeded("eyes:" + i + ":" + k));
      g.go(30);
      const result = watchAndPick();
      eyesRounds++;
      if (result.right) eyesRight++;
      if (!result.allThere) eyesAll = false;
      eyesDoubles += result.twoAtOnce;
      g.go(3100);
    }
  });
  t.check("a player that only reads the screen follows the dot and picks it rightly every time, from 3 boxes to 5", eyesRight === eyesRounds && eyesRounds === 52, eyesRight + " of " + eyesRounds);
  t.check("every box stays in sight all through every shuffle, and two swaps at once can be seen", eyesAll && eyesDoubles > 20, eyesDoubles + " frames with two swaps");
  // The longest numbers and the widest row of boxes.
  T().run.level = 999; T().run.misses = 2; T().run.cleared = 998;
  R.deal(T().run, t.seeded("long"));
  g.go(30);
  const longest = /^level 999: 5 boxes, 14 swaps +misses 2 of 3$/.test(g.row(1)) && g.row(13).trim().replace(/ +/g, " ") === "1 2 3 4 5";
  toPick();
  truth = R.dotPlace(T().run);
  g.tap("5"); if (truth === 4) g.go(1600);
  t.check("five boxes, the longest numbers and every message fit the 50 columns", longest && boxesSeen().length === 5 && g.rows().every((r) => r.length === 50) && (truth === 4 || said() === "missed: the dot was in box " + (truth + 1) + ". the run is over"), g.row(1));
  G.stop();
  t.wipe();

  t.section("Shuffled Boxes: pausing and saving");
  g = t.open(G);
  g.tap("enter");
  t.check("Enter starts a run too", T().run.phase === "show");
  // Clear two levels, miss once, then pause in the middle of the swaps.
  for (let i = 0; i < 2; i++) { toPick(); g.tap(String(R.dotPlace(T().run) + 1)); g.go(1600); }
  toPick(); g.tap(String(((R.dotPlace(T().run) + 1) % 3) + 1)); g.go(3100);
  g.go(2600);
  const oldMoves = JSON.stringify(T().run.moves);
  const swapping = T().run.phase === "show" && R.timeline(T().run).stage !== "drop";
  G.pause();
  t.check("leaving the desktop drops the round and says so: the boxes stand still, shut and faint", swapping && timers.size === 0 && T().timer === null && T().view.paused && boxesSeen().every((b) => b.row === 7) && boxesSeen().length === 3 && g.look(placeCol(3, 0), 7) === true && dotSeen() === null &&
    /^PAUSED +until you are back on the desktop$/.test(g.row(15)) && T().run.phase === "waiting" && T().run.moves.length === 0 && g.row(2) === "┄".repeat(50));
  t.check("the run is saved: its level and misses, but not the round", JSON.stringify(saved("shuffledBoxesRun_v1")) === '{"level":3,"misses":1,"cleared":2}');
  ["1", "left", "space", "enter"].forEach((k) => g.tap(k)); g.click(2, 16); g.click(placeCol(3, 0) + 3, 8);
  t.clock.now += 3 * 60 * 60 * 1000;
  t.check("keys and clicks while paused do nothing", T().run.phase === "waiting" && T().view.paused);
  G.resume();
  const counted = [said()];
  g.go(1020); counted.push(said()); g.go(1020); counted.push(said());
  t.check("coming back, even hours later, counts down 3, 2, 1 with the boxes at rest", timers.size === 1 && counted.join("|") === "carrying on at level 3 in 3|carrying on at level 3 in 2|carrying on at level 3 in 1" && boxesSeen().every((b) => b.row === 7), counted.join("|"));
  g.go(1020);
  t.check("then a new round starts from the dot dropping in: never the old swaps, and no miss counted", T().run.phase === "show" && R.timeline(T().run).stage === "drop" && JSON.stringify(T().run.moves) !== oldMoves && T().run.misses === 1 && T().run.level === 3);
  toPick();
  G.pause(); G.resume(); g.go(3100);
  t.check("a pause while picking costs nothing either: a new round, the same misses", T().run.phase === "show" && T().run.misses === 1 && T().run.picked === -1);
  const clockWas = T().run.clock;
  t.clock.now += 60 * 1000; g.peek().tick();
  t.check("a slow moment moves the boxes on by a tenth of a second at most", T().run.clock - clockWas === 100 && T().run.phase === "show");
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0 && JSON.stringify(saved("shuffledBoxesRun_v1")) === '{"level":3,"misses":1,"cleared":2}');
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  t.check("opening it again brings the run back with a countdown", T().run.phase === "countdown" && T().run.level === 3 && T().run.misses === 1 && said() === "carrying on at level 3 in 3" && /best level 2$/.test(g.row(0)) && timers.size === 1);
  g.go(3100); toPick();
  g.tap(String(R.dotPlace(T().run) + 1));
  t.check("and it can be carried on and won", T().run.phase === "right" && T().run.level === 4 && saved("shuffledBoxesBest_v1") === 3);
  G.stop();
  t.check("closing just after a right answer keeps the next level", JSON.stringify(saved("shuffledBoxesRun_v1")) === '{"level":4,"misses":1,"cleared":3}' && timers.size === 0);

  t.store.shuffledBoxesRun_v1 = "{ this is not a save";
  t.store.shuffledBoxesBest_v1 = JSON.stringify({ level: "lots" });
  g = t.open(G);
  const junk1 = T().run.phase === "idle" && T().best === 0 && /no best yet$/.test(g.row(0));
  G.stop();
  t.store.shuffledBoxesRun_v1 = JSON.stringify({ level: 4000, misses: -2, cleared: "x" });
  t.store.shuffledBoxesBest_v1 = JSON.stringify(17);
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
