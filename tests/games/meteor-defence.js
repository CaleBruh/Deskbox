// The checks for Meteor Defence.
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

  const { meteorDefence: G } = await t.load("arcade/games/meteor-defence.js");
  const R = G.rules;
  const near = (a, b, by = 1e-6) => Math.abs(a - b) < by;
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const rng = t.seeded("meteor");
  const LATER = { at: 1e9, x: 25, to: 0, also: -1, splitAt: 0 };   // a meteor that never comes, so the wave does not end
  // A run with an empty sky, to put meteors into by hand.
  const bare = (wave = 1) => { const run = R.newRun(t.seeded("bare")); if (wave !== 1) R.newWave(run, wave, t.seeded("bare" + wave)); run.queue = [copy(LATER)]; run.meteors = []; return run; };
  // Put a meteor at a place, heading for a hut. still: it hangs where it is.
  const meteor = (run, x, y, to, more = {}) => {
    const m = Object.assign({ id: ++run.nextId, x, y, from: y, also: -1, splitAt: 0 }, more);
    R.head(run, m, to);
    if (more.still) { m.vx = 0; m.vy = 0; }
    run.meteors.push(m);
    return m;
  };
  // Let time pass in small steps. Gives everything that happened.
  const pass = (run, seconds) => { const events = []; for (let i = 0; i < Math.round(seconds * 30); i++) events.push(...R.step(run, 1 / 30)); return events; };

  t.section("Meteor Defence: the waves");
  t.check("six huts stand along the ground, three each side of the launcher, the same left and right", R.HUTS.length === 6 && R.HUTS.every((x, i) => x + R.HUTS[5 - i] + R.HUT_W - 1 === 49) && R.HUTS.every((x) => x + R.HUT_W <= 24 || x >= 26) && R.BASE_X === 24.5 && R.GROUND === 15);
  let steady = true;
  for (let w = 1; w < 60; w++) if (R.countAt(w + 1) < R.countAt(w) || R.speedAt(w + 1) < R.speedAt(w) || R.shotsAt(w + 1) < R.shotsAt(w) || R.splitShare(w + 1) < R.splitShare(w) || R.shotsAt(w) > R.MOST_SHOTS) steady = false;
  t.check("later waves have more and faster meteors, up to a limit", steady && R.countAt(1) === 6 && R.countAt(99) === 30 && near(R.speedAt(1), 1.3) && R.speedAt(99) === 6 && R.shotsAt(1) === 10 && R.shotsAt(99) === 30 && R.MOST_SHOTS === 30);
  t.check("meteors that split come from wave 3, and are never more than two in five", R.splitShare(1) === 0 && R.splitShare(2) === 0 && R.splitShare(3) > 0 && near(R.splitShare(99), 0.4));
  let run = R.newRun(t.seeded("first"));
  t.check("a new run has six huts, wave 1, ten shots and six meteors on their way, the first at once", run.wave === 1 && run.score === 0 && run.huts.length === 6 && run.huts.every((h) => h === true) && run.shotsLeft === 10 && run.queue.length === 6 && run.queue[0].at === 0.5 && run.meteors.length === 0 && run.state === "play" && run.queue.every((q) => q.splitAt === 0));
  let badQueue = 0, splitters = 0, total = 0, atFallen = 0;
  for (let wave = 1; wave <= 30; wave += 1) for (let k = 0; k < 6; k++) {
    const r = R.newRun(t.seeded("q" + k)); r.huts = [true, false, true, true, false, true];
    R.newWave(r, wave, t.seeded("q" + wave + "-" + k));
    if (r.queue.length !== R.countAt(wave) || r.shotsLeft !== R.shotsAt(wave)) badQueue++;
    r.queue.forEach((q, i) => {
      total++;
      if (q.x < 1 || q.x > 48 || !Number.isInteger(q.to) || q.to < 0 || q.to > 5 || q.at < 0.5 || q.at > 0.5 + R.spanAt(wave) || (i && q.at < r.queue[i - 1].at) || Math.abs(q.x - (R.HUTS[q.to] + 1)) > R.SLANT) badQueue++;
      if (q.splitAt > 0) { splitters++; if (q.also === q.to || q.also < 0 || q.also > 5 || q.splitAt < 6 || q.splitAt > 8) badQueue++; } else if (q.also !== -1) badQueue++;
      if (!r.huts[q.to]) atFallen++;
    });
  }
  t.check("every meteor of every wave starts inside the picture and heads for a hut, in order of time", badQueue === 0 && total > 3000, badQueue + " wrong");
  t.check("most pick a hut that still stands, some come down on rubble, and about a third split in later waves", atFallen > 0.03 * total && atFallen < 0.15 * total && splitters > 0.25 * total && splitters < 0.4 * total, atFallen + " and " + splitters + " of " + total);

  t.section("Meteor Defence: the rules");
  run = bare();
  const faller = meteor(run, 10, 0, 3);
  pass(run, 5);
  const halfWay = { x: faller.x, y: faller.y };
  const fell = pass(run, 7);
  t.check("a meteor falls along a straight slanted line to its hut and destroys it", near(halfWay.y, 6.5, 0.01) && near(halfWay.x, 10 + 21 * (6.5 / 15), 0.01) && fell.join() === "hut:3" && run.huts.join() === "true,true,true,false,true,true" && run.meteors.length === 0 && run.state === "play" && R.hutsLeft(run) === 5);
  meteor(run, 40, 13, 3);
  t.check("one that comes down on rubble does no more harm", pass(run, 2).join() === "thud" && R.hutsLeft(run) === 5);

  run = bare();
  const f1 = R.fire(run, 20, 5), f2 = R.fire(run, 30, 5), shot = copy(run.shots[0]);
  pass(run, 0.2);
  const onWay = R.shotAt(run.shots[0]), f3 = R.fire(run, 48.7, -3), f4 = (pass(run, 0.2), R.fire(run, 0, 99)), f5 = R.fire(run, NaN, 4);
  t.check("a shot flies from the middle of the ground to where you point, and takes time to get there", f1 === true && shot.tx === 20 && shot.ty === 5 && near(shot.T, Math.hypot(2.25, 9) / 20) && near(R.flight(20, 5), shot.T) && onWay.y < 14 && onWay.y > 5 && onWay.x < 24.5 && onWay.x > 20 && R.flight(1, 0) > 2 * R.flight(24, 8) && R.flight(1, 0) < 1);
  t.check("shots cannot follow each other in the same moment, and always burst inside the picture above the ground", f2 === false && f3 === true && run.shots[1].tx === 49 && run.shots[1].ty === 0 && f4 === true && run.shots[run.shots.length - 1].ty === 14 && f5 === false && run.shotsLeft === 7 && run.fired === 3);
  run = bare(); run.shotsLeft = 1;
  const lastShot = R.fire(run, 20, 5); pass(run, 0.2);
  t.check("when the shots for the wave are used up there are no more", lastShot === true && R.fire(run, 30, 5) === false && run.shotsLeft === 0);

  run = bare(); R.fire(run, 20, 5);
  const flew = pass(run, 0.5), born = run.bursts.length === 1 ? copy(run.bursts[0]) : null;
  const sizes = []; for (let i = 0; i < 6; i++) { pass(run, 0.2); sizes.push(run.bursts.length ? [Math.round(R.radius(run.bursts[0]) * 100) / 100, R.fading(run.bursts[0])].join(":") : "gone"); }
  t.check("where it arrives it bursts into a ring that grows for half a second, then fades and is gone", flew.join() === "burst" && !!born && born.x === 20 && born.y === 5 && born.age < 0.07 && run.shots.length === 0 && sizes.slice(0, 2).every((s) => /:false$/.test(s)) && parseFloat(sizes[1]) > parseFloat(sizes[0]) && sizes[2] === "2.3:true" && sizes[3] === "2.3:true" && sizes[4] === "gone" && R.BURST.r === 2.3, sizes.join(" "));

  run = bare();
  const A = meteor(run, 20, 5, 0, { still: true }), B = meteor(run, 24, 5, 0, { still: true }), C = meteor(run, 20, 9, 0, { still: true }), D = meteor(run, 27, 5, 0, { still: true }), E = meteor(run, 20, 2, 0, { still: true });
  R.fire(run, 20, 5);
  const blast = pass(run, 2.5).filter((e) => e !== "burst");
  const aliveIds = run.meteors.map((m) => m.id).join();
  t.check("a meteor touched by the burst is destroyed, and its own small burst can catch another", blast.join() === "hit,hit,chain" && aliveIds === [C.id, E.id].join() && run.stopped === 3 && run.bursts.length === 0 && A.id < B.id && D.id > B.id);
  t.check("a meteor caught by a shot scores 10; one caught by another meteor's burst scores 20", run.score === 40 && R.METEOR_POINTS === 10 && R.CHAIN_POINTS === 20);
  t.check("a row is as tall as two columns are wide: four columns to the side is inside the ring, three rows above is not", R.dist(20, 5, 24, 5) === 2 && R.dist(20, 5, 20, 2) === 3 && R.dist(0, 0, 6, 4) === 5 && R.SMALL.r < R.BURST.r);

  run = bare(10);
  const fast = meteor(run, 5, 2, 0);
  R.fire(run, 5, 2); pass(run, 2.2);
  const missed = run.meteors.length === 1 && run.score === 0;
  run = bare(10);
  const fast2 = meteor(run, 5, 2, 0), ahead = R.pilot(run, {}, rng, { err: 0, pace: 0 });
  R.fire(run, ahead.x, ahead.y);
  const caught = pass(run, 2.2).filter((e) => e !== "burst");
  t.check("you must aim ahead: a shot at where a fast meteor is now misses; one at where it will be hits", missed && fast.id > 0 && !!ahead && ahead.y >= fast2.from + 4 && caught.join() === "hit" && run.score === 10 && run.huts[0] === true, JSON.stringify(ahead));

  run = bare(3);
  meteor(run, 25, 6.9, 0, { splitAt: 7, also: 5 });
  const split = pass(run, 0.2), halves = copy(run.meteors);
  const landed = pass(run, 6);
  t.check("some meteors split in two half-way down, and each half heads for a hut of its own", split.join() === "split" && halves.length === 2 && halves[0].to === 0 && halves[1].to === 5 && halves[0].vx < 0 && halves[1].vx > 0 && halves.every((m) => m.splitAt === 0 && m.from > 6.9 && near(m.vy, R.speedAt(3))) && landed.slice().sort().join() === "hut:0,hut:5" && run.huts.join() === "false,true,true,true,true,false");
  run = bare(3);
  meteor(run, 25, 4, 0, { splitAt: 7, also: 5, still: true });
  R.fire(run, 25, 4);
  const whole = pass(run, 2).filter((e) => e !== "burst");
  t.check("one that is caught before it splits is gone for good", whole.join() === "hit" && run.meteors.length === 0 && run.score === 10 && R.hutsLeft(run) === 6);

  // The end of a wave.
  run = bare(); run.queue = [];
  meteor(run, 20, 5, 0, { still: true }); R.fire(run, 20, 5);
  const ending = pass(run, 2);
  const after = R.step(run, 1), noFire = R.fire(run, 10, 5);
  t.check("the wave ends when the sky is empty: 5 points for each shot left and 20 for each hut standing", ending.join() === "burst,hit,cleared" && run.state === "cleared" && run.result.shots === 9 && run.result.huts === 6 && run.result.bonus === 165 && run.result.rebuilt === -1 && run.score === 175 && after.length === 0 && noFire === false);
  const went = R.next(run, t.seeded("next"));
  t.check("then the next wave begins, with more meteors and more shots", went === true && run.wave === 2 && run.state === "play" && run.queue.length === 8 && run.shotsLeft === 12 && run.score === 175 && run.start.score === 175 && R.next(run, rng) === false);
  const endOf = (wave, huts) => { const r = bare(wave); r.huts = huts.slice(); r.queue = []; pass(r, 0.1); return r; };
  const third = endOf(3, [true, false, false, true, false, true]), second = endOf(2, [true, false, false, true, false, true]), full = endOf(3, [true, true, true, true, true, true]), sixth = endOf(6, [false, true, true, false, false, false]);
  t.check("after every third wave one fallen hut is rebuilt, the middle ones first", third.result.rebuilt === 2 && third.huts.join() === "true,false,true,true,false,true" && third.result.huts === 3 && third.result.bonus === R.shotsAt(3) * 5 + 60 && R.shotsAt(3) === 13 && second.result.rebuilt === -1 && R.hutsLeft(second) === 3 && full.result.rebuilt === -1 && sixth.result.rebuilt === 3 && R.hutsLeft(sixth) === 3);

  run = bare(); run.huts = [true, false, false, false, false, false]; run.score = 90;
  meteor(run, 4, 14.4, 0); meteor(run, 30, 3, 3);
  const end = pass(run, 0.2);
  t.check("the run ends when the last hut is destroyed", end.join() === "hut:0,over" && run.state === "over" && run.result.kind === "over" && R.hutsLeft(run) === 0 && R.step(run, 1).length === 0 && R.fire(run, 10, 5) === false && R.next(run, rng) === false && run.score === 90);

  // Saving.
  run = R.newRun(t.seeded("save")); R.newWave(run, 4, t.seeded("save4"));
  run.score = 300; run.stopped = 21; run.huts[4] = false; R.newWave(run, 5, t.seeded("save5"));
  pass(run, 4); R.fire(run, 20, 5); run.huts[1] = false; run.score += 70; run.stopped += 4;
  const kept = R.keep(run), back = R.tidyRun(copy(kept), t.seeded("back"));
  t.check("what is saved is how the run stood when its wave began", kept.wave === 5 && kept.score === 300 && kept.stopped === 21 && kept.huts.join() === "true,true,true,true,false,true" && Object.keys(kept).sort().join() === "huts,score,stopped,wave");
  t.check("and it comes back at the start of that wave: full shots, a fresh sky", !!back && back.wave === 5 && back.score === 300 && back.stopped === 21 && R.hutsLeft(back) === 5 && back.shotsLeft === R.shotsAt(5) && back.queue.length === R.countAt(5) && back.meteors.length === 0 && back.shots.length === 0 && back.clock === 0 && back.state === "play");
  const done = endOf(5, [true, true, false, true, true, true]); done.score += 0;
  const keptDone = R.keep(done), over = bare(); over.state = "over";
  t.check("a wave that was just cleared is saved as the start of the next, with its bonus; a finished run is not saved", keptDone.wave === 6 && keptDone.score === done.score && done.score > 0 && keptDone.huts.join() === done.huts.join() && R.keep(over) === null && R.keep(null) === null);
  const hurt = (change) => { const s = copy(kept); change(s); return R.tidyRun(s, t.seeded("hurt")); };
  const thrown = [
    R.tidyRun(null, rng), R.tidyRun("x", rng), R.tidyRun({}, rng), R.tidyRun([], rng),
    hurt((s) => { s.wave = 0; }), hurt((s) => { s.wave = 2.5; }), hurt((s) => { s.wave = 1e6; }), hurt((s) => { s.score = -1; }), hurt((s) => { s.score = "lots"; }),
    hurt((s) => { s.huts = null; }), hurt((s) => { s.huts = [true, true]; }), hurt((s) => { s.huts = [false, false, false, false, false, false]; }), hurt((s) => { s.huts[2] = "yes"; }), hurt((s) => { s.huts.push(true); }),
  ];
  const mended = hurt((s) => { s.stopped = -9; s.meteors = "x"; s.shotsLeft = 999; });
  t.check("a damaged saved run is thrown away, and small damage is mended", thrown.every((r) => r === null) && !!mended && mended.stopped === 0 && mended.shotsLeft === R.shotsAt(5), thrown.map((r) => (r === null ? "." : "X")).join(""));

  const aim = { x: 25, y: 6 };
  R.moveAim(aim, { right: true }, 0.5); const a1 = aim.x; R.moveAim(aim, { right: true }, 3); const a2 = aim.x; R.moveAim(aim, { left: true, up: true }, 0.25); const a3 = [aim.x, aim.y].join();
  R.moveAim(aim, { up: true }, 2); const a4 = aim.y; R.moveAim(aim, { down: true }, 5); const a5 = aim.y; R.moveAim(aim, { left: true }, 9); R.moveAim(aim, { left: true, right: true, up: true, down: true }, 1);
  t.check("the arrow keys slide the crosshair, and it stays inside the picture above the ground", a1 === 38 && a2 === 49 && a3 === "42.5,2.75" && a4 === 0 && a5 === 14 && aim.x === 0 && aim.y === 14);

  t.section("Meteor Defence: a test player");
  // The player looks, fires and lets time pass, thirty times a second, and
  // goes straight on to the next wave.
  const playOut = (seed, skill, limit = 3600) => {
    const chance = t.seeded(seed), hands = t.seeded(seed + "-hands"), r = R.newRun(chance), memo = {};
    let time = 0;
    while (r.state !== "over" && time < limit) {
      const at = skill ? R.pilot(r, memo, hands, skill) : null;
      if (at) R.fire(r, at.x, at.y);
      R.step(r, 1 / 30); time += 1 / 30;
      if (r.state === "cleared") R.next(r, chance);
    }
    return { survived: r.wave - 1, time, score: r.score, fired: r.fired, stopped: r.stopped, ended: r.state === "over" };
  };
  const trial = (name, skill) => {
    const runs = [];
    for (let k = 0; k < 10; k++) runs.push(playOut(name + "-" + k, skill));
    const waves = runs.map((r) => r.survived).sort((a, b) => a - b), secs = runs.map((r) => r.time).sort((a, b) => a - b), sum = (f) => runs.reduce((a, r) => a + f(r), 0);
    return { waves, least: waves[0], middle: (waves[4] + waves[5]) / 2, most: waves[9], seconds: Math.round((secs[4] + secs[5]) / 2), longest: Math.round(secs[9]), score: Math.round(sum((r) => r.score) / 10), each: sum((r) => r.stopped) / Math.max(1, sum((r) => r.fired)), ended: runs.every((r) => r.ended) };
  };
  const good = trial("good", { err: 0.5, pace: 0.35 }), poor = trial("poor", { err: 3, pace: 0.8 }), nobody = trial("nobody", null);
  const told = (name, m) => name + ": survived " + m.waves.join(" ") + " waves (middle " + m.middle + "), a run of about " + m.seconds + " s, score about " + m.score + ", " + m.each.toFixed(2) + " meteors stopped for each shot";
  if (process.env.QUIET !== "1") [told("good aim", good), told("poor aim", poor), told("no shots at all", nobody)].forEach((line) => console.log("     measured " + line));
  t.check("with a good aim the first ten waves are always survived, and about fifteen to twenty in all", good.least >= 10 && good.middle >= 12 && good.middle <= 26 && good.each > 0.9, told("good aim", good));
  t.check("with a poor aim it is about nine", poor.middle >= 4 && poor.middle <= 12 && poor.least >= 2 && poor.each < good.each - 0.1, told("poor aim", poor));
  t.check("aim pays: the good aim survives far longer and scores far more", good.middle >= poor.middle + 5 && good.score > 2 * poor.score);
  t.check("every run ends: a typical one lasts two to six minutes", good.ended && poor.ended && nobody.ended && good.seconds >= 180 && good.seconds <= 480 && poor.seconds >= 80 && poor.seconds <= 240 && good.longest < 1500, good.seconds + " s and " + poor.seconds + " s");
  t.check("without firing at all the huts are gone in a wave or two", nobody.most <= 2 && nobody.seconds > 20 && nobody.seconds < 70, told("no shots", nobody));

  t.section("Meteor Defence: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const empty = () => { const r = T().run; r.queue = [copy(LATER)]; r.meteors = []; r.shots = []; r.bursts = []; };
  t.check("it is 20 rows of 50", G.rows === 20 && g.rows().length === 20 && g.rows().every((r) => r.length === 50) && G.id === "meteor-defence" && G.title === "Meteor Defence");
  t.check("before the first run: the name, ten shots, six huts, the launcher and a start button", T().view.mode === "idle" && /^METEOR DEFENCE +score 0   best 0$/.test(g.row(0)) && /^shots \|{10} +wave 1$/.test(g.row(1)) && g.row(17) === "___/n\\____/n\\____/n\\____/\\____/n\\____/n\\____/n\\___" && g.look(3, 17) === "#9be27a" && g.look(24, 17) === "#e8f0ff" && g.look(0, 17) === true && g.row(18).trim() === "click where a shot should burst. save the huts" && g.row(19).trim() === "[start]" && timers.size === 1);
  g.go(1500);
  t.check("nothing moves until you start", T().run.clock === 0 && T().run.meteors.length === 0 && g.rows().slice(2, 17).join("").trim() === "");
  g.tap("space");
  t.check("Space starts the run without firing, and a crosshair appears", T().view.mode === "play" && T().run.shotsLeft === 10 && T().run.shots.length === 0 && g.row(8)[25] === "+" && g.look(25, 8) === "#62cbfb" && g.row(19).trim() === "" && g.row(18).trim() === "click, or aim with the arrows and press Space");
  empty();
  g.tap("left"); g.tap("up"); const tapped = [T().view.aim.x, T().view.aim.y].join();
  g.tap("right"); g.tap("down"); const tappedBack = [T().view.aim.x, T().view.aim.y].join();
  t.check("a tap on an arrow key moves the crosshair one step", tapped === "24,5" && tappedBack === "25,6" && g.row(8)[25] === "+");
  G.key("right"); G.key("right"); g.go(300); G.key("right"); G.keyUp("right"); const slidTo = T().view.aim.x; g.go(300);
  G.key("up"); g.go(900); G.keyUp("up"); G.key("left"); g.go(2400); G.keyUp("left");
  t.check("holding one slides it, as far as the edge, and it stops when you let go", slidTo > 33 && slidTo < 34.5 && T().view.aim.x === 0 && T().view.aim.y === 0 && g.row(2)[0] === "+");
  T().view.aim = { x: 10, y: 4 };
  G.key("space");
  const firedAt = copy(T().run.shots), marks = g.row(1);
  G.key("space"); G.key("space"); g.go(150); G.key("space");
  g.tap("right"); g.tap("right");
  const flying = T().run.shots.length === 1 ? R.shotAt(T().run.shots[0]) : null;
  t.check("Space fires at the crosshair and uses up a shot; holding it down does not fire again", firedAt.length === 1 && firedAt[0].tx === 10 && firedAt[0].ty === 4 && T().run.shotsLeft === 9 && /^shots \|{9}\. +wave 1$/.test(marks) && T().run.fired === 1);
  t.check("the shot is drawn on its way, with a faint mark where it will burst", !!flying && g.row(6)[10] === "x" && g.look(10, 6) === true && g.row(2 + Math.round(flying.y))[Math.round(flying.x)] === "^" && g.row(6)[12] === "+");
  G.keyUp("space");
  g.go(480);
  const justBurst = T().run.bursts.length === 1 && g.row(6)[10] === "*" && g.look(10, 6) === "#ffd84d";
  g.go(300);
  const growing = g.row(6)[13] === "*" && g.row(6)[7] === "*" && g.row(6)[10] === " ";
  g.go(300);
  const ring = [g.row(4).slice(7, 14), g.row(5).slice(5, 16), g.row(6).slice(5, 16), g.row(7).slice(5, 16), g.row(8).slice(7, 14)];
  const fadeColour = g.look(6, 6);
  g.go(450);
  t.check("the burst is a ring of stars that grows, then a ring of dots that fades, then nothing", justBurst && growing && ring[0] === "......." && ring[4] === "......." && ring[1] === "..       .." && ring[3] === "..       .." && ring[2] === "..     + .." && fadeColour === "#ff9a4d" && T().run.bursts.length === 0 && g.row(4).trim() === "", ring.join("/"));

  // The mouse.
  g.move(31, 9); const moved = [T().view.aim.x, T().view.aim.y].join();
  g.click(40, 12);
  t.check("the crosshair follows the mouse, and a click fires at the place clicked", moved === "31,7" && T().run.shots.length === 1 && T().run.shots[0].tx === 40 && T().run.shots[0].ty === 10 && T().run.shotsLeft === 8 && T().view.aim.x === 40 && T().view.aim.y === 10);
  g.go(200); g.click(5, 17); g.tap("x"); g.tap("7"); g.tap("a");
  t.check("a click on the ground bursts just above it, and other keys do nothing", T().run.shots.length === 2 && T().run.shots[1].ty === 14 && T().run.shotsLeft === 7 && T().view.mode === "play");

  // Meteors on screen.
  empty();
  const drawn = meteor(T().run, 20.2, 5.1, 5, { from: 0 }), splitter = meteor(T().run, 40, 3, 0, { splitAt: 9, also: 2, still: true });
  T().view.aim = { x: 2, y: 13 };
  g.go(30);
  t.check("a meteor is an o with a faint trail leaning the way it came; one that will split is an 8", g.row(7)[20] === "o" && g.look(20, 7) === "#ff9a4d" && g.row(6)[18] === "\\" && g.row(5)[15] === "\\" && g.row(4)[13] === "\\" && g.look(18, 6) === true && g.row(5)[40] === "8" && g.look(40, 5) === "#ff6470" && drawn.vx > 0 && splitter.vy === 0);
  empty();
  meteor(T().run, 11, 14.4, 1); meteor(T().run, 44.2, 9, 3, { from: 0 });
  g.go(120);
  const flash = g.row(17).slice(10, 13), flashColour = g.look(10, 17), other = T().run.meteors[0], leftLean = g.row(2 + Math.round(other.y - 1))[Math.round(other.x - other.vx / other.vy)];
  t.check("a meteor that lands destroys the hut: a flash, a note, then rubble", T().run.huts[1] === false && flash === "***" && flashColour === "#ff6470" && g.row(18).trim() === "a hut is lost. 5 left" && leftLean === "/");
  empty(); g.go(2100);
  t.check("the rubble stays, and the note goes", g.row(17).slice(10, 13) === "._." && g.look(10, 17) === true && g.row(18).trim() === "click, or aim with the arrows and press Space");
  T().run.shotsLeft = 0; g.go(30);
  t.check("with no shots left it says so, and every mark is a dot", g.row(18).trim() === "no shots left for this wave" && /^shots \.{10} +wave 1$/.test(g.row(1)) && (g.tap("space"), T().run.shots.length === 0));

  // The end of a wave, and of a run.
  T().run.shotsLeft = 4; T().run.queue = []; g.go(30);
  const scoreDown = T().run.score;
  t.check("when the sky is empty the wave is over and the bonus is shown", T().view.mode === "down" && T().run.state === "cleared" && g.row(18).trim() === "wave 1 clear: 4 shots +20, 5 huts +100" && g.row(19).trim() === "[next wave]" && scoreDown === 120 && /score 120 /.test(g.row(0)));
  g.tap("space"); g.tap("enter");
  t.check("a press meant as a shot does not skip it", T().view.mode === "down" && T().run.wave === 1);
  g.go(600); g.tap("space");
  t.check("then Space goes on to the next wave, without firing", T().view.mode === "play" && T().run.wave === 2 && T().run.shotsLeft === 12 && T().run.shots.length === 0 && /^shots \|{12} +wave 2$/.test(g.row(1)) && T().run.score === 120);
  T().run.wave = 3; T().run.queue = []; T().run.meteors = []; g.go(30);
  t.check("after the third wave a hut is rebuilt, and it says so", T().view.mode === "down" && T().run.huts[1] === true && /^\[next wave\] +a hut is rebuilt$/.test(g.row(19).trim()) && g.row(17).slice(10, 13) === "/n\\" && /^wave 3 clear: 12 shots \+60, 5 huts \+100$/.test(g.row(18).trim()));
  g.go(600); g.click(3, 19);
  t.check("the button goes on to the next wave as well", T().view.mode === "play" && T().run.wave === 4);
  empty(); T().run.huts = [true, false, false, false, false, false]; T().run.stopped = 17;
  meteor(T().run, 4, 14.45, 0); g.go(90);
  const finalScore = T().run.score;
  t.check("losing the last hut ends the run and keeps the best score", T().view.mode === "over" && g.row(18).trim() === "no huts left: wave 4, 17 meteors stopped" && /^\[again\] +a new best$/.test(g.row(19).trim()) && JSON.parse(t.store.meteorDefenceBest_v1) === finalScore && finalScore > 120 && new RegExp("best " + finalScore + "$").test(g.row(0)) && JSON.parse(t.store.meteorDefenceRun_v1 || "null") === null && g.row(17).indexOf("/n\\") < 0);
  g.tap("space");
  t.check("a press a moment too late does not throw the result away", T().view.mode === "over" && T().run.score === finalScore);
  g.go(600); g.tap("enter");
  t.check("Enter starts again", T().view.mode === "play" && T().run.score === 0 && T().run.wave === 1 && R.hutsLeft(T().run) === 6 && T().run.shotsLeft === 10 && new RegExp("best " + finalScore + "$").test(g.row(0)));

  // The longest things it can say.
  const big = Object.assign(bare(), { wave: 9999, score: 999999, stopped: 99999, shotsLeft: 30 });
  const said = [
    R.say("idle", big), R.say("wait", big), R.say("play", big), R.say("play", Object.assign({}, big, { shotsLeft: 0 })), R.say("play", big, { note: "a hut is lost. 5 left" }),
    R.say("over", big, { newBest: true }), R.say("down", Object.assign({}, big, { result: { kind: "cleared", shots: 30, huts: 6, bonus: 270, rebuilt: 2 } })), R.say("down", Object.assign({}, big, { result: { kind: "cleared", shots: 1, huts: 1, bonus: 25, rebuilt: -1 } })),
  ];
  t.check("everything it can say fits its row", said.every((s) => s.says.length > 0 && s.says.length <= 50 && s.button.length + 2 <= 13 && 14 + s.extra.length <= 50), said.map((s) => s.says.length).join());
  R.newWave(T().run, 9999, rng); T().run.score = 999999; T().best = 0; g.go(30);
  t.check("the top two rows fit at the largest numbers", /^METEOR DEFENCE +score 999999   best \d+$/.test(g.row(0)) && "METEOR DEFENCE score 999999   best 999999".length <= 50 && /^shots \|{30}     wave 9999$/.test(g.row(1)) && g.rows().every((r) => r.length === 50));
  G.stop();
  t.wipe();

  t.section("Meteor Defence: pausing and saving");
  g = t.open(G);
  g.click(2, 19);
  t.check("the start button starts a run too", T().view.mode === "play" && T().run.shotsLeft === 10);
  T().run.score = 200; T().run.stopped = 12; T().run.huts[5] = false; R.newWave(T().run, 4, t.seeded("four"));
  g.go(4500); g.click(20, 6); g.go(150); G.key("left");
  T().run.huts[0] = false; T().run.score += 30;
  const before = copy(T().run), aimBefore = copy(T().view.aim);
  G.pause();
  t.check("leaving the desktop stops everything, lets go of the keys and says so", timers.size === 0 && T().timer === null && T().view.mode === "wait" && T().view.keys.left === false && g.row(18).trim() === "stopped. press Space to carry on" && g.row(19).trim() === "[carry on]" && before.meteors.length > 0 && before.shots.length === 1);
  const stored = JSON.parse(t.store.meteorDefenceRun_v1);
  t.check("what is saved is the start of this wave", stored.wave === 4 && stored.score === 200 && stored.stopped === 12 && stored.huts.join() === "true,true,true,true,true,false");
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  G.resume();
  g.go(3000);
  t.check("after a long time away nothing has moved, and it still waits", timers.size === 1 && T().view.mode === "wait" && JSON.stringify(T().run) === JSON.stringify(before) && JSON.stringify(T().view.aim) === JSON.stringify(aimBefore));
  g.tap("space"); g.go(90);
  t.check("Space carries on from where it was, without firing and with no jump", T().view.mode === "play" && near(T().run.clock, before.clock + 0.09, 0.001) && T().run.shotsLeft === before.shotsLeft && T().run.huts[0] === false && T().run.score >= 230);
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0);
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  t.check("opening it again brings the run back, waiting at the start of its wave", T().view.mode === "wait" && T().run.wave === 4 && T().run.score === 200 && T().run.stopped === 12 && T().run.huts.join() === "true,true,true,true,true,false" && T().run.shotsLeft === R.shotsAt(4) && T().run.queue.length === R.countAt(4) && T().run.meteors.length === 0 && T().run.clock === 0 && g.row(19).trim() === "[carry on]" && /^shots \|{15} +wave 4$/.test(g.row(1)) && g.row(17).slice(44, 47) === "._.");
  g.go(2000);
  t.check("and it does not move until you say", T().run.clock === 0 && T().run.meteors.length === 0);
  g.click(25, 8); g.go(600);
  t.check("a click on the picture carries on, without firing", T().view.mode === "play" && T().run.shotsLeft === R.shotsAt(4) && T().run.clock > 0.5 && T().run.meteors.length >= 1);
  T().run.queue = []; T().run.meteors = []; g.go(30);
  const downScore = T().run.score, downMode = T().view.mode;
  G.pause(); G.resume(); const stillDown = T().view.mode;
  G.stop();
  const keptDown = JSON.parse(t.store.meteorDefenceRun_v1);
  t.check("closing just after a wave is cleared keeps the run at the start of the next wave, bonus and all", downMode === "down" && stillDown === "down" && downScore > 200 && keptDown.wave === 5 && keptDown.score === downScore && timers.size === 0);

  t.store.meteorDefenceRun_v1 = "{ this is not a save";
  t.store.meteorDefenceBest_v1 = JSON.stringify({ best: "lots" });
  g = t.open(G);
  const junk1 = T().view.mode === "idle" && T().best === 0 && /best 0$/.test(g.row(0));
  G.stop();
  t.store.meteorDefenceRun_v1 = JSON.stringify({ wave: 3, score: 50, huts: [false, false, false, false, false, false] });
  t.store.meteorDefenceBest_v1 = JSON.stringify(-7);
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh", junk1 && T().view.mode === "idle" && T().run.wave === 1 && R.hutsLeft(T().run) === 6 && T().best === 0 && g.rows().every((r) => r.length === 50));
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("space"); G.keyUp("space"); G.key("left"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw && T().timer === null);
  t.wipe();
};
