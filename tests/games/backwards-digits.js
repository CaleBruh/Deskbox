// The checks for Backwards Digits.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time.
  vm.runInContext("Math.random = function () { return 0.23; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { backwardsDigits: G } = await t.load("arcade/games/backwards-digits.js");
  const R = G.rules;

  t.section("Backwards Digits: the digits");
  const dealRng = t.seeded("digits");
  let twins = 0, echoes = 0, stairs = 0, wrongSize = 0, unfair = 0;
  const used = new Array(10).fill(0), firsts = new Array(10).fill(0);
  for (let k = 0; k < 4000; k++) {
    const n = 3 + (k % 14), d = R.makeDigits(n, dealRng);
    if (d.length !== n || !d.every((v) => Number.isInteger(v) && v >= 0 && v <= 9)) wrongSize++;
    if (!R.isFair(d)) unfair++;
    firsts[d[0]]++;
    d.forEach((v, i) => {
      used[v]++;
      if (i >= 1 && d[i - 1] === v) twins++;
      if (i >= 2 && d[i - 2] === v) echoes++;
      if (i >= 2 && v - d[i - 1] === d[i - 1] - d[i - 2] && Math.abs(v - d[i - 1]) <= 2) stairs++;
    });
  }
  const sum = used.reduce((a, b) => a + b, 0);
  t.check("a string is the length asked for, 3 to 16, all single digits", wrongSize === 0 && R.FIRST === 3 && R.LONGEST === 16);
  t.check("no digit repeats next to itself, or comes straight back (7 3 7)", twins === 0 && echoes === 0, twins + " " + echoes);
  t.check("there are no easy runs: never three in a row going up or down by ones or twos", stairs === 0 && unfair === 0, stairs + " " + unfair);
  t.check("every digit is used about as often as the others, and any can come first", used.every((n) => n > sum * 0.085 && n < sum * 0.115) && firsts.every((n) => n > 300), used.join());
  t.check("the rule knows an easy string when it sees one", !R.isFair([1, 2, 3]) && !R.isFair([5, 4, 3, 2]) && !R.isFair([2, 4, 6]) && !R.isFair([9, 7, 5]) && !R.isFair([8, 9, 0]) && !R.isFair([4, 4, 1]) && !R.isFair([4, 1, 4]) && !R.isFair([1, 2, 12]) && R.isFair([1, 2, 4]) && R.isFair([3, 6, 9]) && R.isFair([7, 0, 4, 9, 1]) && R.mayFollow([], 5) && !R.mayFollow([5], 5));
  t.check("the right answer is the same digits in the opposite order", R.backwards([1, 4, 7]).join("") === "741" && R.judge([1, 4, 7], [7, 4, 1]) && !R.judge([1, 4, 7], [1, 4, 7]) && !R.judge([1, 4, 7], [7, 4]) && !R.judge([1, 4, 7], [7, 4, 1, 1]) && !R.judge([1, 4, 7], [7, 4, 2]) && R.judge([0, 5, 2, 9], [9, 2, 5, 0]));
  const each = R.ON_MS + R.GAP_MS;
  const showOk = [0, 1, 2, 3].every((i) => R.placeAt(4, R.LEAD_MS + i * each) === i && R.placeAt(4, R.LEAD_MS + i * each + R.ON_MS - 1) === i && R.placeAt(4, R.LEAD_MS + i * each + R.ON_MS) === -1 && R.turnAt(4, R.LEAD_MS + i * each + R.ON_MS) === i);
  t.check("digits are shown one at a time, a second apart, with a blank moment between", showOk && each === 1000 && R.placeAt(4, 0) === -1 && R.placeAt(4, R.LEAD_MS - 1) === -1 && R.placeAt(4, R.showMs(4)) === -1 && R.placeAt(4, 1e9) === -1 && R.showMs(4) === R.LEAD_MS + 4000);

  t.section("Backwards Digits: the rules");
  let rng = t.seeded("back");
  let run = R.newRun();
  t.check("nothing can be typed before the run starts", run.phase === "idle" && R.type(run, 5) === false && R.rubOut(run) === false && R.answer(run, 0) === "ignored" && R.advance(run, 99999, rng) === null);
  R.begin(run, 1000, rng);
  t.check("a run starts by showing 3 digits", run.phase === "show" && run.digits.length === 3 && run.length === 3 && run.misses === 0 && run.reached === 0 && run.since === 1000);
  const early = R.type(run, 1), notYet = R.advance(run, 1000 + R.showMs(3) - 1, rng), turn = R.advance(run, 1000 + R.showMs(3), rng);
  t.check("typing during the showing is ignored; then it is your turn", early === false && notYet === null && turn === "turn" && run.phase === "input" && run.typed.length === 0);
  const want = R.backwards(run.digits);
  const typedOk = R.type(run, want[0]) && R.type(run, 9 - want[1]);
  const tooSoon = R.answer(run, 5000);
  const rubbed = R.rubOut(run);
  R.type(run, want[1]); R.type(run, want[2]);
  const extra = R.type(run, 5), junk = [R.type(run, 10), R.type(run, -1), R.type(run, 1.5), R.type(run, "4")];
  t.check("digits are typed one by one; the answer is not taken until all are in, and no more fit", typedOk && tooSoon === "ignored" && run.phase === "input" && rubbed && extra === false && junk.every((v) => v === false) && run.typed.join("") === want.join(""));
  const a1 = R.answer(run, 6000);
  t.check("a right answer counts the length as reached", a1 === "right" && run.phase === "right" && run.reached === 3 && run.misses === 0 && run.last.typed.join("") === want.join("") && run.until === 6000 + R.RIGHT_MS && R.type(run, 1) === false && R.answer(run, 6100) === "ignored");
  const wait1 = R.advance(run, 6000 + R.RIGHT_MS - 1, rng), next1 = R.advance(run, 6000 + R.RIGHT_MS, rng);
  t.check("then the next string is one digit longer", wait1 === null && next1 === "next" && run.phase === "show" && run.length === 4 && run.digits.length === 4 && run.typed.length === 0);
  let now = 10000;
  // Answer the round on screen, right or wrong, and wait for what comes next.
  const round = (r, right, source) => {
    now += R.showMs(r.digits.length); R.advance(r, now, source);
    const w = R.backwards(r.digits);
    if (!right) w[0] = (w[0] + 1) % 10;
    w.forEach((d) => R.type(r, d));
    const out = R.answer(r, now), phase = r.phase, wanted = r.last.wanted.join("");
    now += R.WRONG_MS; const then = R.advance(r, now, source);
    return { out, phase, then, wanted };
  };
  const old4 = run.digits.join("");
  const m1 = round(run, false, rng);
  t.check("a miss shows the right answer, then gives the same length again with new digits", m1.out === "wrong" && m1.phase === "wrong" && m1.wanted === old4.split("").reverse().join("") && m1.then === "retry" && run.length === 4 && run.misses === 1 && run.reached === 3 && run.phase === "show" && run.digits.length === 4 && R.WRONG_MS > R.RIGHT_MS);
  const r2 = round(run, true, rng);
  t.check("getting it right the second time wipes the miss", r2.out === "right" && r2.then === "next" && run.length === 5 && run.misses === 0 && run.reached === 4);
  const m2 = round(run, false, rng), r3 = round(run, true, rng), m3 = round(run, false, rng);
  t.check("one miss at each of two lengths does not end the run", m2.then === "retry" && r3.then === "next" && m3.then === "retry" && run.length === 6 && run.misses === 1 && run.reached === 5);
  const m4 = round(run, false, rng);
  t.check("two misses in a row at one length end the run, and then nothing more happens", m4.out === "wrong" && m4.then === "over" && run.phase === "over" && run.reached === 5 && run.misses === 2 && R.type(run, 1) === false && R.answer(run, now) === "ignored" && R.advance(run, now + 1e6, rng) === null && R.runToSave(run) === null && R.carryOn(run, now) === false);
  run = R.newRun(); R.begin(run, 0, rng); now = 0;
  let last = null;
  while (run.phase === "show" && now < 1e8) last = round(run, true, rng);
  t.check("the strings stop at 16 digits: get that right and the run is won", run.phase === "won" && last.then === "won" && run.reached === 16 && run.length === 16 && R.runToSave(run) === null);

  // Putting the game away.
  const mid = (phase, length, misses) => {
    const r = R.newRun(), deal = t.seeded("mid-" + phase + length);
    R.begin(r, 0, deal);
    r.length = length; r.misses = misses || 0; r.reached = length - 1; R.deal(r, 0, deal);
    if (phase === "show") return r;
    R.advance(r, R.showMs(length), deal);
    const w = R.backwards(r.digits);
    if (phase === "input") { R.type(r, w[0]); R.type(r, w[1]); return r; }
    if (phase === "wrong") w[0] = (w[0] + 1) % 10;
    w.forEach((d) => R.type(r, d));
    R.answer(r, 50000);
    return r;
  };
  const inShow = mid("show", 7, 1), inInput = mid("input", 7, 1), inRight = mid("right", 7, 1), inWrong = mid("wrong", 7, 0), inLast = mid("wrong", 7, 1), inTop = mid("right", 16, 0);
  const oldShow = inShow.digits.join("");
  const s = [inShow, inInput, inRight, inWrong, inLast, inTop].map(R.settle);
  t.check("put away while digits are showing: they are dropped, and it is not a miss", s[0] === "waiting" && inShow.digits.length === 0 && inShow.length === 7 && inShow.misses === 1 && inShow.reached === 6 && JSON.stringify(R.runToSave(inShow)) === '{"length":7,"misses":1,"reached":6}');
  t.check("put away part of the way through typing: the same, with nothing typed kept", s[1] === "waiting" && inInput.digits.length === 0 && inInput.typed.length === 0 && inInput.length === 7 && inInput.misses === 1);
  t.check("an answer already given still counts when the game is put away", s[2] === "waiting" && inRight.length === 8 && inRight.misses === 0 && inRight.reached === 7 && s[3] === "waiting" && inWrong.length === 7 && inWrong.misses === 1 && s[4] === "over" && R.runToSave(inLast) === null && s[5] === "won" && inTop.reached === 16);
  const again = t.seeded("again");
  const started = R.carryOn(inShow, 80000), soon = R.advance(inShow, 80000 + R.COUNTDOWN_MS - 1, again), go = R.advance(inShow, 80000 + R.COUNTDOWN_MS, again);
  t.check("coming back counts down, then shows new digits of the same length, never the old ones", started === true && soon === null && go === "go" && inShow.phase === "show" && inShow.digits.length === 7 && inShow.digits.join("") !== oldShow && inShow.misses === 1 && R.COUNTDOWN_MS === 3000);

  // Saving.
  const back = R.runFromSave({ length: 9, misses: 1, reached: 8 }), back2 = R.runFromSave({ length: 3, misses: 0, reached: 0 }), back3 = R.runFromSave({ length: 9, misses: 0, reached: 9 });
  t.check("a run that was put away comes back at its length, with its miss", !!back && back.phase === "waiting" && back.length === 9 && back.misses === 1 && back.reached === 8 && back.digits.length === 0 && back2.reached === 0 && back2.length === 3 && back3.reached === 9);
  const thrown = [null, "x", 7, [], {}, { length: 2, misses: 0 }, { length: 17, misses: 0 }, { length: 5.5, misses: 0 }, { length: "5", misses: 0 }, { length: 5 }, { length: 5, misses: 2 }, { length: 5, misses: -1 }, { length: 5, misses: "one" }].map(R.runFromSave);
  t.check("a damaged saved run is thrown away", thrown.every((r) => r === null), thrown.map((r) => (r === null ? "." : "X")).join(""));
  const mended = [R.runFromSave({ length: 9, misses: 0, reached: 99 }), R.runFromSave({ length: 9, misses: 0, reached: "far" }), R.runFromSave({ length: 9, misses: 0, reached: 2 }), R.runFromSave({ length: 3, misses: 1, reached: 2 })];
  t.check("small damage is mended: a length reached that cannot be right is worked out again", mended[0].reached === 8 && mended[1].reached === 8 && mended[2].reached === 8 && mended[3].reached === 0);
  t.check("the saved best is checked too", R.tidyBest(null) === 0 && R.tidyBest("lots") === 0 && R.tidyBest(-4) === 0 && R.tidyBest(2) === 0 && R.tidyBest(6.5) === 0 && R.tidyBest(9) === 9 && R.tidyBest(1e12) === 16);

  const big = Object.assign(R.newRun(), { length: 16, reached: 16, digits: new Array(16).fill(1), typed: [1], misses: 2, since: 0, until: 9e6 });
  const said = ["idle", "show", "input", "right", "wrong", "over", "won", "countdown", "waiting"].map((phase) => R.say(Object.assign({}, big, { phase }), 5000, true));
  said.push(R.say(Object.assign({}, big, { phase: "show" }), 0, true), R.say(Object.assign({}, big, { phase: "input", typed: [] }), 0, true), R.say(Object.assign({}, big, { phase: "input", typed: big.digits }), 0, true));
  said.push(R.say(Object.assign({}, big, { phase: "right", length: 15 }), 0, true), R.say(Object.assign({}, big, { phase: "wrong", misses: 1 }), 0, true), R.say(Object.assign({}, big, { phase: "over", reached: 0 }), 0, false));
  t.check("everything it can say fits its row", said.every((x) => x.length > 0 && x.length <= 50) && new Set(said).size === said.length, said.map((x) => x.length).join());

  t.section("Backwards Digits: test players");
  // A player who reads the digits the rules show and types them back,
  // taking 600 ms a digit. "forget" is the chance of getting any one digit
  // wrong, so longer strings are harder, as they are for people.
  const playOut = (seed, forget) => {
    const deal = t.seeded(seed), mind = t.seeded(seed + "-mind"), r = R.newRun();
    let clock = 0;
    R.begin(r, clock, deal);
    while (r.phase !== "over" && r.phase !== "won") {
      clock += R.showMs(r.digits.length);
      R.advance(r, clock, deal);
      R.backwards(r.digits).forEach((d) => { clock += 600; R.type(r, mind.next() < forget ? (d + 1 + mind.int(9)) % 10 : d); });
      clock += r.digits.length ? 300 : 0;
      const result = R.answer(r, clock);
      clock += result === "right" ? R.RIGHT_MS : R.WRONG_MS;
      R.advance(r, clock, deal);
    }
    return { run: r, secs: Math.round(clock / 1000) };
  };
  const perfect = playOut("perfect", 0);
  t.check("a player with perfect memory gets every length right and wins at 16, in about five minutes", perfect.run.phase === "won" && perfect.run.reached === 16 && perfect.secs > 180 && perfect.secs < 420, perfect.secs + " s");
  const trial = (forget) => {
    const out = [];
    for (let k = 0; k < 40; k++) out.push(playOut("p" + forget + "-" + k, forget));
    const got = out.map((o) => o.run.reached).sort((a, b) => a - b), secs = out.map((o) => o.secs).sort((a, b) => a - b);
    return { low: got[0], mid: got[20], high: got[39], secs: secs[20], won: out.filter((o) => o.run.phase === "won").length };
  };
  const p5 = trial(0.05), p10 = trial(0.1), p25 = trial(0.25);
  const told = (name, m) => name + ": reached " + m.low + " to " + m.high + " digits (middle " + m.mid + "), about " + m.secs + " s";
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect memory: all 16 lengths in " + perfect.secs + " s");
    [told("forgets 5% of digits", p5), told("forgets 10% of digits", p10), told("forgets 25% of digits", p25)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player who forgets one digit in ten reaches about 4 to 9 digits in a minute or two", p10.mid >= 4 && p10.mid <= 9 && p10.secs >= 40 && p10.secs <= 180, told("10%", p10));
  t.check("a better memory goes further and a worse one stops sooner", p5.mid > p10.mid && p25.mid < p10.mid && p25.mid >= 3 && p25.won === 0, told("5%", p5) + "; " + told("25%", p25));

  t.section("Backwards Digits: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const blocks = () => g.rows().slice(3, 8).map((r) => r.slice(22, 27));
  // Which big digit is on the stage, or "" for none.
  const BIGS = {};
  const stage = () => { const key = blocks().join("/"); return key.indexOf("█") < 0 ? "" : key in BIGS ? BIGS[key] : "?"; };
  // Give the run chosen digits and make it the player's turn.
  const myTurn = (digits) => { const r = T().run; r.digits = digits.slice(); r.length = digits.length; r.typed = []; r.phase = "input"; g.go(30); };
  t.check("it is 13 rows of 50", G.rows === 13 && g.rows().length === 13 && g.rows().every((r) => r.length === 50) && G.id === "backwards-digits" && G.title === "Backwards Digits");
  t.check("before the first run: the name, what to do and a start button", T().run.phase === "idle" && /^BACKWARDS DIGITS +reached 0   best 0$/.test(g.row(0)) && /^length 3 +misses at this length 0 of 2$/.test(g.row(1)) && g.row(9).trim() === "digits appear one by one. type them backwards" && /^\[start\] +space or enter$/.test(g.row(12).trim()) && stage() === "" && timers.size === 1);
  ["1", "5", "left"].forEach((k) => g.tap(k)); g.go(2000);
  t.check("the digit keys do nothing until a run is started", T().run.phase === "idle" && T().run.typed.length === 0);
  // Learn what each big digit looks like, by showing every one.
  g.tap("space");
  const startedOk = T().run.phase === "show" && stage() === "" && g.row(9).trim() === "watch: 3 digits";
  T().run.digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]; T().run.length = 10; T().run.since = t.clock.now;
  const seenBig = [];
  const jumpTo = (elapsed) => { T().run.since = t.clock.now - elapsed; g.go(30); };      // go straight to a moment of the showing
  for (let i = 0; i < 10; i++) { jumpTo(R.LEAD_MS + i * 1000 + 60); seenBig.push(blocks().join("/")); }
  seenBig.forEach((key, d) => { BIGS[key] = String(d); });
  t.check("Space starts the run, and each of the ten digits has its own large shape", startedOk && new Set(seenBig).size === 10 && seenBig.every((key) => key.indexOf("█") >= 0 && key.length === 29) && g.row(9).trim() === "watch: digit 10 of 10");
  jumpTo(R.LEAD_MS + 9000 + R.ON_MS);
  const gap = stage() === "" && T().run.phase === "show";
  g.go(R.GAP_MS);
  t.check("after the last digit the stage is blank and it is your turn, with ten places to fill", gap && T().run.phase === "input" && stage() === "" && g.row(5).trim() === "_ _ _ _ _ _ _ _ _ _" && g.row(9).trim() === "type them backwards: the last digit first" && g.row(11) === " [1]  [2]  [3]  [4]  [5]  [6]  [7]  [8]  [9]  [0] " && g.row(12).trim().replace(/ +/g, " ") === "[rub out] [enter]");
  // Watch a showing from start to end and note what appears, in order.
  T().run.digits = [4, 0, 7, 2]; T().run.length = 4; T().run.phase = "show"; T().run.since = t.clock.now;
  const watched = [];
  let lastSeen = "x";
  for (let i = 0; i < R.showMs(4) / 30 + 3; i++) { g.go(30); const now2 = stage(); if (now2 !== lastSeen) { watched.push(now2 || "-"); lastSeen = now2; } }
  t.check("a string is shown one digit at a time, with a blank between each", watched.join("") === "-4-0-7-2-" && T().run.phase === "input", watched.join(""));
  t.check("while typing, nothing of the string is left on screen", g.rows().slice(2, 11).join("").search(/[0-9]/) < 0 && T().run.digits.join("") === "4072");
  g.tap("2"); g.tap("7");
  t.check("the digit keys type into the places, left to right", T().run.typed.join("") === "27" && g.row(5).trim() === "2 7 _ _" && g.row(9).trim() === "2 more. the left arrow rubs out");
  g.tap("enter");
  t.check("Enter is not taken until every place is filled", T().run.phase === "input" && T().run.misses === 0 && T().run.typed.length === 2);
  g.tap("5"); g.tap("left");
  const rubbedOut = T().run.typed.join("") === "27";
  g.tap("0"); g.tap("4"); g.tap("9");
  t.check("the left arrow rubs out the last digit, and a full answer takes no more", rubbedOut && T().run.typed.join("") === "2704" && g.row(5).trim() === "2 7 0 4" && g.row(9).trim() === "press enter to give your answer");
  ["up", "down", "right", "space", "a"].forEach((k) => g.tap(k));
  const others = T().run.typed.join("") === "2704" && T().run.phase === "input";
  g.tap("enter");
  t.check("Enter gives the answer: right, shown in green, and the best goes up", others && T().run.phase === "right" && T().run.reached === 4 && g.row(5).trim() === "you typed  2 7 0 4" && g.look(g.row(5).indexOf("2 7"), 5) === "#9be27a" && g.row(9).trim() === "right. next: 5 digits. a new best" && /reached 4   best 4$/.test(g.row(0)) && JSON.parse(t.store.backwardsDigitsBest_v1) === 4);
  g.go(R.RIGHT_MS + 60);
  t.check("then five new digits are shown", T().run.phase === "show" && T().run.length === 5 && T().run.digits.length === 5 && /^length 5 /.test(g.row(1)));

  myTurn([3, 8, 1, 6, 9]);
  const col = (d) => g.row(11).indexOf("[" + d + "]") + 1;
  [9, 6, 1, 8, 3].forEach((d) => g.click(col(d), 11));
  const clicked = T().run.typed.join("") === "96183";
  g.click(col(1) - 2, 11); g.click(g.row(12).indexOf("[rub out]") + 3, 12); g.click(g.row(12).indexOf("[rub out]") + 3, 12);
  const rubClick = T().run.typed.join("") === "961";
  g.click(col(0) + 2, 11); g.click(col(1) - 1, 11);
  const edges = T().run.typed.join("") === "96101";
  g.click(25, 5); g.click(2, 0); g.click(25, 9);
  g.click(g.row(12).indexOf("[enter]") + 3, 12);
  t.check("the digit buttons, rub out and enter can all be clicked instead", clicked && rubClick && edges && T().run.phase === "wrong" && T().run.misses === 1);
  t.check("after a miss it shows what you typed, what it was, and marks the places that differ", g.row(4).trim() === "you typed  9 6 1 0 1" && g.row(5).trim() === "it was     9 6 1 8 3" && g.row(6).trim() === "^ ^" && g.row(6).indexOf("^") === g.row(5).indexOf("8 3") && g.look(g.row(6).indexOf("^"), 6) === "#ff6470" && g.row(9).trim() === "a miss. one more try at 5 digits" && /misses at this length 1 of 2$/.test(g.row(1)));
  g.go(R.WRONG_MS - 300);
  const stillUp = T().run.phase === "wrong";
  g.go(360);
  t.check("it stays up long enough to read, then the same length comes again with new digits", stillUp && T().run.phase === "show" && T().run.length === 5 && T().run.digits.length === 5 && g.row(4).trim() === "");
  myTurn([3, 8, 1, 6, 9]);
  G.key("9"); G.key("9"); G.key("9"); G.keyUp("9"); G.key("left"); G.key("left"); G.key("left"); G.keyUp("left"); G.key("9"); G.keyUp("9"); G.key("6"); G.key("6");
  t.check("a key held down counts once", T().run.typed.join("") === "96");
  G.keyUp("6");
  ["1", "8", "4", "enter"].forEach((k) => g.tap(k));
  const second = T().run.phase === "wrong" && T().run.misses === 2 && g.row(9).trim() === "a second miss at 5 digits";
  g.go(R.WRONG_MS + 60);
  t.check("a second miss at the same length ends the run", second && T().run.phase === "over" && g.row(9).trim() === "the run is over. you reached 4 digits: a new best" && /^\[again\] +space or enter$/.test(g.row(12).trim()) && JSON.parse(t.store.backwardsDigitsRun_v1 || "null") === null && g.row(11).trim() === "");
  ["1", "2", "left"].forEach((k) => g.tap(k));
  t.check("a digit pressed a moment too late does not throw the result away", T().run.phase === "over" && T().run.reached === 4);
  g.tap("enter");
  t.check("Enter starts again from 3 digits, with the best kept", T().run.phase === "show" && T().run.length === 3 && T().run.reached === 0 && T().run.misses === 0 && /reached 0   best 4$/.test(g.row(0)));
  myTurn([5, 0, 3]); ["1", "1", "1", "enter"].forEach((k) => g.tap(k)); g.go(R.WRONG_MS + 60);
  myTurn([5, 0, 3]); ["1", "1", "1", "enter"].forEach((k) => g.tap(k)); g.go(R.WRONG_MS + 60);
  const noLength = T().run.phase === "over" && g.row(9).trim() === "the run is over. no length was reached" && JSON.parse(t.store.backwardsDigitsBest_v1) === 4;
  g.click(g.find("[again]").col + 3, 12);
  t.check("a worse run leaves the best alone, and the again button starts a run too", noLength && T().run.phase === "show" && T().run.length === 3);
  myTurn([1, 4, 0, 6, 2, 9, 5, 8, 3, 7, 0, 4, 9, 1, 6, 2]); T().run.reached = 15;
  "2619407385926041".split("").forEach((k) => g.tap(k));
  const full = g.row(5).trim() === "2 6 1 9 4 0 7 3 8 5 9 2 6 0 4 1";
  T().run.typed[0] = 3; g.tap("enter");
  const widest = g.row(4).trim() === "you typed  3 6 1 9 4 0 7 3 8 5 9 2 6 0 4 1" && g.row(5).trim() === "it was     2 6 1 9 4 0 7 3 8 5 9 2 6 0 4 1" && g.row(6).trim() === "^";
  g.go(R.WRONG_MS + 60);
  myTurn([1, 4, 0, 6, 2, 9, 5, 8, 3, 7, 0, 4, 9, 1, 6, 2]);
  "2619407385926041".split("").forEach((k) => g.tap(k)); g.tap("enter");
  const top = T().run.phase === "right" && g.row(9).trim() === "right" && /reached 16   best 16$/.test(g.row(0));
  g.go(R.RIGHT_MS + 60);
  t.check("16 digits fit the screen, and getting them right wins the run", full && widest && top && T().run.phase === "won" && g.row(9).trim() === "all 16 digits backwards. that is the longest" && g.rows().every((r) => r.length === 50) && /^length 16 +misses at this length 0 of 2$/.test(g.row(1)));
  G.stop();
  t.wipe();

  t.section("Backwards Digits: pausing and saving");
  t.store.backwardsDigitsBest_v1 = "6";
  g = t.open(G);
  g.tap("space");
  Object.assign(T().run, { length: 7, reached: 6, misses: 1, digits: [8, 3, 0, 5, 2, 9, 4], since: t.clock.now });
  g.go(R.LEAD_MS + 90);
  const wasUp = stage();
  G.pause();
  t.check("leaving the desktop in the middle of a showing takes the digit down and says so", wasUp === "8" && timers.size === 0 && T().timer === null && stage() === "" && T().run.phase === "waiting" && T().run.digits.length === 0 && /^PAUSED +until you are back on the desktop$/.test(g.row(9)) && g.row(12).trim() === "the digits were put away. new ones will come" && g.row(11).trim() === "");
  t.check("the run is saved: its length and its miss, and nothing of the digits", t.store.backwardsDigitsRun_v1 === '{"length":7,"misses":1,"reached":6}');
  ["1", "2", "left", "enter", "space"].forEach((k) => g.tap(k)); g.click(12, 11); g.click(32, 12);
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  T().tick();
  t.check("keys, clicks and three hours away change nothing while it is paused", T().run.phase === "waiting" && T().run.length === 7 && T().run.misses === 1 && T().run.reached === 6 && stage() === "" && timers.size === 0);
  G.resume();
  const counting = T().run.phase === "countdown" && g.row(9).trim() === "new digits, 7 of them, in 3" && timers.size === 1;
  g.go(1500);
  const midCount = g.row(9).trim() === "new digits, 7 of them, in 2" && stage() === "";
  g.tap("5"); g.tap("enter");
  g.go(1560);
  t.check("coming back counts down 3, 2, 1 and then shows new digits of the same length, with no miss added", counting && midCount && T().run.phase === "show" && T().run.digits.length === 7 && T().run.digits.join("") !== "8305294" && T().run.misses === 1 && T().run.reached === 6);
  g.go(R.showMs(7) + 30);
  const want7 = R.backwards(T().run.digits), before7 = T().run.digits.join("");
  want7.slice(0, 4).forEach((d) => g.tap(String(d)));
  const partWay = T().run.typed.length === 4 && T().run.phase === "input";
  G.pause();
  t.check("pausing part of the way through typing is not a miss: the round is put away", partWay && T().run.phase === "waiting" && T().run.length === 7 && T().run.misses === 1 && T().run.typed.length === 0 && g.row(5).trim() === "");
  G.stop();
  t.check("pausing and then closing leaves no timer and no screen", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0 && t.store.backwardsDigitsRun_v1 === '{"length":7,"misses":1,"reached":6}');
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  const reopened = T().run.phase === "countdown" && T().run.length === 7 && T().run.misses === 1 && /reached 6   best 6$/.test(g.row(0)) && g.row(9).trim() === "new digits, 7 of them, in 3" && stage() === "";
  g.go(R.COUNTDOWN_MS + 60);
  t.check("opening it again counts down and carries on at the same length with new digits", reopened && T().run.phase === "show" && T().run.digits.length === 7 && T().run.digits.join("") !== before7);
  g.go(R.showMs(7) + 30);
  R.backwards(T().run.digits).forEach((d) => g.tap(String(d))); g.tap("enter");
  const got7 = T().run.phase === "right" && T().run.reached === 7;
  G.stop();
  t.check("closing just after a right answer keeps it: the next length waits, with no misses", got7 && t.store.backwardsDigitsRun_v1 === '{"length":8,"misses":0,"reached":7}' && JSON.parse(t.store.backwardsDigitsBest_v1) === 7 && timers.size === 0);
  g = t.open(G);
  g.go(R.COUNTDOWN_MS + 60 + R.showMs(8) + 30);
  "11111111".split("").forEach((k) => g.tap(k)); g.tap("enter");
  G.stop();
  const afterMiss = t.store.backwardsDigitsRun_v1 === '{"length":8,"misses":1,"reached":7}';
  g = t.open(G);
  g.go(R.COUNTDOWN_MS + 60 + R.showMs(8) + 30);
  "11111111".split("").forEach((k) => g.tap(k)); g.tap("enter");
  G.stop();
  g = t.open(G);
  t.check("a miss made just before closing is kept, and a run lost that way does not come back", afterMiss && T().run.phase === "idle" && T().run.reached === 0 && T().best === 7 && JSON.parse(t.store.backwardsDigitsRun_v1 || "null") === null);
  G.stop();

  t.store.backwardsDigitsRun_v1 = "{ this is not a save";
  t.store.backwardsDigitsBest_v1 = JSON.stringify({ best: "lots" });
  g = t.open(G);
  const junk1 = T().run.phase === "idle" && T().best === 0 && /best 0$/.test(g.row(0));
  G.stop();
  t.store.backwardsDigitsRun_v1 = JSON.stringify({ length: 4000, misses: 0 });
  t.store.backwardsDigitsBest_v1 = "11";
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh, and keeps what it can read", junk1 && T().run.phase === "idle" && T().run.length === 3 && T().best === 11 && g.rows().every((r) => r.length === 50));
  G.pause();
  const idlePause = /^PAUSED /.test(g.row(9)) && g.row(12).trim() === "" && T().run.phase === "idle";
  G.resume();
  g.go(4000);
  t.check("pausing when no run is going says so and starts nothing", idlePause && T().run.phase === "idle" && /^\[start\]/.test(g.row(12).trim()) && timers.size === 1);
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("5"); G.keyUp("5"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw && T().timer === null);
  t.wipe();
};
