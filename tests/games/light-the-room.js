// The checks for Light the Room.
module.exports = async function (t) {
  const { lightTheRoom: G } = await t.load("arcade/games/light-the-room.js");
  const R = G.rules;
  const KEY = "lightTheRoomState_v1";
  const F = R.FLOOR, W = R.WALL;
  const at = (dayOfMonth, hour, minute = 0) => new Date(2027, 0, dayOfMonth, hour, minute, 0).getTime();
  const stamp = (dayOfMonth) => "2027-01-" + String(dayOfMonth).padStart(2, "0");
  const ms = () => Number(process.hrtime.bigint()) / 1e6;      // the real time, not the pretend clock
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

  // A room written as a picture, for the checks only:
  //   . floor   # wall   0 to 4 a numbered wall   L a lamp on the floor
  const drawn = (lines) => {
    const w = lines[0].length, h = lines.length, cells = [], lamps = [];
    lines.join("").split("").forEach((ch) => {
      cells.push(ch === "." || ch === "L" ? F : ch === "#" ? W : Number(ch));
      lamps.push(ch === "L" ? 1 : 0);
    });
    return { w, h, cells, lamps };
  };

  // Written here and sharing nothing with the game: which cells a set of
  // lamps lights, by walking out from each lamp until a wall.
  const shine = (w, h, cells, lamps) => {
    const lit = new Array(w * h).fill(false);
    let clash = false;
    for (let i = 0; i < w * h; i++) {
      if (!lamps[i]) continue;
      lit[i] = true;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        let x = (i % w) + dx, y = Math.floor(i / w) + dy;
        while (x >= 0 && y >= 0 && x < w && y < h && cells[y * w + x] === F) {
          lit[y * w + x] = true;
          if (lamps[y * w + x]) clash = true;
          x += dx; y += dy;
        }
      });
    }
    return { lit, clash };
  };
  const around = (w, h, i) => {
    const x = i % w, y = Math.floor(i / w), out = [];
    if (y > 0) out.push(i - w);
    if (y < h - 1) out.push(i + w);
    if (x > 0) out.push(i - 1);
    if (x < w - 1) out.push(i + 1);
    return out;
  };
  // Is this a finished room, checked here?
  const finished = (w, h, cells, lamps) => {
    if (lamps.some((v, i) => v && cells[i] !== F)) return false;
    const { lit, clash } = shine(w, h, cells, lamps);
    if (clash || cells.some((c, i) => c === F && !lit[i])) return false;
    return cells.every((c, i) => c < 0 || around(w, h, i).filter((j) => lamps[j]).length === c);
  };
  // A second way of counting answers, written here: decide the floor cells
  // one by one along each row, lamp or not. A lamp may only go where no
  // earlier lamp shines; a numbered wall is checked as soon as the cells
  // round it are decided; and a cell is checked to be lit as soon as every
  // cell that could light it is decided.
  const bruteCount = (w, h, cells) => {
    const n = w * h, lamps = new Array(n).fill(0);
    const floor = []; for (let i = 0; i < n; i++) if (cells[i] === F) floor.push(i);
    // The cells in line with each cell (its own row and column runs).
    const sight = [];
    for (let i = 0; i < n; i++) {
      const list = [i];
      if (cells[i] === F) [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        let x = (i % w) + dx, y = Math.floor(i / w) + dy;
        while (x >= 0 && y >= 0 && x < w && y < h && cells[y * w + x] === F) { list.push(y * w + x); x += dx; y += dy; }
      });
      sight.push(list);
    }
    const order = new Array(n).fill(-1);
    floor.forEach((c, k) => { order[c] = k; });
    // After deciding the k-th floor cell, these cells and walls can be judged.
    const litDue = floor.map(() => []), wallDue = floor.map(() => []);
    floor.forEach((c) => litDue[Math.max(...sight[c].map((j) => order[j]))].push(c));
    for (let i = 0; i < n; i++) {
      if (cells[i] < 0) continue;
      const next = around(w, h, i).filter((j) => cells[j] === F);
      if (!next.length) { if (cells[i] !== 0) return 0; continue; }
      wallDue[Math.max(...next.map((j) => order[j]))].push(i);
    }
    let count = 0;
    const go = (k) => {
      if (count >= 2) return;
      if (k === floor.length) { count++; return; }
      const c = floor[k];
      for (const v of [0, 1]) {
        if (v && sight[c].some((j) => j !== c && lamps[j])) continue;
        lamps[c] = v;
        let ok = true;
        for (const j of wallDue[k]) if (around(w, h, j).filter((x) => lamps[x]).length !== cells[j]) ok = false;
        for (const j of around(w, h, c)) if (cells[j] >= 0 && around(w, h, j).filter((x) => lamps[x]).length > cells[j]) ok = false;
        for (const j of litDue[k]) if (!sight[j].some((x) => lamps[x])) ok = false;
        if (ok) go(k + 1);
        lamps[c] = 0;
      }
    };
    go(0);
    return count;
  };

  // Where things are on screen.
  const spot = (p, i) => {
    const left = Math.floor((50 - p.w * 2) / 2), top = 4 + Math.floor((9 - p.h) / 2);
    return { col: left + (i % p.w) * 2, row: top + Math.floor(i / p.w) };
  };
  const cellText = (g, p, i) => { const s = spot(p, i); return g.row(s.row).substr(s.col, 2); };
  // The test player. It knows only the answer and the game's keys: it
  // walks the cursor with the arrows and presses Space where a lamp goes.
  const walkTo = (g, cell) => {
    let guard = 0;
    const p = g.peek().puzzle;
    while (g.peek().view.at !== cell && guard++ < 60) {
      const now = g.peek().view.at;
      if (Math.floor(now / p.w) < Math.floor(cell / p.w)) g.tap("down");
      else if (Math.floor(now / p.w) > Math.floor(cell / p.w)) g.tap("up");
      else if (now % p.w < cell % p.w) g.tap("right");
      else g.tap("left");
    }
  };
  const playOut = (g, leave = 0) => {
    const p = g.peek().puzzle, answer = R.solve(p.w, p.h, p.cells).answer;
    const todo = [];
    for (let i = 0; i < p.w * p.h; i++) if ((p.marks[i] === R.LAMP) !== !!answer[i]) todo.push(i);
    todo.slice(0, todo.length - leave).forEach((i) => { walkTo(g, i); g.tap(answer[i] ? "space" : (p.marks[i] === R.LAMP ? "space" : "x")); });
    return todo.length - leave;
  };
  const writes = (g) => g.root.children[0].children.reduce((sum, line) => sum + line.writes, 0);

  // ------------------------------------------------------------ the rules
  t.section("Light the Room: light and lamps");
  const room = drawn([
    ".L..#.",
    "..#...",
    ".1....",
    "......",
  ]);
  const lr = R.linesOf(room.w, room.h, room.cells);
  t.check("the room is cut into lines of floor between walls", lr.lines.every((l) => l.length > 0) && lr.across[0] === lr.across[3] && lr.across[3] !== lr.across[5] && lr.down[2] !== lr.down[14] && lr.across[4] === -1);
  let v = R.lookAt(room.w, room.h, room.cells, room.lamps);
  const mine = shine(room.w, room.h, room.cells, room.lamps).lit;
  t.check("a lamp lights its own cell and the floor in line with it, up to a wall", v.lit[1] && v.lit[0] && v.lit[3] && !v.lit[5] && v.lit[7] && !v.lit[19] && v.lit.every((x, i) => x === mine[i]));
  t.check("light does not pass through a wall", !v.lit[5] && !v.lit[13]);
  t.check("the unlit floor is counted, and a numbered wall counts the lamps beside it", v.unlit === mine.filter((x, i) => !x && room.cells[i] === F).length && v.count[13] === 0 && v.short.join() === "13" && !v.solved);
  const pair = drawn(["L.L#L"]);
  v = R.lookAt(pair.w, pair.h, pair.cells, pair.lamps);
  t.check("two lamps in one line see each other; a wall between stops that", v.seen.join() === "0,2" && !v.solved);
  // The 1 needs the lamp above it, and that lamp lights the other cell.
  const solvedRoom = drawn([".L", "#1"]);
  v = R.lookAt(2, 2, solvedRoom.cells, solvedRoom.lamps);
  t.check("all lit, no lamps seeing each other and every number met: finished", v.solved && finished(2, 2, solvedRoom.cells, solvedRoom.lamps));
  const tooMany = drawn(["L1L"]);
  v = R.lookAt(3, 1, tooMany.cells, tooMany.lamps);
  t.check("a number with too many lamps beside it is over, and not finished", v.over.join() === "1" && !v.solved && v.unlit === 0);
  t.check("a lamp on a wall never counts as finished", !R.lookAt(1, 1, [W], [1]).solved);

  t.section("Light the Room: the solver");
  let s = R.solve(2, 2, solvedRoom.cells);
  t.check("a small room with one answer: found, and it is the answer", s.count === 1 && s.answer.join() === solvedRoom.lamps.join() && bruteCount(2, 2, solvedRoom.cells) === 1);
  t.check("two floor cells side by side: two answers", R.solve(2, 1, [F, F]).count === 2 && bruteCount(2, 1, [F, F]) === 2);
  t.check("a floor cell walled in by a 0 cannot be lit: no answer", R.solve(2, 1, [0, F]).count === 0 && R.solve(2, 1, [0, F]).answer === null && bruteCount(2, 1, [0, F]) === 0);
  t.check("rubbish in gives no answer and does no harm", R.solve(3, 3, null).count === 0 && R.solve(3, 3, [F]).count === 0 && R.solve(1, 1, [7]).count === 0 && R.solve(1, 1, ["x"]).count === 0);
  // Random rooms with every wall numbered: the two counts must agree.
  let agree = true, ones = 0, twos = 0;
  const rr = t.seeded("agree");
  for (let i = 0; i < 150; i++) {
    const w = 5 + rr.int(3), h = 5 + rr.int(2);
    const cells = R.scatterWalls(w, h, 0.25, rr), lamps = R.placeLamps(w, h, cells, rr);
    cells.forEach((c, k) => { if (c === W && rr.next() < 0.6) cells[k] = around(w, h, k).filter((j) => lamps[j]).length; });
    const a = R.solve(w, h, cells).count, b = bruteCount(w, h, cells);
    if (a !== b) agree = false;
    if (a === 1) ones++; if (a === 2) twos++;
  }
  t.check("150 random rooms: the solver and the count written here agree (" + ones + " with one answer, " + twos + " with more)", agree && ones > 10 && twos > 10);

  t.section("Light the Room: making rooms");
  const made = {}, times = {};
  R.KINDS.forEach((kind) => {
    made[kind] = []; times[kind] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = ms();
      made[kind].push(R.makePuzzle(kind, t.seeded("light " + kind + ":" + i)));
      times[kind].push(ms() - t0);
    }
  });
  R.KINDS.forEach((kind) => {
    const { w, h } = R.SIZES[kind];
    let one = true, second = true, right = true, logic = true;
    const t0 = ms();
    made[kind].forEach((m) => {
      const a = R.solve(m.w, m.h, m.cells);
      if (a.count !== 1 || a.answer.join() !== m.answer.join()) one = false;
      if (a.tries !== 0) logic = false;
      if (bruteCount(m.w, m.h, m.cells) !== 1) second = false;
      if (m.w !== w || m.h !== h || m.fallback || !finished(m.w, m.h, m.cells, m.answer) || !m.cells.some((c) => c >= 0)) right = false;
    });
    const avg = mean(times[kind]), worst = Math.max(...times[kind]);
    t.check("100 " + kind + " rooms (" + w + " by " + h + ") each have exactly one answer, by the solver", one);
    t.check("and by the second count written in these checks (" + (ms() - t0).toFixed(0) + " ms for all 100)", second);
    t.check("the answer, checked here, lights the room with every number met", right);
    t.check("each can be solved by plain reasoning, with no guessing", logic);
    t.check("making one " + kind + " room: average " + avg.toFixed(2) + " ms, worst " + worst.toFixed(2) + " ms (must be under a second)", worst < 1000);
  });
  const share = mean(made.medium.map((m) => m.cells.filter((c) => c !== F).length / 81));
  t.check("between a sixth and a third of a room is wall (" + (share * 100).toFixed(0) + "%)", share > 0.16 && share < 0.34);
  t.check("the same seed gives the same room, another seed another",
    JSON.stringify(R.makePuzzle("large", t.seeded("light large:0"))) === JSON.stringify(made.large[0]) && made.large[0].cells.join() !== made.large[1].cells.join());
  t.check("a size that does not exist gives a small room, not an error", R.makePuzzle("silly", t.seeded("x")).w === 7);
  let plainFine = true;
  R.KINDS.forEach((kind) => { const p = R.plainPuzzle(kind, t.seeded("plain")); if (R.solve(p.w, p.h, p.cells).count !== 1 || !finished(p.w, p.h, p.cells, p.answer)) plainFine = false; });
  t.check("the last-resort room has exactly one answer at every size", plainFine);
  const d1 = R.dailyPuzzle(stamp(5)), d1again = R.dailyPuzzle(stamp(5)), d2 = R.dailyPuzzle(stamp(6));
  t.check("the daily room is 9 by 9, the same all day and different the next day",
    d1.w === 9 && d1.h === 9 && d1.cells.join() === d1again.cells.join() && d1.cells.join() !== d2.cells.join() && R.solve(9, 9, d2.cells).count === 1);

  t.section("Light the Room: moves and undo");
  const p = R.kindPuzzle("medium", t.seeded("moves"));
  const wallAt = p.cells.findIndex((c) => c !== F), floorAt = p.cells.indexOf(F);
  t.check("a new room is empty", R.movesOf(p) === 0 && !p.done && p.marks.every((m) => m === R.NONE));
  t.check("nothing goes on a wall, off the room, or that is not a lamp or a mark",
    !R.toggleLamp(p, wallAt) && !R.toggleMark(p, wallAt) && !R.setMark(p, -1, R.LAMP) && !R.setMark(p, 81, R.LAMP) && !R.setMark(p, floorAt, 7) && !R.setMark(p, 1.5, R.LAMP) && R.movesOf(p) === 0);
  t.check("space puts a lamp down and takes it away; x marks and unmarks",
    R.toggleLamp(p, floorAt) && p.marks[floorAt] === R.LAMP && R.toggleLamp(p, floorAt) && p.marks[floorAt] === R.NONE &&
    R.toggleMark(p, floorAt) && p.marks[floorAt] === R.MARK && R.toggleLamp(p, floorAt) && p.marks[floorAt] === R.LAMP && R.toggleMark(p, floorAt) && p.marks[floorAt] === R.MARK && R.movesOf(p) === 5);
  const ru = t.seeded("undo walk"), floors = p.cells.map((c, i) => (c === F ? i : -1)).filter((i) => i >= 0);
  const trail = [p.marks.join("")];
  for (let i = 0; i < 300; i++) {
    const c = ru.pick(floors);
    if ((ru.next() < 0.6 ? R.toggleLamp : R.toggleMark)(p, c)) trail.push(p.marks.join(""));
    if (p.done) break;
  }
  let undoExact = true;
  while (trail.length > 1) { trail.pop(); if (!R.undo(p) || p.marks.join("") !== trail[trail.length - 1]) undoExact = false; }
  t.check("undo restores each earlier position exactly (300 random moves taken back)", undoExact && R.movesOf(p) === 5);
  t.check("restart clears the room", R.restart(p) && p.marks.every((m) => m === R.NONE) && R.movesOf(p) === 0 && !R.undo(p));
  const ans = R.solve(p.w, p.h, p.cells).answer, lampCells = ans.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
  lampCells.slice(0, -1).forEach((i) => R.toggleLamp(p, i));
  t.check("one lamp short, the room is not finished", !p.done);
  R.toggleLamp(p, lampCells[lampCells.length - 1]);
  t.check("the last lamp finishes it", p.done && finished(p.w, p.h, p.cells, R.lampsOf(p)));
  t.check("a finished room cannot be changed, undone or cleared", !R.toggleLamp(p, floorAt) && !R.toggleMark(p, floors[3]) && !R.undo(p) && !R.restart(p) && p.done);

  // ------------------------------------------------------------- the game
  t.section("Light the Room: the screen and the keys");
  t.wipe();
  t.clock.now = at(10, 9);
  let g = t.open(G);
  let P = g.peek().puzzle;
  t.check("it is 19 rows of 50", G.rows === 19 && g.rows().length === 19 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name and the size", /^LIGHT THE ROOM +small {2}7 by 7$/.test(g.row(0)), g.row(0));
  const dark0 = P.cells.filter((c) => c === F).length;
  t.check("lamps, dark cells and moves are counted", g.row(1).startsWith("lamps 0  dark " + dark0 + "  moves 0") && g.row(1).endsWith("solved 0"), g.row(1));
  t.check("it opens on a small room and says what to do", P.mode === "small" && P.w === 7 && g.find("light every floor cell. no lamp may see another") !== null);
  let shownRight = true;
  for (let i = 0; i < 49; i++) {
    const c = P.cells[i], text = cellText(g, P, i), look = g.look(spot(P, i).col, spot(P, i).row);
    if (c === F ? text !== " ." || look !== true : c === W ? text !== "▓▓" : text !== "▓" + c) shownRight = false;
  }
  t.check("floor is a faint dot, a wall is ▓▓ and a numbered wall shows its number", shownRight);
  t.check("a thin frame goes round the room", g.row(spot(P, 0).row - 1).substr(spot(P, 0).col - 1, 16) === "┌" + "─".repeat(14) + "┐");
  const arrowsAt = (q) => {
    const s0 = spot(q, g.peek().view.at), left = Math.floor((50 - q.w * 2) / 2), top = 4 + Math.floor((9 - q.h) / 2);
    return g.row(s0.row)[left - 3] === "→" && g.row(s0.row)[left + q.w * 2 + 2] === "←" && g.row(top - 2).substr(s0.col, 2) === "↓↓" && g.row(top + q.h + 1).substr(s0.col, 2) === "↑↑";
  };
  t.check("the cursor starts on the first floor cell, shown by arrows on its row and column (shapes, not colour)", g.peek().view.at === P.cells.indexOf(F) && arrowsAt(P));
  for (let i = 0; i < 9; i++) { g.tap("left"); g.tap("up"); }
  const corner = g.peek().view.at;
  for (let i = 0; i < 9; i++) { g.tap("right"); g.tap("down"); }
  t.check("the arrows move the cursor and stop at the edges", corner === 0 && g.peek().view.at === 48 && arrowsAt(P));
  const answer = R.solve(7, 7, P.cells).answer;
  const linesP = R.linesOf(7, 7, P.cells).lines;
  // A lamp of the answer that has another floor cell in line with it.
  const lampA = answer.findIndex((x, i) => x && linesP.some((l) => l.indexOf(i) >= 0 && l.length > 1));
  walkTo(g, lampA);
  g.tap("space");
  const lit = shine(7, 7, P.cells, R.lampsOf(P)).lit;
  let litShown = true;
  for (let i = 0; i < 49; i++) {
    if (P.cells[i] !== F) continue;
    const text = cellText(g, P, i);
    if (i === lampA ? text !== "()" : lit[i] ? text !== "░░" : text !== " .") litShown = false;
  }
  t.check("Space puts a lamp (); the cells it lights turn to ░░, a different shape from the dark ones", litShown && P.marks[lampA] === R.LAMP && g.row(1).startsWith("lamps 1  dark " + (dark0 - lit.filter(Boolean).length) + "  moves 1"));
  // A second lamp in the same line as the first.
  const sameLine = linesP.find((l) => l.indexOf(lampA) >= 0 && l.length > 1).find((i) => i !== lampA);
  walkTo(g, sameLine);
  g.tap("space");
  t.check("two lamps that see each other are both drawn )( and the game says so",
    cellText(g, P, lampA) === ")(" && cellText(g, P, sameLine) === ")(" && g.look(spot(P, lampA).col, spot(P, lampA).row) === "#ff6470" && g.find("2 lamps shine on each other") !== null);
  g.tap("x");
  t.check("x on a lamp puts a mark there instead", P.marks[sameLine] === R.MARK && cellText(g, P, sameLine) === "░x" && cellText(g, P, lampA) === "()");
  g.tap("u");
  t.check("u takes the last move back", P.marks[sameLine] === R.LAMP && cellText(g, P, sameLine) === ")(");
  g.tap("u"); g.tap("u");
  t.check("u again and again goes back to the empty room, then says there is nothing to undo", P.marks.every((m) => m === R.NONE) && (g.tap("u"), g.find("nothing to undo") !== null));
  const darkCell = P.cells.findIndex((c, i) => c === F && i !== lampA);
  walkTo(g, darkCell);
  g.tap("x");
  t.check("x on a dark cell shows a faint x", cellText(g, P, darkCell) === " x" && g.look(spot(P, darkCell).col + 1, spot(P, darkCell).row) === true);
  g.tap("x");
  // A numbered wall: put lamps round it until it is met, then one more.
  // It needs a number of 1 or more and more floor beside it than that, so
  // new rooms are asked for until one has such a wall.
  const wallFor = (q) => q.cells.findIndex((c, i) => c >= 1 && around(q.w, q.h, i).filter((j) => q.cells[j] === F).length > c);
  for (let k = 0; k < 40 && wallFor(P) < 0; k++) { g.tap("n"); g.tap("n"); P = g.peek().puzzle; }
  const numbered = wallFor(P);
  let wallChecks = true;
  if (numbered >= 0) {
    const free = around(7, 7, numbered).filter((j) => P.cells[j] === F);
    const wSpot = spot(P, numbered);
    if (g.look(wSpot.col + 1, wSpot.row) !== false) wallChecks = false;              // bright while it wants lamps
    free.slice(0, P.cells[numbered]).forEach((j) => { walkTo(g, j); g.tap("space"); });
    if (g.look(wSpot.col + 1, wSpot.row) !== true || cellText(g, P, numbered) !== "▓" + P.cells[numbered]) wallChecks = false;   // dim once met
    walkTo(g, free[P.cells[numbered]]); g.tap("space");
    if (cellText(g, P, numbered) !== "!" + P.cells[numbered] || g.look(wSpot.col, wSpot.row) !== "#ff6470") wallChecks = false;  // marked when over
    if (g.find("too many lamps") === null && g.find("shine on each other") === null) wallChecks = false;
  }
  t.check("a numbered wall is bright while it wants lamps, dims when met and shows ! when over", numbered >= 0 && wallChecks);
  walkTo(g, P.cells.findIndex((c) => c !== F));
  g.tap("space");
  t.check("Space on a wall says it is a wall", g.find("that is a wall") !== null);
  g.tap("r");
  t.check("r asks first", g.find("press restart again to clear the room") !== null && R.movesOf(P) > 0);
  g.tap("r");
  t.check("r again clears the room", R.movesOf(P) === 0 && P.marks.every((m) => m === R.NONE) && g.find("the room is clear again") !== null);
  const before = P.marks.join("") + g.peek().view.at;
  ["z", "q", "9", "0", "enter", "a", "w", "c"].forEach((k) => g.tap(k));
  t.check("other keys do nothing, and Enter only acts on a finished room", P.marks.join("") + g.peek().view.at === before);
  const w0 = writes(g);
  g.go(5000);
  t.check("there is no timer: time passing draws nothing", writes(g) === w0 && g.peek().timer === null);

  t.section("Light the Room: the mouse");
  const mouseCell = P.cells.lastIndexOf(F), cl = spot(P, mouseCell);
  g.click(cl.col + 1, cl.row);
  t.check("clicking a floor cell moves the cursor there and puts a lamp down", g.peek().view.at === mouseCell && P.marks[mouseCell] === R.LAMP);
  g.click(cl.col, cl.row);
  t.check("clicking it again takes the lamp away", P.marks[mouseCell] === R.NONE && R.movesOf(P) === 2);
  g.click(g.row(18).indexOf("undo") + 2, 18);
  t.check("clicking undo takes a move back", P.marks[mouseCell] === R.LAMP && R.movesOf(P) === 1);
  t.check("the buttons are plain words on one row, the size in brackets", g.row(18).trimEnd() === "undo  restart  [small] medium  large  daily  new", g.row(18));
  g.click(g.row(18).indexOf("large") + 1, 18);
  const lg = g.peek().puzzle;
  t.check("clicking a size shows a room of that size", lg.mode === "large" && lg.w === 11 && /large {2}11 by 9$/.test(g.row(0)) && g.rows().every((r) => r.length === 50));
  g.click(0, 2); g.click(49, 15); g.click(14, 18);
  t.check("clicks on empty parts of the screen do nothing", R.movesOf(lg) === 0 && g.peek().puzzle === lg);
  g.tap("s");
  t.check("s goes back to the small room, as it was", g.peek().puzzle === P && P.marks[mouseCell] === R.LAMP);

  t.section("Light the Room: the test player");
  g.tap("x"); g.tap("u");            // a mark and its undo, so marks are in the history too
  const keysUsed = playOut(g, 1);
  t.check("one lamp short, the room is not finished", !P.done && g.find("the room is lit") === null);
  playOut(g);
  t.check("a player using the arrows and Space finishes the room, and the game says so (" + (keysUsed + 1) + " lamps)",
    P.done && g.find("the room is lit. solved in " + R.movesOf(P) + " moves") !== null && g.peek().state.solved.small === 1 && g.row(1).endsWith("solved 1"));
  const someLit = P.cells.indexOf(F);
  t.check("solved, the room shines in a colour of its own and the cursor arrows are gone",
    g.look(spot(P, someLit).col, spot(P, someLit).row) === "#ffd84d" && g.rows().join("").indexOf("↓") < 0);
  g.tap("u");
  const saidU = g.find("this room is finished") !== null;
  g.tap("r"); g.tap("x");
  t.check("a finished room stays finished: u and r say so, x does nothing", P.done && saidU && g.find("this room is finished") !== null && finished(7, 7, P.cells, R.lampsOf(P)));
  g.tap("space");
  t.check("then Space gives a new room of the same size", g.peek().puzzle !== P && g.peek().puzzle.mode === "small" && !g.peek().puzzle.done);
  let allPlayed = true;
  ["m", "l", "d"].forEach((k) => {
    g.tap(k);
    const q = g.peek().puzzle;
    playOut(g);
    if (!q.done || g.find("the room is lit") === null || g.rows().some((r) => r.length !== 50)) allPlayed = false;
  });
  t.check("the test player finishes a medium, a large and the daily room the same way", allPlayed && g.peek().state.solved.medium === 1 && g.peek().state.solved.large === 1 && g.peek().state.solved.daily === 1);
  t.check("the daily room is today's and says a new one comes tomorrow",
    g.peek().puzzle.day === stamp(10) && g.peek().puzzle.cells.join() === R.dailyPuzzle(stamp(10)).cells.join() && /^LIGHT THE ROOM +daily 2027-01-10$/.test(g.row(0)) && g.find("a new one tomorrow") !== null);
  g.tap("n");
  t.check("new does not replace the daily room", g.peek().puzzle.mode === "daily" && g.peek().puzzle.done && g.find("done for today") !== null);

  t.section("Light the Room: new, pause, close and reopen");
  g.tap("s");
  const sp = g.peek().puzzle;
  walkTo(g, sp.cells.indexOf(F)); g.tap("space");
  g.tap("n");
  const asked = g.find("press new again to leave this room") !== null && g.peek().puzzle === sp;
  g.tap("left"); g.tap("n");
  const stayed = g.peek().puzzle === sp;
  g.tap("n");
  t.check("new asks twice before leaving a room you have begun", asked && stayed && g.peek().puzzle !== sp && R.movesOf(g.peek().puzzle) === 0);
  P = g.peek().puzzle;
  const fl = P.cells.map((c, i) => (c === F ? i : -1)).filter((i) => i >= 0);
  walkTo(g, fl[2]); g.tap("space"); walkTo(g, fl[fl.length - 1]); g.tap("x"); g.tap("space");
  const marksWas = P.marks.join(""), histWas = P.history.join();
  G.pause();
  t.check("pause says so and saves", g.find("paused until you are back on the desktop") !== null && JSON.parse(t.store[KEY]).slots.small.marks === marksWas);
  ["left", "space", "x", "u", "r", "n", "m", "d"].forEach((k) => g.tap(k));
  g.click(spot(P, fl[0]).col, spot(P, fl[0]).row);
  t.clock.now += 3 * 60 * 60 * 1000;
  g.go(2000);
  t.check("nothing changes while paused, whatever is pressed, however long", P.marks.join("") === marksWas && g.peek().state.on === "small" && g.peek().view.at === fl[fl.length - 1]);
  G.resume();
  t.check("resume carries on from the same place", P.marks.join("") === marksWas && g.find("paused") === null);
  G.pause();
  G.stop();
  t.clock.now += 60 * 60 * 1000;
  g = t.open(G);
  P = g.peek().puzzle;
  t.check("pause, close, reopen: the room, the lamps, the marks and the history are back", P.mode === "small" && P.marks.join("") === marksWas && P.history.join() === histWas && R.movesOf(P) === 3);
  g.tap("u");
  t.check("undo still works after reopening", R.movesOf(P) === 2 && P.marks[fl[fl.length - 1]] === R.MARK);
  G.stop();                                  // closed with no pause first
  g = t.open(G);
  t.check("closing with no pause first keeps it too", R.movesOf(g.peek().puzzle) === 2 && g.peek().state.solved.large === 1);
  const saved = JSON.parse(t.store[KEY]);
  t.check("the save holds every room and the counts",
    saved.on === "small" && /^[.#0-4]{49}$/.test(saved.slots.small.cells) && /^[012]{49}$/.test(saved.slots.small.marks) && saved.slots.daily.day === stamp(10) && saved.solved.small === 1 && saved.solved.daily === 1);
  G.stop();
  t.clock.now = at(11, 8);
  g = t.open(G);
  g.tap("d");
  t.check("the next day there is a new daily room", g.peek().puzzle.day === stamp(11) && !g.peek().puzzle.done && g.peek().puzzle.cells.join() === R.dailyPuzzle(stamp(11)).cells.join());
  walkTo(g, g.peek().puzzle.cells.indexOf(F)); g.tap("space");
  G.pause();
  t.clock.now = at(12, 8);
  G.resume();
  t.check("a daily room left overnight is swapped for the new day's, and it says so", g.peek().puzzle.day === stamp(12) && R.movesOf(g.peek().puzzle) === 0 && g.find("a new day, a new daily room") !== null);
  G.stop();
  t.check("stop leaves nothing running: no screen, no timer, nothing on the page", g.peek().screen === null && g.peek().timer === null && g.root.children.length === 0);
  const storeWas = t.store[KEY];
  G.key("space"); G.key("left"); G.pause(); G.resume(); G.stop();
  t.check("a stopped game ignores keys, pause, resume and a second stop", t.store[KEY] === storeWas && g.peek().screen === null);

  t.section("Light the Room: the longest lines and damaged saves");
  t.wipe();
  const bigP = R.kindPuzzle("large", t.seeded("big"));
  const onFloor = bigP.cells.indexOf(F);
  for (let k = 0; k < R.MOST_MOVES + 5; k++) R.toggleMark(bigP, onFloor);
  const big = R.writeState({ on: "large", slots: { large: bigP }, solved: { small: 123456, medium: 9999, large: 9999, daily: 9999 } });
  t.store[KEY] = JSON.stringify(big);
  g = t.open(G);
  g.tap("space");
  t.check("9999 moves and the biggest counts still fit, and moves stop there",
    g.rows().every((r) => r.length === 50) && /moves 9999/.test(g.row(1)) && R.movesOf(g.peek().puzzle) === 9999 && g.find("that is 9999 moves: undo or restart") !== null && g.row(1).endsWith("solved 9999"));
  g.tap("d");
  t.check("so does the daily line", /^LIGHT THE ROOM +daily 2027-01-12$/.test(g.row(0)) && g.rows().every((r) => r.length === 50));
  G.stop();
  const good = R.toSave(R.kindPuzzle("small", t.seeded("good")));
  const loose = good.cells.replace(/[0-4]/g, "#");                  // every number rubbed out: many answers
  const damaged = [
    "{not json", "null", "\"text\"", "[1,2,3]", "12", "{}",
    JSON.stringify({ on: "nowhere", slots: 7, solved: "lots" }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { cells: loose }) }, solved: { small: -4, medium: "x", large: 1.5e99, daily: null } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { cells: good.cells.slice(1) }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { marks: "1".repeat(49) }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { marks: "9".repeat(49) }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { kind: "constructor" }) } }),
    JSON.stringify({ on: "large", slots: { large: Object.assign({}, good, { mode: "medium" }) } }),
    JSON.stringify({ on: "daily", slots: { daily: Object.assign({}, good, { mode: "daily", day: 5 }) } }),
  ];
  let harmless = true, why = "";
  damaged.forEach((text, k) => {
    t.wipe();
    t.store[KEY] = text;
    const h = t.open(G), st = h.peek().state, q = h.peek().puzzle;
    if (!q || R.solve(q.w, q.h, q.cells).count !== 1 || R.movesOf(q) !== 0 || h.rows().some((r) => r.length !== 50)) { harmless = false; why += " " + k; }
    if (R.MODES.some((m) => !Number.isInteger(st.solved[m]) || st.solved[m] < 0 || st.solved[m] > 9999)) { harmless = false; why += " counts" + k; }
    playOut(h);
    if (!q.done) { harmless = false; why += " unsolved" + k; }
    G.stop();
    try { JSON.parse(t.store[KEY]); } catch (e) { harmless = false; }
  });
  t.check("a damaged save does no harm: a sound room opens and can be finished (" + damaged.length + " kinds of damage)", harmless, why);
  const badHistory = R.fromSave(Object.assign({}, good, { marks: "0".repeat(48) + "2", history: [5, "x", -1] }), "small");
  t.check("a saved room comes back only if it is whole and has one answer; a bad history is dropped, not the room",
    R.fromSave(good, "small") !== null && R.fromSave(good, "medium") === null && R.fromSave(null, "small") === null && R.fromSave(good, "silly") === null &&
    R.fromSave(Object.assign({}, good, { cells: loose }), "small") === null && (good.cells[48] !== "." || (badHistory && badHistory.history.length === 0 && badHistory.marks[48] === R.MARK)));
  t.check("counts from a save are made safe", JSON.stringify(R.tidyCounts({ small: 3.7, medium: -1, large: "9", daily: 1e9 })) === JSON.stringify({ small: 3, medium: 0, large: 9, daily: 9999 }) && R.tidyCounts(null).small === 0);
};
