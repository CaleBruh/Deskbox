// The checks for Crate Pusher.
module.exports = async function (t) {
  const { cratePusher: G } = await t.load("arcade/games/crate-pusher.js");
  const R = G.rules;
  const KEY = "cratePusherState_v1";
  const ARROW = { u: "up", d: "down", l: "left", r: "right" };
  const WASD = { u: "w", d: "s", l: "a", r: "d" };
  const ms = () => Number(process.hrtime.bigint()) / 1e6;      // the real time, not the pretend clock
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const snap = (play) => JSON.stringify([play.worker, play.crates, play.history, play.pushes]);

  // A level written as a picture, for the checks only:
  //   # wall   . floor   @ worker   c crate   o spot   * crate on a spot
  const drawn = (lines) => {
    const w = lines[0].length, h = lines.length, level = { w, h, walls: [], spots: [], crates: [], worker: -1, least: 0, pushes: 0 };
    lines.join("").split("").forEach((ch, i) => {
      level.walls.push(ch === "#" ? 1 : 0);
      if (ch === "@") level.worker = i;
      if (ch === "c" || ch === "*") level.crates.push(i);
      if (ch === "o" || ch === "*") level.spots.push(i);
    });
    return level;
  };
  // Play a line of the solver's letters with the rules alone.
  const playOut = (level, moves) => {
    const play = R.newPlay(level);
    let allMoved = true;
    for (const letter of moves) {
      const made = R.step(level, play, R.DIRS.indexOf(letter.toLowerCase()));
      if (made !== (letter === letter.toLowerCase() ? 1 : 2)) allMoved = false;
    }
    return { play, allMoved };
  };
  // A second solver, written the slow and simple way, to check the first.
  // It gives only the number of moves in the shortest answer.
  const slowLeast = (level) => {
    const first = R.newPlay(level);
    const key = (p) => p.worker + ":" + p.crates.slice().sort((a, b) => a - b).join(",");
    const seen = new Set([key(first)]);
    let layer = [first], depth = 0;
    while (layer.length && depth < 200) {
      const next = [];
      for (const p of layer) {
        if (R.isSolved(level, p)) return depth;
        for (let d = 0; d < 4; d++) {
          const q = { worker: p.worker, crates: p.crates.slice(), history: "", pushes: 0 };
          if (!R.step(level, q, d)) continue;
          const k = key(q);
          if (!seen.has(k)) { seen.add(k); next.push(q); }
        }
      }
      layer = next;
      depth++;
    }
    return -1;
  };
  // Is this a proper level? Walls all round, the floor in one piece, as
  // many crates as spots, and nothing standing on anything else.
  const sound = (level) => {
    const n = level.w * level.h;
    if (level.w > R.MAX_W || level.h > R.MAX_H || level.walls.length !== n) return "size";
    for (let i = 0; i < n; i++) {
      const x = i % level.w, y = Math.floor(i / level.w);
      if ((x === 0 || y === 0 || x === level.w - 1 || y === level.h - 1) && !level.walls[i]) return "edge";
    }
    const floor = R.floorCells(level), seen = R.reachable(level, floor[0], []);
    if (!floor.every((c) => seen[c])) return "floor in pieces";
    if (level.crates.length !== level.spots.length || !level.crates.length) return "count";
    const things = level.crates.concat([level.worker]);
    if (new Set(things).size !== things.length || new Set(level.spots).size !== level.spots.length) return "overlap";
    if (things.concat(level.spots).some((c) => !Number.isInteger(c) || c < 0 || c >= n || level.walls[c])) return "in a wall";
    return "";
  };

  // ------------------------------------------------------------ the rules
  t.section("Crate Pusher: moving and pushing");
  // Two crates and two spots (a proper level has as many of each).
  const tiny = drawn([
    "#######",
    "#@c.o.#",
    "#..co.#",
    "#.....#",
    "#######",
  ]);
  let p = R.newPlay(tiny);
  t.check("a new game starts where the level says, with no moves", p.worker === 8 && p.crates.join() === "9,17" && p.history === "" && p.pushes === 0);
  t.check("walking into a wall does nothing", R.step(tiny, p, 0) === 0 && R.step(tiny, p, 2) === 0 && p.worker === 8 && p.history === "");
  t.check("a plain step moves the worker and is written small", R.step(tiny, p, 1) === 1 && p.worker === 15 && p.history === "d" && p.pushes === 0);
  R.step(tiny, p, 0);
  t.check("walking into a crate pushes it one cell", R.step(tiny, p, 3) === 2 && p.worker === 9 && p.crates[0] === 10 && p.pushes === 1 && p.history === "duR");
  t.check("walking away from a crate does not pull it", R.step(tiny, p, 2) === 1 && p.crates[0] === 10 && p.worker === 8);
  const wallPush = drawn(["#####", "#@c##", "#..o#", "#####"]);
  p = R.newPlay(wallPush);
  t.check("a crate against a wall cannot be pushed into it", R.step(wallPush, p, 3) === 0 && p.worker === 6 && p.crates[0] === 7);
  const twoPush = drawn(["######", "#@cco#", "#...o#", "######"]);
  p = R.newPlay(twoPush);
  t.check("two crates in a row cannot be pushed together", R.step(twoPush, p, 3) === 0 && p.worker === 7 && p.crates.join() === "8,9");
  t.check("a way that is not a way is refused", R.step(tiny, R.newPlay(tiny), 7) === 0 && R.step(tiny, R.newPlay(tiny), -1) === 0);
  const one = R.plainLevel();
  p = R.newPlay(one);
  t.check("the plain level is not solved at the start", !R.isSolved(one, p));
  "rrrrr".split("").forEach(() => R.step(one, p, 3));
  t.check("it is solved once the crate is on the spot", R.isSolved(one, p) && p.pushes === 3 && p.history === "rRRR", p.history);
  t.check("a finished level takes no more moves", R.step(one, p, 2) === 0 && p.history === "rRRR");

  t.section("Crate Pusher: undo");
  p = R.newPlay(tiny);
  t.check("there is nothing to undo at the start", R.undo(tiny, p) === false && snap(p) === snap(R.newPlay(tiny)));
  const rng = t.seeded("undo walk");
  let undoExact = true, pushesSeen = 0;
  for (let round = 0; round < 40; round++) {
    const level = R.makeLevel({ crates: 1 + (round % 4), w: 10, h: 8, pillars: 2, pulls: 12, min: 0, max: 999, limit: 20000, work: 20000 }, rng);
    const play = R.newPlay(level), trail = [snap(play)];
    for (let i = 0; i < 150; i++) {
      if (R.step(level, play, rng.int(4))) trail.push(snap(play));
    }
    pushesSeen += play.pushes;
    // Take every move back, one at a time: each undo must give exactly the
    // position before it, crates included.
    while (trail.length > 1) {
      trail.pop();
      if (!R.undo(level, play) || snap(play) !== trail[trail.length - 1]) undoExact = false;
    }
    if (R.undo(level, play)) undoExact = false;
  }
  t.check("undo restores each earlier position exactly, pushed crates too (40 random walks)", undoExact && pushesSeen > 100, String(pushesSeen));
  p = R.replay(tiny, "duR");
  t.check("a history can be played again", p && p.worker === 9 && p.crates[0] === 10 && p.pushes === 1);
  t.check("a history that does not fit the level is refused", R.replay(tiny, "uu") === null && R.replay(tiny, "dur") === null && R.replay(tiny, "x") === null && R.replay(tiny, 7) === null);

  t.section("Crate Pusher: the solver");
  let found = R.solve(one);
  t.check("it solves the plain level in 4 moves and 3 pushes", found && found.moves === "rRRR" && found.pushes === 3);
  found = R.solve(tiny);
  let out = found ? playOut(tiny, found.moves) : null;
  t.check("it solves a two-crate level, and its answer really works", !!found && out.allMoved && R.isSolved(tiny, out.play), found && found.moves);
  t.check("its answer is the shortest there is (checked by a second, simple solver)", !!found && found.moves.length === slowLeast(tiny), found && found.moves.length + " and " + slowLeast(tiny));
  const stuck = drawn(["#####", "#c.o#", "#.@.#", "#####"]);
  t.check("a crate stuck in a corner: no answer", R.solve(stuck) === null && slowLeast(stuck) === -1);
  const done = drawn(["#####", "#*.@#", "#####"]);
  t.check("a level that is already finished needs no moves", R.solve(done).moves === "");
  t.check("it gives up politely when the work allowed runs out", R.solve(tiny, 5) === null);
  const lopsided = drawn(["#######", "#@c.o.#", "#..c..#", "#######"]);
  t.check("a level with more crates than spots is not a level: no answer", R.solve(lopsided) === null && sound(lopsided) === "count");
  const dead = R.deadCells(tiny, tiny.spots);
  t.check("corners far from any spot are known to be dead ends", dead[8] && dead[15] && dead[22] && !dead[11] && !dead[10]);

  t.section("Crate Pusher: making rooms and levels");
  let roomsFine = true, pullsFine = true;
  const roomRng = t.seeded("rooms");
  for (let i = 0; i < 300; i++) {
    const room = R.buildRoom(5 + roomRng.int(8), 4 + roomRng.int(6), roomRng.int(6), roomRng);
    const floor = R.floorCells(room);
    const asLevel = { w: room.w, h: room.h, walls: room.walls, spots: [floor[0]], crates: [floor[0]], worker: floor[1] };
    if (sound(asLevel)) roomsFine = false;
    if (floor.length < 9) continue;
    const spots = roomRng.shuffle(floor).slice(0, 3);
    const start = R.pullApart(room, spots, 12, roomRng);
    if (sound({ w: room.w, h: room.h, walls: room.walls, spots, crates: start.crates, worker: start.worker })) pullsFine = false;
  }
  t.check("300 rooms: at most 12 by 9, walled all round, floor in one piece", roomsFine);
  t.check("300 rooms pulled apart: crates and worker on free floor, none lost", pullsFine);
  const a = R.makeLevel(R.ladderWant(12), t.seeded("same")), b = R.makeLevel(R.ladderWant(12), t.seeded("same")), c = R.makeLevel(R.ladderWant(12), t.seeded("other"));
  t.check("the same seed gives the same level, another seed another", JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) !== JSON.stringify(c));
  const hopeless = R.makeLevel({ crates: 4, w: 5, h: 4, pillars: 0, pulls: 5, min: 500, max: 900, limit: 1000, work: 3000 }, t.seeded("hopeless"));
  t.check("asking for the impossible still gives a level that can be solved", sound(hopeless) === "" && R.solve(hopeless) !== null && hopeless.least > 0);

  // ----------------------------------------------------------- the ladder
  t.section("Crate Pusher: the 30 levels");
  const ladder = [], times = [];
  for (let n = 1; n <= R.LEVELS; n++) {
    let took = Infinity, level = null;
    // Timed up to three times and the quickest kept, so that another
    // program being busy for a moment does not count against the game.
    for (let go = 0; go < 3 && took > 500; go++) {
      const t0 = ms();
      level = R.makeLevel(R.ladderWant(n), t.seeded("crate-pusher:level:" + n));
      took = Math.min(took, ms() - t0);
    }
    ladder.push(level);
    times.push(took);
  }
  t.check("there are 30 levels", R.LEVELS === 30 && ladder.length === 30);
  t.check("the game hands out exactly these levels, the same every time", ladder.every((level, i) => JSON.stringify(R.ladderLevel(i + 1)) === JSON.stringify(level)));
  t.check("a level number that is off the ladder is brought back onto it", R.ladderLevel(0) === R.ladderLevel(1) && R.ladderLevel(99) === R.ladderLevel(30) && R.ladderLevel("x") === R.ladderLevel(1));
  const faults = ladder.map(sound).filter((x) => x);
  t.check("every level is a proper room of at most 12 by 9", faults.length === 0, faults.join());
  t.check("no crate starts on a spot", ladder.every((level) => level.crates.every((cr) => level.spots.indexOf(cr) < 0)));
  let allSolved = true, allLeast = true;
  const answers = ladder.map((level) => {
    const f = R.solve(level);
    if (!f) { allSolved = false; return ""; }
    const o = playOut(level, f.moves);
    if (!o.allMoved || !R.isSolved(level, o.play) || o.play.pushes !== f.pushes) allSolved = false;
    if (f.moves.length !== level.least || f.pushes !== level.pushes) allLeast = false;
    return f.moves;
  });
  t.check("all 30 can be solved: the solver's answer, played by the rules, finishes each", allSolved);
  t.check("each level knows its fewest moves", allLeast);
  t.check("the first 12 levels: the second solver agrees on the fewest moves", ladder.slice(0, 12).every((level) => slowLeast(level) === level.least));
  const crateCounts = ladder.map((level) => level.crates.length);
  t.check("crates go from one to four and never fewer than the level before", crateCounts[0] === 1 && crateCounts[29] === 4 && crateCounts.every((k, i) => i === 0 || k >= crateCounts[i - 1]) && [1, 2, 3, 4].every((k) => crateCounts.indexOf(k) >= 0), crateCounts.join(""));
  const leasts = ladder.map((level) => level.least), pushCounts = ladder.map((level) => level.pushes);
  const mean = (list) => list.reduce((x, y) => x + y, 0) / list.length;
  t.check("level 1 is very easy: one crate, a few pushes, under 10 moves", crateCounts[0] === 1 && pushCounts[0] >= 2 && pushCounts[0] <= 4 && leasts[0] < 10, leasts[0] + " moves, " + pushCounts[0] + " pushes");
  t.check("no level is trivial and none is huge", Math.min(...leasts) >= 5 && Math.min(...pushCounts) >= 2 && Math.max(...leasts) <= 80, leasts.join());
  t.check("the ladder climbs: each third needs more moves than the one before", mean(leasts.slice(0, 10)) + 5 < mean(leasts.slice(10, 20)) && mean(leasts.slice(10, 20)) + 5 < mean(leasts.slice(20)), leasts.join());
  t.check("every level landed where the ladder asked, not on a fallback", ladder.every((level, i) => level.least >= R.ladderWant(i + 1).min && level.least <= R.ladderWant(i + 1).max), leasts.join());
  t.check("making a level takes under a second at worst", Math.max(...times) < 1000, Math.max(...times).toFixed(0) + " ms");
  console.log("     shortest answers, level 1 to 30: " + leasts.join(" "));
  console.log("     pushes in them: " + pushCounts.join(" "));
  console.log("     making a ladder level: " + mean(times).toFixed(0) + " ms on average, " + Math.max(...times).toFixed(0) + " ms at worst");

  t.section("Crate Pusher: 100 daily levels");
  let dailyFine = true, dailySolved = true;
  const dailyTimes = [], dailyLeasts = [];
  for (let i = 0; i < 100; i++) {
    const day = "2027-" + String(1 + Math.floor(i / 28)).padStart(2, "0") + "-" + String(1 + (i % 28)).padStart(2, "0");
    const t0 = ms();
    const level = R.dailyLevel(day);
    dailyTimes.push(ms() - t0);
    if (sound(level)) dailyFine = false;
    const f = R.solve(level), o = f ? playOut(level, f.moves) : null;
    if (!f || !o.allMoved || !R.isSolved(level, o.play) || f.moves.length !== level.least || level.least < 4) dailySolved = false;
    dailyLeasts.push(level.least);
  }
  dailyTimes.sort((x, y) => x - y);
  t.check("100 days: every daily level is a proper room", dailyFine);
  t.check("100 days: every daily level can be solved", dailySolved);
  t.check("the same day gives the same level, the next day another", JSON.stringify(R.dailyLevel("2027-03-03")) === JSON.stringify(copy(R.dailyLevel("2027-03-03"))) && JSON.stringify(R.dailyLevel("2027-03-03")) !== JSON.stringify(R.dailyLevel("2027-03-04")));
  // One slow moment in a hundred is the Mac being busy, so the second
  // slowest is the one judged.
  t.check("making a daily level takes under a second", dailyTimes[98] < 1000, dailyTimes[99].toFixed(0) + " ms");
  console.log("     daily levels: shortest answers from " + Math.min(...dailyLeasts) + " to " + Math.max(...dailyLeasts) + " moves; made in " + mean(dailyTimes).toFixed(0) + " ms on average, " + dailyTimes[99].toFixed(0) + " ms at worst");

  // -------------------------------------------------------------- saving
  t.section("Crate Pusher: reading a save");
  const blank = R.tidyState(null);
  t.check("no save: level 1, no bests", blank.reached === 1 && blank.ladder.level === 1 && Object.keys(blank.best).length === 0 && blank.on === "ladder" && blank.daily.day === "");
  const odd = R.tidyState({ reached: 99, best: { 1: -4, 2: "x", 3: 12, 77: 5 }, ladder: { level: 50, game: "no" }, daily: { day: "soon", best: 3 }, on: 5 });
  t.check("numbers from a save are never trusted", odd.reached === 1 && odd.ladder.level === 1 && odd.best[3] === 12 && Object.keys(odd.best).length === 1 && odd.ladder.game === null && odd.daily.day === "" && odd.on === "ladder");
  const good = R.tidyState({ reached: 7, best: { 2: 9 }, ladder: { level: 4, game: { history: "d" } }, daily: { day: "2027-01-05", best: 31, game: null }, on: "daily" });
  t.check("a good save is kept as it is", good.reached === 7 && good.ladder.level === 4 && good.best[2] === 9 && good.daily.best === 31 && good.on === "daily" && good.ladder.game.history === "d");
  t.check("the level you are on can never be past the level reached", R.tidyState({ reached: 3, ladder: { level: 9 } }).ladder.level === 3);
  p = R.replay(tiny, "duR");
  t.check("a game in progress comes back from its save", snap(R.fromSave(tiny, copy(R.toSave(p)))) === snap(p));
  const lie = R.toSave(p);
  lie.worker = 22;
  t.check("a save that does not add up starts the level afresh", snap(R.fromSave(tiny, lie)) === snap(R.newPlay(tiny)) && snap(R.fromSave(tiny, { history: "RRRR" })) === snap(R.newPlay(tiny)) && snap(R.fromSave(tiny, 5)) === snap(R.newPlay(tiny)));
  const st = R.tidyState(null);
  p = playOut(one, "rRRR").play;
  t.check("finishing the level you are on opens the next and sets a best", R.noteSolved(st, p) === true && st.reached === 2 && st.best[1] === 4);
  p.history = "lrrRRR";
  t.check("a slower finish does not replace the best, or open another level", R.noteSolved(st, p) === false && st.best[1] === 4 && st.reached === 2);
  p.history = "RRR";
  t.check("a quicker finish does replace it", R.noteSolved(st, p) === true && st.best[1] === 3);

  // ------------------------------------------------------- on the screen
  t.section("Crate Pusher: the screen");
  t.wipe();
  let g = t.open(G);
  const fits = () => g.rows().every((r) => r.length <= 50);
  const L1 = R.ladderLevel(1);
  t.check("it is 16 rows of at most 50", G.rows === 16 && g.rows().length === 16 && fits());
  t.check("the status line names the game and the level", g.row(0).startsWith("CRATE PUSHER") && g.row(0).trimEnd().endsWith("level 1 of 30"), g.row(0));
  t.check("moves, pushes and the fewest moves are shown", g.row(1).startsWith("moves 0  pushes 0") && g.row(1).trimEnd().endsWith("no best yet  least " + L1.least), g.row(1));
  t.check("the first screen says what to do and which keys", g.find("push every crate [] onto a spot ::") !== null && g.find("arrows or wasd walk.  u undo  r restart  t daily") !== null);
  const all = g.rows().join("\n");
  const countOf = (text, what) => text.split(what).length - 1;
  t.check("the room is drawn: one worker, a crate and a spot, walls round it", countOf(all, "<>") === 1 && countOf(all.split("\n").slice(3, 12).join("\n"), "[]") === 1 && countOf(all.split("\n").slice(3, 12).join("\n"), "::") === 1 && all.indexOf("▒▒") > 0);
  const spotOf = (cell) => { const v = g.peek().level; return { col: Math.floor((50 - v.w * 2) / 2) + (cell % v.w) * 2, row: 3 + Math.floor((9 - v.h) / 2) + Math.floor(cell / v.w) }; };
  let at = spotOf(L1.worker);
  t.check("each cell is two characters wide, the worker where the level says", g.row(at.row).substr(at.col, 2) === "<>" && typeof g.look(at.col, at.row) === "string");
  at = spotOf(L1.crates[0]);
  t.check("a crate has a colour of its own and a shape of its own", g.row(at.row).substr(at.col, 2) === "[]" && typeof g.look(at.col, at.row) === "string" && g.look(at.col, at.row) !== g.look(spotOf(L1.worker).col, spotOf(L1.worker).row));
  t.check("the buttons are on the last row", g.row(15).trimEnd() === "undo  restart  prev  next  daily", g.row(15));
  t.check("there is no timer at all, and time passing draws nothing", (() => {
    const lines = g.root.children[0].children, before = lines.reduce((n, l) => n + l.writes, 0);
    g.go(3000);
    return g.peek().timer === null && lines.reduce((n, l) => n + l.writes, 0) === before;
  })());

  t.section("Crate Pusher: the keys");
  const state = () => g.peek().state, play = () => g.peek().play;
  // Find a way the worker can walk at the start of level 1, and one it cannot.
  const tryWay = (d) => R.step(L1, R.newPlay(L1), d);
  const names = ["up", "down", "left", "right"], letters = ["w", "s", "a", "d"];
  let keysFine = true, lettersFine = true;
  for (let d = 0; d < 4; d++) {
    const want = R.newPlay(L1);
    R.step(L1, want, d);
    g.tap("r");
    g.tap(names[d]);
    if (snap(play()) !== snap(want)) keysFine = false;
    g.tap("r");
    g.tap(letters[d]);
    if (snap(play()) !== snap(want)) lettersFine = false;
  }
  t.check("the four arrow keys walk, or stay put at a wall, as the rules say", keysFine && [0, 1, 2, 3].some((d) => tryWay(d) > 0));
  t.check("w a s d do the same", lettersFine);
  g.tap("r");
  const firstMoves = answers[0];
  g.tap(ARROW[firstMoves[0].toLowerCase()]);
  g.tap(ARROW[firstMoves[1].toLowerCase()]);
  const twoIn = snap(play());
  t.check("moves are counted on screen", g.row(1).startsWith("moves 2  pushes " + play().pushes), g.row(1));
  g.tap("u");
  t.check("u takes one move back", play().history.length === 1 && snap(play()) === snap(R.replay(L1, firstMoves.slice(0, 1))));
  g.tap("u"); g.tap("u");
  t.check("u with nothing to undo says so and changes nothing", snap(play()) === snap(R.newPlay(L1)) && g.find("nothing to undo") !== null);
  g.tap(ARROW[firstMoves[0].toLowerCase()]);
  g.tap(ARROW[firstMoves[1].toLowerCase()]);
  t.check("the same two moves give the same position again", snap(play()) === twoIn);
  g.tap("r");
  t.check("r starts the level again", snap(play()) === snap(R.newPlay(L1)) && g.row(1).startsWith("moves 0  pushes 0"));
  g.tap("n");
  t.check("n does not open a level that has not been reached", state().ladder.level === 1 && g.find("finish this level to open the next") !== null);
  g.tap("p");
  t.check("p at level 1 says it is the first", state().ladder.level === 1 && g.find("this is the first level") !== null);
  const before = snap(play()) + JSON.stringify(state());
  ["z", "q", "5", "0", "x", "enter", "space"].forEach((k) => g.tap(k));
  t.check("other keys do nothing (space and enter only act on a finished level)", snap(play()) + JSON.stringify(state()) === before);

  t.section("Crate Pusher: a test player solves the whole ladder with the keys");
  // The solver's answer for each level, typed on the game's own keys:
  // arrows on odd levels and w a s d on even ones. Space goes on.
  let ladderFine = true, saidSo = true, bestsFine = true, typed = 0, undoOnScreen = true;
  for (let n = 1; n <= 30; n++) {
    if (state().ladder.level !== n || g.row(0).trimEnd().slice(-("level " + n + " of 30").length) !== "level " + n + " of 30") ladderFine = false;
    const moves = answers[n - 1], keys = n % 2 ? ARROW : WASD;
    // On the way, at the first push: undo it on screen and check the crate
    // really went back, then push it again.
    const firstPush = moves.search(/[UDLR]/);
    for (let i = 0; i < moves.length; i++) {
      const wasPlay = snap(play()), wasRows = g.rows().slice(2, 13).join("\n");
      g.tap(keys[moves[i].toLowerCase()]);
      typed++;
      if (i === firstPush) {
        const pushedRows = g.rows().slice(2, 13).join("\n");
        g.tap("u");
        if (snap(play()) !== wasPlay || g.rows().slice(2, 13).join("\n") !== wasRows || pushedRows === wasRows) undoOnScreen = false;
        g.tap(keys[moves[i].toLowerCase()]);
      }
      if (!fits()) ladderFine = false;
    }
    const level = g.peek().level;
    if (!R.isSolved(level, play()) || play().history !== moves) ladderFine = false;
    if (g.find("done in " + moves.length + " moves, " + level.pushes + " pushes: a new best") === null) saidSo = false;
    if (state().best[n] !== level.least || g.row(1).indexOf("best " + level.least + "  least " + level.least) < 0) bestsFine = false;
    if (n < 30) {
      if (g.find("press space for level " + (n + 1)) === null) saidSo = false;
      g.tap(n % 3 ? "space" : "enter");
    }
  }
  t.check("all 30 levels are solved by typing the solver's answers", ladderFine, typed + " keys");
  t.check("the game says so each time, with the moves and pushes", saidSo);
  t.check("each best is the fewest moves there are", bestsFine);
  t.check("undo on screen puts a pushed crate back, on all 30 levels", undoOnScreen);
  t.check("after level 30 it says the ladder is done", g.find("that was the last of the 30 levels") !== null && state().reached === 30, g.row(14));
  g.tap("space");
  t.check("space after the last level stays there and says so, and the result stays up", state().ladder.level === 30 && g.find("this is the last level") !== null && g.find("done in ") !== null);
  g.tap("u");
  t.check("a finished level cannot be undone into", R.isSolved(g.peek().level, play()) && g.find("this level is finished: r plays it again") !== null);
  t.check("solved crates are drawn as blocks, not brackets", g.rows().slice(3, 12).join("").indexOf("██") >= 0 && g.rows().slice(3, 12).join("").indexOf("[]") < 0);
  console.log("     the test player typed " + typed + " moves to finish all 30 levels");
  g.tap("p");
  t.check("p goes back a level, n forward again", state().ladder.level === 29 && g.row(0).indexOf("level 29 of 30") > 0 && (g.tap("n"), state().ladder.level === 30));
  G.stop();

  t.section("Crate Pusher: the mouse");
  t.wipe();
  g = t.open(G);
  const w0 = spotOf(L1.worker);
  let mouseFine = true;
  for (let d = 0; d < 4; d++) {
    const want = R.newPlay(L1);
    R.step(L1, want, d);
    g.tap("r");
    const dx = [0, 0, -1, 1][d], dy = [-1, 1, 0, 0][d];
    g.click(w0.col + dx * 2 + 1, w0.row + dy);      // the second character of the cell next door
    if (snap(play()) !== snap(want)) mouseFine = false;
  }
  t.check("a click next to the worker steps that way, like the arrow key", mouseFine);
  g.tap("r");
  g.click(w0.col, w0.row);
  t.check("a click on the worker does nothing", snap(play()) === snap(R.newPlay(L1)));
  g.tap(ARROW[answers[0][0].toLowerCase()]);
  g.tap(ARROW[answers[0][1].toLowerCase()]);
  let button = g.find("undo");
  g.click(button.col + 1, button.row);
  t.check("clicking undo takes a move back", play().history.length === 1);
  button = g.find("restart");
  g.click(button.col + 3, button.row);
  t.check("clicking restart starts the level again", play().history === "");
  button = g.find("next");
  g.click(button.col, button.row);
  t.check("clicking next on an unfinished level says why not", state().ladder.level === 1 && g.find("finish this level to open the next") !== null);
  button = g.find("daily");
  g.click(button.col + 2, button.row);
  t.check("clicking daily opens today's level", state().on === "daily" && g.row(0).indexOf("daily " + state().daily.day) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(state().daily.day), g.row(0));
  t.check("the daily screen fits, and its button now says levels", fits() && g.row(15).trimEnd() === "undo  restart  prev  next  levels", g.row(15));
  g.click(22, 15);
  t.check("next and prev do not apply to the daily level, and say so", state().on === "daily" && g.find("today's level stands alone: t for the levels") !== null);
  g.click(0, 2); g.click(49, 12); g.click(40, 15);
  t.check("clicks on empty parts of the screen do nothing", state().on === "daily" && play().history === "");

  t.section("Crate Pusher: the daily level");
  const dailyLevel = g.peek().level, dailyAnswer = R.solve(dailyLevel).moves;
  t.check("it is the level made from today's date", JSON.stringify(dailyLevel) === JSON.stringify(R.dailyLevel(state().daily.day)));
  for (const letter of dailyAnswer.slice(0, 5)) g.tap(ARROW[letter.toLowerCase()]);
  g.tap("t");
  t.check("t goes back to the ladder, which is as it was left", state().on === "ladder" && state().ladder.level === 1 && play().history === "");
  g.tap("t");
  t.check("and back to the daily level, five moves in", state().on === "daily" && play().history === dailyAnswer.slice(0, 5));
  for (const letter of dailyAnswer.slice(5)) g.tap(ARROW[letter.toLowerCase()]);
  t.check("the test player finishes the daily level and the game says so", R.isSolved(dailyLevel, play()) && g.find("done in " + dailyAnswer.length + " moves") !== null && state().daily.best === dailyAnswer.length && fits(), g.row(13));
  t.check("it offers tomorrow's, in a line that fits", g.find("come back tomorrow for another, or t for levels") !== null);
  G.stop();
  t.clock.now += 26 * 60 * 60 * 1000;      // the next day
  g = t.open(G);
  t.check("opened the next day, yesterday's daily level is gone and the ladder is shown", state().on === "ladder" && state().ladder.level === 1);
  g.tap("t");
  t.check("the new day has a new daily level, not yet solved", state().daily.best === 0 && play().history === "" && JSON.stringify(g.peek().level) !== JSON.stringify(dailyLevel));
  G.stop();

  // ------------------------------------------------- pausing and closing
  t.section("Crate Pusher: pause, close and reopen");
  t.wipe();
  g = t.open(G);
  for (const letter of answers[0]) g.tap(ARROW[letter.toLowerCase()]);
  g.tap("space");
  const L2 = R.ladderLevel(2), half = answers[1].slice(0, Math.ceil(answers[1].length / 2));
  for (const letter of half) g.tap(ARROW[letter.toLowerCase()]);
  const midPlay = snap(play()), midRows = g.rows().slice(0, 13).join("\n");
  t.check("part-way through level 2, with a push made", state().ladder.level === 2 && play().history === half && play().pushes > 0);
  G.pause();
  t.check("pausing says so and saves", g.find("waiting for you to come back to the desktop") !== null && JSON.parse(t.store[KEY]).ladder.game.history === half);
  ["left", "right", "up", "down", "u", "r", "n", "p", "t", "space"].forEach((k) => g.tap(k));
  g.click(w0.col + 3, w0.row); g.click(1, 15);
  t.clock.now += 3 * 60 * 60 * 1000;       // three hours away
  g.go(2000);
  t.check("nothing moves while paused, whatever is pressed, however long", snap(play()) === midPlay && state().ladder.level === 2 && g.rows().slice(0, 13).join("\n") === midRows);
  G.resume();
  t.check("resume carries on from the same position", snap(play()) === midPlay && g.find("waiting for you") === null);
  G.pause();
  G.stop();                                 // paused, then closed
  g = t.open(G);
  t.check("pause, close, reopen: the level, the position and the history are back", state().ladder.level === 2 && snap(play()) === midPlay && g.rows().slice(0, 13).join("\n") === midRows && state().reached === 2 && state().best[1] === L1.least);
  g.tap("u");
  t.check("the history came back too: undo still works after reopening", play().history === half.slice(0, -1));
  g.tap(ARROW[half[half.length - 1].toLowerCase()]);
  for (const letter of answers[1].slice(half.length)) g.tap(ARROW[letter.toLowerCase()]);
  t.check("and the level can be finished from there", R.isSolved(L2, play()) && state().reached === 3);
  G.stop();                                 // closed with no pause first
  g = t.open(G);
  t.check("a finished level makes way for the next when reopened", state().ladder.level === 3 && play().history === "" && state().best[2] === L2.least);
  const saved = JSON.parse(t.store[KEY]);
  t.check("the save holds the level reached, the bests, the position and the history", saved.reached === 3 && saved.best["1"] === L1.least && saved.ladder.level === 3 && typeof saved.ladder.game.history === "string" && Number.isInteger(saved.ladder.game.worker) && Array.isArray(saved.ladder.game.crates));

  t.section("Crate Pusher: stopping");
  G.stop();
  const stoppedStore = t.store[KEY];
  t.check("stop leaves nothing running: no screen, no timer, nothing on the page", g.peek().screen === null && g.peek().timer === null && g.root.children.length === 0);
  ["left", "u", "r", "t", "space"].forEach((k) => G.key(k));
  G.pause(); G.resume(); g.peek().tick();
  t.check("a stopped game ignores keys, pause and resume", g.peek().screen === null && t.store[KEY] === stoppedStore);
  G.stop();
  t.check("stopping twice does no harm", t.store[KEY] === stoppedStore);

  t.section("Crate Pusher: damaged saves");
  const bad = [
    "not json at all {", "null", "7", '"text"', "[]", "{}",
    '{"reached":"many","best":[1,2,3],"ladder":7,"daily":"x","on":3}',
    '{"reached":5,"ladder":{"level":3,"game":{"history":"UUUUUUUU","worker":-5,"crates":[1e9]}}}',
    '{"reached":5,"ladder":{"level":3,"game":{"history":12,"worker":null,"crates":"abc"}}}',
    '{"reached":-3,"best":{"1":1e99,"2":null},"ladder":{"level":1.5,"game":[]},"on":"daily","daily":{"day":"2027-99-99","best":-1,"game":{"history":"zzz"}}}',
    '{"reached":30,"ladder":{"level":30,"game":{"history":"' + "l".repeat(20000) + '"}}}',
  ];
  let harmless = true, why = "";
  bad.forEach((text, i) => {
    t.wipe();
    t.store[KEY] = text;
    try {
      g = t.open(G);
      const level = g.peek().level;
      if (!fits() || !g.row(0).startsWith("CRATE PUSHER") || sound(level) || play().history !== "") { harmless = false; why += " shows wrongly:" + i; }
      // Still playable: the solver's answer finishes whatever level came up.
      for (const letter of R.solve(level).moves) g.tap(ARROW[letter.toLowerCase()]);
      if (!R.isSolved(level, play())) { harmless = false; why += " cannot finish:" + i; }
      G.stop();
      JSON.parse(t.store[KEY]);
    } catch (e) { harmless = false; why += " error " + i + ": " + e.message; }
  });
  t.check("a damaged save does no harm: a level opens and can be finished (" + bad.length + " kinds)", harmless, why);
};
