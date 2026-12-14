// The checks for Forest Fire.
//
//   node --experimental-vm-modules --no-warnings tests/game.js forest-fire
module.exports = async function (t) {
  const { forestFire: G } = await t.load("arcade/games/forest-fire.js");
  const R = G.rules;
  const { WIDE, HIGH, CELLS, BARE, SAPLING, TREE, FIRE, ASH } = R;
  const at = (x, y) => y * WIDE + x;
  const green = (S) => { const n = R.counts(S); return n.trees + n.saplings; };
  const milliseconds = (from) => Number(process.hrtime.bigint() - from) / 1e6;

  // ------------------------------------------------------------ the rules
  t.section("Forest Fire: the rules");
  const blank = R.blankField();
  t.check("a blank field is 50 by 20 cells of bare ground", WIDE === 50 && HIGH === 20 && blank.cells.length === 1000 && R.counts(blank).bare === 1000);
  const young = R.randomField(t.seeded("young"));
  const youngCount = R.counts(young);
  t.check("a new forest has trees, saplings and gaps, and no fire", youngCount.trees > 400 && youngCount.saplings > 50 && youngCount.bare > 150 && youngCount.burning === 0 && youngCount.ash === 0,
    JSON.stringify(youngCount));

  // Lightning.
  {
    const S = R.blankField();
    S.cells[at(5, 5)] = TREE; S.cells[at(6, 5)] = SAPLING; S.cells[at(7, 5)] = ASH; S.cells[at(8, 5)] = FIRE + 1;
    const hits = [R.strike(S, 5, 5), R.strike(S, 6, 5)];
    t.check("lightning sets a tree or a sapling alight", hits[0] && hits[1] && S.cells[at(5, 5)] === FIRE && S.cells[at(6, 5)] === FIRE);
    const misses = [R.strike(S, 7, 5), R.strike(S, 8, 5), R.strike(S, 9, 5), R.strike(S, 5, 5), R.strike(S, -1, 0), R.strike(S, 50, 0), R.strike(S, 0, 20), R.strike(S, 1.5, 2)];
    t.check("lightning does nothing to ash, bare ground, a fire, or outside the field", misses.every((m) => m === false) && S.cells[at(7, 5)] === ASH && S.cells[at(8, 5)] === FIRE + 1 && S.cells[at(9, 5)] === BARE);
  }

  // One tree burning by itself.
  {
    const S = R.blankField(); S.lightning = 0; S.growth = 0;
    S.cells[at(25, 10)] = TREE;
    R.strike(S, 25, 10);
    const seen = [S.cells[at(25, 10)]];
    const rng = t.seeded("lone");
    for (let i = 0; i < R.BURN_STEPS; i++) { R.step(S, rng); seen.push(S.cells[at(25, 10)]); }
    t.check("a tree burns for " + R.BURN_STEPS + " steps and then is ash", seen.join(",") === [FIRE, FIRE + 1, FIRE + 2, ASH].join(","), seen.join(","));
    let cleared = -1;
    for (let i = 1; i <= 2000 && cleared < 0; i++) { R.step(S, rng); if (S.cells[at(25, 10)] !== ASH) cleared = i; }
    t.check("ash turns back into bare ground after a while", cleared > 0, "after " + cleared + " steps");
  }

  // A long run with the settings the game starts with. Every step is looked
  // at: where fire appeared, and what each cell turned into.
  {
    const rng = t.seeded("long run");
    const S = R.randomField(rng);
    const allowed = {};
    allowed[BARE] = [BARE, SAPLING]; allowed[SAPLING] = [SAPLING, TREE, FIRE]; allowed[TREE] = [TREE, FIRE];
    allowed[FIRE] = [FIRE + 1]; allowed[FIRE + 1] = [FIRE + 2]; allowed[FIRE + 2] = [ASH]; allowed[ASH] = [ASH, BARE];
    const before = new Uint8Array(CELLS), burnt = new Uint8Array(CELLS);
    let spreads = 0, strikes = 0, farFires = 0, badTurns = 0, burntAgain = 0, regrown = 0;
    let low = CELLS, high = 0, noneLeft = 0, fullNow = 0, longestFull = 0, sum = 0, worstBurning = 0;
    const STEPS = 20000;
    let spent = 0;
    for (let n = 0; n < STEPS; n++) {
      before.set(S.cells);
      const began = process.hrtime.bigint();
      const result = R.step(S, rng);
      spent += milliseconds(began);
      for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
        const i = at(x, y), was = before[i], now = S.cells[i];
        if (i === result.struck) { strikes++; if (was !== SAPLING && was !== TREE) badTurns++; }
        else if (allowed[was].indexOf(now) < 0) badTurns++;
        if (now === FIRE && was !== FIRE) {
          if (burnt[i]) burntAgain++;
          if (i !== result.struck) {
            let near = false;
            for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
              const nx = x + ox, ny = y + oy;
              if ((ox || oy) && nx >= 0 && nx < WIDE && ny >= 0 && ny < HIGH && R.isBurning(before[at(nx, ny)])) near = true;
            }
            if (near) spreads++; else farFires++;
          }
        }
        if (now === ASH) burnt[i] = 1;
        if ((now === SAPLING || now === TREE) && burnt[i]) { burnt[i] = 0; regrown++; }
      }
      const c = R.counts(S), g = c.trees + c.saplings;
      low = Math.min(low, g); high = Math.max(high, g); sum += g; worstBurning = Math.max(worstBurning, c.burning);
      if (g === 0) noneLeft++;
      if (g >= CELLS * 0.98) { fullNow++; longestFull = Math.max(longestFull, fullNow); } else fullNow = 0;
    }
    t.check("fire only ever spreads to a neighbour (" + spreads + " spreads, " + strikes + " lightning strikes)", farFires === 0 && spreads > 1000 && strikes > 100, farFires + " fires far from any fire");
    t.check("every cell only changes in the allowed order: bare, sapling, tree, fire, ash, bare", badTurns === 0, badTurns + " wrong changes");
    t.check("a burnt cell never burns again before it has regrown (" + regrown + " regrew)", burntAgain === 0 && regrown > 1000, burntAgain + " burnt again");
    t.check("over " + STEPS + " steps the forest never dies out: trees stay between " + low + " and " + high + " of 1000 (mean " + Math.round(sum / STEPS) + ")", noneLeft === 0 && low >= 100, "lowest " + low);
    t.check("and it never stays full: at most " + longestFull + " steps in a row at 980 trees or more", high < CELLS && longestFull < 100, "highest " + high + ", longest full " + longestFull);
    t.check("the most ever burning at once was " + worstBurning + " cells", worstBurning > 10 && worstBurning < CELLS);
    const each = spent / STEPS;
    t.check("one step takes " + each.toFixed(4) + " ms on average (well under 2 ms)", each < 1, each.toFixed(4) + " ms");
  }

  // Ash next to a fire.
  {
    const S = R.blankField(); S.lightning = 0;
    S.cells.fill(ASH);
    S.cells[at(10, 10)] = FIRE; S.cells[at(11, 10)] = FIRE;
    const rng = t.seeded("ash");
    let relit = 0;
    for (let n = 0; n < 2; n++) { R.step(S, rng); for (let i = 0; i < CELLS; i++) if (S.cells[i] === FIRE) relit++; }
    t.check("ash and bare ground next to a fire do not catch", relit === 0);
  }

  // Saplings and trees.
  {
    t.check("a full tree catches more easily than a sapling", R.catchChance(TREE, 1, 0, 0) > R.catchChance(SAPLING, 1, 0, 0) * 2 && R.catchChance(SAPLING, 1, 0, 0) > 0 && R.catchChance(BARE, 1, 0, 0) === 0 && R.catchChance(ASH, 1, 0, 0) === 0);
    const burntAfter = (kind, seed) => {
      const S = R.blankField(); S.lightning = 0; S.growth = 0;
      S.cells.fill(kind);
      R.strike(S, 25, 10);
      const rng = t.seeded(seed);
      for (let n = 0; n < 40; n++) R.step(S, rng);
      const c = R.counts(S);
      return c.burning + c.ash;
    };
    let trees = 0, saplings = 0;
    for (let k = 0; k < 10; k++) { trees += burntAfter(TREE, "t" + k); saplings += burntAfter(SAPLING, "s" + k); }
    t.check("so a fire runs through full trees and dies among saplings (" + trees / 10 + " against " + saplings / 10 + " cells in 40 steps)", trees > saplings * 5, trees + " " + saplings);
  }

  // The wind.
  {
    const lean = (wind, seed) => {
      const S = R.blankField(); S.lightning = 0; S.growth = 0; S.wind = wind;
      R.plant(S);
      R.strike(S, 25, 10);
      const rng = t.seeded(seed);
      for (let n = 0; n < 14; n++) R.step(S, rng);
      let sx = 0, sy = 0, count = 0;
      for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) if (S.cells[at(x, y)] !== TREE) { sx += x - 25; sy += y - 10; count++; }
      return { x: sx / count, y: sy / count, count };
    };
    // The middle of the burnt patch, as columns and rows away from where the
    // fire started, averaged over 100 fires.
    const mean = (wind) => { let x = 0, y = 0; for (let k = 0; k < 100; k++) { const m = lean(wind, "wind" + wind + k); x += m.x / 100; y += m.y / 100; } return { x, y }; };
    const calm = mean(0), north = mean(1), east = mean(2), south = mean(3), west = mean(4);
    const two = (v) => v.toFixed(1);
    t.check("with no wind a fire spreads evenly (its middle moves " + two(calm.x) + " across, " + two(calm.y) + " down)", Math.abs(calm.x) < 0.5 && Math.abs(calm.y) < 0.5, JSON.stringify(calm));
    t.check("an east wind leans the fire east (" + two(east.x) + ") and a west wind west (" + two(west.x) + ")", east.x > 2 && west.x < -2 && Math.abs(east.y) < 0.5 && Math.abs(west.y) < 0.5, JSON.stringify([east, west]));
    t.check("a north wind leans it up the screen (" + two(north.y) + ") and a south wind down (" + two(south.y) + ")", north.y < -2 && south.y > 2 && Math.abs(north.x) < 0.5 && Math.abs(south.x) < 0.5, JSON.stringify([north, south]));
    t.check("fire travels more easily with the wind than against it", R.catchChance(TREE, 1, 0, 2) > R.catchChance(TREE, 0, 1, 2) && R.catchChance(TREE, 0, 1, 2) > R.catchChance(TREE, -1, 0, 2) && R.catchChance(TREE, 1, 0, 2) <= 1);
    t.check("there are five winds: calm and the four ways", R.WINDS.length === 5 && R.WINDS[0].dx === 0 && R.WINDS[0].dy === 0 && R.WINDS.slice(1).every((w) => Math.abs(w.dx) + Math.abs(w.dy) === 1));
  }

  // No lightning: the forest fills up.
  {
    const rng = t.seeded("quiet");
    const S = R.blankField(); S.lightning = 0;
    let filledAt = -1;
    for (let n = 1; n <= 6000 && filledAt < 0; n++) { R.step(S, rng); if (n % 50 === 0 && R.counts(S).trees === CELLS) filledAt = n; }
    t.check("with no lightning the forest fills up: all 1000 cells are full trees (by step " + filledAt + ")", filledAt > 0 && R.counts(S).trees === CELLS);
    for (let n = 0; n < 500; n++) R.step(S, rng);
    t.check("and it stays full, with nothing burning", R.counts(S).trees === CELLS && S.biggest === 0);
  }

  // The two rates do what they say.
  {
    const average = (growth, lightning) => {
      const rng = t.seeded("rate" + growth + lightning);
      const S = R.randomField(rng); S.growth = growth; S.lightning = lightning;
      let sum = 0;
      for (let n = 0; n < 3500; n++) { R.step(S, rng); if (n >= 1000) sum += green(S); }
      return sum / 2500;
    };
    const slow = average(0, 3), usual = average(2, 3), fast = average(4, 3), stormy = average(2, 5);
    t.check("faster growth means more trees (" + Math.round(slow) + ", " + Math.round(usual) + ", " + Math.round(fast) + ")", slow < usual && usual < fast);
    t.check("more lightning means fewer trees (" + Math.round(usual) + " against " + Math.round(stormy) + ")", stormy < usual);
    t.check("the rates go up in order, and lightning can be off", R.GROWTH.every((g, i) => g > 0 && (i === 0 || g > R.GROWTH[i - 1])) && R.LIGHTNING[0] === 0 && R.LIGHTNING.every((g, i) => i === 0 || g > R.LIGHTNING[i - 1]));
  }

  // The biggest fire.
  {
    const rng = t.seeded("blaze");
    const S = R.blankField(); S.lightning = 0; S.growth = 0;
    R.plant(S);
    R.strike(S, 25, 10);
    // Count for ourselves every cell that catches fire, and compare.
    let steps = 0, caught = 1;
    const before = new Uint8Array(CELLS);
    while (R.counts(S).burning > 0 && steps < 2000) {
      before.set(S.cells);
      R.step(S, rng); steps++;
      for (let i = 0; i < CELLS; i++) if (S.cells[i] === FIRE && before[i] !== FIRE) caught++;
    }
    const big = S.biggest;
    t.check("the biggest fire is the number of cells one fire burnt (" + big + ")", big === caught && big > 500 && R.fires(S).length === 0, big + " " + caught);
    S.cells[at(0, 0)] = TREE; R.strike(S, 0, 0);
    t.check("a smaller fire afterwards does not change it", R.fires(S).length === 1 && R.fires(S)[0].size === 1 && S.biggest === big);
    // Strike the first cell again once it has regrown: its new fire counts from nothing.
    R.plant(S);
    for (let n = 0; n < R.BURN_STEPS; n++) R.step(S, { next: () => 0.999, int: () => 0 });
    S.cells[at(25, 10)] = TREE; R.strike(S, 25, 10);
    const again = R.fires(S).find((f) => f.fire === at(25, 10) + 1);
    t.check("a new fire in the cell where an old one started counts from nothing", again && again.size === 1 && again.burning === 1 && S.biggest === big, JSON.stringify(R.fires(S)));
    S.size[at(25, 10) + 1] = R.MOST + 5; S.cells[at(1, 0)] = TREE; R.light(S, at(1, 0), at(25, 10) + 1);
    t.check("it is never counted past " + R.MOST, S.biggest === R.MOST);
  }

  // Two fires at once are counted one by one.
  {
    const S = R.blankField(); S.lightning = 0; S.growth = 0;
    // Two woods with a wide bare strip between them.
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) S.cells[at(x, y)] = x < 20 || x >= 30 ? TREE : BARE;
    R.strike(S, 5, 10); R.strike(S, 45, 10);
    const rng = t.seeded("two fires");
    const owned = { left: 0, right: 0, wrong: 0 }, before = new Uint8Array(CELLS);
    let steps = 0, most = 0;
    while (R.counts(S).burning > 0 && steps < 3000) {
      before.set(S.cells);
      R.step(S, rng); steps++;
      most = Math.max(most, R.fires(S).length);
      for (let i = 0; i < CELLS; i++) if (S.cells[i] === FIRE && before[i] !== FIRE) {
        const fire = S.owner[i], x = i % WIDE;
        if (x < 20 && fire === at(5, 10) + 1) owned.left++; else if (x >= 30 && fire === at(45, 10) + 1) owned.right++; else owned.wrong++;
      }
    }
    t.check("two fires burning at once are counted one by one (" + (owned.left + 1) + " and " + (owned.right + 1) + " cells)", most === 2 && owned.wrong === 0 && owned.left > 100 && owned.right > 100 && S.biggest === Math.max(owned.left, owned.right) + 1 && R.fires(S).length === 0,
      JSON.stringify(owned) + " " + S.biggest);
  }

  // Plant, clear, and saving.
  {
    const rng = t.seeded("save");
    const S = R.randomField(rng);
    for (let n = 0; n < 300; n++) R.step(S, rng);
    // Make sure fires are burning when it is saved: strike trees until two fires have taken hold.
    while (R.fires(S).length < 2 || R.counts(S).burning < 6) { const at = R.anyTree(S, rng); R.strike(S, at[0], at[1]); R.step(S, rng); }
    S.growth = 4; S.lightning = 1; S.wind = 3;
    const back = R.unpack(JSON.parse(JSON.stringify(R.pack(S))));
    let same = back !== null;
    for (let i = 0; same && i < CELLS; i++) if (back.cells[i] !== S.cells[i]) same = false;
    t.check("a saved field comes back cell for cell, with its settings", same && back.growth === 4 && back.lightning === 1 && back.wind === 3 && back.biggest === S.biggest && JSON.stringify(R.fires(back)) === JSON.stringify(R.fires(S)) && R.fires(S).length >= 1
      && Array.from(back.owner).join() === Array.from(S.owner).map((o, i) => (R.isBurning(S.cells[i]) ? o : 0)).join(), JSON.stringify(R.fires(S)));
    const good = R.pack(S);
    const bad = [null, 7, "text", [], {}, { rows: "no" }, { rows: good.rows.slice(1) }, { rows: good.rows.map((r) => r.slice(1)) }, { rows: good.rows.map(() => 5) }];
    t.check("a save of the wrong shape is refused", bad.every((b) => R.unpack(b) === null));
    const odd = R.unpack({ rows: good.rows.map((r) => "?" + r.slice(1)), growth: 99, lightning: -3, wind: "east", biggest: 1e99, owners: [[5, 9999], ["x", 1], [0, 3], 7, null], sizes: [[3, -2], [9999, 5], "big"] });
    t.check("odd letters become bare ground and silly numbers get their first values", odd !== null && odd.cells[0] === BARE && odd.growth === R.GROWTH_AT_FIRST && odd.lightning === R.LIGHTNING_AT_FIRST && odd.wind === 0 && odd.biggest === 0);
    const P = R.randomField(rng); P.cells[3] = FIRE; R.plant(P);
    t.check("planting fills every cell that is not burning with a full tree", R.counts(P).trees === CELLS - 1 && P.cells[3] === FIRE);
    P.biggest = 55;
    R.clearField(P);
    t.check("clearing leaves bare ground only, no fires, and the biggest fire back at nothing", R.counts(P).bare === CELLS && R.fires(P).length === 0 && P.biggest === 0);
    t.check("with no trees there is nothing for lightning to pick", R.anyTree(P, rng) === null && R.anyTree(S, rng) !== null);
  }

  // ------------------------------------------------------------- the game
  t.section("Forest Fire: on the screen");
  t.wipe();
  let g = t.open(G);
  const S = () => g.peek().S;
  const TOP = 3, SAYS = 23, RATES = 24, BUTTONS = 25;
  t.check("it is 26 rows of 50", G.rows === 26 && g.rows().length === 26 && g.rows().every((r) => r.length === 50));
  t.check("the name is on the status line", g.row(0).startsWith("FOREST FIRE") && /trees \d+ {3}burning \d+$/.test(g.row(0)), g.row(0));
  t.check("something is burning the moment it opens", R.counts(S()).burning === 1 && green(S()) > 500 && g.rows().slice(TOP, TOP + HIGH).join("").indexOf("w") >= 0);
  t.check("the rows under the name show the biggest fire, the wind and the two rates",
    g.row(1).startsWith("biggest fire 1") && g.row(1).endsWith("wind calm") && g.row(2).startsWith("growth 3 of 5") && g.row(2).endsWith("lightning 3 of 5"), g.row(1) + " / " + g.row(2));

  // Each kind of cell has its own character and colour.
  {
    const cells = S().cells;
    cells.fill(BARE);
    [SAPLING, TREE, FIRE, FIRE + 1, FIRE + 2, ASH].forEach((s, i) => { cells[at(i, 0)] = s; });
    g.click(49, 0);                      // a click on the status line: it only draws the picture again
    const row = g.row(TOP), looks = [0, 1, 2, 3, 4, 5].map((c) => g.look(c, TOP));
    t.check("sapling, tree, three steps of fire and ash each have a character", row.slice(0, 7) === ",^wW*: ", JSON.stringify(row.slice(0, 7)));
    t.check("and a colour: green trees, orange and red fire, grey ash", looks.every((l) => typeof l === "string") && new Set(looks).size === 6 && looks[1] === "#3fbf5f" && looks[4] === "#ff4d4d" && looks[5] === "#8d8d8d", looks.join(" "));
  }

  // The keys.
  t.section("Forest Fire: keys and mouse");
  {
    g.tap("up");
    t.check("up: trees grow faster", S().growth === 3 && g.row(2).startsWith("growth 4 of 5") && g.row(SAYS).startsWith("growth 4 of 5"));
    g.tap("up"); g.tap("up"); g.tap("up");
    t.check("and no faster than the top rate", S().growth === 4 && g.row(SAYS).startsWith("trees cannot grow any faster"));
    for (let i = 0; i < 9; i++) g.tap("down");
    t.check("down: slower, and no slower than the bottom rate", S().growth === 0 && g.row(2).startsWith("growth 1 of 5") && g.row(SAYS).startsWith("trees cannot grow any slower"));
    g.tap("right");
    t.check("right: more lightning", S().lightning === 4 && g.row(2).endsWith("lightning 4 of 5"));
    g.tap("right"); g.tap("right"); g.tap("right");
    t.check("and no more than the top rate", S().lightning === 5 && g.row(SAYS).startsWith("the storm cannot get any worse"));
    for (let i = 0; i < 5; i++) g.tap("left");
    t.check("left: less, down to off", S().lightning === 0 && g.row(2).endsWith("lightning off") && g.row(SAYS).trimEnd() === "lightning off: only you can start a fire", g.row(SAYS));
    g.tap("left");
    t.check("and off is as low as it goes", S().lightning === 0 && g.row(SAYS).startsWith("lightning is off already"));
    const names = [];
    for (let i = 0; i < 5; i++) { g.tap("w"); names.push(g.row(1).slice(20).trim()); }
    t.check("W turns the wind through all five", names.join("|") === "wind to the north ^|wind to the east >|wind to the south v|wind to the west <|wind calm" && S().wind === 0, names.join("|"));
    g.tap("c"); g.tap("p");
    t.check("P plants a full forest", R.counts(S()).trees === CELLS && /trees 1000 {3}burning 0$/.test(g.row(0)) && g.row(TOP) === "^".repeat(50));
    g.tap("space");
    t.check("Space strikes one tree with lightning", R.counts(S()).burning === 1 && g.row(SAYS).startsWith("lightning!"));
    G.key("space"); G.key("space"); G.key("space");
    t.check("a key held down counts once", R.counts(S()).burning === 2);
    G.keyUp("space");
    g.tap("c");
    t.check("C clears the field", R.counts(S()).bare === CELLS && g.rows().slice(TOP, TOP + HIGH).join("").trim() === "" && g.row(SAYS).trimEnd() === "cleared. trees will sprout by themselves");
    g.tap("space");
    t.check("Space on an empty field says there is nothing to burn", R.counts(S()).burning === 0 && g.row(SAYS).startsWith("there is nothing to burn yet"));
    const was = JSON.stringify(R.pack(S()));
    ["enter", "z", "q", "5", "0", "x"].forEach((k) => g.tap(k));
    t.check("other keys do nothing", JSON.stringify(R.pack(S())) === was);
  }

  // The mouse.
  {
    S().cells[at(30, 7)] = TREE;
    g.click(30, TOP + 7);
    t.check("a click on a tree strikes that tree", S().cells[at(30, 7)] === FIRE && R.counts(S()).burning === 1 && g.row(TOP + 7)[30] === "w");
    g.click(10, TOP + 3);
    t.check("a click on bare ground starts nothing", R.counts(S()).burning === 1 && g.row(SAYS).startsWith("nothing there to burn"));
    g.click(49, TOP + HIGH - 1); g.click(0, TOP);
    t.check("the corners of the field can be clicked too", R.counts(S()).burning === 1);
    const less1 = g.row(RATES).indexOf("less"), more1 = g.row(RATES).indexOf("more"), less2 = g.row(RATES).lastIndexOf("less"), more2 = g.row(RATES).lastIndexOf("more");
    g.click(more1 + 1, RATES); g.click(more1 + 3, RATES);
    const grew = S().growth;
    g.click(less1, RATES);
    t.check("the growth buttons work", grew === 2 && S().growth === 1);
    g.click(more2, RATES); g.click(more2 + 3, RATES);
    const more = S().lightning;
    g.click(less2 + 2, RATES);
    t.check("the lightning buttons work", more === 2 && S().lightning === 1);
    const where = (word) => g.row(BUTTONS).indexOf(word);
    g.click(where("wind") + 1, BUTTONS);
    t.check("the wind button turns the wind", S().wind === 1);
    g.click(where("plant") + 2, BUTTONS);
    t.check("the plant button plants", R.counts(S()).trees === CELLS - 1);
    g.click(where("strike"), BUTTONS);
    t.check("the strike button strikes", R.counts(S()).burning === 2);
    g.click(where("clear") + 4, BUTTONS);
    t.check("the clear button clears", R.counts(S()).bare === CELLS);
    // Walk along the two button rows and measure every clickable word.
    const widths = {};
    [RATES, BUTTONS].forEach((row) => { for (let c = 0; c < 50; c++) { const name = g.peek().screen.areaAt(c, row); if (name) widths[name] = (widths[name] || 0) + 1; } });
    t.check("there are eight buttons, each at least 4 characters wide", Object.keys(widths).length === 8 && Object.keys(widths).every((k) => widths[k] >= 4), JSON.stringify(widths));
  }

  // The longest things that can be shown.
  {
    R.plant(S());
    S().biggest = R.MOST; S().wind = 1; S().growth = 4; S().lightning = 5;
    S().cells.fill(FIRE);
    g.click(49, 0);
    const burningRow = g.row(0);
    R.plant(S()); S().cells.fill(TREE);
    g.click(49, 0);
    t.check("the longest values fit their rows", burningRow === "FOREST FIRE" + " ".repeat(17) + "trees 0   burning 1000" && g.row(0).endsWith("  trees 1000   burning 0")
      && g.row(1) === "biggest fire 99999" + " ".repeat(13) + "wind to the north ^" && g.row(2) === "growth 5 of 5" + " ".repeat(21) + "lightning 5 of 5", g.rows().slice(0, 3).join(" / "));
    t.clock.now += 5000; g.click(49, 0);
    t.check("the hint fits its row", g.row(SAYS).trimEnd() === "click a tree to strike it. Space strikes one too");
    t.check("no row is ever over 50 columns", g.rows().every((r) => r.length === 50));
    S().biggest = 0; S().wind = 0; S().growth = 2; S().lightning = 3;
  }

  // Time.
  t.section("Forest Fire: time, pausing and saving");
  {
    const before = g.peek().view.steps;
    g.go(3000);
    const done = g.peek().view.steps - before;
    t.check("it runs at about 10 steps a second (" + done + " in 3 seconds)", done >= 28 && done <= 31);
    const was = g.peek().view.steps;
    t.clock.now += 60 * 1000;
    g.peek().tick();
    t.check("after a stall it does not leap ahead", g.peek().view.steps - was <= 2);
    const began = process.hrtime.bigint();
    g.go(30000);
    const each = milliseconds(began) / 1000;
    t.check("a tick with its drawing takes " + each.toFixed(4) + " ms on average", each < 2, each.toFixed(4));
  }

  // Pausing.
  {
    // A full forest alight in ten places, so that fires are sure to be burning all through these checks.
    R.plant(S());
    for (let x = 2; x < 50; x += 5) R.strike(S(), x, 10);
    g.go(500);
    G.pause();
    const cells = Array.from(S().cells).join(""), steps = g.peek().view.steps;
    t.check("pausing stops the timer and says so", g.peek().timer === null && g.peek().view.paused && g.row(SAYS).startsWith("waiting for you to come back"));
    t.check("pausing saves the field", JSON.parse(t.store.forestFireField_v1).rows.join("") === R.pack(S()).rows.join(""));
    for (let i = 0; i < 50; i++) { t.clock.now += 30; g.peek().tick(); }
    t.clock.now += 3 * 60 * 60 * 1000;   // three hours away
    for (let i = 0; i < 50; i++) { t.clock.now += 30; g.peek().tick(); }
    g.tap("c"); g.tap("space"); g.click(5, TOP + 5);
    t.check("nothing moves during a long pause, and keys and clicks wait", Array.from(S().cells).join("") === cells && g.peek().view.steps === steps);
    G.resume();
    g.peek().tick();
    t.check("coming back does not jump ahead", g.peek().timer !== null && !g.peek().view.paused && g.peek().view.steps === steps && Array.from(S().cells).join("") === cells);
    g.go(1000);
    t.check("then it carries on", g.peek().view.steps - steps >= 9 && g.peek().view.steps - steps <= 11 && !g.row(SAYS).startsWith("waiting"));

    // Pause, close, open again.
    S().growth = 4; S().lightning = 1; S().wind = 2;
    G.pause();
    const kept = Array.from(S().cells).join(""), biggest = S().biggest, blaze = JSON.stringify(R.fires(S()));
    t.clock.now += 10 * 60 * 1000;
    G.stop();
    t.clock.now += 10 * 60 * 1000;
    g = t.open(G);
    t.check("pause, close and reopen: the field is just as it was", Array.from(S().cells).join("") === kept && S().biggest === biggest && JSON.stringify(R.fires(S())) === blaze && R.fires(S()).length >= 1, blaze);
    t.check("and so are the settings", S().growth === 4 && S().lightning === 1 && S().wind === 2 && g.row(1).endsWith("wind to the east >"));
    t.check("and it is running again", g.peek().timer !== null && !g.peek().view.paused);
    g.go(1000);
    t.check("it carries on from there", g.peek().view.steps >= 9);
  }

  // Closing.
  {
    const pre = g.root.children[0];
    G.stop();
    const saved = t.store.forestFireField_v1;
    t.check("closing leaves nothing running", g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0 && Object.keys(pre.listeners).length === 0);
    for (let i = 0; i < 20; i++) { t.clock.now += 30; g.peek().tick(); }
    G.key("space"); G.keyUp("space"); G.pause(); G.resume(); G.stop();
    t.check("and nothing happens after that, whatever is pressed", t.store.forestFireField_v1 === saved && g.peek().timer === null);
    t.check("it saves under forestFireField_v1 and nowhere else", Object.keys(t.store).sort().join(",") === "arcadeKeys_v1,forestFireField_v1", Object.keys(t.store).join(","));
  }

  // Damaged saves.
  {
    const tries = ["{not json", '"text"', "42", "null", "[]", '{"rows":["bad"]}', '{"rows":null,"growth":3}', JSON.stringify({ rows: new Array(20).fill("x".repeat(49)) })];
    let fine = true, note = "";
    tries.forEach((text) => {
      t.store.forestFireField_v1 = text;
      try {
        const h = t.open(G);
        const c = R.counts(h.peek().S);
        if (h.rows().length !== 26 || c.trees + c.saplings < 400 || c.burning !== 1 || h.peek().S.growth !== 2) { fine = false; note = text; }
        h.go(300);
        G.stop();
      } catch (e) { fine = false; note = text + " " + e; }
    });
    t.check("a damaged save does no harm: a new forest is made", fine, note);
    t.store.forestFireField_v1 = JSON.stringify({ rows: new Array(20).fill("T".repeat(25) + "?".repeat(25)), growth: 77, lightning: 2.5, wind: -1, biggest: "lots", owners: "all", sizes: 4 });
    const h = t.open(G);
    const c = R.counts(h.peek().S);
    t.check("a save with silly numbers keeps its field and gets the first settings", c.trees === 500 && c.bare === 500 && h.peek().S.growth === 2 && h.peek().S.lightning === 3 && h.peek().S.wind === 0 && h.peek().S.biggest === 0 && R.fires(h.peek().S).length === 0);
    h.go(500);
    G.stop();
  }
};
