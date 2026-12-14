// The checks for Pipes.
module.exports = async function (t) {
  const { pipes: G } = await t.load("arcade/games/pipes.js");
  const R = G.rules;
  const KEY = "pipesState_v1";
  const at = (dayOfMonth, hour, minute = 0) => new Date(2027, 0, dayOfMonth, hour, minute, 0).getTime();
  const stamp = (dayOfMonth) => "2027-01-" + String(dayOfMonth).padStart(2, "0");
  const ms = () => Number(process.hrtime.bigint()) / 1e6;      // the real time, not the pretend clock
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

  // Written here and sharing nothing with the game: a quarter turn
  // clockwise, and the fewest turns from one way of facing to another.
  const cw = (m) => ((m & 1) ? 2 : 0) | ((m & 2) ? 4 : 0) | ((m & 4) ? 8 : 0) | ((m & 8) ? 1 : 0);
  const need = (from, to) => { let k = 0, m = from; while (k < 4 && m !== to) { m = cw(m); k++; } return k; };
  const bits = (m) => [1, 2, 4, 8].filter((b) => m & b).length;

  // A second way of counting answers, written here: put the cells in one
  // by one along each row, trying each way a piece can face that fits the
  // cell to its left and the cell above, and that points off no edge.
  // Joins are tracked with "which group is this cell in" to refuse loops.
  // A full grid that is all one group is an answer.
  const bruteCount = (w, h, pieces) => {
    const n = w * h, face = new Array(n).fill(0);
    const group = [];
    const find = (a) => { while (group[a] !== a) a = group[a]; return a; };
    let count = 0, answer = null;
    const go = (i) => {
      if (count >= 2) return;
      if (i === n) {
        const root = find(0);
        for (let c = 1; c < n; c++) if (find(c) !== root) return;
        count++;
        if (!answer) answer = face.slice();
        return;
      }
      const x = i % w, y = Math.floor(i / w);
      const tried = new Set();
      let m = pieces[i];
      for (let k = 0; k < 4; k++, m = cw(m)) {
        if (tried.has(m)) continue;
        tried.add(m);
        const left = x > 0 && (face[i - 1] & 2) ? 1 : 0, up = y > 0 && (face[i - w] & 4) ? 1 : 0;
        if (((m & 8) ? 1 : 0) !== left || ((m & 1) ? 1 : 0) !== up) continue;
        if ((x === w - 1 && (m & 2)) || (y === h - 1 && (m & 4))) continue;
        const saved = group.slice(0, i);
        group[i] = i;
        let loop = false;
        const join = (a, b) => { const ra = find(a), rb = find(b); if (ra === rb) loop = true; else group[ra] = rb; };
        if (left) join(i, i - 1);
        if (up && !loop) join(i, i - w);
        if (!loop) { face[i] = m; go(i + 1); }
        for (let c = 0; c < i; c++) group[c] = saved[c];
        face[i] = 0;
      }
    };
    go(0);
    return { count, answer };
  };
  // A finished grid, checked here: every arm meets an arm, it is all one
  // piece, and there are n - 1 joins.
  const finished = (w, h, masks) => {
    let ends = 0;
    for (let i = 0; i < w * h; i++) {
      const x = i % w, y = Math.floor(i / w);
      if ((masks[i] & 1) && !(y > 0 && (masks[i - w] & 4))) return false;
      if ((masks[i] & 4) && !(y < h - 1 && (masks[i + w] & 1))) return false;
      if ((masks[i] & 8) && !(x > 0 && (masks[i - 1] & 2))) return false;
      if ((masks[i] & 2) && !(x < w - 1 && (masks[i + 1] & 8))) return false;
      ends += bits(masks[i]);
    }
    return ends === 2 * (w * h - 1) && R.joinedCells(w, h, masks, 0).every(Boolean);
  };

  // Where things are on screen.
  const spot = (p, i) => {
    const left = Math.floor((50 - p.w * 5) / 2), top = 3 + (7 - p.h);
    return { col: left + (i % p.w) * 5, row: top + Math.floor(i / p.w) * 2 };
  };
  // The test player. It knows only the answer and the game's keys: it
  // walks the cursor with the arrows and presses Space as often as each
  // piece needs.
  const walkTo = (g, cell) => {
    let guard = 0;
    const p = g.peek().puzzle;
    while (g.peek().view.at !== cell && guard++ < 40) {
      const now = g.peek().view.at;
      if (Math.floor(now / p.w) < Math.floor(cell / p.w)) g.tap("down");
      else if (Math.floor(now / p.w) > Math.floor(cell / p.w)) g.tap("up");
      else if (now % p.w < cell % p.w) g.tap("right");
      else g.tap("left");
    }
  };
  const playOut = (g, leave = 0) => {
    const p = g.peek().puzzle, masks = R.masksOf(p);
    const todo = [];
    for (let i = 0; i < p.w * p.h; i++) for (let k = need(masks[i], p.pieces[i]); k > 0; k--) todo.push(i);
    todo.slice(0, todo.length - leave).forEach((i) => { walkTo(g, i); g.tap("space"); });
    return todo.length - leave;
  };
  const writes = (g) => g.root.children[0].children.reduce((sum, line) => sum + line.writes, 0);

  // ------------------------------------------------------------ the rules
  t.section("Pipes: pieces");
  t.check("a quarter turn clockwise: up to right, right to down, down to left, left to up",
    R.turn(1) === 2 && R.turn(2) === 4 && R.turn(4) === 8 && R.turn(8) === 1 && R.turn(3) === 6 && R.turn(9) === 3 && R.turned(7, 4) === 7 && R.turned(7, 1) === 14);
  let turnsAgree = true;
  for (let m = 0; m < 16; m++) if (R.turn(m) !== cw(m)) turnsAgree = false;
  t.check("the turn agrees with one written here for all 16 shapes", turnsAgree);
  t.check("four kinds of piece, and no crossing piece",
    R.kindOf(1) === "end" && R.kindOf(5) === "straight" && R.kindOf(10) === "straight" && R.kindOf(3) === "corner" && R.kindOf(7) === "tee" && R.kindOf(15) === "" && R.kindOf(0) === "");
  t.check("next to: the edge of the grid is -1", R.nextTo(5, 5, 0, 0) === -1 && R.nextTo(5, 5, 0, 3) === -1 && R.nextTo(5, 5, 0, 1) === 1 && R.nextTo(5, 5, 0, 2) === 5 && R.nextTo(5, 5, 24, 1) === -1);

  t.section("Pipes: finished or not");
  // A 3 by 2 grid, hand-made:   ┌ ─ ┐       ┌──┐
  //                             ╵   ╵       │  │   would be a loop if joined below
  const solvedGrid = [6, 10, 12, 1, 0, 1];
  t.check("a grid with a cell left empty is not finished", !R.isSolved(3, 2, solvedGrid, 1));
  const tree = [6, 14, 12, 1, 1, 1];          // ┌ ┬ ┐ / ╵ ╵ ╵ : a comb
  t.check("a comb of pipes is finished", R.isSolved(3, 2, tree, 1) && finished(3, 2, tree));
  t.check("turn one piece and it is not", !R.isSolved(3, 2, [6, 14, 12, 1, 2, 1], 1));
  const loop = [6, 12, 3, 9];                 // ┌┐ / └┘ : a loop
  t.check("a loop is not finished, even with every end met", !R.isSolved(2, 2, loop, 0) && !finished(2, 2, loop));
  t.check("an arm off the edge of the grid is an open end", !R.isSolved(3, 2, [14, 14, 12, 1, 1, 1], 1));
  t.check("joined cells: only those reached from the source by met arms",
    R.joinedCells(3, 2, [6, 14, 12, 1, 2, 1], 1).filter(Boolean).length === 5 && R.joinedCells(3, 2, tree, 0).every(Boolean));

  t.section("Pipes: the solver");
  const comb = R.plainPuzzle(t.seeded("comb"));
  let s = R.solve(comb.w, comb.h, comb.pieces);
  t.check("the last-resort comb has exactly one answer, by both counts", s.count === 1 && s.answer.join() === comb.pieces.join() && bruteCount(5, 5, comb.pieces).count === 1);
  // Look for grids with two answers among random trees, and check the
  // two counts agree on them too.
  let twoFound = 0, twoAgree = true;
  const hunt = t.seeded("hunt");
  for (let i = 0; i < 200; i++) {
    const side = i < 100 ? 5 : 7;
    const tr = R.growTree(side, side, Math.floor(side * side / 2), hunt);
    if (!tr) continue;
    const a = R.solve(side, side, tr).count, b = bruteCount(side, side, tr).count;
    if (a !== b) twoAgree = false;
    if (a === 2) twoFound++;
  }
  t.check("200 random trees: the solver and the count written here always agree (" + twoFound + " had two answers)", twoAgree && twoFound >= 10);
  t.check("rubbish in gives no answer and does no harm",
    R.solve(5, 5, null).count === 0 && R.solve(5, 5, [1, 2]).count === 0 && R.solve(2, 1, [15, 15]).count === 0 && R.solve(2, 1, [2, 8]).count === 1);
  t.check("two end caps alone: one answer; a single end cap: none", R.solve(2, 1, [1, 1]).count === 1 && R.solve(1, 1, [1]).count === 0);

  t.section("Pipes: making puzzles");
  const made = {}, times = {};
  R.KINDS.forEach((kind) => {
    made[kind] = []; times[kind] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = ms();
      made[kind].push(R.makePuzzle(kind, t.seeded("pipes " + kind + ":" + i)));
      times[kind].push(ms() - t0);
    }
  });
  R.KINDS.forEach((kind) => {
    const { w, h } = R.SIZES[kind];
    let one = true, second = true, pieces = true, start = true, fewest = true;
    made[kind].forEach((m) => {
      const a = R.solve(m.w, m.h, m.pieces), b = bruteCount(m.w, m.h, m.pieces);
      if (a.count !== 1 || a.answer.join() !== m.pieces.join()) one = false;
      if (b.count !== 1 || b.answer.join() !== m.pieces.join() || !finished(m.w, m.h, m.pieces)) second = false;
      if (m.w !== w || m.h !== h || m.fallback || !m.pieces.every((x) => ["end", "straight", "corner", "tee"].indexOf(R.kindOf(x)) >= 0)) pieces = false;
      const shown = m.pieces.map((x, i) => R.turned(x, m.rots[i]));
      if (finished(m.w, m.h, shown)) start = false;
      if (m.fewest !== shown.reduce((sum, x, i) => sum + need(x, m.pieces[i]), 0) || m.fewest < w * h * 0.5) fewest = false;
    });
    t.check("100 " + kind + " puzzles (" + w + " by " + h + ") each have exactly one answer, by the solver", one);
    t.check("and by the second count written in these checks, which also says the answer is finished", second);
    t.check("only end caps, straights, corners and tees, at the size asked for", pieces);
    t.check("none starts finished, and each knows the fewest turns it needs", start && fewest);
    const avg = mean(times[kind]), worst = Math.max(...times[kind]);
    t.check("making one " + kind + " puzzle: average " + avg.toFixed(2) + " ms, worst " + worst.toFixed(2) + " ms (must be under a second)", worst < 1000);
  });
  const kindsSeen = new Set();
  made.large.forEach((m) => m.pieces.forEach((x) => kindsSeen.add(R.kindOf(x))));
  t.check("all four kinds of piece turn up", kindsSeen.size === 4);
  t.check("the same seed gives the same puzzle, another seed another",
    JSON.stringify(R.makePuzzle("medium", t.seeded("pipes medium:0"))) === JSON.stringify(made.medium[0]) && made.medium[0].pieces.join() !== made.medium[1].pieces.join());
  t.check("a size that does not exist gives a small puzzle, not an error", R.makePuzzle("silly", t.seeded("x")).w === 5);
  const d1 = R.dailyPuzzle(stamp(5)), d1again = R.dailyPuzzle(stamp(5)), d2 = R.dailyPuzzle(stamp(6));
  t.check("the daily puzzle is 7 by 7, the same all day and different the next day",
    d1.w === 7 && d1.h === 7 && d1.pieces.join() === d1again.pieces.join() && d1.start.join() === d1again.start.join() && d1.pieces.join() !== d2.pieces.join() && R.solve(7, 7, d2.pieces).count === 1);

  t.section("Pipes: turning and undo");
  const p = R.kindPuzzle("medium", t.seeded("moves"));
  t.check("a new puzzle is untouched", R.turnsOf(p) === 0 && !p.done && p.rots.join() === p.start.join());
  t.check("a cell off the grid cannot be turned", !R.turnCell(p, -1) && !R.turnCell(p, 49) && !R.turnCell(p, 1.5) && !R.turnCell(p, "a") && R.turnsOf(p) === 0);
  const rr = t.seeded("undo walk"), trail = [p.rots.join()];
  for (let i = 0; i < 200; i++) { R.turnCell(p, rr.int(49)); if (p.done) break; trail.push(p.rots.join()); }
  let undoExact = true;
  while (trail.length > 1) { trail.pop(); if (!R.undo(p) || p.rots.join() !== trail[trail.length - 1]) undoExact = false; }
  t.check("undo restores each earlier position exactly (200 random turns taken back)", undoExact && R.turnsOf(p) === 0 && !R.undo(p));
  R.turnCell(p, 3); R.turnCell(p, 4);
  t.check("restart goes back to how it began", R.restart(p) && p.rots.join() === p.start.join() && R.turnsOf(p) === 0);
  const answerTurns = [];
  for (let i = 0; i < 49; i++) for (let k = need(R.turned(p.pieces[i], p.rots[i]), p.pieces[i]); k > 0; k--) answerTurns.push(i);
  answerTurns.slice(0, -1).forEach((i) => R.turnCell(p, i));
  t.check("one turn short, it is not finished", !p.done && R.joinedCount(p) < 49);
  R.turnCell(p, answerTurns[answerTurns.length - 1]);
  t.check("the last turn finishes it, in exactly the fewest turns", p.done && R.turnsOf(p) === p.fewest && R.joinedCount(p) === 49);
  t.check("a finished puzzle takes no more turns and cannot be undone or restarted", !R.turnCell(p, 0) && !R.undo(p) && !R.restart(p) && p.done);

  // ------------------------------------------------------------- the game
  t.section("Pipes: the screen and the keys");
  t.wipe();
  t.clock.now = at(10, 9);
  let g = t.open(G);
  let P = g.peek().puzzle;
  t.check("it is 20 rows of 50", G.rows === 20 && g.rows().length === 20 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name and the size", /^PIPES +small {2}5 by 5$/.test(g.row(0)), g.row(0));
  t.check("turns, the fewest needed and how many are joined are shown",
    g.row(1).startsWith("turns 0  fewest " + P.fewest) && g.row(1).endsWith("joined " + R.joinedCount(P) + " of 25"), g.row(1));
  t.check("it opens on a small puzzle with the cursor on the source", P.mode === "small" && P.w === 5 && g.peek().view.at === P.source && g.find("join every piece to the source") !== null);
  // Every piece is drawn as its arms and its middle, so lines join.
  const drawnRight = (q) => {
    const masks = R.masksOf(q), joined = R.joinedCells(q.w, q.h, masks, q.source);
    for (let i = 0; i < q.w * q.h; i++) {
      const { col, row } = spot(q, i), line = g.row(row), m = masks[i];
      if ((m & 8 ? "─━" : " ").indexOf(line[col]) < 0 || (m & 2 ? "─━" : " ").indexOf(line[col + 4]) < 0) return "arms at " + i;
      const mid = line[col + 2];
      if (i === q.source ? mid !== "◆" : bits(m) === 1 ? "●○■□".indexOf(mid) < 0 : mid === " ") return "middle at " + i;
      if (bits(m) === 1 && i !== q.source && (joined[i] ? "●■" : "○□").indexOf(mid) < 0) return "end cap at " + i;
      if (row + 1 < 16 && Math.floor(i / q.w) < q.h - 1) {
        const below = g.row(row + 1)[col + 2], down = !!(m & 4), up = !!(masks[i + q.w] & 1);
        if (down && up ? "│┃╿╽".indexOf(below) < 0 : down ? "╵╹".indexOf(below) < 0 : up ? "╷╻".indexOf(below) < 0 : below !== " ") return "below " + i;
      }
      const look = g.look(col + 2, row);
      if (!q.done && (joined[i] ? look !== false : look !== true)) return "look at " + i;
    }
    return "";
  };
  t.check("every piece is drawn with its arms, joined pieces bright and the rest dim", drawnRight(P) === "", drawnRight(P));
  g.tap("left"); g.tap("left"); g.tap("left"); g.tap("up"); g.tap("up"); g.tap("up");
  const corner = g.peek().view.at;
  for (let i = 0; i < 6; i++) { g.tap("right"); g.tap("down"); }
  t.check("the arrows move the cursor and stop at the edges", corner === 0 && g.peek().view.at === 24 && R.turnsOf(P) === 0);
  walkTo(g, 6);
  const heavy = (q, i) => { const { col, row } = spot(q, i), line = g.row(row); return /[━┃┏┓┗┛┣┫┳┻■□]/.test(line.slice(col, col + 5)) || /[┃╹╻╿╽]/.test((g.row(row - 1) || "")[col + 2] + (g.row(row + 1) || "")[col + 2]); };
  t.check("the piece under the cursor is drawn in heavy lines (a shape, not only a colour)", heavy(P, 6) && !heavy(P, 18));
  const was6 = R.masksOf(P)[6];
  g.tap("space");
  t.check("Space turns the piece under the cursor a quarter turn clockwise, and it is counted",
    R.masksOf(P)[6] === R.turn(was6) && R.turnsOf(P) === 1 && g.row(1).startsWith("turns 1  fewest " + P.fewest) && drawnRight(P) === "");
  g.tap("u");
  t.check("u takes the turn back", R.masksOf(P)[6] === was6 && R.turnsOf(P) === 0 && drawnRight(P) === "");
  g.tap("u");
  t.check("u with nothing to undo says so", g.find("nothing to undo") !== null);
  g.tap("space"); g.tap("space");
  g.tap("r");
  t.check("r asks first", g.find("press restart again to go back to the start") !== null && R.turnsOf(P) === 2);
  g.tap("r");
  t.check("r again goes back to the start", R.turnsOf(P) === 0 && P.rots.join() === P.start.join() && g.find("back to the start") !== null);
  const before = JSON.stringify(P.rots) + g.peek().view.at;
  ["z", "q", "9", "0", "x", "enter", "a", "w"].forEach((k) => g.tap(k));
  t.check("other keys do nothing, and Enter only acts on a finished puzzle", JSON.stringify(P.rots) + g.peek().view.at === before);
  const w0 = writes(g);
  g.go(5000);
  t.check("there is no timer: time passing draws nothing", writes(g) === w0 && g.peek().timer === null);

  t.section("Pipes: the mouse");
  const target = spot(P, 12 + 5);
  const was17 = R.masksOf(P)[17];
  g.click(target.col + 4, target.row + 1);        // the far corner of the cell, on the row below
  t.check("clicking anywhere in a piece's 5 by 2 block moves the cursor there and turns it", g.peek().view.at === 17 && R.masksOf(P)[17] === R.turn(was17) && R.turnsOf(P) === 1);
  const undoAt = g.row(19).indexOf("undo");
  g.click(undoAt + 1, 19);
  t.check("clicking undo takes the turn back", R.turnsOf(P) === 0 && R.masksOf(P)[17] === was17);
  t.check("the buttons are plain words on one row, the size in brackets", g.row(19).trimEnd() === "undo  restart  [small] medium  large  daily  new", g.row(19));
  g.click(g.row(19).indexOf("medium") + 2, 19);
  const med = g.peek().puzzle;
  t.check("clicking a size shows a puzzle of that size", med.mode === "medium" && med.w === 7 && /medium {2}7 by 7$/.test(g.row(0)) && drawnRight(med) === "");
  g.click(0, 2); g.click(49, 16); g.click(14, 19);
  t.check("clicks on empty parts of the screen do nothing", R.turnsOf(med) === 0 && g.peek().puzzle === med);
  g.tap("s");
  t.check("s goes back to the small puzzle, as it was", g.peek().puzzle === P);

  t.section("Pipes: the test player");
  const keysUsed = playOut(g, 1);
  t.check("one turn short, it is not solved", !P.done && g.find("solved in") === null);
  playOut(g);
  t.check("a player pressing the arrows and Space solves it in the fewest turns, and the game says so (" + (keysUsed + 1) + " turns)",
    P.done && R.turnsOf(P) === P.fewest && g.find("solved in " + P.fewest + " turns. the fewest was " + P.fewest) !== null && g.peek().state.solved.small === 1 && g.peek().state.fewest.small === 1);
  t.check("solved, every piece shines in a colour of its own and the cursor is gone",
    g.look(spot(P, 0).col + 2, spot(P, 0).row) === "#ffd84d" && !heavy(P, g.peek().view.at) && g.row(1).endsWith("joined 25 of 25"));
  g.tap("u");
  const saidU = g.find("this puzzle is finished") !== null;
  g.tap("r"); g.tap("left");
  t.check("a solved puzzle stays solved: u and r say it is finished", P.done && saidU && g.find("this puzzle is finished") !== null && R.turnsOf(P) === P.fewest);
  g.tap("space");
  t.check("then Space gives a new puzzle of the same size", g.peek().puzzle !== P && g.peek().puzzle.mode === "small" && !g.peek().puzzle.done);
  let allPlayed = true;
  ["m", "l", "d"].forEach((k) => {
    g.tap(k);
    const q = g.peek().puzzle;
    playOut(g);
    if (!q.done || g.find("solved in") === null || drawnRight(q) !== "") allPlayed = false;
    if (g.rows().some((r) => r.length !== 50)) allPlayed = false;
  });
  t.check("the test player solves a medium, a large and the daily puzzle the same way", allPlayed && g.peek().state.solved.large === 1 && g.peek().state.solved.daily === 1);
  t.check("the daily puzzle is today's and says a new one comes tomorrow",
    g.peek().puzzle.day === stamp(10) && g.peek().puzzle.pieces.join() === R.dailyPuzzle(stamp(10)).pieces.join() && /^PIPES +daily 2027-01-10$/.test(g.row(0)) && g.find("a new one tomorrow") !== null);
  g.tap("n"); g.tap("space");
  t.check("new does not replace the daily puzzle", g.peek().puzzle.mode === "daily" && g.peek().puzzle.done && g.find("done for today") !== null);

  t.section("Pipes: new, pause, close and reopen");
  g.tap("s");
  const sp = g.peek().puzzle;
  g.tap("space");
  g.tap("n");
  const asked = g.find("press new again to leave this puzzle") !== null && g.peek().puzzle === sp;
  g.tap("left"); g.tap("n");
  const stayed = g.peek().puzzle === sp;
  g.tap("n");
  t.check("new asks twice before leaving a puzzle you have begun", asked && stayed && g.peek().puzzle !== sp && R.turnsOf(g.peek().puzzle) === 0);
  P = g.peek().puzzle;
  walkTo(g, 7); g.tap("space"); walkTo(g, 13); g.tap("space"); g.tap("space");
  const rotsWas = P.rots.join(), histWas = P.history.join();
  G.pause();
  t.check("pause says so and saves", g.find("paused until you are back on the desktop") !== null && JSON.parse(t.store[KEY]).slots.small.history.join() === histWas);
  ["left", "space", "u", "r", "n", "m", "d"].forEach((k) => g.tap(k));
  g.click(spot(P, 0).col + 2, spot(P, 0).row);
  t.clock.now += 3 * 60 * 60 * 1000;
  g.go(2000);
  t.check("nothing changes while paused, whatever is pressed, however long", P.rots.join() === rotsWas && g.peek().state.on === "small" && g.peek().view.at === 13);
  G.resume();
  t.check("resume carries on from the same place", P.rots.join() === rotsWas && g.find("paused") === null);
  G.pause();
  G.stop();
  t.clock.now += 60 * 60 * 1000;
  g = t.open(G);
  P = g.peek().puzzle;
  t.check("pause, close, reopen: the puzzle, the turns and the history are back", P.mode === "small" && P.rots.join() === rotsWas && P.history.join() === histWas && R.turnsOf(P) === 3);
  g.tap("u");
  t.check("undo still works after reopening", R.turnsOf(P) === 2 && P.history.join() === histWas.split(",").slice(0, 2).join());
  G.stop();                                  // closed with no pause first
  g = t.open(G);
  t.check("closing with no pause first keeps it too", R.turnsOf(g.peek().puzzle) === 2 && g.peek().state.solved.medium === 1);
  const saved = JSON.parse(t.store[KEY]);
  t.check("the save holds every puzzle and the counts",
    saved.on === "small" && /^[0-9a-f]{25}$/.test(saved.slots.small.pieces) && /^[0-3]{49}$/.test(saved.slots.daily.start) && saved.slots.daily.day === stamp(10) && saved.solved.small === 1 && saved.solved.large === 1);
  g.tap("d");
  t.check("reopened, the solved daily puzzle stays solved", g.peek().puzzle.done && g.peek().puzzle.day === stamp(10));
  G.stop();
  t.clock.now = at(11, 8);
  g = t.open(G);
  g.tap("d");
  t.check("the next day there is a new daily puzzle", g.peek().puzzle.day === stamp(11) && !g.peek().puzzle.done && g.peek().puzzle.pieces.join() === R.dailyPuzzle(stamp(11)).pieces.join());
  g.tap("space");
  G.pause();
  t.clock.now = at(12, 8);
  G.resume();
  t.check("a daily puzzle left overnight is swapped for the new day's, and it says so", g.peek().puzzle.day === stamp(12) && R.turnsOf(g.peek().puzzle) === 0 && g.find("a new day, a new daily puzzle") !== null);
  G.stop();
  t.check("stop leaves nothing running: no screen, no timer, nothing on the page", g.peek().screen === null && g.peek().timer === null && g.root.children.length === 0);
  const storeWas = t.store[KEY];
  G.key("space"); G.key("left"); G.pause(); G.resume(); G.stop();
  t.check("a stopped game ignores keys, pause, resume and a second stop", t.store[KEY] === storeWas && g.peek().screen === null);

  t.section("Pipes: the longest lines and damaged saves");
  t.wipe();
  const big = R.writeState({ on: "large", slots: { large: R.kindPuzzle("large", t.seeded("big")) }, solved: { small: 123456, medium: 9999, large: 9999, daily: 9999 }, fewest: {} });
  const bigP = R.fromSave(big.slots.large, "large");
  for (let k = 0; k < R.MOST_TURNS + 5 && !bigP.done; k++) R.turnCell(bigP, 0);
  big.slots.large = R.toSave(bigP);
  t.store[KEY] = JSON.stringify(big);
  g = t.open(G);
  g.tap("space");
  t.check("9999 turns and the biggest counts still fit, and turns stop there",
    g.rows().every((r) => r.length === 50) && g.row(1).startsWith("turns 9999  fewest") && R.turnsOf(g.peek().puzzle) === 9999 && g.find("that is 9999 turns: undo or restart") !== null && g.peek().state.solved.small === 9999);
  g.tap("d");
  t.check("so does the daily line", /^PIPES +daily 2027-01-12$/.test(g.row(0)) && g.rows().every((r) => r.length === 50));
  G.stop();
  const good = R.toSave(R.kindPuzzle("small", t.seeded("good")));
  const twoAnswers = (() => { const hr = t.seeded("two"); for (;;) { const tr = R.growTree(5, 5, 12, hr); if (tr && R.solve(5, 5, tr).count === 2) return tr; } })();
  const damaged = [
    "{not json", "null", "\"text\"", "[1,2,3]", "12", "{}",
    JSON.stringify({ on: "nowhere", slots: 7, solved: "lots" }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { pieces: twoAnswers.map((m) => m.toString(16)).join("") }) }, solved: { small: -4, medium: "x", large: 1.5e99, daily: null } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { pieces: "f".repeat(25) }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { start: good.start.slice(1) }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { history: [1, 2, 99] }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { history: "lots" }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { source: 40 }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { kind: "constructor" }) } }),
    JSON.stringify({ on: "large", slots: { large: Object.assign({}, good, { mode: "medium" }) } }),
    JSON.stringify({ on: "daily", slots: { daily: Object.assign({}, good, { mode: "daily", day: 5 }) } }),
  ];
  let harmless = true, why = "";
  damaged.forEach((text, k) => {
    t.wipe();
    t.store[KEY] = text;
    const h = t.open(G), st = h.peek().state, q = h.peek().puzzle;
    if (!q || R.solve(q.w, q.h, q.pieces).count !== 1 || R.turnsOf(q) !== 0 || h.rows().some((r) => r.length !== 50)) { harmless = false; why += " " + k; }
    if (R.MODES.some((m) => !Number.isInteger(st.solved[m]) || st.solved[m] < 0 || st.solved[m] > 9999)) { harmless = false; why += " counts" + k; }
    playOut(h);
    if (!q.done) { harmless = false; why += " unsolved" + k; }
    G.stop();
    try { JSON.parse(t.store[KEY]); } catch (e) { harmless = false; }
  });
  t.check("a damaged save does no harm: a sound puzzle opens and can be solved (" + damaged.length + " kinds of damage)", harmless, why);
  t.check("a saved puzzle comes back only if it is whole and has one answer",
    R.fromSave(good, "small") !== null && R.fromSave(good, "medium") === null && R.fromSave(null, "small") === null && R.fromSave(good, "silly") === null &&
    R.fromSave(Object.assign({}, good, { pieces: twoAnswers.map((m) => m.toString(16)).join("") }), "small") === null);
  t.check("counts from a save are made safe", JSON.stringify(R.tidyCounts({ small: 3.7, medium: -1, large: "9", daily: 1e9 })) === JSON.stringify({ small: 3, medium: 0, large: 9, daily: 9999 }) && R.tidyCounts(null).small === 0);
};
