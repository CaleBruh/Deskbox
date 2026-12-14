// The checks for Falling Sand.
module.exports = async function (t) {
  const { fallingSand: G } = await t.load("arcade/games/falling-sand.js");
  const R = G.rules;
  const { WIDE, HIGH, EMPTY, SAND, WATER, STONE } = R;
  const at = (box, x, y) => box[y * WIDE + x];
  const set = (box, x, y, c) => { box[y * WIDE + x] = c; };
  const fill = (box, x0, x1, y0, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(box, x, y, c); };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const counts = (box) => { const n = R.countOf(box); return n.sand + "," + n.water + "," + n.stone + "," + n.empty; };
  // How many cells of one kind are in each column.
  const heights = (box, c, x0 = 0, x1 = WIDE - 1) => { const h = []; for (let x = x0; x <= x1; x++) { let n = 0; for (let y = 0; y < HIGH; y++) if (at(box, x, y) === c) n++; h.push(n); } return h; };
  // Step until nothing moves. Gives how many steps that took (or -1).
  const settle = (box, rng, most = 6000) => { for (let i = 0; i < most; i++) if (R.step(box, rng) === 0) return i; return -1; };
  const stonesOf = (box) => { const s = []; box.forEach((c, p) => { if (c === STONE) s.push(p); }); return s.join(); };
  const ms = (fn) => { const a = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - a) / 1e6; };

  // ---------------------------------------------------------------- rules
  t.section("Falling Sand: the rules");
  {
    const box = R.blankBox(), n = R.countOf(box);
    t.check("a blank box is 50 by 22 and empty", WIDE === 50 && HIGH === 22 && box.length === 1100 && n.empty === 1100 && n.sand + n.water + n.stone === 0);
    t.check("there are four things to pour, each with its own character and colour", R.MATERIALS.length === 4 && new Set(R.MATERIALS.map((m) => m.char)).size === 4 && new Set(R.MATERIALS.map((m) => m.colour)).size === 4 && R.MATERIALS.every((m) => Array.from(m.char).length === 1));
  }
  {
    const rng = t.seeded("grain"), box = R.blankBox();
    set(box, 10, 0, SAND);
    R.step(box, rng);
    const one = at(box, 10, 1) === SAND && at(box, 10, 0) === EMPTY;
    for (let i = 0; i < 30; i++) R.step(box, rng);
    t.check("a grain of sand falls one cell a step and stops on the floor", one && at(box, 10, HIGH - 1) === SAND && R.countOf(box).sand === 1 && R.step(box, rng) === 0);
  }
  {
    const rng = t.seeded("pile"), box = R.blankBox();
    for (let i = 0; i < 80; i++) { R.pour(box, 25, 0, SAND, false, rng); R.step(box, rng); }
    const took = settle(box, rng);
    const h = heights(box, SAND), wide = h.filter((v) => v > 0).length, peak = Math.max(...h);
    let slope = true;
    for (let x = 0; x < WIDE - 1; x++) if (Math.abs(h[x] - h[x + 1]) > 1) slope = false;
    t.check("sand piles up into a slope, never a tower", took >= 0 && R.countOf(box).sand === 80 && slope && wide >= 12 && peak <= 12 && h[25] >= peak - 1, "wide " + wide + " peak " + peak);
  }
  {
    const rng = t.seeded("shelf"), box = R.blankBox();
    fill(box, 0, WIDE - 1, 10, 10, STONE);
    const stones = stonesOf(box);
    let under = 0;
    for (let i = 0; i < 400; i++) {
      R.pour(box, rng.int(WIDE), 0, i % 2 ? SAND : WATER, false, rng);
      R.step(box, rng);
      for (let y = 11; y < HIGH; y++) for (let x = 0; x < WIDE; x++) if (at(box, x, y) !== EMPTY) under++;
    }
    const n = R.countOf(box);
    t.check("sand and water never pass through a shelf of stone", under === 0 && n.sand > 100 && n.water > 100);
    t.check("stone stays exactly where it was put", stonesOf(box) === stones && n.stone === 50);
  }
  {
    // A sloping line of stone is made of cells that touch only at the corners.
    const rng = t.seeded("slope"), box = R.blankBox();
    R.pourLine(box, 0, 2, 19, 21, STONE, false, rng);
    R.pourLine(box, 49, 2, 30, 21, STONE, false, rng);
    const stones = stonesOf(box);
    for (let i = 0; i < 600; i++) {
      if (i < 300) { R.pour(box, 8 + rng.int(10), 0, i % 2 ? SAND : WATER, false, rng); R.pour(box, 32 + rng.int(10), 0, i % 2 ? WATER : SAND, false, rng); }
      R.step(box, rng);
    }
    // Under the left line is where x < y - 2; under the right line likewise, mirrored.
    let leaked = 0;
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
      const c = at(box, x, y);
      if (c !== SAND && c !== WATER) continue;
      if (x < y - 2 || WIDE - 1 - x < y - 2) leaked++;
    }
    t.check("nor through a sloping line of stone one cell thick", leaked === 0 && stonesOf(box) === stones && R.countOf(box).sand > 100);
  }
  {
    const rng = t.seeded("line"), box = R.blankBox();
    R.pourLine(box, 0, 0, 49, 21, STONE, false, rng);
    const cols = heights(box, STONE).every((v) => v >= 1);
    let rows = true;
    for (let y = 0; y < HIGH; y++) { let any = false; for (let x = 0; x < WIDE; x++) if (at(box, x, y) === STONE) any = true; if (!any) rows = false; }
    const flat = R.blankBox();
    R.pourLine(flat, 40, 5, 3, 5, STONE, false, rng);
    const dot = R.blankBox();
    t.check("a line misses no column and no row, whichever way it is drawn", cols && rows && R.countOf(flat).stone === 38 && R.pourLine(dot, 7, 7, 7, 7, SAND, false, rng) === 1 && R.countOf(dot).sand === 1);
  }
  {
    const rng = t.seeded("sink"), box = R.blankBox();
    fill(box, 0, WIDE - 1, 16, HIGH - 1, WATER);       // a pool six deep
    fill(box, 20, 29, 2, 4, SAND);                     // thirty grains above it
    const before = counts(box);
    const took = settle(box, rng);
    let sandLow = true, waterOver = 0;
    for (let x = 0; x < WIDE; x++) {
      let seenSand = false;
      for (let y = 0; y < HIGH; y++) {
        const c = at(box, x, y);
        if (c === SAND) seenSand = true;
        if (c === WATER && seenSand) sandLow = false;  // water under sand in one column
        if (c === WATER && y < 16) waterOver++;
      }
    }
    t.check("sand sinks through water to the bottom, and the water it pushed aside rises", took > 0 && sandLow && waterOver === 30 && counts(box) === before && at(box, 24, HIGH - 1) === SAND, "took " + took);
  }
  {
    const rng = t.seeded("level"), box = R.blankBox();
    fill(box, 0, 5, 4, 18, WATER);                     // a tall block of 90 at one side
    const took = settle(box, rng);
    const h = heights(box, WATER);
    t.check("water runs sideways until it is level, then lies still", took > 0 && Math.max(...h) - Math.min(...h) <= 1 && R.countOf(box).water === 90 && R.step(box, rng) === 0, "took " + took + " heights " + Math.min(...h) + " to " + Math.max(...h));
  }
  {
    const rng = t.seeded("bowl"), box = R.blankBox();
    fill(box, 9, 9, 0, HIGH - 1, STONE); fill(box, 30, 30, 0, HIGH - 1, STONE);   // two walls 20 apart
    // A bumpy floor of stone inside it, no more than three high.
    for (let x = 10; x <= 29; x++) fill(box, x, x, HIGH - (x % 4), HIGH - 1, STONE);
    const stones = R.countOf(box).stone;
    fill(box, 10, 14, 0, 7, WATER);                    // 40 cells of water
    fill(box, 10, 14, 8, 15, WATER);                   // and 40 more
    const took = settle(box, rng);
    let tops = [];
    for (let x = 10; x <= 29; x++) { let y = 0; while (y < HIGH && at(box, x, y) !== WATER) y++; tops.push(y); }
    const outside = heights(box, WATER, 0, 8).concat(heights(box, WATER, 31, 49)).reduce((a, b) => a + b, 0);
    t.check("between two walls, on a bumpy floor, the water's surface comes out level", took > 0 && Math.max(...tops) - Math.min(...tops) <= 1 && Math.max(...tops) < HIGH - 3 && outside === 0 && R.countOf(box).water === 80 && R.countOf(box).stone === stones, "tops " + Math.min(...tops) + " to " + Math.max(...tops));
  }
  {
    const rng = t.seeded("mix"), box = R.blankBox();
    for (let p = 0; p < box.length; p++) { const r = rng.next(); box[p] = r < 0.25 ? SAND : r < 0.5 ? WATER : r < 0.6 ? STONE : EMPTY; }
    const before = counts(box), stones = stonesOf(box);
    let kept = true;
    for (let i = 0; i < 500; i++) { R.step(box, rng); if (counts(box) !== before) kept = false; }
    t.check("a step makes nothing and loses nothing: 500 steps of a mixed box", kept && stonesOf(box) === stones, before + " became " + counts(box));
    const a = R.blankBox(), b = R.blankBox(), ra = t.seeded("twin"), rb = t.seeded("twin");
    [a, b].forEach((bx, i) => { const r = i ? rb : ra; for (let k = 0; k < 200; k++) { R.pour(bx, r.int(WIDE), r.int(6), k % 2 ? SAND : WATER, true, r); R.step(bx, r); } });
    t.check("the same chance numbers give the same picture", same(Array.from(a), Array.from(b)) && R.countOf(a).sand > 50);
  }
  {
    const rng = t.seeded("full");
    const sand = R.blankBox().fill(SAND), water = R.blankBox().fill(WATER), stone = R.blankBox().fill(STONE);
    const quick = ms(() => { for (let i = 0; i < 100; i++) { R.step(sand, rng); R.step(water, rng); R.step(stone, rng); } });
    t.check("a box full of one thing does not hang, and nothing in it moves", R.step(sand, rng) === 0 && R.step(water, rng) === 0 && R.step(stone, rng) === 0 && R.countOf(sand).sand === 1100 && R.countOf(water).water === 1100 && quick < 500, quick.toFixed(1) + " ms");
    // No room at all: sand above, water below. They can only change places.
    const both = R.blankBox();
    fill(both, 0, WIDE - 1, 0, 10, SAND); fill(both, 0, WIDE - 1, 11, HIGH - 1, WATER);
    let took = -1;
    const long = ms(() => { took = settle(both, rng, 20000); });
    // Sorted: in no column is there water anywhere under sand.
    let sorted = true;
    for (let x = 0; x < WIDE; x++) { let seenSand = false; for (let y = 0; y < HIGH; y++) { if (at(both, x, y) === SAND) seenSand = true; else if (seenSand) sorted = false; } }
    t.check("a full box of sand over water sorts itself out and then stops", took > 0 && sorted && counts(both) === "550,550,0,0" && at(both, 0, 0) === WATER && R.step(both, rng) === 0 && long < 3000, "took " + took + " steps, " + long.toFixed(0) + " ms");
    const rainBox = R.blankBox().fill(STONE);
    t.check("rain cannot get into a full box", R.rain(rainBox, rng) === 0 && R.countOf(rainBox).stone === 1100);
  }
  {
    const rng = t.seeded("rain"), box = R.blankBox();
    let added = 0, most = 0, onlyTop = true;
    for (let i = 0; i < 600; i++) {
      const n = R.rain(box, rng); added += n; most = Math.max(most, n);
      for (let p = WIDE; p < box.length; p++) if (box[p] !== EMPTY) onlyTop = false;
      box.fill(EMPTY, 0, WIDE);
    }
    t.check("rain is water that comes in at the top row only, about one step in three", added > 150 && added < 270 && most <= R.RAIN_DROPS && onlyTop, "added " + added);
  }
  {
    const rng = t.seeded("pour"), box = R.blankBox();
    set(box, 5, 5, STONE); set(box, 6, 5, WATER);
    const a = R.pour(box, 5, 5, SAND, false, rng), b = R.pour(box, 6, 5, SAND, false, rng), c = R.pour(box, 7, 5, SAND, false, rng);
    t.check("sand and water are only poured where there is room", a === 0 && b === 0 && c === 1 && at(box, 5, 5) === STONE && at(box, 6, 5) === WATER && at(box, 7, 5) === SAND);
    const d = R.pour(box, 6, 5, STONE, false, rng), e = R.pour(box, 7, 5, EMPTY, false, rng), f = R.pour(box, 7, 5, EMPTY, false, rng);
    t.check("stone and rub out replace what is there", d === 1 && e === 1 && f === 0 && at(box, 6, 5) === STONE && at(box, 7, 5) === EMPTY);
    const big = R.blankBox();
    const g = R.pour(big, 20, 10, STONE, true, rng), h = R.pour(big, 0, 0, STONE, true, rng);
    const edge = R.pour(big, -1, 5, SAND, false, rng) + R.pour(big, 50, 5, SAND, false, rng) + R.pour(big, 5, -1, SAND, false, rng) + R.pour(big, 5, 22, SAND, false, rng);
    const loose = R.blankBox(); let grains = 0;
    for (let i = 0; i < 40; i++) { const one = R.blankBox(); grains += R.pour(one, 20, 10, SAND, true, rng); if (at(one, 20, 10) !== SAND) grains = -999; }
    t.check("the big brush does nine cells (fewer at an edge), loosely for sand; outside the box nothing", g === 9 && h === 4 && edge === 0 && grains > 40 * 3 && grains < 40 * 8 && R.countOf(loose).empty === 1100, "grains " + grains);
  }
  {
    const rng = t.seeded("pack"), box = R.blankBox();
    for (let p = 0; p < box.length; p++) box[p] = rng.int(4);
    const rows = R.pack(box), back = R.unpack(rows);
    t.check("a picture is saved as 22 rows of 50 letters and comes back the same", rows.length === 22 && rows.every((r) => r.length === 50 && /^[.sw#]+$/.test(r)) && back && same(Array.from(back), Array.from(box)));
    const odd = rows.slice(); odd[3] = "?".repeat(50);
    const mended = R.unpack(odd);
    t.check("a damaged picture is refused, and a letter it does not know is an empty cell", R.unpack(null) === null && R.unpack("x") === null && R.unpack([]) === null && R.unpack(rows.slice(1)) === null && R.unpack(rows.map((r, i) => (i === 5 ? r.slice(1) : r))) === null && R.unpack(rows.map((r, i) => (i === 5 ? 7 : r))) === null && mended && heights(mended, EMPTY).every((v) => v >= 1) && at(mended, 9, 3) === EMPTY);
  }
  {
    const s = R.starter(), n = R.countOf(s), rng = t.seeded("starter");
    const before = counts(s);
    const first = R.step(s, rng);
    const took = settle(s, rng);
    t.check("the first picture has all three in it, and things start falling at once", n.sand === 45 && n.water === 45 && n.stone > 20 && first > 10 && took > 20 && counts(s) === before, "moved " + first + " took " + took);
  }
  let stepMs = 0;
  {
    // How long one step takes with the box busy: more than half full of
    // loose sand and water, all of it on the move.
    const rng = t.seeded("speed");
    let total = 0, steps = 0, worst = 0;
    for (let round = 0; round < 8; round++) {
      const box = R.blankBox();
      for (let p = 0; p < box.length; p++) { const r = rng.next(); box[p] = r < 0.3 ? SAND : r < 0.6 ? WATER : r < 0.65 ? STONE : EMPTY; }
      for (let i = 0; i < 150; i++) { const took = ms(() => R.step(box, rng)); total += took; steps++; if (round > 0) worst = Math.max(worst, took); }
    }
    stepMs = total / steps;
    t.check("one step of a busy box takes well under 2 ms (it took " + stepMs.toFixed(3) + " ms on average, " + worst.toFixed(2) + " at worst)", stepMs < 1);
  }

  // -------------------------------------------------------------- playing
  t.section("Falling Sand: playing it");
  t.wipe();
  let g = t.open(G);
  const view = () => g.peek().view, box = () => g.peek().box;
  const TOP = 2, SAYS = 24, BUTTONS = 25;
  const pre = () => g.root.children[0];
  const held = (col, row) => pre().listeners.mousemove({ clientX: col * 10 + 5, clientY: row * 13 + 6, buttons: 1 });
  const writes = () => pre().children.reduce((n, line) => n + line.writes, 0);
  const emptyBox = () => { G.poke(R.blankBox()); g.tap("up"); };   // an empty box, drawn

  t.check("it is 26 rows of 50", G.rows === 26 && g.rows().length === 26 && g.rows().every((r) => r.length === 50));
  t.check("the status row has the name and how much of each there is", /^FALLING SAND +sand 45  water 45  stone \d+$/.test(g.row(0)), g.row(0));
  t.check("the materials are on a row of words, sand chosen first", /^\[1 ▒ sand\]  2 ~ water   3 █ stone   4 rub out $/.test(g.row(1).trimEnd() + " ") && g.look(3, 1) === R.MATERIALS[0].colour && g.look(14, 1) === R.MATERIALS[1].colour, JSON.stringify(g.row(1)));
  {
    const first = g.rows().slice(TOP, TOP + HIGH).join("\n");
    g.go(300);
    const then = g.rows().slice(TOP, TOP + HIGH).join("\n");
    t.check("on a first visit something is falling straight away", first !== then && /▒/.test(then) && /~/.test(then) && /█/.test(then) && view().steps >= 8);
    let coloured = true;
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) { const c = at(box(), x, y); if (c !== EMPTY && (g.peek().screen.charAt(x, TOP + y) !== R.MATERIALS[c - 1].char || g.look(x, TOP + y) !== R.MATERIALS[c - 1].colour)) coloured = false; }
    t.check("every cell is drawn with its material's own character and colour", coloured);
  }
  {
    g.tap("2"); const two = view().material === 1 && g.row(1).indexOf("[2 ~ water]") >= 0;
    g.tap("3"); const three = view().material === 2 && g.row(1).indexOf("[3 █ stone]") >= 0;
    g.tap("4"); const four = view().material === 3 && g.row(1).indexOf("[4 rub out]") >= 0;
    g.tap("1"); const one = view().material === 0 && g.row(1).indexOf("[1 ▒ sand]") >= 0;
    t.check("the keys 1 to 4 pick the material", one && two && three && four);
    const spot = (word) => ({ col: g.row(1).indexOf(word) });
    g.click(spot("water").col, 1); const w = view().material === 1;
    g.click(spot("stone").col + 2, 1); const s = view().material === 2;
    g.click(spot("rub out").col + 6, 1); const r = view().material === 3;
    g.click(spot("sand").col, 1); const sd = view().material === 0;
    t.check("and so does a click on its word", w && s && r && sd);
  }
  {
    emptyBox();
    g.tap("3"); g.click(10, TOP + 21); g.click(11, TOP + 21);
    g.tap("1"); g.click(10, TOP + 20);
    g.tap("2"); g.click(30, TOP + 21);
    const n = R.countOf(box());
    t.check("a click in the box pours the chosen material there", at(box(), 10, 21) === STONE && at(box(), 11, 21) === STONE && at(box(), 10, 20) === SAND && at(box(), 30, 21) === WATER && n.sand === 1 && n.water === 1 && n.stone === 2 && /sand 1  water 1  stone 2$/.test(g.row(0)), g.row(0));
    g.tap("4"); g.click(10, TOP + 20); g.click(10, TOP + 21);
    t.check("rub out takes things away, stone too", at(box(), 10, 20) === EMPTY && at(box(), 10, 21) === EMPTY && at(box(), 11, 21) === STONE && /sand 0  water 1  stone 1$/.test(g.row(0)));
  }
  {
    // The mouse held down and moved: a line, and then it keeps pouring.
    emptyBox(); g.tap("3");
    g.move(5, TOP + 10);                               // button up: nothing
    const none = R.countOf(box()).stone === 0 && view().hold === null;
    held(5, TOP + 10); held(25, TOP + 10);
    const line = heights(box(), STONE, 5, 25).every((v) => v === 1) && R.countOf(box()).stone === 21;
    g.tap("1");
    held(15, TOP + 3);
    const holding = view().hold && view().hold.x === 15 && view().hold.y === 3;
    g.go(900);                                         // held still: it pours by itself
    const poured = R.countOf(box()).sand;
    const onShelf = heights(box(), SAND, 5, 25).reduce((a, b) => a + b, 0) === poured;
    g.move(15, TOP + 3);                               // a move with the button up ends it
    g.go(600);
    const stopped = view().hold === null && R.countOf(box()).sand === poured;
    t.check("holding the mouse button and moving draws a line with no gaps", none && line);
    t.check("while it is held the pour carries on, even with the mouse still", holding && poured >= 20 && onShelf, "sand " + poured);
    t.check("letting go (a move with the button up) stops the pour", stopped);
    held(15, TOP + 3); g.go(90);
    pre().listeners.mouseleave();
    const left = view().hold === null;
    held(15, TOP + 3); g.click(15, TOP + 3);
    const clicked = view().hold === null;
    held(15, 1);                                       // held, but over the words and not the box
    held(15, SAYS);
    t.check("so do the mouse leaving, a click, and sliding off the box", left && clicked && view().hold === null);
    const before = R.countOf(box()).sand;
    g.go(300);
    t.check("and then no more comes", R.countOf(box()).sand === before);
  }
  {
    emptyBox(); g.tap("1");
    G.stop(); g = t.open(G);                           // a fresh marker
    g.tap("up");
    const m0 = view().marker && view().marker.x === 25 && view().marker.y === 2 && g.peek().screen.charAt(25, TOP + 2) === "+" && g.look(25, TOP + 2) === "#ffffff";
    g.tap("left"); g.tap("left"); g.tap("down"); g.tap("right"); g.tap("up"); g.tap("down");
    const m1 = view().marker.x === 24 && view().marker.y === 3 && g.peek().screen.charAt(24, TOP + 3) === "+";
    for (let i = 0; i < 60; i++) g.tap("left");
    for (let i = 0; i < 30; i++) g.tap("up");
    const corner = view().marker.x === 0 && view().marker.y === 0;
    for (let i = 0; i < 60; i++) g.tap("right");
    for (let i = 0; i < 30; i++) g.tap("down");
    const far = view().marker.x === 49 && view().marker.y === 21;
    t.check("the arrow keys move a marker, which stops at the edges", m0 && m1 && corner && far && R.countOf(box()).sand === 0);
    for (let i = 0; i < 10; i++) g.tap("up");
    for (let i = 0; i < 20; i++) g.tap("left");
    G.key("space");
    const firstGrain = R.countOf(box()).sand === 1;
    for (let i = 0; i < 20; i++) { g.go(30); G.key("space"); }   // a held key repeats
    const while_ = R.countOf(box()).sand;
    G.keyUp("space");
    g.go(600);
    const after = R.countOf(box()).sand;
    t.check("Space pours at the marker for as long as it is held", firstGrain && while_ >= 15 && after === while_ && view().space === false, "sand " + while_ + " then " + after);
    const picks = [];
    for (let i = 0; i < 5; i++) { g.tap("enter"); picks.push(view().material); }
    t.check("Enter steps on to the next material, so the arrows, Space and Enter are enough", picks.join() === "1,2,3,0,1" && /\[2 ~ water\]/.test(g.row(1)) && R.countOf(box()).sand === after);
    g.tap("1");
    G.key("c"); G.key("c"); G.key("c");
    const once = R.countOf(box()).empty === 1100 && view().undo !== null;
    G.keyUp("c"); G.key("c"); G.keyUp("c");
    G.key("r"); G.key("r"); G.key("r"); const rainOnce = view().rain === true; G.keyUp("r"); g.tap("r");
    G.key("b"); G.key("b"); const brushOnce = view().big === true; G.keyUp("b"); g.tap("b");
    G.key("enter"); G.key("enter"); const enterOnce = view().material === 1; G.keyUp("enter"); g.tap("1");
    t.check("a key held down counts once (clear, rain, brush, Enter), until it is let go", once && R.countOf(box()).sand === after && rainOnce && brushOnce && enterOnce && view().rain === false && view().big === false);
    emptyBox(); g.tap("3");
    G.key("space"); for (let i = 0; i < 5; i++) G.key("right"); G.keyUp("space");
    t.check("moving the marker with Space held draws as it goes", R.countOf(box()).stone === 6);
    g.tap("1");
  }
  {
    emptyBox();
    const off = /rain off/.test(g.row(BUTTONS)) && view().rain === false;
    g.tap("r");
    const on = /\[rain on\]/.test(g.row(BUTTONS)) && view().rain === true;
    g.go(3000);
    const wet = R.countOf(box()).water;
    g.click(g.find("[rain on]").col + 2, BUTTONS);
    g.go(300);
    const then = R.countOf(box()).water;
    g.go(600);
    t.check("the rain switch (R, or a click) drips water in from the top, and stops it", off && on && wet >= 12 && wet <= 91 && view().rain === false && R.countOf(box()).water === then && /rain off/.test(g.row(BUTTONS)), "water " + wet);
  }
  {
    const had = counts(box());
    g.tap("c");
    const gone = R.countOf(box()).empty === 1100 && /bring back/.test(g.row(BUTTONS)) && /sand 0  water 0  stone 0$/.test(g.row(0));
    g.click(2, BUTTONS);
    const back = counts(box()) === had && /^clear /.test(g.row(BUTTONS));
    g.click(2, BUTTONS);
    g.tap("1"); g.click(20, TOP + 5);
    const fresh = R.countOf(box()).sand === 1 && /^clear /.test(g.row(BUTTONS));
    g.tap("c"); g.tap("c");
    t.check("clear empties the box, and the same button brings the picture back", gone && back && fresh && R.countOf(box()).sand === 1);
    emptyBox();
    g.tap("c");
    t.check("clearing an empty box just says so", /empty already/.test(g.row(SAYS)) && view().undo === null);
  }
  {
    emptyBox(); g.tap("3");
    const small = /small brush/.test(g.row(BUTTONS));
    g.tap("b");
    g.click(20, TOP + 10);
    const nine = R.countOf(box()).stone === 9 && /\[big brush\]/.test(g.row(BUTTONS));
    g.click(g.find("[big brush]").col + 3, BUTTONS);
    g.click(40, TOP + 10);
    t.check("the brush switch (B, or a click) pours nine cells at once, or one", small && nine && R.countOf(box()).stone === 10 && view().big === false);
    g.tap("1");
  }
  {
    const all = R.blankBox().fill(SAND);
    G.poke(all); g.tap("0");
    const full = g.row(0);
    const third = R.blankBox(); for (let p = 0; p < third.length; p++) third[p] = 1 + (p % 3);
    G.poke(third); g.tap("0");
    const mixed = g.row(0);
    t.check("the longest counts fit the status row", /^FALLING SAND +sand 1100  water 0  stone 0$/.test(full) && full.length === 50 && /^FALLING SAND +sand 367  water 367  stone 366$/.test(mixed), mixed);
    g.tap("c");
    const longest = ["cleared. the same button brings it back", "hold the mouse to pour, or arrows and hold Space", "rain is falling from the top"].every((s) => s.length <= 50);
    t.check("the longest messages and buttons fit their rows", longest && g.row(SAYS).trimEnd() === "cleared. the same button brings it back" && /^bring back +rain off +small brush *$/.test(g.row(BUTTONS)), g.row(BUTTONS));
    g.tap("c");
  }
  {
    const before = JSON.stringify(Array.from(box())) + JSON.stringify(view().material) + view().rain + view().big;
    "adefghijklmnopqstuvwxyz056789".split("").forEach((k) => g.tap(k));
    t.check("every other key does nothing at all", JSON.stringify(Array.from(box())) + JSON.stringify(view().material) + view().rain + view().big === before);
  }

  t.section("Falling Sand: a box at rest, pausing, saving");
  {
    emptyBox(); g.tap("1");
    for (let i = 0; i < 5; i++) g.click(20 + i, TOP + 3);
    g.go(1500);
    const rested = view().still === true && heights(box(), SAND, 20, 24).every((v) => v === 1) && at(box(), 22, 21) === SAND;
    const steps = view().steps, drawn = writes();
    g.go(3000);
    t.check("once everything has come to rest the box does no work: no steps, nothing drawn", rested && view().steps === steps && writes() === drawn);
    g.click(22, TOP + 3);
    g.go(90);
    t.check("pouring wakes it up again", view().steps > steps && R.countOf(box()).sand === 6);
  }
  {
    emptyBox(); g.tap("1");
    held(10, TOP + 1); g.go(300);                      // sand in mid-air, the button still down
    g.tap("r");
    G.pause();
    const picture = g.rows().slice(0, SAYS).join("\n"), cells = Array.from(box()).join(""), steps = view().steps;
    const says = /^PAUSED +until you are back on the desktop$/.test(g.row(SAYS)) && g.peek().timer === null && view().hold === null && view().space === false;
    t.clock.now += 5 * 60 * 1000;
    for (let i = 0; i < 20; i++) { t.clock.now += 30; g.peek().tick(); }
    g.tap("2"); g.tap("c"); g.tap("space"); g.click(20, TOP + 5); held(21, TOP + 5); g.click(2, BUTTONS);
    t.check("pausing stops everything where it is and says so", says);
    t.check("nothing moves and nothing can be poured while it is paused", g.rows().slice(0, SAYS).join("\n") === picture && Array.from(box()).join("") === cells && view().steps === steps && view().material === 0);
    G.resume();
    const back = g.peek().timer !== null && !/PAUSED/.test(g.row(SAYS)) && Array.from(box()).join("") === cells;
    t.clock.now += 30; g.peek().tick();
    const one = view().steps - steps;
    g.go(300);
    t.check("coming back carries on from the same picture, one step at a time", back && one >= 0 && one <= 1 && view().steps > steps + 5 && Array.from(box()).join("") !== cells, "steps " + one);
    G.pause();
    const cells2 = Array.from(box()).join(""), steps2 = view().steps;
    t.clock.now += 3 * 24 * 3600 * 1000;               // three days away
    G.resume();
    t.clock.now += 30000; g.peek().tick();             // and a stall on top
    t.check("after a long pause it does not try to catch up", view().steps - steps2 <= 3);
    // Pause, then close, then open again.
    G.pause();
    const cells3 = Array.from(box()).join("");
    G.stop();
    t.clock.now += 3600 * 1000;
    g = t.open(G);
    t.check("pause, close and reopen: the picture and the switches come back", Array.from(box()).join("") === cells3 && view().rain === true && view().material === 0 && !/PAUSED/.test(g.row(SAYS)) && g.peek().timer !== null && cells2.length === 1100);
  }
  {
    emptyBox(); g.tap("r");                            // rain off again
    g.tap("3"); held(3, TOP + 15); held(40, TOP + 15); g.move(40, TOP + 15);
    g.tap("2"); g.tap("b"); g.click(20, TOP + 5);
    g.go(600);
    const cells = Array.from(box()).join("");
    G.stop();
    const saved = JSON.parse(t.store.fallingSandBox_v1);
    const shape = saved.v === 1 && Array.isArray(saved.cells) && saved.cells.length === 22 && saved.material === 1 && saved.big === true && saved.rain === false;
    g = t.open(G);
    t.check("closing saves the picture (fallingSandBox_v1) and opening brings it back", shape && Array.from(box()).join("") === cells && view().material === 1 && view().big === true && view().rain === false && /\[2 ~ water\]/.test(g.row(1)) && /\[big brush\]/.test(g.row(BUTTONS)));
    g.go(12000);
    const during = JSON.parse(t.store.fallingSandBox_v1).cells.join("") === R.pack(box()).join("");
    t.check("it is also saved now and then while it is open", during);
    G.stop();
  }
  {
    const bad = ["", "null", "7", '"sand"', "{", "[]", "{}", '{"cells":5}', '{"cells":["ss"]}', '{"v":1,"cells":' + JSON.stringify(new Array(22).fill("x".repeat(49))) + "}", '{"cells":' + JSON.stringify(new Array(21).fill(".".repeat(50))) + ',"material":2}'];
    let ok = true, why = "";
    bad.forEach((text) => {
      t.store.fallingSandBox_v1 = text;
      try {
        const h = t.open(G);
        const n = R.countOf(h.peek().box);
        if (n.sand !== 45 || n.water !== 45 || h.peek().view.material !== 0 || !h.rows().every((r) => r.length === 50)) { ok = false; why = text; }
        h.go(90);
        G.stop();
      } catch (e) { ok = false; why = text + " " + e; }
    });
    t.check("a damaged save does no harm: the first picture is shown instead", ok, why);
    t.store.fallingSandBox_v1 = JSON.stringify({ v: 1, cells: new Array(22).fill("s".repeat(50)), material: 99, big: "yes", rain: 1 });
    const h = t.open(G);
    t.check("odd values in a save are put right", h.peek().view.material === 3 && h.peek().view.big === false && h.peek().view.rain === false && R.countOf(h.peek().box).sand === 1100);
    G.stop();
    t.wipe();
  }
  {
    g = t.open(G);
    g.tap("r"); held(10, TOP + 2); G.key("space");
    const root = g.root, tick = g.peek().tick;
    G.stop();
    const cells = Array.from(g.peek().box).join(""), store = JSON.stringify(t.store);
    let threw = false;
    try { t.clock.now += 500; tick(); tick(); G.key("space"); G.key("1"); G.keyUp("space"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
    t.check("stop leaves nothing running: no timer, no screen, nothing held, and a late tick does nothing", g.peek().timer === null && g.peek().screen === null && root.children.length === 0 && g.peek().view.hold === null && g.peek().view.space === false && !threw && Array.from(g.peek().box).join("") === cells && JSON.stringify(t.store) === store);
  }
  {
    // How long a whole tick takes (a step and the drawing) with rain on and
    // sand pouring.
    t.wipe();
    g = t.open(G);
    g.tap("r"); g.tap("b"); g.move(25, TOP + 1); held(25, TOP + 1);
    let total = 0, n = 0;
    for (let i = 0; i < 300; i++) { t.clock.now += 33; total += ms(() => g.peek().tick()); n++; }
    const each = total / n;
    t.check("a whole tick, with the drawing, is quick too (" + each.toFixed(3) + " ms on average here)", each < 2 && view().steps >= 290, "steps " + view().steps);
    G.stop();
    t.wipe();
  }
};
