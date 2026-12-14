// The checks for Tank Keeper.
module.exports = async function (t) {
  const { tankKeeper: G } = await t.load("arcade/games/tank-keeper.js");
  const R = G.rules;
  const { KINDS, LEFT, RIGHT, TOP, FLOOR, MOST_FISH } = R;
  const HOUR = 3600, DAY = 24 * 3600;
  const NOW = t.clock.now;
  const near = (a, b, by = 0.002) => Math.abs(a - b) <= by;
  const ms = (fn) => { const a = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - a) / 1e6; };
  // A tank with the fish asked for: [kind, fed, growth] each.
  const tank = (list, seed = "tank", more) => {
    const rng = t.seeded(seed), T = R.freshTank(NOW, rng);
    T.fish = list.map(([kind, fed, growth]) => R.newFish(kind, rng, fed, growth));
    return Object.assign(T, more || {});
  };
  const swim = (T, seconds, rng, each) => { for (let i = 0; i < seconds * 15; i++) { R.step(T, 1 / 15, rng); if (each) each(T); } };
  const inside = (T) => T.fish.every((f) => f.x >= LEFT && f.x + R.shapeOf(f).length - 1 <= RIGHT && f.y >= TOP && f.y <= FLOOR && (f.dir === 1 || f.dir === -1));

  // ---------------------------------------------------------------- rules
  t.section("Tank Keeper: the fish");
  {
    const flip = (s) => Array.from(s).reverse().map((c) => ({ "}": "{", "{": "}", ">": "<", "<": ">", "(": ")", ")": "(" }[c] || c)).join("");
    const shapes = [].concat(...KINDS.map((k) => [k.young.right, k.grown.right]));
    const own = new Set(shapes).size === 8 && new Set(KINDS.map((k) => k.colour)).size === 4 && new Set(KINDS.map((k) => k.speed)).size === 4 && new Set(KINDS.map((k) => k.depth)).size === 4 && new Set(KINDS.map((k) => k.id)).size === 4;
    const mirrored = KINDS.every((k) => flip(k.young.right) === k.young.left && flip(k.grown.right) === k.grown.left && k.young.right.length < k.grown.right.length);
    const plain = shapes.every((s) => /^[\x21-\x7e]+$/.test(s) && s.length >= 2 && s.length <= 6);
    const dearer = KINDS.every((k, i) => k.sells > k.cost * 2 && k.growHours > 0 && (i === 0 || (k.cost > KINDS[i - 1].cost && k.sells > KINDS[i - 1].sells && k.growHours > KINDS[i - 1].growHours && k.depth > KINDS[i - 1].depth)));
    t.check("four kinds of fish, each with its own shape, colour, speed and depth", KINDS.length === 4 && own && plain);
    t.check("each is drawn facing the way it swims, small when young and bigger when grown", mirrored && R.shapeOf({ kind: 1, growth: 0.5, dir: 1 }) === KINDS[1].young.right && R.shapeOf({ kind: 1, growth: 1, dir: -1 }) === KINDS[1].grown.left && R.shapeOf({ kind: 3, growth: 1, dir: 1 }).slice(-1) === ">" && R.shapeOf({ kind: 3, growth: 1, dir: -1 })[0] === "<");
    t.check("the dearer kinds live deeper, take longer to grow and sell for more", dearer);
    const T = R.freshTank(NOW, t.seeded("fresh"));
    t.check("a new tank is small: two young pips, ten shells, clear water", T.fish.length === 2 && T.fish.every((f) => f.kind === 0 && !R.isGrown(f) && f.fed > R.SULK_BELOW && f.fed < R.FULL) && T.shells === 10 && T.clean === 1 && T.flakes.length === 0 && inside(T) && T.shells >= KINDS[0].cost);
  }
  {
    const rng = t.seeded("swim"), T = tank([[0, 1, 1], [1, 1, 1], [2, 1, 1], [3, 1, 1], [0, 1, 0], [3, 1, 0]], "swim");
    const sumY = T.fish.map(() => 0), lo = T.fish.map(() => 99), hi = T.fish.map(() => -99), turns = T.fish.map(() => 0);
    let n = 0, ok = true, faces = true, speeds = true;
    let before = T.fish.map((f) => ({ x: f.x, dir: f.dir }));
    swim(T, 300, rng, (tk) => {
      n++;
      if (!inside(tk)) ok = false;
      tk.fish.forEach((f, i) => {
        const dx = f.x - before[i].x;
        if (dx !== 0 && Math.sign(dx) !== before[i].dir) faces = false;          // it moved the way it was facing
        if (Math.abs(dx) > KINDS[f.kind].speed / 15 + 1e-9) speeds = false;
        if (f.dir !== before[i].dir) turns[i]++;
        sumY[i] += f.y; lo[i] = Math.min(lo[i], f.x); hi[i] = Math.max(hi[i], f.x);
        before[i] = { x: f.x, dir: f.dir };
      });
    });
    const meanY = sumY.map((s) => s / n);
    const glass = T.fish.every((f, i) => lo[i] === LEFT && hi[i] === RIGHT - R.shapeOf(f).length + 1 && turns[i] >= 4);
    t.check("fish swim the way they face, no faster than their kind's speed", faces && speeds);
    t.check("they turn at the glass and never leave the water", ok && glass, lo.join() + " / " + hi.join());
    t.check("each kind keeps to its own depth: pips high, then bars, puffs, and eels at the bottom", meanY[0] < meanY[1] - 1 && meanY[1] < meanY[2] - 1 && meanY[2] < meanY[3] - 1 && Math.abs(meanY[0] - R.homeY(0)) < 1.5 && Math.abs(meanY[3] - R.homeY(3)) < 1.5, meanY.map((v) => v.toFixed(1)).join(" "));
  }

  t.section("Tank Keeper: food, hunger and growing");
  {
    const rng = t.seeded("eat"), T = tank([[1, 0.4, 0]], "eat");
    T.fish[0].x = 5; T.fish[0].y = 9; T.fish[0].dir = -1;
    T.flakes.push({ x: 30, y: 2, sway: 0 });
    let faced = true, took = 0;
    for (; took < 300 && T.flakes.length; took++) { R.step(T, 1 / 15, rng); if (T.flakes.length && T.fish[0].dir !== 1) faced = false; }
    t.check("a hungry fish turns, swims to a flake and eats it", T.eaten === 1 && T.flakes.length === 0 && near(T.fish[0].fed, 0.4 + R.FLAKE_FOOD) && faced && took < 120 && T.clean === 1, "took " + took);
    const full = tank([[1, 1, 0]], "full");
    R.feed(full, 20, rng);
    const dropped = full.flakes.length;
    swim(full, 20, rng);
    t.check("a full fish leaves food alone; flakes nobody eats sink and cloud the water a little", dropped === R.FLAKES_A_FEED && full.eaten === 0 && full.flakes.length === 0 && near(full.clean, 1 - R.FLAKES_A_FEED * R.WASTE, 1e-9) && full.fish[0].fed === 1);
    const many = tank([[0, 0, 0]], "many");
    let fed = 0;
    for (let i = 0; i < 10; i++) fed += R.feed(many, 25, rng);
    t.check("food goes in six flakes at a time, near where it was dropped, and 24 is plenty", fed === R.MOST_FLAKES && many.flakes.length === 24 && many.flakes.every((k) => k.x >= 22 && k.x <= 28 && k.y <= 0) && R.feed(many, 25, rng) === 0 && R.feed(tank([[0, 0, 0]]), -40, rng) === 6);
    swim(many, 30, rng);
    t.check("a fish eats until it is full and then stops", many.eaten === 3 && many.fish[0].fed === 1, "ate " + many.eaten);
  }
  {
    const rng = t.seeded("hunger"), T = tank([[0, 1, 1], [3, 1, 1]], "hunger");
    R.passTime(T, 6 * HOUR, rng);
    const half = T.fish.every((f) => near(f.fed, 0.5));
    R.passTime(T, 3 * HOUR, rng);
    const edge = T.fish.every((f) => near(f.fed, 0.25));
    R.passTime(T, 3 * HOUR, rng);
    const empty = T.fish.every((f) => f.fed >= 0 && f.fed < 0.001);
    R.passTime(T, 40 * HOUR, rng);
    t.check("fish get hungry over real time: full to empty in twelve hours, and never less than empty", half && edge && empty && T.fish.every((f) => f.fed === 0) && T.fish.length === 2);
    const S = tank([[0, 0.3, 0], [0, 0.2, 0]], "sulk");
    t.check("a hungry fish sulks; a fed one does not", !R.isSulking(S, S.fish[0]) && R.isSulking(S, S.fish[1]));
    S.clean = 0.29;
    const murky = S.fish.every((f) => R.isSulking(S, f));
    const cleaned = R.clean(S), again = R.clean(S);
    t.check("murky water makes every fish sulk, and cleaning puts that right at once", murky && cleaned && !again && S.clean === 1 && !R.isSulking(S, S.fish[0]) && R.isSulking(S, S.fish[1]));
    // A sulking fish goes to the bottom and hardly moves; fed, it perks up.
    const B = tank([[0, 0.1, 0]], "bottom"), r2 = t.seeded("bottom");
    B.fish[0].y = TOP;
    swim(B, 15, r2);
    const down = B.fish[0].y === FLOOR, x0 = B.fish[0].x;
    swim(B, 2, r2);
    const slow = Math.abs(B.fish[0].x - x0) < KINDS[0].speed * 2 * 0.2;
    R.feed(B, Math.round(B.fish[0].x), r2);
    swim(B, 25, r2);
    const fedNow = B.fish[0].fed;
    swim(B, 20, r2);
    t.check("a sulking fish sinks to the bottom and barely moves; feed it and it perks up and swims off", down && slow && fedNow >= R.SULK_BELOW + 0.1 && !R.isSulking(B, B.fish[0]) && B.fish[0].y < FLOOR - 4 && B.fish.length === 1, "fed " + fedNow.toFixed(2) + " y " + B.fish[0].y.toFixed(1));
  }
  {
    const rng = t.seeded("grow");
    const T = tank([[0, 1, 0], [1, 1, 0], [2, 1, 0], [3, 1, 0]], "grow");
    const first = R.passTime(T, HOUR, rng);
    const after1 = T.fish.map((f) => f.growth);
    const second = R.passTime(T, HOUR, rng);
    t.check("a fed fish grows by the hour: a pip in two hours, an eel in a day", near(after1[0], 0.5) && near(after1[1], 0.2) && near(after1[2], 1 / 12) && near(after1[3], 1 / 24) && first.grown === 0 && second.grown === 1 && R.isGrown(T.fish[0]) && !R.isGrown(T.fish[1]));
    R.passTime(T, 6 * HOUR, rng);
    t.check("growing stops at grown", T.fish[0].growth === 1 && R.isGrown(T.fish[1]) && T.fish[1].growth === 1);
    const H = tank([[0, 0.2, 0.4], [1, 0, 0.4]], "nogrow");
    R.passTime(H, 10 * HOUR, rng);
    const M = tank([[0, 1, 0.4]], "murkgrow", { clean: 0.2 });
    R.passTime(M, HOUR, rng);
    t.check("a sulking fish does not grow at all, whether from hunger or from murky water", H.fish.every((f) => f.growth === 0.4) && M.fish[0].growth === 0.4);
    // Fed now and then, a fish grows up; left alone it stops part-way.
    const kept = tank([[2, 0.5, 0]], "kept"), left = tank([[2, 0.5, 0]], "left");
    for (let h = 0; h < 16; h++) { kept.fish[0].fed = 1; kept.clean = 1; R.passTime(kept, HOUR, rng); R.passTime(left, HOUR, rng); }
    t.check("looked after, a puff is grown in twelve hours; neglected, it stops part-way and waits", R.isGrown(kept.fish[0]) && left.fish[0].growth > 0.1 && left.fish[0].growth < 0.5 && left.fish.length === 1, "left at " + left.fish[0].growth.toFixed(2));
  }
  {
    const rng = t.seeded("shells");
    const T = tank([[0, 1, 1], [0, 1, 1], [1, 1, 1]], "shells", { shells: 0 });
    T.fish[2].fed = 0.1;                                // this one is sulking
    const got = R.passTime(T, HOUR, t.seeded("no young here"));
    const dirty = tank([[0, 1, 1], [1, 1, 1]], "dirty", { shells: 0, clean: 0.45 });
    R.passTime(dirty, HOUR, rng);
    const rich = tank([[0, 1, 1]], "rich", { shells: R.MOST_SHELLS - 1 });
    R.passTime(rich, 5 * HOUR, rng);
    t.check("each content fish in a clean tank brings in three shells an hour; sulking ones none", got.shells - got.young * 0 >= 6 && got.shells <= 6 + 3 && T.shells === got.shells && dirty.shells === 0 && rich.shells === R.MOST_SHELLS, "got " + got.shells);
    const M = tank([[0, 1, 1], [1, 1, 1]], "murk"), big = tank(new Array(12).fill([3, 1, 1]), "bigmurk");
    R.passTime(M, 10 * HOUR, rng); R.passTime(big, 10 * HOUR, rng);
    const gone = tank([[0, 1, 1]], "gone");
    R.passTime(gone, 3 * DAY, rng);
    t.check("the water gets murky over real hours, sooner with more fish, and never worse than 0", near(M.clean, 1 - 10 * R.murkPerHour(2), 0.02) && big.clean < M.clean && M.clean > 0.7 && big.clean > 0.5 && gone.clean === 0 && R.murkPerHour(12) < 0.05);
  }

  t.section("Tank Keeper: buying, selling and young");
  {
    const rng = t.seeded("shop"), T = tank([[0, 1, 0]], "shop", { shells: 20 });
    const a = R.buy(T, 1, rng), b = R.buy(T, 1, rng), c = R.buy(T, 0, rng), d = R.buy(T, 0, rng), e = R.buy(T, 9, rng);
    t.check("a fish costs shells; without enough there is no sale", a === "ok" && b === "poor" && c === "ok" && d === "poor" && e === "poor" && T.shells === 3 && T.fish.length === 3 && T.fish[1].kind === 1 && !R.isGrown(T.fish[1]) && inside(T));
    const S = tank([[0, 1, 1], [0, 1, 0.9], [2, 1, 1]], "sell", { shells: 1 });
    const s1 = R.sell(S, 0), s2 = R.sell(S, 0), s3 = R.sell(S, 3), s4 = R.sell(S, 2);
    t.check("only a grown fish can be sold, for its kind's price", s1 === "ok" && s2 === "none" && s3 === "none" && s4 === "ok" && S.shells === 1 + 12 + 75 && S.fish.length === 1 && S.sold === 2);
    S.fish[0].growth = 1;
    t.check("the last fish is never sold", R.sell(S, 0) === "last" && S.fish.length === 1 && S.shells === 88);
    const F = tank(new Array(MOST_FISH).fill([0, 1, 1]), "fullshop", { shells: 500 });
    t.check("the tank holds twelve fish and no more can be bought", MOST_FISH === 12 && R.buy(F, 0, rng) === "full" && F.fish.length === 12 && F.shells === 500);
  }
  {
    // A grown, well-fed pair, looked at for one hour, 400 times over.
    const rng = t.seeded("young");
    let had = 0, kinds = true;
    for (let i = 0; i < 400; i++) {
      const T = tank([[1, 1, 1], [1, 1, 1], [0, 1, 1]], "pair" + i);
      const got = R.passTime(T, HOUR, rng);
      if (got.young) had++;
      if (T.fish.length !== 3 + got.young || T.born !== got.young || got.kinds.some((k) => k !== 1) || T.fish.slice(3).some((f) => f.kind !== 1 || R.isGrown(f) || f.growth > 0.5)) kinds = false;
    }
    t.check("a well-fed grown pair of the same kind sometimes has young: about one hour in five", had > 400 * 0.14 && had < 400 * 0.31 && kinds, had + " of 400");
    const none = (list, more, seed) => { let young = 0; for (let i = 0; i < 60; i++) { const T = tank(list, seed + i, more); young += R.passTime(T, 2 * HOUR, rng).young; } return young; };
    const alone = none([[1, 1, 1]], null, "alone"), mixed = none([[0, 1, 1], [1, 1, 1], [2, 1, 1], [3, 1, 1]], null, "mixed");
    const unfed = none([[1, 1, 1], [1, 0.59, 1]], null, "unfed"), small = none([[1, 1, 1], [1, 1, 0.5]], { clean: 1 }, "small"), murk = none([[1, 1, 1], [1, 1, 1]], { clean: 0.49 }, "murk");
    t.check("no young from one fish, a mixed pair, a hungry pair, a pair not grown, or in murky water", alone === 0 && mixed === 0 && unfed === 0 && murk === 0 && small === 0 && R.pairReady(tank([[1, 1, 1], [1, 0.6, 1]]), 1) && !R.pairReady(tank([[1, 1, 1], [1, 0.6, 1]]), 0), [alone, mixed, unfed, small, murk].join());
    // Ideal care for a thousand hours: the tank fills up and then stays at twelve.
    const T = tank([[0, 1, 1], [0, 1, 1], [3, 1, 1], [3, 1, 1]], "crowd");
    let most = 0;
    for (let h = 0; h < 1000; h++) { T.fish.forEach((f) => { f.fed = 1; }); T.clean = 1; R.passTime(T, HOUR, rng); most = Math.max(most, T.fish.length); }
    const packed = tank(new Array(MOST_FISH).fill([0, 1, 1]), "packed");
    const got = R.passTime(packed, 3 * DAY, rng);
    t.check("however well they are kept, there are never more than twelve fish", most === MOST_FISH && T.fish.length === MOST_FISH && got.young === 0 && packed.fish.length === MOST_FISH && inside(T));
  }

  t.section("Tank Keeper: time away");
  {
    const away = (seconds, seed = "away") => { const T = tank([[0, 0.55, 0.3], [0, 0.55, 0.3]], "away-tank"); const got = R.passTime(T, seconds, t.seeded(seed)); return { T, got }; };
    const h = away(HOUR);
    t.check("an hour away: a little hungrier, a little grown, a few shells, water barely changed", h.T.fish.every((f) => near(f.fed, 0.55 - 1 / 12) && near(f.growth, 0.8)) && h.got.shells === 6 && h.T.shells === 16 && h.got.young === 0 && h.got.grown === 0 && near(h.T.clean, 1 - R.murkPerHour(2), 0.001) && h.got.seconds === HOUR);
    const d = away(DAY);
    t.check("a day away: the fish are hungry and sulking but all there, grown, and the water is murkier", d.T.fish.length === 2 && d.T.fish.every((f) => f.fed === 0 && R.isGrown(f) && R.isSulking(d.T, f)) && d.got.grown === 2 && d.got.shells >= 20 && d.got.shells <= 24 && d.got.young === 0 && d.T.clean > 0.35 && d.T.clean < 0.5, "shells " + d.got.shells + " clean " + d.T.clean.toFixed(2));
    const m = away(30 * DAY, "month"), three = away(3 * DAY, "month"), year = away(365 * DAY, "month");
    t.check("a month away counts as three days, exactly", m.got.seconds === R.AWAY_CAP && R.AWAY_CAP === 3 * DAY && JSON.stringify(m.T) === JSON.stringify(three.T) && JSON.stringify(m.got) === JSON.stringify(three.got) && JSON.stringify(year.T) === JSON.stringify(three.T));
    t.check("after the longest time away everything is still sensible: no fish lost, nothing below zero", m.T.fish.length === 2 && m.T.clean === 0 && m.T.shells === d.T.shells && m.T.fish.every((f) => f.fed === 0 && f.growth === 1) && m.T.bank >= 0 && m.T.bank < 1 && inside(m.T));
    // The best-kept full tank cannot run away either.
    const best = tank(new Array(MOST_FISH).fill([3, 1, 1]), "best", { shells: 0 });
    const got = R.passTime(best, 30 * DAY, t.seeded("best"));
    t.check("even a full, well-fed tank earns a bounded amount while away", got.shells > 100 && got.shells <= MOST_FISH * R.SHELLS_HOUR * 12 && best.fish.length === MOST_FISH, "shells " + got.shells);
    const odd = [-5, NaN, undefined, null, "x", -Infinity].map((s) => { const T = tank([[0, 0.55, 0.3]], "odd"); const was = JSON.stringify(T); const g = R.passTime(T, s, t.seeded("odd")); return JSON.stringify(T) === was && g.seconds === 0 && g.shells === 0; });
    const inf = tank([[0, 0.55, 0.3]], "inf"); const gi = R.passTime(inf, Infinity, t.seeded("inf"));
    t.check("a clock gone backwards or a time that makes no sense changes nothing", odd.every(Boolean) && gi.seconds === 0);
    t.check("what is said on coming back fits the row, at its longest too", R.awayText({ seconds: 3 * DAY, shells: 99999, young: 12, grown: 12 }) === "away 72h 00m: +99999 shells, 12 young, 12 grew up" && R.awayText({ seconds: 3 * DAY, shells: 99999, young: 12, grown: 12 }).length <= 50 && R.awayText({ seconds: 59, shells: 1, young: 0, grown: 0 }) === "" && R.awayText({ seconds: 125, shells: 0, young: 0, grown: 0 }) === "away 2m: nothing new" && R.awayText(h.got) === "away 1h 00m: +6 shells" && R.spanText(3 * HOUR + 5 * 60) === "3h 05m");
  }
  {
    const rng = t.seeded("save");
    const T = tank([[0, 0.7, 1], [1, 0.3, 0.45], [2, 0.9, 0.1], [3, 0.2, 1]], "save", { shells: 321, clean: 0.66, pick: 2, sold: 4, born: 3, bank: 0.4 });
    R.feed(T, 20, rng); swim(T, 3, rng);
    const back = R.normalise(JSON.parse(JSON.stringify(R.toSave(T))), NOW, rng);
    const sameFish = back.fish.length === 4 && back.fish.every((f, i) => f.kind === T.fish[i].kind && near(f.fed, T.fish[i].fed) && near(f.growth, T.fish[i].growth) && near(f.x, T.fish[i].x) && near(f.y, T.fish[i].y) && f.dir === T.fish[i].dir);
    t.check("a save holds everything and comes back the same", sameFish && back.shells === 321 && near(back.clean, 0.66) && back.pick === 2 && back.sold === 4 && back.born === 3 && near(back.bank, 0.4) && back.flakes.length === T.flakes.length && back.last === NOW && T.flakes.length > 0);
    const isFresh = (v) => { const N = R.normalise(v, NOW, t.seeded("n")); return N.fish.length === 2 && N.fish.every((f) => f.kind === 0) && N.shells === 10 && N.clean === 1 && N.last === NOW && inside(N); };
    const junk = [null, undefined, 7, "tank", [], {}, { fish: "many" }, { fish: [] }, { fish: [null, 5, "x", {}, { kind: 9 }, { kind: -1 }, { kind: 1.5 }, { kind: "0" }] }, { shells: 99, fish: {} }];
    t.check("a damaged save gives a fresh small tank", junk.every(isFresh));
    const wild = R.normalise({ shells: 1e12, clean: -3, bank: 55, pick: 99, sold: "lots", last: NOW + 5 * DAY * 1000,
      fish: [{ kind: 3, fed: -5, growth: 77, x: -400, y: 900, dir: 0 }, { kind: 0, fed: "full", growth: null, x: NaN, y: Infinity, dir: "left" }, { kind: 7 }, null].concat(new Array(500).fill({ kind: 1, fed: 0.5, growth: 0.5 })),
      flakes: new Array(900).fill({ x: 1e9, y: -1e9 }).concat([null, 4, { x: "a" }]) }, NOW, t.seeded("wild"));
    t.check("odd numbers in a save are put right: nothing out of range, no more than twelve fish", wild.shells === R.MOST_SHELLS && wild.clean === 0 && wild.bank === 1 && wild.pick === 3 && wild.sold === 0 && wild.last === NOW && wild.fish.length === MOST_FISH && wild.fish[0].fed === 0 && wild.fish[0].growth === 1 && wild.fish[1].fed === 0.5 && wild.fish[1].growth === 0 && inside(wild) && wild.flakes.length === R.MOST_FLAKES && wild.flakes.every((k) => k.x === RIGHT && k.y >= -6), JSON.stringify(wild.fish[0]));
    swim(wild, 30, t.seeded("wild2")); R.passTime(wild, DAY, t.seeded("wild3"));
    t.check("and a tank mended that way works as usual", inside(wild) && wild.fish.length === MOST_FISH && wild.flakes.length === 0);
  }
  {
    // How long one step takes with the tank as busy as it gets.
    const rng = t.seeded("speed");
    const T = tank(new Array(MOST_FISH).fill(0).map((_, i) => [i % 4, 0.3, i % 2]), "speed");
    let total = 0, n = 0, worst = 0;
    for (let i = 0; i < 3000; i++) {
      if (T.flakes.length < 12) { R.feed(T, 5 + rng.int(40), rng); T.fish.forEach((f) => { f.fed = 0.3; }); }
      const took = ms(() => { R.step(T, 1 / 15, rng); R.passTime(T, 1 / 15, rng); });
      total += took; n++; if (i > 200) worst = Math.max(worst, took);
    }
    t.check("one step of a full tank with food in it takes well under 2 ms (it took " + (total / n).toFixed(4) + " ms on average, " + worst.toFixed(2) + " at worst)", total / n < 0.5 && inside(T));
  }

  // -------------------------------------------------------------- playing
  t.section("Tank Keeper: playing it");
  const TANK = 2, SAYS = 18, KINDS_ROW = 19, BUTTONS = 20;
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek().T, view = () => g.peek().view;
  const redraw = () => { g.tap("left"); g.tap("right"); };
  const put = (list, more) => { G.poke(tank(list, "play", Object.assign({ last: t.clock.now }, more || {}))); redraw(); };
  const glassOk = () => { for (let r = TANK; r < TANK + 15; r++) { const row = g.row(r); if (row[0] !== "|" || row[49] !== "|") return false; } return g.row(TANK + 15) === "+" + "-".repeat(48) + "+"; };

  t.check("it is 21 rows of 50", G.rows === 21 && g.rows().length === 21 && g.rows().every((r) => r.length === 50));
  t.check("the status rows show the shells, the fish, the water and how the fish are", /^TANK KEEPER +shells 10  fish 2 of 12$/.test(g.row(0)) && /^water 100% clear +all content$/.test(g.row(1)), g.row(0) + " / " + g.row(1));
  t.check("the tank is drawn with glass sides, a surface, gravel and a base", glassOk() && /^\|[~-]{48}\|$/.test(g.row(TANK)) && /^\|[.:,o]{48}\|$/.test(g.row(TANK + 14)));
  {
    const first = (g.rows().slice(TANK + 1, TANK + 14).join("\n").match(/o>|<o/g) || []).length;
    // Put them well apart, so that one cannot be swimming in front of the other.
    T().fish[0].x = 10; T().fish[0].y = 3; T().fish[1].x = 30; T().fish[1].y = 6;
    redraw();
    const shapes = g.rows().slice(TANK + 1, TANK + 14).join("\n");
    const drawn = T().fish.every((f) => { const col = Math.round(f.x), row = TANK + Math.round(f.y); return g.look(col, row) === KINDS[0].colour && g.look(col + 1, row) === KINDS[0].colour && g.row(row).slice(col, col + 2) === R.shapeOf(f); });
    t.check("the two pips are in the water, in their own colour", first >= 1 && (shapes.match(/o>|<o/g) || []).length === 2 && drawn, shapes);
    const was = T().fish.map((k) => k.x).join();
    g.go(600);
    t.check("they are swimming straight away", T().fish.map((k) => k.x).join() !== was && g.peek().timer !== null);
  }
  {
    g.tap("space");
    const dropped = T().flakes.length;
    g.go(1200);
    const flakes = g.rows().slice(TANK, TANK + 14).join("").match(/,/g) || [];
    let coloured = 0;
    for (let r = TANK; r < TANK + 14; r++) for (let c = 1; c < 49; c++) if (g.look(c, r) === "#ffb86b" && g.peek().screen.charAt(c, r) === ",") coloured++;
    g.go(14000);
    t.check("Space feeds at once: flakes drop in and sink", dropped === 6 && flakes.length >= 1 && coloured >= 1 && coloured <= 6, "flakes seen " + flakes.length + ", coloured " + coloured);
    t.check("the fish come for them and eat", T().eaten >= 3 && T().flakes.length === 0 && T().fish.every((f) => f.fed > 0.8), "eaten " + T().eaten);
    put([[0, 0.3, 0]]);
    T().fish[0].x = 40; T().fish[0].y = 3;
    g.click(12, TANK + 6);
    const at = T().flakes.every((k) => k.x >= 9 && k.x <= 15) && T().flakes.length === 6;
    g.click(12, TANK + 15); g.click(0, TANK + 6); g.click(49, TANK + 6); g.click(12, TANK + 14);
    t.check("a click on the water drops food at that column (the glass and the gravel are not water)", at && T().flakes.length === 6);
    g.tap("f"); g.tap("f"); g.tap("f"); g.tap("f");
    t.check("F feeds too, and when there is plenty in the water it says so", T().flakes.length === R.MOST_FLAKES && g.row(SAYS).trimEnd() === "that is plenty of food for now");
  }
  {
    put([[0, 1, 1], [0, 1, 0.2]], { shells: 40 });
    const start = g.row(BUTTONS);
    g.tap("right"); const r1 = view().focus === 1 && g.row(BUTTONS)[7] === ">" && g.row(BUTTONS)[0] === " ";
    g.tap("right"); g.tap("right"); const r3 = view().focus === 3 && g.row(BUTTONS)[42] === ">";
    g.tap("right"); const wrap = view().focus === 0;
    g.tap("left"); const back = view().focus === 3;
    g.tap("left"); g.tap("left"); g.tap("left");
    t.check("left and right move a marker along the buttons, starting on feed", /^>feed {3}add pip \(5\) {5}sell pip \(\+12\) {5}clean {2}$/.test(start) && r1 && r3 && wrap && back && view().focus === 0, JSON.stringify(start));
    g.tap("down"); const d1 = T().pick === 1 && /\[bar 12\]/.test(g.row(KINDS_ROW)) && /add bar \(12\)/.test(g.row(BUTTONS)) && /sell bar \(\+30\)/.test(g.row(BUTTONS));
    g.tap("down"); g.tap("down"); const d3 = T().pick === 3;
    g.tap("down"); const dw = T().pick === 0;
    g.tap("up"); const u = T().pick === 3 && /\[eel 60\]/.test(g.row(KINDS_ROW));
    g.tap("2"); const k2 = T().pick === 1; g.tap("3"); const k3 = T().pick === 2; g.tap("4"); const k4 = T().pick === 3; g.tap("1");
    t.check("up and down, or the keys 1 to 4, choose the kind of fish", d1 && d3 && dw && u && k2 && k3 && k4 && T().pick === 0 && /^\[pip 5\] {3}bar 12 {4}puff 30 {4}eel 60 *$/.test(g.row(KINDS_ROW)), g.row(KINDS_ROW));
    const picked = KINDS.map((k, i) => { g.click(g.row(KINDS_ROW).indexOf(k.id) + 1, KINDS_ROW); return T().pick === i && g.look(g.row(KINDS_ROW).indexOf(k.id), KINDS_ROW) === k.colour; });
    t.check("a click on a kind chooses it; each is written in its own colour", picked.every(Boolean) && T().pick === 3);
    g.tap("1");
  }
  {
    put([[0, 1, 1], [0, 1, 0.2]], { shells: 40 });
    g.tap("a");
    const bought = T().fish.length === 3 && T().shells === 35 && g.row(SAYS).trimEnd() === "a young pip joins the tank" && /shells 35  fish 3 of 12$/.test(g.row(0));
    g.tap("3"); g.tap("right"); g.tap("space");
    const viaSpace = T().fish.length === 4 && T().shells === 5 && T().fish[3].kind === 2;
    g.tap("enter");
    const poor = T().fish.length === 4 && T().shells === 5 && g.row(SAYS).trimEnd() === "a puff costs 30 shells";
    g.tap("1"); g.click(10, BUTTONS);
    const clicked = T().fish.length === 5 && T().shells === 0;
    g.tap("left");
    t.check("A, the add button, or Space with the marker on it, buys a fish of the chosen kind", bought && viaSpace && poor && clicked, g.row(SAYS));
    g.tap("s");
    const sold = T().fish.length === 4 && T().shells === 12 && g.row(SAYS).trimEnd() === "sold a grown pip for 12 shells";
    g.tap("s");
    const none = T().fish.length === 4 && g.row(SAYS).trimEnd() === "no grown pip to sell yet";
    T().fish[0].growth = 1;
    g.click(26, BUTTONS);
    const click = T().fish.length === 3 && T().shells === 24;
    put([[2, 1, 1]], { pick: 2 });
    g.tap("s");
    t.check("S or the sell button sells a grown fish of the chosen kind, but never the last fish", sold && none && click && T().fish.length === 1 && g.row(SAYS).trimEnd() === "the tank needs at least one fish in it", g.row(SAYS));
    put([[0, 1, 1], [0, 1, 1], [0, 1, 1], [0, 1, 1]], { shells: 40 });
    G.key("a"); G.key("a"); G.key("a"); const boughtOnce = T().fish.length === 5 && T().shells === 35; G.keyUp("a");
    G.key("s"); G.key("s"); G.key("s"); const soldOnce = T().fish.length === 4 && T().shells === 47; G.keyUp("s");
    g.tap("right"); G.key("space"); G.key("space"); G.key("enter"); G.key("enter"); const pressedOnce = T().fish.length === 6 && T().shells === 37; G.keyUp("space"); G.keyUp("enter"); g.tap("left");
    t.check("a key held down counts once, so holding it does not buy or sell fish after fish", boughtOnce && soldOnce && pressedOnce, T().fish.length + " fish, " + T().shells + " shells");
    put(new Array(12).fill([3, 1, 1]), { pick: 3, shells: 99999 });
    g.tap("a");
    const full = T().fish.length === 12 && T().shells === 99999 && g.row(SAYS).trimEnd() === "the tank is full: it holds 12 fish";
    const eel = g.row(BUTTONS), top = g.row(0);
    g.tap("3");
    t.check("at the longest values every row still fits, and a full tank says it is full", full && /^TANK KEEPER +shells 99999  fish 12 of 12$/.test(top) && /^>feed {3}add eel \(60\) {4}sell eel \(\+160\) {4}clean {2}$/.test(eel) && /^>feed {3}add puff \(30\) {3}sell puff \(\+75\) {4}clean {2}$/.test(g.row(BUTTONS)), JSON.stringify(eel));
    view().saysUntil = 0; redraw();
    const longSays = g.row(SAYS).trimEnd();
    t.check("the longest hint fits its row", longSays === "puff: 0 here, 0 grown. click the water to feed" && "puff: 12 here, 12 grown. click the water to feed".length <= 50 && ["the water is murky: clean it and they perk up", "hungry fish sulk at the bottom: feed them", "the tank needs at least one fish in it", "sold a grown puff for 160 shells"].every((s) => s.length <= 50), longSays);
  }
  {
    put([[0, 1, 1], [1, 1, 0.5], [3, 1, 1]], { clean: 0.2 });
    const murky = /^water 20% clear: murky +3 sulking$/.test(g.row(1));
    view().saysUntil = 0;
    g.go(16000);
    const hint = g.row(SAYS).trimEnd() === "the water is murky: clean it and they perk up";
    const specks = g.rows().slice(TANK + 1, TANK + 14).join("").match(/[.,']/g) || [];
    const sunk = T().fish.every((f) => f.y === FLOOR) && T().fish.every((f) => g.look(Math.round(f.x), TANK + FLOOR) === true);
    g.tap("c");
    const clear = T().clean === 1 && /^water 100% clear +all content$/.test(g.row(1)) && g.row(SAYS).trimEnd() === "the water is clear again";
    g.go(12000);
    const up = T().fish[0].y < FLOOR - 5 && g.look(Math.round(T().fish[0].x), TANK + Math.round(T().fish[0].y)) === KINDS[0].colour;
    const specksAfter = (g.rows().slice(TANK + 1, TANK + 12).join("").match(/[,']/g) || []).length;
    g.tap("c");
    const already = g.row(SAYS).trimEnd() === "the water is clear already";
    T().clean = 0.6; g.click(45, BUTTONS);
    t.check("murky water is shown as specks and a number; the fish sulk at the bottom, drawn dim", murky && hint && specks.length > 30 && sunk, "specks " + specks.length);
    t.check("C or the clean button clears the water and the fish perk up", clear && up && specksAfter === 0 && already && T().clean === 1, "specks after " + specksAfter);
    put([[0, 0.1, 0], [0, 0.45, 0], [0, 1, 0]]);
    view().saysUntil = 0; redraw();
    t.check("hungry fish are counted, and the hint says what to do", /1 sulking$/.test(g.row(1)) && g.row(SAYS).trimEnd() === "hungry fish sulk at the bottom: feed them");
    T().fish[0].fed = 0.3; redraw();
    t.check("fish that could do with a meal are 'peckish'", /2 peckish$/.test(g.row(1)));
  }
  {
    const before = JSON.stringify(R.toSave(T())) + view().focus;
    "bdeghijklmnopqrtuvwxyz056789".split("").forEach((k) => g.tap(k));
    t.check("every other key does nothing", JSON.stringify(R.toSave(T())) + view().focus === before);
  }
  {
    // Twelve fish of every kind and size, with food going in, for a long while.
    put(new Array(12).fill(0).map((_, i) => [i % 4, 0.3, i < 6 ? 1 : 0]));
    let ok = true, why = "", total = 0, n = 0;
    for (let i = 0; i < 3000; i++) {
      t.clock.now += 66;
      if (i % 150 === 0) { g.tap("f"); T().fish.forEach((f) => { f.fed = 0.3; }); }
      total += ms(() => g.peek().tick()); n++;
      if (!glassOk() || !inside(T())) { ok = false; why = "tick " + i; break; }
      for (let r = 0; r < G.rows; r++) if (g.row(r).length !== 50) ok = false;
    }
    t.check("nothing is ever drawn outside the tank: the glass is whole through 3000 ticks of a full tank", ok && T().eaten > 20, why);
    t.check("a whole tick, with the drawing, is quick (" + (total / n).toFixed(3) + " ms on average here)", total / n < 2);
  }

  t.section("Tank Keeper: pausing, closing and coming back");
  {
    put([[0, 0.9, 0.5], [1, 0.9, 0.5]], { shells: 7 });
    g.tap("f"); g.go(1500);
    G.pause();
    const places = JSON.stringify(T().fish.map((f) => [f.x, f.y, f.dir])) + JSON.stringify(T().flakes), picture = g.rows().slice(0, SAYS).join("\n");
    const says = /^PAUSED +until you are back on the desktop$/.test(g.row(SAYS)) && g.peek().timer === null;
    const fedAt = T().fish[0].fed;
    t.clock.now += 5 * 60000;
    for (let i = 0; i < 20; i++) { t.clock.now += 66; g.peek().tick(); }
    g.tap("f"); g.tap("a"); g.tap("c"); g.tap("space"); g.tap("2"); g.click(20, TANK + 5); g.click(10, BUTTONS);
    t.check("pausing stops the picture and says so", says);
    t.check("nothing moves, and nothing can be pressed, while it is paused", JSON.stringify(T().fish.map((f) => [f.x, f.y, f.dir])) + JSON.stringify(T().flakes) === places && g.rows().slice(0, SAYS).join("\n") === picture && T().shells === 7 && T().pick === 0 && T().fish[0].fed === fedAt);
    t.clock.now += 2 * HOUR * 1000 - 5 * 60000 - 20 * 66;
    G.resume();
    t.check("coming back counts the real time away for hunger and growth, and says so", near(T().fish[0].fed, fedAt - 2 / 12) && /^away 2h 00m: \+12 shells/.test(g.row(SAYS)) && T().shells === 19 && g.peek().timer !== null && T().fish.length === 2, g.row(SAYS));
    t.check("but the fish are where they were: nobody leapt", JSON.stringify(T().fish.map((f) => [f.x, f.y, f.dir])) + JSON.stringify(T().flakes) === places);
    G.pause();
    T().flakes.length = 0;                             // (so that nobody gets a bite the moment it is back)
    t.clock.now += 30 * DAY * 1000;
    G.resume();
    t.check("a month's pause counts as three days: hungry, murky, sulking, and all still there", T().fish.length === 2 && T().fish.every((f) => f.fed === 0 && R.isSulking(T(), f)) && T().clean === 0 && /^away 72h 00m/.test(g.row(SAYS)) && /^water 0% clear: murky +2 sulking$/.test(g.row(1)) && T().shells >= 19 && T().shells < 80, g.row(SAYS));
    g.tap("c"); g.tap("f"); g.go(20000);
    t.check("cleaned and fed, they perk up again", T().fish.every((f) => !R.isSulking(T(), f)) && /all content|peckish/.test(g.row(1)), g.row(1));
  }
  {
    put([[0, 0.9, 0.2], [2, 0.8, 1], [3, 0.7, 0.4]], { shells: 55, pick: 2, clean: 0.9 });
    g.go(300);
    G.pause();
    const was = R.toSave(T());
    G.stop();
    const saved = JSON.parse(t.store.tankKeeperTank_v1);
    t.clock.now += HOUR * 1000;
    g = t.open(G);
    const now = R.toSave(T());
    t.check("everything is saved (tankKeeperTank_v1)", saved.v === 1 && saved.shells === 55 && saved.fish.length === 3 && saved.pick === 2 && saved.last === was.last && JSON.stringify(saved) === JSON.stringify(was));
    t.check("pause, close and reopen an hour later: nothing lost, one hour of hunger, the same fish", now.fish.length === 3 && now.fish.every((f, i) => f.kind === was.fish[i].kind && near(f.fed, was.fish[i].fed - 1 / 12) && f.growth >= was.fish[i].growth && f.x === was.fish[i].x) && now.shells === 55 + 9 && now.pick === 2 && /^away 1h 00m: \+9 shells/.test(g.row(SAYS)) && !/PAUSED/.test(g.row(SAYS)) && g.peek().timer !== null, g.row(SAYS) + " shells " + now.shells);
    g.go(10100);
    t.check("it is saved now and then while open", JSON.parse(t.store.tankKeeperTank_v1).last > now.last);
    G.stop();
  }
  {
    // A fresh tank, opened once and then left for an hour, a day and a month.
    const leave = (ms_) => { t.wipe(); const first = t.open(G); first.go(200); G.stop(); t.clock.now += ms_; return t.open(G); };
    let h = leave(HOUR * 1000);
    const hour = h.peek().T.fish.length === 2 && h.peek().T.shells === 16 && /^away 1h 00m: \+6 shells$/.test(h.row(SAYS).trimEnd()) && /2 peckish$/.test(h.row(1)) && /^water 9[78]% clear /.test(h.row(1));
    G.stop();
    h = leave(DAY * 1000);
    const dayT = h.peek().T;
    const day = dayT.fish.length === 2 && dayT.shells >= 30 && dayT.shells <= 34 && /^away 24h 00m: \+2\d shells, 2 grew up$/.test(h.row(SAYS).trimEnd()) && /^water 4\d% clear +2 sulking$/.test(h.row(1));
    G.stop();
    h = leave(30 * DAY * 1000);
    const monthT = h.peek().T;
    const month = monthT.fish.length === 2 && monthT.shells === dayT.shells && /^away 72h 00m: \+2\d shells, 2 grew up$/.test(h.row(SAYS).trimEnd()) && /^water 0% clear: murky +2 sulking$/.test(h.row(1)) && monthT.fish.every((f) => f.fed === 0 && f.growth === 1);
    t.check("closed for an hour: a few shells, a little hunger", hour, h.row(SAYS));
    t.check("closed for a day: hungry and sulking, but grown and all there", day, "shells " + dayT.shells);
    t.check("closed for a month: the same as three days, and no worse", month, h.row(SAYS) + " / " + h.row(1));
    h.tap("c"); h.tap("space"); h.tap("space"); h.go(20000);
    t.check("and one clean and one feed later the tank is happy again", h.peek().T.clean > 0.9 && h.peek().T.fish.length === 2 && h.peek().T.fish.every((f) => f.fed > 0.6 && !R.isSulking(h.peek().T, f)) && /all content$/.test(h.row(1)), h.row(1));
    G.stop();
    // The clock put back: the save is from "the future".
    t.clock.now -= 40 * DAY * 1000;
    h = t.open(G);
    t.check("if the clock has gone backwards nothing is counted and nothing breaks", h.peek().T.fish.length === 2 && h.peek().T.last === t.clock.now && !/^away/.test(h.row(SAYS)));
    G.stop();
    t.clock.now += 40 * DAY * 1000;
  }
  {
    const bad = ["", "null", "7", '"tank"', "{", "[]", "{}", '{"fish":7}', '{"fish":[]}', '{"fish":[{"kind":44}],"shells":900}', '{"v":1,"shells":"x","fish":[null]}'];
    let ok = true, why = "";
    bad.forEach((text) => {
      t.store.tankKeeperTank_v1 = text;
      try {
        const h = t.open(G), tk = h.peek().T;
        if (tk.fish.length !== 2 || tk.shells !== 10 || tk.clean !== 1 || !/shells 10  fish 2 of 12$/.test(h.row(0)) || !h.rows().every((r) => r.length === 50)) { ok = false; why = text; }
        h.go(200);
        G.stop();
      } catch (e) { ok = false; why = text + " " + e; }
    });
    t.check("a damaged save does no harm: a fresh small tank is given", ok, why);
    t.wipe();
  }
  {
    g = t.open(G);
    g.tap("f");
    const root = g.root, tick = g.peek().tick;
    G.stop();
    const was = JSON.stringify(R.toSave(g.peek().T)), store = JSON.stringify(t.store);
    let threw = false;
    try { t.clock.now += 5000; tick(); tick(); G.key("f"); G.key("a"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
    t.check("stop leaves nothing running: no timer, no screen, and a late tick does nothing", g.peek().timer === null && g.peek().screen === null && root.children.length === 0 && !threw && JSON.stringify(R.toSave(g.peek().T)) === was && JSON.stringify(t.store) === store);
    t.wipe();
  }
};
