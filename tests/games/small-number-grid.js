// The checks for Small Number Grid.
module.exports = async function (t) {
  const { smallNumberGrid: G } = await t.load("arcade/games/small-number-grid.js");
  const R = G.rules;
  const KEY = "smallNumberGridState_v1";
  const at = (dayOfMonth, hour, minute = 0) => new Date(2027, 0, dayOfMonth, hour, minute, 0).getTime();
  const stamp = (dayOfMonth) => "2027-01-" + String(dayOfMonth).padStart(2, "0");
  const LEFT = 13, TOP = 3;                    // where the grid is on screen
  const colOn = (i) => LEFT + R.colOf(i) * 4 + 1, rowOn = (i) => TOP + R.rowOf(i) * 2;

  // A second way of counting answers, written here and sharing nothing
  // with the game's solver: try every digit in every empty cell in turn.
  const bruteCount = (givens) => {
    const g = givens.slice();
    let count = 0;
    const go = (from) => {
      if (count >= 2) return;
      let i = from;
      while (i < R.CELLS && g[i]) i++;
      if (i === R.CELLS) { count++; return; }
      for (let d = 1; d <= R.N; d++) {
        if (R.PEERS[i].some((j) => g[j] === d)) continue;
        g[i] = d;
        go(i + 1);
        g[i] = 0;
      }
    };
    go(0);
    return count;
  };
  // Every row, column and box of a full grid holds 1 to 6 once.
  const correct = (grid) => grid.length === 36 && R.LINES.every((line) => line.map((i) => grid[i]).sort().join("") === "123456");

  // The test player. It knows only the solver's answer and the game's keys:
  // it walks the cursor with the arrows and types each missing digit.
  const walkTo = (g, cell) => {
    let guard = 0;
    while (g.peek().view.at !== cell && guard++ < 40) {
      const now = g.peek().view.at;
      if (R.rowOf(now) < R.rowOf(cell)) g.tap("down");
      else if (R.rowOf(now) > R.rowOf(cell)) g.tap("up");
      else if (R.colOf(now) < R.colOf(cell)) g.tap("right");
      else g.tap("left");
    }
  };
  const playOut = (g, leave = 0) => {
    const p = g.peek().puzzle, answer = R.solve(p.givens).answer;
    let keys = 0;
    const todo = [];
    for (let i = 0; i < R.CELLS; i++) if (!p.givens[i] && p.cells[i] !== answer[i]) todo.push(i);
    todo.slice(0, todo.length - leave).forEach((i) => { walkTo(g, i); g.tap(String(answer[i])); g.go(30); keys++; });
    return keys;
  };
  const writes = (g) => g.root.children[0].children.reduce((sum, line) => sum + line.writes, 0);

  // ------------------------------------------------------------ the rules
  t.section("Small Number Grid: the grid");
  t.check("there are 18 lines of six cells: 6 rows, 6 columns, 6 boxes", R.LINES.length === 18 && R.LINES.every((l) => l.length === 6 && new Set(l).size === 6));
  t.check("a box is 2 rows by 3 columns", R.boxOf(0) === R.boxOf(2) && R.boxOf(0) === R.boxOf(8) && R.boxOf(0) !== R.boxOf(3) && R.boxOf(0) !== R.boxOf(12) && R.boxOf(35) === 5 && new Set(R.LINES[2]).has(7));
  t.check("every cell has 12 others it must differ from", R.PEERS.length === 36 && R.PEERS.every((list, i) => list.length === 12 && list.indexOf(i) < 0));
  let fullFine = true;
  for (let i = 0; i < 100; i++) if (!correct(R.fullGrid(t.seeded("full" + i)))) fullFine = false;
  t.check("100 full grids made at random are all correct", fullFine);

  t.section("Small Number Grid: the solver");
  const full = R.fullGrid(t.seeded("solver"));
  const blank = new Array(36).fill(0);
  t.check("a full correct grid has one answer: itself", R.solve(full).count === 1 && R.solve(full).answer.join("") === full.join(""));
  t.check("an empty grid has more than one answer", R.solve(blank).count === 2 && correct(R.solve(blank).answer));
  const clash = blank.slice(); clash[0] = 3; clash[4] = 3;
  const boxClash = blank.slice(); boxClash[0] = 2; boxClash[8] = 2;
  t.check("two of a digit in a row or a box means no answer", R.solve(clash).count === 0 && R.solve(clash).answer === null && R.solve(boxClash).count === 0);
  // Cell 0 can be nothing: 1 2 3 are in its row, 4 5 in its column, 6 in its box.
  const stuck = blank.slice(); stuck[3] = 1; stuck[4] = 2; stuck[5] = 3; stuck[12] = 4; stuck[18] = 5; stuck[7] = 6;
  t.check("a grid with a cell nothing fits has no answer", R.clashes(stuck).length === 0 && R.solve(stuck).count === 0 && bruteCount(stuck) === 0);
  t.check("a grid of the wrong shape has no answer and does no harm", R.solve([1, 2, 3]).count === 0 && R.solve(null).count === 0 && R.solve(blank.map(() => 9)).count === 0);
  const two = full.slice();
  // Rub out a rectangle of two digits that can be swapped, if there is one.
  let swapped = false;
  for (let a = 0; a < 36 && !swapped; a++) for (let b = a + 1; b < 36 && !swapped; b++) {
    if (R.rowOf(a) !== R.rowOf(b)) continue;
    for (let down = 6; a + down < 36 && !swapped; down += 6) {
      const c = a + down, d = b + down;
      if (full[a] === full[d] && full[b] === full[c] && R.boxOf(a) === R.boxOf(c) && R.boxOf(b) === R.boxOf(d)) { [a, b, c, d].forEach((i) => { two[i] = 0; }); swapped = true; }
    }
  }
  t.check("the solver and the count written here agree on grids with two answers", !swapped || (R.solve(two).count === 2 && bruteCount(two) === 2));
  t.check("the solver says how hard it worked", R.solve(full).rounds === 0 && R.solve(blank).guesses >= 1);

  t.section("Small Number Grid: making puzzles");
  const made = {}, times = {};
  R.LEVELS.forEach((level) => {
    made[level] = []; times[level] = [];
    for (let i = 0; i < 100; i++) {
      const before = process.hrtime.bigint();
      const m = R.makePuzzle(level, t.seeded(level + ":" + i));
      times[level].push(Number(process.hrtime.bigint() - before) / 1e6);
      made[level].push(m);
    }
  });
  R.LEVELS.forEach((level) => {
    let one = true, same = true, counted = true;
    made[level].forEach((m) => {
      const s = R.solve(m.givens);
      if (s.count !== 1) one = false;
      if (!s.answer || s.answer.join("") !== m.answer.join("") || !correct(s.answer) || m.givens.some((d, i) => d && d !== s.answer[i])) same = false;
      if (bruteCount(m.givens) !== 1 || m.givens.filter(Boolean).length !== m.given) counted = false;
    });
    t.check("100 " + level + " puzzles each have exactly one answer, by the solver", one);
    t.check("and by the second count written in these checks", counted);
    t.check("the answer found is correct and keeps every given digit", same);
  });
  R.LEVELS.forEach((level) => {
    const avg = times[level].reduce((a, b) => a + b, 0) / 100, worst = Math.max.apply(null, times[level]);
    t.check("making one " + level + " puzzle: average " + avg.toFixed(2) + " ms, worst " + worst.toFixed(2) + " ms (must be under a second)", worst < 1000);
  });
  const exact = (level) => made[level].filter((m) => m.exact).length;
  t.check("easy: 18 digits given, no guessing, at most 3 rounds of working out (" + exact("easy") + " of 100 exactly so)",
    made.easy.every((m) => m.given === 18 && m.work.guesses === 0) && exact("easy") >= 95 && made.easy.filter((m) => m.exact).every((m) => m.work.rounds <= 3));
  t.check("medium: 13 or 14 given, no guessing, 4 rounds or more (" + exact("medium") + " of 100 exactly so)",
    made.medium.every((m) => m.given >= 13 && m.given <= 14 && m.work.guesses === 0) && exact("medium") >= 95 && made.medium.filter((m) => m.exact).every((m) => m.work.rounds >= 4));
  t.check("hard: 10 or 11 given, and the solver must guess or go 7 rounds (" + exact("hard") + " of 100 exactly so)",
    made.hard.every((m) => m.given <= 12) && exact("hard") >= 90 && made.hard.filter((m) => m.exact).every((m) => m.given <= 11 && (m.work.guesses >= 1 || m.work.rounds >= 7)));
  const mean = (level) => made[level].reduce((a, m) => a + m.work.rounds + 3 * m.work.guesses, 0) / 100;
  t.check("the solver works harder at each level", mean("easy") < mean("medium") && mean("medium") < mean("hard"), mean("easy") + " " + mean("medium") + " " + mean("hard"));
  t.check("the same seed gives the same puzzle, another seed another",
    R.makePuzzle("hard", t.seeded("hard:0")).givens.join("") === made.hard[0].givens.join("") && made.hard[0].givens.join("") !== made.hard[1].givens.join(""));
  let minimal = 0;
  made.hard.slice(0, 20).forEach((m) => {
    // With one more digit taken away, most of these stop having one answer.
    const loose = m.givens.map((d, i) => { const g = m.givens.slice(); g[i] = 0; return d ? R.solve(g).count : 1; });
    if (loose.some((c) => c === 2)) minimal++;
  });
  t.check("a hard puzzle needs its digits: taking one away usually leaves two answers", minimal >= 18, String(minimal));
  t.check("a level that does not exist gives an easy puzzle, not an error", R.makePuzzle("silly", t.seeded("x")).level === "easy");
  const d1 = R.dailyPuzzle(stamp(5)), d1again = R.dailyPuzzle(stamp(5)), d2 = R.dailyPuzzle(stamp(6));
  t.check("the daily puzzle is the same all day and different the next day",
    d1.givens.join("") === d1again.givens.join("") && d1.givens.join("") !== d2.givens.join("") && d1.mode === "daily" && d1.day === stamp(5) && R.solve(d1.givens).count === 1 && bruteCount(d2.givens) === 1);

  t.section("Small Number Grid: moves");
  const p = R.levelPuzzle("medium", t.seeded("moves"));
  const answer = R.solve(p.givens).answer;
  const free = p.givens.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0), fixed = p.givens.indexOf(p.givens.find(Boolean));
  t.check("a new puzzle is untouched", !p.started && !p.done && p.ms === 0 && p.cells.every((d) => d === 0) && R.emptyCount(p) === 36 - p.givens.filter(Boolean).length);
  t.check("a given digit cannot be changed", R.setCell(p, fixed, 0) === false && R.setCell(p, fixed, (p.givens[fixed] % 6) + 1) === false && !p.started);
  t.check("a digit outside 0 to 6 or a cell off the grid is refused", !R.setCell(p, free[0], 7) && !R.setCell(p, free[0], -1) && !R.setCell(p, free[0], 1.5) && !R.setCell(p, 36, 1) && !R.setCell(p, -1, 1) && !R.setCell(p, "a", 1));
  t.check("a digit goes in an empty cell, and 0 takes it out", R.setCell(p, free[0], 4) && p.cells[free[0]] === 4 && p.started && !R.setCell(p, free[0], 4) && R.setCell(p, free[0], 0) && p.cells[free[0]] === 0);
  // Put a digit that is already in the same row next to it.
  const rowMate = R.PEERS[free[0]].find((j) => R.rowOf(j) === R.rowOf(free[0]) && p.givens[j]);
  R.setCell(p, free[0], p.givens[rowMate]);
  t.check("check marks your own clashing cell, never a given one", R.wrongCells(p).join() === String(free[0]) && R.clashes(R.whole(p)).indexOf(rowMate) >= 0);
  // A wrong digit that clashes with nothing yet is not marked.
  R.setCell(p, free[0], 0);
  const quiet = [1, 2, 3, 4, 5, 6].find((d) => d !== answer[free[0]] && !R.PEERS[free[0]].some((j) => R.whole(p)[j] === d));
  if (quiet) R.setCell(p, free[0], quiet);
  t.check("a wrong digit that clashes with nothing is not marked", !quiet || R.wrongCells(p).length === 0);
  free.forEach((i) => R.setCell(p, i, answer[i] === 6 ? 5 : answer[i] + 1));
  t.check("a full grid that is wrong is not solved", R.emptyCount(p) === 0 && !p.done && R.wrongCells(p).length > 0);
  free.forEach((i) => R.setCell(p, i, answer[i]));
  t.check("the puzzle is solved when the last right digit goes in, and then nothing changes", p.done && R.isSolved(R.whole(p)) && !R.setCell(p, free[0], 0) && !R.setCell(p, free[0], 1));
  t.check("the clock: time banked plus time since it was started", R.elapsed({ ms: 5000, since: null }, 99999) === 5000 && R.elapsed({ ms: 5000, since: 1000 }, 4000) === 8000 && R.elapsed({ ms: 5000, since: 9000 }, 4000) === 5000);
  t.check("time is written as minutes and seconds and never grows past 999:59", R.timeText(0) === "0:00" && R.timeText(61999) === "1:01" && R.timeText(-5) === "0:00" && R.timeText(1e12) === "999:59");

  // ------------------------------------------------------------- the game
  t.section("Small Number Grid: the screen and the keys");
  t.wipe();
  t.clock.now = at(10, 9);
  let g = t.open(G);
  let P = g.peek().puzzle;
  t.check("it is 18 rows of 50", G.rows === 18 && g.rows().length === 18 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name, the level and the clock", /^SMALL NUMBER GRID +easy {3}time 0:00$/.test(g.row(0)), g.row(0));
  t.check("it opens on an easy puzzle with 18 digits to fill", P.mode === "easy" && P.givens.filter(Boolean).length === 18 && /^to fill 18 /.test(g.row(1)) && g.find("fill each row, column and box with 1 to 6") !== null);
  let shownRight = true;
  for (let i = 0; i < 36; i++) {
    const ch = g.row(rowOn(i))[colOn(i)], look = g.look(colOn(i), rowOn(i));
    if (P.givens[i] ? (ch !== String(P.givens[i]) || look !== false) : (ch !== "." || look !== true)) shownRight = false;
  }
  t.check("given digits are bright and empty cells are faint dots", shownRight);
  t.check("the boxes are divided by faint lines", g.row(TOP)[LEFT + 11] === "│" && g.row(TOP + 3).slice(LEFT, LEFT + 23) === "───────────┼───────────" && g.row(TOP + 7)[LEFT + 11] === "┼" && g.look(LEFT + 11, TOP) === true);
  t.check("the cursor starts in the top left corner", g.peek().view.at === 0 && g.row(TOP)[LEFT] === "[" && g.row(TOP)[LEFT + 2] === "]");
  g.tap("left"); g.tap("up");
  const corner = g.peek().view.at;
  g.tap("right"); g.tap("right"); g.tap("down");
  const mid = g.peek().view.at;
  for (let i = 0; i < 9; i++) { g.tap("right"); g.tap("down"); }
  t.check("the arrows move the cursor and stop at the edges", corner === 0 && mid === 8 && g.peek().view.at === 35 && g.row(TOP + 10)[LEFT + 20] === "[" && g.row(TOP)[LEFT] === " ");
  const empties = P.givens.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0), givenAt = P.givens.findIndex(Boolean);
  const e0 = empties[0];
  walkTo(g, e0);
  g.tap("3");
  t.check("a digit key writes in the cell, plainer than a given digit", P.cells[e0] === 3 && g.row(rowOn(e0))[colOn(e0)] === "3" && typeof g.look(colOn(e0), rowOn(e0)) === "string" && /^to fill 17 /.test(g.row(1)));
  g.tap("0");
  t.check("0 rubs it out", P.cells[e0] === 0 && g.row(rowOn(e0))[colOn(e0)] === ".");
  g.tap("7"); g.tap("8"); g.tap("9"); g.tap("z"); g.tap("enter");
  t.check("7, 8, 9, other letters and Enter do nothing to the grid", P.cells.every((d) => d === 0));
  const seen = [];
  for (let i = 0; i < 7; i++) { g.tap("space"); seen.push(P.cells[e0]); }
  t.check("Space steps a cell through 1 to 6 and back to empty", seen.join("") === "1234560");
  walkTo(g, givenAt);
  g.tap("5"); g.tap("0"); g.tap("space");
  t.check("a given digit stays, and the game says why", P.cells[givenAt] === 0 && g.row(rowOn(givenAt))[colOn(givenAt)] === String(P.givens[givenAt]) && g.find("that digit is given and cannot change") !== null);
  g.click(colOn(empties[3]), rowOn(empties[3]));
  const byDigit = g.peek().view.at;
  g.click(colOn(empties[5]) + 2, rowOn(empties[5]) + (R.rowOf(empties[5]) < 5 ? 1 : 0));
  t.check("clicking a cell, anywhere in its four columns, moves the cursor there", byDigit === empties[3] && g.peek().view.at === empties[5] && P.cells.every((d) => d === 0));

  t.section("Small Number Grid: check");
  const mate = R.PEERS[e0].find((j) => P.givens[j]);
  walkTo(g, e0);
  g.tap(String(P.givens[mate]));
  t.check("a clashing digit is not flagged when it is typed", g.row(rowOn(e0))[colOn(e0) + 1] !== "!" && g.look(colOn(e0), rowOn(e0)) !== "#ff6470" && g.find("clash") === null);
  g.tap("c");
  t.check("C marks it with a colour and a ! and says how many clash", g.peek().view.marks.join() === String(e0) && g.row(rowOn(e0))[colOn(e0) + 1] === "!" && g.look(colOn(e0), rowOn(e0)) === "#ff6470" && g.find("1 cell clashes") !== null && g.row(rowOn(mate))[colOn(mate) + 1] !== "!");
  g.tap("0");
  t.check("the mark goes when the grid changes", g.peek().view.marks.length === 0 && g.rows().every((r, i) => i === 15 || r.indexOf("!") < 0) && g.find("clash") === null);
  const button = g.find("check");
  g.click(button.col + 2, button.row);
  t.check("the check button with nothing wrong says so", g.find("no clashes so far") !== null && button.row === 17);
  const allButtons = ["check", "easy", "medium", "hard", "daily", "new"].map((w) => g.row(17).indexOf(w));
  t.check("the buttons are plain words on one row, with the level in brackets", allButtons.every((c) => c >= 0) && g.row(17).indexOf("[easy]") >= 0 && g.look(allButtons[2], 17) === true && g.look(allButtons[1], 17) === false);

  t.section("Small Number Grid: the clock, pausing and closing");
  g.go(3000);
  t.check("the clock ran from the first digit", /time 0:0[3-9]$/.test(g.row(0)), g.row(0));
  const before = writes(g);
  const secondWas = g.row(0);
  // Step to just after a change of second, then let most of a second pass.
  while (g.row(0) === secondWas) g.go(30);
  const afterChange = writes(g);
  g.go(900);
  t.check("the screen is drawn only when the second changes", afterChange === before + 1 && writes(g) === afterChange, before + " " + afterChange + " " + writes(g));
  walkTo(g, e0);
  g.tap(String(R.solve(P.givens).answer[e0]));
  g.go(2000);
  const msWas = R.elapsed(P, t.clock.now), cellsWas = P.cells.join("");
  G.pause();
  t.check("pause says so and stops the clock", g.find("paused until you are back on the desktop") !== null && g.peek().timer === null && P.since === null && P.ms === msWas);
  t.clock.now += 3 * 60 * 60 * 1000;
  g.tap("5"); g.tap("right"); g.tap("n"); g.click(colOn(empties[7]), rowOn(empties[7]));
  g.peek().tick();
  t.check("keys and clicks do nothing while paused", P.cells.join("") === cellsWas && g.peek().view.at === e0 && g.peek().puzzle === P);
  G.resume();
  t.check("three hours away cost no time and no digits", R.elapsed(P, t.clock.now) === msWas && P.cells.join("") === cellsWas && g.find("paused") === null);
  g.go(1500);
  t.check("the clock carries on after coming back", R.elapsed(P, t.clock.now) === msWas + 1500);
  G.pause();
  G.stop();
  t.check("stop leaves nothing running", g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0);
  const savedWas = t.store[KEY];
  G.key("5"); G.key("left"); G.pause(); G.resume();
  t.check("a stopped game ignores keys, pause and resume", t.store[KEY] === savedWas && g.peek().timer === null);
  t.clock.now += 5 * 60 * 60 * 1000;
  g = t.open(G);
  P = g.peek().puzzle;
  t.check("closing and reopening keeps the digits and the time", P.cells.join("") === cellsWas && P.ms === msWas + 1500 && P.mode === "easy" && g.row(rowOn(e0))[colOn(e0)] === String(P.cells[e0]));
  g.go(600);
  G.stop();                                // closed with no pause first
  t.clock.now += 60 * 60 * 1000;
  g = t.open(G);
  P = g.peek().puzzle;
  t.check("closing with no pause first keeps them too, and time closed is not counted", P.cells.join("") === cellsWas && P.ms === msWas + 2100, P.ms + " " + (msWas + 2100));

  t.section("Small Number Grid: the test player");
  const keysUsed = playOut(g, 1);
  t.check("one digit short, the puzzle is not yet solved", !P.done && R.emptyCount(P) === 1 && g.find("solved in") === null);
  playOut(g);
  t.check("a player typing the solver's answer with the keys solves it, and the game says so (" + (keysUsed + 1) + " digits)", P.done && g.find("solved in " + R.timeText(P.ms) + ". space for a new puzzle") !== null && g.peek().state.solved.easy === 1 && /easy 1 medium 0 hard 0$/.test(g.row(1)));
  const doneMs = P.ms;
  g.go(5000);
  g.tap("0"); g.tap("3"); g.tap("c");
  t.check("a solved puzzle stays as it is and its clock has stopped", P.done && R.elapsed(P, t.clock.now) === doneMs && g.look(colOn(0), rowOn(0)) === "#ffd84d" && g.peek().view.marks.length === 0);
  g.tap("space");
  const next = g.peek().puzzle;
  t.check("Space then gives a new puzzle of the same level", next !== P && next.mode === "easy" && !next.done && !next.started && next.cells.every((d) => d === 0) && R.solve(next.givens).count === 1);
  let allPlayed = true, longest = 0;
  [["m", "medium"], ["h", "hard"], ["d", "daily"]].forEach(([key, mode]) => {
    g.tap(key);
    const q = g.peek().puzzle;
    if (q.mode !== mode || g.row(17).indexOf("[" + mode + "]") < 0) allPlayed = false;
    playOut(g);
    if (!q.done || g.peek().state.solved[mode] !== 1 || g.find("solved in") === null) allPlayed = false;
    g.rows().forEach((r) => { longest = Math.max(longest, r.length); });
  });
  t.check("the test player solves a medium, a hard and the daily puzzle the same way", allPlayed && longest === 50);
  t.check("the daily puzzle is today's, and says a new one comes tomorrow", g.peek().puzzle.day === stamp(10) && g.peek().puzzle.givens.join("") === R.dailyPuzzle(stamp(10)).givens.join("") && g.find("a new one comes tomorrow") !== null && /daily 2027-01-10 {3}time \d+:\d\d$/.test(g.row(0)) && /daily puzzles solved: 1$/.test(g.row(1)));
  g.tap("n"); g.tap("space"); g.tap("enter");
  t.check("new does not replace the daily puzzle", g.peek().puzzle.done && g.peek().puzzle.mode === "daily" && g.peek().state.solved.daily === 1);

  t.section("Small Number Grid: levels, new and saving");
  g.click(g.row(17).indexOf("easy"), 17);
  const easyP = g.peek().puzzle;
  walkTo(g, easyP.givens.indexOf(0));
  g.tap("2");
  g.click(g.row(17).indexOf("hard") + 1, 17);
  const hardWas = g.peek().puzzle;
  g.tap("e");
  t.check("each level keeps its own puzzle when you look at another", hardWas.mode === "hard" && hardWas.done && g.peek().puzzle === easyP && easyP.cells[easyP.givens.indexOf(0)] === 2);
  g.go(900);
  g.tap("h"); g.go(4200); g.tap("e");
  t.check("a puzzle's clock does not run while another is on screen", R.elapsed(easyP, t.clock.now) === 900);
  g.tap("n");
  const asked = g.find("press new again to leave this puzzle") !== null && g.peek().puzzle === easyP;
  g.tap("left");
  g.tap("n");
  const askedAgain = g.peek().puzzle === easyP;
  const newBtn = g.row(17).indexOf("new");
  g.click(newBtn, 17);
  t.check("new asks twice before leaving a puzzle you have begun", asked && askedAgain && g.peek().puzzle !== easyP && g.peek().puzzle.mode === "easy" && !g.peek().puzzle.started);
  const fresh1 = g.peek().puzzle;
  g.tap("n");
  t.check("new on an untouched puzzle gives another at once", g.peek().puzzle !== fresh1 && g.peek().puzzle.givens.join("") !== fresh1.givens.join(""));
  g.tap("m");
  G.stop();
  const saved = JSON.parse(t.store[KEY]);
  t.check("the save holds the puzzles and the counts", saved.on === "medium" && saved.solved.easy === 1 && saved.solved.medium === 1 && saved.solved.hard === 1 && saved.solved.daily === 1 && /^[0-6]{36}$/.test(saved.slots.easy.givens) && saved.slots.daily.day === stamp(10));
  g = t.open(G);
  t.check("reopened: a solved level puzzle makes way for a new one, the solved daily stays", g.peek().state.on === "medium" && !g.peek().puzzle.done && g.peek().state.slots.daily.done && g.peek().state.solved.hard === 1);
  G.stop();
  t.clock.now = at(11, 8);
  g = t.open(G);
  g.tap("d");
  t.check("the next day there is a new daily puzzle", g.peek().puzzle.day === stamp(11) && !g.peek().puzzle.done && g.peek().puzzle.givens.join("") === R.dailyPuzzle(stamp(11)).givens.join(""));
  walkTo(g, g.peek().puzzle.givens.indexOf(0));
  g.tap("1");
  G.pause();
  t.clock.now = at(12, 8);
  G.resume();
  t.check("a daily puzzle left overnight is swapped for the new day's, and it says so", g.peek().puzzle.day === stamp(12) && !g.peek().puzzle.started && g.find("a new day, a new daily puzzle") !== null);
  G.stop();

  t.section("Small Number Grid: the longest lines and damaged saves");
  t.wipe();
  t.clock.now = at(13, 9);
  const big = R.writeState({ on: "hard", slots: { hard: R.levelPuzzle("hard", t.seeded("big")) }, solved: { easy: 123456, medium: 9999, hard: 9999, daily: 9999 } }, 0);
  big.slots.hard.ms = 1e15;
  big.slots.hard.started = true;
  t.store[KEY] = JSON.stringify(big);
  g = t.open(G);
  g.tap("c");
  t.check("the longest counts and the longest time still fit", g.rows().every((r) => r.length === 50) && /easy 9999 medium 9999 hard 9999$/.test(g.row(1)) && /^to fill \d\d /.test(g.row(1)) && /hard {3}time 999:59$/.test(g.row(0)) && g.peek().puzzle.ms === 86400000);
  g.tap("d");
  t.check("so does the daily line", /^SMALL NUMBER GRID +daily 2027-01-13 {3}time 0:00$/.test(g.row(0)) && /daily puzzles solved: 9999$/.test(g.row(1)));
  G.stop();
  const good = R.toSave(R.levelPuzzle("easy", t.seeded("good")), 0);
  const twoAnswers = Object.assign({}, good, { givens: "0".repeat(36) });
  const overGiven = Object.assign({}, good, { cells: good.givens });
  const damaged = [
    "{not json", "null", "\"text\"", "[1,2,3]", "12", "{}",
    JSON.stringify({ on: "nowhere", slots: 7, solved: "lots" }),
    JSON.stringify({ on: "easy", slots: { easy: twoAnswers }, solved: { easy: -4, medium: "x", hard: 1.5e99, daily: null } }),
    JSON.stringify({ on: "easy", slots: { easy: overGiven } }),
    JSON.stringify({ on: "easy", slots: { easy: Object.assign({}, good, { givens: good.givens.slice(1) }) } }),
    JSON.stringify({ on: "easy", slots: { easy: Object.assign({}, good, { givens: "7" + good.givens.slice(1) }) } }),
    JSON.stringify({ on: "hard", slots: { hard: good, easy: Object.assign({}, good, { mode: "hard" }) } }),
    JSON.stringify({ on: "daily", slots: { daily: Object.assign({}, good, { mode: "daily", day: 5 }) } }),
  ];
  let harmless = true;
  damaged.forEach((text) => {
    t.wipe();
    t.store[KEY] = text;
    const h = t.open(G), s = h.peek().state, q = h.peek().puzzle;
    if (!q || R.solve(q.givens).count !== 1 || q.cells.some(Boolean) || q.ms !== 0 || h.rows().some((r) => r.length !== 50)) harmless = false;
    if (R.MODES.some((m) => !Number.isInteger(s.solved[m]) || s.solved[m] < 0 || s.solved[m] > 9999)) harmless = false;
    playOut(h);
    if (!q.done) harmless = false;
    G.stop();
    try { JSON.parse(t.store[KEY]); } catch (e) { harmless = false; }
  });
  t.check("a damaged save does no harm: a sound puzzle opens and can be solved (" + damaged.length + " kinds of damage)", harmless);
  t.check("a saved puzzle comes back only if it is whole and has one answer",
    R.fromSave(good, "easy") !== null && R.fromSave(good, "hard") === null && R.fromSave(twoAnswers, "easy") === null && R.fromSave(overGiven, "easy") === null && R.fromSave(null, "easy") === null && R.fromSave(good, "silly") === null);
  t.check("counts from a save are made safe", JSON.stringify(R.tidyCounts({ easy: 3.7, medium: -1, hard: "9", daily: 1e9 })) === JSON.stringify({ easy: 3, medium: 0, hard: 9, daily: 9999 }) && R.tidyCounts(null).easy === 0);
};
