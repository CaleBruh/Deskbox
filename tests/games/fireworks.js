// The checks for Fireworks.
//
// Run them with:
//   node --experimental-vm-modules --no-warnings tests/game.js fireworks
module.exports = async function (t) {
  const { fireworks: G } = await t.load("arcade/games/fireworks.js");
  const { dayStamp } = await t.load("arcade/random.js");
  const R = G.rules;
  const SAVE = "fireworksCount_v1";
  const ms = () => Number(process.hrtime.bigint()) / 1e6;
  const DT = 1 / 30;

  // Timers that can be counted: the pretend browser's own never say
  // whether one is still running.
  const live = new Map();
  let nextTimer = 1;
  t.sandbox.setInterval = (fn, every) => { const id = nextTimer++; live.set(id, { fn, every }); return id; };
  t.sandbox.clearInterval = (id) => { live.delete(id); };

  // Start the pretend clock at nine in the morning, so that the hours these
  // checks let pass never run over midnight by accident.
  {
    const d = new Date(t.clock.now);
    d.setHours(9, 0, 0, 0);
    t.clock.now = d.getTime();
  }
  const today = () => dayStamp(new Date(t.clock.now));

  // Step a sky until its first rocket bursts. Gives what the step said.
  const untilBurst = (S, rng, most = 200) => { for (let i = 0; i < most; i++) { const ev = R.step(S, DT, rng); if (ev.length) return ev[0]; } return null; };
  // Step a sky until it is empty. Gives how many seconds that took, or -1.
  const untilEmpty = (S, rng, most = 30) => { let time = 0; while (R.busy(S) && time < most) { R.step(S, DT, rng); time += DT; } return R.busy(S) ? -1 : time; };
  const plots = (S) => { const out = []; R.picture(S, (col, row, ch, look) => out.push({ col, row, ch, look })); return out; };

  // ------------------------------------------------------------- the rules
  t.section("Fireworks: the skyline");
  t.check("the sky is 50 by 22", R.WIDE === 50 && R.HIGH === 22 && R.SKYLINE.length === 22 && R.SKYLINE.every((r) => Array.from(r).length === 50));
  t.check("the skyline is only blocks, and the top 18 rows are open sky", R.SKYLINE.every((r) => /^[█▄ ]*$/.test(r)) && R.SKYLINE.slice(0, 18).every((r) => r.trim() === "") && R.SKYLINE[18].trim() !== "");
  t.check("there is ground under every column", !R.SKYLINE[21].includes(" ") && R.ROOFS.length === 50 && /^[1-8]+$/.test(R.ROOFS));
  {
    let floating = 0;
    for (let y = 0; y < 21; y++) for (let x = 0; x < 50; x++) if (R.SKYLINE[y][x] !== " " && R.SKYLINE[y + 1][x] !== "█") floating++;
    t.check("every roof stands on something", floating === 0);
    t.check("isRoof knows the skyline", R.isRoof(0, 21) && !R.isRoof(0, 0) && !R.isRoof(-1, 21) && !R.isRoof(50, 21) && !R.isRoof(0, 22) && R.isRoof(19, 18));
  }

  t.section("Fireworks: rockets");
  {
    const rng = t.seeded("rockets");
    let S = R.newSky();
    t.check("a new sky is empty", !R.busy(S) && plots(S).length === 0);
    const r = R.launch(S, 30, 6, 1, rng);
    t.check("a rocket starts on the ground under the point", r.x === 30 && r.y === 21 && r.to === 6 && r.kind === 1 && R.busy(S));
    t.check("its two colours are never the same", (() => { const sky = R.newSky(); for (let i = 0; i < 300; i++) { sky.rockets.length = 0; const k = R.launch(sky, 5, 5, 5, rng); if (k.colour === k.other || k.colour < 0 || k.colour >= R.COLOURS.length || k.other < 0 || k.other >= R.COLOURS.length) return false; } return true; })());
    // It climbs straight up, never comes back down, and never passes its row.
    let last = r.y, wrong = 0, time = 0, ev = [];
    while (!ev.length && time < 5) { ev = R.step(S, DT, rng); time += DT; if (S.rockets.length) { if (r.y > last + 1e-9 || r.y < r.to - 1e-9 || r.x !== 30) wrong++; last = r.y; } }
    t.check("it climbs straight up and never passes its row", wrong === 0 && last - 6 < 0.5, wrong + " " + last);
    t.check("it bursts at the height asked for", ev.length === 1 && ev[0].burst[0] === 30 && ev[0].burst[1] === 6 && S.rockets.length === 0);
    t.check("the sparks all start at that very point", S.sparks.length === ev[0].made && S.sparks.length === 32 && S.sparks.every((p) => p.x === 30 && p.y === 6 && p.age === 0));
    t.check("the climb takes about a second (" + time.toFixed(2) + " s)", time > 0.5 && time < 1.3);

    // Every row and many columns.
    let missed = 0, tried = 0;
    for (let row = 0; row <= R.LOWEST_BURST; row++) for (const col of [0, 7, 25, 49]) {
      S = R.newSky();
      R.launch(S, col, row, 1 + (tried % 5), rng);
      const e = untilBurst(S, rng);
      tried++;
      if (!e || e.burst[0] !== col || e.burst[1] !== row || !S.sparks.every((p) => p.x === col && p.y === row)) missed++;
    }
    t.check("every height from the top row down to row " + R.LOWEST_BURST + " is hit exactly (" + tried + " rockets)", missed === 0, String(missed));
    S = R.newSky();
    const low = R.launch(S, 20, 21, 1, rng), off = R.launch(S, -9, -9, 1, rng), far = R.launch(S, 99, 5.4, 1, rng);
    t.check("a point on the town bursts just above it instead", low.to === R.LOWEST_BURST && R.LOWEST_BURST === 16);
    t.check("a point outside the sky is brought inside", off.x === 0 && off.to === 0 && far.x === 49 && far.to === 5);
    S = R.newSky();
    let took = 0;
    for (let i = 0; i < 40; i++) if (R.launch(S, i, 5, 1, rng)) took++;
    t.check("no more than " + R.MOST_ROCKETS + " rockets at once", took === R.MOST_ROCKETS && S.rockets.length === R.MOST_ROCKETS);
    S = R.newSky();
    const waiting = R.launch(S, 10, 5, 1, rng, 0.5);
    for (let i = 0; i < 12; i++) R.step(S, DT, rng);
    const stood = waiting.y === 21 && waiting.t === 0 && plots(S).length === 0;
    for (let i = 0; i < 6; i++) R.step(S, DT, rng);
    t.check("a rocket told to wait stands unseen on the ground, then goes", stood && waiting.t > 0 && waiting.y < 21);

    // What a rocket looks like on its way up.
    S = R.newSky();
    R.launch(S, 25, 2, 1, rng);
    for (let i = 0; i < 8; i++) R.step(S, DT, rng);
    const seen = plots(S), head = seen.find((p) => p.ch === "|");
    const tail = seen.filter((p) => p.ch !== "|");
    t.check("a rocket is a bright | with a dim trail below it", !!head && head.look === R.ROCKET_LOOK && tail.length >= 2 && tail.every((p) => p.col === 25 && p.row > head.row && p.row <= head.row + 3 && p.look === R.TRAIL_LOOK && (p.ch === ":" || p.ch === ".")), JSON.stringify(seen));
  }

  t.section("Fireworks: the five kinds of burst");
  const burstOf = (kind, seed, x = 25, y = 9) => { const rng = t.seeded(seed), S = R.newSky(); const made = R.burst(S, x, y, kind, 2, 4, rng); return { S, rng, made }; };
  const run = (b, seconds) => { for (let time = 0; time < seconds - 1e-9; time += DT) R.step(b.S, DT, b.rng); };
  const spread = (S) => {
    const xs = S.sparks.map((p) => p.x), ys = S.sparks.map((p) => p.y);
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), cx: xs.reduce((a, b) => a + b, 0) / xs.length, cy: ys.reduce((a, b) => a + b, 0) / ys.length };
  };
  {
    t.check("there are five kinds", R.KINDS.join() === "ring,ball,willow,crackle,twin");
    const counts = [1, 2, 3, 4, 5].map((k) => burstOf(k, "count" + k).made);
    t.check("each kind makes its own number of sparks: " + counts.join(", "), counts.join() === "32,48,22,14,44");

    // Ring.
    const ring = burstOf(1, "ring");
    run(ring, 0.5);
    const rs = spread(ring.S);
    t.check("a ring is twice as many columns wide as it is rows tall, so it looks round (" + rs.w.toFixed(1) + " by " + rs.h.toFixed(1) + ")", rs.w / rs.h > 1.9 && rs.w / rs.h < 2.1 && rs.h > 6);
    const radii = ring.S.sparks.map((p) => Math.hypot((p.x - rs.cx) / 2, p.y - rs.cy));
    t.check("every spark of a ring is the same distance from the middle", Math.max(...radii) - Math.min(...radii) < 0.05, (Math.max(...radii) - Math.min(...radii)).toFixed(3));
    t.check("a ring is one colour", new Set(ring.S.sparks.map((p) => p.colour)).size === 1 && ring.S.sparks[0].colour === 2);

    // Ball.
    const ball = burstOf(2, "ball");
    run(ball, 0.5);
    const bs = spread(ball.S);
    const inner = ball.S.sparks.filter((p) => Math.hypot((p.x - bs.cx) / 2, p.y - bs.cy) < rs.h / 4).length;
    t.check("a ball is filled: sparks near the middle as well as at the edge (" + inner + " of 48 in the inner half)", inner >= 6 && inner <= 30 && bs.w / bs.h > 1.5 && bs.w / bs.h < 2.6);

    // Willow.
    const willow = burstOf(3, "willow"), plain = burstOf(1, "ring");
    run(willow, 0.9); run(plain, 0.9);     // while every spark of both is still alight
    const ws = spread(willow.S), ps = spread(plain.S);
    t.check("a willow droops: it falls further than a ring in the same time (" + (ws.cy - 9).toFixed(1) + " rows against " + (ps.cy - 9).toFixed(1) + ")", ws.cy - 9 > 1.8 * (ps.cy - 9) && ws.cy - 9 > 1.5 && willow.S.sparks.length === 22 && plain.S.sparks.length === 32);
    t.check("a willow spark leaves a short trail", willow.S.sparks.every((p) => Array.isArray(p.trail) && p.trail.length >= 2 && p.trail.length <= 4) && plain.S.sparks.every((p) => p.trail === null));
    run(plain, 0.5);
    t.check("a willow outlasts a ring", plain.S.sparks.length === 0 && willow.S.sparks.length === 22);
    const drawn = plots(willow.S);
    t.check("the trails are drawn dim", drawn.length > 30 && drawn.filter((p) => p.look === R.SHADES[2][2]).length > 20);

    // Crackle.
    const crackle = burstOf(4, "crackle");
    let most = 14, small = 0, again = 0, time = 0;
    const firsts = new Set(crackle.S.sparks);
    while (crackle.S.sparks.length && time < 6) {
      R.step(crackle.S, DT, crackle.rng); time += DT;
      most = Math.max(most, crackle.S.sparks.length);
      crackle.S.sparks.forEach((p) => { if (!firsts.has(p)) { small++; if (p.again) again++; } });
    }
    t.check("a crackle bursts again: each spark goes out in a spray of small ones (up to " + most + " sparks at once)", most > 30 && most <= 70 && small > 0);
    t.check("the small sparks do not burst a third time, and it ends (" + time.toFixed(2) + " s)", again === 0 && crackle.S.sparks.length === 0 && time < 1.6);

    // Twin.
    const twin = burstOf(5, "twin");
    run(twin, 0.5);
    const outer = twin.S.sparks.filter((p) => p.colour === 2), middle = twin.S.sparks.filter((p) => p.colour === 4);
    const ts = spread(twin.S);
    const far = (list) => list.map((p) => Math.hypot((p.x - ts.cx) / 2, p.y - ts.cy));
    t.check("a twin has two colours: a ring of one around a ball of the other", outer.length === 26 && middle.length === 18 && Math.min(...far(outer)) > Math.max(...far(middle)));
    t.check("the two parts have different characters as well as colours", new Set(outer.map((p) => p.chars)).size === 1 && new Set(middle.map((p) => p.chars)).size === 1 && outer[0].chars !== middle[0].chars);

    t.check("0 means any kind, and all five turn up", (() => { const rng = t.seeded("any"), seen = new Set(); for (let i = 0; i < 200; i++) seen.add(R.chooseKind(0, rng)); return seen.size === 5 && [1, 2, 3, 4, 5].every((k) => seen.has(k)); })());
    t.check("1 to 5 give that kind", [1, 2, 3, 4, 5].every((k) => R.chooseKind(k, t.seeded("x")) === k) && [6, -1, NaN].every((k) => { const got = R.chooseKind(k, t.seeded("x")); return got >= 1 && got <= 5; }));
  }

  t.section("Fireworks: sparks fall, fade and go out");
  {
    const lasted = [1, 2, 3, 4, 5].map((k) => { const b = burstOf(k, "out" + k); return untilEmpty(b.S, b.rng); });
    t.check("every spark goes out in a bounded time: " + lasted.map((s) => s.toFixed(2)).join(", ") + " s for the five kinds", lasted.every((s) => s > 0.5 && s <= R.LONGEST));
    // Each spark alone: followed from its first moment to its last.
    const rng = t.seeded("each spark"), S = R.newSky();
    const born = new Map();
    let late = 0, time = 0, longLife = 0, seenCount = 0;
    for (let i = 0; i < 400; i++) {
      if (i < 200 && i % 5 === 0) R.launch(S, rng.int(50), rng.int(17), 1 + rng.int(5), rng);
      R.step(S, DT, rng); time += DT;
      S.sparks.forEach((p) => { if (!born.has(p)) { born.set(p, time); seenCount++; if (!(p.life > 0 && p.life <= R.LONGEST)) longLife++; } else if (time - born.get(p) > R.LONGEST + DT) late++; });
    }
    t.check("no spark out of " + seenCount + " lived past " + R.LONGEST + " seconds", late === 0 && longLife === 0 && seenCount > 1000);
    t.check("and when the rockets stop the sky empties", S.sparks.length === 0 && S.rockets.length === 0);

    const ring = burstOf(1, "fade");
    const looks = [], chars = [];
    for (let i = 0; i < 40 && ring.S.sparks.length; i++) {
      const p = plots(ring.S)[0];
      if (p && (!looks.length || looks[looks.length - 1] !== p.look)) { looks.push(p.look); chars.push(p.ch); }
      R.step(ring.S, DT, ring.rng);
    }
    t.check("a spark fades from bright to dim in three shades: " + chars.join(" "), looks.length === 3 && looks.join() === R.SHADES[2].join() && chars.join("") === "Oo.");
    const alpha = (look) => Number(look.slice(look.lastIndexOf(",") + 1, -1));
    t.check("each colour's shades get fainter", R.SHADES.length === 7 && R.SHADES.every((s) => s.length === 3 && alpha(s[0]) === 1 && alpha(s[0]) > alpha(s[1]) && alpha(s[1]) > alpha(s[2]) && alpha(s[2]) > 0.2));

    const fall = burstOf(2, "fall");
    const startY = 9;
    run(fall, 0.3);
    const up = spread(fall.S).cy;
    run(fall, 0.6);
    t.check("sparks fall: the burst as a whole sinks", spread(fall.S).cy > up && up > startY);
    const slow = burstOf(1, "slow");
    run(slow, 0.2);
    const w1 = spread(slow.S).w;
    run(slow, 0.2);
    const w2 = spread(slow.S).w;
    run(slow, 0.2);
    const w3 = spread(slow.S).w;
    t.check("sparks slow down as they fly out", w2 - w1 > w3 - w2 && w3 > w2);
    const ground = burstOf(3, "ground", 25, 20);
    let below = 0;
    for (let i = 0; i < 90; i++) { R.step(ground.S, DT, ground.rng); ground.S.sparks.forEach((p) => { if (p.y >= R.HIGH) below++; }); }
    t.check("a spark that reaches the ground goes out", below === 0 && ground.S.sparks.length < 22);
    const still = burstOf(1, "still");
    const was = JSON.stringify(still.S);
    R.step(still.S, 0, still.rng);
    t.check("no time, no change", JSON.stringify(still.S) === was);
  }

  t.section("Fireworks: nothing outside the box, and never too many");
  {
    // Rockets at every edge and corner, every kind, as fast as they can go.
    const rng = t.seeded("edges"), S = R.newSky();
    const spots = [[0, 0], [49, 0], [0, 16], [49, 16], [25, 0], [0, 8], [49, 8], [25, 16], [24, 9]];
    let outside = 0, onRoof = 0, drawn = 0, most = 0, mostRockets = 0, odd = 0, time = 0, steps = 0, took = 0;
    for (let i = 0; i < 900; i++) {
      if (i < 700) { const at = spots[i % spots.length]; R.launch(S, at[0], at[1], 1 + (i % 5), rng); R.launch(S, rng.int(50), rng.int(17), 1 + rng.int(5), rng); }
      const began = ms();
      R.step(S, DT, rng);
      R.picture(S, (col, row, ch, look) => {
        drawn++;
        if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || col >= 50 || row < 0 || row >= 22) outside++;
        else if (R.isRoof(col, row)) onRoof++;
        if (typeof ch !== "string" || ch.length !== 1 || typeof look !== "string") odd++;
      });
      took += ms() - began; steps++;
      most = Math.max(most, S.sparks.length); mostRockets = Math.max(mostRockets, S.rockets.length);
      S.sparks.forEach((p) => { if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) odd++; });
      time += DT;
    }
    t.check("nothing is drawn outside the box (" + drawn + " cells drawn)", outside === 0 && drawn > 50000, String(outside));
    t.check("nothing is drawn in front of the town", onRoof === 0, String(onRoof));
    t.check("everything drawn is one character with a colour", odd === 0, String(odd));
    t.check("never more than " + R.MOST_SPARKS + " sparks, even with rockets every step (most " + most + ")", most === R.MOST_SPARKS && mostRockets <= R.MOST_ROCKETS);
    t.check("with the sky full, one step and its picture take " + (took / steps).toFixed(3) + " ms on average (limit 2)", took / steps < 2);
    t.check("and it all goes out afterwards", !R.busy(S));

    const full = R.newSky();
    while (full.sparks.length < R.MOST_SPARKS - 10) R.burst(full, 25, 9, 2, 0, 1, rng);
    const before = full.sparks.length;
    const few = R.burst(full, 10, 5, 1, 3, 4, rng);
    t.check("a burst with little room is made of fewer sparks, still all the way round", few === R.MOST_SPARKS - before && few < 32 && (() => {
      const mine = full.sparks.slice(-few), angles = mine.map((p) => Math.atan2(p.vy, p.vx / 2)).sort((a, b) => a - b);
      let gap = 0;
      for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i] - angles[i - 1]);
      return gap < (2 * Math.PI / few) * 1.01;
    })());
    t.check("a burst with no room makes none", R.burst(full, 10, 5, 2, 3, 4, rng) === 0 && R.burst(full, 10, 5, 5, 3, 4, rng) === 0 && R.crackle(full, full.sparks[0], rng) === 0 && full.sparks.length === R.MOST_SPARKS);
  }

  t.section("Fireworks: the show, the finale and the count");
  {
    const plan = R.finalePlan(t.seeded("finale"));
    const cols = plan.map((p) => p.col).sort((a, b) => a - b);
    t.check("a finale is " + R.FINALE + " rockets spread across the sky", plan.length === 14 && new Set(cols).size === 14 && cols[0] <= 5 && cols[13] >= 44 && plan.every((p) => p.col >= 0 && p.col < 50 && p.row >= 0 && p.row <= R.LOWEST_BURST));
    t.check("set off one after another inside two seconds", plan.every((p, i) => p.wait >= 0 && p.wait < 2 && (i === 0 || p.wait > plan[i - 1].wait - 0.08)) && plan[13].wait > 1);
    const rng = t.seeded("spots");
    t.check("the show aims at the open sky", (() => { for (let i = 0; i < 300; i++) { const s = R.showSpot(rng); if (s.col < 0 || s.col >= 50 || s.row < 0 || s.row > R.LOWEST_BURST) return false; } return true; })());
    t.check("the rhythm has beats with rockets and beats without", R.RHYTHM.includes(0) && R.RHYTHM.some((n) => n > 0) && R.RHYTHM.every((n) => Number.isInteger(n) && n >= 0 && n <= 3));

    t.check("a saved count from today comes back", JSON.stringify(R.tidyCount({ day: "2027-01-15", count: 12, kind: 3 }, "2027-01-15")) === JSON.stringify({ day: "2027-01-15", count: 12, kind: 3 }));
    t.check("a count from another day starts again at 0, and the kind is kept", JSON.stringify(R.tidyCount({ day: "2027-01-14", count: 12, kind: 3 }, "2027-01-15")) === JSON.stringify({ day: "2027-01-15", count: 0, kind: 3 }));
    t.check("nonsense counts as nothing", [null, 5, "x", [], {}, { day: "2027-01-15", count: -4 }, { day: "2027-01-15", count: "9" }, { day: "2027-01-15", count: 2.5 }, { day: 7, count: 3 }, { day: "2027-01-15", count: NaN, kind: 99 }, { day: "2027-01-15", kind: -1 }]
      .every((bad) => JSON.stringify(R.tidyCount(bad, "2027-01-15")) === JSON.stringify({ day: "2027-01-15", count: 0, kind: 0 })));
    t.check("a count that is too big is cut to 99999", R.tidyCount({ day: "d", count: 1e12 }, "d").count === 99999);
  }

  // ------------------------------------------------------------ the screen
  t.section("Fireworks: the screen");
  t.wipe();
  let g = t.open(G);
  const S = () => g.peek().S;
  const view = () => g.peek().view;
  const fits = () => g.rows().length === G.rows && g.rows().every((r) => Array.from(r).length === 50);
  const skyText = () => g.rows().slice(1, 23);
  // Only the town is left in the sky (and the keyboard's marker, if it is showing).
  const skyIsEmpty = () => {
    const c = view().cursor;
    return skyText().every((line, r) => line === (c && c.row === r ? R.SKYLINE[r].slice(0, c.col) + "+" + R.SKYLINE[r].slice(c.col + 1) : R.SKYLINE[r]));
  };
  const writes = () => g.root.children[0].children.reduce((sum, line) => sum + line.writes, 0);
  const saved = () => JSON.parse(t.store[SAVE]);
  const fired = () => Number(g.row(0).trim().split(" ").pop());
  // Everything outside the sky: it must only ever change when asked to.
  const frame = () => [g.row(0), g.row(23), g.row(24), g.row(25)].join("\n");
  t.check("it is 26 rows of 50", G.rows === 26 && fits());
  t.check("the id and title are right", G.id === "fireworks" && G.title === "Fireworks");
  t.check("the status line has the name and the count", g.row(0).startsWith("FIREWORKS ") && g.row(0).endsWith(" fired today 0"));
  t.check("the town is drawn dim along the bottom", skyText().slice(19).join("\n") === R.SKYLINE.slice(19).join("\n") && g.look(0, 22) === true && g.look(19, 19) === true);
  t.check("it opens with one rocket going up, which is not counted", S().rockets.length === 1 && view().count === 0 && live.size === 1 && g.peek().timer !== null);
  t.check("every message fits the row", Object.keys(R.SAYS).every((k) => R.SAYS[k].length <= 50));
  t.check("the buttons and the kinds are on the last two rows", g.row(24).startsWith(" show   finale") && g.row(25) === ">any  1 ring  2 ball  3 willow  4 crackle  5 twin ");
  g.go(600);
  t.check("the rocket shows on its way up", skyText().join("").includes("|") && !skyIsEmpty());
  g.go(1500);
  t.check("then it bursts into sparks", S().rockets.length === 0 && (S().sparks.length > 0 || skyIsEmpty()));
  g.go(4000);
  t.check("a few seconds later the sky is empty", !R.busy(S()) && skyIsEmpty());
  t.check("and nothing is running: the timer has stopped", live.size === 0 && g.peek().timer === null);
  {
    const was = writes();
    g.go(5000);
    t.check("an empty sky does no work at all", writes() === was && live.size === 0);
  }

  t.section("Fireworks: the mouse");
  g.click(31, 6);
  t.check("a click sends a rocket up from the ground under it", S().rockets.length === 1 && S().rockets[0].x === 31 && S().rockets[0].y === 21 && S().rockets[0].to === 5);
  t.check("the timer starts again and the rocket is counted and saved", live.size === 1 && view().count === 1 && fired() === 1 && saved().count === 1 && saved().day === today());
  {
    let at = null, ticks = 0, wrongCol = 0;
    while (!S().sparks.length && ticks < 100) { g.go(30); ticks++; if (S().rockets.length && S().rockets[0].x !== 31) wrongCol++; }
    at = S().sparks[0];
    t.check("it bursts at the row that was clicked", !!at && S().sparks.every((p) => p.x === 31 && p.y === 5) && wrongCol === 0 && ticks > 10);
    g.go(120);
    const cells = [];
    skyText().slice(0, 18).forEach((line, r) => Array.from(line).forEach((ch, c) => { if (ch !== " ") cells.push([c, r]); }));
    t.check("the sparks are drawn around that point", cells.length > 5 && cells.every(([c, r]) => Math.abs(c - 31) <= 12 && Math.abs(r - 5) <= 6), JSON.stringify(cells.slice(0, 6)));
    t.check("in a colour of their own", typeof g.look(cells[0][0], 1 + cells[0][1]) === "string" && g.look(cells[0][0], 1 + cells[0][1]).startsWith("rgba("));
  }
  g.go(4000);
  t.check("it all goes out and the timer stops again", skyIsEmpty() && live.size === 0);
  g.click(0, 1); g.click(49, 1);
  t.check("rockets can be sent to the top corners", S().rockets.length === 2 && S().rockets[0].to === 0 && S().rockets[1].x === 49 && view().count === 3);
  {
    const outside = frame();
    let changed = 0, over = 0;
    for (let i = 0; i < 150; i++) { g.go(30); if (frame() !== outside) changed++; if (!fits()) over++; }
    t.check("bursts at the very edge never spill onto the other rows", changed === 0 && over === 0 && skyIsEmpty());
  }
  g.click(20, 22);
  t.check("a click on the town bursts just above the roofs", S().rockets.length === 1 && S().rockets[0].to === R.LOWEST_BURST && S().rockets[0].x === 20);
  g.go(5000);
  {
    const count = view().count;
    g.click(25, 0); g.click(25, 23); g.click(30, 24); g.click(49, 24);
    t.check("a click outside the sky fires nothing", !R.busy(S()) && view().count === count && live.size === 0);
  }
  for (let k = 1; k <= 5; k++) g.click(g.row(25).indexOf(R.KINDS[k - 1]), 25);
  t.check("a click on a kind chooses it", view().kind === 5 && g.row(25).includes(">5 twin") && !g.row(25).startsWith(">") && g.look(44, 25) === false && g.look(2, 25) === true);
  g.click(2, 25);
  t.check("a click on any goes back to any", view().kind === 0 && g.row(25).startsWith(">any") && g.look(2, 25) === false);

  t.section("Fireworks: the keys");
  g.tap("left");
  t.check("the first arrow shows a marker in the sky", view().cursor.col === 25 && view().cursor.row === 7 && g.peek().screen.charAt(25, 8) === "+" && g.row(23).trim() === R.SAYS.keys);
  g.tap("left"); g.tap("left"); g.tap("up");
  t.check("left and up move it", view().cursor.col === 23 && view().cursor.row === 6 && g.peek().screen.charAt(23, 7) === "+");
  g.tap("right"); g.tap("down"); g.tap("down");
  t.check("right and down move it", view().cursor.col === 24 && view().cursor.row === 8);
  {
    const count = view().count;
    g.tap("space");
    t.check("Space fires a rocket to the marker", S().rockets.length === 1 && S().rockets[0].x === 24 && S().rockets[0].to === 8 && view().count === count + 1 && live.size === 1);
    g.tap("enter");
    t.check("Enter does the same", S().rockets.length === 2 && view().count === count + 2);
    let ticks = 0;
    while (!S().sparks.length && ticks < 100) { g.go(30); ticks++; }
    t.check("and it bursts at the marker's height", S().sparks.every((p) => p.x === 24 && p.y === 8));
    g.go(5000);
  }
  for (let i = 0; i < 60; i++) g.tap("left");
  for (let i = 0; i < 30; i++) g.tap("up");
  t.check("the marker stops at the top left corner", view().cursor.col === 0 && view().cursor.row === 0 && g.peek().screen.charAt(0, 1) === "+");
  for (let i = 0; i < 60; i++) g.tap("right");
  for (let i = 0; i < 30; i++) g.tap("down");
  t.check("and just above the town on the right", view().cursor.col === 49 && view().cursor.row === R.LOWEST_BURST && g.peek().screen.charAt(49, 17) === "+" && fits());
  t.check("moving the marker starts no timer", live.size === 0);
  {
    // The digits choose the kind, and the next rocket is of that kind.
    let right = 0;
    for (let k = 1; k <= 5; k++) {
      g.tap(String(k));
      g.tap("space");
      const r = S().rockets[S().rockets.length - 1];
      if (view().kind === k && r.kind === k && g.row(25).includes(">" + k + " " + R.KINDS[k - 1]) && saved().kind === k) right++;
    }
    t.check("1 to 5 choose the kind of burst, and the next rocket is that kind", right === 5);
    g.go(6000);
    g.tap("0");
    const kinds = new Set();
    for (let i = 0; i < 60; i++) { g.tap("space"); kinds.add(S().rockets[S().rockets.length - 1].kind); if (i % 10 === 9) g.go(5000); }
    t.check("0 is any: the rockets then pick for themselves", view().kind === 0 && g.row(25).startsWith(">any") && kinds.size >= 3);
    g.go(6000);
  }
  {
    const count = view().count, kind = view().kind;
    ["6", "9", "a", "z", "q", "x", "r"].forEach((k) => g.tap(k));
    t.check("other keys do nothing", view().count === count && view().kind === kind && !R.busy(S()) && live.size === 0 && !view().show);
  }
  g.click(10, 5);
  t.check("a click hides the keyboard's marker", view().cursor === null && g.row(23).trim() === R.SAYS.hint);
  g.go(6000);

  t.section("Fireworks: the show");
  {
    const count = view().count;
    g.tap("s");
    t.check("S starts the show and says so", view().show && g.row(24).startsWith("[show]") && g.look(1, 24) === false && g.row(23).trim() === R.SAYS.show && live.size === 1);
    g.go(60);
    t.check("the first rocket goes up at once", S().rockets.length >= 1 && view().count === count + 1);
    // Count the rockets beat by beat for two rounds of the rhythm.
    const perBeat = [];
    let last = view().count, sinceBeat = 0, most = 0;
    for (let i = 0; i < 16 * 14; i++) {
      g.go(30); sinceBeat++;
      most = Math.max(most, S().sparks.length);
      if (sinceBeat === 14) { perBeat.push(view().count - last); last = view().count; sinceBeat = 0; }
    }
    const want = R.RHYTHM.reduce((a, b) => a + b, 0) * 2;
    t.check("it fires on its own to the rhythm: " + (view().count - count - 1) + " rockets in two rounds of " + R.RHYTHM.join(" "), Math.abs(view().count - count - 1 - want) <= 2 && perBeat.includes(0) && perBeat.some((n) => n >= 1) && perBeat.every((n) => n <= 3), perBeat.join(" "));
    t.check("the sparks stay under the limit during the show (most " + most + ")", most > 20 && most <= R.MOST_SPARKS);
    g.go(20000);
    t.check("it goes on until stopped, and the count is saved as it goes", view().show && live.size === 1 && view().count > count + 30 && saved().count >= view().count - 6 && fits());
    g.tap("s");
    const stoppedAt = view().count;
    t.check("S again stops it", !view().show && g.row(24).startsWith(" show ") && g.look(1, 24) === true);
    g.go(5000);
    t.check("a few seconds after the last rocket the sky is empty and nothing runs", skyIsEmpty() && !R.busy(S()) && live.size === 0 && view().count === stoppedAt && saved().count === stoppedAt);
    g.click(2, 24);
    t.check("a click on show starts it too", view().show && live.size === 1);
    g.go(900);
    g.click(2, 24);
    t.check("and stops it", !view().show);
    g.go(6000);
  }

  t.section("Fireworks: the finale");
  {
    const count = view().count;
    g.tap("f");
    t.check("F fires " + R.FINALE + " rockets at once and counts them", S().rockets.length === 14 && view().count === count + 14 && live.size === 1 && saved().count === count + 14);
    let most = 0, bursts = 0, lastRockets = 14, outside = frame(), spilled = 0;
    for (let i = 0; i < 120; i++) { g.go(30); most = Math.max(most, S().sparks.length); if (S().rockets.length < lastRockets) bursts += lastRockets - S().rockets.length; lastRockets = S().rockets.length; if (frame() !== outside) spilled++; }
    t.check("all of them burst, a few at a time (most " + most + " sparks at once)", bursts === 14 && most > 100 && most <= R.MOST_SPARKS && spilled === 0);
    g.go(5000);
    t.check("then the sky empties and the timer stops", skyIsEmpty() && live.size === 0);
    g.click(10, 24);
    t.check("a click on finale does the same", S().rockets.length === 14 && view().count === count + 28);
    g.tap("f");
    t.check("a second finale on top only adds what the sky can take", S().rockets.length === R.MOST_ROCKETS && view().count === count + 28 + 10);
    g.tap("f");
    t.check("and a third says the sky is full, and counts nothing", S().rockets.length === R.MOST_ROCKETS && view().count === count + 38 && g.row(23).trim() === R.SAYS.full);
    g.tap("space");
    t.check("so does a single rocket then", view().count === count + 38 && g.row(23).trim() === R.SAYS.full);
    g.go(8000);
    g.tap("up");
    t.check("the message goes with the next key", g.row(23).trim() === R.SAYS.keys && live.size === 0);
  }
  {
    // The worst case: the show on, finale after finale, willows only.
    g.tap("3"); g.tap("s");
    let most = 0, mostRockets = 0, ticks = 0, bad = 0, took = 0, full = 0;
    for (let i = 0; i < 600; i++) {
      if (i % 20 === 0) g.tap("f");
      if (i % 3 === 0) g.tap("space");
      const began = ms();
      g.go(30);                         // one tick: the step and the drawing
      took += ms() - began; ticks++;
      most = Math.max(most, S().sparks.length); mostRockets = Math.max(mostRockets, S().rockets.length);
      if (S().sparks.length > 0.8 * R.MOST_SPARKS) full++;
      if (!fits()) bad++;
    }
    const each = took / ticks;
    t.check("with the show on and a finale every moment, never more than " + R.MOST_SPARKS + " sparks (most " + most + ")", most <= R.MOST_SPARKS && most > 250 && mostRockets <= R.MOST_ROCKETS && bad === 0 && full > 300, full + " full ticks");
    t.check("and one tick with its drawing takes " + each.toFixed(3) + " ms on average (limit 2)", each < 2);
    g.tap("s"); g.tap("0");
    g.go(8000);
    t.check("after all that the sky still empties and the timer stops", skyIsEmpty() && live.size === 0 && !R.busy(S()));
  }
  {
    // The longest values.
    view().count = 99998;
    g.tap("5"); g.tap("space");
    t.check("the longest count fits, and it stops at 99999", g.row(0) === "FIREWORKS" + " ".repeat(24) + "fired today 99999" && g.row(25) === " any  1 ring  2 ball  3 willow  4 crackle >5 twin " && fits());
    g.tap("space");
    t.check("it does not count past that", view().count === 99999 && fired() === 99999);
    g.go(6000);
    view().count = 7; g.tap("0");
  }
  {
    // A stall.
    g.click(25, 3);
    g.go(300);
    const y = S().rockets[0].y, tWas = S().rockets[0].t;
    t.clock.now += 60 * 1000;          // the Mac stalls for a minute
    g.peek().tick();
    t.check("a stall is not made up for with a jump", S().rockets.length === 1 && S().rockets[0].t - tWas <= 0.1001 && y - S().rockets[0].y < 4);
    g.go(6000);
  }

  // ----------------------------------------------------- pausing and saving
  t.section("Fireworks: pausing");
  {
    g.click(15, 6); g.click(35, 9);
    g.go(1500);
    const sparksWere = S().sparks.length;
    G.pause();
    const frozen = JSON.stringify(S()), picture = skyText().join("\n"), count = view().count;
    t.check("pausing stops the timer and says so, with the sparks still in the air", live.size === 0 && g.peek().timer === null && g.row(23).trim() === R.SAYS.paused && sparksWere > 20 && !skyIsEmpty());
    g.go(5000);
    g.tap("space"); g.tap("f"); g.tap("s"); g.tap("3"); g.tap("left");
    g.click(20, 5); g.click(2, 24); g.click(10, 24); g.click(8, 25);
    t.check("nothing moves and no key or click counts while paused", JSON.stringify(S()) === frozen && view().count === count && !view().show && view().kind === 0 && view().cursor === null && live.size === 0);
    t.check("the picture stays up", skyText().join("\n") === picture);
    G.pause();
    t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
    G.resume();
    t.check("after a long pause everything hangs where it was", JSON.stringify(S()) === frozen && live.size === 1 && g.row(23).trim() === R.SAYS.hint);
    G.resume();
    t.check("resuming twice starts only one timer", live.size === 1);
    g.peek().tick();
    t.check("it carries on without a jump", S().sparks.length >= sparksWere - 30 && S().sparks.length > 0);
    g.go(5000);
    t.check("and the sparks then fall and go out as usual", skyIsEmpty() && live.size === 0);
  }
  {
    // An empty sky, paused and resumed: still no timer.
    G.pause(); G.resume();
    t.check("pausing an empty sky and coming back starts no timer", live.size === 0 && skyIsEmpty());
    // The show carries on after a pause.
    g.tap("s");
    g.go(2000);
    G.pause();
    const count = view().count;
    t.clock.now += 20 * 60 * 1000;
    t.check("a paused show fires nothing", (g.go(3000), view().count === count) && live.size === 0);
    G.resume();
    g.go(3000);
    t.check("and picks up again when you are back", view().show && view().count > count && live.size === 1);
  }
  {
    // Pause, then close, then open again.
    g.tap("4");
    G.pause();
    const count = view().count;
    t.clock.now += 10 * 60 * 1000;
    G.stop();
    t.check("stop leaves nothing running", live.size === 0 && g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0);
    t.check("the count and the kind are saved", saved().count === count && saved().kind === 4 && saved().day === today() && Object.keys(saved()).sort().join() === "count,day,kind,v");
    const kept = JSON.stringify(S());
    g.peek().tick(); g.peek().tick();
    G.key("space"); G.key("f"); G.key("s"); G.pause(); G.resume();
    t.check("a closed game does nothing at all", JSON.stringify(S()) === kept && live.size === 0 && saved().count === count);
    t.clock.now += 60 * 60 * 1000;
    g = t.open(G);
    t.check("pause, close, reopen: the count and the kind are back", view().count === count && fired() === count && view().kind === 4 && g.row(25).includes(">4 crackle") && !view().paused);
    t.check("the show is not: only the welcome rocket is in the sky", !view().show && S().rockets.length === 1 && S().rockets[0].kind === 4 && S().sparks.length === 0 && live.size === 1);
    g.go(6000);
    t.check("and a few seconds later nothing is running", skyIsEmpty() && live.size === 0 && view().count === count);

    // Tomorrow the count starts again.
    g.click(25, 5);
    g.go(6000);
    t.check("one more today", view().count === count + 1 && saved().count === count + 1);
    t.clock.now += 24 * 60 * 60 * 1000;
    g.click(25, 5);
    t.check("past midnight the count starts again with the next rocket", view().count === 1 && fired() === 1 && saved().count === 1 && saved().day === today());
    g.go(6000);
    G.stop();
    t.clock.now += 24 * 60 * 60 * 1000;
    g = t.open(G);
    t.check("opened on a later day it starts at 0, with the kind kept", view().count === 0 && fired() === 0 && view().kind === 4);
    G.stop();
    t.check("closing with a rocket in the air leaves nothing running", live.size === 0);
  }

  t.section("Fireworks: damaged saves");
  {
    const opens = (text) => {
      t.store[SAVE] = text;
      let ok = true, g3 = null;
      try { g3 = t.open(G); g3.go(300); } catch (e) { ok = false; }
      const good = ok && g3.peek().view.count === 0 && g3.peek().view.kind === 0 && g3.rows().every((r) => r.length === 50) && g3.row(0).endsWith("fired today 0");
      G.stop();
      return good;
    };
    t.check("a save that is not JSON starts from 0", opens("{{{not json"));
    t.check("a save of the wrong shape starts from 0", opens("7") && opens("[]") && opens("null") && opens('"count"') && opens(JSON.stringify({ day: today(), count: "lots", kind: "ring" })) && opens(JSON.stringify({ day: today(), count: -5, kind: 2.5 })));
    t.store[SAVE] = JSON.stringify({ v: 1, day: today(), count: 1e15, kind: 2 });
    const g4 = t.open(G);
    t.check("a count that is far too big is cut down", g4.peek().view.count === 99999 && g4.peek().view.kind === 2 && g4.row(0).endsWith("fired today 99999"));
    G.stop();
    t.check("nothing is left running at the end", live.size === 0);
  }
};
