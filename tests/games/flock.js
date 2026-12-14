// The checks for Flock.
//
//   node --experimental-vm-modules --no-warnings tests/game.js flock
module.exports = async function (t) {
  const { flock: G } = await t.load("arcade/games/flock.js");
  const R = G.rules;
  const { WIDE, HIGH, SPACE_W, SPACE_H, MIN_SPEED, MAX_SPEED, CRUISE } = R;
  const milliseconds = (from) => Number(process.hrtime.bigint() - from) / 1e6;
  const STEP = 1 / 30;                   // the game takes about 30 steps a second
  const still = { next: () => 0.5 };     // "chance" that never turns a bird, for the exact checks
  const bird = (x, y, vx, vy) => ({ x, y, vx, vy, whim: 0, scared: false });
  const flockOf = (birds, apart, align, together) => ({ birds, apart, align, together, hawk: null, seed: null, inStep: 0 });
  const gap = (a, b) => Math.hypot(R.wrapGap(a.x - b.x, SPACE_W), R.wrapGap(a.y - b.y, SPACE_H));
  const speedOf = (b) => Math.hypot(b.vx, b.vy);
  // Is every bird inside the box and flying at a speed a bird can fly at?
  const sound = (F) => F.birds.every((b) => b.x >= 0 && b.x < SPACE_W && b.y >= 0 && b.y < SPACE_H && speedOf(b) >= MIN_SPEED - 1e-6 && speedOf(b) <= MAX_SPEED + 1e-6);
  // How many separate groups there are: birds within 5 of each other are in one group.
  const groups = (F) => {
    const n = F.birds.length, id = new Array(n).fill(-1);
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (id[i] >= 0) continue;
      const todo = [i]; id[i] = k;
      while (todo.length) { const a = todo.pop(); for (let j = 0; j < n; j++) if (id[j] < 0 && gap(F.birds[a], F.birds[j]) < 5) { id[j] = k; todo.push(j); } }
      k++;
    }
    return k;
  };
  // Thirty birds all in one small patch, flying every which way.
  const clump = (seed) => {
    const rng = t.seeded(seed), F = R.newFlock(30, rng);
    F.birds.forEach((b) => { b.x = 23 + rng.next() * 4; b.y = 18 + rng.next() * 4; });
    return { F, rng };
  };

  // ------------------------------------------------------------ the rules
  t.section("Flock: the rules");
  {
    const F = R.newFlock(30, t.seeded("new"));
    t.check("a new flock is 30 birds inside the box, all at their usual speed", F.birds.length === 30 && sound(F) && F.birds.every((b) => Math.abs(speedOf(b) - CRUISE) < 1e-9) && F.apart === 3 && F.align === 3 && F.together === 3);
    t.check("the box is 50 by 20 characters, and twice as many units down as rows, for the tall characters", WIDE === 50 && HIGH === 20 && SPACE_W === 50 && SPACE_H === 40 && R.ASPECT === 2);
    const rng = t.seeded("count");
    const sizes = [0, 4, 5, 17.9, 60, 61, 1000, NaN, "x", -3].map((n) => R.setCount(F, n, rng));
    t.check("there are never fewer than 5 birds or more than 60", sizes.join(",") === "5,5,5,17,60,60,60,5,5,5" && F.birds.length === 5, sizes.join(","));
    const first = F.birds[0];
    R.setCount(F, 40, rng); R.setCount(F, 10, rng);
    t.check("new birds join at the end and the newest leave first", F.birds.length === 10 && F.birds[0] === first);
  }
  t.check("the edges join up: the short way across counts", R.wrapGap(49, 50) === -1 && R.wrapGap(-49, 50) === 1 && R.wrapGap(10, 50) === 10 && R.wrapPlace(-1, 50) === 49 && R.wrapPlace(50.5, 50) === 0.5 && R.wrapPlace(7, 40) === 7);
  {
    const ways = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]].map((v) => R.glyph(v[0] * 8, v[1] * 8)).join("");
    t.check("a bird is drawn pointing the way it flies: > / ^ \\ < / v \\", ways === ">/^\\</v\\" && R.glyph(8, -1) === ">" && R.glyph(-1, -8) === "^" && R.GLYPHS.every((g) => g.length === 1), ways);
    let inside = true;
    for (let x = 0; x < 50; x += 0.37) for (let y = 0; y < 40; y += 0.41) { const c = R.cellOf(x, y); if (c.col !== Math.floor(x) || c.row !== Math.floor(y / 2)) inside = false; }
    const edge = R.cellOf(50, 40), under = R.cellOf(-0.1, -0.1);
    t.check("every place in the box falls in a cell of the box", inside && edge.col === 49 && edge.row === 19 && under.col === 0 && under.row === 0);
  }

  // One bird by itself.
  {
    const F = flockOf([bird(49.5, 39.5, 8, 0)], 3, 3, 3);
    for (let i = 0; i < 30; i++) R.step(F, STEP, still);
    const b = F.birds[0];
    t.check("a bird alone flies straight on, and comes back on the other side at the edge", Math.abs(b.x - 7.5) < 1e-6 && Math.abs(b.y - 39.5) < 1e-6 && Math.abs(b.vx - 8) < 1e-9 && b.vy === 0, JSON.stringify(b));
    const slow = flockOf([bird(10, 10, 5, 0)], 3, 3, 3), fast = flockOf([bird(30, 30, 0, -13)], 3, 3, 3);
    for (let i = 0; i < 90; i++) { R.step(slow, STEP, still); R.step(fast, STEP, still); }
    t.check("a slow bird and a fast one both settle back to the usual speed", Math.abs(speedOf(slow.birds[0]) - CRUISE) < 0.2 && Math.abs(speedOf(fast.birds[0]) - CRUISE) < 0.2 && fast.birds[0].vx === 0, speedOf(slow.birds[0]) + " " + speedOf(fast.birds[0]));
  }

  // Each rule by itself, on two birds, with no chance in it.
  {
    const pair = (apart, align, together, second) => {
      const F = flockOf([bird(20, 20, 8, 0), second], apart, align, together);
      for (let i = 0; i < 30; i++) R.step(F, STEP, still);
      return F;
    };
    const none = pair(0, 0, 0, bird(20, 21, 8, 0));
    const apart = pair(3, 0, 0, bird(20, 21, 8, 0));
    t.check("apart: two birds too close move away from each other (1.0 becomes " + gap(apart.birds[0], apart.birds[1]).toFixed(1) + ")", gap(apart.birds[0], apart.birds[1]) > 2 && Math.abs(gap(none.birds[0], none.birds[1]) - 1) < 1e-6);
    const farOff = pair(5, 0, 0, bird(20, 23.5, 8, 0));
    t.check("apart does nothing to birds that are not too close", Math.abs(gap(farOff.birds[0], farOff.birds[1]) - 3.5) < 1e-6 && R.NEAR < 3.5);
    const angle = (F) => Math.acos((F.birds[0].vx * F.birds[1].vx + F.birds[0].vy * F.birds[1].vy) / (speedOf(F.birds[0]) * speedOf(F.birds[1]))) * 180 / Math.PI;
    const align = pair(0, 3, 0, bird(20, 24, 0, 8)), alignOff = pair(0, 0, 0, bird(20, 24, 0, 8));
    t.check("align: two birds flying 90 degrees apart turn the same way (" + angle(align).toFixed(0) + " degrees after a second)", angle(align) < 25 && Math.abs(angle(alignOff) - 90) < 1e-6, String(angle(align)));
    const together = pair(0, 0, 3, bird(20, 26, 8, 0));
    t.check("together: two birds flying side by side drift toward each other (6.0 becomes " + gap(together.birds[0], together.birds[1]).toFixed(1) + ")", gap(together.birds[0], together.birds[1]) < 5.5);
    const blind = pair(5, 5, 5, bird(20, 28, 0, 8));
    t.check("a bird takes no notice of one too far away to see", R.SEE < 8 && blind.birds[0].vx === 8 && blind.birds[0].vy === 0 && blind.birds[1].vx === 0 && blind.birds[1].vy === 8 && blind.inStep === 0);
    const across = pair(0, 3, 0, bird(20, 38, 0, 8));
    const edgePair = flockOf([bird(1, 20, 0, 8), bird(49, 20, 8, 0)], 0, 3, 0);
    for (let i = 0; i < 30; i++) R.step(edgePair, STEP, still);
    t.check("birds see each other across the edge of the box", angle(edgePair) < 25 && Math.abs(angle(across) - 90) < 1e-6);
    // The stronger a rule is set, the harder it pulls.
    const weak = pair(1, 0, 0, bird(20, 21, 8, 0)), strong = pair(5, 0, 0, bird(20, 21, 8, 0));
    t.check("a rule set stronger pulls harder", gap(strong.birds[0], strong.birds[1]) > gap(weak.birds[0], weak.birds[1]) && gap(weak.birds[0], weak.birds[1]) > 1.05);
  }

  // The apart rule alone, from a clump.
  let apartOnly = 0;
  {
    const seen = [];
    let fine = true, startsAt = 0;
    ["one", "two", "three"].forEach((seed) => {
      const { F, rng } = clump("apart " + seed);
      F.align = 0; F.together = 0;
      startsAt = Math.max(startsAt, R.nearest(F));
      let sum = 0, n = 0;
      for (let s = 0; s < 60 * 30; s++) { R.step(F, STEP, rng); if (s >= 20 * 30) { sum += R.nearest(F); n++; } if (!sound(F)) fine = false; }
      seen.push(sum / n);
    });
    apartOnly = Math.min(...seen);
    t.check("with only the apart rule a clump of birds spreads out: the nearest neighbour goes from under " + startsAt.toFixed(1) + " to " + seen.map((v) => v.toFixed(1)).join(", ") + " away",
      startsAt < 1 && apartOnly > 3.4 && fine, seen.join(" "));
  }

  // All three rules.
  {
    const means = [], steps = [];
    let low = 99, high = 0, fine = true, groupsAtStart = 0, groupsLater = 0, apartStep = 0;
    ["one", "two", "three", "four", "five"].forEach((seed) => {
      const rng = t.seeded("all " + seed), F = R.newFlock(30, rng);
      groupsAtStart += groups(F) / 5;
      let sum = 0, n = 0, inStep = 0, g = 0, gn = 0;
      for (let s = 0; s < 60 * 30; s++) {
        R.step(F, STEP, rng);
        if (s >= 20 * 30) { const d = R.nearest(F); sum += d; n++; inStep += F.inStep; low = Math.min(low, d); high = Math.max(high, d); if (s % 30 === 0) { g += groups(F); gn++; } }
        if (!sound(F)) fine = false;
      }
      means.push(sum / n); steps.push(inStep / n); groupsLater += g / gn / 5;
      // The same start with only the apart rule, to compare.
      const rng2 = t.seeded("all " + seed), F2 = R.newFlock(30, rng2);
      F2.align = 0; F2.together = 0;
      let other = 0;
      for (let s = 0; s < 60 * 30; s++) { R.step(F2, STEP, rng2); if (s >= 20 * 30) other += F2.inStep / (40 * 30); }
      apartStep = Math.max(apartStep, other);
    });
    t.check("with all three rules the average distance to the nearest neighbour settles between " + Math.min(...means).toFixed(2) + " and " + Math.max(...means).toFixed(2) + " (never outside " + low.toFixed(2) + " to " + high.toFixed(2) + ")",
      Math.min(...means) > 2.2 && Math.max(...means) < 3.2 && low > 1.2 && high < 4.6 && fine, means.join(" ") + " " + low + " " + high);
    t.check("which is closer together than with the apart rule alone (" + apartOnly.toFixed(1) + ")", Math.max(...means) < apartOnly - 0.4);
    t.check("and the birds end up flying the same way as their neighbours: " + steps.map((v) => Math.round(v * 100) + "%").join(", "), Math.min(...steps) > 0.85, steps.join(" "));
    t.check("without align and together they do not (" + Math.round(apartStep * 100) + "% at most)", apartStep < 0.4, String(apartStep));
    t.check("flocks form: about " + groupsAtStart.toFixed(0) + " scattered groups at the start become about " + groupsLater.toFixed(1), groupsAtStart > 10 && groupsLater < 6 && groupsLater >= 1, groupsAtStart + " " + groupsLater);
  }

  // The hawk.
  {
    // One bird flying straight at it.
    const F = flockOf([bird(10, 20, 8, 0)], 3, 3, 3);
    F.hawk = { x: 25, y: 20 };
    let closest = 99, scaredAt = -1, top = 0;
    for (let s = 0; s < 150; s++) {
      R.step(F, STEP, still);
      const d = gap(F.birds[0], F.hawk);
      closest = Math.min(closest, d);
      if (F.birds[0].scared && scaredAt < 0) scaredAt = d;
      top = Math.max(top, speedOf(F.birds[0]));
    }
    t.check("a bird flying straight at the hawk turns back before it gets there (no nearer than " + closest.toFixed(1) + ")", closest > 3 && F.birds[0].vx < 0 && scaredAt > 0 && scaredAt <= R.HAWK_SEES);
    t.check("a frightened bird flies faster, but never over the top speed", top > CRUISE + 2 && top <= MAX_SPEED + 1e-6, String(top));
    const calm = flockOf([bird(10, 20, 8, 0)], 3, 3, 3);
    calm.hawk = { x: 25, y: 35 };
    for (let s = 0; s < 150; s++) R.step(calm, STEP, still);
    t.check("a bird that never comes near the hawk is not frightened", !calm.birds[0].scared && calm.birds[0].vx === 8 && calm.birds[0].vy === 0);

    // A whole flock, with and without a hawk in the middle.
    let nearWith = 99, nearWithout = 99, fine = true;
    ["one", "two", "three"].forEach((seed) => {
      for (const hawk of [true, false]) {
        const rng = t.seeded("hawk " + seed), flock = R.newFlock(30, rng);
        for (let s = 0; s < 300; s++) R.step(flock, STEP, rng);
        const spot = { x: 25, y: 20 };
        if (hawk) flock.hawk = spot;
        for (let s = 0; s < 900; s++) {
          R.step(flock, STEP, rng);
          if (!sound(flock)) fine = false;
          if (s < 30) continue;          // give them a second to get clear
          flock.birds.forEach((b) => { const d = gap(b, spot); if (hawk) nearWith = Math.min(nearWith, d); else nearWithout = Math.min(nearWithout, d); });
        }
      }
    });
    t.check("a flock keeps clear of the hawk: no bird nearer than " + nearWith.toFixed(1) + " in 30 seconds (" + nearWithout.toFixed(1) + " with no hawk there)", nearWith > 3 && nearWithout < 1 && fine);
  }

  // Seed.
  {
    const rng = t.seeded("seed"), F = R.newFlock(30, rng);
    for (let s = 0; s < 300; s++) R.step(F, STEP, rng);
    R.dropSeed(F, 25, 20);
    const spot = { x: 25, y: 20 };
    const close = F.birds.filter((b) => gap(b, spot) < R.SEED_REACH), away = F.birds.filter((b) => gap(b, spot) >= R.SEED_REACH + 4);
    const mean = (list) => list.reduce((a, b) => a + gap(b, spot), 0) / list.length;
    const before = mean(close);
    for (let s = 0; s < 120; s++) R.step(F, STEP, rng);
    const during = mean(close);
    t.check("birds near the seed come down to it (" + close.length + " birds, from " + before.toFixed(1) + " away to " + during.toFixed(1) + ")", close.length >= 5 && during < 5 && during < before / 2 && F.seed !== null, before + " " + during);
    t.check("at the seed they slow down", close.filter((b) => gap(b, spot) < R.SEED_NEAR).every((b) => speedOf(b) < CRUISE) && sound(F));
    for (let s = 0; s < 60; s++) R.step(F, STEP, rng);
    const lasted = F.seed !== null;
    for (let s = 0; s < 5; s++) R.step(F, STEP, rng);
    t.check("the seed lasts " + R.SEED_SECONDS + " seconds and then is gone", lasted && F.seed === null);
    for (let s = 0; s < 150; s++) R.step(F, STEP, rng);
    t.check("then the birds fly off again", mean(close) > during + 2, String(mean(close)));
    // A hawk at the seed wins.
    const one = flockOf([bird(20, 20, 8, 0)], 3, 3, 3);
    R.dropSeed(one, 25, 20); one.hawk = { x: 25, y: 20 };
    for (let s = 0; s < 60; s++) R.step(one, STEP, still);
    // The same bird with seed there and no hawk, to compare.
    const fed = flockOf([bird(20, 20, 8, 0)], 3, 3, 3);
    R.dropSeed(fed, 25, 20);
    let fedNearest = 99, shyNearest = gap(one.birds[0], spot);
    for (let s = 0; s < 60; s++) { R.step(fed, STEP, still); fedNearest = Math.min(fedNearest, gap(fed.birds[0], spot)); }
    t.check("a bird will not come to seed with a hawk on it (it stays " + shyNearest.toFixed(1) + " away; with no hawk it gets within " + fedNearest.toFixed(1) + ")", shyNearest > 4 && fedNearest < 1.5, shyNearest + " " + fedNearest);
    R.dropSeed(one, -3, 85);
    t.check("seed is always inside the box", one.seed.x === 47 && one.seed.y === 5 && one.seed.left === R.SEED_SECONDS);
  }

  // Speed limits, with everything going on at once, and the cost of a step.
  {
    let fine = true, slowest = 99, fastest = 0;
    const rng = t.seeded("limits"), F = R.newFlock(R.MOST, rng);
    F.apart = 5; F.align = 5; F.together = 5;
    const began = process.hrtime.bigint();
    const STEPS = 6000;
    for (let s = 0; s < STEPS; s++) {
      if (s % 200 === 0) F.hawk = s % 400 === 0 ? { x: rng.next() * 50, y: rng.next() * 40 } : null;
      if (s % 500 === 0) R.dropSeed(F, rng.next() * 50, rng.next() * 40);
      if (s === 3000) { F.apart = 0; F.align = 0; F.together = 5; }
      R.step(F, s % 7 === 0 ? 0.1 : STEP, rng);       // now and then a slow moment
      for (const b of F.birds) { const v = speedOf(b); slowest = Math.min(slowest, v); fastest = Math.max(fastest, v); if (!(b.x >= 0 && b.x < SPACE_W && b.y >= 0 && b.y < SPACE_H)) fine = false; }
    }
    const each = milliseconds(began) / STEPS;
    t.check("speeds always stay between the limits: " + slowest.toFixed(2) + " to " + fastest.toFixed(2) + " (limits " + MIN_SPEED + " and " + MAX_SPEED + ")", slowest >= MIN_SPEED - 1e-6 && fastest <= MAX_SPEED + 1e-6 && fastest > 12.9 && slowest < 5.1);
    t.check("and no bird ever leaves the box", fine);
    t.check("one step with the largest flock (" + R.MOST + " birds) takes " + each.toFixed(4) + " ms on average (well under 2 ms)", each < 1, each.toFixed(4));
    const stuck = flockOf([bird(5, 5, 0, 0), bird(5, 5, 0, 0)], 0, 0, 0);
    R.step(stuck, STEP, t.seeded("stuck"));
    t.check("a bird that has somehow stopped sets off again", sound(stuck));
  }

  // The saved settings.
  {
    const first = R.tidy(null);
    t.check("with nothing saved the settings are 30 birds and 3 for each rule", JSON.stringify(first) === JSON.stringify({ birds: 30, apart: 3, align: 3, together: 3 }));
    const kept = R.tidy({ birds: 55, apart: 0, align: 5, together: 1 });
    t.check("good settings are kept", JSON.stringify(kept) === JSON.stringify({ birds: 55, apart: 0, align: 5, together: 1 }));
    const odd = R.tidy({ birds: 1000, apart: -1, align: 2.5, together: "lots" });
    const junk = ["text", 7, [], { birds: null }].map((v) => JSON.stringify(R.tidy(v)));
    t.check("silly settings get their first values", JSON.stringify(odd) === JSON.stringify(first) && junk.every((j) => j === JSON.stringify(first)));
  }

  // ------------------------------------------------------------- the game
  t.section("Flock: on the screen");
  t.wipe();
  let g = t.open(G);
  const F = () => g.peek().F;
  const TOP = 2, SAYS = 22, BUTTONS = 23;
  const box = () => g.rows().slice(TOP, TOP + HIGH);
  const birdsDrawn = () => box().join("").replace(/[ .W]/g, "").length;
  const spots = () => F().birds.map((b) => b.x.toFixed(6) + "," + b.y.toFixed(6)).join(" ");
  const leave = () => g.root.children[0].listeners.mouseleave();
  t.check("it is 24 rows of 50", G.rows === 24 && g.rows().length === 24 && g.rows().every((r) => r.length === 50));
  t.check("the name is on the status line, with how far the birds fly the same way", g.row(0).startsWith("FLOCK") && /flying the same way \d+%$/.test(g.row(0)), g.row(0));
  t.check("the second row shows the number of birds and the three rules", g.row(1) === "[birds 30]   apart 3    align 3    together 3     ", JSON.stringify(g.row(1)));
  t.check("the chosen setting is bright and the others dim", g.look(1, 1) === false && g.look(13, 1) === true && g.look(24, 1) === true && g.look(35, 1) === true);
  t.check("thirty birds are drawn, each as one of the pointing characters", birdsDrawn() >= 24 && birdsDrawn() <= 30 && /^[<>^v\/\\ ]*$/.test(box().join("")), String(birdsDrawn()));
  {
    const b = F().birds[0], c = R.cellOf(b.x, b.y);
    const here = F().birds.filter((o) => { const oc = R.cellOf(o.x, o.y); return oc.col === c.col && oc.row === c.row; }).map((o) => R.glyph(o.vx, o.vy));
    t.check("a bird is drawn in its own cell, pointing its own way", here.indexOf(g.row(TOP + c.row)[c.col]) >= 0);
  }
  {
    const was = spots();
    g.go(500);
    t.check("the birds are flying the moment it opens", spots() !== was && g.peek().timer !== null);
    g.go(10000);
    // The figure on the status line, averaged over the next five seconds.
    let sum = 0, shown = 0;
    for (let i = 0; i < 25; i++) { g.go(200); sum += F().inStep / 25; shown += Number(g.row(0).trim().split(" ").pop().slice(0, -1)) / 25; }
    t.check("after ten seconds most fly the same way as their neighbours (" + Math.round(shown) + "% on the status line)", sum > 0.5 && Math.abs(shown - sum * 100) < 1.5, sum + " " + shown);
  }

  t.section("Flock: keys and mouse");
  {
    g.tap("down");
    t.check("down chooses the next setting, and says what it is", g.peek().view.chosen === 1 && g.row(1).startsWith(" birds 30   [apart 3]") && g.row(SAYS).trimEnd() === "apart: how hard they keep clear of each other", g.row(SAYS));
    g.tap("right"); g.tap("right");
    t.check("right turns it up", F().apart === 5 && g.peek().set.apart === 5 && g.row(1).indexOf("[apart 5]") === 12);
    g.tap("right");
    t.check("and no higher than 5", F().apart === 5 && g.row(SAYS).startsWith("apart is as strong as it goes"));
    for (let i = 0; i < 5; i++) g.tap("left");
    t.check("left turns it down, to nothing", F().apart === 0 && g.row(1).indexOf("[apart 0]") === 12);
    g.tap("left");
    t.check("and no lower", F().apart === 0 && g.row(SAYS).startsWith("apart is off already"));
    g.tap("down"); g.tap("left");
    const align = F().align === 2 && g.row(1).indexOf("[align 2]") === 23 && g.row(SAYS).trimEnd() === "align: how much they turn to fly the same way";
    g.tap("down"); g.tap("right");
    t.check("the same for align and together", align && F().together === 4 && g.row(1).indexOf("[together 4]") === 34 && g.row(SAYS).trimEnd() === "together: how much they drift to the middle", g.row(1));
    g.tap("down");
    t.check("down from the last goes round to the first", g.peek().view.chosen === 0 && g.row(1).startsWith("[birds 30]") && g.row(SAYS).startsWith("birds: how many there are, 5 to 60"));
    g.tap("right");
    t.check("right adds five birds", F().birds.length === 35 && g.peek().set.birds === 35 && g.row(1).startsWith("[birds 35]"));
    for (let i = 0; i < 8; i++) g.tap("right");
    t.check("up to 60 and no more", F().birds.length === 60 && g.row(1).startsWith("[birds 60]") && g.row(SAYS).startsWith("no more than 60 birds"));
    for (let i = 0; i < 14; i++) g.tap("left");
    t.check("left takes five away, down to 5 and no fewer", F().birds.length === 5 && g.row(1).startsWith("[birds 5] ") && g.row(SAYS).startsWith("no fewer than 5 birds") && birdsDrawn() <= 5 && birdsDrawn() >= 1);
    g.tap("up");
    t.check("up chooses the one before, going round", g.peek().view.chosen === 3 && g.row(1).indexOf("[together 4]") === 34);
    t.check("every change is saved as it is made", JSON.stringify(JSON.parse(t.store.flockSettings_v1)) === JSON.stringify({ v: 1, birds: 5, apart: 0, align: 2, together: 4 }), t.store.flockSettings_v1);

    // Space.
    g.go(300);
    g.tap("space");
    const was = spots();
    t.check("Space stops the birds, and the timer with them", g.peek().view.held && g.peek().timer === null && g.row(SAYS).startsWith("stopped. Space sets them flying again") && g.row(BUTTONS).startsWith("[go]"));
    g.go(5000);
    t.check("nothing moves while they are stopped", spots() === was);
    G.key("space"); G.key("space"); G.key("space");
    t.check("Space again sets them flying; a key held down counts once", !g.peek().view.held && g.peek().timer !== null && g.row(BUTTONS).startsWith("[stop]"));
    G.keyUp("space");
    g.go(300);
    t.check("and they fly on from where they were", spots() !== was);

    // Enter and R.
    g.tap("enter");
    t.check("Enter scatters seed somewhere in the box", F().seed !== null && F().seed.x >= 6 && F().seed.x <= 44 && F().seed.y >= 6 && F().seed.y <= 34 && g.row(SAYS).startsWith("seed! the birds near it come down to feed") && box().join("").indexOf(".") >= 0);
    {
      const c = R.cellOf(F().seed.x, F().seed.y);
      // Every dot in the box is a grain of seed, and every grain is yellow.
      let grains = 0, yellow = 0;
      for (let r = 0; r < HIGH; r++) for (let x = 0; x < WIDE; x++) if (g.row(TOP + r)[x] === ".") { grains++; if (g.look(x, TOP + r) === "#ffd84d") yellow++; }
      t.check("the seed is drawn as yellow dots round that place (" + grains + " grains)", grains >= 3 && grains <= 7 && yellow === grains && Math.abs(c.col - 25) <= 19);
      g.go(7000);
      t.check("and is gone a few seconds later", F().seed === null && box().join("").indexOf(".") < 0);
    }
    g.tap("left"); g.tap("up"); g.tap("up"); g.tap("up");
    for (let i = 0; i < 5; i++) g.tap("right");
    const first = F().birds[0];
    g.tap("r");
    t.check("R makes a new flock of the same size", F().birds.length === 30 && F().birds[0] !== first && g.row(SAYS).startsWith("a new flock, dotted about by chance"));
    const set = JSON.stringify(g.peek().set), count = F().birds.length, chosen = g.peek().view.chosen;
    ["z", "q", "5", "0", "a", "s"].forEach((k) => g.tap(k));
    t.check("other keys do nothing", JSON.stringify(g.peek().set) === set && F().birds.length === count && g.peek().view.chosen === chosen && !g.peek().view.held);
  }

  // The mouse.
  {
    // Back to the usual strength for "apart" first.
    g.tap("down"); g.tap("right"); g.tap("right"); g.tap("right"); g.tap("up");
    g.go(3000);
    // The hawk: two columns from a bird.
    const b = F().birds[0], c = R.cellOf(b.x, b.y);
    const col = c.col < 40 ? c.col + 2 : c.col - 2;
    g.move(col, TOP + c.row);
    t.check("the pointer over the box is a hawk", F().hawk !== null && Math.abs(F().hawk.x - (col + 0.5)) < 0.01 && Math.abs(F().hawk.y - (c.row * 2 + 0.92)) < 0.1, JSON.stringify(F().hawk));
    g.go(60);
    const hc = R.cellOf(F().hawk.x, F().hawk.y);
    t.check("it is drawn as a red W", g.row(TOP + hc.row)[hc.col] === "W" && g.look(hc.col, TOP + hc.row) === "#ff6470");
    let orange = 0;
    for (let r = 0; r < HIGH; r++) for (let x = 0; x < WIDE; x++) if (g.look(x, TOP + r) === "#ff9a4d") orange++;
    t.check("a bird near it takes fright, and is drawn in orange", b.scared && orange >= 1, String(orange));
    g.go(1500);
    t.check("and flees: a second and a half later no bird is within 3 of the hawk", F().birds.every((o) => gap(o, F().hawk) > 3), String(Math.min(...F().birds.map((o) => gap(o, F().hawk)))));
    g.move(10, 0);
    const offBox = F().hawk === null;
    g.move(20, TOP + 5);
    const back = F().hawk !== null;
    leave();
    g.go(60);
    t.check("off the box, or off the game, there is no hawk", offBox && back && F().hawk === null && box().join("").indexOf("W") < 0);

    // Seed. Put the birds in a ring round the place first, flying round it.
    F().birds.forEach((o, i) => {
      const a = (i / F().birds.length) * 2 * Math.PI;
      o.x = 30.5 + 10 * Math.cos(a); o.y = 20.9 + 10 * Math.sin(a); o.vx = -8 * Math.sin(a); o.vy = 8 * Math.cos(a);
    });
    g.move(30, TOP + 10);
    g.click(30, TOP + 10);
    t.check("a click in the box scatters seed there", F().seed !== null && Math.abs(F().seed.x - 30.5) < 0.01 && Math.abs(F().seed.y - 20.92) < 0.1 && g.row(TOP + 10)[30] !== " ", JSON.stringify(F().seed));
    g.move(31, TOP + 10); g.move(29, TOP + 11);
    t.check("and the hawk stays away while the pointer is by the seed", F().hawk === null);
    const near = () => F().birds.filter((o) => gap(o, { x: 30.5, y: 20.9 }) < 5).length;
    const nearBefore = near();
    g.go(3500);
    t.check("birds come down to it (" + nearBefore + " of 30 near it before, " + near() + " after)", nearBefore === 0 && near() >= 10);
    g.move(36, TOP + 10);
    t.check("moving the pointer away makes it a hawk again", F().hawk !== null && Math.abs(F().hawk.x - 36.5) < 0.01);
    leave();
    g.click(0, TOP); g.click(49, TOP + HIGH - 1);
    t.check("the corners of the box can be clicked too", F().seed !== null && F().seed.x > 49 && F().seed.y > 38);

    // The buttons and the settings.
    g.click(g.row(1).indexOf("align") + 2, 1);
    t.check("a click on a setting chooses it", g.peek().view.chosen === 2 && g.row(1).indexOf("[align 2]") === 23);
    const word = (w) => g.row(BUTTONS).indexOf(w);
    g.click(word("more"), BUTTONS); g.click(word("more") + 3, BUTTONS);
    const up = F().align;
    g.click(word("less") + 1, BUTTONS);
    t.check("the less and more buttons change it", up === 4 && F().align === 3 && g.peek().set.align === 3);
    g.click(g.row(1).indexOf("birds"), 1); g.click(word("less"), BUTTONS);
    t.check("or the number of birds", g.peek().view.chosen === 0 && F().birds.length === 25);
    g.click(2, BUTTONS);
    const held = g.peek().view.held && g.peek().timer === null;
    // While they are stopped the hawk can still be moved about.
    g.move(12, TOP + 3);
    const shown = g.row(TOP + 3)[12] === "W";
    g.move(14, TOP + 3);
    t.check("while the birds are stopped the hawk still follows the pointer", held && shown && g.row(TOP + 3)[14] === "W" && g.row(TOP + 3)[12] !== "W");
    leave();
    g.click(1, BUTTONS);
    t.check("the stop button stops the birds and sets them going", !g.peek().view.held && g.peek().timer !== null && F().hawk === null);
    F().seed = null;
    g.click(word("seed") + 1, BUTTONS);
    t.check("the seed button scatters seed", F().seed !== null);
    const first = F().birds[0];
    g.click(word("shuffle") + 6, BUTTONS);
    t.check("the shuffle button makes a new flock", F().birds[0] !== first && F().birds.length === 25 && F().seed === null);
    const widths = {};
    [1, BUTTONS].forEach((row) => { for (let x = 0; x < 50; x++) { const name = g.peek().screen.areaAt(x, row); if (name) widths[name] = (widths[name] || 0) + 1; } });
    t.check("there are nine things to click, each at least 4 characters wide", Object.keys(widths).length === 9 && Object.keys(widths).every((k) => widths[k] >= 4), JSON.stringify(widths));
  }

  // The longest things that can be shown.
  {
    for (let i = 0; i < 9; i++) g.tap("right");
    [1, 2, 3].forEach(() => { g.tap("down"); for (let i = 0; i < 5; i++) g.tap("right"); });
    F().inStep = 1;
    g.click(49, 0);
    t.check("the longest values fit their rows", g.row(0) === "FLOCK" + " ".repeat(21) + "flying the same way 100%" && g.row(1) === " birds 60    apart 5    align 5   [together 5]    ", JSON.stringify(g.rows().slice(0, 2)));
    t.clock.now += 6000; g.click(49, 0);
    const hint = g.row(SAYS).trimEnd();
    g.tap("up");
    t.check("the hint and the longest message fit their row", hint === "the pointer is a hawk. click to scatter seed" && g.row(SAYS).trimEnd() === "align: how much they turn to fly the same way");
    let fine = true;
    const began = process.hrtime.bigint();
    for (let i = 0; i < 1000; i++) { t.clock.now += 30; g.peek().tick(); if (i % 10 === 0 && (g.rows().some((r) => r.length !== 50) || birdsDrawn() > 60 || birdsDrawn() < 30)) fine = false; }
    const each = milliseconds(began) / 1000;
    t.check("with 60 birds the picture stays in its box", fine && F().birds.length === 60);
    t.check("a tick with its drawing, at 60 birds, takes " + each.toFixed(4) + " ms on average", each < 2, each.toFixed(4));
  }

  t.section("Flock: time, pausing and saving");
  {
    const before = F().birds.map((b) => ({ x: b.x, y: b.y }));
    t.clock.now += 60 * 1000;
    g.peek().tick();
    const jump = Math.max(...F().birds.map((b, i) => gap(b, before[i])));
    t.check("after a stall no bird leaps ahead (" + jump.toFixed(2) + " at most)", jump <= MAX_SPEED * 0.1 + 1e-6);
  }
  {
    g.move(25, TOP + 10);
    g.go(400);
    G.pause();
    const was = spots();
    t.check("pausing stops the timer and says so", g.peek().timer === null && g.peek().view.paused && g.row(SAYS).startsWith("waiting for you to come back"));
    t.check("the hawk goes when you do", F().hawk === null);
    for (let i = 0; i < 50; i++) { t.clock.now += 30; g.peek().tick(); }
    t.clock.now += 3 * 60 * 60 * 1000;   // three hours away
    for (let i = 0; i < 50; i++) { t.clock.now += 30; g.peek().tick(); }
    g.tap("space"); g.tap("left"); g.tap("r"); g.tap("enter"); g.click(20, TOP + 5); g.move(22, TOP + 8); g.click(g.row(BUTTONS).indexOf("less"), BUTTONS);
    t.check("nothing moves during a long pause, and keys and the mouse wait", spots() === was && F().birds.length === 60 && F().hawk === null && F().seed === null && !g.peek().view.held && g.peek().set.align === 5);
    G.resume();
    g.peek().tick();
    t.check("coming back does not jump ahead", g.peek().timer !== null && !g.peek().view.paused && spots() === was);
    g.go(500);
    t.check("then they fly on", spots() !== was && !g.row(SAYS).startsWith("waiting"));

    // Stopped by the player, then away and back.
    g.tap("space");
    G.pause(); t.clock.now += 60000; G.resume();
    t.check("birds that were stopped stay stopped when you come back", g.peek().view.held && g.peek().timer === null && g.row(SAYS).startsWith("stopped."));
    g.tap("space");

    // Pause, close, open again.
    g.tap("down"); g.tap("left"); g.tap("left");       // together 3
    g.tap("up"); g.tap("up"); g.tap("up"); g.tap("left"); g.tap("left");   // birds 50
    G.pause();
    t.clock.now += 10 * 60 * 1000;
    G.stop();
    t.clock.now += 10 * 60 * 1000;
    g = t.open(G);
    t.check("pause, close and reopen: the settings are as they were", JSON.stringify(g.peek().set) === JSON.stringify({ birds: 50, apart: 5, align: 5, together: 3 }) && F().birds.length === 50 && F().apart === 5 && F().align === 5 && F().together === 3
      && g.row(1) === "[birds 50]   apart 5    align 5    together 3     ", JSON.stringify(g.row(1)));
    t.check("and a flock is flying", g.peek().timer !== null && !g.peek().view.paused && !g.peek().view.held && birdsDrawn() >= 35);
    const was2 = spots();
    g.go(500);
    t.check("it carries on from there", spots() !== was2);
    t.check("only the settings are saved, not the birds", Object.keys(JSON.parse(t.store.flockSettings_v1)).sort().join(",") === "align,apart,birds,together,v" && t.store.flockSettings_v1.length < 80);
  }

  // Closing.
  {
    const pre = g.root.children[0];
    G.stop();
    const saved = t.store.flockSettings_v1;
    t.check("closing leaves nothing running", g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0 && Object.keys(pre.listeners).length === 0);
    const was = spots();
    for (let i = 0; i < 20; i++) { t.clock.now += 30; g.peek().tick(); }
    G.key("space"); G.keyUp("space"); G.key("right"); G.keyUp("right"); G.pause(); G.resume(); G.stop();
    t.check("and nothing happens after that, whatever is pressed", t.store.flockSettings_v1 === saved && g.peek().timer === null && spots() === was);
    t.check("it saves under flockSettings_v1 and nowhere else", Object.keys(t.store).sort().join(",") === "arcadeKeys_v1,flockSettings_v1", Object.keys(t.store).join(","));
  }

  // Damaged saves.
  {
    const tries = ["{not json", '"text"', "42", "null", "[]", '{"birds":"many"}', '{"birds":1e9,"apart":-4,"align":2.5,"together":null}'];
    let fine = true, note = "";
    tries.forEach((text) => {
      t.store.flockSettings_v1 = text;
      try {
        const h = t.open(G);
        const P = h.peek();
        if (h.rows().length !== 24 || P.F.birds.length !== 30 || P.F.apart !== 3 || P.F.align !== 3 || P.F.together !== 3 || P.timer === null) { fine = false; note = text; }
        h.go(300);
        G.stop();
      } catch (e) { fine = false; note = text + " " + e; }
    });
    t.check("a damaged save does no harm: the first settings are used", fine, note);
    t.store.flockSettings_v1 = JSON.stringify({ birds: 10, apart: 99, align: 0, together: 5 });
    const h = t.open(G);
    t.check("a save that is partly good keeps the good parts", h.peek().F.birds.length === 10 && h.peek().F.apart === 3 && h.peek().F.align === 0 && h.peek().F.together === 5);
    h.go(500);
    G.stop();
  }
};
