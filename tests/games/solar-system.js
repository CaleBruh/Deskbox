// The checks for Solar System.
//
//   node --experimental-vm-modules --no-warnings tests/game.js solar-system
module.exports = async function (t) {
  const { solarSystem: G } = await t.load("arcade/games/solar-system.js");
  const R = G.rules;
  const { WIDE, HIGH, CX, CY, ORBITS, WORLDS } = R;
  const milliseconds = (from) => Number(process.hrtime.bigint() - from) / 1e6;
  const CELL_W = 6.6, CELL_H = 13;       // the size of one character on screen, in points
  const planetOn = (orbit, phase) => ({ world: orbit, orbit, phase, moons: [] });
  // A system with every orbit taken and every planet with both its moons.
  const fullSystem = (seed) => {
    const rng = t.seeded(seed), S = R.emptySystem();
    for (let i = 0; i < R.MOST_PLANETS; i++) { R.addPlanet(S, rng); R.addMoon(S, rng); R.addMoon(S, rng); }
    return S;
  };
  const places = (S) => R.placed(S).map((b) => b.col + "," + b.row).join(" ");

  // ------------------------------------------------------------ the rules
  t.section("Solar System: the rules");
  const years = ORBITS.map((r, i) => R.yearOf(i));
  t.check("there are six orbits, each further from the sun than the last", ORBITS.length === 6 && R.MOST_PLANETS === 6 && ORBITS.every((r, i) => r > 0 && (i === 0 || r > ORBITS[i - 1])));
  t.check("a year is a whole number of days, and outer planets take longer: " + years.join(", "), years[0] === R.YEAR_ONE && years.every((y, i) => Number.isInteger(y) && (i === 0 || y > years[i - 1])));
  t.check("the years follow the real rule: twice as far out is nearly three times as long", years.every((y, i) => Math.abs(y - R.YEAR_ONE * Math.pow(ORBITS[i] / ORBITS[0], 1.5)) <= 0.5));

  // One year later, in the same place.
  {
    let worst = 0, cellsSame = true, tries = 0, earlier = 0, opposite = true;
    for (let orbit = 0; orbit < ORBITS.length; orbit++) {
      for (const phase of [0, 0.1, 0.37, 0.5, 0.81, 0.999]) {
        for (const day of [0, 1, 17.25, 400, 12345, 999999]) {
          const planet = planetOn(orbit, phase), year = R.yearOf(orbit);
          const a = R.planetPlace(planet, day), b = R.planetPlace(planet, day + year), far = R.planetPlace(planet, day + year / 2);
          worst = Math.max(worst, Math.abs(a.x - b.x), Math.abs(a.y - b.y));
          const ca = R.cellOf(a), cb = R.cellOf(b);
          if (ca.col !== cb.col || ca.row !== cb.row) cellsSame = false;
          // Half a year on it is straight across the sun.
          if (Math.abs(far.x - (2 * CX - a.x)) > 1e-6 || Math.abs(far.y - (2 * CY - a.y)) > 1e-6) opposite = false;
          tries++;
        }
        // Before the year is up it has not been back.
        const planet = planetOn(orbit, phase), start = R.planetPlace(planet, 0);
        for (let d = 1; d < R.yearOf(orbit); d++) {
          const now = R.planetPlace(planet, d);
          if (Math.hypot((now.x - start.x) * CELL_W, (now.y - start.y) * CELL_H) < 0.5) earlier++;
        }
      }
    }
    t.check("a planet is back where it started after exactly one of its years (" + tries + " tries, off by at most " + worst.toExponential(1) + " of a cell)", worst < 1e-6 && cellsSame);
    t.check("and never before the year is up", earlier === 0, earlier + " early returns");
    t.check("half a year on it is on the far side of the sun", opposite);
  }

  // The same, by letting the days go by one at a time.
  {
    let fine = true, note = "";
    for (let orbit = 0; orbit < ORBITS.length; orbit++) {
      const S = R.emptySystem();
      S.planets.push(planetOn(orbit, 0.123));
      const start = places(S), seen = new Set([start]);
      for (let d = 0; d < R.yearOf(orbit); d++) { R.advance(S, 1); seen.add(places(S)); }
      if (places(S) !== start || S.day !== R.yearOf(orbit) || seen.size < 10) { fine = false; note += " orbit " + orbit + ": " + start + " then " + places(S) + ", " + seen.size + " cells"; }
    }
    t.check("stepping a day at a time for one year brings each planet round to the same cell", fine, note);
  }

  // Inner planets move faster.
  {
    const turned = ORBITS.map((r, orbit) => {
      const planet = planetOn(orbit, 0), a = R.planetPlace(planet, 0), b = R.planetPlace(planet, 5);
      return Math.hypot((b.x - a.x) * CELL_W, (b.y - a.y) * CELL_H);
    });
    t.check("an inner planet travels further in five days than an outer one", turned.every((d, i) => i === 0 || d < turned[i - 1]), turned.map((d) => d.toFixed(1)).join(" "));
  }

  // Round orbits.
  {
    let worst = 0;
    ORBITS.forEach((r, orbit) => {
      const planet = planetOn(orbit, 0), far = [];
      for (let d = 0; d < R.yearOf(orbit); d++) {
        const at = R.planetPlace(planet, d);
        far.push(Math.hypot((at.x - CX) * CELL_W, (at.y - CY) * CELL_H));
      }
      worst = Math.max(worst, Math.max(...far) / Math.min(...far));
    });
    t.check("on screen an orbit is round: its widest is only " + ((worst - 1) * 100).toFixed(1) + " percent more than its narrowest", worst < 1.03, String(worst));
    t.check("without allowing for the tall characters it would be twice as wide as high", R.ASPECT === 2 && Math.abs(R.planetPlace(planetOn(5, 0), 0).x - CX - 2 * ORBITS[5]) < 1e-9 && Math.abs(R.planetPlace(planetOn(5, 0.25), 0).y - (CY - ORBITS[5])) < 1e-9);
  }

  // Nothing leaves the box.
  {
    const S = fullSystem("box");
    const rng = t.seeded("days");
    let out = 0, looked = 0, minCol = 99, maxCol = -1, minRow = 99, maxRow = -1;
    const look = () => {
      R.placed(S).forEach((b) => {
        looked++;
        // The marks round the chosen one sit a column to each side.
        if (b.col - 1 < 0 || b.col + 1 >= WIDE || b.row < 0 || b.row >= HIGH) out++;
        minCol = Math.min(minCol, b.col); maxCol = Math.max(maxCol, b.col); minRow = Math.min(minRow, b.row); maxRow = Math.max(maxRow, b.row);
      });
    };
    for (let i = 0; i < 4000; i++) { S.day = rng.next() * (i % 4 === 0 ? 1e11 : 5000); look(); }
    // And at every speed, a thirtieth of a second at a time.
    S.day = 0;
    for (let speed = 0; speed < R.SPEEDS.length; speed++) { S.speed = speed; for (let i = 0; i < 1500; i++) { R.step(S, 0.033); look(); } }
    t.check("nothing is ever outside the box, at any speed or on any day (" + looked + " places looked at)", out === 0, out + " outside");
    t.check("the planets and moons use columns " + minCol + " to " + maxCol + " and rows " + minRow + " to " + maxRow + " of the 50 by 21 box", minCol >= 1 && maxCol <= 48 && minRow >= 0 && maxRow <= 20 && maxRow - minRow >= 18);
    const dots = ORBITS.map((r, orbit) => R.trail(orbit));
    t.check("the dotted orbits are inside the box too, and bigger orbits have more dots", dots.every((d, i) => d.length >= 8 && d.every((c) => c.col >= 0 && c.col < WIDE && c.row >= 0 && c.row < HIGH) && (i === 0 || d.length > dots[i - 1].length)), dots.map((d) => d.length).join(" "));
  }

  // How many there can be.
  {
    const rng = t.seeded("many");
    const S = R.emptySystem();
    t.check("with no planet there is nothing to choose, no moon to add and nothing to remove", R.chosenBody(S) === null && R.addMoon(S, rng) === null && R.removeChosen(S) === null && R.bodies(S).length === 0);
    const added = [];
    for (let i = 0; i < 9; i++) added.push(R.addPlanet(S, rng));
    t.check("at most six planets: a seventh is refused", S.planets.length === 6 && added.slice(0, 6).every((p) => p) && added.slice(6).every((p) => p === null));
    t.check("each new planet takes the next free orbit, counting from the sun", S.planets.map((p) => p.orbit).join("") === "012345");
    t.check("each planet has a name and a character of its own", new Set(S.planets.map((p) => p.world)).size === 6 && S.planets.map((p) => WORLDS[p.world].name).join(" ") === "Brask Ollumi Tessiv Quindle Yuvari Ebbet");
    let refused = 0;
    S.planets.forEach((planet) => { R.chooseBody(S, planet, null); for (let i = 0; i < 4; i++) if (R.addMoon(S, rng) === null) refused++; });
    t.check("at most two moons for each planet: a third is refused", R.moonCount(S) === 12 && S.planets.every((p) => p.moons.length === 2) && refused === 12);

    // Moons.
    let worst = 0, cellsFar = 0, back = 0;
    for (let i = 0; i < 3000; i++) {
      S.day = i * 7.31;
      S.planets.forEach((planet) => planet.moons.forEach((moon) => {
        const p = R.planetPlace(planet, S.day), m = R.moonPlace(planet, moon, S.day);
        const far = Math.hypot((m.x - p.x) / R.ASPECT, m.y - p.y);
        worst = Math.max(worst, Math.abs(far - R.MOON_ORBITS[moon.slot]));
        const pc = R.cellOf(p), mc = R.cellOf(m);
        if (Math.abs(pc.col - mc.col) > 3 || Math.abs(pc.row - mc.row) > 2) cellsFar++;
        const later = R.moonPlace(planet, moon, S.day + R.MOON_YEARS[moon.slot]), laterP = R.planetPlace(planet, S.day + R.MOON_YEARS[moon.slot]);
        back = Math.max(back, Math.abs((later.x - laterP.x) - (m.x - p.x)), Math.abs((later.y - laterP.y) - (m.y - p.y)));
      }));
    }
    t.check("a moon stays near its planet: never more than 3 columns or 2 rows away", cellsFar === 0 && worst < 1e-9, cellsFar + " " + worst);
    t.check("a moon circles its planet: it is back on the same side after " + R.MOON_YEARS.join(" or ") + " days", back < 1e-6 && R.MOON_YEARS[1] > R.MOON_YEARS[0] && R.MOON_ORBITS[1] > R.MOON_ORBITS[0], String(back));

    // Choosing.
    S.chosen = 0;
    const order = R.bodies(S).map((b) => b.p + ":" + b.m).join(" ");
    t.check("the list goes planet, its moons, next planet", order.startsWith("0:-1 0:0 0:1 1:-1 1:0 1:1 2:-1") && R.bodies(S).length === 18);
    R.chooseNext(S, -1);
    const last = S.chosen;
    R.chooseNext(S, 1);
    t.check("choosing goes round at both ends", last === 17 && S.chosen === 0);
    R.chooseNext(S, 1);
    t.check("a moon is named after its planet", R.bodyName(S, R.chosenBody(S)) === "Brask I" && R.bodyName(S, R.chosenBody(Object.assign(S, { chosen: 2 }))) === "Brask II");

    // Removing.
    S.chosen = 1;
    const outer = S.planets[0].moons[1];
    t.check("removing a moon takes just that moon, and the choice goes to its planet", R.removeChosen(S) === "Brask I" && S.planets[0].moons.length === 1 && S.planets[0].moons[0] === outer && S.chosen === 0 && R.moonCount(S) === 11);
    R.chooseBody(S, S.planets[2], null);
    const gone = R.removeChosen(S);
    t.check("removing a planet takes its moons with it", gone === "Tessiv" && S.planets.length === 5 && R.moonCount(S) === 9 && R.chosenBody(S).planet.orbit === 3 && R.chosenBody(S).moon === null);
    const again = R.addPlanet(S, rng);
    t.check("the next planet added fills the gap, with the first name not in use", again.orbit === 2 && WORLDS[again.world].name === "Tessiv" && S.planets.map((p) => p.orbit).join("") === "012345" && R.chosenBody(S).planet === again);
    R.chooseBody(S, S.planets[5], null);
    R.removeChosen(S);
    t.check("removing the outermost leaves the choice on the new outermost", S.planets.length === 5 && R.chosenBody(S).planet === S.planets[4]);
  }

  // A new planet appears at a chance place, whatever the day.
  {
    const S = R.emptySystem();
    S.day = 98765.4;
    const planet = R.addPlanet(S, { next: () => 0.25 });
    const at = R.planetPlace(planet, S.day);
    t.check("a planet added late still starts where chance puts it", Math.abs(at.x - CX) < 1e-6 && Math.abs(at.y - (CY - ORBITS[0])) < 1e-6, JSON.stringify(at));
  }

  // Time.
  {
    const S = fullSystem("time");
    S.speed = 0; R.step(S, 2);
    const slow = S.day;
    S.day = 0; S.speed = R.SPEEDS.length - 1; R.step(S, 2);
    const fast = S.day;
    S.held = true; R.step(S, 100);
    t.check("time goes at the chosen speed, and not at all while stopped", slow === 2 * R.SPEEDS[0] && fast === 2 * R.SPEEDS[R.SPEEDS.length - 1] && S.day === fast && R.SPEEDS.every((v, i) => i === 0 || v > R.SPEEDS[i - 1]));
  }

  // The names.
  t.check("the planets have eight different made-up names, characters and colours",
    WORLDS.length === 8 && new Set(WORLDS.map((w) => w.name)).size === 8 && new Set(WORLDS.map((w) => w.glyph)).size === 8 && new Set(WORLDS.map((w) => w.colour)).size === 8
    && WORLDS.every((w) => /^[A-Z][a-z]{3,6}$/.test(w.name) && /^[a-zA-Z0-9]$/.test(w.glyph) && /^#[0-9a-f]{6}$/.test(w.colour)));

  // Saving.
  {
    const S = fullSystem("save");
    S.day = 4321.75; S.speed = 5; S.held = true; S.chosen = 7;
    const back = R.tidy(JSON.parse(JSON.stringify(R.toSave(S))));
    t.check("a saved system comes back with every planet and moon where it was", back !== null && places(back) === places(S) && back.day === S.day && back.speed === 5 && back.held === true && back.chosen === 7 && R.moonCount(back) === 12);
    t.check("something that is not a system is refused", [null, 5, "text", [], {}, { planets: "six" }, { planets: null }].every((b) => R.tidy(b) === null));
    const odd = R.tidy({
      day: -5, speed: 99, held: "yes", chosen: 40,
      planets: [
        { world: 0, orbit: 3, phase: 0.5, moons: [{ slot: 1, phase: 0.2 }, { slot: 1, phase: 0.3 }, { slot: 7, phase: 0 }, null, "moon", { slot: 0, phase: "x" }] },
        { world: 1, orbit: 3, phase: 0.1 },               // the same orbit again
        { world: 0, orbit: 4, phase: 0.1 },               // the same name again
        { world: 2, orbit: 9, phase: 0.1 }, { world: 44, orbit: 1 }, { world: 3, orbit: 1.5 }, null, 7, "planet",
        { world: 4, orbit: 0, phase: 1e99, moons: "many" }, { world: 5, orbit: 1, phase: -0.25 },
      ],
    });
    t.check("a save with silly things in it keeps what makes sense and drops the rest",
      odd !== null && odd.day === 0 && odd.speed === R.SPEED_AT_FIRST && odd.held === false && odd.chosen === 0
      && odd.planets.map((p) => p.orbit + ":" + p.world).join(" ") === "0:4 1:5 3:0" && odd.planets[2].moons.map((m) => m.slot).join("") === "01"
      && odd.planets.every((p) => p.phase >= 0 && p.phase < 1) && odd.planets[1].phase === 0.75 && odd.planets[2].moons[0].phase === 0, JSON.stringify(odd));
    const empty = R.tidy({ planets: [] });
    t.check("a system with no planets left is a fair save", empty !== null && empty.planets.length === 0 && R.placed(empty).length === 0);
    const first = R.newSystem(t.seeded("first"));
    t.check("the first system has four planets and three moons, with the innermost chosen", first.planets.length === 4 && R.moonCount(first) === 3 && R.chosenBody(first).planet === first.planets[0] && !first.held && first.day === 0);
  }

  // How long a step takes.
  {
    const S = fullSystem("speed");
    const began = process.hrtime.bigint();
    let sum = 0;
    for (let i = 0; i < 20000; i++) { R.step(S, 0.033); sum += R.placed(S).length; }
    const each = milliseconds(began) / 20000;
    t.check("one step, with working out where all 18 bodies are, takes " + each.toFixed(4) + " ms on average (well under 2 ms)", each < 1 && sum === 18 * 20000, each.toFixed(4));
  }

  // ------------------------------------------------------------- the game
  t.section("Solar System: on the screen");
  t.wipe();
  let g = t.open(G);
  const S = () => g.peek().S;
  const TOP = 3, SAYS = 24, BUTTONS = 25;
  const box = () => g.rows().slice(TOP, TOP + HIGH);
  t.check("it is 26 rows of 50", G.rows === 26 && g.rows().length === 26 && g.rows().every((r) => r.length === 50));
  t.check("the name and the day are on the status line", g.row(0) === "SOLAR SYSTEM" + " ".repeat(33) + "day 0", g.row(0));
  t.check("the sun is in the middle of the box, in yellow", g.row(TOP + CY).slice(CX - 1, CX + 2) === "(@)" && g.look(CX, TOP + CY) === "#ffd84d");
  t.check("it opens with four planets and three moons", S().planets.length === 4 && R.moonCount(S()) === 3 && g.row(2).startsWith("4 of 6 planets, 3 moons") && g.row(2).endsWith("10 days a second"));
  t.check("the chosen planet's name and year are shown", g.row(1).startsWith("o Brask") && g.row(1).endsWith("its year is 80 days") && g.look(0, 1) === WORLDS[0].colour, g.row(1));
  {
    const all = R.placed(S());
    const drawn = all.filter((b) => !b.moon).every((b) => g.row(TOP + b.row)[b.col] === WORLDS[b.planet.world].glyph && g.look(b.col, TOP + b.row) === WORLDS[b.planet.world].colour);
    t.check("each planet is drawn in its place with its own character and colour", drawn);
    const first = all[0];
    // (A moon passing through may sit on top of a mark, so allow for that.)
    const taken = (col) => all.some((b) => b.row === first.row && b.col === col);
    const line = g.row(TOP + first.row);
    t.check("the chosen one has marks round it", line[first.col] === "o" && (line[first.col - 1] === "[" || taken(first.col - 1)) && (line[first.col + 1] === "]" || taken(first.col + 1)), line);
    let dots = 0, dim = true;
    R.trail(0).forEach((c) => { if (g.row(TOP + c.row)[c.col] === ".") { dots++; if (g.look(c.col, TOP + c.row) !== true) dim = false; } });
    const unused = R.trail(5).filter((c) => g.row(TOP + c.row)[c.col] === ".").length;
    t.check("a dim dotted trail shows each orbit in use, and none for an empty orbit", dots >= 6 && dim && unused === 0, dots + " " + unused);
  }
  {
    const was = places(S());
    g.go(1000);
    t.check("time starts at once: ten days go by in the first second", Math.abs(S().day - 10) < 0.5 && /day (9|10)$/.test(g.row(0)), g.row(0));
    g.go(4000);
    t.check("and the planets have moved", places(S()) !== was);
  }

  t.section("Solar System: keys and mouse");
  {
    g.tap("right");
    t.check("right chooses the next planet out", S().chosen === 1 && g.row(1).startsWith("O Ollumi") && g.row(1).endsWith("its year is 170 days"));
    g.tap("right"); g.tap("right");
    t.check("then a moon, with the planet it goes round", g.row(1).startsWith("* Tessiv I") && g.row(1).endsWith("goes round Tessiv in 16 days"), g.row(1));
    for (let i = 0; i < 4; i++) g.tap("left");
    t.check("left goes back, and round the end", S().chosen === 6 && g.row(1).startsWith("* Quindle II") && g.row(1).endsWith("goes round Quindle in 36 days"), g.row(1));
    g.tap("up");
    t.check("up speeds time up", S().speed === 4 && g.row(2).endsWith("20 days a second") && g.row(SAYS).startsWith("20 days a second"));
    g.tap("up"); g.tap("up"); g.tap("up");
    t.check("up to 40 days a second and no more", S().speed === 5 && g.row(2).endsWith("40 days a second") && g.row(SAYS).startsWith("time cannot go any faster"));
    let before = S().day;
    g.go(1000);
    t.check("at that speed forty days go by in a second", Math.abs(S().day - before - 40) < 1.5, String(S().day - before));
    for (let i = 0; i < 8; i++) g.tap("down");
    t.check("down slows it to one day a second and no less", S().speed === 0 && g.row(2).endsWith("1 day a second") && g.row(SAYS).startsWith("time cannot go any slower"));
    before = S().day;
    g.go(2000);
    t.check("at that speed two days go by in two seconds", Math.abs(S().day - before - 2) < 0.1);

    // Space.
    g.tap("space");
    before = S().day;
    const was = places(S());
    t.check("Space stops time, and the timer with it", S().held && g.peek().timer === null && g.row(2).endsWith("time is stopped") && g.row(SAYS).startsWith("time is stopped. Space starts it again") && g.row(BUTTONS).startsWith("[go]"));
    g.go(5000);
    t.check("nothing moves while time is stopped", S().day === before && places(S()) === was);
    G.key("space"); G.key("space"); G.key("space");
    t.check("Space again starts it; a key held down counts once", !S().held && g.peek().timer !== null && g.row(BUTTONS).startsWith("[stop]"));
    G.keyUp("space");
    g.go(1000);
    t.check("and time carries on from the same day", Math.abs(S().day - before - 1) < 0.1);

    // Adding and removing.
    g.tap("a");
    t.check("A adds a planet on the next free orbit and chooses it", S().planets.length === 5 && R.chosenBody(S()).planet.orbit === 4 && g.row(1).startsWith("e Yuvari") && g.row(SAYS).trimEnd() === "Yuvari joins: 546 days to its year", g.row(SAYS));
    g.tap("m");
    t.check("M gives the chosen planet a moon", S().planets[4].moons.length === 1 && g.row(SAYS).startsWith("Yuvari has a new moon") && g.row(2).startsWith("5 of 6 planets, 4 moons"));
    g.tap("m"); g.tap("m");
    t.check("and a second, but not a third", S().planets[4].moons.length === 2 && g.row(SAYS).startsWith("Yuvari has its 2 moons already"));
    g.tap("p"); g.tap("a");
    t.check("a seventh planet is refused", S().planets.length === 6 && g.row(SAYS).startsWith("all 6 orbits are taken"));
    g.tap("x");
    t.check("X removes the chosen planet", S().planets.length === 5 && g.row(SAYS).startsWith("Ebbet is gone") && g.row(1).startsWith("e Yuvari"));
    g.tap("right"); g.tap("r");
    t.check("or the chosen moon", S().planets[4].moons.length === 1 && g.row(SAYS).startsWith("Yuvari I is gone") && g.row(1).startsWith("e Yuvari"));
    const saved = JSON.stringify(R.toSave(S()));
    ["enter", "z", "q", "5", "0", "s"].forEach((k) => g.tap(k));
    t.check("other keys do nothing", JSON.stringify(R.toSave(S())).replace(/"day":[^,]*/, "") === saved.replace(/"day":[^,]*/, ""));
    for (let i = 0; i < 9; i++) g.tap("x");
    t.check("with everything removed it says so, and the sun is still there", S().planets.length === 0 && g.row(1).startsWith("no planets: press A to add one") && g.row(SAYS).startsWith("there is nothing to remove")
      && box().join("").replace(/ /g, "") === "(@)" && g.row(2).startsWith("0 of 6 planets, 0 moons"));
    g.tap("left"); g.tap("right"); g.tap("m");
    t.check("choosing and adding a moon with no planets does no harm", S().chosen === 0 && g.row(SAYS).startsWith("add a planet first"));
    g.go(500);
  }

  // The mouse.
  {
    const word = (w) => g.row(BUTTONS).indexOf(w);
    g.click(word("planet") + 1, BUTTONS); g.click(word("planet") + 5, BUTTONS); g.click(word("planet"), BUTTONS);
    t.check("the planet button adds planets", S().planets.length === 3);
    g.click(word("moon"), BUTTONS); g.click(word("moon") + 3, BUTTONS);
    t.check("the moon button adds moons", S().planets[2].moons.length === 2);
    const all = R.placed(S());
    g.click(all[0].col, TOP + all[0].row);
    t.check("a click on a planet chooses it", S().chosen === 0 && g.row(1).startsWith("o Brask"));
    g.click(1, TOP); g.click(48, TOP + HIGH - 1);
    t.check("a click on empty space leaves the choice alone", S().chosen === 0);
    g.click(all[1].col, TOP + all[1].row);
    g.click(word("remove") + 2, BUTTONS);
    t.check("the remove button removes the chosen one", S().planets.length === 2 && S().planets.map((p) => p.orbit).join("") === "02");
    g.click(word("faster"), BUTTONS);
    const sped = S().speed;
    g.click(word("slower") + 5, BUTTONS); g.click(word("slower"), BUTTONS);
    t.check("the faster and slower buttons work", sped === 1 && S().speed === 0);
    g.click(1, BUTTONS);
    const held = S().held && g.peek().timer === null;
    g.click(2, BUTTONS);
    t.check("the stop button stops time and starts it again", held && !S().held && g.peek().timer !== null);
    const widths = {};
    for (let c = 0; c < 50; c++) { const name = g.peek().screen.areaAt(c, BUTTONS); if (name) widths[name] = (widths[name] || 0) + 1; }
    g.tap("space");
    const goWide = [0, 1, 2, 3, 4].filter((c) => g.peek().screen.areaAt(c, BUTTONS) === "hold").length;
    g.tap("space");
    t.check("there are six buttons, each at least 4 characters wide", Object.keys(widths).length === 6 && Object.keys(widths).every((k) => widths[k] >= 4) && goWide === 4, JSON.stringify(widths));
  }

  // The longest things that can be shown.
  {
    while (S().planets.length < 6) g.tap("a");
    S().planets.forEach((planet) => { R.chooseBody(S(), planet, null); g.tap("m"); g.tap("m"); });
    S().day = 999999999999.5;
    R.chooseBody(S(), S().planets[3], S().planets[3].moons[1]);
    g.tap("s");
    g.click(49, 0);
    t.check("the longest values fit their rows", g.row(0) === "SOLAR SYSTEM" + " ".repeat(22) + "day 999999999999" && g.row(1) === "* Quindle II" + " ".repeat(9) + "goes round Quindle in 36 days"
      && g.row(2).startsWith("6 of 6 planets, 12 moons  "), g.rows().slice(0, 3).join(" / "));
    let widest = 0;
    S().planets.forEach((planet) => { R.chooseBody(S(), planet, null); g.click(49, 0); widest = Math.max(widest, g.row(1).trim().replace(/ {2,}/, " ").length); });
    t.clock.now += 5000; g.click(49, 0);
    t.check("the hint fits its row, and so does every planet's line", g.row(SAYS).trimEnd() === "left and right choose. up and down change speed" && widest <= 40, String(widest));
    S().day = 100;
  }

  // The whole picture, at every speed.
  {
    let fine = true, note = "", ticks = 0;
    const began = process.hrtime.bigint();
    for (let speed = 0; speed < R.SPEEDS.length; speed++) {
      S().speed = speed;
      for (let i = 0; i < 400; i++) {
        t.clock.now += 30; g.peek().tick(); ticks++;
        const rows = g.rows();
        const inBox = rows.slice(TOP, TOP + HIGH).join("").replace(/[ .]/g, "").length;
        // Outside the box there is only the status rows, the hint and the buttons.
        if (!rows[0].startsWith("SOLAR SYSTEM") || !rows[2].startsWith("6 of 6 planets, 12 moons") || !rows[SAYS].startsWith("left and right") || !rows[BUTTONS].startsWith("[stop]  add planet moon   remove")) { fine = false; note = rows[0] + "/" + rows[SAYS]; }
        if (rows.some((r) => r.length !== 50) || inBox < 9 || inBox > 23) { fine = false; note = "in the box: " + inBox; }
      }
    }
    const each = milliseconds(began) / ticks;
    t.check("with every orbit and moon in use the picture stays in its box at every speed", fine, note);
    t.check("a tick with its drawing takes " + each.toFixed(4) + " ms on average", each < 2, each.toFixed(4));
    S().speed = 3;
  }

  t.section("Solar System: time, pausing and saving");
  {
    const before = S().day;
    t.clock.now += 60 * 1000;
    g.peek().tick();
    t.check("after a stall it does not leap ahead", S().day - before <= 1.01, String(S().day - before));
  }
  {
    g.go(700);
    G.pause();
    const day = S().day, was = places(S());
    t.check("pausing stops the timer and says so", g.peek().timer === null && g.peek().view.paused && g.row(SAYS).startsWith("waiting for you to come back"));
    t.check("pausing saves the system", JSON.parse(t.store.solarSystemState_v1).day === day && JSON.parse(t.store.solarSystemState_v1).planets.length === 6);
    for (let i = 0; i < 50; i++) { t.clock.now += 30; g.peek().tick(); }
    t.clock.now += 3 * 60 * 60 * 1000;   // three hours away
    for (let i = 0; i < 50; i++) { t.clock.now += 30; g.peek().tick(); }
    g.tap("x"); g.tap("space"); g.tap("up"); g.click(g.row(BUTTONS).indexOf("remove"), BUTTONS); g.click(R.placed(S())[5].col, TOP + R.placed(S())[5].row);
    t.check("nothing moves during a long pause, and keys and clicks wait", S().day === day && places(S()) === was && S().planets.length === 6 && !S().held && S().speed === 3);
    G.resume();
    g.peek().tick();
    t.check("coming back does not jump ahead", g.peek().timer !== null && !g.peek().view.paused && S().day === day && places(S()) === was);
    g.go(1000);
    t.check("then it carries on", Math.abs(S().day - day - 10) < 0.5 && !g.row(SAYS).startsWith("waiting"));

    // Time stopped by the player, then away and back.
    g.tap("space");
    G.pause(); t.clock.now += 60000; G.resume();
    t.check("time that was stopped stays stopped when you come back", S().held && g.peek().timer === null && g.row(SAYS).startsWith("time is stopped"));
    g.tap("space");

    // Pause, close, open again.
    S().speed = 5; R.chooseBody(S(), S().planets[4], null);
    g.go(300);
    G.pause();
    const kept = places(S()), keptDay = S().day;
    t.clock.now += 10 * 60 * 1000;
    G.stop();
    t.clock.now += 10 * 60 * 1000;
    g = t.open(G);
    t.check("pause, close and reopen: every planet and moon is where it was", places(S()) === kept && S().day === keptDay && S().planets.length === 6 && R.moonCount(S()) === 12);
    t.check("and so are the speed and the choice", S().speed === 5 && R.chosenBody(S()).planet.orbit === 4 && g.row(1).startsWith("e Yuvari") && g.row(2).endsWith("40 days a second"));
    t.check("and it is running again", g.peek().timer !== null && !g.peek().view.paused);
    g.go(1000);
    t.check("it carries on from there", Math.abs(S().day - keptDay - 40) < 1.5);

    // Closed while time was stopped.
    g.tap("space");
    const stoppedAt = S().day;
    G.stop();
    t.clock.now += 60 * 60 * 1000;
    g = t.open(G);
    t.check("closed with time stopped, it opens with time still stopped on the same day", S().held && S().day === stoppedAt && g.peek().timer === null && g.row(BUTTONS).startsWith("[go]"));
    g.tap("space");
    g.go(500);
    t.check("and Space starts it", S().day > stoppedAt && g.peek().timer !== null);
  }

  // Closing.
  {
    const pre = g.root.children[0];
    G.stop();
    const saved = t.store.solarSystemState_v1;
    t.check("closing leaves nothing running", g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0 && Object.keys(pre.listeners).length === 0);
    for (let i = 0; i < 20; i++) { t.clock.now += 30; g.peek().tick(); }
    G.key("space"); G.keyUp("space"); G.key("a"); G.keyUp("a"); G.pause(); G.resume(); G.stop();
    t.check("and nothing happens after that, whatever is pressed", t.store.solarSystemState_v1 === saved && g.peek().timer === null);
    t.check("it saves under solarSystemState_v1 and nowhere else", Object.keys(t.store).sort().join(",") === "arcadeKeys_v1,solarSystemState_v1", Object.keys(t.store).join(","));
  }

  // Damaged saves.
  {
    const tries = ["{not json", '"text"', "42", "null", "[]", '{"planets":"none"}', '{"day":5}'];
    let fine = true, note = "";
    tries.forEach((text) => {
      t.store.solarSystemState_v1 = text;
      try {
        const h = t.open(G);
        if (h.rows().length !== 26 || h.peek().S.planets.length !== 4 || h.peek().S.day !== 0 || h.peek().timer === null) { fine = false; note = text; }
        h.go(300);
        G.stop();
      } catch (e) { fine = false; note = text + " " + e; }
    });
    t.check("a damaged save does no harm: the first system is made again", fine, note);
    t.store.solarSystemState_v1 = JSON.stringify({ day: "soon", speed: -2, held: 1, chosen: 99, planets: [{ world: 6, orbit: 5, phase: null, moons: [{ slot: 1 }, { slot: 5 }] }, { world: 99, orbit: 0 }, "rock"] });
    const h = t.open(G);
    const T = h.peek().S;
    t.check("a save with silly things in it keeps the planets that make sense", T.planets.length === 1 && T.planets[0].orbit === 5 && T.planets[0].moons.length === 1 && T.day === 0 && T.speed === 3 && !T.held && T.chosen === 0 && h.row(1).startsWith("8 Halcyr"));
    h.go(500);
    t.check("and runs", T.day > 4 && h.rows().every((r) => r.length === 50));
    G.stop();
  }
};
