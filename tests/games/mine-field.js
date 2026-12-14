// The checks for Mine Field.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time.
  vm.runInContext("Math.random = function () { return 0.42; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { mineField: G } = await t.load("arcade/games/mine-field.js");
  const R = G.rules;
  const KEY = "mineFieldState_v1";
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const ms = (from) => Number(process.hrtime.bigint() - from) / 1e6;
  // A 9 by 9 field with mines only on the cells listed.
  const handField = (cells) => {
    const game = R.newGame(0), mines = new Array(81).fill(0);
    cells.forEach((i) => { mines[i] = 1; });
    R.setMines(game, mines, false);
    return game;
  };
  // What a player can see of a field: the numbers on the open cells only.
  const seenOf = (game) => game.nums.map((n, i) => (game.open[i] ? n : -1));

  // ------------------------------------------------------------ the field
  t.section("Mine Field: making a field");
  t.check("the three sizes are 9 by 9 with 10 mines, 16 by 10 with 24, 22 by 12 with 48",
    R.SIZES.map((s) => [s.w, s.h, s.mines].join()).join(" ") === "9,9,10 16,10,24 22,12,48");
  t.check("a corner has 3 cells around it, an edge 5, the middle 8",
    R.near(9, 9, 0).length === 3 && R.near(9, 9, 4).length === 5 && R.near(9, 9, 40).length === 8 && R.near(9, 9, 80).slice().sort((a, b) => a - b).join() === "70,71,79");
  let countsRight = true, startsClear = true, onlyBits = true;
  R.SIZES.forEach((s, k) => {
    const rng = t.seeded("place " + k);
    for (let n = 0; n < 300; n++) {
      const start = n < 4 ? [0, s.w - 1, s.w * s.h - 1, s.w * (s.h - 1)][n] : rng.int(s.w * s.h);
      const mines = R.placeMines(s.w, s.h, s.mines, start, rng);
      if (mines.length !== s.w * s.h || sum(mines) !== s.mines) countsRight = false;
      if (mines[start] || R.near(s.w, s.h, start).some((j) => mines[j])) startsClear = false;
      if (mines.some((m) => m !== 0 && m !== 1)) onlyBits = false;
    }
  });
  t.check("900 fields: each has exactly the right number of mines", countsRight && onlyBits);
  t.check("900 fields: no mine on the first cell or next to it, corners included", startsClear);
  t.check("the same seed gives the same mines, another seed others",
    R.placeMines(9, 9, 10, 40, t.seeded("a")).join("") === R.placeMines(9, 9, 10, 40, t.seeded("a")).join("") && R.placeMines(9, 9, 10, 40, t.seeded("a")).join("") !== R.placeMines(9, 9, 10, 40, t.seeded("b")).join(""));
  t.check("a field too full of mines still leaves the first cell and its neighbours clear",
    (() => { const m = R.placeMines(9, 9, 500, 40, t.seeded("full")); return sum(m) === 72 && !m[40] && R.near(9, 9, 40).every((j) => !m[j]); })());
  const two = handField([0, 2]);
  t.check("the numbers count the mines around each cell",
    two.nums[1] === 2 && two.nums[9] === 1 && two.nums[10] === 2 && two.nums[11] === 1 && two.nums[3] === 1 && two.nums[12] === 1 && two.nums[4] === 0 && two.nums[40] === 0 && sum(two.nums) === 8);

  // ------------------------------------------------------------ the moves
  t.section("Mine Field: the moves");
  let game = R.newGame(1);
  t.check("a new field is 16 by 10, all covered, with no mines placed yet",
    game.w === 16 && game.h === 10 && game.count === 24 && game.mines === null && game.state === "ready" && sum(game.open) === 0 && sum(game.marks) === 0 && R.minesLeft(game) === 24);
  t.check("nothing can be marked before the first move", R.mark(game, 5) === false && sum(game.marks) === 0);
  let firstSafe = true, firstOpens = true, firstCount = true;
  R.SIZES.forEach((s, k) => {
    const rng = t.seeded("first " + k);
    for (let n = 0; n < 100; n++) {
      const g1 = R.newGame(k), start = n < 4 ? [0, s.w - 1, s.w * s.h - 1, s.w * (s.h - 1)][n] : rng.int(s.w * s.h);
      R.uncover(g1, start, rng);
      if (g1.state === "lost" || g1.mines[start] || g1.nums[start] !== 0) firstSafe = false;
      if (g1.opened < 4 || !R.near(s.w, s.h, start).every((j) => g1.open[j])) firstOpens = false;
      if (sum(g1.mines) !== s.mines || g1.opened !== sum(g1.open) || g1.open.some((o, i) => o && g1.mines[i])) firstCount = false;
    }
  });
  t.check("300 first moves: never a mine, never a number", firstSafe);
  t.check("300 first moves: the cell and every cell around it open", firstOpens);
  t.check("300 first moves: the mines go in then, the right number, none uncovered", firstCount);

  game = handField([0, 2]);
  t.check("a cell with no mines around it opens outward, up to the numbers",
    R.uncover(game, 80) === true && game.opened === 78 && game.state === "play" && !game.open[1] && !game.open[0] && !game.open[2] && game.open[9] && game.open[3]);
  t.check("a cell that is already open, or off the field, is not a move",
    R.uncover(game, 80) === false && R.uncover(game, -1) === false && R.uncover(game, 81) === false && R.uncover(game, 2.5) === false && game.opened === 78);
  t.check("f marks a covered cell and takes the mark off again; an open cell cannot be marked",
    R.mark(game, 0) === true && game.marks[0] === 1 && R.minesLeft(game) === 1 && R.mark(game, 0) === true && game.marks[0] === 0 && R.minesLeft(game) === 2 && R.mark(game, 40) === false && R.mark(game, 99) === false);
  R.mark(game, 1);
  t.check("a marked cell cannot be uncovered by mistake", R.uncover(game, 1) === false && !game.open[1] && game.state === "play");
  R.mark(game, 1);
  R.mark(game, 0);
  t.check("a number with too few marks around it opens nothing", R.openAround(game, 10) === false && game.opened === 78);
  R.mark(game, 2);
  t.check("a cell with no number, or a covered one, opens nothing either", R.openAround(game, 40) === false && R.openAround(game, 1) === false);
  t.check("a number with all its marks placed opens the other cells around it", R.openAround(game, 10) === true && game.open[1] === 1 && game.opened === 79);
  t.check("uncovering the last safe cell wins, with every mine marked", game.state === "won" && game.marks.join("") === game.mines.join("") && R.minesLeft(game) === 0);
  t.check("nothing more happens after a win", R.uncover(game, 0) === false && R.mark(game, 0) === false && R.openAround(game, 10) === false && game.state === "won");

  game = handField([0, 2]);
  R.uncover(game, 80); R.mark(game, 0); R.mark(game, 1);
  t.check("opening around a number with a wrong mark sets off the mine that was missed",
    R.openAround(game, 10) === true && game.state === "lost" && game.hit === 2 && !game.open[2]);
  game = handField([0, 2]);
  R.uncover(game, 80);
  t.check("uncovering a mine loses the field", R.uncover(game, 0) === true && game.state === "lost" && game.hit === 0 && game.opened === 78);
  t.check("nothing more happens after a loss", R.uncover(game, 1) === false && R.mark(game, 1) === false && game.state === "lost");
  game = handField([0, 2]);
  R.uncover(game, 9);
  t.check("a number opens only itself", game.opened === 1 && game.open[9] === 1);
  game = handField([40]);
  t.check("marks stop an opening from spreading over them",
    (() => { const b = handField([0, 2]); R.uncover(b, 9); R.mark(b, 44); R.uncover(b, 80); return !b.open[44] && b.opened === 77 && b.state === "play" && R.mark(b, 44) && R.uncover(b, 44) && b.opened === 78; })());
  t.check("one move can win a field outright", R.uncover(game, 0) === true && game.state === "won" && game.opened === 80);

  t.section("Mine Field: the clock");
  game = handField([0, 2]);
  t.check("the clock counts only from when it was started", R.elapsed(game, 5000) === 0 && (game.since = 1000, R.elapsed(game, 5000)) === 4000 && (game.banked = 500, R.elapsed(game, 5000)) === 4500 && R.elapsed(game, 0) === 500);
  t.check("times are written as minutes and seconds, and stop at 99:59",
    R.timeText(0) === "0:00" && R.timeText(999) === "0:00" && R.timeText(61500) === "1:01" && R.timeText(600000) === "10:00" && R.timeText(-5) === "0:00" && R.timeText(1e12) === "99:59" && R.elapsed(game, 1e13) === R.CLOCK_STOPS);

  // ----------------------------------------------------------- the solver
  t.section("Mine Field: the solver");
  // A tiny picture: the top row covered, the bottom row open.
  const tiny = (bottom, known) => R.deduce(bottom.length, 2, bottom.map(() => 0).concat(bottom.map(() => 1)), bottom.map(() => -1).concat(bottom), known || bottom.concat(bottom).map(() => 0));
  const sorted = (list) => list.slice().sort((a, b) => a - b).join();
  let d = tiny([0, 0]);
  t.check("a number with no mines left to find: the cells around it are safe", sorted(d.safe) === "0,1" && d.mines.length === 0);
  d = tiny([2, 2]);
  t.check("a number that needs every covered cell around it: they are all mines", sorted(d.mines) === "0,1" && d.safe.length === 0);
  d = tiny([1, 1, 0, 0], [1, 0, 0, 0, 0, 0, 0, 0]);
  t.check("mines already known are taken off the number first", sorted(d.safe) === "1,2,3" && d.mines.length === 0);
  d = tiny([1, 2, 1]);
  t.check("two numbers together: 1 2 1 under a covered row puts a mine at each end", sorted(d.mines) === "0,2" && d.safe.length === 0);
  d = tiny([1, 2, 1], [1, 0, 1, 0, 0, 0]);
  t.check("and then the middle is safe", sorted(d.safe) === "1" && d.mines.length === 0);
  d = tiny([1, 1, 1]);
  t.check("two numbers together: 1 1 1 under a covered row makes both ends safe", sorted(d.safe) === "0,2" && d.mines.length === 0);
  d = tiny([1, 1]);
  t.check("where only a guess would do, the solver says nothing", d.safe.length === 0 && d.mines.length === 0);
  d = tiny([1, 2, 2, 1]);
  t.check("it never names a cell twice", new Set(d.safe.concat(d.mines)).size === d.safe.length + d.mines.length);

  // Run the solver over ordinary fields. Whatever it claims is compared
  // with where the mines really are. When it is stuck, a safe cell is
  // opened for it so the check can go on to the end of the field.
  let claims = 0, wrong = 0, stuckFields = 0, doubled = 0;
  R.SIZES.forEach((s, k) => {
    const rng = t.seeded("sound " + k);
    for (let n = 0; n < 300; n++) {
      const start = rng.int(s.w * s.h), mines = R.placeMines(s.w, s.h, s.mines, start, rng), nums = R.numbersFor(s.w, s.h, mines);
      const open = new Array(s.w * s.h).fill(0), known = new Array(s.w * s.h).fill(0);
      let left = s.w * s.h - s.mines - R.spread(s.w, s.h, nums, open, null, start).length, stuck = false;
      while (left > 0) {
        const got = R.deduce(s.w, s.h, open, nums.map((v, i) => (open[i] ? v : -1)), known);
        got.safe.forEach((i) => { claims++; if (mines[i] || open[i]) wrong++; });
        got.mines.forEach((i) => { claims++; if (!mines[i] || known[i]) wrong++; });
        if (new Set(got.safe.concat(got.mines)).size !== got.safe.length + got.mines.length) doubled++;
        got.mines.forEach((i) => { known[i] = 1; });
        got.safe.forEach((i) => { if (!mines[i]) left -= R.spread(s.w, s.h, nums, open, null, i).length; });
        if (!got.safe.length && !got.mines.length) {
          stuck = true;
          const help = open.findIndex((o, i) => !o && !mines[i]);
          left -= R.spread(s.w, s.h, nums, open, null, help).length;
        }
      }
      if (stuck) stuckFields++;
      if (stuck === R.canClear(s.w, s.h, mines, start)) wrong++;     // canClear must agree with this play-through
    }
  });
  t.check("900 ordinary fields: everything the solver claims is true", wrong === 0 && doubled === 0 && claims > 50000, wrong + " wrong of " + claims);
  t.check("some ordinary fields do need a guess, so the test means something", stuckFields > 100 && stuckFields < 800, String(stuckFields));
  console.log("     of 900 ordinary fields, " + stuckFields + " needed a guess somewhere (" + claims + " claims checked, none wrong)");
  const fifty = new Array(81).fill(0); fifty[0] = 1;
  t.check("a field cannot be cleared from a start that is a mine", R.canClear(9, 9, fifty, 0) === false && R.canClear(9, 9, fifty, 80) === true);

  t.section("Mine Field: fields that need no guessing");
  const madeMs = [[], [], []], triesFor = [[], [], []];
  let allNoGuess = true, allValid = true, allAgree = true;
  R.SIZES.forEach((s, k) => {
    const rng = t.seeded("make " + k);
    for (let n = 0; n < 200; n++) {
      const start = rng.int(s.w * s.h), from = process.hrtime.bigint();
      const made = R.makeField(s.w, s.h, s.mines, start, rng);
      madeMs[k].push(ms(from));
      triesFor[k].push(made.tries);
      if (!made.noGuess) allNoGuess = false;
      if (sum(made.mines) !== s.mines || made.mines[start] || R.near(s.w, s.h, start).some((j) => made.mines[j])) allValid = false;
      if (!R.canClear(s.w, s.h, made.mines, start)) allAgree = false;
    }
  });
  t.check("600 fields made: every one can be cleared by logic alone", allNoGuess && allAgree);
  t.check("600 fields made: the right mines, clear of the first move", allValid);
  R.SIZES.forEach((s, k) => {
    console.log("     " + s.name + ": made in " + (sum(madeMs[k]) / 200).toFixed(2) + " ms on average, " + Math.max(...madeMs[k]).toFixed(2) + " ms at worst; " +
      (sum(triesFor[k]) / 200).toFixed(1) + " fields tried on average, " + Math.max(...triesFor[k]) + " at most");
  });
  t.check("making a field never takes long", Math.max(...madeMs[0], ...madeMs[1], ...madeMs[2]) < 1000, Math.max(...madeMs[2]).toFixed(1) + " ms");
  // The worst there could be: every try allowed is used up.
  const big = R.SIZES[2], slowRng = t.seeded("slow");
  let from = process.hrtime.bigint();
  for (let n = 0; n < R.MOST_TRIES; n++) R.canClear(big.w, big.h, R.placeMines(big.w, big.h, big.mines, 100, slowRng), 100);
  const allTries = ms(from);
  from = process.hrtime.bigint();
  const packed = R.makeField(22, 12, 130, 100, t.seeded("packed"));
  const packedMs = ms(from);
  console.log("     the most it could take: " + R.MOST_TRIES + " tries of the largest field take " + allTries.toFixed(0) + " ms; a field too crowded to solve gave up after " + packed.tries + " tries and " + packedMs.toFixed(0) + " ms");
  t.check("using up every try stays well under a second", allTries < 1000 && packedMs < 1000, allTries.toFixed(0) + " / " + packedMs.toFixed(0));
  t.check("when no such field turns up, an ordinary one is used and it says so",
    packed.noGuess === false && packed.tries === R.MOST_TRIES && sum(packed.mines) === 130 && !packed.mines[100] && R.makeField(9, 9, 10, 40, t.seeded("none"), 0).noGuess === false && sum(R.makeField(9, 9, 10, 40, t.seeded("none"), 0).mines) === 10);

  // The test player: the solver plays whole fields with the game's own
  // moves, seeing only the open numbers, and never guesses.
  const solverPlays = (size, seedText) => {
    const rng = t.seeded(seedText), s = R.SIZES[size], g1 = R.newGame(size);
    R.uncover(g1, rng.int(s.w * s.h), rng);
    let rounds = 0, stuck = false, moves = 1;
    while (g1.state === "play" && rounds < 2000) {
      const got = R.deduce(g1.w, g1.h, g1.open, seenOf(g1), g1.marks);
      if (!got.safe.length && !got.mines.length) { stuck = true; break; }
      got.mines.forEach((i) => { R.mark(g1, i); moves++; });
      got.safe.forEach((i) => { if (R.uncover(g1, i)) moves++; });
      rounds++;
    }
    return { game: g1, rounds, stuck, moves };
  };
  R.SIZES.forEach((s, k) => {
    let won = 0, stuck = 0, lost = 0, fallback = 0, rounds = 0, moves = 0, mostRounds = 0;
    for (let n = 0; n < 200; n++) {
      const p = solverPlays(k, "player " + k + " " + n);
      if (!p.game.noGuess) fallback++;
      if (p.game.state === "won") won++;
      if (p.game.state === "lost") lost++;
      if (p.stuck) stuck++;
      rounds += p.rounds; moves += p.moves; mostRounds = Math.max(mostRounds, p.rounds);
    }
    t.check("the solver wins 200 fields of " + s.name + " without one guess", won === 200 && stuck === 0 && lost === 0 && fallback === 0, [won, stuck, lost, fallback].join());
    console.log("     " + s.name + ": " + won + " of 200 won, " + stuck + " stuck, " + lost + " lost; " + (rounds / 200).toFixed(1) + " rounds of thinking on average (most " + mostRounds + "), " + (moves / 200).toFixed(0) + " moves");
  });

  // ---------------------------------------------------------- saving
  t.section("Mine Field: reading a save");
  game = R.newGame(1);
  R.uncover(game, 75, t.seeded("save"));
  const aMine = game.mines.indexOf(1);
  R.mark(game, aMine);
  game.since = 1000;
  const kept = R.toSave(game, 43000);
  const back = R.fromSave(copy(kept));
  t.check("a field part-way comes back as it was, with its time",
    back && back.mines.join("") === game.mines.join("") && back.open.join("") === game.open.join("") && back.marks.join("") === game.marks.join("") && back.opened === game.opened && back.nums.join() === game.nums.join() &&
    back.state === "play" && back.banked === 42000 && back.since === null && back.noGuess === true && back.size === 1);
  t.check("a field not begun, or finished, is not saved", R.toSave(R.newGame(0), 0) === null && R.toSave(handField([40]), 0) !== null && (() => { const w = handField([40]); R.uncover(w, 0); return R.toSave(w, 0) === null; })());
  const mend = (change) => { const s = copy(kept); change(s); return R.fromSave(s); };
  const bad = [null, 7, "x", [], {}, { size: 1 }].map((v) => R.fromSave(v)).concat([mend((s) => { s.size = 3; }), mend((s) => { s.size = "1"; }), mend((s) => { s.size = 0; }), mend((s) => { s.mines = s.mines.slice(1); }),
    mend((s) => { s.mines = s.mines.replace("1", "0"); }), mend((s) => { s.open = s.open.replace("1", "2"); }), mend((s) => { s.marks = 5; }), mend((s) => { s.open = "0".repeat(160); }),
    mend((s) => { s.open = s.mines; }), mend((s) => { s.marks = s.open; }), mend((s) => { s.open = s.mines.replace(/[01]/g, (c) => (c === "1" ? "0" : "1")); })]);
  t.check("a damaged field is not used at all", bad.every((b) => b === null), bad.map((b) => (b === null ? "-" : "X")).join(""));
  const times = [mend((s) => { s.ms = -5; }), mend((s) => { s.ms = "soon"; }), mend((s) => { s.ms = 1e15; }), mend((s) => { delete s.ms; }), mend((s) => { s.noGuess = "yes"; })];
  t.check("a time that makes no sense is nothing, or the most there is", times.every((b) => b !== null) && times[0].banked === 0 && times[1].banked === 0 && times[2].banked === R.CLOCK_STOPS && times[3].banked === 0 && times[4].noGuess === false);
  const blank = JSON.stringify(R.tidyState(null));
  t.check("rubbish gives an empty record", blank === JSON.stringify({ size: 0, best: [0, 0, 0], wins: [0, 0, 0], games: [0, 0, 0], field: null }) &&
    [7, "x", [], {}, { size: 9 }, { best: "fast", wins: 3, games: null }, { best: [-1, "2", null], wins: [1.5, -2, "x"], games: [NaN, {}, []] }].every((s) => JSON.stringify(R.tidyState(s)) === blank));
  const tidy = R.tidyState({ size: 2, best: [61000, 1e12, 0], wins: [5, 2, 99], games: [7, 2, 3], field: copy(kept) });
  t.check("a good record comes back; wins are never more than games; the field's size wins",
    tidy.best.join() === "61000," + R.CLOCK_STOPS + ",0" && tidy.wins.join() === "5,2,3" && tidy.games.join() === "7,2,3" && tidy.size === 1 && tidy.field !== null && R.tidyState({ size: 2 }).size === 2);

  // ----------------------------------------------------------- the screen
  t.section("Mine Field: the screen");
  // Where a cell is on the screen, and what the screen shows there.
  const spot = (g, i) => { const gm = g.peek().game; return { col: Math.floor((50 - gm.w * 2) / 2) + (i % gm.w) * 2, row: 3 + Math.floor(i / gm.w) }; };
  const sign = (g, i) => { const p = spot(g, i); return g.row(p.row)[p.col + 1]; };
  const clickCell = (g, i) => { const p = spot(g, i); g.click(p.col + 1, p.row); };
  const mouseTo = (g, i) => { const p = spot(g, i); g.move(p.col, p.row); };
  const writes = (g) => sum(g.root.children[0].children.map((line) => line.writes));
  // The field as the screen shows it, and nothing more.
  const readScreen = (g) => {
    const gm = g.peek().game, open = [], nums = [], marks = [];
    for (let i = 0; i < gm.w * gm.h; i++) {
      const ch = sign(g, i);
      open.push(/[.1-8]/.test(ch) ? 1 : 0);
      nums.push(ch === "." ? 0 : /[1-8]/.test(ch) ? Number(ch) : -1);
      marks.push(ch === "!" ? 1 : 0);
    }
    return { w: gm.w, h: gm.h, open, nums, marks };
  };
  // The screen player: reads the screen, thinks with the solver, and plays
  // with the mouse (or with the keys alone).
  const walkTo = (g, i) => {
    let guard = 0;
    while (g.peek().view.at !== i && guard++ < 100) {
      const gm = g.peek().game, at = g.peek().view.at, ax = at % gm.w, ay = Math.floor(at / gm.w), x = i % gm.w, y = Math.floor(i / gm.w);
      g.tap(ax < x ? "right" : ax > x ? "left" : ay < y ? "down" : "up");
    }
  };
  const playOnScreen = (g, keysOnly) => {
    let guard = 0;
    while (g.peek().game.state === "play" && guard++ < 600) {
      const f = readScreen(g), got = R.deduce(f.w, f.h, f.open, f.nums, f.marks);
      if (!got.safe.length && !got.mines.length) return false;
      got.mines.forEach((i) => { if (keysOnly) walkTo(g, i); else mouseTo(g, i); g.tap("f"); });
      got.safe.forEach((i) => {
        if (g.peek().game.state !== "play" || sign(g, i) !== "▒") return;
        if (keysOnly) { walkTo(g, i); g.tap("space"); } else clickCell(g, i);
      });
      g.go(600);
    }
    return g.peek().game.state === "won";
  };

  t.wipe();
  let g = t.open(G);
  t.check("it is 18 rows of 50", G.rows === 18 && g.rows().length === 18 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name, the mines left and the time", /^MINE FIELD +mines 10 {3}time 0:00$/.test(g.row(0)), g.row(0));
  t.check("the second line says the first move is safe, and shows the record", /^first move is safe +no best yet {3}won 0 of 0$/.test(g.row(1)), g.row(1));
  t.check("a new field is 9 rows of 9 covered cells, each two characters wide",
    [3, 4, 5, 6, 7, 8, 9, 10, 11].every((r) => g.row(r) === " ".repeat(16) + " ▒".repeat(9) + " ".repeat(16)) && g.row(12).trim() === "" && g.row(2).trim() === "");
  t.check("it says what to do, and the buttons are there", g.find("arrows and space, or click: uncover a cell") !== null && g.row(17).indexOf("[new field]") === 0 && g.find("[9 by 9]") !== null && g.find(" 16 by 10 ") !== null && g.find(" 22 by 12 ") !== null);
  t.check("no timer runs before the first move", timers.size === 0 && g.peek().timer === null);
  g.go(3000);
  t.check("and the clock waits for it", /time 0:00$/.test(g.row(0)) && g.peek().game.state === "ready");

  t.section("Mine Field: keys");
  t.check("the marker is hidden until a key or the mouse is used", g.rows().every((r) => r.indexOf(">") < 0));
  g.tap("left");
  let p = spot(g, 39);
  t.check("an arrow shows the marker and moves it", g.peek().view.at === 39 && g.row(p.row)[p.col] === ">" && typeof g.look(p.col, p.row) === "string");
  g.tap("up"); g.tap("right"); g.tap("right"); g.tap("down"); g.tap("down");
  t.check("all four arrows move it", g.peek().view.at === 50);
  for (let n = 0; n < 12; n++) g.tap("left");
  for (let n = 0; n < 12; n++) g.tap("up");
  const topLeft = g.peek().view.at;
  for (let n = 0; n < 12; n++) g.tap("right");
  for (let n = 0; n < 12; n++) g.tap("down");
  t.check("it stops at the edges", topLeft === 0 && g.peek().view.at === 80);
  g.tap("f");
  t.check("f before the first move marks nothing and says why", sum(g.peek().game.marks) === 0 && g.find("uncover a cell first") !== null && g.peek().game.state === "ready");
  ["x", "7", "q", "0", "z"].forEach((k) => g.tap(k));
  t.check("keys that mean nothing do nothing", g.peek().game.state === "ready" && g.peek().view.at === 80 && g.peek().game.size === 0);
  walkTo(g, 40);
  g.tap("space");
  let gm = g.peek().game;
  t.check("Space uncovers the cell under the marker: the field is made and an area opens", gm.state === "play" && gm.open[40] === 1 && gm.opened >= 9 && sign(g, 40) === "." && g.look(spot(g, 40).col + 1, spot(g, 40).row) === true);
  t.check("it says no guessing is needed, and counts the game", gm.noGuess === true && /^no guessing needed +no best yet {3}won 0 of 1$/.test(g.row(1)), g.row(1));
  t.check("the screen shows each open number and nothing of the covered cells",
    gm.open.every((o, i) => (o ? sign(g, i) === (gm.nums[i] ? String(gm.nums[i]) : ".") : sign(g, i) === "▒")));
  t.check("now one timer runs, for the clock", timers.size === 1);
  const covered = gm.open.indexOf(0);
  walkTo(g, covered); g.tap("f");
  t.check("f marks the cell under the marker with a ! and takes one off the mines left", g.peek().game.marks[covered] === 1 && sign(g, covered) === "!" && /mines 9 /.test(g.row(0)) && typeof g.look(spot(g, covered).col + 1, spot(g, covered).row) === "string");
  g.tap("space");
  t.check("Space on a marked cell does nothing", g.peek().game.open[covered] === 0 && g.peek().game.state === "play");
  g.tap("f");
  t.check("f again takes the mark off", g.peek().game.marks[covered] === 0 && sign(g, covered) === "▒" && /mines 10 /.test(g.row(0)));
  G.key("f"); G.key("f"); G.key("f");
  t.check("a held F counts once, not again and again", g.peek().game.marks[covered] === 1);
  G.keyUp("f"); g.tap("f");
  const minesWas = g.peek().game.mines.join("");
  G.key("n"); G.key("n"); G.key("n");
  t.check("a held N does not answer its own question", g.peek().game.mines.join("") === minesWas && g.peek().game.state === "play" && g.find("do that again to give up this field") !== null);
  G.keyUp("n"); g.tap("left");
  G.key("left"); G.key("left"); G.keyUp("left"); G.key("right"); G.key("right"); G.keyUp("right");
  t.check("a held arrow does keep moving the marker", g.peek().view.at === covered - 1 || covered % 9 < 3);
  g.tap("n");
  t.check("n part-way asks first", g.peek().game.mines.join("") === minesWas && g.find("do that again to give up this field") !== null);
  g.tap("left");
  g.tap("n");
  t.check("anything else in between and it asks again", g.peek().game.mines.join("") === minesWas && g.peek().game.state === "play");
  g.tap("n");
  t.check("n twice gives a new field of the same size", g.peek().game.state === "ready" && g.peek().game.size === 0 && g.peek().game.mines === null && timers.size === 0);
  g.tap("2");
  t.check("2 chooses 16 by 10 (at once, as nothing was begun)", g.peek().game.size === 1 && g.peek().game.w === 16 && g.find("[16 by 10]") !== null && /mines 24 /.test(g.row(0)) && g.row(3) === " ".repeat(9) + " ▒".repeat(16) + " ".repeat(9));
  g.tap("3");
  t.check("3 chooses 22 by 12, which fits", g.peek().game.size === 2 && /mines 48 /.test(g.row(0)) && g.row(3) === "   " + " ▒".repeat(22) + "   " && g.row(14) === g.row(3) && g.row(15).trim() === "" && g.rows().every((r) => r.length === 50));
  g.tap("enter");
  t.check("Enter uncovers too", g.peek().game.state === "play" && g.peek().game.noGuess === true);
  t.check("the keys alone can win the largest field, reading only the screen", playOnScreen(g, true) === true && g.peek().game.state === "won", g.peek().game.state);
  t.check("winning says so, stops the clock and its timer, and counts the win",
    /^cleared in \d+:\d\d: a new best\. space: new field *$/.test(g.row(16)) && timers.size === 0 && /won 1 of 1$/.test(g.row(1)) && /mines 0 /.test(g.row(0)) && g.peek().stats.best[2] > 0, g.row(16));
  t.check("after a win every mine is shown marked", g.peek().game.mines.every((m, i) => (sign(g, i) === "!") === (m === 1)));
  const wonTime = g.row(0);
  g.go(5000);
  t.check("the clock stays stopped", g.row(0) === wonTime);
  g.tap("space");
  t.check("Space after a win starts a new field of the same size", g.peek().game.size === 2 && g.peek().game.state === "ready" && g.peek().game.mines === null);
  g.tap("1");
  t.check("1 chooses 9 by 9", g.peek().game.size === 0 && g.peek().game.state === "ready");
  G.stop();

  t.section("Mine Field: the mouse");
  t.wipe();
  g = t.open(G);
  mouseTo(g, 12);
  p = spot(g, 12);
  t.check("the marker follows the mouse over the field", g.peek().view.at === 12 && g.row(p.row)[p.col] === ">");
  g.move(1, 1);
  t.check("and stays where it was when the mouse is elsewhere", g.peek().view.at === 12);
  clickCell(g, 40);
  gm = g.peek().game;
  t.check("a click uncovers a cell", gm.state === "play" && gm.open[40] === 1 && gm.opened >= 9);
  // Find a number whose covered neighbours are all mines but one or more,
  // mark its mines with the mouse and F, then click the number.
  const want = gm.open.findIndex((o, i) => o && gm.nums[i] > 0 && R.near(9, 9, i).some((j) => !gm.open[j] && !gm.mines[j]));
  R.near(9, 9, want).filter((j) => gm.mines[j]).forEach((j) => { mouseTo(g, j); g.tap("f"); });
  const before = gm.opened;
  clickCell(g, want);
  t.check("a click on a number whose mines are all marked opens the rest around it", gm.opened > before && gm.state !== "lost" && R.near(9, 9, want).every((j) => gm.open[j] || gm.mines[j]), before + " -> " + gm.opened);
  const other = gm.state === "play" ? gm.open.findIndex((o, i) => o && gm.nums[i] > 0 && R.near(9, 9, i).filter((j) => gm.marks[j]).length < gm.nums[i]) : -1;
  if (other >= 0) {
    const was = gm.opened;
    clickCell(g, other);
    t.check("a click on a number without all its marks does nothing", gm.opened === was && gm.state === "play");
  } else t.check("a click on a number without all its marks does nothing", gm.state !== "lost");
  if (gm.state !== "play") { g.tap("space"); clickCell(g, 40); gm = g.peek().game; }
  const size2 = g.find(" 16 by 10 ");
  g.click(size2.col + 2, 17);
  t.check("a size button part-way asks first", g.peek().game.size === 0 && g.find("do that again to give up this field") !== null);
  g.click(size2.col + 2, 17);
  t.check("and the second click changes the size", g.peek().game.size === 1 && g.peek().game.state === "ready");
  clickCell(g, 70);
  t.check("the mouse alone can win a field, reading only the screen", playOnScreen(g, false) === true && g.peek().game.state === "won");
  clickCell(g, 3);
  t.check("a click on a finished field does nothing", g.peek().game.state === "won");
  g.click(3, 17);
  t.check("the new field button gives a new field", g.peek().game.state === "ready" && g.peek().game.size === 1);
  g.click(49, 2);
  t.check("a click on nothing does nothing", g.peek().game.state === "ready");

  t.section("Mine Field: losing");
  clickCell(g, 70);
  gm = g.peek().game;
  const safeCovered = gm.open.findIndex((o, i) => !o && !gm.mines[i]), mineA = gm.mines.indexOf(1), mineB = gm.mines.lastIndexOf(1), mineC = gm.mines.indexOf(1, mineA + 1);
  mouseTo(g, safeCovered); g.tap("f");
  mouseTo(g, mineB); g.tap("f");
  g.go(2100);
  clickCell(g, mineA);
  t.check("a click on a mine loses the field", gm.state === "lost" && gm.hit === mineA && g.find("that was a mine. space or n for a new field") !== null);
  t.check("the mine that went off is an X, the others *, a right mark stays !, a wrong one is ?",
    sign(g, mineA) === "X" && sign(g, mineC) === "*" && sign(g, mineB) === "!" && sign(g, safeCovered) === "?" && typeof g.look(spot(g, mineA).col + 1, spot(g, mineA).row) === "string");
  t.check("the clock and its timer stop, and the game is counted but not won", timers.size === 0 && /time 0:02$/.test(g.row(0)) && /won 1 of 2$/.test(g.row(1)), g.row(0) + " / " + g.row(1));
  t.check("a lost field is not saved to be carried on", JSON.parse(t.store[KEY]).field === null);
  g.tap("n");
  t.check("n starts the next one at once", g.peek().game.state === "ready");
  G.stop();

  // ------------------------------------------------- the clock and pausing
  t.section("Mine Field: the clock, pausing and closing");
  t.wipe();
  g = t.open(G);
  g.tap("2");
  clickCell(g, 75);
  const beganAt = t.clock.now;
  let drawn = writes(g);
  g.go(990);
  t.check("nothing is drawn again until the seconds change", writes(g) === drawn && /time 0:00$/.test(g.row(0)));
  g.go(30);
  t.check("then only the status line is", writes(g) === drawn + 1 && /time 0:01$/.test(g.row(0)));
  g.go(61000);
  t.check("the clock runs while the field is open", /time 1:02$/.test(g.row(0)), g.row(0));
  gm = g.peek().game;
  const firstMine = gm.mines.indexOf(1);
  mouseTo(g, firstMine); g.tap("f");
  const fieldWas = JSON.stringify([gm.mines, gm.open, gm.marks]);
  G.pause();
  t.check("pausing says so, stops the timer and saves", g.find("waiting for you to come back to the desktop") !== null && timers.size === 0 && JSON.parse(t.store[KEY]).field.ms === t.clock.now - beganAt && t.clock.now - beganAt === 62040, String(JSON.parse(t.store[KEY]).field.ms));
  g.tap("space"); g.tap("f"); g.tap("n"); g.tap("n"); g.tap("left"); clickCell(g, gm.open.indexOf(0));
  t.check("keys and clicks do nothing while paused", JSON.stringify([gm.mines, gm.open, gm.marks]) === fieldWas && g.peek().game === gm);
  t.clock.now += 3 * 60 * 60 * 1000;       // three hours away
  g.peek().tick();
  t.check("a long pause moves nothing on", /time 1:02$/.test(g.row(0)) && JSON.stringify([gm.mines, gm.open, gm.marks]) === fieldWas);
  G.pause();
  G.resume();
  t.check("coming back carries on from the same time", /time 1:02$/.test(g.row(0)) && timers.size === 1 && g.find("waiting") === null);
  G.resume();
  t.check("resuming twice starts only one timer", timers.size === 1);
  g.go(2000);
  t.check("and the clock runs again", /time 1:04$/.test(g.row(0)), g.row(0));
  G.pause();
  t.clock.now += 60 * 1000;
  G.stop();
  t.check("pause then close leaves nothing running", timers.size === 0 && g.peek().screen === null);
  t.clock.now += 24 * 60 * 60 * 1000;      // a day away
  g = t.open(G);
  gm = g.peek().game;
  t.check("reopening brings the field back: the same mines, open cells and marks", JSON.stringify([gm.mines, gm.open, gm.marks]) === fieldWas && gm.size === 1 && gm.state === "play" && sign(g, firstMine) === "!");
  t.check("the time away was not counted, and the clock carries on", /time 1:04$/.test(g.row(0)) && timers.size === 1 && /^no guessing needed/.test(g.row(1)), g.row(0));
  g.go(1000);
  t.check("it ticks on from there", /time 1:05$/.test(g.row(0)));
  mouseTo(g, firstMine); g.tap("f");
  t.check("the field brought back can be won", playOnScreen(g, false) === true);
  const bestWas = g.peek().stats.best[1];
  t.check("the best time is the time played, not the time away", bestWas >= 65000 && bestWas < 5 * 60 * 1000, String(bestWas));
  G.stop();
  g = t.open(G);
  t.check("the best time, wins and games come back, and a finished field does not", g.peek().stats.best[1] === bestWas && /best \d+:\d\d {3}won 1 of 1$/.test(g.row(1)) && g.peek().game.state === "ready" && g.peek().game.size === 1, g.row(1));
  G.stop();
  t.check("stop leaves nothing running, and can be called twice", (G.stop(), timers.size === 0));
  t.check("keys after stop do no harm", (G.key("space"), G.pause(), G.resume(), timers.size === 0));

  t.section("Mine Field: damaged saves and the longest messages");
  const rubbish = ["{{{", '"text"', "12", "[]", "null", '{"field":{"size":0,"mines":"11"}}', '{"size":99,"best":"x","wins":[-1,1e99,null],"games":{}}',
    '{"size":2,"best":[1e99,-4,"a"],"wins":[9,9,9],"games":[1,1,1],"field":{"size":2,"mines":5,"open":[],"marks":null,"ms":"x"}}'];
  let harmless = true;
  rubbish.forEach((text) => {
    t.store[KEY] = text;
    try {
      const h = t.open(G);
      if (h.rows().length !== 18 || h.peek().game.state !== "ready" || !/^MINE FIELD/.test(h.row(0))) harmless = false;
      h.tap("space");
      if (h.peek().game.state === "lost" || h.peek().game.state === "ready") harmless = false;
      G.stop();
    } catch (e) { harmless = false; }
  });
  t.check("a damaged save does no harm", harmless && timers.size === 0);
  t.store[KEY] = JSON.stringify({ size: 2, best: [1e12, 1e12, 1e12], wins: [999999, 999999, 999999], games: [999999, 999999, 999999] });
  g = t.open(G);
  g.tap("space");
  gm = g.peek().game;
  gm.mines.forEach((m, i) => { if (!gm.open[i]) { mouseTo(g, i); g.tap("f"); } });      // far too many marks
  gm.banked = 1e12;
  g.go(1000);
  t.check("the longest status line fits, with room between", /^MINE FIELD {3,}mines -\d+ {3}time 99:59$/.test(g.row(0)), g.row(0));
  t.check("the longest record line fits, with room between", /^no guessing needed {3,}best 99:59 {3}won 9999 of 9999$/.test(g.row(1)), g.row(1));
  gm.mines.forEach((m, i) => { if (!gm.open[i] && !m) { mouseTo(g, i); g.tap("f"); } });
  t.check("the longest winning message fits", playOnScreen(g, false) === true && (g.peek().view.newBest = true, g.tap("x"), /^cleared in 99:59: a new best\. space: new field {4}$/.test(g.row(16))), g.row(16));
  t.check("every row is still 50 wide", g.rows().every((r) => r.length === 50));
  G.stop();
  t.check("nothing is left running at the end", timers.size === 0);
};
