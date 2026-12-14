// The checks for Grass, Rabbits, Foxes.
//
// Run them with:
//   node --experimental-vm-modules --no-warnings tests/game.js grass-rabbits-foxes
// The long run (30 meadows for 20000 steps each) takes about 25 seconds, so
// it is only done when asked for:
//   LONG=1 node --experimental-vm-modules --no-warnings tests/game.js grass-rabbits-foxes
module.exports = async function (t) {
  const { grassRabbitsFoxes: G } = await t.load("arcade/games/grass-rabbits-foxes.js");
  const R = G.rules;
  const SAVE = "grassRabbitsFoxesMeadow_v1";
  const ms = () => Number(process.hrtime.bigint()) / 1e6;

  // Timers that can be counted: the pretend browser's own never say
  // whether one is still running.
  const live = new Map();
  let nextTimer = 1;
  t.sandbox.setInterval = (fn, every) => { const id = nextTimer++; live.set(id, { fn, every }); return id; };
  t.sandbox.clearInterval = (id) => { live.delete(id); };

  // A random-number maker that always gives the same answer, so a check
  // can decide what the animals do: 0 means every chance comes off, 0.99
  // means none does. (All the grass seeds then fall on the first cell, far
  // from where these checks put their animals.)
  const always = (v) => ({ next: () => v, int: () => 0 });
  const near = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

  // ------------------------------------------------------------- the rules
  t.section("Grass, Rabbits, Foxes: the rules");
  const first = R.newMeadow(t.seeded("start"));
  const n0 = R.count(first);
  t.check("a new meadow is 50 by 17 with 140 rabbits and 36 foxes", R.WIDE === 50 && R.HIGH === 17 && first.grass.length === 850 && n0.rabbits === 140 && n0.foxes === 36, JSON.stringify(n0));
  t.check("about a third of a new meadow is grass", n0.grass > 230 && n0.grass < 370, String(n0.grass));
  const cells = new Set(first.animals.map((a) => a.y * 50 + a.x));
  t.check("no two animals share a cell, and all are inside", cells.size === 176 && first.animals.every((a) => a.x >= 0 && a.x < 50 && a.y >= 0 && a.y < 17 && first.at[a.y * 50 + a.x] === a));
  const again = R.newMeadow(t.seeded("start"));
  const rngA = t.seeded("same"), rngB = t.seeded("same");
  for (let i = 0; i < 300; i++) { R.step(first, rngA); R.step(again, rngB); }
  t.check("the same seed gives the same meadow, step for step", JSON.stringify(R.pack(first)) === JSON.stringify(R.pack(again)) && first.steps === 300);

  // Follow one meadow closely for 3000 steps.
  {
    const rng = t.seeded("close watch"), M = R.newMeadow(rng);
    let farMove = 0, farMeal = 0, hiddenMeal = 0, youngEaten = 0, badCount = 0, orphan = 0, badEnergy = 0, badIndex = 0, badGift = 0, meals = 0, births = 0, doubled = 0;
    for (let i = 0; i < 3000; i++) {
      const before = R.count(M), was = new Map();
      M.animals.forEach((a) => was.set(a.id, { x: a.x, y: a.y, e: a.e, kind: a.kind }));
      const tally = R.step(M, rng);
      const after = R.count(M), now = new Map();
      M.animals.forEach((a) => now.set(a.id, a));
      // Nobody moved more than one cell.
      M.animals.forEach((a) => { const w = was.get(a.id); if (w && near(a.x, a.y, w.x, w.y) > 1) farMove++; });
      // Every meal: the fox had not moved yet this step, the rabbit was on
      // one of the eight cells around it, and the rabbit is gone afterwards.
      // (The rabbit may be one that was born earlier in this same step.)
      const bornNow = new Set(tally.births.filter((b) => b.kind === "r").map((b) => b.young));
      tally.meals.forEach((m) => {
        meals++;
        const fox = was.get(m.fox), rabbit = was.get(m.rabbit);
        if (!rabbit && bornNow.has(m.rabbit)) youngEaten++;
        if (!fox || fox.kind !== "f" || fox.x !== m.from[0] || fox.y !== m.from[1]) farMeal++;
        else if (near(fox.x, fox.y, m.at[0], m.at[1]) !== 1) farMeal++;
        if ((!rabbit && !bornNow.has(m.rabbit)) || (rabbit && rabbit.kind !== "r") || now.has(m.rabbit)) farMeal++;
        // Grass only grows at the very start of a step, so if the cell is
        // bare now it was bare when the rabbit was caught on it.
        if (M.grass[m.at[1] * 50 + m.at[0]]) hiddenMeal++;
      });
      // The counts add up: nothing appears or vanishes without a reason.
      if (after.rabbits !== before.rabbits + tally.rabbitsBorn - tally.rabbitsStarved - tally.rabbitsEaten) badCount++;
      if (after.foxes !== before.foxes + tally.foxesBorn - tally.foxesStarved) badCount++;
      if (after.grass !== before.grass + tally.grew - tally.grazed) badCount++;
      if (tally.meals.length !== tally.rabbitsEaten || tally.births.length !== tally.rabbitsBorn + tally.foxesBorn) badCount++;
      for (let c = 0; c < 850; c++) if (M.grass[c] !== 0 && M.grass[c] !== 1) badCount++;
      // Every new animal has a parent of its own kind right next to it,
      // and got its energy from that parent.
      const young = new Set(tally.births.map((b) => b.young));
      M.animals.forEach((a) => { if (!was.has(a.id) && !young.has(a.id)) orphan++; });
      tally.births.forEach((b) => {
        births++;
        const parent = now.get(b.parent), child = now.get(b.young), old = was.get(b.parent);
        if (!old || old.kind !== b.kind) { orphan++; return; }
        if (child && parent && (child.kind !== b.kind || near(child.x, child.y, parent.x, parent.y) > 1)) orphan++;
        if (b.gave < 1) badGift++;
      });
      M.animals.forEach((a) => { if (!(a.e >= 1 && a.e <= (a.kind === "r" ? R.RABBIT_FULL : R.FOX_FULL)) || !Number.isInteger(a.e)) badEnergy++; });
      const seen = new Set();
      M.animals.forEach((a) => { const c = a.y * 50 + a.x; if (seen.has(c)) doubled++; seen.add(c); if (M.at[c] !== a) badIndex++; });
      if (M.at.filter((a) => a).length !== M.animals.length) badIndex++;
    }
    t.check("an animal never moves more than one cell a step (3000 steps)", farMove === 0, String(farMove));
    t.check("a fox only eats a rabbit next to it (" + meals + " meals)", farMeal === 0 && meals > 1000, farMeal + " of " + meals);
    t.check("a rabbit is never caught while it sits in grass", hiddenMeal === 0, String(hiddenMeal));
    t.check("the counts add up every step: born, starved, eaten, grown, grazed", badCount === 0, String(badCount));
    t.check("every new animal has a parent beside it that shared its energy (" + births + " births)", orphan === 0 && badGift === 0 && births > 1000, orphan + " " + badGift);
    t.check("energy stays a whole number between 1 and full", badEnergy === 0, String(badEnergy));
    t.check("there is never more than one animal on a cell", doubled === 0 && badIndex === 0, doubled + " " + badIndex);
  }

  // Energy is shared at a birth, not made.
  {
    let made = 0, tried = 0;
    for (let s = 0; s < 40; s++) {
      const M = R.blankMeadow();
      const mother = R.place(M, "r", 10, 8, 30);
      // Every chance comes off, so the rabbit has young at once.
      const tally = R.step(M, always(0));
      tried++;
      if (tally.births.length !== 1 || M.animals.length !== 2 || M.animals[0].e + M.animals[1].e !== 29 || M.animals[1].e !== 14 || mother.e !== 15) made++;
    }
    t.check("a birth shares the parent's energy: 29 becomes 15 and 14", made === 0 && tried === 40, String(made));
  }

  // One rabbit, one fox, one cell at a time.
  {
    let M = R.blankMeadow();
    M.grass[8 * 50 + 10] = 1;
    let r = R.place(M, "r", 10, 8, 10);
    let tally = R.step(M, always(0.99));
    t.check("a hungry rabbit on grass stays and eats it", r.x === 10 && r.y === 8 && M.grass[8 * 50 + 10] === 0 && r.e === 10 - 1 + R.GRASS_MEAL && tally.grazed === 1);

    M = R.blankMeadow();
    M.grass[8 * 50 + 11] = 1;
    r = R.place(M, "r", 10, 8, 10);
    R.step(M, always(0.5));
    t.check("a hungry rabbit hops to the grass next to it", r.x === 11 && r.y === 8 && M.grass[8 * 50 + 11] === 0 && r.e === 9 + R.GRASS_MEAL);

    M = R.blankMeadow();
    M.grass.fill(1);
    r = R.place(M, "r", 10, 8, R.RABBIT_FULL);
    R.step(M, always(0.99));
    t.check("a full rabbit leaves the grass alone", R.count(M).grass === 850 && r.e === R.RABBIT_FULL - 1);

    M = R.blankMeadow();
    r = R.place(M, "r", 10, 8, 1);
    tally = R.step(M, always(0.99));
    t.check("a rabbit that finds no grass starves", M.animals.length === 0 && tally.rabbitsStarved === 1 && M.at.every((a) => !a));

    M = R.blankMeadow();
    let f = R.place(M, "f", 10, 8, 20);
    r = R.place(M, "r", 11, 9, 20);
    tally = R.step(M, always(0));
    t.check("a fox eats a rabbit beside it on bare ground and takes its cell", M.animals.length === 1 && f.x === 11 && f.y === 9 && f.e === 19 + R.RABBIT_MEAL && tally.rabbitsEaten === 1);

    M = R.blankMeadow();
    f = R.place(M, "f", 10, 8, 20);
    r = R.place(M, "r", 11, 9, 20);
    tally = R.step(M, always(0.5));
    t.check("a pounce can miss: the fox stays where it is", tally.rabbitsEaten === 0 && f.x === 10 && f.y === 8 && R.count(M).rabbits === 1);

    M = R.blankMeadow();
    M.grass.fill(1);
    f = R.place(M, "f", 10, 8, 20);
    r = R.place(M, "r", 11, 9, R.RABBIT_FULL);     // full, so it will not eat its cover
    t.check("a fox cannot see a rabbit that sits in grass", R.rabbitInSight(M, f, t.seeded("x")) === null);
    M.grass[9 * 50 + 11] = 0;
    t.check("a fox sees a rabbit on bare ground", R.rabbitInSight(M, f, t.seeded("x")).rabbit === r);
    M = R.blankMeadow();
    f = R.place(M, "f", 10, 8, 20);
    r = R.place(M, "r", 14, 8, 20);
    t.check("a fox sees no further than " + R.FOX_SIGHT + " cells", R.rabbitInSight(M, f, t.seeded("x")) === null);
    R.place(M, "r", 13, 10, 20);
    const seen = R.rabbitInSight(M, f, t.seeded("x"));
    t.check("it sees one that is " + R.FOX_SIGHT + " cells away", seen && seen.far === 3 && seen.rabbit.x === 13);

    M = R.blankMeadow();
    f = R.place(M, "f", 10, 8, 20);
    r = R.place(M, "r", 13, 10, 5);
    // The fox has its turn first; the rabbit is not caught this step.
    R.step(M, always(0.99));
    t.check("a fox goes one cell toward a rabbit it can see", f.x === 11 && f.y === 9);

    M = R.blankMeadow();
    f = R.place(M, "f", 10, 8, R.FOX_FULL);
    r = R.place(M, "r", 11, 8, R.RABBIT_FULL);
    tally = R.step(M, always(0));
    t.check("a fox that is full does not hunt", tally.rabbitsEaten === 0 && tally.meals.length === 0 && M.animals.includes(r));

    M = R.blankMeadow();
    f = R.place(M, "f", 10, 8, 1);
    tally = R.step(M, always(0.99));
    t.check("a fox that catches nothing starves", M.animals.length === 0 && tally.foxesStarved === 1);

    M = R.blankMeadow();
    f = R.place(M, "f", 10, 8, 50);
    R.place(M, "f", 30, 8, 50);
    R.step(M, always(0));
    const lone = R.count(M).foxes;
    M = R.blankMeadow();
    f = R.place(M, "f", 0, 0, 50);
    R.place(M, "f", 1, 0, 50); R.place(M, "f", 0, 1, 50); R.place(M, "f", 1, 1, 50);
    R.step(M, always(0));
    t.check("a fox with room has a cub; foxes packed together do not", lone === 4 && R.count(M).foxes === 4, lone + " " + R.count(M).foxes);
  }

  // What the meadow does with part of the chain missing.
  {
    const rng = t.seeded("only rabbits"), M = R.blankMeadow();
    for (let i = 0; i < 850; i++) M.grass[i] = rng.next() < 0.35 ? 1 : 0;
    R.addAnimals(M, "r", 60, rng);
    let least = 60, foxSeen = 0;
    for (let i = 0; i < 4000; i++) { R.step(M, rng); const n = R.count(M); least = Math.min(least, n.rabbits); foxSeen += n.foxes; }
    t.check("rabbits alone live on, and no fox appears from nowhere", least > 20 && foxSeen === 0, least + " " + foxSeen);

    const rng2 = t.seeded("only foxes"), M2 = R.blankMeadow();
    R.addAnimals(M2, "f", 30, rng2);
    let gone = -1, rabbitSeen = 0;
    for (let i = 1; i <= 200 && gone < 0; i++) { R.step(M2, rng2); const n = R.count(M2); rabbitSeen += n.rabbits; if (!n.foxes) gone = i; }
    t.check("foxes alone all starve within " + R.FOX_FULL + " steps, and no rabbit appears", gone > 0 && gone <= R.FOX_FULL && rabbitSeen === 0, String(gone));

    const M3 = R.blankMeadow(), rng3 = t.seeded("empty");
    for (let i = 0; i < 500; i++) R.step(M3, rng3);
    t.check("an empty meadow grows grass and nothing else", M3.animals.length === 0 && R.count(M3).grass === 850);
  }

  {
    const rng = t.seeded("adding"), M = R.blankMeadow();
    t.check("adding ten puts ten on free cells", R.addAnimals(M, "r", 10, rng) === 10 && R.count(M).rabbits === 10 && M.animals.every((a) => a.e === R.RABBIT_START));
    t.check("adding three foxes puts three", R.addAnimals(M, "f", 3, rng) === 3 && R.count(M).foxes === 3 && M.animals.filter((a) => a.kind === "f").every((a) => a.e === R.FOX_START));
    R.addAnimals(M, "r", 830, rng);
    t.check("a nearly full meadow takes only what fits", R.addAnimals(M, "f", 10, rng) === 7 && M.animals.length === 850 && R.addAnimals(M, "r", 10, rng) === 0);
    t.check("a full meadow can still take a step", (R.step(M, rng), M.animals.length <= 850 && M.at.filter((a) => a).length === M.animals.length));
  }

  t.section("Grass, Rabbits, Foxes: the history lines");
  t.check("a history line is 25 wide, newest at the right", R.historyLine([4, 8]) === " ".repeat(23) + "▄█" && R.historyLine([]).length === 25);
  t.check("the tallest block is the biggest count; nothing is a gap", R.historyLine([0, 50, 100, 1]) === " ".repeat(21) + " ▄█▁");
  t.check("only the last 25 counts are shown", R.historyLine(new Array(40).fill(9).concat([90])) === "▁".repeat(24) + "█");
  t.check("small counts do not look big", R.historyLine([1, 2]) === " ".repeat(23) + "▁▂");
  {
    const rng = t.seeded("history"), M = R.newMeadow(rng);
    for (let i = 0; i < 49; i++) R.step(M, rng);
    const none = M.history.grass.length;
    R.step(M, rng);
    const one = M.history.grass.length === 1 && M.history.rabbits[0] === R.count(M).rabbits && M.history.foxes[0] === R.count(M).foxes;
    for (let i = 0; i < 50 * 30; i++) R.step(M, rng);
    t.check("a count is noted every 50 steps and 25 are kept", none === 0 && one && M.history.grass.length === 25 && M.history.rabbits.length === 25 && M.history.foxes.length === 25);
  }

  t.section("Grass, Rabbits, Foxes: saving");
  {
    const rng = t.seeded("saving"), M = R.newMeadow(rng);
    for (let i = 0; i < 120; i++) R.step(M, rng);
    const packed = JSON.parse(JSON.stringify(R.pack(M))), back = R.unpack(packed);
    t.check("a saved meadow comes back the same", JSON.stringify(R.pack(back)) === JSON.stringify(packed) && back.steps === 120 && back.history.grass.length === 2);
    t.check("what comes back can carry on", (R.step(back, rng), back.steps === 121 && back.at.filter((a) => a).length === back.animals.length));
    t.check("nonsense is not a meadow", [null, 5, "x", [], {}, { grass: "no" }, { grass: [] }, { grass: new Array(17).fill("short") }, { grass: new Array(17).fill(7) }].every((bad) => R.unpack(bad) === null));
    const odd = JSON.parse(JSON.stringify(packed));
    odd.rabbits = [[1, 1, 10], [1, 1, 10], [99, 1, 10], [2, -1, 10], [3, 3, 0], [4, 4, 9999], [5, 5, "9"], "x", null, [6, 6, 2.5], [7, 7, 20]];
    odd.foxes = { not: "a list" };
    odd.steps = 1e99;
    odd.history = { grass: [1, 2, "x"], rabbits: [1, -5, 3], foxes: [1, 2, 99999] };
    const tidy = R.unpack(odd);
    t.check("bad animals in a save are dropped and the rest kept", tidy && tidy.animals.length === 2 && tidy.animals[0].x === 1 && tidy.animals[1].x === 7 && tidy.steps === 0);
    t.check("bad history numbers become 0", tidy && JSON.stringify(tidy.history) === JSON.stringify({ grass: [1, 2, 0], rabbits: [1, 0, 3], foxes: [1, 2, 0] }));
    odd.history = { grass: [1], rabbits: [1, 2], foxes: [] };
    t.check("history lines of different lengths are dropped", R.unpack(odd).history.grass.length === 0);
  }

  t.section("Grass, Rabbits, Foxes: how long it lasts, and what a step costs");
  {
    const run = (seeds, steps) => {
      const out = { alive: 0, lasted: [], minR: 1e9, maxR: 0, minF: 1e9, maxF: 0, steps: 0, took: 0 };
      for (let s = 0; s < seeds; s++) {
        const rng = t.seeded("meadow-" + s), M = R.newMeadow(rng);
        let ok = true;
        const began = ms();
        for (let i = 1; i <= steps && ok; i++) {
          R.step(M, rng);
          out.steps++;
          if (i % 10 === 0) {
            const n = R.count(M);
            if (!n.rabbits || !n.foxes) { ok = false; out.lasted.push(i + (n.rabbits ? " (foxes gone)" : " (rabbits gone)")); }
            out.minR = Math.min(out.minR, n.rabbits); out.maxR = Math.max(out.maxR, n.rabbits);
            out.minF = Math.min(out.minF, n.foxes); out.maxF = Math.max(out.maxF, n.foxes);
          }
        }
        out.took += ms() - began;
        if (ok) out.alive++;
      }
      return out;
    };
    const short = run(6, 4000);
    t.check("6 seeded meadows still have all three after 4000 steps", short.alive === 6, short.lasted.join(", "));
    t.check("the numbers come in waves: rabbits " + short.minR + " to " + short.maxR + ", foxes " + short.minF + " to " + short.maxF, short.maxR > 2 * short.minR && short.maxF > 1.5 * short.minF);
    const each = short.took / short.steps;
    t.check("one step of the rules takes " + each.toFixed(3) + " ms on average (limit 2)", each < 2);
    if (process.env.LONG === "1") {
      const long = run(30, 20000);
      t.check("LONG: " + long.alive + " of 30 meadows still have all three after 20000 steps" + (long.lasted.length ? "; the others lasted " + long.lasted.join(", ") : "") +
        " (rabbits " + long.minR + " to " + long.maxR + ", foxes " + long.minF + " to " + long.maxF + ")", long.alive >= 27);
    }
  }

  // ------------------------------------------------------------ the screen
  t.section("Grass, Rabbits, Foxes: the screen");
  t.wipe();
  const g = t.open(G);
  const M = () => g.peek().M;
  const fits = () => g.rows().length === G.rows && g.rows().every((r) => Array.from(r).length === 50);
  const meadowText = () => g.rows().slice(1, 18).join("");
  const countChar = (ch) => meadowText().split(ch).length - 1;
  const meterMatches = () => {
    const n = R.count(M());
    const num = (row) => Number(g.row(row).slice(8, 11));
    return num(19) === n.grass && num(20) === n.rabbits && num(21) === n.foxes && g.row(19).startsWith("grass ") && g.row(20).startsWith("rabbits ") && g.row(21).startsWith("foxes ");
  };
  t.check("it is 23 rows of 50", G.rows === 23 && fits());
  t.check("the status line has the name and the step", g.row(0).startsWith("GRASS, RABBITS, FOXES ") && g.row(0).endsWith(" step 0"));
  t.check("the id, title and export name are right", G.id === "grass-rabbits-foxes" && G.title === "Grass, Rabbits, Foxes");
  t.check("it starts with the default meadow, already running", R.count(M()).rabbits === 140 && R.count(M()).foxes === 36 && live.size === 1 && g.peek().timer !== null);
  t.check("the meters show the counts in the meadow", meterMatches());
  t.check("the meadow shows one r for each rabbit and one F for each fox", countChar("r") === 140 && countChar("F") === 36);
  {
    const grassShown = countChar(","), grassFree = M().grass.filter((v, i) => v && !M().at[i]).length;
    t.check("grass is drawn wherever no animal stands on it", grassShown === grassFree && grassShown > 100, grassShown + " " + grassFree);
    const rabbit = M().animals.find((a) => a.kind === "r"), fox = M().animals.find((a) => a.kind === "f");
    const gi = M().grass.findIndex((v, i) => v && !M().at[i]);
    const looks = [g.look(rabbit.x, 1 + rabbit.y), g.look(fox.x, 1 + fox.y), g.look(gi % 50, 1 + Math.floor(gi / 50))];
    t.check("grass, rabbits and foxes each have a colour and a character of their own", new Set(looks).size === 3 && looks.every((l) => typeof l === "string") && g.peek().screen.charAt(rabbit.x, 1 + rabbit.y) === "r" && g.peek().screen.charAt(fox.x, 1 + fox.y) === "F");
    t.check("each meter row has the colour of its kind", g.look(0, 19) === looks[2] && g.look(0, 20) === looks[0] && g.look(0, 21) === looks[1] && g.look(14, 20) === looks[0]);
  }
  t.check("the buttons are on the last row", ["add rabbits", "add foxes", "slower", "faster", "reset"].every((w) => g.row(22).includes(w)) && g.row(22).trim().endsWith("reset"));
  t.check("every message fits the row", Object.keys(R.SAYS).every((k) => R.SAYS[k].length <= 50), Object.keys(R.SAYS).filter((k) => R.SAYS[k].length > 50).join());
  t.check("the message row starts with a hint", g.row(18).trim() === R.SAYS.hint);

  t.section("Grass, Rabbits, Foxes: time");
  g.go(1000);
  t.check("at speed 3 it takes about 8 steps a second", M().steps >= 7 && M().steps <= 9, String(M().steps));
  t.check("the screen follows the meadow as it runs", meterMatches() && g.row(0).endsWith("step " + M().steps) && countChar("r") === R.count(M()).rabbits && countChar("F") === R.count(M()).foxes && fits());
  {
    const writesOf = () => g.root.children[0].children.reduce((sum, line) => sum + line.writes, 0);
    g.tap("1");
    g.go(600);               // lets the picture settle
    const stepsWas = M().steps, writesWas = writesOf();
    let drew = 0;
    for (let i = 0; i < 10; i++) { t.clock.now += 30; g.peek().tick(); if (writesOf() !== writesWas) drew++; }
    t.check("between steps nothing is drawn again", M().steps <= stepsWas + 1 && drew <= 1, drew + " ticks drew");
    g.tap("3");
  }
  {
    const was = M().steps;
    t.clock.now += 60 * 1000;          // the Mac stalls for a minute
    g.peek().tick();
    t.check("a stall is not made up for with a jump", M().steps - was <= 2, String(M().steps - was));
  }
  {
    // What one tick costs with the screen: step, count and draw.
    g.tap("5");
    const stepsWas = M().steps, began = ms();
    g.go(30 * 400);
    const took = ms() - began, did = M().steps - stepsWas;
    t.check("at top speed a tick does one step: " + did + " steps in 400 ticks", did >= 350 && did <= 400, String(did));
    t.check("one tick with its drawing takes " + (took / 400).toFixed(3) + " ms on average (limit 2)", took / 400 < 2);
    g.tap("3");
  }

  t.section("Grass, Rabbits, Foxes: the keys");
  {
    let n = R.count(M());
    g.tap("r");
    t.check("R adds ten rabbits and says so", R.count(M()).rabbits === n.rabbits + 10 && g.row(18).trim() === R.SAYS.rabbitsIn && meterMatches());
    n = R.count(M());
    g.tap("f");
    t.check("F adds three foxes and says so", R.count(M()).foxes === n.foxes + 3 && R.count(M()).rabbits === n.rabbits && g.row(18).trim() === R.SAYS.foxesIn && meterMatches());
    g.go(3000);
    t.check("the note goes away after a few seconds", g.row(18).trim() === R.SAYS.hint);
    const speedShown = () => g.row(22)[32];
    g.tap("up");
    t.check("the up arrow speeds it up", g.peek().view.speed === 3 && speedShown() === "4");
    g.tap("up"); g.tap("up"); g.tap("up");
    t.check("it cannot go faster than 5", g.peek().view.speed === 4 && speedShown() === "5");
    g.tap("down");
    t.check("the down arrow slows it down", g.peek().view.speed === 3 && speedShown() === "4");
    for (let i = 0; i < 8; i++) g.tap("down");
    t.check("it cannot go slower than 1", g.peek().view.speed === 0 && speedShown() === "1");
    const was = M().steps;
    g.go(2000);
    t.check("at speed 1 it takes about 2 steps a second", M().steps - was >= 3 && M().steps - was <= 5, String(M().steps - was));
    t.check("the digits 1 to 5 set the speed", ["1", "2", "3", "4", "5"].every((d) => { g.tap(d); return g.peek().view.speed === Number(d) - 1 && speedShown() === d; }));
    g.tap("3");
    const before = JSON.stringify(R.pack(M()));
    ["6", "0", "9", "a", "z", "q"].forEach((k) => g.tap(k));
    t.check("other keys do nothing", JSON.stringify(R.pack(M())) === before && g.peek().view.speed === 2);

    // The arrows and Space alone.
    g.tap("right");
    t.check("the first left or right shows a marker on the first button", g.row(22).startsWith(">add rabbits"));
    n = R.count(M());
    g.tap("space");
    t.check("Space presses the marked button", R.count(M()).rabbits === n.rabbits + 10);
    g.tap("right");
    t.check("right moves the marker on", g.row(22).includes(">add foxes") && !g.row(22).startsWith(">"));
    n = R.count(M());
    g.tap("enter");
    t.check("Enter presses it too", R.count(M()).foxes === n.foxes + 3);
    g.tap("right"); g.tap("space");
    t.check("the marker reaches slower", g.row(22).includes(">slower") && g.peek().view.speed === 1);
    g.tap("right"); g.tap("space"); g.tap("space");
    t.check("and faster", g.row(22).includes("4>faster") && g.peek().view.speed === 3);
    g.tap("right");
    t.check("and reset", g.row(22).includes(">reset"));
    g.tap("right");
    t.check("then goes round to the start", g.row(22).startsWith(">add rabbits"));
    g.tap("left");
    t.check("left goes back, round the other way", g.row(22).includes(">reset"));
    g.tap("3");
  }
  {
    // Reset wants asking twice.
    g.go(1500);
    const stepsWas = M().steps;
    g.tap("n");
    t.check("N once only asks", M().steps === stepsWas && g.row(18).trim() === R.SAYS.sure);
    g.go(4000);
    t.check("left alone, the question goes away", g.row(18).trim() === R.SAYS.hint && M().steps > stepsWas);
    g.tap("n"); g.tap("r");
    g.tap("n");
    t.check("another key in between calls it off", M().steps > 0 && g.row(18).trim() === R.SAYS.sure);
    g.tap("n");
    t.check("N twice starts a new meadow", M().steps === 0 && R.count(M()).rabbits === 140 && R.count(M()).foxes === 36 && M().history.grass.length === 0 && g.row(0).endsWith("step 0"));
  }

  t.section("Grass, Rabbits, Foxes: the mouse");
  {
    const press = (word) => { const at = g.find(word); g.click(at.col + 1, at.row); };
    let n = R.count(M());
    press("add rabbits");
    t.check("a click on add rabbits adds ten", R.count(M()).rabbits === n.rabbits + 10);
    press("add foxes");
    t.check("a click on add foxes adds three", R.count(M()).foxes === n.foxes + 3);
    const speed = g.peek().view.speed;
    press("faster");
    t.check("a click on faster speeds it up", g.peek().view.speed === speed + 1);
    press("slower"); press("slower");
    t.check("a click on slower slows it down", g.peek().view.speed === speed - 1);
    g.tap("3");
    g.go(600);
    const stepsWas = M().steps;
    g.click(43, 22);
    t.check("a click on reset asks first", M().steps === stepsWas && g.row(18).trim() === R.SAYS.sure && g.look(42, 22) === false);
    g.click(46, 22);
    t.check("a second click starts a new meadow", M().steps === 0 && g.row(18).trim() === R.SAYS.fresh);
    const before = JSON.stringify(R.pack(M()));
    g.click(20, 8); g.click(0, 0); g.click(30, 19); g.click(49, 22); g.click(32, 22);
    t.check("a click anywhere else does nothing", JSON.stringify(R.pack(M())) === before);
  }

  t.section("Grass, Rabbits, Foxes: when a kind dies out");
  {
    const remove = (kind) => {
      const m = M();
      m.animals.filter((a) => a.kind === kind).forEach((a) => { m.at[a.y * 50 + a.x] = null; });
      const rest = m.animals.filter((a) => a.kind !== kind);
      m.animals.length = 0;
      rest.forEach((a) => m.animals.push(a));
    };
    g.go(3000);
    remove("f");
    g.go(200);
    t.check("with no foxes left it says so and offers three", g.row(18).trim() === R.SAYS.noFoxes && g.row(21).slice(8, 11).trim() === "0" && countChar("F") === 0);
    g.click(25, 18);
    t.check("a click on the message brings three foxes", R.count(M()).foxes === 3);
    g.go(3000);
    remove("r");
    g.go(200);
    t.check("with no rabbits left it says so and offers ten", g.row(18).trim() === R.SAYS.noRabbits && countChar("r") === 0);
    g.click(5, 18);
    t.check("a click on the message brings ten rabbits", R.count(M()).rabbits === 10);
    g.go(3000);
    remove("r"); remove("f");
    g.go(200);
    t.check("with nobody left it offers rabbits", g.row(18).trim() === R.SAYS.nobody && M().animals.length === 0);
    g.tap("r");
    t.check("R brings them back", R.count(M()).rabbits === 10);
    g.go(3000);
    t.check("then it asks for foxes again", g.row(18).trim() === R.SAYS.noFoxes);
    g.tap("f");

    // The longest values: a meadow as full as it can be, a huge step count.
    const m = M();
    R.addAnimals(m, "r", 850, t.seeded("fill"));
    m.steps = 999999999;
    m.history.grass = new Array(25).fill(850); m.history.rabbits = new Array(25).fill(850); m.history.foxes = new Array(25).fill(850);
    g.tap("5");
    t.check("the longest numbers still fit", fits() && g.row(0) === "GRASS, RABBITS, FOXES" + " ".repeat(15) + "step 999999999" && g.row(20).slice(0, 11) === "rabbits " + String(R.count(m).rabbits) && g.row(20).slice(12, 24) === "━".repeat(12) && g.row(20).slice(25) === "█".repeat(25) && g.row(22).trim().endsWith("reset"), g.row(0) + "/" + g.row(20));
    g.tap("r");
    t.check("a full meadow says it is full", g.row(18).trim() === R.SAYS.full && m.animals.length === 850);
    g.tap("n"); g.tap("n"); g.tap("3");
  }

  // ----------------------------------------------------- pausing and saving
  t.section("Grass, Rabbits, Foxes: pausing");
  g.go(2000);
  {
    G.pause();
    const frozen = JSON.stringify(R.pack(M()));
    t.check("pausing stops the timer and says so", live.size === 0 && g.peek().timer === null && g.row(18).trim() === R.SAYS.paused);
    t.check("pausing saves the meadow", JSON.stringify(R.pack(R.unpack(JSON.parse(t.store[SAVE])))) === frozen && JSON.parse(t.store[SAVE]).speed === 2);
    g.go(5000);
    g.tap("r"); g.tap("f"); g.tap("up"); g.tap("n"); g.tap("n");
    g.click(3, 22); g.click(16, 22);
    t.check("nothing moves and no key or click counts while paused", JSON.stringify(R.pack(M())) === frozen && g.peek().view.speed === 2);
    G.pause();
    t.check("pausing twice is the same as once", live.size === 0);
    t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
    G.resume();
    t.check("after a long pause it is just as it was", JSON.stringify(R.pack(M())) === frozen && live.size === 1 && g.row(18).trim() === R.SAYS.hint);
    G.resume();
    t.check("resuming twice starts only one timer", live.size === 1);
    const was = M().steps;
    g.go(1000);
    t.check("then it carries on at its own pace", M().steps - was >= 7 && M().steps - was <= 9, String(M().steps - was));
  }
  {
    // Pause, then close, then open again.
    g.tap("4"); g.tap("r");
    G.pause();
    const frozen = JSON.stringify(R.pack(M()));
    t.clock.now += 10 * 60 * 1000;
    G.stop();
    t.check("stop leaves nothing running", live.size === 0 && g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0);
    const kept = JSON.stringify(R.pack(M()));
    g.peek().tick(); g.peek().tick();
    G.key("r"); G.pause(); G.resume();
    t.check("a closed game does nothing at all", JSON.stringify(R.pack(M())) === kept && live.size === 0);
    t.clock.now += 24 * 60 * 60 * 1000;     // a day later
    const g2 = t.open(G);
    t.check("pause, close, reopen: the same meadow and speed, running again", JSON.stringify(R.pack(g2.peek().M)) === frozen && g2.peek().view.speed === 3 && live.size === 1 && g2.peek().view.paused === false);
    t.check("the reopened screen shows it", g2.row(0).endsWith("step " + g2.peek().M.steps) && g2.row(22)[32] === "4" && g2.row(18).trim() === R.SAYS.hint);
    const was = g2.peek().M.steps;
    g2.go(1000);
    t.check("and it runs on from there", g2.peek().M.steps > was);

    // It saves by itself every ten seconds while it runs.
    const savedSteps = () => JSON.parse(t.store[SAVE]).steps;
    const atOpen = savedSteps();
    g2.go(11000);
    t.check("it saves by itself as it runs", savedSteps() > atOpen);
    G.stop();
    t.check("closing saves where it got to", savedSteps() === g2.peek().M.steps && live.size === 0);
  }

  t.section("Grass, Rabbits, Foxes: damaged saves");
  {
    const opensFresh = (text) => {
      t.store[SAVE] = text;
      let ok = true, g3 = null;
      try { g3 = t.open(G); g3.go(300); } catch (e) { ok = false; }
      const n = ok ? R.count(g3.peek().M) : null;
      const good = ok && n.rabbits > 100 && n.foxes > 20 && g3.rows().every((r) => r.length === 50) && g3.peek().view.speed === 2;
      G.stop();
      return good;
    };
    t.check("a save that is not JSON gives a new meadow", opensFresh("{{{not json"));
    t.check("a save of the wrong shape gives a new meadow", opensFresh(JSON.stringify({ v: 1, grass: [1, 2, 3], rabbits: "many" })) && opensFresh("7") && opensFresh("[]") && opensFresh("null"));
    const good = R.pack(R.newMeadow(t.seeded("half good")));
    const taken = new Set(good.rabbits.map((a) => a[1] * 50 + a[0]));
    const spare = [0, 1, 2, 3].map((k) => { let c = k * 200; while (taken.has(c)) c++; taken.add(c); return [c % 50, Math.floor(c / 50)]; });
    t.store[SAVE] = JSON.stringify(Object.assign({}, good, { speed: "fast", foxes: [[spare[0][0], spare[0][1], 1e9], [spare[1][0], spare[1][1], 30]], steps: -4, history: 12 }));
    const g4 = t.open(G);
    t.check("a half good save keeps what is good", R.count(g4.peek().M).rabbits === 140 && R.count(g4.peek().M).foxes === 1 && g4.peek().M.steps === 0 && g4.peek().view.speed === 2, JSON.stringify(R.count(g4.peek().M)) + g4.peek().view.speed);
    G.stop();
    t.store[SAVE] = JSON.stringify(Object.assign({}, good, { speed: 99 }));
    const g5 = t.open(G);
    t.check("a speed that is too big becomes the top speed", g5.peek().view.speed === 4 && g5.row(22)[32] === "5");
    G.stop();
    t.check("nothing is left running at the end", live.size === 0);
  }
};
