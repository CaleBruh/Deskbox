// The checks for Repeat the Pattern.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time.
  vm.runInContext("Math.random = function () { return 0.61; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { repeatThePattern: G } = await t.load("arcade/games/repeat-the-pattern.js");
  const R = G.rules, P = R.PADS;
  const copy = (v) => JSON.parse(JSON.stringify(v));

  t.section("Repeat the Pattern: the pads");
  t.check("there are four pads: up, left, right and down, each with its own mark and colour", P.length === 4 && P.map((p) => p.id).join() === "up,left,right,down" && new Set(P.map((p) => p.mark)).size === 4 && new Set(P.map((p) => p.colour)).size === 4 && P.every((p) => /^#[0-9a-f]{6}$/.test(p.colour) && p.mark.length === 1));
  t.check("each has its own shape, 9 wide and 5 tall, all the same size", P.every((p) => p.shape.length === R.PAD_H && p.shape.every((row) => row.length === R.PAD_W && /^[# ]+$/.test(row))) && new Set(P.map((p) => p.shape.join("/"))).size === 4 && P.every((p) => R.cellsOf(p).length >= 25 && R.cellsOf(p).length <= 27));
  const edges = P.map((p) => R.cellsOf(p).filter((c) => c.edge).length);
  t.check("an unlit pad is only its outline, so lit and unlit differ in shape, not just colour", edges.every((n) => n >= 12 && n <= 20) && P.every((p) => R.cellsOf(p).every((c) => p.shape[c.y][c.x] === "#")), edges.join());

  t.section("Repeat the Pattern: the rules");
  const dealRng = t.seeded("patterns");
  let triples = 0, outside = 0;
  const used = [0, 0, 0, 0];
  for (let k = 0; k < 300; k++) {
    const seq = R.patternOf(R.LONGEST, dealRng);
    if (seq.length !== R.LONGEST) outside++;
    seq.forEach((pad, i) => { if (!(pad >= 0 && pad <= 3)) outside++; else used[pad]++; if (i >= 2 && seq[i - 1] === pad && seq[i - 2] === pad) triples++; });
  }
  t.check("a pattern uses all four pads about equally, and never the same one three times running", outside === 0 && triples === 0 && used.every((n) => n > 2700 && n < 3300), used.join() + " triples " + triples);
  let steady = true;
  for (let n = 1; n < 60; n++) { const a = R.paceAt(n), b = R.paceAt(n + 1); if (b.on > a.on || b.gap > a.gap || b.on < 230 || b.gap < 90) steady = false; }
  t.check("the showing speeds up a little as the pattern grows, down to a limit", steady && R.paceAt(1).on === 560 && R.paceAt(1).gap === 220 && R.paceAt(8).on < R.paceAt(1).on && R.paceAt(8).on > 380 && R.paceAt(60).on === 230 && R.paceAt(60).gap === 90 && R.showMs(1) === R.LEAD_MS + 780);
  const seq5 = [2, 2, 0, 3, 1], pace5 = R.paceAt(5), each5 = pace5.on + pace5.gap;
  const litOk = seq5.every((pad, i) => R.litAt(seq5, R.LEAD_MS + i * each5) === pad && R.litAt(seq5, R.LEAD_MS + i * each5 + pace5.on - 1) === pad && R.litAt(seq5, R.LEAD_MS + i * each5 + pace5.on) === -1 && R.litAt(seq5, R.LEAD_MS + (i + 1) * each5 - 1) === -1 && R.stepAt(5, R.LEAD_MS + i * each5 + 5) === i);
  t.check("the pads light one at a time, with a dark gap after each, and nothing before or after", litOk && R.litAt(seq5, 0) === -1 && R.litAt(seq5, R.LEAD_MS - 1) === -1 && R.litAt(seq5, R.showMs(5)) === -1 && R.litAt(seq5, R.showMs(5) + 99999) === -1 && R.stepAt(5, 0) === -1 && R.litAt([], 5000) === -1);

  let rng = t.seeded("pattern");
  let run = R.newRun();
  t.check("nothing can be pressed before the run starts", run.phase === "idle" && R.press(run, 0, 0) === "ignored" && R.advance(run, 99999, rng) === null);
  R.begin(run, 1000, rng);
  t.check("a run starts by showing a pattern of one step", run.phase === "show" && run.sequence.length === 1 && run.length === 1 && run.cleared === 0 && run.since === 1000);
  const early = R.press(run, run.sequence[0], 1100), notYet = R.advance(run, 1000 + R.showMs(1) - 1, rng), turn = R.advance(run, 1000 + R.showMs(1), rng);
  t.check("presses made during the showing are ignored; then it is your turn", early === "ignored" && notYet === null && turn === "turn" && run.phase === "input" && run.at === 0);
  const firstPad = run.sequence[0];
  const done1 = R.press(run, firstPad, 3000);
  t.check("repeating the whole pattern clears the round", done1 === "cleared" && run.phase === "cleared" && run.cleared === 1 && run.until === 3000 + R.CLEARED_MS && R.press(run, 0, 3100) === "ignored");
  const wait1 = R.advance(run, 3000 + R.CLEARED_MS - 1, rng), next1 = R.advance(run, 3000 + R.CLEARED_MS, rng);
  t.check("then one more step is added to the same pattern, and it is shown again", wait1 === null && next1 === "next" && run.phase === "show" && run.sequence.length === 2 && run.length === 2 && run.sequence[0] === firstPad && run.since === 3000 + R.CLEARED_MS);
  // Play up to a pattern of five.
  let now = 10000;
  const repeatAll = () => { now += R.showMs(run.sequence.length); R.advance(run, now, rng); const out = run.sequence.slice().map((pad) => R.press(run, pad, (now += 400))); now += R.CLEARED_MS; R.advance(run, now, rng); return out; };
  const out2 = repeatAll(); repeatAll(); repeatAll();
  t.check("each step repeated in order counts, and only the last one clears", out2.join() === "ok,cleared" && run.sequence.length === 5 && run.cleared === 4 && run.phase === "show");
  now += R.showMs(5); R.advance(run, now, rng);
  R.press(run, run.sequence[0], now); R.press(run, run.sequence[1], now);
  const needed = run.sequence[2], other = (needed + 1) % 4;
  const bad = R.press(run, other, now);
  t.check("one wrong pad ends the run, and it remembers which pad it should have been", bad === "wrong" && run.phase === "over" && run.wrong.pressed === other && run.wrong.needed === needed && run.cleared === 4 && R.press(run, needed, now) === "ignored" && R.advance(run, now + 99999, rng) === null && R.runToSave(run) === null);

  // To the very end.
  run = R.newRun(); R.begin(run, 0, rng); now = 0;
  while (run.phase !== "won" && now < 1e8) repeatAll();
  t.check("the pattern stops growing at 40 steps: repeat that and the run is won", run.phase === "won" && run.cleared === R.LONGEST && run.sequence.length === R.LONGEST && R.LONGEST === 40 && R.press(run, 0, now) === "ignored" && R.runToSave(run) === null);

  // Putting the game away.
  const midRun = (phase) => {
    const r = R.newRun(), deal = t.seeded("mid-" + phase);
    let clock = 0;
    R.begin(r, 0, deal);
    while (r.sequence.length < 12) { clock += R.showMs(r.sequence.length); R.advance(r, clock, deal); r.sequence.slice().forEach((pad) => R.press(r, pad, clock)); clock += R.CLEARED_MS; R.advance(r, clock, deal); }
    if (phase === "show") return r;
    clock += R.showMs(12); R.advance(r, clock, deal);
    if (phase === "input") { for (let i = 0; i < 7; i++) R.press(r, r.sequence[i], clock); return r; }
    r.sequence.slice().forEach((pad) => R.press(r, pad, clock));
    return r;       // cleared
  };
  const inShow = midRun("show"), inInput = midRun("input"), inCleared = midRun("cleared");
  const oldShow = inShow.sequence.join(""), oldInput = inInput.sequence.join("");
  const s1 = R.settle(inShow), s2 = R.settle(inInput), s3 = R.settle(inCleared);
  t.check("put away while a pattern is showing: the pattern is dropped, the length and score are kept", s1 === "waiting" && inShow.sequence.length === 0 && inShow.length === 12 && inShow.cleared === 11 && JSON.stringify(R.runToSave(inShow)) === '{"length":12}');
  t.check("put away part of the way through repeating it: the same, and it is not a miss", s2 === "waiting" && inInput.sequence.length === 0 && inInput.at === 0 && inInput.length === 12 && inInput.cleared === 11 && inInput.wrong === null);
  t.check("put away just after a round was cleared: the next length is what waits", s3 === "waiting" && inCleared.length === 13 && inCleared.cleared === 12 && R.settle(inCleared) === "waiting" && inCleared.length === 13);
  const again = t.seeded("again");
  const started = R.carryOn(inShow, 50000), tooSoon = R.advance(inShow, 50000 + R.COUNTDOWN_MS - 1, again), go = R.advance(inShow, 50000 + R.COUNTDOWN_MS, again);
  R.carryOn(inInput, 50000); R.advance(inInput, 60000, again);
  t.check("coming back counts down, then shows a new pattern of the same length, never the old one", started === true && tooSoon === null && go === "go" && inShow.phase === "show" && inShow.sequence.length === 12 && inShow.sequence.join("") !== oldShow && inInput.sequence.length === 12 && inInput.sequence.join("") !== oldInput && inShow.since === 50000 + R.COUNTDOWN_MS && R.COUNTDOWN_MS === 3000);
  const idleRun = R.newRun(), lost = midRun("input"); R.press(lost, (lost.sequence[7] + 1) % 4, 0);
  t.check("putting away a run that is not going changes nothing", R.settle(idleRun) === "idle" && R.settle(lost) === "over" && R.carryOn(idleRun, 0) === false && R.carryOn(lost, 0) === false && R.runToSave(idleRun) === null);

  // Saving.
  const back = R.runFromSave({ length: 12 });
  t.check("a run that was put away comes back at the length it had reached", !!back && back.phase === "waiting" && back.length === 12 && back.cleared === 11 && back.sequence.length === 0);
  const thrown = [null, "x", 7, [], {}, { length: 0 }, { length: -3 }, { length: 41 }, { length: 2.5 }, { length: "12" }, { length: null }, { length: 1e9 }].map(R.runFromSave);
  t.check("a damaged saved run is thrown away", thrown.every((r) => r === null), thrown.map((r) => (r === null ? "." : "X")).join(""));
  t.check("the saved best is checked too", R.tidyBest(null) === 0 && R.tidyBest("lots") === 0 && R.tidyBest(-4) === 0 && R.tidyBest(2.5) === 0 && R.tidyBest(17) === 17 && R.tidyBest(1e12) === 40 && R.tidyBest({}) === 0);

  const big = Object.assign(R.newRun(), { sequence: new Array(40).fill(0), length: 40, at: 39, cleared: 39, until: 9e6, wrong: { pressed: 2, needed: 1 } });
  const said = ["idle", "show", "input", "cleared", "over", "won", "countdown", "waiting"].map((phase) => R.say(Object.assign({}, big, { phase }), 0, true));
  said.push(R.say(Object.assign({}, big, { phase: "cleared", length: 39, cleared: 39 }), 0, true));
  t.check("everything it can say fits its row", said.every((s) => s.length > 0 && s.length <= 50) && R.say(Object.assign({}, big, { phase: "show", sequence: [1] }), 0) === "watch: 1 step", said.map((s) => s.length).join());

  t.section("Repeat the Pattern: test players");
  // A player who watches the pattern the rules show and presses it back,
  // one press every 450 ms. "slip" is the chance of pressing a wrong pad
  // at any one step.
  const playOut = (seed, slip) => {
    const deal = t.seeded(seed), mind = t.seeded(seed + "-mind"), r = R.newRun();
    let clock = 0;
    R.begin(r, clock, deal);
    while (r.phase !== "over" && r.phase !== "won") {
      clock += R.showMs(r.sequence.length);
      R.advance(r, clock, deal);
      const seq = r.sequence.slice();
      for (let i = 0; i < seq.length && r.phase === "input"; i++) {
        clock += 450;
        R.press(r, mind.next() < slip ? (seq[i] + 1 + mind.int(3)) % 4 : seq[i], clock);
      }
      if (r.phase === "cleared") { clock += R.CLEARED_MS; R.advance(r, clock, deal); }
    }
    return { run: r, secs: Math.round(clock / 1000) };
  };
  const perfect = playOut("perfect", 0);
  t.check("a player with perfect memory repeats all 40 steps and wins, in about a quarter of an hour", perfect.run.phase === "won" && perfect.run.cleared === 40 && perfect.secs > 600 && perfect.secs < 1100, perfect.secs + " s");
  const trial = (slip) => {
    const out = [];
    for (let k = 0; k < 40; k++) out.push(playOut("p" + slip + "-" + k, slip));
    const got = out.map((o) => o.run.cleared).sort((a, b) => a - b), secs = out.map((o) => o.secs).sort((a, b) => a - b);
    return { low: got[0], mid: got[20], high: got[39], secs: secs[20], won: out.filter((o) => o.run.phase === "won").length };
  };
  const p2 = trial(0.02), p5 = trial(0.05), p15 = trial(0.15);
  const told = (name, m) => name + ": " + m.low + " to " + m.high + " steps (middle " + m.mid + "), about " + m.secs + " s";
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect memory: all 40 steps in " + perfect.secs + " s");
    [told("slips on 2% of steps", p2), told("slips on 5% of steps", p5), told("slips on 15% of steps", p15)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player who slips on one step in fifty reaches about 8 to 14 steps", p2.mid >= 7 && p2.mid <= 15 && p2.secs >= 30 && p2.won === 0, told("2%", p2));
  t.check("more slips mean a shorter run", p5.mid < p2.mid && p15.mid < p5.mid && p5.mid >= 3 && p15.high < 20, told("5%", p5) + "; " + told("15%", p15));

  t.section("Repeat the Pattern: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  // Which pads are lit: the ones drawn in solid blocks.
  const litPads = () => {
    const found = {};
    g.rows().forEach((row, y) => { for (let x = 0; x < 50; x++) if (row[x] === "█") { const i = P.findIndex((p) => p.colour === g.look(x, y)); found[i] = (found[i] || 0) + 1; } });
    return Object.keys(found).map((k) => k + ":" + (found[k] === R.cellsOf(P[k]).length ? 25 : "part")).join();
  };
  const CLICK = [[24, 4], [10, 8], [38, 8], [24, 12]];      // a cell inside each pad
  // Give the run a chosen pattern and make it the player's turn.
  const myTurn = (sequence) => { const r = T().run; r.sequence = sequence.slice(); r.length = sequence.length; r.at = 0; r.phase = "input"; g.go(30); };
  t.check("it is 18 rows of 50", G.rows === 18 && g.rows().length === 18 && g.rows().every((r) => r.length === 50) && G.id === "repeat-the-pattern" && G.title === "Repeat the Pattern");
  t.check("before the first run: the name, what to do and a start button", T().run.phase === "idle" && /^REPEAT THE PATTERN +repeated 0   best 0$/.test(g.row(0)) && g.row(16).trim() === "watch the pads light up, then repeat them" && /^\[start\] +space or enter$/.test(g.row(17).trim()) && timers.size === 1);
  t.check("the four pads are drawn as faint outlines where the arrow keys are", litPads() === "" && g.row(2).trim() === "^" && g.row(2).indexOf("^") === 24 && g.row(5).trim() === "^     ^" && g.row(8).slice(6, 15) === "<<<     <" && g.row(8).slice(34, 43) === ">     >>>" && g.row(6).slice(20, 29) === "^^^^^^^^^" && g.row(10).slice(20, 29) === "vvvvvvvvv" && g.row(14).trim() === "v" && g.look(24, 2) === P[0].faint && g.look(6, 8) === P[1].faint && g.look(42, 8) === P[2].faint && g.look(24, 14) === P[3].faint);
  ["up", "left", "right", "down"].forEach((k) => g.tap(k)); CLICK.forEach((c) => g.click(c[0], c[1])); g.go(2000);
  t.check("the pads do nothing until a run is started", T().run.phase === "idle" && litPads() === "");
  g.tap("space");
  const p0 = T().run.sequence[0];
  t.check("Space starts the run: first a short wait with nothing lit", T().run.phase === "show" && T().run.sequence.length === 1 && litPads() === "" && g.row(8).slice(20, 29).trim() === "watch" && g.row(16).trim() === "watch: 1 step" && g.row(17).trim() === "the arrow keys, or click a pad");
  g.go(R.LEAD_MS + 60);
  t.check("then the pad lights: filled with solid blocks in its own colour, the others still outlines", litPads() === p0 + ":25" && g.row(8).slice(20, 29).trim() === "1 of 1");
  g.tap(P[p0].id); g.click(CLICK[p0][0], CLICK[p0][1]);
  t.check("pressing during the showing does nothing", T().run.phase === "show" && T().run.at === 0);
  g.go(R.paceAt(1).on);
  const dark = litPads() === "";
  g.go(R.paceAt(1).gap + 30);
  t.check("it goes dark again, and then it is your turn", dark && T().run.phase === "input" && g.row(16).trim() === "your turn: step 1 of 1" && g.row(8).slice(20, 29).trim() === "0 of 1" && litPads() === "");
  g.tap(P[p0].id);
  t.check("pressing the right pad lights it for a moment and clears the round", T().run.phase === "cleared" && T().run.cleared === 1 && litPads() === p0 + ":25" && g.row(16).trim() === "all 1 step right. one more is coming" && /repeated 1   best 1$/.test(g.row(0)) && JSON.parse(t.store.repeatThePatternBest_v1) === 1);
  g.go(300);
  const flashGone = litPads() === "";
  g.go(R.CLEARED_MS);
  t.check("the light goes out, and the pattern comes back one step longer", flashGone && T().run.phase === "show" && T().run.sequence.length === 2 && T().run.sequence[0] === p0 && g.row(16).trim() === "watch: 2 steps");
  // Watch the whole of a longer showing and note what lights, in order.
  T().run.sequence = [3, 3, 1, 0, 2]; T().run.length = 5; T().run.since = t.clock.now;
  const watched = [];
  let lastSeen = "";
  for (let i = 0; i < R.showMs(5) / 30 + 5; i++) { g.go(30); const l = litPads(); if (l !== lastSeen) { watched.push(l); lastSeen = l; } }
  t.check("a pattern is shown one pad at a time, dark between each, the same pad twice told apart", watched.join("|") === "3:25||3:25||1:25||0:25||2:25|" && T().run.phase === "input", watched.join("|"));

  myTurn([0, 1, 2, 3]);
  const keyLights = [];
  ["up", "left", "right"].forEach((k) => { g.tap(k); keyLights.push(litPads()); });
  t.check("up, left, right and down each press their own pad", keyLights.join("|") === "0:25|1:25|2:25" && T().run.at === 3 && g.row(16).trim() === "your turn: step 4 of 4" && g.row(8).slice(20, 29).trim() === "3 of 4");
  g.tap("down");
  const allFour = T().run.phase === "cleared" && T().run.cleared === 4 && litPads() === "3:25";
  myTurn([0, 1, 2, 3]);
  const clickLights = [];
  CLICK.forEach((c) => { g.click(c[0], c[1]); clickLights.push(litPads()); });
  t.check("and each pad can be clicked instead", allFour && clickLights.join("|") === "0:25|1:25|2:25|3:25" && T().run.phase === "cleared");
  myTurn([0, 1, 2, 3]);
  g.click(20, 2); g.click(6, 6); g.click(42, 10);
  const corners = T().run.at;
  myTurn([0, 1, 2, 3]);
  g.click(24, 8); g.click(17, 4); g.click(2, 16); g.click(30, 8); g.click(24, 15);
  ["space", "enter", "a", "5"].forEach((k) => g.tap(k));
  t.check("a click anywhere on a pad counts; clicks between the pads and other keys do nothing", corners === 3 && T().run.at === 0 && T().run.phase === "input");
  myTurn([1, 1, 1, 2]);
  G.key("left"); G.key("left"); G.key("left"); G.key("left");
  const heldAt = T().run.at;
  G.keyUp("left"); G.key("left"); G.keyUp("left");
  t.check("a key held down counts once", heldAt === 1 && T().run.at === 2 && T().run.phase === "input");
  T().run.cleared = 3;
  g.go(400);
  g.tap("up");
  t.check("a wrong pad ends the run: it says which it was and which it needed, and lights the right one", T().run.phase === "over" && g.row(16).trim() === "that was up; it needed left. you repeated 3" && litPads() === "1:25" && /^\[again\] +a new best\.  space or enter$/.test(g.row(17).trim()) && JSON.parse(t.store.repeatThePatternRun_v1 || "null") === null);
  ["up", "left", "right", "down"].forEach((k) => g.tap(k)); CLICK.forEach((c) => g.click(c[0], c[1]));
  t.check("a pad pressed a moment too late does not throw the result away", T().run.phase === "over" && T().run.cleared === 3 && JSON.parse(t.store.repeatThePatternBest_v1) === 4);
  g.tap("enter");
  t.check("Enter starts again from one step, with the best kept", T().run.phase === "show" && T().run.sequence.length === 1 && T().run.cleared === 0 && /repeated 0   best 4$/.test(g.row(0)) && litPads() === "");
  myTurn([2]); g.tap("left");
  const overAgain = T().run.phase === "over" && /^\[again\] +space or enter$/.test(g.row(17).trim());
  g.click(g.find("[").col + 3, 17);
  t.check("the again button starts a run too", overAgain && T().run.phase === "show" && T().run.sequence.length === 1);
  myTurn(new Array(40).fill(0).map((v, i) => i % 4)); T().run.at = 39; T().run.cleared = 39;
  g.tap("down");
  const lastRound = g.row(16).trim() === "all 40 steps right" && /repeated 40   best 40$/.test(g.row(0));
  g.go(R.CLEARED_MS + 60);
  t.check("repeating all 40 steps wins the run, and everything still fits", lastRound && T().run.phase === "won" && g.row(16).trim() === "all 40 steps. there is no longer pattern" && /^\[again\] +a new best\.  space or enter$/.test(g.row(17).trim()) && g.rows().every((r) => r.length === 50) && JSON.parse(t.store.repeatThePatternBest_v1) === 40);
  G.stop();
  t.wipe();

  t.section("Repeat the Pattern: pausing and saving");
  t.store.repeatThePatternBest_v1 = "6";
  g = t.open(G);
  g.click(g.find("[").col + 3, 17);
  T().run.sequence = [0, 2, 1, 3, 3, 0, 1]; T().run.length = 7; T().run.cleared = 6; T().run.since = t.clock.now;
  g.go(R.LEAD_MS + 60);
  const wasLit = litPads();
  G.pause();
  t.check("leaving the desktop in the middle of a showing puts every light out and says so", wasLit === "0:25" && timers.size === 0 && T().timer === null && litPads() === "" && T().run.phase === "waiting" && T().run.sequence.length === 0 && /^PAUSED +until you are back on the desktop$/.test(g.row(16)) && g.row(17).trim() === "the pattern was put away. a new one will come" && g.row(8).slice(20, 29).trim() === "");
  t.check("the run is saved: the length it had reached, and nothing of the pattern", t.store.repeatThePatternRun_v1 === '{"length":7}');
  ["up", "left", "right", "down", "space", "enter"].forEach((k) => g.tap(k)); CLICK.forEach((c) => g.click(c[0], c[1]));
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  T().tick();
  t.check("keys, clicks and three hours away change nothing while it is paused", T().run.phase === "waiting" && T().run.length === 7 && T().run.cleared === 6 && litPads() === "" && timers.size === 0);
  G.resume();
  const counting = T().run.phase === "countdown" && g.row(16).trim() === "a new pattern of 7 steps in 3" && g.row(8).slice(20, 29).trim() === "3" && timers.size === 1;
  g.go(1500);
  const midCount = g.row(16).trim() === "a new pattern of 7 steps in 2" && litPads() === "";
  g.tap("up"); g.click(24, 4);
  g.go(1560);
  t.check("coming back counts down 3, 2, 1 and then shows a new pattern of the same length", counting && midCount && T().run.phase === "show" && T().run.sequence.length === 7 && T().run.cleared === 6 && T().run.sequence.join("") !== "0213301" && g.row(16).trim() === "watch: 7 steps");
  g.go(R.showMs(7) + 30);
  T().run.sequence.slice(0, 4).forEach((pad) => g.tap(P[pad].id));
  const partWay = T().run.at === 4 && T().run.phase === "input";
  const before = T().run.sequence.join("");
  G.pause();
  t.check("pausing part of the way through your turn is not a miss: the round is put away", partWay && T().run.phase === "waiting" && T().run.length === 7 && T().run.cleared === 6 && T().run.wrong === null && litPads() === "");
  G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0 && t.store.repeatThePatternRun_v1 === '{"length":7}');
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  const reopened = T().run.phase === "countdown" && T().run.length === 7 && T().run.cleared === 6 && /repeated 6   best 6$/.test(g.row(0)) && g.row(16).trim() === "a new pattern of 7 steps in 3" && litPads() === "";
  g.go(R.COUNTDOWN_MS + 30);
  t.check("opening it again counts down and carries on at the same length with a new pattern", reopened && T().run.phase === "show" && T().run.sequence.length === 7 && T().run.sequence.join("") !== before);
  g.go(R.showMs(7) + 30);
  T().run.sequence.slice().forEach((pad) => g.tap(P[pad].id));
  const cleared7 = T().run.phase === "cleared" && T().run.cleared === 7;
  G.stop();
  t.check("closing just after a round was cleared keeps the next length", cleared7 && t.store.repeatThePatternRun_v1 === '{"length":8}' && JSON.parse(t.store.repeatThePatternBest_v1) === 7 && timers.size === 0);
  g = t.open(G);
  g.go(R.COUNTDOWN_MS + 30 + R.showMs(8) + 30);
  g.tap(P[(T().run.sequence[0] + 1) % 4].id);
  const lostIt = T().run.phase === "over";
  G.stop();
  g = t.open(G);
  t.check("a run that was lost does not come back", lostIt && T().run.phase === "idle" && T().run.cleared === 0 && T().best === 7 && JSON.parse(t.store.repeatThePatternRun_v1 || "null") === null);
  G.stop();

  t.store.repeatThePatternRun_v1 = "{ this is not a save";
  t.store.repeatThePatternBest_v1 = JSON.stringify({ best: "lots" });
  g = t.open(G);
  const junk1 = T().run.phase === "idle" && T().best === 0 && /best 0$/.test(g.row(0));
  G.stop();
  t.store.repeatThePatternRun_v1 = JSON.stringify({ length: 4000 });
  t.store.repeatThePatternBest_v1 = "23";
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh, and keeps what it can read", junk1 && T().run.phase === "idle" && T().run.sequence.length === 0 && T().best === 23 && g.rows().every((r) => r.length === 50));
  G.pause();
  const idlePause = /^PAUSED /.test(g.row(16)) && g.row(17).trim() === "" && T().run.phase === "idle";
  G.resume();
  g.go(4000);
  t.check("pausing when no run is going says so and starts nothing", idlePause && T().run.phase === "idle" && /^\[start\]/.test(g.row(17).trim()) && timers.size === 1);
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("up"); G.keyUp("up"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw && T().timer === null);
  t.wipe();
};
