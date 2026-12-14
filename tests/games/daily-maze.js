// The checks for Daily Maze.
module.exports = async function (t) {
  const { dailyMaze: G } = await t.load("arcade/games/daily-maze.js");
  const random = await t.load("arcade/random.js");
  const R = G.rules;
  const KEY = "dailyMazeState_v1";
  const DIRS = ["up", "down", "left", "right"];
  const BACK = { up: "down", down: "up", left: "right", right: "left" };
  const median = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  // The pretend time at a given hour of a given day in January 2027, by this
  // Mac's own clock, so that "today" is the same wherever the checks run.
  const at = (dayOfMonth, hour, minute = 0) => new Date(2027, 0, dayOfMonth, hour, minute, 0).getTime();
  const stamp = (dayOfMonth) => "2027-01-" + String(dayOfMonth).padStart(2, "0");

  // How many cells can be reached from the first, and how many openings
  // there are. A maze with every cell reached and one opening fewer than it
  // has cells has exactly one route between any two cells.
  const measure = (m) => {
    const n = m.w * m.h, seen = new Array(n).fill(false), queue = [0];
    let openings = 0, odd = false;
    seen[0] = true;
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q], x = c % m.w, y = Math.floor(c / m.w);
      DIRS.forEach((dir) => {
        if (!R.canGo(m, x, y, dir)) return;
        const to = (y + R.STEPS[dir][1]) * m.w + x + R.STEPS[dir][0];
        if (!R.canGo(m, to % m.w, Math.floor(to / m.w), BACK[dir])) odd = true;   // open one way only
        if (dir === "right" || dir === "down") openings++;
        if (!seen[to]) { seen[to] = true; queue.push(to); }
      });
    }
    for (let i = 0; i < n; i++) {
      if ((m.east[i] !== 0 && m.east[i] !== 1) || (m.south[i] !== 0 && m.south[i] !== 1)) odd = true;
      if ((i % m.w === m.w - 1 && m.east[i] === 1) || (i >= n - m.w && m.south[i] === 1)) odd = true;   // an opening off the edge
    }
    return { reached: queue.length, openings, odd };
  };
  // The test player: left hand on the wall until it is out.
  const follow = (m) => {
    const walk = R.newWalk(m);
    let facing = "right", steps = 0, turns = 0;
    while (!walk.done && steps < 4 * m.w * m.h) {
      const dir = R.leftHand(m, walk.x, walk.y, facing);
      if (dir !== facing) turns++;
      R.move(m, walk, dir);
      facing = dir;
      steps++;
    }
    return { walk, steps, turns };
  };
  const turnsIn = (path) => path.filter((d, i) => i === 0 || d !== path[i - 1]).length;

  // ------------------------------------------------------------ the mazes
  t.section("Daily Maze: the mazes");
  const first = R.newMaze(t.seeded("one"));
  t.check("a maze is 24 by 12 cells", R.WIDE === 24 && R.HIGH === 12 && first.w === 24 && first.h === 12 && first.east.length === 288 && first.south.length === 288);
  t.check("the same seed gives the same maze, another seed another", JSON.stringify(R.newMaze(t.seeded("one"))) === JSON.stringify(first) && JSON.stringify(R.newMaze(t.seeded("two"))) !== JSON.stringify(first));
  let allReached = true, allTrees = true, noneOdd = true, allSolved = true, allFollowed = true, withinTwice = true;
  const lengths = [], solveMs = [], followSteps = [], followMs = [];
  for (let i = 0; i < 200; i++) {
    const m = R.newMaze(t.seeded("maze " + i)), n = m.w * m.h, got = measure(m);
    if (got.reached !== n) allReached = false;
    if (got.openings !== n - 1) allTrees = false;
    if (got.odd) noneOdd = false;
    const path = R.solve(m), walk = R.newWalk(m);
    if (path) path.forEach((dir) => { if (!R.move(m, walk, dir)) allSolved = false; });
    if (!path || !walk.done || walk.x !== m.w - 1 || walk.y !== m.h - 1) allSolved = false;
    if (path) { lengths.push(path.length); solveMs.push(path.length * 60 + turnsIn(path) * 170); }
    const f = follow(m);
    if (!f.walk.done) allFollowed = false;
    if (f.steps > 2 * (n - 1)) withinTwice = false;
    followSteps.push(f.steps); followMs.push(f.steps * 60 + f.turns * 170);
  }
  t.check("200 mazes: every cell can be reached", allReached);
  t.check("200 mazes: exactly one route between any two cells", allTrees && allReached);
  t.check("200 mazes: no opening leads off the edge or one way only", noneOdd);
  t.check("200 mazes: the solver finds the way out, and walking it gets there", allSolved);
  t.check("200 mazes: the left-hand player gets out", allFollowed);
  t.check("200 mazes: the left-hand player never needs more than twice round", withinTwice, String(Math.max(...followSteps)));
  console.log("     the shortest way out: " + Math.min(...lengths) + " to " + Math.max(...lengths) + " steps, usually " + median(lengths) + " (" + (median(solveMs) / 1000).toFixed(1) + "s at sliding pace, knowing the way)");
  console.log("     the left-hand player: " + Math.min(...followSteps) + " to " + Math.max(...followSteps) + " steps, usually " + median(followSteps) + " (" + (median(followMs) / 1000).toFixed(1) + "s at sliding pace)");
  t.check("the way out is never trivially short, and usually long", Math.min(...lengths) >= 36 && median(lengths) >= 60, Math.min(...lengths) + " / " + median(lengths));
  const small = R.newMaze(t.seeded("small"), 5, 3), smallGot = measure(small);
  t.check("other sizes work too", small.east.length === 15 && smallGot.reached === 15 && smallGot.openings === 14 && follow(small).walk.done);
  const far = R.solve(first, 3, 9, 20, 2), back = R.solve(first, 20, 2, 3, 9);
  t.check("the solver works between any two cells, both ways", far && back && far.length === back.length && far.slice().reverse().map((d) => BACK[d]).join() === back.join() && R.solve(first, 5, 5, 5, 5).length === 0);

  t.section("Daily Maze: the picture");
  const pic = R.picture(first);
  t.check("the picture is 25 rows of 49 characters", pic.length === 25 && pic.every((r) => r.length === 49));
  let agrees = true, cellsClear = true, cornersDrawn = true;
  for (let y = 0; y < first.h; y++) for (let x = 0; x < first.w; x++) {
    if (pic[2 * y + 1][2 * x + 1] !== " ") cellsClear = false;
    if ((pic[2 * y + 1][2 * x + 2] === " ") !== R.canGo(first, x, y, "right")) agrees = false;
    if ((pic[2 * y + 2][2 * x + 1] === " ") !== R.canGo(first, x, y, "down")) agrees = false;
    if ((pic[2 * y + 1][2 * x] === " ") !== R.canGo(first, x, y, "left")) agrees = false;
    if ((pic[2 * y][2 * x + 1] === " ") !== R.canGo(first, x, y, "up")) agrees = false;
  }
  for (let j = 0; j <= 24; j += 2) for (let i = 0; i <= 48; i += 2) if (pic[j][i] === " ") cornersDrawn = false;
  t.check("every wall in the picture is a wall in the maze, and every gap a way through", agrees && cellsClear);
  t.check("every corner has a line, and the outside wall has no gap", cornersDrawn && pic[0].indexOf(" ") < 0 && pic[24].indexOf(" ") < 0 && pic.every((r) => r[0] !== " " && r[48] !== " ") && pic[0][0] === "┌" && pic[0][48] === "┐" && pic[24][0] === "└" && pic[24][48] === "┘");
  t.check("only box lines are used", pic.every((r) => /^[ │─└┌├┘┴┐┤┬┼]+$/.test(r)));

  // ------------------------------------------------------------- the walk
  t.section("Daily Maze: walking and the clock");
  const way = R.solve(first), open0 = DIRS.filter((d) => R.canGo(first, 0, 0, d)), shut0 = DIRS.filter((d) => !R.canGo(first, 0, 0, d));
  let walk = R.newWalk(first);
  t.check("a walk starts in the top left with the clock at nothing", walk.x === 0 && walk.y === 0 && walk.ms === 0 && !walk.started && !walk.done && walk.trail.length === 288 && walk.trail.indexOf("1") === 0 && walk.trail.lastIndexOf("1") === 0);
  t.check("a step into a wall does nothing", shut0.length >= 2 && shut0.every((d) => R.move(first, walk, d) === false) && walk.x === 0 && walk.y === 0 && !walk.started && R.move(first, walk, "sideways") === false);
  R.addTime(walk, 500);
  t.check("the clock does not run before the first step", walk.ms === 0);
  t.check("a step through a gap moves the marker and starts the walk", R.move(first, walk, open0[0]) === true && walk.x + walk.y === 1 && walk.started && walk.trail.split("1").length - 1 === 2);
  R.addTime(walk, 500); R.addTime(walk, -40); R.addTime(walk, 0);
  t.check("then the clock runs", walk.ms === 500);
  walk = R.newWalk(first);
  way.slice(0, -1).forEach((d) => R.move(first, walk, d));
  R.addTime(walk, 1234);
  t.check("one step short of the X is not out", !walk.done && walk.trail.split("1").length - 1 === way.length);
  R.move(first, walk, way[way.length - 1]);
  R.addTime(walk, 999);
  t.check("reaching the X ends the walk and stops the clock", walk.done && walk.x === 23 && walk.y === 11 && walk.ms === 1234);
  t.check("after that the marker stays put", DIRS.every((d) => R.move(first, walk, d) === false) && walk.x === 23 && walk.y === 11);
  walk = R.newWalk(first); R.move(first, walk, open0[0]);
  R.addTime(walk, 1e12);
  t.check("the clock stops at 99:59.9", walk.ms === R.MOST_MS && R.timeText(walk.ms) === "99:59.9");
  t.check("times are written as minutes, seconds and tenths", R.timeText(0) === "0:00.0" && R.timeText(83400) === "1:23.4" && R.timeText(59999) === "0:59.9" && R.timeText(60000) === "1:00.0" && R.timeText(-5) === "0:00.0" && R.timeText(1e15) === "99:59.9");

  t.section("Daily Maze: days, the best time and days in a row");
  t.check("the day before", R.dayBefore("2027-01-15") === "2027-01-14" && R.dayBefore("2027-03-01") === "2027-02-28" && R.dayBefore("2028-03-01") === "2028-02-29" && R.dayBefore("2027-01-01") === "2026-12-31");
  t.check("the maze for a day is the daily one", JSON.stringify(R.mazeFor("2027-01-15")) === JSON.stringify(R.newMaze(random.daily("daily-maze", new Date(2027, 0, 15)))) && JSON.stringify(R.mazeFor("2027-01-15")) === JSON.stringify(R.newMaze(t.seeded("daily-maze:2027-01-15"))));
  t.check("another day, another maze", JSON.stringify(R.mazeFor("2027-01-15")) !== JSON.stringify(R.mazeFor("2027-01-16")));
  const m15 = R.mazeFor("2027-01-15"), m16 = R.mazeFor("2027-01-16");
  const finishIn = (state, maze, ms) => { R.restart(state, maze); const path = R.solve(maze); R.move(maze, state, path[0]); R.addTime(state, ms); path.slice(1).forEach((d) => R.move(maze, state, d)); return R.finish(state); };
  let state = R.newState("2027-01-15", m15);
  t.check("a new state has no best and no days in a row", state.best === 0 && state.streak === 0 && R.streakOn(state, "2027-01-15") === 0 && state.day === "2027-01-15");
  t.check("the first finish is the best, and day one", finishIn(state, m15, 50000) === true && state.done && state.best === 50000 && state.streak === 1 && state.lastDone === "2027-01-15");
  t.check("a slower finish the same day changes nothing", finishIn(state, m15, 61000) === false && state.best === 50000 && state.streak === 1);
  t.check("a faster one is the new best, but still one day", finishIn(state, m15, 42000) === true && state.best === 42000 && state.streak === 1);
  t.check("the same day changes nothing", R.rollOver(state, "2027-01-15", m15) === state);
  state = R.rollOver(state, "2027-01-16", m16);
  t.check("a new day drops the walk and the best, and keeps the count", state.day === "2027-01-16" && state.x === 0 && state.y === 0 && state.ms === 0 && !state.started && !state.done && state.best === 0 && R.streakOn(state, "2027-01-16") === 1);
  t.check("finishing the next day makes two in a row", finishIn(state, m16, 30000) === true && state.streak === 2 && R.streakOn(state, "2027-01-16") === 2 && state.best === 30000);
  state = R.rollOver(state, "2027-01-18", R.mazeFor("2027-01-18"));
  t.check("a missed day ends the run of days", R.streakOn(state, "2027-01-18") === 0 && R.streakOn(state, "2027-01-17") === 2);
  finishIn(state, R.mazeFor("2027-01-18"), 30000);
  t.check("and the count starts again at one", state.streak === 1 && state.lastDone === "2027-01-18");

  t.section("Daily Maze: reading a save");
  const m18 = R.mazeFor("2027-01-18");
  t.check("a finished day comes back as it was", JSON.stringify(R.tidyState(JSON.parse(JSON.stringify(state)), "2027-01-18", m18)) === JSON.stringify(state));
  R.restart(state, m18);
  const p18 = R.solve(m18);
  p18.slice(0, 20).forEach((d) => R.move(m18, state, d));
  R.addTime(state, 7777);
  const kept = JSON.stringify(state);
  t.check("a walk part-way comes back as it was", JSON.stringify(R.tidyState(JSON.parse(kept), "2027-01-18", m18)) === kept);
  const fresh18 = JSON.stringify(R.newState("2027-01-18", m18));
  t.check("rubbish gives a fresh state", [null, 7, "x", [], {}, { day: 5 }, { day: "2027-01-18", x: "1" }].every((s) => JSON.stringify(R.tidyState(s, "2027-01-18", m18)) === fresh18));
  const mend = (change) => { const s = JSON.parse(kept); change(s); return R.tidyState(s, "2027-01-18", m18); };
  const lost = [mend((s) => { s.x = 24; }), mend((s) => { s.y = -1; }), mend((s) => { s.x = 2.5; }), mend((s) => { s.ms = -1; }), mend((s) => { s.ms = "9"; }), mend((s) => { s.ms = 1e12; }),
    mend((s) => { s.started = "yes"; }), mend((s) => { s.done = true; }), mend((s) => { s.x = 23; s.y = 11; })];
  t.check("a walk that makes no sense goes back to the start, keeping the best and the count", lost.every((s) => s.x === 0 && s.y === 0 && s.ms === 0 && !s.started && !s.done && s.best === state.best && s.streak === 1 && s.trail.lastIndexOf("1") === 0));
  const trails = [mend((s) => { s.trail = "101"; }), mend((s) => { s.trail = 5; }), mend((s) => { s.trail = "2".repeat(288); }), mend((s) => { s.trail = "0".repeat(288); })];
  t.check("a damaged trail is started again where the marker is", trails.every((s) => s.x === state.x && s.y === state.y && s.ms === 7777 && s.trail.length === 288 && s.trail.split("1").length - 1 <= 2 && s.trail[s.y * 24 + s.x] === "1"));
  const counts = [mend((s) => { s.streak = -3; }), mend((s) => { s.streak = 1e9; }), mend((s) => { s.streak = 2.5; }), mend((s) => { s.lastDone = "yesterday"; }), mend((s) => { s.lastDone = "2027-02-01"; })];
  t.check("a count of days that makes no sense is nothing, and so is the best with it", counts.every((s) => s.streak === 0 && s.lastDone === "" && s.best === 0 && s.x === state.x));
  const bests = [mend((s) => { s.best = -1; }), mend((s) => { s.best = "fast"; }), mend((s) => { s.best = 1e12; })];
  t.check("a best time that makes no sense is no best", bests.every((s) => s.best === 0 && s.streak === 1 && s.ms === 7777));
  const next = R.tidyState(JSON.parse(kept), "2027-01-19", R.mazeFor("2027-01-19"));
  t.check("yesterday's save read today: a fresh walk, the count kept", next.day === "2027-01-19" && next.x === 0 && next.ms === 0 && !next.started && next.best === 0 && next.streak === 1 && next.lastDone === "2027-01-18");

  // ----------------------------------------------------------- the screen
  t.section("Daily Maze: the screen");
  t.wipe();
  t.clock.now = at(15, 9);
  let g = t.open(G);
  const maze = g.peek().maze;
  t.check("it is 28 rows of 50", G.rows === 28 && g.rows().length === 28 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name, the clock and the best", /^DAILY MAZE +time 0:00\.0 {3}best -:--\.-$/.test(g.row(0)), g.row(0));
  t.check("today's maze is drawn, the same as the rules make it", JSON.stringify(maze) === JSON.stringify(R.mazeFor("2027-01-15")) && g.row(1).slice(0, 49) === R.picture(maze)[0] && g.row(25).slice(0, 49) === R.picture(maze)[24] && g.peek().state.day === "2027-01-15");
  t.check("the marker is top left and the X bottom right", g.row(2)[1] === "@" && g.row(24)[47] === "X" && typeof g.look(1, 2) === "string" && typeof g.look(47, 24) === "string");
  t.check("it says what to do, and shows the days in a row", g.find("arrows or w a s d: from the top left to the X") !== null && /0 days in a row$/.test(g.row(27)));
  t.check("there is no practice before today's maze is done", g.find("practice") === null && g.find("[") === null);

  t.section("Daily Maze: keys");
  g.go(1000);
  t.check("the clock waits for the first step", g.peek().state.ms === 0 && !g.peek().state.started);
  const shut = DIRS.filter((d) => !R.canGo(maze, 0, 0, d)), open = DIRS.filter((d) => R.canGo(maze, 0, 0, d));
  shut.forEach((d) => g.tap(d));
  ["x", "7", "space", "enter", "r", "p", "t"].forEach((k) => g.tap(k));
  t.check("a step into a wall, and keys that mean nothing, do nothing", g.peek().state.x === 0 && g.peek().state.y === 0 && !g.peek().state.started && g.peek().practice === null);
  g.tap(open[0]);
  t.check("an arrow steps the marker", g.peek().state.x + g.peek().state.y === 1 && g.peek().state.started && g.row(2)[1] === "." && g.row(2 + 2 * g.peek().state.y)[1 + 2 * g.peek().state.x] === "@");
  g.go(990);
  t.check("the clock runs from the first step", g.peek().state.ms === 990 && /time 0:00\.9 /.test(g.row(0)), String(g.peek().state.ms));
  g.tap(BACK[open[0]]);
  t.check("and back again", g.peek().state.x === 0 && g.peek().state.y === 0);
  const LETTER = { up: "w", down: "s", left: "a", right: "d" };
  g.tap(LETTER[open[0]]);
  t.check("W A S D step it too", g.peek().state.x + g.peek().state.y === 1);
  g.tap(LETTER[BACK[open[0]]]);
  t.check("once started there is a restart button", g.find("[restart]") !== null && g.find("hold an arrow to slide along a corridor") !== null);
  g.click(2, 27);
  t.check("restart puts the marker and the clock back", g.peek().state.ms === 0 && !g.peek().state.started && g.peek().state.x === 0 && g.find("[restart]") === null);

  t.section("Daily Maze: a held arrow");
  // Knock a straight corridor of ten steps into the top row, by hand.
  for (let i = 0; i < 10; i++) maze.east[i] = 1;
  maze.east[10] = 0;
  G.key("right");
  t.check("the first press is one step at once", g.peek().state.x === 1);
  g.go(150); G.key("right"); G.key("right");
  t.check("the key repeating itself does not add steps", g.peek().state.x === 1);
  g.go(30);
  t.check("after a short wait it starts to slide", g.peek().state.x === 2);
  g.go(60);
  const x3 = g.peek().state.x;
  g.go(60);
  const x4 = g.peek().state.x;
  g.go(120);
  t.check("it slides one step every 60 ms", x3 === 3 && x4 === 4 && g.peek().state.x === 6, x3 + " " + x4 + " " + g.peek().state.x);
  g.go(900);
  t.check("it stops at the end of the corridor", g.peek().state.x === 10 && g.peek().state.y === 0);
  G.keyUp("right");
  G.key("left");
  g.go(170 + 60 + 15);
  G.keyUp("left");
  const xLeft = g.peek().state.x;
  g.go(600);
  t.check("letting go stops the slide", xLeft === 7 && g.peek().state.x === 7, String(xLeft));
  const stallWas = g.peek().state.ms;
  t.clock.now += 5000;
  g.peek().tick();
  t.check("a stall is never more than a tenth of a second on the clock", stallWas > 2000 && g.peek().state.ms === stallWas + 100, stallWas + " then " + g.peek().state.ms);
  G.stop();

  // ------------------------------------------------- finishing, and practice
  t.section("Daily Maze: getting out");
  t.wipe();
  t.clock.now = at(15, 10);
  g = t.open(G);
  const path = R.solve(g.peek().maze);
  const walkOut = (h, route, each = 30) => route.forEach((d) => { h.tap(d); h.go(each); });
  walkOut(g, path.slice(0, -1));
  t.check("nearly there: the clock is running", !g.peek().state.done && g.peek().state.ms === (path.length - 1) * 30 && g.row(24)[47] === "X");
  g.tap(path[path.length - 1]);
  const outIn = g.peek().state.ms;
  g.go(2000);
  t.check("at the X the clock stops", g.peek().state.done && g.peek().state.ms === outIn && g.row(24)[47] === "@");
  t.check("it says the time, that it is the best, and one day in a row", g.find("out in " + R.timeText(outIn) + ": today's best. 1 day in a row") !== null && g.row(0).indexOf("best " + R.timeText(outIn)) > 0 && /1 day in a row$/.test(g.row(27)), g.row(26));
  t.check("the finish is saved at once", JSON.parse(t.store[KEY]).done === true && JSON.parse(t.store[KEY]).best === outIn && JSON.parse(t.store[KEY]).streak === 1);
  t.check("now there are two buttons, the first one chosen", g.find("[again]") !== null && g.find(" practice ") !== null && g.find("[practice]") === null);
  g.tap("right");
  t.check("right chooses the other button", g.find("[practice]") !== null && g.find("[again]") === null && g.peek().state.x === 23);
  g.tap("left"); g.tap("left");
  t.check("left goes round", g.find("[practice]") !== null);
  g.tap("space");
  let P = g.peek().practice;
  t.check("Space presses it: a practice maze, not today's", P !== null && JSON.stringify({ e: P.maze.east, s: P.maze.south }) !== JSON.stringify({ e: g.peek().maze.east, s: g.peek().maze.south }) && P.x === 0 && P.ms === 0 && /practice$/.test(g.row(0)) && g.find("a practice maze: it does not count") !== null);
  t.check("the practice maze is a proper one", measure(P.maze).reached === 288 && measure(P.maze).openings === 287 && g.row(1).slice(0, 49) === R.picture(P.maze)[0] && g.row(2)[1] === "@");
  const savedWas = t.store[KEY];
  walkOut(g, R.solve(P.maze));
  t.check("getting out of a practice maze does not count", g.peek().practice.done && g.find("practice does not count") !== null && t.store[KEY] === savedWas && g.peek().state.best === outIn && g.peek().state.streak === 1);
  g.tap("space");
  t.check("Space then gives another", g.peek().practice !== null && g.peek().practice !== P && !g.peek().practice.done && JSON.stringify(g.peek().practice.maze) !== JSON.stringify(P.maze));
  g.tap("p");
  P = g.peek().practice;
  walkOut(g, R.solve(P.maze).slice(0, 5));
  g.click(12, 27);
  t.check("[today's maze] goes back to today's, still done", g.peek().practice === null && g.peek().state.done && g.row(24)[47] === "@" && g.find("[again]") !== null, g.row(27));
  g.click(10, 27);
  t.check("a click on practice works too", g.peek().practice !== null);
  g.tap("t");
  g.tap("r");
  t.check("R (again) starts today's maze afresh, keeping the best", g.peek().state.x === 0 && g.peek().state.ms === 0 && !g.peek().state.done && g.peek().state.best === outIn && g.row(24)[47] === "X");
  walkOut(g, path, 60);
  t.check("a slower walk does not change the best or the count", g.peek().state.done && g.peek().state.ms > outIn && g.peek().state.best === outIn && g.peek().state.streak === 1 && g.find(": today's best") === null && g.find("out in ") !== null);
  g.tap("enter");
  walkOut(g, path, 0);
  t.check("a faster one is the new best", g.peek().state.done && g.peek().state.best < outIn && g.find(": today's best") !== null);

  t.section("Daily Maze: the longest values");
  state = g.peek().state;
  state.ms = R.MOST_MS; state.best = R.MOST_MS; state.streak = 99999;
  G.key("x");
  t.check("the longest clock and best fit the status line", g.row(0) === "DAILY MAZE" + " ".repeat(13) + "time 99:59.9   best 99:59.9", g.row(0));
  t.check("the longest count of days fits beside the buttons", g.row(27) === "[again]  practice " + " ".repeat(13) + "99999 days in a row", g.row(27));
  g.tap("r");
  g.peek().state.best = 0; g.peek().state.lastDone = "2027-01-14";
  g.tap(path[0]);
  g.peek().state.ms = R.MOST_MS;
  path.slice(1).forEach((d) => g.tap(d));
  t.check("the longest message fits its row", g.row(26).trimEnd() === "out in 99:59.9: today's best. 99999 days in a row" && g.peek().state.streak === 99999, g.row(26));
  G.stop();

  // ------------------------------------------------------ pausing and saves
  t.section("Daily Maze: pausing");
  t.wipe();
  t.clock.now = at(15, 11);
  g = t.open(G);
  walkOut(g, path.slice(0, 30));
  G.key(path[30]);                     // an arrow is still held when you leave
  G.pause();
  const paused = JSON.stringify(g.peek().state), msWas = g.peek().state.ms;
  t.check("pausing stops the timer and says so", g.peek().timer === null && g.peek().view.paused && g.find("waiting for you to come back to the desktop") !== null);
  t.check("pausing saves the walk", t.store[KEY] === paused && msWas >= 900);
  t.clock.now += 5 * 60 * 1000;        // five minutes away
  g.peek().tick(); G.key(path[31]);
  t.check("nothing moves while paused", JSON.stringify(g.peek().state) === paused);
  G.resume();
  g.go(3000);
  t.check("back again: no time has passed, and the held arrow is forgotten", JSON.stringify(g.peek().state) === paused && g.peek().timer !== null && g.find("the clock starts again with your next step") !== null);
  G.keyUp(path[30]);
  g.tap(path[31]);
  g.go(300);
  t.check("the clock starts again with the next step", g.peek().state.ms === msWas + 300 && g.peek().state.trail !== JSON.parse(paused).trail);
  G.pause();
  const longWas = JSON.stringify(g.peek().state);
  t.clock.now += 3 * 60 * 60 * 1000;   // a long pause: three hours
  G.resume();
  g.go(600);
  t.check("a long pause costs nothing either", JSON.stringify(g.peek().state) === longWas);

  t.section("Daily Maze: pause, close, reopen");
  G.pause();
  t.clock.now += 2 * 60 * 1000;
  G.stop();
  t.check("stop leaves nothing running", g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0);
  g.peek().tick(); G.key("down"); G.keyUp("down"); G.pause(); G.resume();
  t.check("a stopped game ignores ticks and keys", g.peek().timer === null && g.peek().screen === null && t.store[KEY] === longWas);
  t.clock.now += 60 * 60 * 1000;
  g = t.open(G);
  t.check("the walk comes back exactly as it was left", JSON.stringify(g.peek().state) === longWas && g.row(2 + 2 * g.peek().state.y)[1 + 2 * g.peek().state.x] === "@" && g.row(0).indexOf("time " + R.timeText(g.peek().state.ms)) > 0);
  g.go(5000);
  t.check("and its clock waits for the next step", JSON.stringify(g.peek().state) === longWas && g.find("the clock starts again with your next step") !== null);
  g.tap(path[32]); g.go(90);
  const midWas = g.peek().state.ms;
  G.stop();                            // closed in mid-walk, with no pause first
  t.clock.now += 30 * 60 * 1000;
  g = t.open(G);
  g.go(900);
  t.check("closing without a pause keeps the walk too, and the clock does not run while closed", g.peek().state.ms === midWas && midWas === msWas + 300 + 90 && g.peek().state.started && g.peek().state.x + g.peek().state.y > 0, g.peek().state.ms + " " + midWas);
  walkOut(g, path.slice(33));
  t.check("the walk can be finished after all that", g.peek().state.done && g.peek().state.streak === 1 && g.peek().state.ms === midWas + (path.length - 33 - 1) * 30);
  G.stop();
  g = t.open(G);
  t.check("a finished day comes back finished, with its best", g.peek().state.done && g.peek().state.best === g.peek().state.ms && g.find("[again]") !== null && g.find("today. try again, or practice") !== null && g.row(24)[47] === "@");
  G.stop();

  // -------------------------------------------------------------- new days
  t.section("Daily Maze: a new day");
  const day15 = JSON.stringify(g.peek().maze);
  t.clock.now = at(16, 9);
  g = t.open(G);
  t.check("the next day there is a new maze and a fresh walk", JSON.stringify(g.peek().maze) !== day15 && g.peek().state.day === stamp(16) && g.peek().state.x === 0 && g.peek().state.ms === 0 && !g.peek().state.done && g.peek().state.best === 0 && g.row(2)[1] === "@" && g.row(24)[47] === "X");
  t.check("yesterday's count still stands", /1 day in a row$/.test(g.row(27)) && /best -:--\.-$/.test(g.row(0)));
  const path16 = R.solve(g.peek().maze);
  walkOut(g, path16.slice(0, 12));
  G.pause();
  t.clock.now = at(17, 8);             // left part-way, and back the next morning
  G.resume();
  g.go(300);
  t.check("a walk left overnight is dropped cleanly for the new day's maze", g.peek().state.day === stamp(17) && g.peek().state.x === 0 && g.peek().state.ms === 0 && !g.peek().state.started && JSON.stringify(g.peek().maze) === JSON.stringify(R.mazeFor(stamp(17))) && g.row(1).slice(0, 49) === R.picture(g.peek().maze)[0] && g.find("a new day, a new maze") !== null);
  t.check("the missed day ended the run of days", /0 days in a row$/.test(g.row(27)) && JSON.parse(t.store[KEY]).day === stamp(17));
  walkOut(g, R.solve(g.peek().maze));
  t.check("getting out starts the count again at one", g.peek().state.done && g.peek().state.streak === 1 && /1 day in a row$/.test(g.row(27)));
  t.clock.now = at(17, 23, 59);
  g.go(120);
  const before = JSON.stringify(g.peek().maze);
  t.clock.now = at(18, 0, 0);
  g.go(1200);
  t.check("midnight with the game open: a new maze, and it says so", JSON.stringify(g.peek().maze) !== before && g.peek().state.day === stamp(18) && !g.peek().state.done && g.find("a new day, a new maze") !== null && g.row(24)[47] === "X");
  walkOut(g, R.solve(g.peek().maze));
  t.check("two days running is two in a row", g.peek().state.streak === 2 && /2 days in a row$/.test(g.row(27)) && g.find("2 days in a row") !== null);
  G.stop();
  t.clock.now = at(19, 23, 58);
  g = t.open(G);
  const path19 = R.solve(g.peek().maze);
  walkOut(g, path19.slice(0, 10));
  t.clock.now = at(20, 0, 0);
  g.go(1500);
  t.check("midnight in the middle of a walk: the walk carries on", g.peek().state.day === stamp(19) && g.peek().state.x + g.peek().state.y > 0 && g.peek().state.started);
  walkOut(g, path19.slice(10));
  t.check("and finishing it counts for the day it was started", g.peek().state.lastDone === stamp(19) && g.peek().state.streak === 3);
  g.go(1200);
  t.check("then the new day's maze arrives", g.peek().state.day === stamp(20) && !g.peek().state.started && R.streakOn(g.peek().state, stamp(20)) === 3);
  G.stop();

  t.section("Daily Maze: damaged saves");
  let fine = true;
  ["{not json", "null", "\"text\"", "[1,2,3]", "12", "{\"day\":\"" + stamp(21) + "\",\"x\":99,\"started\":true}", "{\"day\":\"" + stamp(21) + "\",\"x\":23,\"y\":13,\"ms\":5,\"started\":true,\"done\":true,\"trail\":7}"].forEach((text) => {
    t.wipe();
    t.clock.now = at(21, 9);
    t.store[KEY] = text;
    const h = t.open(G), s = h.peek().state;
    if (s.day !== stamp(21) || s.x !== 0 || s.y !== 0 || s.ms !== 0 || s.done || s.best !== 0 || s.streak !== 0 || h.row(2)[1] !== "@" || h.rows().some((r) => r.length !== 50)) fine = false;
    walkOut(h, R.solve(h.peek().maze));
    if (!h.peek().state.done || h.peek().state.streak !== 1) fine = false;
    G.stop();
  });
  t.check("a damaged save does no harm: today's maze opens and can be finished", fine);
};
