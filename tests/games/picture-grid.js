// The checks for Picture Grid.
module.exports = async function (t) {
  const { pictureGrid: G } = await t.load("arcade/games/picture-grid.js");
  const R = G.rules;
  const KEY = "pictureGridState_v1";
  const ROW_GRID = 9, ROW_POINT = 8, ROW_BUTTONS = 22;

  // A second way of counting answers, written here and sharing nothing with
  // the game's solver: list every way each row can be filled, then try them
  // row by row, dropping any choice that a column clue already rules out.
  const runsOf = (line) => { const out = []; let n = 0; line.forEach((v) => { if (v) n++; else if (n) { out.push(n); n = 0; } }); if (n) out.push(n); return out; };
  const rowWays = (clue, w) => {
    const out = [];
    const go = (at, k, cells) => {
      if (k === clue.length) { out.push(cells.concat(new Array(w - cells.length).fill(0))); return; }
      const need = clue.slice(k).reduce((a, b) => a + b, 0) + clue.length - k - 1;
      for (let s = at; s + need <= w; s++) {
        const next = cells.concat(new Array(s - cells.length).fill(0), new Array(clue[k]).fill(1));
        if (k < clue.length - 1) next.push(0);
        go(next.length, k + 1, next);
      }
    };
    go(0, 0, []);
    return out;
  };
  // Could a column that starts like "top" (the rows so far) still end up
  // matching its clue, with "left" rows still to come?
  const columnCanFinish = (top, clue, left) => {
    const r = runsOf(top), open = top.length && top[top.length - 1] === 1;
    const closed = open ? r.slice(0, -1) : r;
    for (let i = 0; i < closed.length; i++) if (closed[i] !== clue[i]) return false;
    if (closed.length > clue.length) return false;
    let k = closed.length, room = left;
    if (open) {
      const cur = r[r.length - 1];
      if (k >= clue.length || cur > clue[k]) return false;
      room -= clue[k] - cur;
      if (room < 0) return false;
      k++;
      if (k < clue.length) room -= 1;        // the gap after this run
    }
    const need = clue.slice(k).reduce((a, b) => a + b, 0) + Math.max(0, clue.length - k - 1);
    return room >= need;
  };
  const bruteCount = (clues, w, h) => {
    const ways = clues.slice(0, h).map((c) => rowWays(c, w));
    const cols = clues.slice(h);
    let count = 0;
    const picked = [];
    const go = (r) => {
      if (count >= 2) return;
      if (r === h) { count++; return; }
      for (const row of ways[r]) {
        picked.push(row);
        let ok = true;
        for (let c = 0; c < w && ok; c++) ok = columnCanFinish(picked.map((p) => p[c]), cols[c], h - r - 1);
        if (ok) go(r + 1);
        picked.pop();
        if (count >= 2) return;
      }
    };
    go(0);
    return count;
  };

  // The test player. It knows only the solver's answer and the game's keys:
  // it walks the cursor with the arrows and presses Space on every cell
  // that should be filled. "leave" holds back that many cells at the end.
  const walkTo = (g, cell) => {
    const w = g.peek().board.w;
    let guard = 0;
    while (g.peek().view.cell !== cell && guard++ < 60) {
      const at = g.peek().view.cell;
      if (Math.floor(at / w) < Math.floor(cell / w)) g.tap("down");
      else if (Math.floor(at / w) > Math.floor(cell / w)) g.tap("up");
      else if (at % w < cell % w) g.tap("right");
      else g.tap("left");
    }
  };
  const playOut = (g, leave = 0) => {
    const b = g.peek().board, answer = R.solve(b.clues, b.w, b.h).answer;
    const todo = [];
    for (let i = 0; i < answer.length; i++) if ((answer[i] === 1) !== (b.marks[i] === "#")) todo.push(i);
    let keys = 0;
    todo.slice(0, todo.length - leave).forEach((i) => { walkTo(g, i); g.tap("space"); keys++; });
    return keys;
  };
  const writes = (g) => g.root.children[0].children.reduce((sum, line) => sum + line.writes, 0);

  // ------------------------------------------------------------ the rules
  t.section("Picture Grid: the pictures");
  const names = R.PICS.map((p) => p.name);
  t.check("there are at least 24 pictures, each with its own plain name", R.PICS.length >= 24 && new Set(names).size === names.length && names.every((n) => /^[a-z]+( [a-z]+)*$/.test(n) && n.length <= 12), R.PICS.length + "");
  const tens = R.PICS.filter((p) => p.w === 10).length, fifteens = R.PICS.filter((p) => p.w === 15).length;
  t.check("every picture is 10 rows tall and 10 or 15 wide, with some of each (" + tens + " and " + fifteens + ")",
    R.PICTURES.every((p) => p.rows.length === 10 && p.rows.every((r) => r.length === p.rows[0].length && /^[#.]+$/.test(r))) && tens + fifteens === R.PICS.length && fifteens >= 5 && tens >= 10);
  t.check("no picture is blank, nearly blank or nearly full", R.PICS.every((p) => { const f = p.cells.filter(Boolean).length; return f >= 15 && f <= p.cells.length - 15; }));
  t.check("no two pictures are the same", new Set(R.PICTURES.map((p) => p.rows.join("/"))).size === R.PICTURES.length);

  t.section("Picture Grid: one line at a time");
  t.check("runs of filled squares are read in order", R.runs([0, 1, 1, 1, 0, 1, 0]).join() === "3,1" && R.runs([0, 0]).length === 0 && R.runs([1, 1]).join() === "2");
  const mid = R.lineOptions([3], [-1, -1, -1, -1, -1]);
  t.check("a run of 3 in 5 empty cells must cover the middle cell, and nothing else is sure",
    mid.fill.join() === "true,true,true,true,true" && mid.empty.join() === "true,true,false,true,true");
  const full = R.lineOptions([2, 2], [-1, -1, -1, -1, -1]);
  t.check("runs of 2 and 2 in 5 cells leave only one way", full.fill.join() === "true,true,false,true,true" && full.empty.join() === "false,false,true,false,false");
  t.check("a line that cannot hold its runs gives no way at all", R.lineOptions([3], [-1, 0, -1, 0, -1]) === null && R.lineOptions([], [-1, 1]) === null && R.lineOptions([4], [-1, -1, -1]) === null);
  const pushed = R.lineOptions([2], [-1, -1, -1, 1, -1]);
  t.check("a filled cell that is known pulls the run to it", pushed.empty[0] && pushed.empty[1] && !pushed.fill[0] && !pushed.fill[1] && pushed.fill[4]);

  t.section("Picture Grid: the solver and every picture");
  const timesMs = [];
  let unique = true, lineOnly = true, same = true, guessFree = true;
  R.PICS.forEach((p) => {
    const before = process.hrtime.bigint();
    const s = R.solve(p.clues, p.w, p.h);
    timesMs.push(Number(process.hrtime.bigint() - before) / 1e6);
    if (s.count !== 1) unique = false;
    if (!s.lineOnly) lineOnly = false;
    if (s.guesses !== 0) guessFree = false;
    if (!s.answer || s.answer.join("") !== p.cells.join("")) same = false;
  });
  t.check("every picture has exactly one answer, by the solver (" + R.PICS.length + " pictures)", unique);
  t.check("every picture is worked out one line at a time, with no guess at all", lineOnly && guessFree);
  t.check("the answer the solver finds is the picture as drawn", same);
  let bruteOne = true;
  R.PICS.forEach((p) => { if (bruteCount(p.clues, p.w, p.h) !== 1) bruteOne = false; });
  t.check("every picture has exactly one answer, by the second count written in these checks", bruteOne);
  const avg = timesMs.reduce((a, b) => a + b, 0) / timesMs.length, worst = Math.max.apply(null, timesMs);
  t.check("proving one picture: average " + avg.toFixed(2) + " ms, worst " + worst.toFixed(2) + " ms (must be under a second)", worst < 1000);
  // A 2 by 2 grid with one square in each row and column: two answers.
  const two = R.solve([[1], [1], [1], [1]], 2, 2);
  t.check("clues with two answers are found to have two, and need a guess", two.count === 2 && !two.lineOnly && bruteCount([[1], [1], [1], [1]], 2, 2) === 2);
  t.check("clues with no answer are found to have none", R.solve([[2], [2], [1], [1]], 2, 2).count === 0 && R.solve([[1], [1], [2], [2]], 2, 2).count === 0);
  t.check("damaged clues give no answer and do no harm", R.solve(null, 10, 10).count === 0 && R.solve([[1]], 10, 10).count === 0 && R.solve([[11]].concat(new Array(19).fill([])), 10, 10).count === 0 && R.solve([], 0, 0).count === 0);
  t.check("every column clue is one digit and at most 5 numbers deep; every row clue fits in 9 characters",
    R.PICS.every((p) => p.clues.slice(p.h).every((c) => c.length <= 5 && c.every((n) => n <= 9)) && p.clues.slice(0, p.h).every((c) => (c.join(" ") || "0").length <= 9)));

  t.section("Picture Grid: moves");
  const b = R.newBoard(0);
  t.check("a new board has no marks and is not solved", b.marks.every((m) => m === ".") && !b.done && !b.started && b.ms === 0);
  t.check("fill fills a cell and fill again empties it", R.mark(b, 3, "fill") && b.marks[3] === "#" && b.started && R.mark(b, 3, "fill") && b.marks[3] === ".");
  t.check("cross marks a cell empty and cross again takes it off; fill on a cross fills it",
    R.mark(b, 4, "cross") && b.marks[4] === "x" && R.mark(b, 4, "cross") && b.marks[4] === "." && R.mark(b, 4, "cross") && R.mark(b, 4, "fill") && b.marks[4] === "#");
  t.check("a cell off the board or an unknown move is refused", !R.mark(b, -1, "fill") && !R.mark(b, 100, "fill") && !R.mark(b, 1.5, "fill") && !R.mark(b, 2, "paint"));
  R.mark(b, 4, "fill");
  const pic = R.PICS[0];
  pic.cells.forEach((v, i) => { if (v) R.mark(b, i, "fill"); });
  t.check("filling every square of the picture solves it, and crosses do not matter", b.done && R.isSolved(b));
  t.check("once solved, nothing changes", !R.mark(b, 0, "fill") && !R.mark(b, 0, "cross") && b.done);
  t.check("a line matches its clue only when its runs are right", R.lineMatches(R.newBoard(0), 9) === true && R.lineMatches(R.newBoard(0), 0) === false);
  const picked = new Set();
  for (let i = 0; i < 40; i++) picked.add(R.makePuzzle(t.seeded("pick" + i), names.slice(1)).name);
  t.check("a random maker chooses a picture not yet finished", picked.size === 1 && picked.has(names[0]) && R.makePuzzle(t.seeded("all"), names).w > 0 && R.makePuzzle(t.seeded("x"), null).w > 0);
  t.check("the clock: time banked plus time since it was started", R.elapsed({ ms: 5000, since: null }, 99999) === 5000 && R.elapsed({ ms: 5000, since: 1000 }, 4000) === 8000);
  t.check("time is written as minutes and seconds and never grows past 999:59", R.timeText(0) === "0:00" && R.timeText(61999) === "1:01" && R.timeText(1e12) === "999:59");

  // ------------------------------------------------------------- the game
  t.section("Picture Grid: the screen and the keys");
  t.wipe();
  t.clock.now = new Date(2027, 0, 10, 9, 0, 0).getTime();
  let g = t.open(G);
  let B = g.peek().board;
  t.check("it is 23 rows of 50", G.rows === 23 && g.rows().length === 23 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name, which picture and the clock", /^PICTURE GRID +1 of \d+ {3}time 0:00$/.test(g.row(0)), g.row(0));
  t.check("it opens on the first picture with a hint", B.index === 0 && /^10 by 10 +finished 0 of \d+$/.test(g.row(1)) && g.find("space fills, x marks empty, clues dim when right") !== null);
  const gridLeft = g.row(ROW_GRID).indexOf(">") + 1;
  t.check("the cursor is in the top left: > beside its row, v over its column, [] on the cell",
    g.row(ROW_GRID).slice(gridLeft, gridLeft + 2) === "[]" && g.row(ROW_POINT)[gridLeft] === "v" && g.look(gridLeft, ROW_GRID) === "#ffd84d");
  // Column clues sit over the first character of their column.
  const colClue = (c) => { for (let r = 7; r >= 3; r--) if (g.row(r)[gridLeft + 2 * c] === " ") return r; return 2; };
  t.check("each column clue is stacked over its own column, bottom number just over the grid",
    B.clues.slice(B.h).every((clue, c) => String(clue.length ? clue[clue.length - 1] : 0) === g.row(7)[gridLeft + 2 * c] && 7 - colClue(c) === Math.max(1, clue.length)));
  t.check("each row clue sits just left of its row", B.clues.slice(0, B.h).every((clue, r) => g.row(ROW_GRID + r).slice(0, gridLeft - 1).trimEnd().endsWith(clue.length ? clue.join(" ") : "0")));
  g.tap("left"); g.tap("up");
  const corner = g.peek().view.cell;
  for (let i = 0; i < 15; i++) { g.tap("right"); g.tap("down"); }
  t.check("the arrows move the cursor and stop at the edges", corner === 0 && g.peek().view.cell === 99 && g.row(ROW_GRID + 9).slice(gridLeft + 18, gridLeft + 20) === "[]" && g.row(ROW_GRID).slice(gridLeft, gridLeft + 2) === "· ");
  g.tap("up"); g.tap("left");
  const c88 = g.peek().view.cell;
  g.tap("space");
  t.check("Space fills the cell (a lighter block under the cursor, a solid one elsewhere)", c88 === 88 && B.marks[88] === "#" && g.row(ROW_GRID + 8).slice(gridLeft + 16, gridLeft + 18) === "▓▓");
  g.tap("left");
  t.check("and the filled cell shows as a solid block once the cursor moves on", g.row(ROW_GRID + 8).slice(gridLeft + 16, gridLeft + 18) === "██" && g.peek().view.cell === 87);
  g.tap("x");
  t.check("X marks the cell surely empty: [x under the cursor, a faint x elsewhere", B.marks[87] === "x" && g.row(ROW_GRID + 8).slice(gridLeft + 14, gridLeft + 16) === "[x");
  g.tap("right");
  t.check("a crossed cell away from the cursor is a faint x", g.row(ROW_GRID + 8).slice(gridLeft + 14, gridLeft + 16) === "x " && g.look(gridLeft + 14, ROW_GRID + 8) === true);
  g.tap("space"); g.tap("left"); g.tap("x");
  t.check("Space and X again take the marks off", B.marks.every((m) => m === "."));
  g.tap("z"); g.tap("7"); g.tap("enter"); g.tap("a");
  t.check("other letters, digits and Enter do nothing to an unsolved picture", B.marks.every((m) => m === ".") && g.peek().board === B);
  // The clue of the last row (empty in the mug) is faint from the start;
  // the first row's is bright until it is right.
  const firstBright = g.look(gridLeft - 2, ROW_GRID) === false;
  const mugRow0 = B.clues[0];
  walkTo(g, 3); g.tap("space"); walkTo(g, 6); g.tap("space");
  t.check("a row clue is bright until its row matches, then faint (" + mugRow0.join(" ") + ")", firstBright && g.look(gridLeft - 2, ROW_GRID) === true && g.look(gridLeft - 2, ROW_GRID + 9) === true);
  const colBright = g.look(gridLeft + 6, 7);
  t.check("a column clue goes faint when its column matches, not before", colBright === false && R.lineMatches(B, 10 + 3) === false);
  walkTo(g, 3); g.tap("space"); walkTo(g, 6); g.tap("space");
  g.click(gridLeft + 2 * 5 + 1, ROW_GRID + 2);
  t.check("a click on a cell (either of its two characters) moves the cursor there and fills it", g.peek().view.cell === 25 && B.marks[25] === "#");
  g.click(gridLeft + 2 * 5, ROW_GRID + 2);
  t.check("a second click empties it", B.marks[25] === ".");

  t.section("Picture Grid: the clock, pausing and closing");
  g.click(gridLeft, ROW_GRID + 3);
  g.go(3000);
  t.check("the clock runs from the first mark", /time 0:0[3-9]$/.test(g.row(0)), g.row(0));
  const before = writes(g);
  const secondWas = g.row(0);
  while (g.row(0) === secondWas) g.go(30);
  const afterChange = writes(g);
  g.go(900);
  t.check("the screen is drawn only when the second changes", afterChange === before + 1 && writes(g) === afterChange, before + " " + afterChange + " " + writes(g));
  const msWas = R.elapsed(B, t.clock.now), marksWas = B.marks.join("");
  G.pause();
  t.check("pause says so and stops the clock", g.find("paused until you are back on the desktop") !== null && g.peek().timer === null && B.since === null && B.ms === msWas);
  t.clock.now += 3 * 60 * 60 * 1000;
  g.tap("space"); g.tap("right"); g.tap("n"); g.click(gridLeft + 8, ROW_GRID + 5);
  g.peek().tick();
  t.check("keys and clicks do nothing while paused", B.marks.join("") === marksWas && g.peek().view.cell === 30 && g.peek().board === B);
  G.resume();
  t.check("three hours away cost no time and no marks", R.elapsed(B, t.clock.now) === msWas && B.marks.join("") === marksWas && g.find("paused") === null);
  g.go(1500);
  G.pause();
  G.stop();
  t.check("stop leaves nothing running", g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0);
  const savedWas = t.store[KEY];
  G.key("space"); G.key("left"); G.pause(); G.resume();
  t.check("a stopped game ignores keys, pause and resume", t.store[KEY] === savedWas && g.peek().timer === null);
  t.clock.now += 5 * 60 * 60 * 1000;
  g = t.open(G);
  B = g.peek().board;
  t.check("closing and reopening keeps the marks and the time", B.marks.join("") === marksWas && B.ms === msWas + 1500 && B.index === 0);
  g.go(600);
  G.stop();                                // closed with no pause first
  t.clock.now += 60 * 60 * 1000;
  g = t.open(G);
  B = g.peek().board;
  t.check("closing with no pause first keeps them too, and time closed is not counted", B.marks.join("") === marksWas && B.ms === msWas + 2100, B.ms + " " + (msWas + 2100));

  t.section("Picture Grid: the test player");
  const keysUsed = playOut(g, 1);
  t.check("one square short, the picture is not solved yet", !B.done && g.find("solved in") === null);
  playOut(g);
  t.check("a player pressing Space on the solver's answer solves it, and the game names it (" + (keysUsed + 1) + " squares)",
    B.done && g.find("a mug, solved in " + R.timeText(B.ms) + ". enter for more") !== null && /^10 by 10 {3}mug +finished 1 of \d+$/.test(g.row(1)) && g.peek().state.done.join() === "mug");
  t.check("solved, only the picture is left: no dots, crosses, cursor or pointers", g.rows().slice(ROW_GRID, ROW_GRID + 10).every((r) => !/[·x\[\]>▓]/.test(r)) && g.row(ROW_POINT).trim() === "");
  const doneMs = B.ms;
  g.go(5000); g.tap("space");
  t.check("its clock has stopped", B.ms === doneMs && B.since === null);
  t.check("Enter (or Space) then goes on to the next picture not finished", g.peek().board.index === 1 && !g.peek().board.done);
  let allSolved = true, longest = 0;
  for (let k = 1; k < R.PICS.length; k++) {
    const want = g.peek().board.index;
    playOut(g);
    const done = g.peek().board;
    if (!done.done || done.index !== want || g.find(done.name + ", solved in") === null) allSolved = false;
    g.rows().forEach((r) => { longest = Math.max(longest, r.length); });
    g.tap("enter");
  }
  t.check("the test player solves every picture through the keys, and every row still fits", allSolved && longest === 50 && g.peek().state.done.length === R.PICS.length && new RegExp("finished " + R.PICS.length + " of " + R.PICS.length + "$").test(g.row(1)));
  g.tap("f");
  t.check("with every picture finished, F says so", g.find("every picture is finished") !== null);

  t.section("Picture Grid: buttons and the other keys");
  g.tap("n");
  const n1 = g.peek().board.index;
  g.tap("p"); g.tap("p");
  const p2 = g.peek().board.index;
  t.check("N and P step through the pictures and wrap round", p2 === (n1 - 2 + R.PICS.length) % R.PICS.length);
  g.click(g.row(ROW_BUTTONS).indexOf("next") + 1, ROW_BUTTONS);
  g.click(g.row(ROW_BUTTONS).indexOf("prev") + 3, ROW_BUTTONS);
  t.check("the next and prev buttons do the same", g.peek().board.index === p2);
  t.check("the buttons are plain lowercase words on one row", ["prev", "next", "clear", "first"].every((w) => g.row(ROW_BUTTONS).indexOf(w) >= 0) && g.row(ROW_BUTTONS).trim().split(/ +/).length === 4);
  const solvedOne = g.peek().board;
  g.tap("c");
  const askedClear = g.find("press clear again to rub out every mark") !== null && g.peek().board === solvedOne;
  g.tap("right");
  g.tap("c");
  const stillThere = g.peek().board === solvedOne;
  g.click(g.row(ROW_BUTTONS).indexOf("clear"), ROW_BUTTONS);
  g.click(g.row(ROW_BUTTONS).indexOf("clear") + 4, ROW_BUTTONS);
  const cleared = g.peek().board;
  t.check("clear asks twice, then rubs out every mark so a picture can be done again", askedClear && stillThere && cleared !== solvedOne && cleared.marks.every((m) => m === ".") && !cleared.done && g.peek().state.done.length === R.PICS.length);
  g.click(g.row(ROW_BUTTONS).indexOf("first"), ROW_BUTTONS);
  t.check("first goes to a picture not finished: here the only one is the one just cleared", g.peek().board === cleared);

  t.section("Picture Grid: saving");
  walkTo(g, 0); g.tap("space");
  g.tap("n");
  walkTo(g, 2); g.tap("x");
  const refused = g.peek().board.done && g.peek().board.marks[2] !== "x";
  g.tap("c"); g.tap("c");
  walkTo(g, 2); g.tap("x");
  t.check("a solved picture takes no marks until it is cleared", refused && g.peek().board.marks[2] === "x");
  const at = g.peek().board.index;
  G.stop();
  const saved = JSON.parse(t.store[KEY]);
  t.check("the save holds the picture on screen, the marks of each picture begun, and the list finished",
    saved.at === names[at] && saved.done.length === R.PICS.length && saved.boards[names[at]].marks[2] === "x" && saved.boards[cleared.name].marks[0] === "#");
  g = t.open(G);
  t.check("reopened, the same picture and marks are back", g.peek().board.index === at && g.peek().board.marks[2] === "x" && g.peek().state.boards[cleared.name].marks[0] === "#");
  G.stop();

  t.section("Picture Grid: the longest lines and damaged saves");
  t.wipe();
  const wide = R.PICS.findIndex((p) => p.w === 15);
  const lastName = names.filter((n) => /^[aeiou]/.test(n)).sort((a, b2) => b2.length - a.length)[0] || names[0];
  const bigState = { at: lastName, boards: {}, done: names.slice() };
  bigState.boards[lastName] = { marks: R.PICS[names.indexOf(lastName)].cells.map((v) => (v ? "#" : ".")).join(""), ms: 1e15 };
  t.store[KEY] = JSON.stringify(bigState);
  g = t.open(G);
  t.check("the longest name with the longest time still fits (" + lastName + ")", g.rows().every((r) => r.length === 50) && g.find("an " + lastName + ", solved in 999:59. enter for more") !== null && g.peek().board.ms === 86400000);
  let fits = true;
  for (let k = 0; k < R.PICS.length; k++) {
    if (g.peek().board.index === wide && !g.peek().board.done) {
      // the cursor on the last cell of the widest picture
      for (let i = 0; i < 20; i++) { g.tap("right"); g.tap("down"); }
    }
    if (g.rows().some((r) => r.length !== 50)) fits = false;
    g.tap("n");
  }
  t.check("every picture, the widest included, fits the 50 columns", fits);
  G.stop();
  const damaged = [
    "{not json", "null", "\"text\"", "[1,2,3]", "12", "{}",
    JSON.stringify({ at: "nowhere", boards: 7, done: "lots" }),
    JSON.stringify({ at: "mug", boards: { mug: { marks: "#" }, tree: { marks: "?".repeat(100) } }, done: ["mug", "mug", "spaceship", 4] }),
    JSON.stringify({ at: 3, boards: { mug: { marks: ".".repeat(100), ms: "NaN" } }, done: null }),
    JSON.stringify({ at: "mug", boards: { mug: { marks: ".".repeat(100), ms: -50 }, __proto__: { marks: "x" } } }),
  ];
  let harmless = true;
  damaged.forEach((text) => {
    t.wipe();
    t.store[KEY] = text;
    const h = t.open(G), q = h.peek().board;
    if (!q || q.ms !== 0 || q.marks.some((m) => m !== ".") || h.rows().some((r) => r.length !== 50 || /NaN|undefined|null|object/.test(r))) harmless = false;
    if (h.peek().state.done.some((n) => names.indexOf(n) < 0) || new Set(h.peek().state.done).size !== h.peek().state.done.length) harmless = false;
    playOut(h);
    if (!q.done) harmless = false;
    G.stop();
    try { JSON.parse(t.store[KEY]); } catch (e) { harmless = false; }
  });
  t.check("a damaged save does no harm: a clean picture opens and can be solved (" + damaged.length + " kinds of damage)", harmless);
  t.check("a saved board comes back only if it is whole", R.fromSave("mug", { marks: ".".repeat(100) }) !== null && R.fromSave("mug", { marks: ".".repeat(99) }) === null && R.fromSave("spaceship", { marks: ".".repeat(100) }) === null && R.fromSave("mug", null) === null);
};
