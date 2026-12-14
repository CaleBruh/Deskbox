// The checks for Dungeon.
module.exports = async function (t) {
  const { dungeon: G } = await t.load("arcade/games/dungeon.js");
  const R = G.rules;
  const BEST = "dungeonBest_v1", RUN = "dungeonRun_v1";
  const W = R.WIDE, H = R.HIGH;
  const DIRS = ["up", "down", "left", "right"];
  const BACK = { up: "down", down: "up", left: "right", right: "left" };
  const median = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  // Dice that always roll the same: 0 means every blow lands and does the
  // least; 0.99 means every blow misses.
  const dice = (roll) => ({ next: () => roll, int: (n) => Math.floor(roll * n), pick: (list) => list[Math.floor(roll * list.length)], shuffle: (list) => list.slice() });
  const sure = dice(0), unlucky = dice(0.99);
  const beast = (x, y, k, hp, awake = true) => ({ x, y, k, hp, awake });
  const seenCount = (run) => sum(run.seen.map((r) => r.split("1").length - 1));

  // ------------------------------------------------------------ the floors
  t.section("Dungeon: the floors");
  let shape = true, edge = true, stairsOk = true, allJoined = true, thingsOk = true, roomsOk = true, calmStart = true, fewest = 99, most = 0;
  const goldAt = { 1: [], 6: [], 12: [] }, beastsAt = { 1: [], 6: [], 12: [] };
  for (let i = 0; i < 200; i++) {
    [1, 6, 12].forEach((depth) => {
      const f = R.newFloor(depth, t.seeded("floor " + i + " depth " + depth));
      if (f.map.length !== H || !f.map.every((r) => r.length === W && /^[#.]+$/.test(r))) shape = false;
      if (f.map[0].indexOf(".") >= 0 || f.map[H - 1].indexOf(".") >= 0 || f.map.some((r) => r[0] === "." || r[W - 1] === ".")) edge = false;
      const dist = R.distances(f.map, f.start.x, f.start.y), far = (p) => dist[p.y * W + p.x];
      if (!R.isFloor(f.map, f.start.x, f.start.y) || !R.isFloor(f.map, f.stairs.x, f.stairs.y) || far(f.stairs) < 1) stairsOk = false;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f.map[y][x] === "." && dist[y * W + x] < 0) allJoined = false;
      const places = {};
      f.items.concat(f.monsters).concat([f.stairs, f.start]).forEach((p) => {
        if (!R.isFloor(f.map, p.x, p.y) || far(p) < 0 || places[p.x + "," + p.y]) thingsOk = false;
        places[p.x + "," + p.y] = true;
      });
      f.monsters.forEach((m) => { if (far(m) < 2 || m.awake || R.kindsAt(depth).indexOf(m.k) < 0 || m.hp !== R.statsOf(m.k, depth).hp) calmStart = false; });
      f.rooms.forEach((r) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (f.map[y][x] !== ".") roomsOk = false; });
      fewest = Math.min(fewest, f.rooms.length); most = Math.max(most, f.rooms.length);
      goldAt[depth].push(sum(f.items.filter((it) => it.kind === "gold").map((it) => it.amount)));
      beastsAt[depth].push(f.monsters.length);
      if (f.items.filter((it) => it.kind === "potion").length < 1) thingsOk = false;
    });
  }
  t.check("600 floors: 18 rows of 50, rock and floor only", shape);
  t.check("600 floors: solid rock all round the edge", edge);
  t.check("600 floors: the stairs can be reached from the start", stairsOk);
  t.check("600 floors: every bit of floor can be reached", allJoined);
  t.check("600 floors: gold, potions and creatures are each on floor of their own, in reach", thingsOk);
  t.check("600 floors: every room is dug out, and there are several", roomsOk && fewest >= 4 && most <= 8, fewest + " to " + most + " rooms");
  t.check("600 floors: creatures start asleep, not beside you, and are the kinds for that floor", calmStart);
  console.log("     rooms on a floor: " + fewest + " to " + most + ". gold on floors 1, 6, 12: about " + [1, 6, 12].map((d) => median(goldAt[d])).join(", ") + ". creatures: about " + [1, 6, 12].map((d) => median(beastsAt[d])).join(", "));
  t.check("deeper floors have more gold and more creatures", median(goldAt[6]) > 2 * median(goldAt[1]) && median(goldAt[12]) > median(goldAt[6]) && median(beastsAt[6]) > median(beastsAt[1]) && median(beastsAt[12]) > median(beastsAt[6]));
  t.check("the same seed gives the same floor", JSON.stringify(R.newFloor(3, t.seeded("same"))) === JSON.stringify(R.newFloor(3, t.seeded("same"))) && JSON.stringify(R.newFloor(3, t.seeded("same"))) !== JSON.stringify(R.newFloor(3, t.seeded("other"))));

  t.section("Dungeon: the creatures");
  t.check("every creature has its own letter and a name that fits", new Set(R.KINDS.map((k) => k.ch)).size === R.KINDS.length && R.KINDS.every((k) => /^[a-zA-Z]$/.test(k.ch) && k.name.length <= 11 && k.hp > 0 && k.lo >= 1 && k.hi >= k.lo));
  t.check("floor 1 has only the two weakest, the deep floors the three worst", R.kindsAt(1).join() === "0,1" && R.kindsAt(4).join() === "1,2,3" && R.kindsAt(12).join() === "5,6,7" && R.kindsAt(500).join() === "5,6,7");
  let tougher = true;
  for (let k = 0; k < R.KINDS.length; k++) for (let d = R.KINDS[k].from; d < 60; d++) { const a = R.statsOf(k, d), b = R.statsOf(k, d + 1); if (b.hp < a.hp || b.hi < a.hi || b.lo < a.lo || a.lo > a.hi) tougher = false; }
  t.check("a kind of creature is tougher the deeper it is met", tougher && R.statsOf(7, 40).hp > R.statsOf(7, 12).hp && R.statsOf(7, 40).hi > R.statsOf(7, 12).hi && R.statsOf(0, 1).hp === 3);
  t.check("you get stronger too, a little", R.strengthAt(1) === 0 && R.strengthAt(3) === 0 && R.strengthAt(4) === 1 && R.maxHpAt(1) === 20 && R.maxHpAt(2) === 22 && R.maxHpAt(5000) === 999);

  // ------------------------------------------------------------- the rules
  t.section("Dungeon: walking and seeing");
  let rng = t.seeded("walk");
  let run = R.newRun(rng);
  const home = R.roomAt(run, run.x, run.y);
  t.check("a new run: floor 1, full health, one potion, no gold", run.depth === 1 && run.hp === 20 && run.maxHp === 20 && run.gold === 0 && run.potions === 1 && run.state === "play" && run.turns === 0);
  t.check("you start in the middle of a room, and see all of it and its walls", home !== null && seenCount(run) === (home.w + 2) * (home.h + 2) && R.visible(run, home.x - 1, home.y - 1) && R.visible(run, home.x + home.w, home.y + home.h));
  const other = run.rooms.find((r) => r !== home);
  t.check("the other rooms are not seen yet", run.seen[other.y][other.x] === "0" && !R.visible(run, other.x, other.y));
  run.monsters = [];
  // Walk to the middle of another room.
  const walkTo = (r, x, y, dice0) => { let guard = 0; while ((r.x !== x || r.y !== y) && guard++ < 500) { const dist = R.distances(r.map, x, y), here = dist[r.y * W + r.x]; const d = DIRS.find((k) => R.isFloor(r.map, r.x + R.STEPS[k][0], r.y + R.STEPS[k][1]) && dist[(r.y + R.STEPS[k][1]) * W + r.x + R.STEPS[k][0]] < here); R.act(r, d, dice0); } };
  const startX = run.x, startY = run.y;
  t.check("a step uses a turn", R.act(run, "left", rng) === true && run.x === startX - 1 && run.turns === 1);
  run.x = home.x; run.y = home.y;
  t.check("solid rock stops you and uses no turn", R.act(run, "left", rng) === false && R.act(run, "up", rng) === false && run.x === home.x && run.y === home.y && run.turns === 1 && run.msg === "solid rock that way");
  t.check("anything that is not a move does nothing", R.act(run, "jump", rng) === false && R.act(run, undefined, rng) === false && run.turns === 1);
  walkTo(run, other.x + 1, other.y + 1, rng);
  t.check("walking into another room shows it", run.x === other.x + 1 && run.seen[other.y][other.x] === "1" && R.visible(run, other.x, other.y) && run.seen[other.y - 1][other.x - 1] === "1");
  t.check("the first room is remembered but no longer in view", run.seen[home.y][home.x] === "1" && !R.visible(run, home.x, home.y) && run.seen[startY][startX] === "1");
  const seenWas = seenCount(run);
  R.act(run, R.pilot(run), rng);
  t.check("what has been seen is never forgotten", seenCount(run) >= seenWas);

  t.section("Dungeon: fighting");
  run = R.newRun(t.seeded("fight"));
  run.monsters = [beast(run.x + 1, run.y, 1, 5)];
  t.check("walking into a creature hits it and you stay put", R.act(run, "right", sure) === true && run.monsters[0].hp === 5 - R.HIT_LO && run.msg.indexOf("you hit the tunnel newt: 2") === 0 && run.x !== run.monsters[0].x);
  t.check("it hits back", run.hp === 20 - R.KINDS[1].lo && /you take 1$/.test(run.msg), run.msg);
  R.act(run, "right", sure); R.act(run, "right", sure);
  t.check("enough blows kill it", run.monsters.length === 0 && run.kills === 1 && run.msg === "you kill the tunnel newt" && run.hp === 20 - 2 * R.KINDS[1].lo);
  run.monsters = [beast(run.x, run.y - 1, 1, 5)];
  const hpWas = run.hp;
  R.act(run, "up", unlucky);
  t.check("a blow can miss, and so can theirs", run.monsters[0].hp === 5 && run.hp === hpWas && run.msg === "you miss the tunnel newt. the tunnel newt misses");
  run.monsters.push(beast(run.x, run.y + 1, 1, 5));
  R.act(run, "up", unlucky);
  t.check("two can miss at once", run.msg === "you miss the tunnel newt. they miss you");
  R.act(run, "left", sure);
  t.check("stepping away, both follow and stay next to you or close", run.monsters.every((m) => Math.abs(m.x - run.x) + Math.abs(m.y - run.y) <= 2));
  run.depth = 4;
  run.monsters = [beast(run.x + 1, run.y, 3, 9)];
  R.act(run, "right", sure);
  t.check("deeper down your blows are stronger", run.monsters[0].hp === 9 - R.HIT_LO - 1);
  run.hp = 2; run.gold = 77;
  R.act(run, "right", sure);
  t.check("at no health you are dead, and it says what did it", run.state === "dead" && run.hp === 0 && run.by === "rust crab");
  const deadWas = JSON.stringify(run);
  t.check("the dead do nothing", DIRS.concat(["drink", "descend"]).every((w) => R.act(run, w, sure) === false) && JSON.stringify(run) === deadWas && R.pilot(run) === null);

  t.section("Dungeon: creatures only move when you do");
  run = R.newRun(t.seeded("moving"));
  const room = R.roomAt(run, run.x, run.y);
  run.monsters = [beast(room.x, room.y, 1, 5, false)];
  run.x = room.x + room.w - 1; run.y = room.y + room.h - 1;
  const still = JSON.stringify(run.monsters);
  R.act(run, "up", sure) || R.act(run, "left", sure);
  t.check("a sleeping creature wakes when it sees you, and waits that turn", run.monsters[0].awake === true && run.monsters[0].x === room.x && run.monsters[0].y === room.y && still.indexOf("false") > 0);
  const gap = () => Math.abs(run.monsters[0].x - run.x) + Math.abs(run.monsters[0].y - run.y);
  const gapWas = gap();
  R.act(run, "left", sure) || R.act(run, "up", sure) || R.act(run, "right", sure);
  t.check("then every turn of yours it comes a step nearer", gap() <= gapWas && gap() >= gapWas - 2);
  const far = run.rooms.find((r) => r !== room);
  run.monsters = [beast(far.x, far.y, 1, 5, false)];
  for (let i = 0; i < 6; i++) R.act(run, i % 2 ? "left" : "right", sure) || R.act(run, i % 2 ? "right" : "left", sure);
  t.check("a creature in a room you have not seen stays asleep", run.monsters[0].awake === false && run.monsters[0].x === far.x && run.monsters[0].y === far.y);
  run = R.newRun(t.seeded("slow"));
  const slowRoom = R.roomAt(run, run.x, run.y);
  run.x = slowRoom.x; run.y = slowRoom.y;
  run.monsters = [beast(slowRoom.x + slowRoom.w - 1, slowRoom.y + slowRoom.h - 1, 0, 3)];
  // You pace to and fro in one corner; it starts in the corner opposite.
  const places = [run.monsters[0].x + "," + run.monsters[0].y];
  for (let i = 0; i < 4; i++) { R.act(run, i % 2 ? "left" : "right", sure); places.push(run.monsters[0].x + "," + run.monsters[0].y); }
  const movedOn = [1, 2, 3, 4].map((i) => (places[i] !== places[i - 1] ? 1 : 0));
  t.check("a slow creature moves every other turn", run.turns === 4 && sum(movedOn) === 2 && movedOn[0] !== movedOn[1] && movedOn[2] !== movedOn[3] && run.hp === 20, places.join(" "));

  t.section("Dungeon: gold, potions and stairs");
  run = R.newRun(t.seeded("things"));
  run.monsters = [];
  run.items = [{ x: run.x + 1, y: run.y, kind: "gold", amount: 14 }, { x: run.x - 1, y: run.y, kind: "potion", amount: 1 }];
  R.act(run, "right", rng);
  t.check("walking onto gold picks it up", run.gold === 14 && run.items.length === 1 && run.msg === "you find 14 gold");
  R.act(run, "left", rng); R.act(run, "left", rng);
  t.check("walking onto a potion picks it up", run.potions === 2 && run.items.length === 0 && run.msg === "you find a potion");
  let turnsWas = run.turns;
  t.check("you cannot drink when you are not hurt", R.act(run, "drink", rng) === false && run.potions === 2 && run.turns === turnsWas && run.msg === "you are not hurt");
  run.hp = 3;
  t.check("a potion gives back 10 and uses a turn", R.act(run, "drink", rng) === true && run.hp === 13 && run.potions === 1 && run.turns === turnsWas + 1 && run.msg === "you drink a potion: +10");
  R.act(run, "drink", rng);
  t.check("never more than full health", run.hp === 20 && run.potions === 0 && run.msg === "you drink a potion: +7");
  run.hp = 5;
  t.check("no potion, no drink", R.act(run, "drink", rng) === false && run.hp === 5 && run.msg === "you have no potion");
  run.potions = R.MOST_POTIONS;
  run.items = [{ x: run.x + 1, y: run.y, kind: "potion", amount: 1 }];
  R.act(run, "right", rng);
  t.check("nine potions is all you can carry", run.potions === 9 && run.items.length === 1 && run.msg === "a potion, but you can carry no more");
  t.check("no stairs, no going down", R.act(run, "descend", rng) === false && run.depth === 1 && run.msg === "there are no stairs here");
  run.items = [];
  walkTo(run, run.stairs.x, run.stairs.y, rng);
  t.check("standing on the stairs says so", R.onStairs(run) && run.msg === "stairs down: press Enter");
  run.hp = 5; run.gold = 99;
  const mapWas = run.map.join("");
  t.check("the stairs lead to a new floor, with a little rest", R.act(run, "descend", rng) === true && run.depth === 2 && run.map.join("") !== mapWas && run.maxHp === 22 && run.hp === 9 && run.gold === 99 && run.potions === 9 && run.msg === "down to floor 2");
  t.check("on the new floor only the first room has been seen", seenCount(run) === (R.roomAt(run, run.x, run.y).w + 2) * (R.roomAt(run, run.x, run.y).h + 2) && run.monsters.every((m) => !m.awake));
  run.x = run.stairs.x; run.y = run.stairs.y; run.depth = 3;
  R.act(run, "descend", rng);
  t.check("every third floor you feel stronger", run.depth === 4 && run.msg === "down to floor 4. you feel stronger");
  run.x = run.stairs.x; run.y = run.stairs.y; run.depth = 999; run.gold = R.MOST_GOLD - 3;
  R.act(run, "descend", rng);
  run.monsters = [];
  run.items = [{ x: run.x + 1, y: run.y, kind: "gold", amount: 500 }];
  R.act(run, "right", rng);
  t.check("floor 999 and 99999 gold are the most there is", run.depth === 999 && run.gold === 99999 && run.maxHp <= 999);

  t.section("Dungeon: the longest messages");
  const longest = R.KINDS.reduce((a, k) => (k.name.length > a.length ? k.name : a), "");
  const lines = ["you hit the " + longest + ": 999. you take 999", "you kill the " + longest + ". the " + longest + " misses", "you miss the " + longest + ". the " + longest + " misses",
    "a potion, but you can carry no more. you take 999", "stairs down: press Enter. the " + longest + " misses", "you find 9999 gold. the " + longest + " misses",
    "you drink a potion: +10. the " + longest + " misses", "down to floor 999. you feel stronger", "the " + longest + " got you on floor 999. 99999 gold", R.newRun(t.seeded("m")).msg];
  t.check("every message fits its row at its longest", lines.every((l) => l.length <= 50), lines.map((l) => l.length).join(" "));

  // ------------------------------------------------------- the test player
  t.section("Dungeon: the test player");
  const playOut = (seed) => {
    const dice0 = t.seeded(seed), r = R.newRun(dice0);
    let stuck = false, wasted = 0;
    while (r.state === "play" && r.turns < 30000 && !stuck) {
      const what = R.pilot(r);
      if (!what) { stuck = true; break; }
      if (R.act(r, what, dice0)) wasted = 0; else if (++wasted > 3) stuck = true;
    }
    return { run: r, stuck };
  };
  const games = [];
  for (let i = 0; i < 60; i++) games.push(playOut("crawl " + i));
  const floors = games.map((g0) => g0.run.depth), turns = games.map((g0) => g0.run.turns), golds = games.map((g0) => g0.run.gold), kills = games.map((g0) => g0.run.kills);
  console.log("     60 runs by the test player: it dies on floor " + Math.min(...floors) + " to " + Math.max(...floors) + ", usually " + median(floors) + "; after " + Math.min(...turns) + " to " + Math.max(...turns) + " turns, usually " + median(turns) +
    "; with about " + median(golds) + " gold and " + median(kills) + " kills");
  t.check("the test player never gets stuck", games.every((g0) => !g0.stuck));
  t.check("every run ends: in the end something gets it", games.every((g0) => g0.run.state === "dead" && g0.run.hp === 0 && g0.run.by !== ""));
  t.check("it gets a few floors deep", median(floors) >= 4 && median(floors) <= 12 && Math.max(...floors) >= 7, "usually floor " + median(floors));
  t.check("even an unlucky run gets off the first floor, mostly", floors.filter((f) => f >= 2).length >= 55 && floors.filter((f) => f >= 3).length >= 48, floors.join(" "));
  t.check("a run is a good few hundred turns", median(turns) >= 400 && median(turns) <= 6000, "usually " + median(turns));
  t.check("it finds gold on the way", median(golds) > 50);

  // ------------------------------------------------------------ the screen
  t.section("Dungeon: the screen");
  t.wipe();
  let g = t.open(G);
  run = g.peek().run;
  t.check("it is 22 rows of 50", G.rows === 22 && g.rows().length === 22 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name, the floor and the best", /^DUNGEON +floor 1 {3}best floor 1, 0 gold$/.test(g.row(0)), g.row(0));
  t.check("the next row has health with a meter, gold and potions", /^hp 20\/20 {4}━{10} {2}gold 0 {6}potions 1 *$/.test(g.row(1)), g.row(1));
  t.check("you are the @, where the rules say", g.row(2 + run.y)[run.x] === "@" && g.rows().join("").split("@").length === 2);
  t.check("there is no timer", g.peek().timer === null);
  let drawnRight = true, dimRight = true;
  const lit = (x, y) => R.visible(g.peek().run, x, y);
  const checkMap = () => {
    const r = g.peek().run;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ch = g.row(2 + y)[x];
      if (r.seen[y][x] === "0" && ch !== " ") drawnRight = false;
      if (r.seen[y][x] === "1" && ch === " ") drawnRight = false;
      if (r.seen[y][x] === "1" && !lit(x, y) && g.look(x, 2 + y) !== true) dimRight = false;
      if (r.seen[y][x] === "1" && lit(x, y) && g.look(x, 2 + y) === true) dimRight = false;
    }
    r.monsters.forEach((m) => { if ((g.row(2 + m.y)[m.x] === R.KINDS[m.k].ch) !== lit(m.x, m.y) && !(m.x === r.x && m.y === r.y)) drawnRight = false; });
  };
  checkMap();
  g.peek().run.hp = 999; g.peek().run.maxHp = 999;      // so that nothing can cut this walk short
  for (let i = 0; i < 200 && g.peek().run.depth === 1 && g.peek().run.state === "play"; i++) {
    const what = R.pilot(g.peek().run);
    if (what === "descend" || what === "drink" || !what) break;
    g.tap(what);
    checkMap();
  }
  t.check("only what has been seen is drawn; creatures only while in view", drawnRight && seenCount(g.peek().run) > 100, String(seenCount(g.peek().run)));
  t.check("what is in view is bright and what is only remembered is faint", dimRight);
  G.stop();

  t.section("Dungeon: keys and the mouse");
  t.wipe();
  g = t.open(G);
  run = g.peek().run;
  run.monsters = []; run.items = [];
  const sx = run.x, sy = run.y;
  g.tap("left"); g.tap("up"); g.tap("right"); g.tap("right"); g.tap("down"); g.tap("down");
  t.check("the arrows walk", run.x === sx + 1 && run.y === sy + 1 && run.turns === 6 && g.row(2 + run.y)[run.x] === "@");
  g.tap("a");
  const afterA = run.x + "," + run.y;
  g.tap("w");
  const afterW = run.x + "," + run.y;
  g.tap("d");
  const afterD = run.x + "," + run.y;
  g.tap("s");
  t.check("so do W A S D", afterA === sx + "," + (sy + 1) && afterW === sx + "," + sy && afterD === (sx + 1) + "," + sy && run.x === sx + 1 && run.y === sy + 1 && run.turns === 10);
  run.x = sx; run.y = sy;
  const hr = R.roomAt(run, sx, sy);
  G.key("left"); G.key("left"); G.key("left"); G.key("left"); G.key("left"); G.key("left"); G.key("left"); G.keyUp("left");
  t.check("a held arrow keeps walking, as far as the wall", run.x === Math.max(hr.x, sx - 7) || run.x < hr.x, run.x + " " + hr.x);
  ["x", "7", "z"].forEach((k) => g.tap(k));
  const turnsNow = run.turns;
  run.hp = 4; run.potions = 3;
  G.key("x");
  t.check("when you are hurt there is a drink button", g.find("[drink]") !== null && /^hp 4\/20/.test(g.row(1)) && typeof g.look(0, 1) === "string");
  G.key("space"); G.key("space"); G.key("space"); G.keyUp("space");
  t.check("Space drinks one potion, however long it is held", run.hp === 14 && run.potions === 2 && run.turns === turnsNow + 1 && g.find("you drink a potion: +10") !== null);
  g.tap("q");
  t.check("Q drinks too", run.hp === 20 && run.potions === 1 && g.find("[drink]") === null);
  run.hp = 12;
  G.key("x");
  g.click(g.find("[drink]").col + 2, 21);
  t.check("a click on [drink] drinks", run.hp === 20 && run.potions === 0);
  run.x = hr.x; run.y = hr.y;
  G.key("x");
  g.click(hr.x + 3, 2 + hr.y);
  t.check("a click on the floor is a step towards it", run.x === hr.x + 1 && run.y === hr.y);
  g.click(hr.x + 1, 2 + hr.y + 2);
  t.check("up or down, whichever is further", run.x === hr.x + 1 && run.y === hr.y + 1);
  g.click(run.x, 2 + run.y);
  t.check("a click on yourself does nothing", run.x === hr.x + 1 && run.y === hr.y + 1);
  g.tap("enter");
  t.check("Enter away from the stairs only says so", run.depth === 1 && g.find("there are no stairs here") !== null && g.find("[go down]") === null);
  run.x = run.stairs.x; run.y = run.stairs.y;
  G.key("x");
  t.check("on the stairs there is a go down button", g.find("[go down]") !== null && g.row(2 + run.y)[run.x] === "@");
  G.key("enter"); G.key("enter"); G.key("enter"); G.keyUp("enter");
  run = g.peek().run;
  t.check("Enter goes down one floor, however long it is held", run.depth === 2 && /floor 2 {3}best floor 2, 0 gold$/.test(g.row(0)) && g.find("down to floor 2") !== null);
  t.check("the best is saved as soon as it is beaten, and so is the run", JSON.parse(t.store[BEST]).floor === 2 && JSON.parse(t.store[RUN]).depth === 2);
  run.monsters = [];
  run.x = run.stairs.x; run.y = run.stairs.y;
  g.tap("e");
  run = g.peek().run;
  t.check("E goes down too", run.depth === 3);
  run.monsters = [];
  run.x = run.stairs.x; run.y = run.stairs.y;
  G.key("x");
  g.click(g.find("[go down]").col + 1, 21);
  run = g.peek().run;
  t.check("and so does a click on [go down]", run.depth === 4);

  t.section("Dungeon: the longest values");
  run.depth = 999; run.hp = 999; run.maxHp = 999; run.gold = 99999; run.potions = 9;
  run.monsters = []; run.items = [{ x: run.x + 1, y: run.y, kind: "gold", amount: 1 }];
  g.tap("right");
  t.check("the longest status line fits", g.row(0) === "DUNGEON     floor 999   best floor 999, 99999 gold", g.row(0));
  t.check("the longest health, gold and potions fit", g.row(1) === "hp 999/999  ━━━━━━━━━━  gold 99999  potions 9     ", g.row(1));
  run.hp = 1; run.x = run.stairs.x; run.y = run.stairs.y;
  G.key("x");
  t.check("both buttons and the help fit on the last row", g.row(21) === "[drink] [go down]        arrows walk, Space drinks", g.row(21));
  // Hounds on every side, and you stop to drink: one of them is sure to land a blow.
  run.monsters = [beast(run.x + 1, run.y, 6, 500), beast(run.x - 1, run.y, 6, 500), beast(run.x, run.y + 1, 6, 500), beast(run.x, run.y - 1, 6, 500)];
  run.msg = "";
  for (let i = 0; i < 9 && run.state === "play"; i++) g.tap("space");
  t.check("the longest last words fit", run.state === "dead" && g.row(20).trimEnd() === "the ember hound got you on floor 999. 99999 gold" && g.row(2 + run.y)[run.x] === "x", g.row(20));

  t.section("Dungeon: the end of a run");
  t.check("death clears the saved run and keeps the best", JSON.parse(t.store[RUN]) === null && JSON.parse(t.store[BEST]).floor === 999 && JSON.parse(t.store[BEST]).gold === 99999 && g.find("[new run]") !== null);
  g.tap("space"); g.tap("left");
  t.check("a key still held does not start again at once, and arrows do nothing", g.peek().run.state === "dead");
  t.clock.now += 600;
  g.tap("left");
  t.check("still dead after a moment until Space", g.peek().run.state === "dead");
  g.tap("space");
  t.check("Space starts a new run on floor 1", g.peek().run.state === "play" && g.peek().run.depth === 1 && g.peek().run.hp === 20 && g.peek().run.gold === 0 && /floor 1 {3}best floor 999, 99999 gold$/.test(g.row(0)));
  run = g.peek().run;
  run.hp = 1; run.monsters = [beast(run.x + 1, run.y, 6, 500), beast(run.x - 1, run.y, 6, 500), beast(run.x, run.y + 1, 6, 500), beast(run.x, run.y - 1, 6, 500)];
  for (let i = 0; i < 40 && run.state === "play"; i++) g.tap("right");
  t.clock.now += 600;
  g.click(2, 21);
  t.check("a click on [new run] does the same", g.peek().run.state === "play" && g.peek().run.turns === 0);
  G.stop();
  g = t.open(G);
  t.check("the best comes back", g.peek().best.floor === 999 && g.peek().best.gold === 99999);
  G.stop();

  // ------------------------------------------------------ pausing and saves
  t.section("Dungeon: pausing");
  t.wipe();
  g = t.open(G);
  g.peek().run.hp = 60; g.peek().run.maxHp = 60;        // so that nothing can cut this walk short
  for (let i = 0; i < 60; i++) { const what = R.pilot(g.peek().run); if (!what || what === "descend") break; g.tap(what); }
  t.check("a run is under way", g.peek().run.state === "play" && g.peek().run.turns >= 10, String(g.peek().run.turns));
  G.pause();
  const paused = JSON.stringify(g.peek().run);
  t.check("pausing says so and saves the whole run", g.peek().view.paused && g.find("waiting for you to come back to the desktop") !== null && t.store[RUN] === paused);
  t.clock.now += 5 * 60 * 1000;        // five minutes away
  DIRS.concat(["space", "enter", "w", "q"]).forEach((k) => g.tap(k));
  g.click(10, 10); g.go(900);
  t.check("nothing happens while paused", JSON.stringify(g.peek().run) === paused);
  G.resume();
  g.go(900);
  t.check("back again: exactly as it was, and it stops saying it is waiting", JSON.stringify(g.peek().run) === paused && !g.peek().view.paused && g.find("waiting for you") === null);
  G.pause();
  t.clock.now += 3 * 60 * 60 * 1000;   // a long pause: three hours
  G.resume();
  t.check("a long pause changes nothing either", JSON.stringify(g.peek().run) === paused);
  const turnsThen = g.peek().run.turns;
  g.tap(R.pilot(g.peek().run));
  t.check("and then it plays on", g.peek().run.turns === turnsThen + 1);

  t.section("Dungeon: pause, close, reopen");
  G.pause();
  const left = JSON.stringify(g.peek().run), pictureWas = g.rows().slice(1, 20).join("\n");
  t.clock.now += 2 * 60 * 1000;
  G.stop();
  t.check("stop leaves nothing running", g.peek().screen === null && g.peek().timer === null && g.root.children.length === 0);
  g.peek().tick(); G.key("left"); G.keyUp("left"); G.pause(); G.resume();
  t.check("a stopped game ignores ticks and keys", g.peek().screen === null && t.store[RUN] === left);
  t.clock.now += 60 * 60 * 1000;
  g = t.open(G);
  t.check("the whole run comes back exactly", JSON.stringify(g.peek().run) === left && !g.peek().view.paused);
  t.check("and the picture is the same as before", g.rows().slice(1, 20).join("\n") === pictureWas);
  g.tap(R.pilot(g.peek().run));
  const mid = JSON.stringify(g.peek().run);
  G.stop();                            // closed with no pause first
  g = t.open(G);
  t.check("closing without a pause keeps the run too", JSON.stringify(g.peek().run) === mid && mid !== left);
  G.stop();

  t.section("Dungeon: damaged saves");
  t.check("a good save is accepted as it is", JSON.stringify(R.tidyRun(JSON.parse(mid))) === mid);
  const broken = (change) => { const s = JSON.parse(mid); change(s); return R.tidyRun(s); };
  const s0 = JSON.parse(mid);
  const bad = [
    R.tidyRun(null), R.tidyRun(7), R.tidyRun("run"), R.tidyRun([]), R.tidyRun({}), R.tidyRun({ state: "play" }),
    broken((s) => { s.state = "dead"; }), broken((s) => { s.depth = 0; }), broken((s) => { s.depth = 2.5; }), broken((s) => { s.hp = 0; }), broken((s) => { s.hp = s.maxHp + 1; }),
    broken((s) => { s.maxHp = 5000; }), broken((s) => { s.gold = -1; }), broken((s) => { s.gold = 1e9; }), broken((s) => { s.potions = 10; }),
    broken((s) => { s.map.pop(); }), broken((s) => { s.map[3] = s.map[3].slice(1); }), broken((s) => { s.map[3] = "?".repeat(50); }), broken((s) => { s.map = "map"; }),
    broken((s) => { s.map[0] = ".".repeat(50); }), broken((s) => { s.map[5] = "." + s.map[5].slice(1); }), broken((s) => { s.seen[2] = "2".repeat(50); }), broken((s) => { s.seen = null; }),
    broken((s) => { s.x = -1; }), broken((s) => { s.x = 0; s.y = 0; }), broken((s) => { s.stairs = { x: 0, y: 0 }; }), broken((s) => { delete s.stairs; }),
    broken((s) => {
      // Stairs that cannot be reached: all rock but for your own cell and theirs, far apart.
      s.stairs = { x: s.x > 25 ? 2 : 47, y: s.y }; s.items = []; s.monsters = [];
      s.map = s.map.map((r, y) => "#".repeat(50).split("").map((c, x) => (y === s.y && (x === s.x || x === s.stairs.x) ? "." : c)).join(""));
    }),
    broken((s) => { s.rooms = []; }), broken((s) => { s.rooms[0].w = 99; }), broken((s) => { s.rooms = 4; }),
    broken((s) => { s.items = [{ x: 0, y: 0, kind: "gold", amount: 5 }]; }), broken((s) => { s.items = [{ x: s.x, y: s.y, kind: "crown", amount: 5 }]; }), broken((s) => { s.items = [{ x: s.x, y: s.y, kind: "gold", amount: -5 }]; }),
    broken((s) => { s.monsters = [{ x: s.x, y: s.y, k: 1, hp: 5, awake: true }]; }), broken((s) => { s.monsters = [{ x: s.stairs.x, y: s.stairs.y, k: 99, hp: 5 }]; }),
    broken((s) => { s.monsters = [{ x: s.stairs.x, y: s.stairs.y, k: 1, hp: 0 }]; }), broken((s) => { s.monsters = [{ x: s.stairs.x, y: s.stairs.y, k: 1, hp: 5 }, { x: s.stairs.x, y: s.stairs.y, k: 1, hp: 5 }]; }),
    broken((s) => { s.monsters = "many"; }),
  ];
  t.check("a damaged run is turned away", bad.every((r) => r === null), bad.map((r) => (r === null ? "." : "X")).join(""));
  const mended = broken((s) => { s.turns = -4; s.kills = "lots"; s.msg = "x".repeat(80); s.by = 12; s.extra = true; });
  t.check("small faults are mended", mended !== null && mended.turns === 0 && mended.kills === 0 && mended.msg === "" && mended.by === "" && mended.extra === undefined && mended.depth === s0.depth);
  t.check("a damaged best counts as nothing", [null, 5, "x", {}, { floor: -1, gold: 1e9 }, { floor: 2.5, gold: "9" }].every((b) => JSON.stringify(R.tidyBest(b)) === "{\"floor\":0,\"gold\":0}") && JSON.stringify(R.tidyBest({ floor: 7, gold: 300 })) === "{\"floor\":7,\"gold\":300}");
  let fine = true;
  ["{not json", "null", "\"text\"", "[1,2,3]", "{\"state\":\"play\",\"map\":7}", "12", JSON.stringify(Object.assign(JSON.parse(mid), { x: 0, y: 0 }))].forEach((text) => {
    t.wipe();
    t.store[RUN] = text; t.store[BEST] = text[0] === "{" && text.length > 100 ? "{\"floor\":\"deep\"}" : text;
    const h = t.open(G), r = h.peek().run;
    if (r.state !== "play" || r.depth !== 1 || r.turns !== 0 || h.row(2 + r.y)[r.x] !== "@" || h.rows().some((row) => row.length !== 50) || !/best floor 1, 0 gold$/.test(h.row(0))) fine = false;
    const what = R.pilot(r);
    h.tap(what);
    if (h.peek().run.turns !== 1) fine = false;
    G.stop();
  });
  t.check("a damaged save does no harm: a new run opens and plays", fine);
};
