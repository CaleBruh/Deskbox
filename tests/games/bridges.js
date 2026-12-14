// The checks for Bridges.
module.exports = async function (t) {
  const { bridges: G } = await t.load("arcade/games/bridges.js");
  const R = G.rules;
  const KEY = "bridgesState_v1";
  const at = (dayOfMonth, hour, minute = 0) => new Date(2027, 0, dayOfMonth, hour, minute, 0).getTime();
  const stamp = (dayOfMonth) => "2027-01-" + String(dayOfMonth).padStart(2, "0");
  const ROW_GRID = 3, ROW_BUTTONS = 23;
  const isl = (list) => list.map(([r, c, n]) => ({ r, c, n }));
  // Where place (r, c) is drawn, the same sums as the game's.
  const leftOf = (side) => Math.floor((50 - (5 * (side - 1) + 1)) / 2);
  const colOn = (p, c) => leftOf(p.side) + c * 5, rowOn = (r) => ROW_GRID + r * 2;

  // A second way of counting answers, written here and sharing nothing
  // with the game's solver: try 0, 1 and 2 bridges on each edge in turn,
  // going back as soon as an island has too many, an island whose edges
  // are all chosen has too few, or two bridges cross. At the end the
  // islands must all be joined.
  const bruteCount = (islands) => {
    const edges = [];
    islands.forEach((p, a) => {
      let right = -1, down = -1;
      islands.forEach((q, b) => {
        if (q.r === p.r && q.c > p.c && (right < 0 || q.c < islands[right].c)) right = b;
        if (q.c === p.c && q.r > p.r && (down < 0 || q.r < islands[down].r)) down = b;
      });
      if (right >= 0) edges.push([a, right, true]);
      if (down >= 0) edges.push([a, down, false]);
    });
    const crosses = (e, f) => {
      if (e[2] === f[2]) return false;
      const h = e[2] ? e : f, v = e[2] ? f : e;
      const row = islands[h[0]].r, col = islands[v[0]].c;
      return islands[h[0]].c < col && col < islands[h[1]].c && islands[v[0]].r < row && row < islands[v[1]].r;
    };
    const lastEdge = islands.map((p, i) => { let last = -1; edges.forEach((e, k) => { if (e[0] === i || e[1] === i) last = k; }); return last; });
    const deg = new Array(islands.length).fill(0), val = new Array(edges.length).fill(0);
    let count = 0;
    const isJoined = () => {
      const seen = new Set([0]), todo = [0];
      while (todo.length) { const i = todo.pop(); edges.forEach((e, k) => { if (val[k] && (e[0] === i || e[1] === i)) { const j = e[0] === i ? e[1] : e[0]; if (!seen.has(j)) { seen.add(j); todo.push(j); } } }); }
      return seen.size === islands.length;
    };
    const go = (k) => {
      if (count >= 2) return;
      if (k === edges.length) { if (islands.every((p, i) => deg[i] === p.n) && isJoined()) count++; return; }
      const [a, b] = edges[k];
      for (let v = 0; v <= 2; v++) {
        if (deg[a] + v > islands[a].n || deg[b] + v > islands[b].n) break;
        if (v && edges.some((f, j) => j < k && val[j] && crosses(edges[k], f))) break;
        val[k] = v; deg[a] += v; deg[b] += v;
        const ok = (lastEdge[a] !== k || deg[a] === islands[a].n) && (lastEdge[b] !== k || deg[b] === islands[b].n);
        if (ok) go(k + 1);
        val[k] = 0; deg[a] -= v; deg[b] -= v;
      }
    };
    if (islands.some((p, i) => lastEdge[i] < 0)) return 0;
    go(0);
    return count;
  };
  // Is a list of bridges a correct answer for these islands?
  const correct = (islands, count) => {
    const edges = R.edgesOf(islands), cross = R.crossingsOf(islands, edges);
    const deg = islands.map(() => 0);
    edges.forEach((e, k) => { deg[e.a] += count[k]; deg[e.b] += count[k]; });
    return count.length === edges.length && count.every((n) => n >= 0 && n <= 2) && deg.every((d, i) => d === islands[i].n) &&
      R.joined(islands, edges, count) && count.every((n, k) => !n || cross[k].every((f) => !count[f]));
  };

  // The test player. It knows only the solver's answer and the game's keys.
  // It finds a way to each island with the arrow keys (looking ahead at
  // where each arrow would take it), then presses D or S to build the
  // bridges to the right or below.
  const arrowPath = (p, from, to) => {
    const back = new Map([[from, null]]), todo = [from];
    while (todo.length) {
      const i = todo.shift();
      if (i === to) break;
      for (const dir of ["up", "down", "left", "right"]) {
        const j = R.step(p, i, dir);
        if (!back.has(j)) { back.set(j, [i, dir]); todo.push(j); }
      }
    }
    if (!back.has(to)) return null;
    const keys = [];
    for (let i = to; back.get(i); i = back.get(i)[0]) keys.unshift(back.get(i)[1]);
    return keys;
  };
  const playOut = (g, leave = 0) => {
    const p = g.peek().puzzle, answer = R.solve(p.islands).answer;
    const todo = [];
    p.edges.forEach((e, k) => { for (let n = p.bridges[k]; n !== answer[k]; n = (n + 1) % 3) todo.push(k); });
    let keys = 0;
    todo.slice(0, todo.length - leave).forEach((k) => {
      const e = p.edges[k];
      const path = arrowPath(p, g.peek().view.at, e.a);
      path.forEach((d) => { g.tap(d); keys++; });
      g.tap(e.across ? "d" : "s");
      keys++;
      g.go(30);
    });
    return keys;
  };
  const writes = (g) => g.root.children[0].children.reduce((sum, line) => sum + line.writes, 0);

  // ------------------------------------------------------------ the rules
  t.section("Bridges: edges and crossings");
  // A plus sign: islands above, below, left and right of the middle, plus
  // one more in the far corner.
  const plus = isl([[0, 2, 1], [2, 0, 1], [2, 4, 1], [4, 2, 1], [4, 4, 1]]);
  const pe = R.edgesOf(plus);
  t.check("edges join each island to the next one right and the next one below only",
    pe.length === 4 && pe.some((e) => e.a === 0 && e.b === 3 && !e.across) && pe.some((e) => e.a === 1 && e.b === 2 && e.across) && pe.some((e) => e.a === 2 && e.b === 4 && !e.across) && pe.some((e) => e.a === 3 && e.b === 4 && e.across));
  const pc = R.crossingsOf(plus, pe);
  const across = pe.findIndex((e) => e.a === 1), upDown = pe.findIndex((e) => e.a === 0);
  t.check("the across edge and the up-and-down edge of the plus cross, the others do not",
    pc[across].join() === String(upDown) && pc[upDown].join() === String(across) && pc.filter((c) => c.length).length === 2);
  t.check("joined: one group or not", R.joined(plus, pe, [0, 0, 1, 1].map((v, k) => (k === upDown ? 1 : k === across ? 0 : 1))) === false && R.joined(isl([[0, 0, 1], [0, 2, 1]]), R.edgesOf(isl([[0, 0, 1], [0, 2, 1]])), [1]) === true);

  t.section("Bridges: the solver");
  t.check("two islands of 2 have one answer: a double bridge", R.solve(isl([[0, 0, 2], [0, 3, 2]])).count === 1 && R.solve(isl([[0, 0, 2], [0, 3, 2]])).answer.join() === "2");
  // Four 2s on the corners of a square: two double bridges would make two
  // groups, so only the ring of single bridges is allowed.
  const ring = isl([[0, 0, 2], [0, 3, 2], [3, 0, 2], [3, 3, 2]]);
  t.check("four 2s on a square: only the ring, because everything must be joined", R.solve(ring).count === 1 && R.solve(ring).answer.every((n) => n === 1) && bruteCount(ring) === 1);
  const threes = isl([[0, 0, 3], [0, 3, 3], [3, 0, 3], [3, 3, 3]]);
  t.check("four 3s on a square have two answers, and both counts say so", R.solve(threes).count === 2 && bruteCount(threes) === 2);
  t.check("islands that cannot be satisfied have no answer", R.solve(isl([[0, 0, 1], [0, 2, 3]])).count === 0 && R.solve(isl([[0, 0, 1], [0, 2, 1], [2, 0, 1], [2, 2, 1]])).count === 0 && bruteCount(isl([[0, 0, 1], [0, 2, 3]])) === 0);
  t.check("a crossing is never part of an answer", R.solve(isl([[0, 2, 1], [2, 0, 1], [2, 4, 1], [4, 2, 1]])).count === 0);
  t.check("damaged islands give no answer and do no harm", R.solve(null).count === 0 && R.solve([]).count === 0 && R.solve(isl([[0, 0, 9], [0, 1, 9]])).count === 0 && R.solve([{ r: 0, c: 0, n: "2" }, { r: 0, c: 1, n: 2 }]).count === 0);

  t.section("Bridges: making puzzles");
  const made = {}, times = {};
  R.LEVELS.forEach((size) => {
    made[size] = []; times[size] = [];
    for (let i = 0; i < 100; i++) {
      const before = process.hrtime.bigint();
      made[size].push(R.makePuzzle(size, t.seeded(size + ":" + i)));
      times[size].push(Number(process.hrtime.bigint() - before) / 1e6);
    }
  });
  R.LEVELS.forEach((size) => {
    let one = true, right = true, shape = true, brute = true;
    const side = R.SIZES[size].side;
    made[size].forEach((m) => {
      const s = R.solve(m.islands);
      if (s.count !== 1) one = false;
      if (!s.answer || s.answer.join() !== m.answer.join() || !correct(m.islands, s.answer)) right = false;
      if (m.islands.some((p) => p.r < 0 || p.c < 0 || p.r >= side || p.c >= side || p.n < 1 || p.n > 8) ||
        new Set(m.islands.map((p) => p.r * 9 + p.c)).size !== m.islands.length) shape = false;
      if (bruteCount(m.islands) !== 1) brute = false;
    });
    t.check("100 " + size + " puzzles each have exactly one answer, by the solver", one);
    t.check("and by the second count written in these checks", brute);
    t.check("the answer is correct: right numbers, nothing crossing, all joined; islands in bounds, numbers 1 to 8", right && shape);
  });
  R.LEVELS.forEach((size) => {
    const avg = times[size].reduce((a, b) => a + b, 0) / 100, worst = Math.max.apply(null, times[size]);
    const isles = made[size].map((m) => m.islands.length), tries = made[size].map((m) => m.tries);
    t.check("making one " + size + " puzzle: average " + avg.toFixed(2) + " ms, worst " + worst.toFixed(2) + " ms, " +
      Math.min.apply(null, isles) + " to " + Math.max.apply(null, isles) + " islands, at most " + Math.max.apply(null, tries) + " tries (must be under a second)",
      worst < 1000 && made[size].every((m) => m.islands.length >= R.SIZES[size].islands - 4));
  });
  t.check("bigger sizes have more islands", made.small[0].islands.length < made.medium[0].islands.length && made.medium[0].islands.length < made.large[0].islands.length);
  t.check("the same seed gives the same puzzle, another seed another",
    JSON.stringify(R.makePuzzle("large", t.seeded("large:0")).islands) === JSON.stringify(made.large[0].islands) && JSON.stringify(made.large[0].islands) !== JSON.stringify(made.large[1].islands));
  t.check("a size that does not exist gives a small puzzle, not an error", R.makePuzzle("huge", t.seeded("x")).size === "small");
  // A broken random maker that always gives 0 can never grow a puzzle.
  const stuckRng = { next: () => 0, int: () => 0, pick: (l) => l[0], shuffle: (l) => l.slice() };
  const lastResort = R.makePuzzle("medium", stuckRng);
  t.check("even a broken random maker gets a puzzle with one answer, and it ends", lastResort.islands.length === 4 && R.solve(lastResort.islands).count === 1);
  const d1 = R.dailyPuzzle(stamp(5)), d1again = R.dailyPuzzle(stamp(5)), d2 = R.dailyPuzzle(stamp(6));
  t.check("the daily puzzle is the same all day, different the next day, and medium sized",
    JSON.stringify(d1.islands) === JSON.stringify(d1again.islands) && JSON.stringify(d1.islands) !== JSON.stringify(d2.islands) && d1.mode === "daily" && d1.size === "medium" && R.solve(d1.islands).count === 1);

  t.section("Bridges: moves");
  const p = R.newPuzzle("small", "", { size: "small", islands: isl([[0, 2, 2], [2, 0, 1], [2, 2, 6], [2, 4, 1], [4, 2, 2]]) });
  const right = R.edgeFrom(p, 2, "right"), up = R.edgeFrom(p, 2, "up");
  t.check("a new puzzle has no bridges", p.bridges.every((n) => n === 0) && !p.started && !p.done && R.placed(p) === 0 && R.needed(p) === 6 && R.solve(p.islands).count === 1);
  const seen = [];
  for (let i = 0; i < 3; i++) { R.cycle(p, right); seen.push(p.bridges[right]); }
  t.check("a bridge goes none, one, two, and back to none", seen.join("") === "120" && p.started);
  t.check("the edge each way from an island, and none where there is no island", R.edgeFrom(p, 2, "left") >= 0 && R.edgeFrom(p, 2, "down") >= 0 && R.edgeFrom(p, 0, "up") < 0 && R.cycleFrom(p, 0, "up").why === "no island that way" && R.cycle(p, 99).ok === false);
  // Islands at the four sides of a plus with a gap in the middle, so the
  // bridges can cross.
  const q = R.newPuzzle("small", "", { size: "small", islands: isl([[0, 2, 1], [2, 0, 1], [2, 4, 1], [4, 2, 1]]) });
  R.cycleFrom(q, 1, "right");
  const refused = R.cycleFrom(q, 0, "down");
  t.check("a bridge that would cross another is refused, and says why", refused.ok === false && refused.why === "that would cross a bridge" && q.bridges[R.edgeFrom(q, 0, "down")] === 0);
  R.cycle(p, right); R.cycle(p, right);
  t.check("an island counts its bridges", R.degree(p, 2) === 2 && R.degree(p, 3) === 2);
  p.bridges = p.bridges.map(() => 0);
  const ans = R.solve(p.islands).answer;
  ans.forEach((n, k) => { for (let i = 0; i < n; i++) R.cycle(p, k); });
  t.check("putting in the answer solves it, and then nothing changes", p.done && R.isSolved(p) && R.cycle(p, right).ok === false);
  const wrongNums = R.newPuzzle("small", "", { size: "small", islands: ring });
  R.cycleFrom(wrongNums, 0, "right"); R.cycleFrom(wrongNums, 0, "right"); R.cycleFrom(wrongNums, 2, "right"); R.cycleFrom(wrongNums, 2, "right");
  t.check("the right numbers in two groups is not solved", wrongNums.islands.every((x, i) => R.degree(wrongNums, i) === x.n) && !wrongNums.done);
  t.check("the arrows step to the next island in a line, or the nearest one roughly that way",
    R.step(p, 2, "up") === 0 && R.step(p, 2, "left") === 1 && R.step(p, 0, "down") === 2 && R.step(p, 1, "up") === 0 && R.step(p, 0, "up") === 0);
  t.check("the clock: time banked plus time since it was started", R.elapsed({ ms: 5000, since: null }, 99999) === 5000 && R.elapsed({ ms: 5000, since: 1000 }, 4000) === 8000);
  t.check("time is written as minutes and seconds and never grows past 999:59", R.timeText(61999) === "1:01" && R.timeText(1e12) === "999:59");

  // ------------------------------------------------------------- the game
  t.section("Bridges: the screen and the keys");
  t.wipe();
  t.clock.now = at(10, 9);
  let g = t.open(G);
  let P = g.peek().puzzle;
  t.check("with no save it opens on a new small puzzle with one answer, and a hint",
    P.mode === "small" && P.side === 5 && R.solve(P.islands).count === 1 && /^bridges 0 of \d+ +small solved 0$/.test(g.row(1)) && g.find("space and an arrow, or w a s d, build bridges") !== null);
  G.stop();
  // For the rest of this part, a puzzle chosen by a fixed seed, so every
  // run checks the same things: it has an island with a bridge to its
  // left and its right, an up-and-down edge that does not cross that
  // across one but could cross another, and an island of 1.
  let chosen = null;
  for (let i = 0; !chosen && i < 5000; i++) {
    const c = R.levelPuzzle("small", t.seeded("screen:" + i));
    const hk = c.edges.findIndex((e) => e.across && R.edgeFrom(c, e.a, "left") >= 0);
    const vk = c.edges.findIndex((e, k) => !e.across && hk >= 0 && c.cross[k].length > 0 && c.cross[k].indexOf(hk) < 0 && c.cross[k].indexOf(R.edgeFrom(c, c.edges[hk].a, "left")) < 0);
    const lone = c.islands.findIndex((x, j) => x.n === 1 && c.edges.some((e) => e.a === j || e.b === j));
    if (hk >= 0 && vk >= 0 && lone >= 0 && c.edges[hk].a !== 0) chosen = { c, hk, vk, lone };
  }
  t.store[KEY] = JSON.stringify({ on: "small", slots: { small: R.toSave(chosen.c, 0) }, solved: {} });
  g = t.open(G);
  P = g.peek().puzzle;
  const { hk, vk, lone } = chosen, he = P.edges[hk], ve = P.edges[vk];
  t.check("it is 24 rows of 50", G.rows === 24 && g.rows().length === 24 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name, the size and the clock", /^BRIDGES +small {3}time 0:00$/.test(g.row(0)), g.row(0));
  t.check("every island shows its number in its place, bright; empty places are faint dots",
    P.islands.every((q2) => g.row(rowOn(q2.r))[colOn(P, q2.c)] === String(q2.n) && g.look(colOn(P, q2.c), rowOn(q2.r)) === false) &&
    g.rows().slice(ROW_GRID, ROW_GRID + 9).join("").split("·").length - 1 === 25 - P.islands.length);
  const first = P.islands[0];
  t.check("the cursor starts on the first island, in brackets", g.peek().view.at === 0 && g.row(rowOn(first.r))[colOn(P, first.c) - 1] === "[" && g.row(rowOn(first.r))[colOn(P, first.c) + 1] === "]");
  let reachAll = true;
  P.islands.forEach((x, i) => P.islands.forEach((y, j) => { if (!arrowPath(P, i, j)) reachAll = false; }));
  t.check("every island can be reached from every other with the arrows", reachAll);
  arrowPath(P, 0, he.a).forEach((d) => g.tap(d));
  t.check("the arrows move the cursor", g.peek().view.at === he.a);
  const hrow = rowOn(P.islands[he.a].r), hfrom = colOn(P, P.islands[he.a].c) + 2, hto = colOn(P, P.islands[he.b].c) - 1;
  g.tap("d");
  const one = P.bridges[hk] === 1 && /^-+$/.test(g.row(hrow).slice(hfrom, hto)) && /^bridges 1 /.test(g.row(1));
  g.tap("d");
  const two = P.bridges[hk] === 2 && /^=+$/.test(g.row(hrow).slice(hfrom, hto));
  g.tap("d");
  t.check("D builds a bridge to the right: - then = then none", one && two && P.bridges[hk] === 0 && !/[-=]/.test(g.row(hrow).slice(hfrom, hto)));
  g.tap("space");
  t.check("Space takes hold of the island: { } in a colour, and it asks which way", g.peek().view.hold && g.row(hrow)[hfrom - 3] === "{" && g.look(hfrom - 3, hrow) === "#ffd84d" && g.find("which way? press an arrow, or space to let go") !== null);
  g.tap("right");
  t.check("then an arrow builds that way instead of moving, and lets go", P.bridges[hk] === 1 && g.peek().view.at === he.a && !g.peek().view.hold);
  g.tap("enter"); g.tap("space");
  t.check("Enter takes hold too, and Space lets go", !g.peek().view.hold && P.bridges[hk] === 1);
  const lk = R.edgeFrom(P, he.a, "left");
  g.tap("a");
  t.check("A builds a bridge to the left", P.bridges[lk] === 1);
  g.tap("a"); g.tap("a");
  arrowPath(P, g.peek().view.at, ve.a).forEach((d) => g.tap(d));
  g.tap("s");
  const vrow = rowOn(P.islands[ve.a].r) + 1, vcol = colOn(P, P.islands[ve.a].c);
  const vOne = P.bridges[vk] === 1 && g.row(vrow)[vcol] === "|";
  g.tap("s");
  t.check("S builds a bridge down, drawn as | then as a double line", vOne && P.bridges[vk] === 2 && g.row(vrow)[vcol] === "║");
  arrowPath(P, g.peek().view.at, ve.b).forEach((d) => g.tap(d));
  g.tap("w");
  t.check("W works on the same bridge from below", P.bridges[vk] === 0 && g.row(vrow)[vcol] !== "|");
  // Build the up-and-down bridge once more, then try the across one that
  // crosses it.
  g.tap("w");
  const crossing = P.cross[vk][0], ce = P.edges[crossing];
  arrowPath(P, g.peek().view.at, ce.a).forEach((d) => g.tap(d));
  g.tap("d");
  t.check("a bridge that would cross another is refused, and the game says why", P.bridges[vk] === 1 && P.bridges[crossing] === 0 && g.find("that would cross a bridge") !== null);
  arrowPath(P, g.peek().view.at, ve.b).forEach((d) => g.tap(d));
  g.tap("w"); g.tap("w");
  // An island with no neighbour one way.
  const edgeless = P.islands.findIndex((x, i) => ["up", "down", "left", "right"].some((d) => R.edgeFrom(P, i, d) < 0));
  const noWay = ["up", "down", "left", "right"].find((d) => R.edgeFrom(P, edgeless, d) < 0);
  arrowPath(P, g.peek().view.at, edgeless).forEach((d) => g.tap(d));
  g.tap({ up: "w", left: "a", down: "s", right: "d" }[noWay]);
  t.check("a bridge where there is no island is refused, and the game says why", g.find("no island that way") !== null && P.bridges[vk] === 0 && P.bridges[crossing] === 0);
  // Take away the across bridge, so the board is empty again.
  arrowPath(P, g.peek().view.at, he.a).forEach((d) => g.tap(d));
  g.tap("d"); g.tap("d");
  t.check("every bridge can be taken away again with the keys", P.bridges.every((n) => n === 0));
  // An island's number goes faint at the right count and red with a ! when over.
  const le = P.edges.findIndex((e) => e.a === lone || e.b === lone), lEdge = P.edges[le];
  const A = P.islands[lEdge.a], B2 = P.islands[lEdge.b];
  const lx = colOn(P, P.islands[lone].c), ly = rowOn(P.islands[lone].r);
  const brightAt0 = g.look(lx, ly) === false;
  // Three different spots on the water between the two islands.
  const spots = lEdge.across
    ? [[colOn(P, A.c) + 2, rowOn(A.r)], [colOn(P, B2.c) - 1, rowOn(A.r)], [colOn(P, A.c) + 1, rowOn(A.r)]]
    : [[colOn(P, A.c), rowOn(A.r) + 1], [colOn(P, A.c) + 2, rowOn(B2.r) - 1], [colOn(P, A.c) - 1, rowOn(A.r) + 1]];
  g.click(spots[0][0], spots[0][1]);
  t.check("a click between two islands builds a bridge there, and a number goes faint at the right count (" + (lEdge.across ? "across" : "up and down") + ")",
    brightAt0 && P.bridges[le] === 1 && g.look(lx, ly) === true);
  g.click(spots[1][0], spots[1][1]);
  t.check("too many bridges: the number turns red with a ! after it", P.bridges[le] === 2 && g.look(lx, ly) === "#ff6470" && g.row(ly)[lx + 1] === "!");
  g.click(spots[2][0], spots[2][1]);
  t.check("a third click takes the bridges away", P.bridges[le] === 0);
  // And a click on the other kind of edge too.
  const ok2 = P.edges.findIndex((e) => e.across !== lEdge.across), e2 = P.edges[ok2], A2 = P.islands[e2.a];
  g.click(e2.across ? colOn(P, A2.c) + 3 : colOn(P, A2.c) + 1, e2.across ? rowOn(A2.r) : rowOn(A2.r) + 1);
  const clicked2 = P.bridges[ok2] === 1;
  g.click(e2.across ? colOn(P, A2.c) + 3 : colOn(P, A2.c) + 1, e2.across ? rowOn(A2.r) : rowOn(A2.r) + 1);
  g.click(e2.across ? colOn(P, A2.c) + 3 : colOn(P, A2.c) + 1, e2.across ? rowOn(A2.r) : rowOn(A2.r) + 1);
  t.check("clicks work on " + (e2.across ? "across" : "up-and-down") + " edges as well", clicked2 && P.bridges[ok2] === 0);
  const other = P.islands.length - 1;
  g.click(colOn(P, P.islands[other].c), rowOn(P.islands[other].r));
  g.click(0, ROW_GRID); g.click(49, 20);
  t.check("a click on an island moves the cursor there; a click on open space does nothing", g.peek().view.at === other && P.bridges.every((n) => n === 0));
  const before0 = JSON.stringify(P.bridges);
  ["b", "c", "e", "q", "x", "z", "0", "4", "9"].forEach((k) => g.tap(k));
  t.check("other letters and digits do nothing", JSON.stringify(P.bridges) === before0 && g.peek().puzzle === P && g.peek().view.at === other);

  t.section("Bridges: the clock, pausing and closing");
  arrowPath(P, g.peek().view.at, he.a).forEach((d) => g.tap(d));
  g.tap("d");
  g.go(3000);
  t.check("the clock ran from the first bridge", /time 0:0[3-9]$/.test(g.row(0)), g.row(0));
  const before = writes(g);
  const secondWas = g.row(0);
  while (g.row(0) === secondWas) g.go(30);
  const afterChange = writes(g);
  g.go(900);
  t.check("the screen is drawn only when the second changes", afterChange === before + 1 && writes(g) === afterChange, before + " " + afterChange + " " + writes(g));
  const msWas = R.elapsed(P, t.clock.now), bridgesWas = P.bridges.join("");
  G.pause();
  t.check("pause says so and stops the clock", g.find("paused until you are back on the desktop") !== null && g.peek().timer === null && P.since === null && P.ms === msWas);
  t.clock.now += 3 * 60 * 60 * 1000;
  g.tap("d"); g.tap("left"); g.tap("n"); g.tap("space"); g.click(hfrom, hrow);
  g.peek().tick();
  t.check("keys and clicks do nothing while paused", P.bridges.join("") === bridgesWas && g.peek().view.at === he.a && g.peek().puzzle === P && !g.peek().view.hold);
  G.resume();
  t.check("three hours away cost no time and no bridges", R.elapsed(P, t.clock.now) === msWas && P.bridges.join("") === bridgesWas && g.find("paused") === null);
  g.go(1500);
  G.pause();
  G.stop();
  t.check("stop leaves nothing running", g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0);
  const savedWas = t.store[KEY];
  G.key("d"); G.key("left"); G.pause(); G.resume();
  t.check("a stopped game ignores keys, pause and resume", t.store[KEY] === savedWas && g.peek().timer === null);
  t.clock.now += 5 * 60 * 60 * 1000;
  g = t.open(G);
  P = g.peek().puzzle;
  t.check("closing and reopening keeps the bridges and the time", P.bridges.join("") === bridgesWas && P.ms === msWas + 1500 && P.mode === "small");
  g.go(600);
  G.stop();
  t.clock.now += 60 * 60 * 1000;
  g = t.open(G);
  P = g.peek().puzzle;
  t.check("closing with no pause first keeps them too, and time closed is not counted", P.bridges.join("") === bridgesWas && P.ms === msWas + 2100, P.ms + " " + (msWas + 2100));

  t.section("Bridges: the test player");
  const keysUsed = playOut(g, 1);
  t.check("one bridge short, the puzzle is not solved yet", !P.done && g.find("solved in") === null);
  playOut(g);
  t.check("a player building the solver's answer with the keys solves it, and the game says so (" + (keysUsed + 2) + " keys)",
    P.done && g.find("solved in " + R.timeText(P.ms) + ". space for a new puzzle") !== null && g.peek().state.solved.small === 1 && /small solved 1$/.test(g.row(1)));
  const doneMs = P.ms;
  g.go(5000);
  g.tap("d"); g.tap("s"); g.tap("1");
  t.check("a solved puzzle stays as it is, in a colour, and its clock has stopped", P.done && R.elapsed(P, t.clock.now) === doneMs && g.look(colOn(P, P.islands[0].c), rowOn(P.islands[0].r)) === "#ffd84d");
  g.tap("space");
  const next = g.peek().puzzle;
  t.check("Space then gives a new puzzle of the same size", next !== P && next.mode === "small" && !next.done && !next.started && R.solve(next.islands).count === 1);
  let allPlayed = true, longest = 0;
  [["2", "medium"], ["3", "large"], ["t", "daily"]].forEach(([key, mode]) => {
    g.tap(key);
    const q2 = g.peek().puzzle;
    if (q2.mode !== mode || g.row(ROW_BUTTONS).indexOf("[" + mode + "]") < 0) allPlayed = false;
    playOut(g);
    if (!q2.done || g.peek().state.solved[mode] !== 1 || g.find("solved in") === null) allPlayed = false;
    g.rows().forEach((r) => { longest = Math.max(longest, r.length); });
  });
  t.check("the test player solves a medium, a large and the daily puzzle the same way", allPlayed && longest === 50);
  t.check("the daily puzzle is today's, and says a new one comes tomorrow",
    g.peek().puzzle.day === stamp(10) && JSON.stringify(g.peek().puzzle.islands) === JSON.stringify(R.dailyPuzzle(stamp(10)).islands) && g.find("a new one comes tomorrow") !== null && /^BRIDGES +daily 2027-01-10 {3}time \d+:\d\d$/.test(g.row(0)));
  g.tap("n"); g.tap("space"); g.tap("enter");
  t.check("new does not replace the daily puzzle", g.peek().puzzle.done && g.peek().puzzle.mode === "daily" && g.peek().state.solved.daily === 1);

  t.section("Bridges: sizes, new and saving");
  g.click(g.row(ROW_BUTTONS).indexOf("small"), ROW_BUTTONS);
  const smallP = g.peek().puzzle;
  const e0 = smallP.edges[0];
  arrowPath(smallP, g.peek().view.at, e0.a).forEach((d) => g.tap(d));
  g.tap(e0.across ? "d" : "s");
  const smallBridges = smallP.bridges.join("");
  g.click(g.row(ROW_BUTTONS).indexOf("large") + 2, ROW_BUTTONS);
  const largeWas = g.peek().puzzle;
  g.tap("1");
  t.check("the buttons and keys 1, 2, 3 and T choose the kind, and each keeps its own puzzle", largeWas.mode === "large" && largeWas.done && g.peek().puzzle === smallP && smallP.bridges.join("") === smallBridges);
  g.go(900);
  g.tap("3"); g.go(4200); g.tap("1");
  t.check("a puzzle's clock does not run while another is on screen", smallP.started && smallP.bridges[0] === 1 && R.elapsed(smallP, t.clock.now) === 900);
  g.tap("n");
  const asked = g.find("press new again to leave this puzzle") !== null && g.peek().puzzle === smallP;
  g.tap("left");
  g.tap("n");
  const askedAgain = g.peek().puzzle === smallP;
  g.click(g.row(ROW_BUTTONS).indexOf("new"), ROW_BUTTONS);
  t.check("new asks twice before leaving a puzzle you have begun", asked && askedAgain && g.peek().puzzle !== smallP && !g.peek().puzzle.started);
  const fresh1 = g.peek().puzzle;
  g.tap("n");
  t.check("new on an untouched puzzle gives another at once", g.peek().puzzle !== fresh1);
  g.tap("2");
  G.stop();
  const saved = JSON.parse(t.store[KEY]);
  t.check("the save holds the puzzles and the counts", saved.on === "medium" && saved.solved.small === 1 && saved.solved.medium === 1 && saved.solved.large === 1 && saved.solved.daily === 1 &&
    /^(\d{3})+$/.test(saved.slots.small.islands) && /^[012]+$/.test(saved.slots.small.bridges) && saved.slots.daily.day === stamp(10));
  g = t.open(G);
  t.check("reopened: a solved size puzzle makes way for a new one, the solved daily stays", g.peek().state.on === "medium" && !g.peek().puzzle.done && g.peek().state.slots.daily.done && g.peek().state.solved.large === 1);
  G.stop();
  t.clock.now = at(11, 8);
  g = t.open(G);
  g.tap("t");
  t.check("the next day there is a new daily puzzle", g.peek().puzzle.day === stamp(11) && !g.peek().puzzle.done);
  g.tap("d"); g.tap("s"); g.tap("a");
  G.pause();
  t.clock.now = at(12, 8);
  G.resume();
  t.check("a daily puzzle left overnight is swapped for the new day's, and it says so", g.peek().puzzle.day === stamp(12) && !g.peek().puzzle.started && g.find("a new day, a new daily puzzle") !== null);
  G.stop();

  t.section("Bridges: the longest lines and damaged saves");
  t.wipe();
  t.clock.now = at(13, 9);
  const big = R.writeState({ on: "large", slots: { large: R.levelPuzzle("large", t.seeded("big")) }, solved: { small: 123456, medium: 9999, large: 9999, daily: 9999 } }, 0);
  big.slots.large.ms = 1e15;
  big.slots.large.started = true;
  t.store[KEY] = JSON.stringify(big);
  g = t.open(G);
  t.check("the longest count and the longest time still fit", g.rows().every((r) => r.length === 50) && /large solved 9999$/.test(g.row(1)) && /large {3}time 999:59$/.test(g.row(0)) && g.peek().puzzle.ms === 86400000);
  // Every island over its number: the widest the grid can be drawn.
  const L = g.peek().puzzle;
  L.edges.forEach((e, k) => { if (!L.cross[k].some((f) => L.bridges[f])) L.bridges[k] = 2; });
  g.tap("z");
  t.check("a large grid full of double bridges still fits", g.rows().every((r) => r.length === 50) && g.rows().join("").indexOf("=") >= 0);
  g.tap("t");
  t.check("so does the daily line", /^BRIDGES +daily 2027-01-13 {3}time 0:00$/.test(g.row(0)) && /daily solved 9999$/.test(g.row(1)));
  G.stop();
  const good = R.toSave(R.levelPuzzle("small", t.seeded("good")), 0);
  const damaged = [
    "{not json", "null", "\"text\"", "[1,2,3]", "12", "{}",
    JSON.stringify({ on: "nowhere", slots: 7, solved: "lots" }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { islands: "003303" }) }, solved: { small: -4, medium: "x", large: 1.5e99, daily: null } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { bridges: "9" + good.bridges.slice(1) }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { bridges: good.bridges + "1" }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { islands: good.islands.slice(3) + good.islands.slice(0, 3) }) } }),
    JSON.stringify({ on: "small", slots: { small: Object.assign({}, good, { islands: "9" + good.islands.slice(1) }) } }),
    JSON.stringify({ on: "large", slots: { large: good, small: Object.assign({}, good, { mode: "large" }) } }),
    JSON.stringify({ on: "daily", slots: { daily: Object.assign({}, good, { mode: "daily", day: 5 }) } }),
  ];
  let harmless = true;
  damaged.forEach((text) => {
    t.wipe();
    t.store[KEY] = text;
    const h = t.open(G), s = h.peek().state, q2 = h.peek().puzzle;
    if (!q2 || R.solve(q2.islands).count !== 1 || q2.bridges.some(Boolean) || q2.ms !== 0 || h.rows().some((r) => r.length !== 50 || /NaN|undefined|null|object/.test(r))) harmless = false;
    if (R.MODES.some((m) => !Number.isInteger(s.solved[m]) || s.solved[m] < 0 || s.solved[m] > 9999)) harmless = false;
    playOut(h);
    if (!q2.done) harmless = false;
    G.stop();
    try { JSON.parse(t.store[KEY]); } catch (e) { harmless = false; }
  });
  t.check("a damaged save does no harm: a sound puzzle opens and can be solved (" + damaged.length + " kinds of damage)", harmless);
  t.check("a saved puzzle comes back only if it is whole and has one answer",
    R.fromSave(good, "small") !== null && R.fromSave(good, "large") === null && R.fromSave(Object.assign({}, good, { islands: "003303" }), "small") === null && R.fromSave(null, "small") === null && R.fromSave(good, "silly") === null);
  t.check("counts from a save are made safe", JSON.stringify(R.tidyCounts({ small: 3.7, medium: -1, large: "9", daily: 1e9 })) === JSON.stringify({ small: 3, medium: 0, large: 9, daily: 9999 }));
};
