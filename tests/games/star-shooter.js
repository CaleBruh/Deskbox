// The checks for Star Shooter.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time. (Set CHANCE to another number from 0 to 1 to try another way.)
  vm.runInContext("Math.random = function () { return " + (Number(process.env.CHANCE) || 0.42) + "; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { starShooter: G } = await t.load("arcade/games/star-shooter.js");
  const R = G.rules;
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const NONE = { left: false, right: false };
  const rng = t.seeded("star");
  // A run with just these shapes, each given as [kind, column, row], with no
  // sparks coming. The ship is in the middle, so its shots go up column 25.
  const field = (list) => {
    const run = R.newRun();
    run.shapes = list.map(([kind, x, y]) => ({ x, y, kind, hp: R.KINDS[kind].hits }));
    run.total = run.shapes.length;
    run.form = { x: 0, y: 0, dir: 1 };
    run.sparkIn = 1e9;
    return run;
  };
  // Line up under one of the shapes (unless "at" is null), fire, and let the
  // shot fly for a while. Gives everything that happened.
  const shoot = (run, seconds = 0.5, at = 0) => { if (at !== null && run.shapes[at]) run.ship.x = R.colOf(run, run.shapes[at]); const fired = R.fire(run), events = []; for (let i = 0; i < Math.round(seconds * 30); i++) events.push(...R.step(run, 1 / 30, NONE, rng)); return { fired, events }; };

  t.section("Star Shooter: the shapes and the waves");
  const kinds = Object.keys(R.KINDS).map((k) => R.KINDS[k]);
  const pictures = []; kinds.forEach((k) => { k.looks.forEach((p) => pictures.push([k, p])); if (k.cracked) k.cracked.forEach((p) => pictures.push([k, p])); });
  t.check("every picture of a shape is the size it says, in plain characters, two to a shape", kinds.length === 4 && kinds.every((k) => k.looks.length === 2) && pictures.every(([k, p]) => p.length === k.h && p.every((line) => line.length === k.w && /^[\x20-\x7e]+$/.test(line))));
  t.check("both pictures of a shape fill the same cells, so it is hit the same way whichever shows", kinds.every((k) => k.looks[0].every((line, r) => [...line].every((ch, c) => (ch === " ") === (k.looks[1][r][c] === " ")))));
  let lopsided = 0, wrongSize = 0, sameAsLast = 0, giants = 0;
  for (let wave = 1; wave <= 40; wave++) {
    const shapes = R.formation(wave), at = new Set(shapes.map((s) => s.x + "," + s.y));
    if (wave % 3 === 0) { giants++; if (shapes.length !== 1 || shapes[0].kind !== "giant" || R.patternAt(wave) !== "giant" || shapes[0].hp !== R.giantHits(wave)) wrongSize++; continue; }
    shapes.forEach((s) => { if (!at.has(35 - s.x + "," + s.y)) lopsided++; if (s.x % 5 !== 0 || s.x > 35 || s.y > 4 || s.kind === "giant") wrongSize++; });
    if (shapes.length < 12 || shapes.length > R.MOST_SHAPES || at.size !== shapes.length) wrongSize++;
    if (wave % 3 === 2 && R.patternAt(wave) === R.patternAt(wave - 1)) sameAsLast++;
    if (wave % 3 === 1 && wave > 1 && R.patternAt(wave) === R.patternAt(wave - 2)) sameAsLast++;
  }
  t.check("six patterns take turns, each the same on the left and right, with 12 to 40 shapes", R.PATTERNS.length === 6 && new Set([1, 2, 4, 5, 7, 8].map(R.patternAt)).size === 6 && lopsided === 0 && wrongSize === 0 && sameAsLast === 0, [lopsided, wrongSize, sameAsLast].join());
  t.check("every third wave is one giant that takes several hits, more as the waves go on", giants === 13 && R.giantHits(3) === 8 && R.giantHits(6) === 10 && R.giantHits(300) === 20 && R.giantPoints(3) === 150 && R.giantPoints(3000) === 500);
  const first = R.formation(1), second = R.formation(2);
  t.check("wave 1 is three plain rows of eight with sparkers in the middle; shells come from wave 2", first.length === 24 && first.filter((s) => s.kind === "sparker").length === 8 && first.filter((s) => s.kind === "drifter").length === 16 && first.filter((s) => s.kind === "sparker").every((s) => s.y === 1) && second.some((s) => s.kind === "shell") && second.filter((s) => s.kind === "shell").every((s) => s.y === 0 && s.hp === 2));
  let steady = true;
  for (let w = 1; w < 60; w++) if (R.speedAt(w + 1) < R.speedAt(w) || R.rowsAt(w + 1) < R.rowsAt(w) || R.shotsAt(w + 1) < R.shotsAt(w) || R.sparkSpeedAt(w + 1) < R.sparkSpeedAt(w) || R.mostSparks(w + 1) < R.mostSparks(w) || R.bonusAt(w + 1) < R.bonusAt(w)) steady = false;
  t.check("it gets harder wave by wave, up to a limit", steady && R.speedAt(1) === 2 && R.speedAt(99) === 5 && R.rowsAt(1) === 3 && R.rowsAt(99) === 5 && R.sparkSpeedAt(99) === 9 && R.mostSparks(99) === 6 && R.sparkGapAt(99) >= 0.3 && R.bonusAt(1) === 50 && R.bonusAt(99) === 250);
  t.check("one shot in the air at first, two from wave 4, three from wave 8", R.shotsAt(1) === 1 && R.shotsAt(3) === 1 && R.shotsAt(4) === 2 && R.shotsAt(7) === 2 && R.shotsAt(8) === 3 && R.shotsAt(99) === 3);

  t.section("Star Shooter: the rules");
  let run = R.newRun();
  t.check("a new run has three ships, the ship in the middle of the bottom row and wave 1 at the top", run.lives === 3 && run.score === 0 && run.wave === 1 && run.state === "play" && run.ship.x === 23.5 && run.shapes.length === 24 && run.total === 24 && run.form.x === 6 && run.form.y === 1 && run.form.dir === 1 && R.lowest(run) === 3 && run.shots.length === 0 && run.sparks.length === 0);
  run.sparkIn = 1e9;
  R.step(run, 0.5, { left: true }, rng); const wentLeft = run.ship.x;
  R.step(run, 0.25, { right: true }, rng); const wentRight = run.ship.x;
  R.step(run, 0.25, { left: true, right: true }, rng); const both = run.ship.x;
  R.step(run, 3, { left: true }, rng); const atLeft = run.ship.x;
  R.step(run, 5, { right: true }, rng);
  t.check("the ship slides 20 columns a second with a key held, and stops at the edges", near(wentLeft, 13.5) && near(wentRight, 18.5) && near(both, 18.5) && atLeft === 0 && run.ship.x === 47);
  run = R.newRun(); run.sparkIn = 1e9;
  R.step(run, 1, NONE, rng); const slid = run.form.x;
  R.step(run, 2, NONE, rng); const atEdge = run.form.x, rowBefore = run.form.y;
  R.step(run, 0.5, NONE, rng);
  t.check("the shapes slide sideways, and at an edge they step down a row and turn round", near(slid, 8) && near(atEdge, 12) && rowBefore === 1 && run.form.x === 12 && run.form.y === 2 && run.form.dir === -1 && R.lowest(run) === 4);
  R.step(run, 6, NONE, rng); R.step(run, 0.5, NONE, rng);
  t.check("the same at the other edge", run.form.x === 0 && run.form.y === 3 && run.form.dir === 1);
  const full = R.formSpeed(run); run.shapes = run.shapes.slice(0, 12); const half = R.formSpeed(run); run.shapes = run.shapes.slice(0, 1);
  t.check("they speed up as fewer are left: the last one goes almost two and a half times as fast", near(full, 2) && near(half, 2 * 1.75) && near(R.formSpeed(run), 2 * (1 + 1.5 * 23 / 24)) && R.QUICKEN === 1.5);

  run = field([["drifter", 0, 1]]);
  const f1 = R.fire(run), f2 = R.fire(run), start = copy(run.shots);
  R.step(run, 0.25, NONE, rng); const mid = run.shots[0] && run.shots[0].y, f3 = R.fire(run);
  R.step(run, 0.3, NONE, rng); const gone = run.shots.length, f4 = R.fire(run);
  t.check("Space fires one shot up from the middle of the ship, at 28 rows a second", f1 === true && start.length === 1 && start[0].x === 25 && start[0].y === 14 && near(mid, 7));
  t.check("there is only one shot in the air at first: the next must wait until it has hit or left the top", f2 === false && f3 === false && gone === 0 && f4 === true);
  run = field([["drifter", 0, 1]]); run.wave = 4;
  const two = [R.fire(run), R.fire(run)]; R.step(run, 0.15, NONE, rng); two.push(R.fire(run), R.fire(run));
  t.check("from wave 4 two may be in the air, but not both in the same moment", two.join() === "true,false,true,false" && run.shots.length === 2);

  run = field([["drifter", 24, 5], ["drifter", 0, 1]]);
  const shot1 = shoot(run);
  t.check("a shot that reaches a shape destroys it and scores", shot1.fired && shot1.events.join() === "pop" && run.shapes.length === 1 && run.score === 10 && run.kills === 1 && run.shots.length === 0 && run.last.y === 5 && run.state === "play");
  run = field([["shell", 24, 5], ["sparker", 30, 5], ["drifter", 0, 1]]);
  const crack = shoot(run), cracked = run.shapes[0].hp, crackScore = run.score, broke = shoot(run);
  const spark = shoot(run);
  t.check("a shell takes two hits (5 points, then 25) and a sparker is worth 15", crack.events.join() === "crack" && cracked === 1 && crackScore === 5 && broke.events.join() === "pop" && run.score === 45 && spark.events.join() === "pop" && run.shapes.length === 1);
  run = field([["drifter", 24, 5], ["drifter", 0, 1]]); R.fire(run);
  const leap = R.step(run, 0.6, NONE, rng);
  t.check("a shot cannot jump over a shape, however long the step", leap.join() === "pop" && run.shapes.length === 1);
  run = field([["drifter", 10, 5], ["drifter", 0, 1]]);
  const wide = shoot(run, 0.7, null);
  t.check("a shot that misses flies off the top and scores nothing", wide.events.length === 0 && run.shapes.length === 2 && run.score === 0 && run.shots.length === 0);

  // Sparks.
  run = R.newRun(); run.ship.x = 0;
  const sparkRng = t.seeded("sparks");
  let dropped = 0, notUnder = 0, tooMany = 0, lastN = 0, fellBy = null;
  for (let i = 0; i < 30 * 40 && run.state === "play"; i++) {
    run.lives = 3; run.safeFor = 1;      // nothing can hurt the ship in this check
    const before = run.sparks.length ? { n: run.sparks[0].n, y: run.sparks[0].y } : null;
    R.step(run, 1 / 30, NONE, sparkRng);
    if (before && run.sparks.length && run.sparks[0].n === before.n) fellBy = run.sparks[0].y - before.y;
    run.sparks.forEach((k) => {
      if (k.n <= lastN) return;
      lastN = k.n; dropped++;
      const from = R.shapeAt(run, k.x, Math.round(k.y) - 1);
      if (!from || from.kind !== "sparker") notUnder++;
    });
    if (run.sparks.length > R.mostSparks(1)) tooMany++;
  }
  t.check("only sparkers drop sparks, from just below themselves, never more than a few at once", dropped >= 15 && notUnder === 0 && tooMany === 0 && R.mostSparks(1) === 2, [dropped, notUnder, tooMany].join());
  t.check("sparks fall slowly: about a fifth as fast as a shot", near(fellBy, R.sparkSpeedAt(1) / 30) && near(R.sparkSpeedAt(1), 5.3) && R.SHOT_SPEED === 28);
  run = field([["drifter", 0, 1]]); run.sparks = [{ x: 25, y: 14.4, n: 1 }, { x: 40, y: 3, n: 2 }];
  const struck = R.step(run, 0.05, NONE, rng);
  t.check("a spark that reaches the ship costs a ship, and clears the other sparks away", struck.join() === "struck" && run.lives === 2 && run.sparks.length === 0 && run.safeFor === R.SAFE_S && run.state === "play");
  run.sparks = [{ x: 24, y: 14.4, n: 3 }];
  for (let i = 0; i < 20; i++) R.step(run, 0.05, NONE, rng);
  t.check("for a moment after that nothing can hurt it", run.lives === 2 && run.sparks.length === 0 && run.safeFor > 0.4 && run.safeFor < 0.6);
  run = field([["drifter", 0, 1]]); run.sparks = [{ x: 23, y: 14.4, n: 1 }, { x: 27, y: 14.4, n: 2 }];
  for (let i = 0; i < 30; i++) R.step(run, 0.05, NONE, rng);
  t.check("a spark that comes down beside the ship does no harm and is gone", run.lives === 3 && run.sparks.length === 0);
  run = field([["drifter", 0, 1]]); run.lives = 1; run.sparks = [{ x: 26, y: 14.4, n: 1 }];
  const lastShip = R.step(run, 0.05, NONE, rng);
  t.check("losing the third ship ends the run", lastShip.join() === "struck,over" && run.lives === 0 && run.state === "over" && run.result.kind === "struck" && R.step(run, 1, { left: true }, rng).length === 0 && R.fire(run) === false && run.ship.x === 23.5);

  run = field([["drifter", 0, 0]]); run.form = { x: 0.5, y: 13, dir: -1 };
  const down1 = R.step(run, 0.5, NONE, rng), rowNow = run.form.y;
  let reached = [], guard = 0;
  while (run.state === "play" && guard++ < 3000) reached = R.step(run, 1 / 30, NONE, rng);
  t.check("if the shapes come down to your row the run ends, however many ships are left", down1.length === 0 && rowNow === 14 && reached.join() === "over" && run.state === "over" && run.result.kind === "reached" && run.lives === 3 && R.lowest(run) === 15);

  run = field([["drifter", 24, 5]]);
  const cleared = shoot(run, 0.4), scoreThen = run.score, noShot = R.fire(run);
  R.step(run, 0.5, { right: true }, rng);
  const resting = run.state, moved = run.ship.x;
  const bonus = run.result && run.result.bonus, on = R.step(run, 1, NONE, rng);
  t.check("clearing a wave earns a small bonus and a quiet moment", cleared.events.join() === "pop,cleared" && scoreThen === 10 + 50 && bonus === 50 && resting === "cleared" && noShot === false && moved > 30);
  t.check("then the next wave comes by itself, in a new pattern, heading the other way", on.join() === "wave" && run.wave === 2 && run.state === "play" && run.shapes.length === 18 && R.patternAt(2) === "wedge" && run.form.dir === -1 && run.form.y === 1 && run.score === 60);

  run = R.newRun(); R.newWave(run, 3); run.sparkIn = 1e9; run.lives = 2;
  const g0 = copy(run.form), corner = [R.shapeAt(run, 21, 3), R.shapeAt(run, 21, 2), R.shapeAt(run, 21, 1), R.shapeAt(run, 25, 3), R.shapeAt(run, 30, 2)].map((s) => (s ? s.kind : "-")).join();
  let hits = 0, giantEvents = [];
  while (run.state === "play" && hits++ < 30) { run.ship.x = Math.round(run.form.x) + 3; run.sparkIn = 1e9; giantEvents.push(...shoot(run, 0.5, null).events); }
  t.check("the giant is nine wide and three tall, with gaps at its corners that a shot passes through", near(g0.x, 20.5) && g0.y === 1 && corner === "-,giant,-,giant,-");
  t.check("it takes eight hits, and beating it gives back a lost ship", giantEvents.join() === "crack,crack,crack,crack,crack,crack,crack,pop,cleared" && run.score === 7 * 5 + 150 + 70 && run.lives === 3 && run.result.life === true && run.kills === 1);
  run = R.newRun(); R.newWave(run, 3); run.shapes[0].hp = 1; run.ship.x = Math.round(run.form.x) + 3; run.sparkIn = 1e9; shoot(run, 0.5, null);
  t.check("but never more than three ships", run.lives === 3 && run.result.life === false && run.state === "cleared");

  // Saving.
  run = R.newRun(); R.newWave(run, 5); run.score = 730; run.lives = 2; run.kills = 61; run.ship.x = 11.25;
  for (let i = 0; i < 60; i++) R.step(run, 1 / 30, NONE, t.seeded("save"));
  run.shapes.splice(3, 2); run.shapes[0].hp = 1; R.fire(run); run.sparks.push({ x: 12, y: 9, n: 99 });
  const back = R.tidyRun(copy(run));
  t.check("a run that was put away comes back as it was, but with the air clear of shots and sparks", !!back && back.wave === 5 && back.score === 730 && back.lives === 2 && back.kills === 61 && back.ship.x === 11.25 && JSON.stringify(back.shapes) === JSON.stringify(run.shapes) && JSON.stringify(back.form) === JSON.stringify(run.form) && back.total === run.total && back.shots.length === 0 && back.sparks.length === 0 && back.state === "play" && run.shots.length === 1);
  const hurt = (change) => { const s = copy(run); change(s); return R.tidyRun(s); };
  const thrown = [
    R.tidyRun(null), R.tidyRun("x"), R.tidyRun({}), R.tidyRun({ state: "play" }),
    hurt((s) => { s.state = "cleared"; }), hurt((s) => { s.state = "over"; }), hurt((s) => { s.lives = 0; }), hurt((s) => { s.lives = 4; }), hurt((s) => { s.score = -5; }), hurt((s) => { s.wave = 0; }), hurt((s) => { s.wave = 2.5; }),
    hurt((s) => { s.ship = null; }), hurt((s) => { s.ship.x = 48; }), hurt((s) => { s.ship.x = "left"; }),
    hurt((s) => { s.form = null; }), hurt((s) => { s.form.dir = 0; }), hurt((s) => { s.form.y = 15; }), hurt((s) => { s.form.x = 40; }), hurt((s) => { s.form.x = -3; }), hurt((s) => { s.form.y = 12; }),
    hurt((s) => { s.shapes = []; }), hurt((s) => { s.shapes = "many"; }), hurt((s) => { s.shapes[0].kind = "dragon"; }), hurt((s) => { s.shapes[0].kind = "constructor"; }), hurt((s) => { s.shapes[0].kind = "giant"; }), hurt((s) => { s.shapes[0].hp = 9; }),
    hurt((s) => { s.shapes[1].x = 7; }), hurt((s) => { s.shapes[1].y = 9; }), hurt((s) => { s.shapes[1] = copy(s.shapes[0]); }), hurt((s) => { while (s.shapes.length < 50) s.shapes.push({ x: 0, y: 0, kind: "drifter", hp: 1 }); }),
    hurt((s) => { s.wave = 6; }),
  ];
  t.check("a damaged saved run is thrown away", thrown.every((r) => r === null), thrown.map((r) => (r === null ? "." : "X")).join(""));
  const giantRun = R.newRun(); R.newWave(giantRun, 6); giantRun.shapes[0].hp = 4;
  const giantBack = R.tidyRun(copy(giantRun)), mended = hurt((s) => { delete s.kills; s.total = 2; s.time = "long"; s.shots = "x"; s.safeFor = 99; });
  t.check("a giant comes back too, and small damage is mended", !!giantBack && giantBack.shapes[0].kind === "giant" && giantBack.shapes[0].hp === 4 && !!mended && mended.kills === 0 && mended.total === mended.shapes.length && mended.time === 0 && mended.safeFor === 0);

  t.section("Star Shooter: a test player");
  // The player looks, presses and lets time pass, thirty times a second.
  const playOut = (seed, skill, limit = 3600) => {
    const chance = t.seeded(seed), r = R.newRun(), memo = {};
    while (r.state !== "over" && r.time < limit) {
      const keys = R.pilot(r, memo, skill);
      if (keys.fire) R.fire(r);
      R.step(r, 1 / 30, keys, chance);
    }
    return r;
  };
  const trial = (name, skill) => {
    const runs = [];
    for (let k = 0; k < 10; k++) runs.push(playOut(name + "-" + k, skill));
    const waves = runs.map((r) => r.wave).sort((a, b) => a - b), secs = runs.map((r) => r.time).sort((a, b) => a - b);
    return { waves, least: waves[0], middle: (waves[4] + waves[5]) / 2, most: waves[9], seconds: Math.round((secs[4] + secs[5]) / 2), longest: Math.round(secs[9]), score: Math.round(runs.reduce((a, r) => a + r.score, 0) / 10), struck: runs.filter((r) => r.result && r.result.kind === "struck").length, ended: runs.every((r) => r.state === "over") };
  };
  const careful = trial("careful", { slop: 0.3, sight: 3, pace: 0.4, miss: 0.02 }), sloppy = trial("sloppy", { slop: 2.2, sight: 1.5, pace: 0.7, miss: 0.3 });
  const told = (name, m) => name + ": reached waves " + m.waves.join(" ") + " (middle " + m.middle + "), a run of about " + m.seconds + " s, score about " + m.score + ", " + m.struck + " of 10 ended by sparks";
  if (process.env.QUIET !== "1") [told("careful", careful), told("sloppy", sloppy)].forEach((line) => console.log("     measured " + line));
  t.check("a careful player clears the first giant every time and gets to about wave 14", careful.least >= 7 && careful.middle >= 10 && careful.middle <= 20, told("careful", careful));
  t.check("a sloppy one gets past the first wave or two, to about wave 5", sloppy.middle >= 3 && sloppy.middle <= 9 && sloppy.most >= 4, told("sloppy", sloppy));
  t.check("care pays: the careful player gets much further and scores much more", careful.middle >= sloppy.middle + 4 && careful.score > 2 * sloppy.score);
  t.check("every run ends, after two to five minutes for most", careful.ended && sloppy.ended && careful.seconds >= 120 && careful.seconds <= 330 && sloppy.seconds >= 60 && sloppy.seconds <= 240 && careful.longest < 900, careful.seconds + " s and " + sloppy.seconds + " s");
  const idle = R.newRun(), idleRng = t.seeded("idle");
  while (idle.state !== "over" && idle.time < 600) { idle.ship.x = 0; idle.lives = 3; idle.safeFor = 1; R.step(idle, 1 / 30, NONE, idleRng); }
  t.check("left alone, the first wave takes over a minute to come down", idle.state === "over" && idle.result.kind === "reached" && idle.time > 60 && idle.time < 90, Math.round(idle.time) + " s");

  t.section("Star Shooter: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const quiet = () => { T().run.sparkIn = 1e9; T().run.sparks = []; };
  // One drifter straight above the ship, and nothing else.
  const lone = (row) => { const r = T().run; r.shapes = [{ x: 0, y: 0, kind: "drifter", hp: 1 }]; r.total = 1; r.form = { x: Math.round(r.ship.x), y: row, dir: 1 }; r.shots = []; quiet(); };
  const shipCol = () => Math.round(T().run.ship.x);
  t.check("it is 20 rows of 50", G.rows === 20 && g.rows().length === 20 && g.rows().every((r) => r.length === 50) && G.id === "star-shooter" && G.title === "Star Shooter");
  t.check("before the first run: the name, three ships, the first wave, your ship and a start button", T().view.mode === "idle" && /^STAR SHOOTER +score 0   best 0$/.test(g.row(0)) && /^ships AAA +wave 1$/.test(g.row(1)) && g.row(17).slice(24, 27) === "<A>" && g.row(17).trim() === "<A>" && g.row(18).trim() === "shoot the shapes before they reach your row" && g.row(19).trim() === "[start]" && timers.size === 1);
  t.check("the shapes are drawn with their own pictures and colours", g.row(3).slice(6, 9) === "(o)" && g.row(3).slice(41, 44) === "(o)" && g.look(6, 3) === "#62cbfb" && g.row(4).slice(6, 9) === "\\v/" && g.look(7, 4) === "#ff9a4d" && g.row(5).slice(11, 14) === "(o)" && (g.row(3).match(/\(o\)/g) || []).length === 8 && g.look(24, 17) === "#e8f0ff");
  g.go(1500);
  t.check("nothing moves until you start", T().run.form.x === 6 && T().run.time === 0);
  g.tap("space"); quiet(); g.go(300);
  t.check("Space starts the run without firing, and the shapes begin to slide, changing picture as they go", T().view.mode === "play" && T().run.shots.length === 0 && near(T().run.form.x, 6.6) && g.row(3).slice(7, 10) === "(O)" && g.row(4).slice(7, 10) === "-v-" && g.row(19).trim() === "" && g.row(18).trim() === "left and right: move. Space: fire");
  G.key("left"); g.go(300); G.keyUp("left"); const x1 = T().run.ship.x;
  G.key("d"); g.go(150); G.keyUp("d"); const x2 = T().run.ship.x;
  G.key("a"); g.go(150); G.keyUp("a"); const x3 = T().run.ship.x;
  G.key("right"); g.go(300); G.keyUp("right"); g.go(150);
  t.check("left and right, or A and D, slide the ship while held, and it stops when you let go", near(x1, 17.5) && near(x2, 20.5) && near(x3, 17.5) && near(T().run.ship.x, 23.5) && g.row(17).slice(24, 27) === "<A>");
  lone(3);
  G.key("space");
  const up = T().run.shots.length, drawn = g.row(16)[shipCol() + 1], white = g.look(shipCol() + 1, 16);
  G.key("space"); G.key("space"); g.go(90); G.key("space");
  const flying = T().run.shots.length === 1 && T().run.shots[0].y < 13;
  t.check("Space fires a shot, drawn above the ship; holding it down does not fire again", up === 1 && drawn === "|" && white === "#ffffff" && flying);
  g.go(360);
  t.check("the shot destroys the shape it reaches, with a puff where it was", T().run.kills === 1 && T().run.score === 60 && T().run.state === "cleared" && g.row(5).slice(T().run.last.x, T().run.last.x + 3) === ".:." && g.row(18).trim() === "wave 1 cleared: 50 points");
  G.key("space"); G.keyUp("space"); g.go(1500);
  t.check("after a moment the next wave arrives, and the puff has gone", T().run.wave === 2 && T().run.state === "play" && T().run.shapes.length === 18 && /wave 2$/.test(g.row(1)) && g.row(5).indexOf(".:.") < 0 && g.row(3).indexOf("[#]") > 0 && g.look(g.row(3).indexOf("[#]"), 3) === "#e8f0ff");
  quiet(); lone(3); g.tap("up"); g.go(450); const afterUp = T().run.wave + ":" + T().run.state;
  g.go(1500); quiet();
  t.check("the up arrow fires too; then comes the giant, with its hits shown", afterUp === "2:cleared" && T().run.wave === 3 && T().run.shapes[0].kind === "giant" && /^ships AAA   giant ######## +wave 3$/.test(g.row(1)) && g.row(18).trim() === "a giant: it takes 8 hits" && /<\{ \((@|o)\) \}>/.test(g.row(4)) && g.look(g.row(4).indexOf("<{"), 4) === "#d58cff" && g.row(3).indexOf(".-===-.") > 0);
  T().run.ship.x = Math.round(T().run.form.x) + 3; g.tap("w"); g.go(450);
  t.check("W fires as well, and a hit wears the giant down", T().run.shapes[0].hp === 7 && T().run.score === 60 + 70 + 5 && /giant ####### /.test(g.row(1)));

  // The mouse.
  quiet(); T().run.form.y = 1;
  g.move(40, 10); g.go(1500); const byMouse = T().run.ship.x + 1;
  g.click(40, 10); const clicked = T().run.shots.length;
  G.key("left"); g.go(150); G.keyUp("left"); const afterKey = T().run.ship.x; g.go(600);
  t.check("the ship heads for the mouse, and a click fires", Math.abs(byMouse - 40) <= 0.5 && clicked === 1);
  t.check("once a key is used the ship stays where the key left it", near(afterKey, byMouse - 1 - 3) && near(T().run.ship.x, afterKey));
  g.tap("5"); g.tap("x"); g.tap("down");
  t.check("other keys do nothing", near(T().run.ship.x, afterKey) && T().view.mode === "play");

  // Sparks on screen.
  quiet(); T().run.form.y = 1; T().run.shots = [];
  T().run.sparks = [{ x: 10, y: 6.2, n: 1 }]; g.go(30);
  t.check("a spark is a yellow star", g.row(8)[10] === "*" && g.look(10, 8) === "#ffd84d");
  T().run.sparks = [{ x: shipCol() + 1, y: 14.45, n: 2 }]; g.go(30);
  const looks = new Set();
  for (let i = 0; i < 12; i++) { g.go(30); looks.add(g.row(17).slice(shipCol(), shipCol() + 3)); }
  t.check("being hit costs a ship and says so, and the ship blinks while it is safe", T().run.lives === 2 && /^ships AA- /.test(g.row(1)) && g.row(18).trim() === "hit by a spark. 2 ships left" && looks.has("<A>") && looks.has("< >") && looks.size === 2);
  quiet(); g.go(2700);
  const steadyLooks = new Set(); for (let i = 0; i < 8; i++) { g.go(30); steadyLooks.add(g.row(17).slice(shipCol(), shipCol() + 3)); }
  t.check("then it is steady again and the note is gone", steadyLooks.size === 1 && steadyLooks.has("<A>") && T().run.safeFor === 0 && g.row(18).trim() === "left and right: move. Space: fire");

  // The end of a run.
  quiet(); T().run.lives = 1; T().run.safeFor = 0; T().run.sparks = [{ x: shipCol() + 2, y: 14.45, n: 3 }]; g.go(30);
  const scoreOver = T().run.score, overCol = shipCol();
  t.check("losing the last ship ends the run: a wreck, what happened and the best score kept", T().view.mode === "over" && T().run.state === "over" && g.row(17).slice(overCol, overCol + 3) === ".:." && g.row(18).trim() === "no ships left: wave 3, 2 shapes shot" && /^ships --- /.test(g.row(1)) && /^\[again\] +a new best$/.test(g.row(19).trim()) && JSON.parse(t.store.starShooterBest_v1) === scoreOver && scoreOver >= 135 && new RegExp("best " + scoreOver + "$").test(g.row(0)) && JSON.parse(t.store.starShooterRun_v1 || "null") === null);
  g.tap("space"); g.tap("enter");
  t.check("a press a moment too late does not throw the result away", T().view.mode === "over" && T().run.score === scoreOver);
  g.go(600); g.tap("enter"); quiet();
  t.check("Enter starts again", T().view.mode === "play" && T().run.score === 0 && T().run.lives === 3 && T().run.wave === 1 && T().run.shapes.length === 24);
  T().run.shapes = [{ x: 0, y: 0, kind: "sparker", hp: 1 }]; T().run.total = 1; T().run.form = { x: 46.9, y: 14, dir: 1 }; T().run.kills = 1; g.go(90);
  t.check("shapes reaching your row end it too, and a worse score does not change the best", T().view.mode === "over" && T().run.result.kind === "reached" && g.row(18).trim() === "they reached you: wave 1, 1 shape shot" && g.row(19).trim() === "[again]" && g.row(17).indexOf("v") >= 46 && JSON.parse(t.store.starShooterBest_v1) === scoreOver);

  // The longest things it can say.
  const big = Object.assign(R.newRun(), { wave: 9999, score: 999999, kills: 99999, lives: 1 });
  const said = [
    R.say("idle", big), R.say("wait", big), R.say("play", big), R.say("play", big, { note: "hit by a spark. 2 ships left" }), R.say("play", big, { note: R.waveNote(4) }), R.say("play", big, { note: R.waveNote(8) }), R.say("play", big, { note: R.waveNote(9999) }),
    R.say("over", Object.assign({}, big, { result: { kind: "reached" } }), { newBest: true }), R.say("over", Object.assign({}, big, { result: { kind: "struck" } }), { newBest: true }),
    R.say("play", Object.assign({}, big, { state: "cleared", result: { kind: "cleared", bonus: 250, life: true } })),
  ];
  t.check("everything it can say fits its row", said.every((s) => s.says.length > 0 && s.says.length <= 50 && s.button.length + 2 <= 13 && 14 + s.extra.length <= 50), said.map((s) => s.says.length).join());
  g.go(600); g.tap("space"); quiet();
  R.newWave(T().run, 9999); Object.assign(T().run, { score: 999999 }); T().run.shapes[0].hp = 20; T().best = 0; g.go(30);
  t.check("the top two rows fit at the largest numbers", /^STAR SHOOTER +score 999999   best \d+$/.test(g.row(0)) && "STAR SHOOTER score 999999   best 999999".length <= 50 && /^ships AAA   giant #{20}   wave 9999$/.test(g.row(1)) && g.rows().every((r) => r.length === 50));
  G.stop();
  t.wipe();

  t.section("Star Shooter: pausing and saving");
  g = t.open(G);
  g.click(2, 19); quiet();
  t.check("the start button starts a run too", T().view.mode === "play");
  T().run.score = 340; T().run.lives = 2; T().run.shapes.splice(0, 5);
  G.key("right"); g.go(300); g.tap("space"); g.go(60); T().run.sparks = [{ x: 3, y: 6, n: 9 }]; T().run.sparkIn = 1e9; g.go(30);
  const before = copy(T().run);
  G.pause();
  t.check("leaving the desktop stops everything, lets go of the keys and says so", timers.size === 0 && T().timer === null && T().view.mode === "wait" && T().view.keys.right === false && g.row(18).trim() === "stopped. press Space to carry on" && g.row(19).trim() === "[carry on]" && before.shots.length === 1 && before.sparks.length === 1);
  t.check("and the run is saved", JSON.parse(t.store.starShooterRun_v1).score === 340 && JSON.stringify(JSON.parse(t.store.starShooterRun_v1).shapes) === JSON.stringify(before.shapes));
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  G.resume();
  g.go(3000);
  t.check("after a long time away nothing has moved, and it still waits", timers.size === 1 && T().view.mode === "wait" && JSON.stringify(T().run) === JSON.stringify(before));
  g.tap("space"); g.go(90);
  const slide = Math.abs(T().run.form.x - before.form.x);
  t.check("Space carries on from where it was, without firing and with no jump", T().view.mode === "play" && slide > 0.05 && slide < 0.6 && T().run.lives === 2 && T().run.shots.length === 1 && near(T().run.ship.x, before.ship.x) && T().run.sparks.length === 1);
  const closing = copy(T().run);
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0);
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  t.check("opening it again brings the run back, waiting: same wave, shapes, score and ships", T().view.mode === "wait" && T().run.wave === 1 && JSON.stringify(T().run.shapes) === JSON.stringify(closing.shapes) && JSON.stringify(T().run.form) === JSON.stringify(closing.form) && T().run.score === 340 && T().run.lives === 2 && near(T().run.ship.x, closing.ship.x) && g.row(19).trim() === "[carry on]" && /^ships AA- /.test(g.row(1)));
  t.check("with the air clear, so nothing hits you as you come back", T().run.shots.length === 0 && T().run.sparks.length === 0);
  g.go(2000);
  t.check("and it does not move until you say", JSON.stringify(T().run.form) === JSON.stringify(closing.form));
  g.click(25, 8); g.go(90); quiet();
  t.check("a click on the picture carries on", T().view.mode === "play" && T().run.form.x !== closing.form.x && T().run.shots.length === 0);
  lone(3); g.tap("space"); g.go(450);
  const justCleared = T().run.state, scoreCleared = T().run.score;
  G.stop();
  const kept = JSON.parse(t.store.starShooterRun_v1);
  t.check("closing just after a wave is cleared keeps the run at the start of the next wave", justCleared === "cleared" && kept.state === "play" && kept.wave === 2 && kept.shapes.length === 18 && kept.score === scoreCleared && timers.size === 0);

  t.store.starShooterRun_v1 = "{ this is not a save";
  t.store.starShooterBest_v1 = JSON.stringify("lots");
  g = t.open(G);
  const junk1 = T().view.mode === "idle" && T().best === 0 && /best 0$/.test(g.row(0));
  G.stop();
  t.store.starShooterRun_v1 = JSON.stringify({ state: "play", wave: 2, score: 10, lives: 3, ship: { x: 5 }, form: { x: 0, y: 1, dir: 1 }, shapes: [{ x: 0, y: 0, kind: "dragon", hp: 1 }] });
  t.store.starShooterBest_v1 = JSON.stringify(-40);
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh", junk1 && T().view.mode === "idle" && T().run.wave === 1 && T().run.shapes.length === 24 && T().best === 0 && g.rows().every((r) => r.length === 50));
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("space"); G.keyUp("space"); G.key("left"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw && T().timer === null);
  t.wipe();
};
