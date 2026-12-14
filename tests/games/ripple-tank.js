// The checks for Ripple Tank.
//
// Run them with:
//   node --experimental-vm-modules --no-warnings tests/game.js ripple-tank
module.exports = async function (t) {
  const { rippleTank: G } = await t.load("arcade/games/ripple-tank.js");
  const R = G.rules;
  const SAVE = "rippleTankState_v1";
  const ms = () => Number(process.hrtime.bigint()) / 1e6;

  // Timers that can be counted: the pretend browser's own never say
  // whether one is still running.
  const live = new Map();
  let nextTimer = 1;
  t.sandbox.setInterval = (fn, every) => { const id = nextTimer++; live.set(id, { fn, every }); return id; };
  t.sandbox.clearInterval = (id) => { live.delete(id); };

  const W = 50, H = 40;
  const biggest = (T) => { let m = 0; for (let i = 0; i < T.h.length; i++) m = Math.max(m, Math.abs(T.h[i]), Math.abs(T.was[i])); return m; };
  const allFinite = (T) => T.h.every((v) => Number.isFinite(v)) && T.was.every((v) => Number.isFinite(v));
  const total = (T) => T.h.reduce((a, b) => a + b, 0);

  // ------------------------------------------------------------- the rules
  t.section("Ripple Tank: the rules");
  {
    const T = R.newTank();
    t.check("a new tank is 50 by 40 cells of level water with no walls", R.WIDE === 50 && R.TALL === 20 && R.HIGH === 40 && T.h.length === 2000 && T.calm && biggest(T) === 0 && R.countWalls(T) === 0 && R.energy(T) === 0);
    const most = R.step(T, R.DAMPINGS[2]);
    t.check("level water stays level", most === 0 && biggest(T) === 0);

    t.check("a pebble lands", R.drop(T, 25, 10) === true && T.calm === false);
    const mid = R.heightAt(T, 25, 10), rim = Math.max(R.heightAt(T, 28, 10), R.heightAt(T, 29, 10));
    t.check("it pushes the water down where it lands and up around that", mid < -1 && rim > 0.1 && R.heightAt(T, 25, 2) === 0, mid + " " + rim);
    const splash = T.h.reduce((a, b) => a + Math.abs(b), 0);
    t.check("what goes down comes up around it: almost no water is added or lost", Math.abs(total(T)) < 0.01 * splash && splash > 10, total(T) + " of " + splash);
    t.check("it starts from rest", T.h.every((v, i) => v === T.was[i]));
    const round = [[28, 10], [22, 10]].map(([c, r]) => R.heightAt(T, c, r));
    t.check("the dip is the same on both sides", Math.abs(round[0] - round[1]) < 1e-12 && Math.abs(T.h[14 * W + 25] - T.h[27 * W + 25]) < 1e-12);
    const before = Array.from(T.h);
    t.check("nothing can be dropped outside the tank", [[-1, 5], [50, 5], [5, -1], [5, 20]].every(([c, r]) => R.drop(T, c, r) === false) && T.h.every((v, i) => v === before[i]));
  }

  // One pebble in open water: the ring.
  {
    const T = R.newTank();
    R.drop(T, 25, 10);
    // Where the highest crest is, going right from the middle and going
    // down from it, in water cells.
    const crestRight = () => { let at = 0, top = -1; for (let x = 25; x < W; x++) if (T.h[20 * W + x] > top) { top = T.h[20 * W + x]; at = x - 25; } return at; };
    const crestDown = () => { let at = 0, top = -1; for (let y = 21; y < H; y++) if (T.h[y * W + 25] > top) { top = T.h[y * W + 25]; at = y - 20.5; } return at; };
    const right = [], down = [];
    let lopsided = 0, across = 0, tall = 0;
    for (let n = 1; n <= 36; n++) {
      R.step(T, R.DAMPINGS[0]);
      if (n === 20) {
        // How much of the screen the ring covers, before it reaches a side.
        let c0 = 99, c1 = -1, r0 = 99, r1 = -1;
        for (let r = 0; r < 20; r++) for (let c = 0; c < 50; c++) if (R.glyph(R.heightAt(T, c, r)).ch !== " ") { c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, r); r1 = Math.max(r1, r); }
        across = c1 - c0 + 1; tall = r1 - r0 + 1;
      }
      if (n % 4 === 0) { right.push(crestRight()); down.push(crestDown()); }
      // (Only until the ring nears the right side, which is one cell closer.)
      if (n <= 24) for (let d = 1; d < 20; d++) if (Math.abs(T.h[20 * W + 25 - d] - T.h[20 * W + 25 + d]) > 1e-9) lopsided++;
    }
    const gaps = right.slice(1).map((r, i) => r - right[i]);
    t.check("a single drop makes a ring whose radius grows steadily: " + right.join(" "), gaps.every((d) => d >= 1 && d <= 3), gaps.join(" "));
    const speed = (right[right.length - 1] - right[0]) / 32;
    t.check("the ring moves about half a cell a step (" + speed.toFixed(2) + ")", speed > 0.4 && speed < 0.55);
    t.check("the ring is as far down as it is across, in cells: " + down.join(" "), right.every((r, i) => Math.abs(r - down[i]) <= 1.5));
    t.check("the ring is the same to the left as to the right", lopsided === 0, String(lopsided));
    // On screen a character is two cells tall, so the ring covers about
    // twice as many columns as rows, which looks round.
    t.check("as characters it is about twice as wide as it is tall (" + across + " by " + tall + " after 20 steps)", across / tall > 1.7 && across / tall < 2.3 && tall < 20 && across > 20);
  }

  // Energy.
  {
    let grew = 0, checked = 0;
    const after = [];
    R.DAMPINGS.forEach((damping) => {
      const T = R.newTank();
      R.drop(T, 14, 6); R.drop(T, 37, 15, 1.2, 1.1);
      let last = R.energy(T);
      for (let n = 0; n < 1500; n++) {
        R.step(T, damping);
        const e = R.energy(T);
        checked++;
        if (e > last * (1 + 1e-12) + 1e-15 || e < 0) grew++;
        last = e;
        if (n === 199) after.push(e);
      }
    });
    t.check("the total energy never grows once the drop is in (" + checked + " steps, all five dampings)", grew === 0, String(grew));
    t.check("more damping takes the energy away faster", after.every((e, i) => i === 0 || e < after[i - 1]), after.map((e) => e.toFixed(3)).join(" "));

    const T = R.newTank();
    for (let c = 10; c < 30; c++) R.setWall(T, c, 12, true);
    R.setWall(T, 40, 3, true); R.setWall(T, 41, 4, true);
    R.drop(T, 20, 6); R.drop(T, 44, 16);
    let last = R.energy(T), bad = 0;
    for (let n = 0; n < 1500; n++) { R.step(T, R.DAMPINGS[1]); const e = R.energy(T); if (e > last * (1 + 1e-12) + 1e-15) bad++; last = e; }
    t.check("nor with walls in the water", bad === 0, String(bad));

    // With the damping taken away altogether nothing is lost at the sides:
    // every wave that reaches a side comes back.
    const U = R.newTank();
    R.drop(U, 25, 10);
    const e0 = R.energy(U);
    let drift = 0;
    for (let n = 0; n < 3000; n++) { R.step(U, 0); drift = Math.max(drift, Math.abs(R.energy(U) - e0) / e0); }
    t.check("waves bounce off the sides: with no damping, 3000 steps lose nothing", drift < 1e-9 && biggest(U) > 0.05, String(drift));
    const side = R.newTank();
    R.drop(side, 6, 10);
    let atSide = 0;
    for (let n = 0; n < 40; n++) { R.step(side, R.DAMPINGS[0]); atSide = Math.max(atSide, Math.abs(side.h[20 * W]), Math.abs(side.h[21 * W])); }
    t.check("the water rises and falls at the side as the ring hits it", atSide > 0.15, String(atSide));
  }

  // Dying away.
  {
    const took = R.DAMPINGS.map((damping) => {
      const T = R.newTank();
      R.drop(T, 25, 10);
      let n = 0;
      while (n < 100000 && R.step(T, damping) >= R.STILL) n++;
      return n;
    });
    t.check("the water goes calm in the end: after " + took.join(", ") + " steps at dampings 1 to 5", took.every((n) => n > 30 && n < 3000) && took.every((n, i) => i === 0 || n < took[i - 1]));
    const T = R.newTank();
    R.drop(T, 25, 10);
    for (let n = 0; n < 50; n++) R.step(T, R.DAMPINGS[2]);
    R.calm(T);
    t.check("calm stills it at once", T.calm && biggest(T) === 0 && R.energy(T) === 0 && R.step(T, R.DAMPINGS[2]) === 0);
  }

  // Walls.
  {
    const T = R.newTank();
    R.drop(T, 30, 10);
    for (let n = 0; n < 30; n++) R.step(T, R.DAMPINGS[0]);
    t.check("a new wall takes the water under it", T.h[20 * W + 30] !== 0 && R.setWall(T, 30, 10, true) && T.h[20 * W + 30] === 0 && T.h[21 * W + 30] === 0 && T.was[20 * W + 30] === 0 && R.isWall(T, 30, 10) && R.countWalls(T) === 1);
    t.check("a pebble cannot land on a wall", R.drop(T, 30, 10) === false);
    t.check("a wall outside the tank is not made", R.setWall(T, 50, 3, true) === false && R.setWall(T, 3, 20, true) === false && R.countWalls(T) === 1);
    R.setWall(T, 30, 10, false);
    t.check("a wall can be rubbed out", !R.isWall(T, 30, 10) && R.countWalls(T) === 0 && T.solid.every((v) => v === 0));

    const A = R.newTank();
    for (let r = 0; r < 20; r++) R.setWall(A, 25, r, true);
    R.drop(A, 12, 10);
    let leaked = 0, inWall = 0, leftMost = 0;
    for (let n = 0; n < 1500; n++) {
      R.step(A, R.DAMPINGS[0]);
      for (let y = 0; y < H; y++) {
        if (A.h[y * W + 25] !== 0) inWall++;
        for (let x = 26; x < W; x++) if (A.h[y * W + x] !== 0) leaked++;
      }
      if (n === 100) leftMost = biggest(A);
    }
    t.check("waves do not pass through a wall: the far side stays exactly level", leaked === 0 && inWall === 0 && leftMost > 0.05, leaked + " " + inWall + " " + leftMost);
    const B = R.newTank();
    for (let r = 0; r < 20; r++) if (r !== 10) R.setWall(B, 25, r, true);
    R.drop(B, 12, 10);
    let through = 0;
    for (let n = 0; n < 120; n++) { R.step(B, R.DAMPINGS[0]); for (let y = 0; y < H; y++) for (let x = 30; x < W; x++) through = Math.max(through, Math.abs(B.h[y * W + x])); }
    t.check("a gap in the wall lets them through", through > 0.02, String(through));
    // A wall right beside a pebble: the wave piles up against it.
    const C = R.newTank();
    for (let r = 0; r < 20; r++) R.setWall(C, 20, r, true);
    R.drop(C, 22, 10);
    t.check("a pebble beside a wall leaves the wall dry", [19, 20, 21].every((y) => C.h[y * W + 20] === 0) && C.h[20 * W + 19] === 0 && C.h[20 * W + 22] < -1);
  }

  // Rain, and the worst a player can do.
  {
    const rng = t.seeded("rain"), T = R.newTank();
    let drops = 0, top = 0, ok = true;
    const began = ms();
    for (let n = 0; n < 30000; n++) {
      if (rng.next() < R.RAIN_CHANCE && R.rainDrop(T, rng)) drops++;
      const most = R.step(T, R.DAMPINGS[0]);
      if (!Number.isFinite(most)) ok = false;
      if (most > top) top = most;
    }
    const each = (ms() - began) / 30000;
    t.check("values stay finite through 30000 steps of rain at the weakest damping (" + drops + " drops, highest " + top.toFixed(2) + ")", ok && allFinite(T) && top < 10 && drops > 3000);
    t.check("one step of the water takes " + each.toFixed(3) + " ms on average (limit 2)", each < 2);

    const U = R.newTank();
    let worst = 0;
    for (let n = 0; n < 3000; n++) { R.drop(U, 25, 10); R.drop(U, 26, 10); worst = Math.max(worst, R.step(U, R.DAMPINGS[0])); }
    t.check("a pebble on the same spot every step still stays finite (highest " + worst.toFixed(2) + ")", allFinite(U) && worst < 40 && biggest(U) < 40);
    let n = 0;
    while (n < 100000 && R.step(U, R.DAMPINGS[0]) >= R.STILL) n++;
    t.check("and that goes calm too, once it stops (" + n + " steps)", n < 6000);

    const full = R.newTank();
    for (let r = 0; r < 20; r++) for (let c = 0; c < 50; c++) R.setWall(full, c, r, true);
    t.check("rain on a tank that is all wall does nothing", R.rainDrop(full, t.seeded("x")) === false && R.step(full, R.DAMPINGS[2]) === 0);
    const one = R.newTank();
    for (let r = 0; r < 20; r++) for (let c = 0; c < 50; c++) if (c !== 7 || r !== 7) R.setWall(one, c, r, true);
    let landed = 0, onWall = 0;
    const rng2 = t.seeded("one cell");
    for (let i = 0; i < 400; i++) { if (R.rainDrop(one, rng2)) landed++; for (let k = 0; k < 2000; k++) if (one.solid[k] && one.h[k] !== 0) onWall++; }
    t.check("rain only ever lands on water", landed > 0 && onWall === 0 && one.h[14 * W + 7] !== 0, landed + " " + onWall);
  }

  t.section("Ripple Tank: what a height looks like");
  {
    t.check("level water is a space", R.glyph(0).ch === " " && R.glyph(0.01).ch === " " && R.glyph(-0.01).ch === " " && R.glyph(NaN).ch === " ");
    const up = [0.05, 0.12, 0.25, 0.5, 3].map((v) => R.glyph(v)), down = [0.05, 0.12, 0.25, 0.5, 3].map((v) => R.glyph(-v));
    t.check("crests go . : o O as they get higher", up.map((g) => g.ch).join("") === ".:oOO");
    t.check("troughs go , ; u U as they get deeper", down.map((g) => g.ch).join("") === ",;uUU");
    const light = (hex) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
    t.check("crests get brighter as they get higher", [0, 1, 2].every((i) => light(up[i].look) < light(up[i + 1].look)));
    t.check("every trough is dimmer than every crest", down.every((d) => up.every((u) => light(d.look) < light(u.look))));
    t.check("the shape tells a crest from a trough, not only the colour", R.CRESTS.every((c) => !R.TROUGHS.includes(c)) && R.CRESTS.concat(R.TROUGHS).every((c) => c.length === 1));
    const T = R.newTank();
    T.h[0] = 1; T.h[50] = 0.5;
    t.check("a character shows the mean of its two cells", R.heightAt(T, 0, 0) === 0.75 && R.heightAt(T, 1, 0) === 0);
  }

  t.section("Ripple Tank: saving the walls");
  {
    const T = R.newTank();
    R.setWall(T, 0, 0, true); R.setWall(T, 49, 19, true); R.setWall(T, 7, 3, true);
    const rows = R.packWalls(T);
    t.check("walls are saved as 20 rows of 50", rows.length === 20 && rows.every((r) => r.length === 50) && rows[0][0] === "#" && rows[19][49] === "#" && rows[3][7] === "#" && rows.join("").split("#").length === 4);
    const U = R.newTank();
    t.check("and come back the same", R.unpackWalls(U, JSON.parse(JSON.stringify(rows))) && R.packWalls(U).join() === rows.join() && U.solid[6 * W + 7] === 1 && U.solid[7 * W + 7] === 1 && U.solid[8 * W + 7] === 0);
    const V = R.newTank();
    t.check("walls of the wrong shape are ignored", [null, 5, "x", {}, [], new Array(20).fill("#"), new Array(20).fill(7), new Array(19).fill("#".repeat(50))].every((bad) => R.unpackWalls(V, bad) === false) && R.countWalls(V) === 0);
  }

  // ------------------------------------------------------------ the screen
  t.section("Ripple Tank: the screen");
  t.wipe();
  let g = t.open(G);
  const tankText = () => g.rows().slice(2, 22);
  const marks = () => tankText().join("").replace(/ /g, "").length;
  const fits = () => g.rows().length === G.rows && g.rows().every((r) => Array.from(r).length === 50);
  const writes = () => g.root.children[0].children.reduce((sum, line) => sum + line.writes, 0);
  const status = () => g.row(0).trim().split(/\s+/).pop();
  t.check("it is 25 rows of 50", G.rows === 25 && fits());
  t.check("the id and title are right", G.id === "ripple-tank" && G.title === "Ripple Tank");
  t.check("the status line has the name", g.row(0).startsWith("RIPPLE TANK "));
  t.check("it opens with one pebble already in the water", !g.peek().T.calm && marks() > 10 && status() === "rippling" && live.size === 1);
  t.check("the tank has a dim line above and below", g.row(1) === "┄".repeat(50) && g.row(22) === "┄".repeat(50) && g.look(0, 1) === true);
  t.check("every message fits the row", Object.keys(R.SAYS).every((k) => R.SAYS[k].length <= 50) && R.SAYS.wall.length <= 37 && R.SAYS.wallKeys.length <= 37);
  t.check("the buttons are on the last row", ["rain", "wall", "calm", "damping", "less", "more"].every((w) => g.row(24).includes(w)) && g.row(24)[40] === "3");
  g.go(600);
  {
    // What is drawn is what the rules say each height looks like.
    const T = g.peek().T;
    let wrong = 0, crests = 0, troughs = 0;
    for (let r = 0; r < 20; r++) for (let c = 0; c < 50; c++) {
      const want = R.glyph(R.heightAt(T, c, r)), ch = g.peek().screen.charAt(c, 2 + r);
      if (ch !== want.ch || (ch !== " " && g.look(c, 2 + r) !== want.look)) wrong++;
      if (R.CRESTS.includes(ch)) crests++;
      if (R.TROUGHS.includes(ch)) troughs++;
    }
    t.check("each character is the one for the height of the water there", wrong === 0 && crests > 5 && troughs > 5, wrong + " " + crests + " " + troughs);
  }
  g.go(25000);
  t.check("left alone, the water goes calm and the picture is empty", g.peek().T.calm && marks() === 0 && status() === "calm");
  t.check("and then the timer stops", live.size === 0 && g.peek().timer === null);
  {
    const was = writes(), steps = g.peek().T.steps;
    g.go(3000);
    t.check("calm water does no work at all", writes() === was && g.peek().T.steps === steps && live.size === 0);
  }

  t.section("Ripple Tank: the mouse");
  g.click(25, 12);
  t.check("a click drops a pebble there and starts the timer again", !g.peek().T.calm && R.heightAt(g.peek().T, 25, 10) < -1 && live.size === 1 && status() === "rippling" && g.peek().screen.charAt(25, 12) === "U");
  g.go(660);
  {
    let c0 = 99, c1 = -1, r0 = 99, r1 = -1;
    tankText().forEach((line, r) => Array.from(line).forEach((ch, c) => { if (ch !== " ") { c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, r); r1 = Math.max(r1, r); } }));
    const across = c1 - c0 + 1, tall = r1 - r0 + 1;
    t.check("on screen the ring is about twice as many columns as rows (" + across + " by " + tall + ")", across / tall > 1.6 && across / tall < 2.4 && across > 16);
    t.check("the ring has left the middle", g.peek().screen.charAt(25, 12) !== "U" && fits());
  }
  {
    const steps = g.peek().T.steps;
    g.go(990);
    const did = g.peek().T.steps - steps;
    t.check("it takes about 30 steps a second (" + did + " in 0.99 s)", did >= 28 && did <= 31);
    t.clock.now += 60 * 1000;      // the Mac stalls for a minute
    const was = g.peek().T.steps;
    g.peek().tick();
    t.check("a stall is not made up for with a jump", g.peek().T.steps - was <= 2);
  }
  g.click(0, 2); g.click(49, 21);
  t.check("pebbles can go in the very corners", R.heightAt(g.peek().T, 0, 0) < -1 && R.heightAt(g.peek().T, 49, 19) < -1 && fits());
  {
    const before = Array.from(g.peek().T.h);
    g.click(25, 0); g.click(25, 1); g.click(25, 22); g.click(25, 23); g.click(23, 24); g.click(40, 24);
    t.check("a click outside the tank drops nothing", g.peek().T.h.every((v, i) => v === before[i]));
  }
  // Press a button on the last row.
  const press = (word) => { g.click(g.row(24).indexOf(word) + 1, 24); };
  press("calm");
  t.check("a click on calm stills the water", g.peek().T.calm && marks() === 0 && status() === "calm");
  g.go(100);
  t.check("and the timer stops again", live.size === 0);
  press("more");
  t.check("a click on more turns the damping up", g.peek().view.damping === 3 && g.row(24)[40] === "4");
  press("less"); press("less");
  t.check("a click on less turns it down", g.peek().view.damping === 1 && g.row(24)[40] === "2");
  press("rain");
  t.check("a click on rain starts the rain", g.peek().view.rain && g.row(24).startsWith("[rain]") && status() === "raining" && live.size === 1 && g.look(1, 24) === false);
  g.go(5000);
  t.check("raindrops fall by themselves", !g.peek().T.calm && marks() > 20);
  g.go(40000);
  t.check("while it rains the water never goes calm", !g.peek().T.calm && live.size === 1 && biggest(g.peek().T) < 10 && fits());
  press("rain");
  t.check("a second click stops the rain", !g.peek().view.rain && g.row(24).startsWith(" rain ") && g.look(1, 24) === true);
  g.go(60000);
  t.check("after the rain the water goes calm and the timer stops", g.peek().T.calm && live.size === 0 && status() === "calm");

  t.section("Ripple Tank: walls");
  press("wall");
  t.check("a click on wall turns wall mode on", g.peek().view.wallMode && g.row(24).includes("[wall]") && g.row(23).trim() === R.SAYS.wall);
  g.click(30, 10);
  t.check("in wall mode a click draws a wall", R.isWall(g.peek().T, 30, 8) && g.peek().screen.charAt(30, 10) === "#" && typeof g.look(30, 10) === "string" && g.peek().T.calm);
  t.check("with a wall there is a button to clear them", g.row(23).endsWith("clear walls") && g.row(23).startsWith(R.SAYS.wall + " "));
  g.click(30, 10);
  t.check("a click on a wall rubs it out", !R.isWall(g.peek().T, 30, 8) && g.peek().screen.charAt(30, 10) === " " && !g.row(23).includes("clear walls"));
  {
    // Dragging with the button held draws a line of walls, and the click
    // that ends the drag does not rub the last one out.
    const pre = g.root.children[0];
    const drag = (col, row, buttons) => pre.listeners.mousemove({ clientX: col * 10 + 5, clientY: row * 13 + 6, buttons });
    for (let c = 10; c <= 20; c++) drag(c, 6, 1);
    g.click(20, 6);
    const T = g.peek().T;
    t.check("dragging draws a line of walls", [10, 11, 15, 19, 20].every((c) => R.isWall(T, c, 4)) && R.countWalls(T) === 11 && g.row(6).slice(10, 21) === "#".repeat(11));
    drag(40, 6, 0);
    t.check("moving without the button held draws nothing", R.countWalls(T) === 11);
    g.click(20, 6);
    t.check("a plain click afterwards rubs out as usual", !R.isWall(T, 20, 4) && R.countWalls(T) === 10);
    drag(25, 0, 1); drag(25, 23, 1); drag(25, 24, 1);
    t.check("dragging outside the tank draws nothing", R.countWalls(T) === 10);
    drag(25, 6, 0);
  }
  t.check("the walls are saved as they are drawn", JSON.parse(t.store[SAVE]).walls[4].slice(10, 20) === "#".repeat(10));
  press("wall");
  t.check("a second click on wall goes back to pebbles", !g.peek().view.wallMode && g.row(24).includes(" wall ") && g.row(23).trim() === R.SAYS.hint);
  {
    const pre = g.root.children[0];
    pre.listeners.mousemove({ clientX: 305, clientY: 10 * 13 + 6, buttons: 1 });
    t.check("out of wall mode, dragging draws no wall", R.countWalls(g.peek().T) === 10);
    pre.listeners.mousemove({ clientX: 305, clientY: 10 * 13 + 6, buttons: 0 });
  }
  g.click(15, 6);
  t.check("a pebble on a wall is not dropped, and it says why", g.peek().T.calm && g.row(23).trim() === R.SAYS.onWall && live.size === 0);
  g.click(15, 4);
  t.check("the next click clears the message", g.row(23).trim() === R.SAYS.hint && !g.peek().T.calm);
  g.go(1500);
  {
    // The pebble went in just above the wall (row 4 of the tank is the
    // wall; the pebble is at row 2). The wall cells stay dry.
    const T = g.peek().T;
    let wet = 0;
    for (let c = 10; c < 20; c++) for (let y = 8; y < 10; y++) if (T.h[y * W + c] !== 0) wet++;
    t.check("the wall stays dry and is drawn over the water", wet === 0 && g.row(6).slice(10, 20) === "#".repeat(10));
  }

  t.section("Ripple Tank: the keys");
  g.tap("c");
  t.check("C stills the water", g.peek().T.calm && marks() === 10);
  g.tap("right");
  t.check("the first arrow shows a marker in the middle", g.peek().view.cursor.col === 25 && g.peek().view.cursor.row === 10 && g.peek().screen.charAt(25, 12) === "+" && g.row(23).trim() === R.SAYS.keys);
  g.tap("right"); g.tap("down"); g.tap("down");
  t.check("the arrows move it", g.peek().view.cursor.col === 26 && g.peek().view.cursor.row === 12 && g.peek().screen.charAt(26, 14) === "+" && g.peek().screen.charAt(25, 12) === " ");
  g.tap("left"); g.tap("left"); g.tap("up");
  t.check("left and up too", g.peek().view.cursor.col === 24 && g.peek().view.cursor.row === 11);
  g.tap("space");
  t.check("Space drops a pebble at the marker", !g.peek().T.calm && R.heightAt(g.peek().T, 24, 11) < -1 && live.size === 1);
  g.tap("c");
  g.tap("enter");
  t.check("Enter does the same", !g.peek().T.calm && R.heightAt(g.peek().T, 24, 11) < -1);
  for (let i = 0; i < 60; i++) g.tap("left");
  for (let i = 0; i < 30; i++) g.tap("up");
  t.check("the marker stops at the top left corner", g.peek().view.cursor.col === 0 && g.peek().view.cursor.row === 0 && g.peek().screen.charAt(0, 2) === "+");
  for (let i = 0; i < 60; i++) g.tap("right");
  for (let i = 0; i < 30; i++) g.tap("down");
  t.check("and at the bottom right corner", g.peek().view.cursor.col === 49 && g.peek().view.cursor.row === 19 && g.peek().screen.charAt(49, 21) === "+" && fits());
  g.tap("w");
  t.check("W turns wall mode on", g.peek().view.wallMode && g.row(23).startsWith(R.SAYS.wallKeys));
  g.tap("space");
  t.check("in wall mode Space draws a wall at the marker", R.isWall(g.peek().T, 49, 19) && R.countWalls(g.peek().T) === 11);
  g.tap("space");
  t.check("and Space again rubs it out", !R.isWall(g.peek().T, 49, 19) && R.countWalls(g.peek().T) === 10);
  g.tap("x");
  t.check("X takes every wall away", R.countWalls(g.peek().T) === 0 && !g.row(6).includes("#") && JSON.parse(t.store[SAVE]).walls.join("").indexOf("#") < 0);
  g.tap("space");
  g.click(40, 23);
  t.check("so does a click on clear walls", R.countWalls(g.peek().T) === 0 && g.peek().view.wallMode);
  g.tap("w");
  t.check("W again goes back to pebbles", !g.peek().view.wallMode);
  g.tap("c");
  g.tap("r");
  t.check("R starts the rain", g.peek().view.rain && status() === "raining" && live.size === 1);
  g.tap("r");
  t.check("R again stops it", !g.peek().view.rain);
  g.tap("r"); g.go(900); g.tap("c");
  t.check("C stops the rain as well as the waves", !g.peek().view.rain && g.peek().T.calm && status() === "calm");
  g.tap("3");
  g.tap("m");
  t.check("M is more damping", g.peek().view.damping === 3 && g.row(24)[40] === "4");
  g.tap("m"); g.tap("m"); g.tap("m");
  t.check("it stops at 5", g.peek().view.damping === 4 && g.row(24)[40] === "5");
  g.tap("l");
  t.check("L is less damping", g.peek().view.damping === 3);
  for (let i = 0; i < 9; i++) g.tap("l");
  t.check("it stops at 1", g.peek().view.damping === 0 && g.row(24)[40] === "1");
  t.check("the digits 1 to 5 set the damping", ["1", "2", "3", "4", "5"].every((d) => { g.tap(d); return g.peek().view.damping === Number(d) - 1 && g.row(24)[40] === d && JSON.parse(t.store[SAVE]).damping === Number(d) - 1; }));
  {
    const before = JSON.stringify([g.peek().view.damping, g.peek().view.rain, g.peek().view.wallMode, g.peek().T.calm, R.countWalls(g.peek().T)]);
    ["0", "6", "9", "a", "z", "q", "n"].forEach((k) => g.tap(k));
    t.check("other keys do nothing", JSON.stringify([g.peek().view.damping, g.peek().view.rain, g.peek().view.wallMode, g.peek().T.calm, R.countWalls(g.peek().T)]) === before);
  }
  g.tap("5");
  g.click(25, 12);
  g.go(4000);
  t.check("at damping 5 a pebble is gone in under four seconds", g.peek().T.calm && live.size === 0);
  t.check("a click hides the keyboard's marker", g.peek().view.cursor === null && !tankText().join("").includes("+"));
  g.tap("3");

  t.section("Ripple Tank: what a tick costs");
  {
    g.tap("r");
    g.go(3000);
    const began = ms();
    g.go(30 * 600);
    const each = (ms() - began) / 600;
    t.check("with rain on, one tick with its drawing takes " + each.toFixed(3) + " ms on average (limit 2)", each < 2);
    g.tap("r");
  }

  // ----------------------------------------------------- pausing and saving
  t.section("Ripple Tank: pausing");
  g.tap("c"); g.tap("2");
  g.click(10, 5); g.click(38, 17);
  g.go(700);
  {
    G.pause();
    const frozen = Array.from(g.peek().T.h), picture = tankText().join("\n");
    t.check("pausing stops the timer and says so", live.size === 0 && g.peek().timer === null && g.row(23).trim() === R.SAYS.paused);
    g.go(5000);
    g.tap("c"); g.tap("r"); g.tap("w"); g.tap("space"); g.tap("5");
    g.click(25, 12); g.click(1, 24); g.click(18, 24);
    t.check("nothing moves and no key or click counts while paused", g.peek().T.h.every((v, i) => v === frozen[i]) && !g.peek().view.rain && !g.peek().view.wallMode && g.peek().view.damping === 1 && live.size === 0);
    t.check("the picture stays up while paused", tankText().join("\n") === picture && marks() > 20);
    G.pause();
    t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
    G.resume();
    t.check("after a long pause the water is just as it was", g.peek().T.h.every((v, i) => v === frozen[i]) && live.size === 1 && g.row(23).trim() === R.SAYS.hint);
    G.resume();
    t.check("resuming twice starts only one timer", live.size === 1);
    const steps = g.peek().T.steps;
    g.peek().tick();
    t.check("it carries on without a jump", g.peek().T.steps - steps <= 1);
    g.go(1000);
    t.check("and the waves move again", g.peek().T.steps - steps >= 28 && !g.peek().T.h.every((v, i) => v === frozen[i]));
  }
  {
    // Calm water, paused and resumed: still no timer.
    g.tap("c");
    g.go(100);
    G.pause(); G.resume();
    t.check("pausing calm water and coming back starts no timer", live.size === 0 && g.peek().T.calm);
  }
  {
    // Pause, then close, then open again.
    g.tap("w");
    g.click(5, 5); g.click(6, 5); g.click(44, 20);
    g.tap("w");
    g.tap("4"); g.tap("r");
    g.go(1500);
    G.pause();
    const walls = R.packWalls(g.peek().T).join();
    t.clock.now += 10 * 60 * 1000;
    G.stop();
    t.check("stop leaves nothing running", live.size === 0 && g.peek().timer === null && g.peek().screen === null && g.root.children.length === 0);
    const kept = Array.from(g.peek().T.h), steps = g.peek().T.steps;
    g.peek().tick(); g.peek().tick();
    G.key("space"); G.key("r"); G.pause(); G.resume();
    t.check("a closed game does nothing at all", g.peek().T.h.every((v, i) => v === kept[i]) && g.peek().T.steps === steps && live.size === 0);
    const saved = JSON.parse(t.store[SAVE]);
    t.check("the save holds the walls and the settings, and no waves", Object.keys(saved).sort().join() === "damping,rain,v,walls" && saved.walls.join() === walls && saved.damping === 3 && saved.rain === true);
    t.clock.now += 24 * 60 * 60 * 1000;     // a day later
    g = t.open(G);
    t.check("pause, close, reopen: the walls, the damping and the rain are back", R.packWalls(g.peek().T).join() === walls && R.countWalls(g.peek().T) === 3 && g.peek().view.damping === 3 && g.peek().view.rain && !g.peek().view.paused && live.size === 1);
    t.check("the reopened screen shows them", g.row(5).slice(5, 7) === "##" && g.row(20)[44] === "#" && g.row(24)[40] === "4" && g.row(24).startsWith("[rain]") && status() === "raining" && !g.peek().view.wallMode);
    t.check("the old waves are not brought back: only the opening pebble", g.peek().T.steps === 0);
    g.go(2000);
    t.check("and it runs", g.peek().T.steps > 50);
    g.tap("r"); g.tap("x"); g.tap("3");
    G.stop();
    t.check("closing with rain on leaves nothing running either", live.size === 0);
  }

  t.section("Ripple Tank: damaged saves");
  {
    const opens = (text) => {
      t.store[SAVE] = text;
      let ok = true, g3 = null;
      try { g3 = t.open(G); g3.go(300); } catch (e) { ok = false; }
      const good = ok && R.countWalls(g3.peek().T) === 0 && g3.peek().view.damping === 2 && g3.peek().view.rain === false && g3.rows().every((r) => r.length === 50) && allFinite(g3.peek().T);
      G.stop();
      return good;
    };
    t.check("a save that is not JSON gives a plain tank", opens("{{{not json"));
    t.check("a save of the wrong shape gives a plain tank", opens("7") && opens("[]") && opens("null") && opens('"walls"') && opens(JSON.stringify({ walls: [1, 2], damping: "lots", rain: "yes" })));
    t.store[SAVE] = JSON.stringify({ v: 1, walls: new Array(20).fill("#".repeat(25) + ".".repeat(25)), damping: 99, rain: 1 });
    const g4 = t.open(G);
    t.check("a half good save keeps the walls and tidies the rest", R.countWalls(g4.peek().T) === 500 && g4.peek().view.damping === 4 && g4.peek().view.rain === false);
    g4.go(2000);
    let leaked = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < 25; x++) if (g4.peek().T.h[y * W + x] !== 0) leaked++;
    t.check("and the opening pebble lands on water, not on the walls", leaked === 0 && g4.peek().T.steps > 0);
    G.stop();
    t.store[SAVE] = JSON.stringify({ v: 1, walls: new Array(20).fill("#".repeat(50)), damping: -3, rain: true });
    const g5 = t.open(G);
    g5.go(1000);
    t.check("a tank that is all wall still opens", R.countWalls(g5.peek().T) === 1000 && g5.peek().view.damping === 0 && g5.rows().slice(2, 22).every((r) => r === "#".repeat(50)) && allFinite(g5.peek().T));
    G.stop();
    t.check("nothing is left running at the end", live.size === 0);
  }
};
