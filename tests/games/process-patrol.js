// The checks for Process Patrol.
module.exports = async function (t) {
  const { processPatrol: G } = await t.load("arcade/games/process-patrol.js");
  const desktop = await t.load("arcade/desktop.js");
  const R = G.rules;
  const BEST = "processPatrolBest_v1", RUN = "processPatrolRun_v1";
  const names = (run) => run.rows.map((p) => p.name);
  const distinct = (list) => new Set(list).size === list.length;
  const where = (run, kind) => run.rows.findIndex((p) => p.kind === kind);
  const median = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
  // Let rule time pass in steps of 30 ms.
  const pass = (run, seconds, rng) => { const all = []; for (let i = 0; i < Math.round(seconds / 0.03); i++) R.step(run, 0.03, rng).forEach((e) => all.push(e)); return all; };
  // Turn one row into a runaway by hand.
  const runAway = (run, i, cpu) => { const p = run.rows[i]; p.kind = "runaway"; p.aim = 0; p.cpu = cpu; p.rate = R.climbAt(run.level); p.wait = R.hopEveryAt(run.level); return p; };

  // ------------------------------------------------------------ the names
  t.section("Process Patrol: the names");
  let rng = t.seeded("names");
  const madeUp = R.namePool([], rng);
  t.check("with no real programs the names are made up", madeUp.length === R.POOL && distinct(madeUp) && madeUp.every((n) => R.MADE_UP.indexOf(n) >= 0));
  t.check("a missing list does no harm", R.namePool(undefined, rng).length === R.POOL && R.namePool(null, rng).length === R.POOL && R.namePool("what", rng).length === R.POOL);
  t.check("every made-up name fits and is clean", R.MADE_UP.length >= R.POOL && distinct(R.MADE_UP) && R.MADE_UP.every((n) => n.length <= R.NAME_W && R.cleanName(n) === n));
  const five = ["alpha", "beta", "gamma", "delta", "epsilon"].map((name, i) => ({ name, cpu: 50 - i }));
  t.check("five real names are too few: none is used", R.namePool(five, rng).every((n) => R.MADE_UP.indexOf(n) >= 0));
  const six = five.concat([{ name: "zeta", cpu: 1 }]);
  const mixed = R.namePool(six, rng);
  t.check("six real names are used, busiest first, and topped up", mixed.slice(0, 6).join() === "alpha,beta,gamma,delta,epsilon,zeta" && mixed.length === R.POOL && distinct(mixed), mixed.join());
  t.check("a long name is cut to fit", R.cleanName("Google Chrome Helper (Renderer)") === "Google Chrome Help" && R.cleanName("abcdefghijklmnopq rstuv").length <= R.NAME_W);
  t.check("odd characters are left out", R.cleanName("caf\u00e9 \u6f22 \u{1D11E} ok\tgo") === "caf   okgo" && R.cleanName(null) === "" && R.cleanName(42) === "42");
  const odd = [{ name: "Some Very Long Program Name One", cpu: 9 }, { name: "Some Very Long Program Name Two", cpu: 8 }, null, 7, { cpu: 3 }, { name: "" }, { name: "\u6f22\u5b57" },
    { name: "one" }, { name: "two" }, { name: "three" }, { name: "four" }, { name: "five" }];
  const oddPool = R.namePool(odd, rng);
  t.check("names that are the same once cut count once; rubbish is skipped", oddPool.slice(0, 6).join() === "Some Very Long Pro,one,two,three,four,five" && distinct(oddPool), oddPool.join());
  const many = []; for (let i = 0; i < 60; i++) many.push({ name: "program number " + i, cpu: 60 - i });
  t.check("a very long list is cut off", R.namePool(many, rng).length === R.MOST_POOL);

  // ------------------------------------------------------------ the rules
  t.section("Process Patrol: the rules");
  rng = t.seeded("rules");
  let run = R.newRun(rng, []);
  t.check("a new run: ten calm programs, no score, level 1", run.rows.length === 10 && run.rows.every((p) => p.kind === "calm" && p.cpu >= 0 && p.cpu <= R.CALM_TOP) && run.score === 0 && run.level === 1 && run.escapes === 0 && distinct(names(run)));
  run.nextIn = 999;
  const orderWas = names(run).join();
  pass(run, 30, rng);
  t.check("left alone, the table quietly reshuffles", names(run).join() !== orderWas && distinct(names(run)) && names(run).slice().sort().join() === orderWas.split(",").sort().join());
  t.check("calm programs stay low", run.rows.every((p) => p.kind === "calm" && p.cpu >= 0 && p.cpu <= R.CALM_TOP));

  run = R.newRun(rng, []);
  const events = pass(run, 2.7, rng);
  t.check("the first runaway starts within three seconds", R.countKind(run, "runaway") === 1 && events.some((e) => e.kind === "runaway"));
  let p = run.rows[where(run, "runaway")];
  const cpuWas = p.cpu, rowWas = run.rows.indexOf(p);
  pass(run, 1, rng);
  t.check("its number climbs at the speed of the level", Math.abs(p.cpu - cpuWas - p.rate) < 0.5 && p.rate >= R.climbAt(1) * 0.9 && p.rate <= R.climbAt(1) * 1.1, String(p.cpu - cpuWas));
  let hops = 0, far = 0, last = run.rows.indexOf(p);
  for (let i = 0; i < 100 && p.kind === "runaway" && p.cpu < 95; i++) { R.step(run, 0.03, rng); const at = run.rows.indexOf(p); if (at !== last) { hops++; far = Math.max(far, Math.abs(at - last)); last = at; } }
  t.check("its row hops about, never far", hops >= 1 && far >= 1 && far <= R.HOP_FAR && rowWas >= 0, hops + " hops, furthest " + far);
  t.check("the table is still the same ten programs", run.rows.length === 10 && distinct(names(run)));

  const gone = p.name;
  const after = pass(run, 12, rng);
  t.check("left alone it gets to 100 and escapes", run.escapes >= 1 && after.some((e) => e.kind === "escaped" && e.name === gone) && names(run).indexOf(gone) < 0);
  t.check("another program takes its row", run.rows.length === 10 && distinct(names(run)) && names(run).every((n) => run.pool.indexOf(n) >= 0));
  const rest = pass(run, 60, rng);
  t.check("three escapes end the run", run.state === "over" && run.escapes === R.ESCAPES && rest.filter((e) => e.kind === "over").length === 1);
  const frozen = JSON.stringify(run);
  pass(run, 5, rng);
  t.check("nothing moves once it is over", JSON.stringify(run) === frozen && R.pick(run, 0, rng) === null);

  rng = t.seeded("picking");
  run = R.newRun(rng, []);
  run.nextIn = 999;
  p = runAway(run, 3, 30.9);
  let got = R.pick(run, 3, rng);
  t.check("catching a runaway at 30 earns 80", got.kind === "caught" && got.points === 80 && got.cpu === 30 && run.score === 80 && run.caught === 1 && got.name === p.name);
  t.check("a caught program calms down", p.kind === "calm" && R.countKind(run, "runaway") === 0);
  t.check("an early catch is worth more than a late one", R.pointsFor(20) > R.pointsFor(60) && R.pointsFor(60) > R.pointsFor(99) && R.pointsFor(99.9) === R.CATCH_POINTS + 1 && R.pointsFor(0) === 110);
  got = R.pick(run, 5, rng);
  t.check("a wrong pick costs 10 points and locks you out", got.kind === "wrong" && got.lost === 10 && run.score === 70 && run.wrong === 1 && run.lockFor === R.WRONG_S);
  runAway(run, 6, 40);
  got = R.pick(run, 6, rng);
  t.check("while locked out, nothing can be picked", got.kind === "locked" && run.score === 70 && run.caught === 1);
  pass(run, 1.05, rng);
  t.check("the lock wears off after a second", run.lockFor === 0 && R.pick(run, where(run, "runaway"), rng).kind === "caught");
  run.score = 4;
  got = R.pick(run, where(run, "calm"), rng);
  t.check("the score never goes below nothing", got.kind === "wrong" && got.lost === 4 && run.score === 0);
  t.check("a row that is not there cannot be picked", R.pick(run, -1, rng) === null && R.pick(run, 10, rng) === null && R.pick(run, 2.5, rng) === null && R.pick(run, "3", rng) === null);
  run.cursor = 0; R.moveCursor(run, -1);
  const wrapUp = run.cursor; R.moveCursor(run, 1);
  t.check("the marker goes round at the ends", wrapUp === 9 && run.cursor === 0);

  t.section("Process Patrol: getting harder");
  t.check("every five catches is a level", R.PER_LEVEL === 5 && R.levelAt(0) === 1 && R.levelAt(4) === 1 && R.levelAt(5) === 2 && R.levelAt(50) === 11);
  let harder = true;
  for (let l = 1; l < 60; l++) if (R.climbAt(l + 1) < R.climbAt(l) || R.hopEveryAt(l + 1) > R.hopEveryAt(l) || R.restAt(l + 1) > R.restAt(l) || R.decoysAt(l + 1) < R.decoysAt(l) || R.runawaysAt(l + 1) < R.runawaysAt(l)) harder = false;
  t.check("each level is at least as hard as the one before", harder && R.climbAt(2) > R.climbAt(1) && R.hopEveryAt(2) < R.hopEveryAt(1));
  t.check("it stops getting harder in the end", R.climbAt(999) === R.climbAt(50) && R.hopEveryAt(999) === R.hopEveryAt(50) && R.restAt(999) === R.restAt(50) && 100 / R.climbAt(999) > 2.4);
  t.check("decoys from level 2, two runaways from level 4, three from level 14", R.decoysAt(1) === 0 && R.decoysAt(2) === 1 && R.decoysAt(99) === 3 && R.runawaysAt(3) === 1 && R.runawaysAt(4) === 2 && R.runawaysAt(13) === 2 && R.runawaysAt(14) === 3 && R.runawaysAt(99) === 3);
  rng = t.seeded("level one");
  run = R.newRun(rng, []);
  let seenDecoy = false, seenTwo = false;
  for (let i = 0; i < 400; i++) { R.step(run, 0.03, rng); if (R.countKind(run, "decoy") > 0) seenDecoy = true; if (R.countKind(run, "runaway") > 1) seenTwo = true; }
  t.check("level 1 has no decoys and one runaway at a time", !seenDecoy && !seenTwo);
  rng = t.seeded("decoys");
  run = R.newRun(rng, []);
  run.caught = 10; run.level = R.levelAt(10); run.nextIn = 999;
  let most = 0, top = 0, hopped = false;
  for (let i = 0; i < 1500; i++) {
    const was = run.rows.map((q) => (q.kind === "decoy" ? q.name : ""));
    run.shuffleIn = 99;      // so that only a hop could move a row
    R.step(run, 0.03, rng);
    most = Math.max(most, R.countKind(run, "decoy"));
    run.rows.forEach((q, at) => { if (q.kind === "decoy") { top = Math.max(top, q.cpu); if (was.indexOf(q.name) >= 0 && was[at] !== q.name) hopped = true; } });
  }
  t.check("decoys swell and sink but never escape or hop", most === R.decoysAt(3) && top > 50 && top <= 95 && !hopped && run.escapes === 0, most + " at once, top " + top.toFixed(1));
  const d = where(run, "decoy");
  t.check("picking a decoy is a wrong pick", d >= 0 && R.pick(run, d, rng).kind === "wrong");
  rng = t.seeded("two at once");
  run = R.newRun(rng, []);
  run.caught = 5 * 3; run.level = R.levelAt(run.caught);
  let both = 0;
  for (let i = 0; i < 600 && run.state === "play"; i++) { R.step(run, 0.03, rng); both = Math.max(both, R.countKind(run, "runaway")); }
  t.check("from level 4 there can be two runaways at once, never three", both === 2, String(both));
  run = R.newRun(rng, []);
  run.caught = 5 * 13; run.level = R.levelAt(run.caught);
  both = 0;
  for (let i = 0; i < 600 && run.state === "play"; i++) { R.step(run, 0.03, rng); both = Math.max(both, R.countKind(run, "runaway")); }
  t.check("from level 14 there can be three, never four", both === 3, String(both));

  // ---------------------------------------------------------- test players
  t.section("Process Patrol: test players");
  // every: milliseconds between its key presses. react: how long it takes
  // to see that what it is after has started, or has hopped to another row.
  // mouse: it clicks the row itself, with no marker to walk there.
  const play = (seed, every, notice, fooled, never, mouse, react = 250) => {
    const dice = t.seeded(seed), r = R.newRun(dice, []);
    let since = 0, seen = "", blind = 0, steady = 0;
    while (r.state === "play" && r.time < 3600) {
      R.step(r, 0.03, dice);
      since += 30;
      if (never) continue;
      // What it is after, and where: if that changed, it needs a moment.
      // (Walking the marker in a copy of the run shows which row that is.)
      const copy = { state: r.state, lockFor: 0, cursor: r.cursor, rows: r.rows };
      let guard = 0;
      while (R.pilot(copy, notice, fooled) !== "pick" && R.pilot(copy, notice, fooled) !== null && guard++ < 20) R.moveCursor(copy, 1);
      const want = R.pilot(copy, notice, fooled) === "pick" ? r.rows[copy.cursor].name + "@" + copy.cursor : "";
      if (want !== seen) { seen = want; blind = react; steady = 0; }
      if (blind > 0) { blind -= 30; continue; }
      steady += 30;
      // The mouse has to travel to the row before it can click: if the row
      // hops on the way, it has to set off again.
      if (mouse ? steady >= every : since >= every) {
        const k = R.pilot(r, notice, fooled);
        if (k && mouse) {
          // Where the pilot would walk the marker to is where the mouse clicks.
          while (R.pilot(r, notice, fooled) !== "pick") R.moveCursor(r, R.pilot(r, notice, fooled) === "up" ? -1 : 1);
          R.pick(r, r.cursor, dice); since = 0;
        } else if (k) { since = 0; if (k === "pick") R.pick(r, r.cursor, dice); else R.moveCursor(r, k === "up" ? -1 : 1); }
      }
    }
    return r;
  };
  const batch = (label, every, notice, fooled, never, mouse) => {
    const runs = []; for (let i = 0; i < 40; i++) runs.push(play("pilot " + i, every, notice, fooled, never, mouse));
    const out = {
      ended: runs.every((r) => r.state === "over"),
      time: median(runs.map((r) => r.time)), least: Math.min(...runs.map((r) => r.time)), most: Math.max(...runs.map((r) => r.time)),
      level: median(runs.map((r) => r.level)), score: median(runs.map((r) => r.score)), caught: median(runs.map((r) => r.caught)),
      wrong: median(runs.map((r) => r.wrong)),
    };
    console.log("     " + label + ": lasts " + out.time.toFixed(0) + "s (from " + out.least.toFixed(0) + " to " + out.most.toFixed(0) + "), level " + out.level + ", " + out.caught + " caught, " + out.wrong + " wrong, score " + out.score);
    return out;
  };
  const nobody = batch("nobody playing", 150, 40, false, true);
  t.check("with nobody playing, a run is over in under a minute", nobody.ended && nobody.most < 60 && nobody.score === 0);
  const careful = batch("a careful player (a key every 150 ms)", 150, 40, false);
  t.check("a careful player lasts a few minutes, and every run ends", careful.ended && careful.time >= 90 && careful.time <= 600 && careful.least >= 40, careful.time.toFixed(0) + "s");
  t.check("a careful player gets past the first few levels", careful.level >= 5 && careful.score > 1000, "level " + careful.level);
  const quick = batch("a quick player (a key every 90 ms)", 90, 35, false);
  const slow = batch("a slow player (a key every 300 ms)", 300, 50, false);
  t.check("a quicker player lasts longer and scores more", quick.time > careful.time && careful.time > slow.time && quick.score > careful.score && careful.score > slow.score);
  t.check("even a slow player catches a good few", slow.caught >= 6 && slow.time >= 40, slow.caught + " caught in " + slow.time.toFixed(0) + "s");
  const mouse = batch("a mouse player (400 ms to reach a row)", 400, 40, false, false, true);
  t.check("with the mouse it is easier, but every run still ends", mouse.ended && mouse.time > careful.time && mouse.most < 3600, mouse.time.toFixed(0) + "s");
  const careless = batch("a careless player (falls for decoys)", 150, 40, true);
  t.check("falling for decoys costs points and time", careless.wrong > 0 && careless.score < careful.score && careless.time <= careful.time);

  // ----------------------------------------------------------- the screen
  t.section("Process Patrol: the screen");
  t.wipe();
  desktop.setFacts({ files: [], procs: [] });
  let g = t.open(G);
  t.check("it is 15 rows of 50", G.rows === 15 && g.rows().length === 15 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name, the score and the best", g.row(0).indexOf("PROCESS PATROL") === 0 && /score 0 {3}best 0$/.test(g.row(0)));
  t.check("before a run it says what to do and offers a start", g.peek().view.mode === "idle" && g.find("catch each runaway") !== null && g.find("[start]") !== null);
  t.check("the table has a heading and ten rows with a meter each", g.find("PROGRAM") !== null && g.find("%CPU") !== null && [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].every((r) => /^ {2}\S.{17} +\d+\.\d {2}[━┄]{22}$/.test(g.row(r))), g.row(3));
  g.go(900);
  t.check("nothing moves before the run starts", g.peek().run.time === 0);

  t.section("Process Patrol: keys and the mouse");
  g.tap("space");
  t.check("Space starts the run", g.peek().view.mode === "play" && g.peek().run.cursor === 0 && g.row(3)[0] === ">");
  g.tap("down"); g.tap("s");
  t.check("down and S move the marker down", g.peek().run.cursor === 2 && g.row(5)[0] === ">" && g.row(3)[0] === " ");
  g.tap("up"); g.tap("w"); g.tap("up");
  t.check("up and W move it up, and round the end", g.peek().run.cursor === 9 && g.row(12)[0] === ">");
  G.key("down"); G.key("down"); G.key("down"); G.keyUp("down");
  t.check("a held arrow keeps moving the marker", g.peek().run.cursor === 2);
  g.peek().run.nextIn = 999;
  runAway(g.peek().run, 2, 55.5);
  g.go(30);
  t.check("a hot row shows its number and has a colour as well", /55\.\d|56\.\d/.test(g.row(5)) && typeof g.look(30, 5) === "string" && typeof g.look(22, 5) === "string", g.row(5));
  const at = where(g.peek().run, "runaway");
  g.peek().run.cursor = at;
  G.key("space"); G.key("space"); G.key("space");
  t.check("Space catches the marked runaway, and holding it does not pick again", g.peek().run.caught === 1 && g.peek().run.wrong === 0 && g.peek().run.score > 0 && /^caught .+ at \d+%: \+\d+/.test(g.row(13)), g.row(13));
  G.keyUp("space");
  const scoreWas = g.peek().run.score;
  g.click(20, 3 + 7);
  t.check("a click on a calm row is a wrong pick", g.peek().run.wrong === 1 && g.peek().run.score === scoreWas - 10 && g.peek().run.cursor === 7 && g.row(10)[0] === "x" && /was fine: -10, wait 1s/.test(g.row(13)), g.row(13));
  runAway(g.peek().run, 4, 20);
  g.click(40, 3 + 4);
  t.check("a click while locked out does nothing", g.peek().run.caught === 1 && g.peek().run.wrong === 1);
  g.go(1100);
  g.click(40, 3 + where(g.peek().run, "runaway"));
  t.check("a click on the runaway's row catches it", g.peek().run.caught === 2 && where(g.peek().run, "runaway") < 0);
  g.tap("enter");
  t.check("Enter picks too", g.peek().run.wrong === 2);
  g.tap("x"); g.tap("7"); g.tap("left"); g.tap("right");
  t.check("other keys do nothing", g.peek().run.wrong === 2 && g.peek().run.caught === 2 && g.peek().view.mode === "play");

  t.section("Process Patrol: the longest values");
  run = g.peek().run;
  run.lockFor = 0; run.score = 99999 - 80; run.caught = 5 * 998 - 1; run.level = R.levelAt(run.caught);
  run.rows[0].name = "WWWWWWWWWWWWWWWWWW"; run.pool[0] = run.rows[0].name;
  runAway(run, 0, 30);
  g.click(5, 3);
  t.check("the longest catch message fits its row", g.row(13).trimEnd() === "caught WWWWWWWWWWWWWWWWWW at 30%: +80. level 999", g.row(13));
  t.check("a score of 99999 and level 999 fit", /^PROCESS PATROL +score 99999 {3}best 0$/.test(g.row(0)) && /^escaped \.\.\. {3}caught 4990 +level 999$/.test(g.row(1)), g.row(0) + "/" + g.row(1));
  g.click(5, 3);
  t.check("the longest wrong-pick message fits its row", g.row(13).trimEnd() === "WWWWWWWWWWWWWWWWWW was fine: -10, wait 1s", g.row(13));
  run.rows[0].cpu = 100;
  G.key("x");                          // any key draws the picture again
  t.check("a full row fits: the marker, the longest name, 100.0 and a full meter", g.row(3) === "x WWWWWWWWWWWWWWWWWW 100.0  " + "━".repeat(22), g.row(3));
  G.stop();

  t.section("Process Patrol: real names");
  t.wipe();
  desktop.setFacts({ files: [], procs: [{ name: "WindowServer", cpu: 31.2 }, { name: "Google Chrome Helper (Renderer)", cpu: 22 }, { name: "kernel_task", cpu: 12 }, { name: "mds_stores", cpu: 9 },
    { name: "Finder", cpu: 4 }, { name: "Terminal", cpu: 3 }, { name: "coreaudiod", cpu: 2 }] });
  g = t.open(G);
  g.tap("space");
  const shown = names(g.peek().run);
  t.check("the Mac's own programs are in the table, cut to fit", ["WindowServer", "Google Chrome Help", "kernel_task", "mds_stores", "Finder", "Terminal", "coreaudiod"].every((n) => shown.indexOf(n) >= 0) && g.find("Google Chrome Help ") !== null, shown.join());
  t.check("the rest are made-up names", shown.filter((n) => R.MADE_UP.indexOf(n) >= 0).length === 3);
  G.stop();
  desktop.setFacts({ files: [] });
  t.wipe();
  g = t.open(G);
  t.check("with no list of programs at all it still opens", names(g.peek().run).every((n) => R.MADE_UP.indexOf(n) >= 0));
  G.stop();

  // ------------------------------------------------------ pausing and saves
  t.section("Process Patrol: pausing");
  t.wipe();
  desktop.setFacts({ files: [], procs: [] });
  g = t.open(G);
  g.tap("space");
  g.go(4000);
  t.check("a run under way has a runaway climbing", where(g.peek().run, "runaway") >= 0 && g.peek().run.time > 3.9);
  G.pause();
  const paused = JSON.stringify(g.peek().run);
  t.check("pausing stops the run and says so", g.peek().view.mode === "wait" && g.peek().timer === null && g.find("stopped. press Space to carry on") !== null && g.find("[carry on]") !== null);
  t.check("pausing saves the run", JSON.stringify(R.tidyRun(JSON.parse(t.store[RUN]))) === paused);
  t.clock.now += 5 * 60 * 1000;      // five minutes away
  G.resume();
  g.go(3000);
  t.check("nothing moved while it was paused, or before Space is pressed", JSON.stringify(g.peek().run) === paused && g.peek().view.mode === "wait" && g.peek().timer !== null);
  t.clock.now += 3 * 60 * 60 * 1000; // a long pause: three hours
  g.tap("space");
  const timeWas = g.peek().run.time;
  g.go(30);
  t.check("after a long pause it carries on with one small step", g.peek().view.mode === "play" && g.peek().run.time - timeWas > 0 && g.peek().run.time - timeWas <= 0.031 && g.peek().run.escapes === 0);
  t.clock.now += 5000;
  g.peek().tick();
  t.check("a stall is never more than a tenth of a second of play", g.peek().run.time - timeWas <= 0.131);

  t.section("Process Patrol: pause, close, reopen");
  g.go(600);
  G.pause();
  const left = JSON.stringify(g.peek().run);
  t.clock.now += 2 * 60 * 1000;
  G.stop();
  t.check("stop leaves nothing running", g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0);
  g.peek().tick(); G.key("space"); G.keyUp("space"); G.pause(); G.resume();
  t.check("a stopped game ignores ticks and keys", g.peek().timer === null && g.peek().screen === null);
  t.clock.now += 60 * 60 * 1000;
  g = t.open(G);
  t.check("the run comes back exactly as it was left", JSON.stringify(g.peek().run) === left && g.peek().view.mode === "wait" && g.find("[carry on]") !== null);
  g.go(2000);
  t.check("it waits for Space", JSON.stringify(g.peek().run) === left);
  g.click(1, 14);
  t.check("a click on [carry on] carries on", g.peek().view.mode === "play");
  G.stop();
  g = t.open(G);
  t.check("closing in mid-run (no pause) keeps the run too", g.peek().view.mode === "wait" && g.peek().run.time > 4);

  t.section("Process Patrol: the end of a run and the best score");
  g.tap("space");
  run = g.peek().run;
  run.score = 345; run.escapes = 2; run.nextIn = 999;
  run.rows.forEach((q) => { if (q.kind === "runaway") R.calm(q, t.seeded("x")); });
  runAway(run, 0, 99.9);
  g.go(90);
  t.check("the third escape ends the run", g.peek().view.mode === "over" && g.peek().run.state === "over" && g.find("three got away. caught") !== null && g.find("a new best") !== null && g.find("[again]") !== null, g.row(13));
  t.check("the best score is saved and the run is cleared", JSON.parse(t.store[BEST]) === 345 && JSON.parse(t.store[RUN]) === null && / best 345$/.test(g.row(0)));
  g.tap("space");
  t.check("a key still held does not start again at once", g.peek().view.mode === "over");
  g.go(600);
  g.tap("space");
  t.check("after a moment, Space starts a new run", g.peek().view.mode === "play" && g.peek().run.score === 0 && g.peek().run.escapes === 0);
  G.stop();
  g = t.open(G);
  t.check("the best score comes back", g.peek().best === 345 && / best 345$/.test(g.row(0)));
  G.stop();

  t.section("Process Patrol: damaged saves");
  const good = JSON.parse(left);
  t.check("a good save is accepted as it is", JSON.stringify(R.tidyRun(good)) === left);
  const broken = (change) => { const s = JSON.parse(left); change(s); return R.tidyRun(s); };
  const bad = [
    R.tidyRun(null), R.tidyRun(7), R.tidyRun("run"), R.tidyRun([]), R.tidyRun({}), R.tidyRun({ state: "play" }),
    broken((s) => { s.state = "over"; }), broken((s) => { s.score = -1; }), broken((s) => { s.score = 1.5; }), broken((s) => { s.escapes = 3; }),
    broken((s) => { s.rows.pop(); }), broken((s) => { s.rows[2] = null; }), broken((s) => { s.rows[2].cpu = "hot"; }), broken((s) => { s.rows[2].cpu = 250; }),
    broken((s) => { s.rows[2].kind = "ghost"; }), broken((s) => { s.rows[2].name = s.rows[3].name; }), broken((s) => { s.rows[2].name = "not in the pool"; }),
    broken((s) => { s.pool = "names"; }), broken((s) => { s.pool[0] = "a name that is much too long to fit"; }), broken((s) => { s.pool[1] = s.pool[0]; }), broken((s) => { s.pool.length = 10; }),
    broken((s) => { s.rows.forEach((q) => { q.kind = "runaway"; q.rate = 10; }); }), broken((s) => { s.rows[0].kind = "runaway"; s.rows[0].rate = 1e9; }),
    broken((s) => { s.rows[0].kind = "decoy"; s.rows[0].span = 0; }),
  ];
  t.check("a damaged run is turned away", bad.every((r) => r === null), bad.map((r) => (r === null ? "." : "X")).join(""));
  const mended = broken((s) => { s.cursor = 99; s.lockFor = -4; s.time = "long"; s.wrong = null; s.nextIn = 1e9; s.level = 500; delete s.shuffleIn; });
  t.check("small faults are mended", mended !== null && mended.cursor === 0 && mended.lockFor === 0 && mended.time === 0 && mended.wrong === 0 && mended.nextIn === 2 && mended.level === R.levelAt(mended.caught) && mended.shuffleIn === 1);
  let fine = true;
  ["{not json", "null", "\"text\"", "[1,2,3]", "{\"state\":\"play\",\"rows\":7}", "12"].forEach((text) => {
    t.wipe();
    t.store[RUN] = text; t.store[BEST] = text;
    const h = t.open(G);
    if (h.peek().view.mode !== "idle" || h.peek().run.rows.length !== 10 || !(h.peek().best >= 0) || h.rows().some((r) => r.length !== 50)) fine = false;
    h.tap("space"); h.go(300);
    if (h.peek().view.mode !== "play") fine = false;
    G.stop();
  });
  t.check("a damaged save does no harm: the game opens and plays", fine);
  t.wipe();
  t.store[BEST] = "-50";
  g = t.open(G);
  const low = g.peek().best;
  G.stop();
  t.store[BEST] = "\"lots\"";
  g = t.open(G);
  t.check("a best score that makes no sense counts as nothing", low === 0 && g.peek().best === 0);
  G.stop();
};
