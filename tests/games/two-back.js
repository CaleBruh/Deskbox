// The checks for Two Back.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time.
  vm.runInContext("Math.random = function () { return 0.29; };", t.sandbox);
  // Count the timers that are running, to see that none is left behind.
  const timers = new Set();
  let lastTimer = 0;
  t.sandbox.setInterval = () => { timers.add(++lastTimer); return lastTimer; };
  t.sandbox.clearInterval = (id) => { timers.delete(id); };

  const { twoBack: G } = await t.load("arcade/games/two-back.js");
  const R = G.rules, L = R.LETTERS;

  t.section("Two Back: the letters and the rounds");
  const confusable = ["BPR", "CGOQ", "DO", "EF", "IJL1", "T7", "KX", "MNW", "UV", "S5", "Z2"];
  const clash = confusable.some((group) => L.filter((l) => group.indexOf(l) >= 0).length > 1);
  t.check("eight capital letters, none twice, and no two from a group that looks alike", L.length === 8 && new Set(L).size === 8 && L.every((l) => /^[A-Z]$/.test(l)) && !clash, L.join(""));
  t.check("a round is 25 letters, 8 of which match, from two back up to five back", R.LENGTH === 25 && R.MATCHES === 8 && R.FIRST === 2 && R.TOP === 5);
  let wrongSize = 0, wrongCount = 0, early = 0, outside = 0;
  const used = {}, matchPlace = new Array(25).fill(0);
  const src = t.seeded("letters");
  for (let k = 0; k < 4000; k++) {
    const level = 2 + (k % 4), letters = R.makeLetters(level, src), m = R.matchesIn(letters, level);
    if (letters.length !== 25) wrongSize++;
    if (m.length !== 8) wrongCount++;
    if (m.some((i) => i < level)) early++;
    letters.forEach((l) => { if (L.indexOf(l) < 0) outside++; used[l] = (used[l] || 0) + 1; });
    m.forEach((i) => matchPlace[i]++);
  }
  const counts = L.map((l) => used[l] || 0), total = counts.reduce((a, b) => a + b, 0);
  t.check("every round, at every level, has exactly 8 matches: none by accident, none missing", wrongSize === 0 && wrongCount === 0 && early === 0 && outside === 0, wrongSize + " " + wrongCount + " " + early + " " + outside);
  t.check("every letter is used about as often, and a match can come anywhere from the sixth letter on", counts.every((n) => n > total * 0.1 && n < total * 0.15) && matchPlace.slice(5).every((n) => n > 600), counts.join() + " / " + matchPlace.join());
  t.check("matches are counted against the right number of steps back", R.matchesIn("EHEKHK".split(""), 2).join() === "2,5" && R.matchesIn("EHEKHK".split(""), 3).join() === "4" && R.matchesIn("EEEE".split(""), 2).join() === "2,3");
  const timeOk = R.stepAt(0) === -1 && R.stepAt(R.LEAD_MS - 1) === -1 && R.stepAt(R.LEAD_MS) === 0 && R.stepAt(R.LEAD_MS + 2499) === 0 && R.stepAt(R.LEAD_MS + 2500) === 1 && R.stepAt(R.roundMs()) === 25 && R.stepAt(1e9) === 25;
  const shownOk = R.shownAt(R.LEAD_MS) === 0 && R.shownAt(R.LEAD_MS + R.ON_MS - 1) === 0 && R.shownAt(R.LEAD_MS + R.ON_MS) === -1 && R.shownAt(R.LEAD_MS + 24 * 2500 + 100) === 24 && R.shownAt(R.roundMs()) === -1 && R.shownAt(100) === -1;
  t.check("a letter every 2.5 seconds, each shown for 2 of them; a round lasts just over a minute", timeOk && shownOk && R.STEP_MS === 2500 && R.ON_MS === 2000 && R.roundMs() > 60000 && R.roundMs() < 66000);

  t.section("Two Back: the rules");
  let rng = t.seeded("rules");
  let run = R.newRun(2);
  t.check("before a round, Space does nothing; a level out of range becomes two back", run.phase === "idle" && R.press(run, 0) === "ignored" && R.advance(run, 1e9, rng) === null && R.newRun(9).level === 2 && R.newRun("3").level === 2 && R.newRun(4).level === 4);
  R.begin(run, 2, 0, rng);
  run.letters = "EHEKLKPTSZSHEHKLKPTPZPEPS".split("");    // matches 2 back at 2, 5, 10, 13, 16, 19, 21 and 23
  const m2 = R.matchesIn(run.letters, 2);
  const at = (i, extra) => R.LEAD_MS + i * R.STEP_MS + (extra || 0);
  const tooSoon = [R.press(run, 100), R.press(run, at(0, 100)), R.press(run, at(1, 100))];
  t.check("Space during the wait and the first two letters is ignored: they have nothing to match", run.phase === "play" && m2.join() === "2,5,10,13,16,19,21,23" && tooSoon.every((x) => x === "ignored") && run.pressed.every((p) => !p));
  const hit = R.press(run, at(2, 300)), again = R.press(run, at(2, 900));
  t.check("Space on a match is a hit, and a second press for the same letter is ignored", hit === "hit" && again === "ignored" && run.feedback.kind === "hit" && run.feedback.index === 2);
  const fa = R.press(run, at(3, R.ON_MS + 200));
  t.check("Space on a letter that does not match is a false alarm, even in the gap after it", fa === "false" && run.pressed[3] && run.feedback.kind === "false");
  const quiet = R.advance(run, at(5, 100), rng), missed = R.advance(run, at(6, 1), rng);
  t.check("a match left unpressed becomes a miss when the next letter comes", quiet === null && missed === "miss" && run.feedback.kind === "miss" && run.feedback.index === 5 && run.closed === 6);
  [10, 13, 16, 19, 21, 23].forEach((i) => R.press(run, at(i, 500)));
  R.press(run, at(24, 500));
  const notYet = R.advance(run, R.roundMs() - 1, rng), done = R.advance(run, R.roundMs(), rng);
  const res = run.result;
  t.check("after 25 letters the round is scored: hits, misses, false alarms and a percent", notYet !== "done" && done === "done" && run.phase === "done" && res.hits === 7 && res.misses === 1 && res.falseAlarms === 2 && res.judged === 23 && res.right === 20 && res.percent === 86 && run.verdict === "stay" && R.press(run, R.roundMs() + 10) === "ignored");
  const allOn = new Array(25).fill(true), allOff = new Array(25).fill(false), exact = run.letters.map((l, i) => m2.indexOf(i) >= 0);
  const sAll = R.score(run.letters, allOn, 2), sNone = R.score(run.letters, allOff, 2), sExact = R.score(run.letters, exact, 2), s5 = R.score(run.letters, allOff, 5);
  t.check("the score is the share of letters judged rightly, rounded down", sExact.percent === 100 && sExact.hits === 8 && sNone.percent === 65 && sNone.misses === 8 && sAll.falseAlarms === 15 && sAll.percent === 34 && s5.judged === 20);
  t.check("90 or more opens the next level, under 80 drops back, and two back is the floor", R.verdict(2, 90) === "up" && R.verdict(4, 100) === "up" && R.verdict(5, 90) === "top" && R.verdict(3, 89) === "stay" && R.verdict(3, 80) === "stay" && R.verdict(3, 79) === "down" && R.verdict(2, 10) === "stay" && R.UP_AT === 90 && R.DOWN_BELOW === 80);
  const down = Object.assign(R.newRun(4), { phase: "done", verdict: "down" }), stay = Object.assign(R.newRun(4), { phase: "done", verdict: "stay" });
  t.check("after a poor round the next level is one lower; otherwise it stays until the next is chosen", R.nextLevel(down) === 3 && R.nextLevel(stay) === 4 && R.nextLevel(Object.assign(R.newRun(4), { verdict: "up" })) === 4);

  // Putting the game away.
  const mid = R.newRun(3); R.begin(mid, 3, 0, t.seeded("mid"));
  const midLetters = mid.letters.join("");
  R.press(mid, at(7, 100)); R.advance(mid, at(12), rng);
  const s1 = R.settle(mid);
  t.check("put away in the middle of a round: it is thrown away and nothing of it is scored", s1 === "waiting" && mid.letters.length === 0 && mid.pressed.length === 0 && mid.result === null && mid.feedback === null && mid.level === 3 && JSON.stringify(R.runToSave(mid)) === '{"level":3}');
  const started = R.carryOn(mid, 50000), soon = R.advance(mid, 50000 + R.COUNTDOWN_MS - 1, rng), go = R.advance(mid, 50000 + R.COUNTDOWN_MS, rng);
  t.check("coming back counts down, then starts a fresh round at the same level, never the old letters", started && soon === null && go === "go" && mid.phase === "play" && mid.since === 50000 + R.COUNTDOWN_MS && mid.letters.join("") !== midLetters && mid.closed === 0 && mid.level === 3);
  const finished = Object.assign(R.newRun(2), { phase: "done", result: sExact, verdict: "up" }), idle = R.newRun(2);
  t.check("a round that is done, or none at all, is left alone and nothing is kept to start again", R.settle(finished) === "done" && R.runToSave(finished) === null && R.settle(idle) === "idle" && R.runToSave(idle) === null && R.carryOn(idle, 0) === false);
  const thrown = [null, "x", 3, [], {}, { level: 1 }, { level: 6 }, { level: 2.5 }, { level: "3" }].map(R.runFromSave);
  const back = R.runFromSave({ level: 4 });
  t.check("a saved round comes back at its level; a damaged one is thrown away", back && back.phase === "waiting" && back.level === 4 && thrown.every((x) => x === null), thrown.map((x) => (x ? "X" : ".")).join(""));
  const rec = R.tidyRecords({ best: 5, at: 3, scores: { 2: 96, 3: 70, 4: "lots", 5: 140 } });
  const junkRec = [null, "x", [], { best: 9, at: 7, scores: null }, { scores: { 2: -1, 3: 2.5 } }].map(R.tidyRecords);
  t.check("saved records are checked: a bad score is dropped, and the best level comes from the scores", rec.best === 3 && rec.at === 3 && rec.scores[2] === 96 && rec.scores[3] === 70 && rec.scores[4] === null && rec.scores[5] === null && junkRec.every((r) => r.best === 0 && r.at === 2 && [2, 3, 4, 5].every((lv) => r.scores[lv] === null)));
  const r2 = R.blankRecords(); R.noteRound(r2, 2, 80); R.noteRound(r2, 2, 70); R.noteRound(r2, 3, 91);
  t.check("a round played to the end keeps the best score at its level and the best level", r2.scores[2] === 80 && r2.scores[3] === 91 && r2.best === 3 && r2.scores[4] === null);
  const big = Object.assign(R.newRun(5), { letters: new Array(25).fill("E"), since: 0, until: 9e6, result: { percent: 100 } });
  const said = [];
  [2, 3, 4, 5].forEach((lv) => {
    ["idle", "countdown", "waiting"].forEach((phase) => said.push(R.say(Object.assign({}, big, { level: lv, phase }), 0)));
    [0, at(0), at(lv)].forEach((now) => said.push(R.say(Object.assign({}, big, { level: lv, phase: "play" }), now)));
    [lv < 5 ? "up" : "top", "stay", lv > 2 ? "down" : "stay"].forEach((v) => said.push(R.say(Object.assign({}, big, { level: lv, phase: "done", verdict: v, result: { percent: v === "down" ? 74 : 100 } }), 0)));
  });
  ["hit", "false", "miss"].forEach((k) => said.push(R.feedbackText(k)));
  t.check("everything it can say fits its row, at every level", said.every((x) => x.length > 0 && x.length <= 50 && !/undefined|NaN/.test(x)), said.filter((x) => !(x.length > 0 && x.length <= 50) || /undefined|NaN/.test(x)).join(" / "));

  t.section("Two Back: test players");
  // A player who plays by the rules alone. At each letter it remembers the
  // one "level" steps back with a chance that falls with every extra step
  // (1 - forget, to the power level - 1). If it remembers, it answers
  // rightly; if not, it guesses, pressing one time in three. It always
  // takes the next level when it is offered.
  const playRound = (r, mind, forget, clock) => {
    const keep = Math.pow(1 - forget, r.level - 1);
    for (let i = r.level; i < R.LENGTH; i++) {
      const match = r.letters[i] === r.letters[i - r.level];
      const yes = mind.next() < keep ? match : mind.next() < 1 / 3;
      if (yes) R.press(r, r.since + at(i, 700));
    }
    R.advance(r, r.since + R.roundMs(), mind);
    return clock + R.roundMs() + 3000;     // a few seconds between rounds
  };
  const session = (seed, forget, rounds) => {
    const mind = t.seeded(seed), r = R.newRun(2), levels = [];
    let clock = 0, level = 2, highest = 2, reachedTopAt = null;
    for (let k = 0; k < rounds; k++) {
      R.begin(r, level, clock, mind);
      clock = playRound(r, mind, forget, clock);
      levels.push(r.level + ":" + r.result.percent);
      highest = Math.max(highest, r.level);
      if (r.level === 5 && reachedTopAt === null) reachedTopAt = clock;
      level = r.verdict === "up" ? r.level + 1 : R.nextLevel(r);
    }
    return { highest, levels, mins: reachedTopAt === null ? null : reachedTopAt / 60000 };
  };
  const perfect = session("perfect", 0, 6);
  t.check("a player with perfect memory scores 100% every round and climbs to five back in four rounds, about 4 minutes", perfect.levels.join(" ") === "2:100 3:100 4:100 5:100 5:100 5:100" && perfect.mins > 3.5 && perfect.mins < 5, perfect.levels.join(" ") + " " + perfect.mins);
  const trial = (forget) => {
    const out = [];
    for (let k = 0; k < 40; k++) out.push(session("p" + forget + "-" + k, forget, 12));
    const high = out.map((o) => o.highest).sort((a, b) => a - b);
    const firsts = out.map((o) => Number(o.levels[0].split(":")[1])).sort((a, b) => a - b);
    // The level a player settles at: the one it plays most in rounds 5 to 12.
    const settled = out.map((o) => {
      const n = {}; o.levels.slice(4).forEach((x) => { const lv = x.split(":")[0]; n[lv] = (n[lv] || 0) + 1; });
      return Number(Object.keys(n).sort((a, b) => n[b] - n[a] || b - a)[0]);
    }).sort((a, b) => a - b);
    return { low: high[0], mid: high[20], top: high[39], pct: firsts[20], settled: settled[20] };
  };
  const p3 = trial(0.03), p8 = trial(0.08), p20 = trial(0.2), p40 = trial(0.4);
  const told = (name, m) => name + ": in 12 rounds (13 min) settles at " + m.settled + " back, highest " + m.low + " to " + m.top + " (middle " + m.mid + "), first round " + m.pct + "%";
  if (process.env.QUIET !== "1") {
    console.log("     measured perfect memory: " + perfect.levels.join(" ") + ", five back after " + perfect.mins.toFixed(1) + " min; a round is " + (R.roundMs() / 1000).toFixed(1) + " s");
    [told("forgets 3%", p3), told("forgets 8%", p8), told("forgets 20%", p20), told("forgets 40%", p40)].forEach((line) => console.log("     measured " + line));
  }
  t.check("a player who forgets 8% climbs to five back and stays; one who forgets 20% settles at three or four back", p8.settled === 5 && p8.low >= 4 && p20.settled >= 3 && p20.settled <= 4 && p8.pct >= 90, told("8%", p8) + "; " + told("20%", p20));
  t.check("a better memory goes further, and a poor one (40%) settles at two back, under 90% at the start", p3.settled === 5 && p40.settled === 2 && p40.pct < 90 && p40.mid < p20.mid, told("3%", p3) + "; " + told("40%", p40));

  t.section("Two Back: playing it");
  t.wipe();
  let g = t.open(G);
  const T = () => g.peek();
  const block = () => g.rows().slice(4, 9).map((r) => r.slice(22, 27)).join("/");
  const BIGS = {};
  const stage = () => { const key = block(); return key.indexOf("█") < 0 ? "" : key in BIGS ? BIGS[key] : "?"; };
  // Move the clock to a moment of the round: letter i, "extra" ms into its turn.
  const goTo = (i, extra) => { const want = T().run.since + at(i, extra || 0); if (want > t.clock.now) g.go(want - t.clock.now); };
  t.check("it is 14 rows of 50, with the name, the level and the best on the first row", G.rows === 14 && g.rows().length === 14 && g.rows().every((r) => r.length === 50) && G.id === "two-back" && G.title === "Two Back" && /^TWO BACK +level 2 back   best none$/.test(g.row(0)));
  t.check("before the first round: what to do, a start button, the best per level, one timer", T().run.phase === "idle" && g.row(10).trim() === "space when a letter matches the one 2 back" && g.row(12).trim() === "[start: 2 back]" && g.row(13).trim() === "best per level   2:--  3:--  4:--  5:--" && stage() === "" && timers.size === 1);
  ["up", "down", "a", "7"].forEach((k) => g.tap(k)); g.go(400);
  const idleStill = T().run.phase === "idle";
  g.tap("space");
  // Learn what each big letter looks like, by showing every one.
  T().run.letters = L.concat(L, L, ["E"]);
  const seen = [];
  for (let i = 0; i < 8; i++) { goTo(i, 100); seen.push(block()); }
  seen.forEach((key, i) => { BIGS[key] = L[i]; });
  t.check("Space starts a round, and each letter has its own large shape", idleStill && T().run.phase === "play" && new Set(seen).size === 8 && seen.every((k) => k.indexOf("█") >= 0 && k.length === 29));
  G.stop(); t.store.twoBackRun_v1 = "null";
  g = t.open(G);
  g.tap("enter");
  const letters = "EHEKLKPTSZSHEHKLKPTPZPEPS".split("");
  T().run.letters = letters.slice();
  const getReady = g.row(10).trim() === "get ready: 25 letters, 2 back" && stage() === "" && /^letter -- of 25 +hits 0  misses 0  false alarms 0$/.test(g.row(1));
  const watched = [];
  let last = "x", firstSays = "", thirdSays = "";
  while (t.clock.now < T().run.since + at(5)) {
    g.go(30); const s = stage();
    if (s !== last) { watched.push(s || "-"); last = s; }
    if (R.stepAt(t.clock.now - T().run.since) === 1 && !firstSays) firstSays = g.row(10).trim() + " / " + g.row(12).trim() + " " + g.look(g.row(12).indexOf("[match]"), 12);
    if (R.stepAt(t.clock.now - T().run.since) === 2 && !thirdSays) { thirdSays = g.row(10).trim() + " / " + g.row(12).trim() + " " + g.look(g.row(12).indexOf("[match]"), 12); g.tap("space"); }
  }
  t.check("Enter starts a round too; letters come one at a time, with a blank between", getReady && watched.join("") === "-E-H-E-K-L-K", watched.join(""));
  t.check("the first two letters say there is nothing to match yet, with the match button faint", firstSays === "remember it: nothing to match yet / [match] true" && thirdSays === "the same as 2 back? press space / [match] false", firstSays + " | " + thirdSays);
  t.check("while a letter is up, the count, the meter and a match button are shown", /^letter 6 of 25 /.test(g.row(1)) && /━/.test(g.row(2)) && g.row(12).trim() === "[match]" && g.row(10).trim() === "the same as 2 back? press space");
  // Letter 5 (K, the sixth) matches letter 3 (K). Press Space and hold it.
  G.key("space"); G.key("space"); G.keyUp("space");
  t.check("Space on a match: a hit, said in green words under the letter; a held key counts once", T().run.pressed[2] && T().run.pressed[5] && /hits 2  misses 0  false alarms 0$/.test(g.row(1)) && g.row(9).trim() === "yes, a match" && g.look(g.row(9).indexOf("yes"), 9) === "#9be27a");
  goTo(6, R.ON_MS + 100);
  const gapStage = stage() === "";
  g.tap("space");
  t.check("Space in the gap after a letter that does not match: a false alarm, in red words", gapStage && T().run.pressed[6] && /false alarms 1$/.test(g.row(1)) && g.row(9).trim() === "no, not a match" && g.look(g.row(9).indexOf("no"), 9) === "#ff6470");
  goTo(10, 300);
  const before10 = T().run.pressed[10];
  g.click(g.find("[match]").col + 3, 12);
  t.check("clicking match does the same as Space", !before10 && T().run.pressed[10] && /hits 3 /.test(g.row(1)) && g.row(9).trim() === "yes, a match");
  goTo(14, 100);
  t.check("a match let go by is a miss, said when the next letter comes", /misses 1 /.test(g.row(1)) && g.row(9).trim() === "missed: the last one matched" && T().run.feedback.index === 13);
  g.click(2, 5); g.click(25, 0); g.tap("left"); g.tap("enter"); g.tap("e");
  t.check("other keys and clicks elsewhere do nothing during a round", T().run.pressed.filter(Boolean).length === 4 && T().run.phase === "play");
  [16, 19, 21, 23].forEach((i) => { goTo(i, 200); g.tap("space"); });
  goTo(25, 60);
  t.check("after the 25th letter the score is shown: hits, misses, false alarms and the percent", T().run.phase === "done" && g.row(4).trim() === "hits 7 of 8" && g.row(5).trim() === "misses 1   false alarms 1" && g.row(6).trim() === "21 of 23 right: 91%" && stage() === "");
  t.check("91% opens three back: it is offered first, with two back again beside it", g.row(10).trim() === "91%. well done: three back is open" && /^> ?\[next: 3 back\] +\[again: 2 back\]$/.test(g.row(12).trim()) && g.row(13).trim() === "best per level   2:91%  3:--  4:--  5:--" && /best 2 back$/.test(g.row(0)) && JSON.parse(t.store.twoBackBest_v1).scores[2] === 91);
  g.tap("right");
  const onAgain = T().view.focus === 1 && g.row(12)[g.row(12).indexOf("[again") - 1] === ">";
  g.tap("left");
  const onNext = T().view.focus === 0;
  g.tap("space");
  t.check("left and right choose a button, and Space presses it: a round of three back", onAgain && onNext && T().run.phase === "play" && T().run.level === 3 && /level 3 back/.test(g.row(0)) && JSON.parse(t.store.twoBackBest_v1).at === 3);
  // Let three back go by with nothing pressed: a poor round.
  goTo(25, 60);
  t.check("a poor round at three back drops back to two back", T().run.phase === "done" && T().run.result.percent === 63 && g.row(10).trim() === "63%. dropping back to two back" && g.row(12).trim() === "[start: 2 back]" && JSON.parse(t.store.twoBackBest_v1).at === 2 && JSON.parse(t.store.twoBackBest_v1).best === 3);
  g.click(g.find("[start: 2 back]").col + 4, 12);
  t.check("the button can be clicked, and starts two back", T().run.phase === "play" && T().run.level === 2);
  // The longest values: five back, every letter pressed, every best at 100%.
  T().run.level = 5; T().run.letters = R.makeLetters(5, t.seeded("five")); Object.assign(T().records, { best: 5, scores: { 2: 100, 3: 100, 4: 100, 5: 100 } });
  for (let i = 5; i < 25; i++) { goTo(i, 100); g.tap("space"); }
  const busy = g.rows().every((r) => r.length === 50) && /^letter 25 of 25 +hits 8  misses 0  false alarms 12$/.test(g.row(1)) && /level 5 back   best 5 back$/.test(g.row(0));
  goTo(25, 60);
  t.check("at the longest (five back, all at 100%, a dozen false alarms) every row still fits", busy && g.rows().every((r) => r.length === 50) && g.row(13).trim() === "best per level   2:100%  3:100%  4:100%  5:100%" && g.row(10).trim() === "40%. dropping back to four back", g.row(1));
  G.stop();
  t.wipe();

  t.section("Two Back: pausing and saving");
  t.store.twoBackBest_v1 = JSON.stringify({ at: 3, scores: { 2: 95, 3: 80 } });
  g = t.open(G);
  const openedAt3 = T().run.level === 3 && /best 3 back$/.test(g.row(0)) && g.row(12).trim() === "[start: 3 back]";
  g.tap("space");
  const oldLetters = T().run.letters.join("");
  goTo(9, 300); g.tap("space");
  const wasUp = stage() !== "";
  G.pause();
  t.check("leaving the desktop mid-round takes the letter down, throws the round away and says so", openedAt3 && wasUp && timers.size === 0 && T().timer === null && stage() === "" && T().run.phase === "waiting" && T().run.letters.length === 0 && /^PAUSED +until you are back on the desktop$/.test(g.row(10)) && g.row(12).trim() === "the round was put away. a new one will come" && g.row(1).indexOf("hits") < 0);
  t.check("only the level is saved, and nothing of the round is scored", t.store.twoBackRun_v1 === '{"level":3}' && JSON.parse(t.store.twoBackBest_v1).scores[3] === 80);
  ["space", "enter", "left", "right"].forEach((k) => g.tap(k)); g.click(24, 12);
  t.clock.now += 3 * 60 * 60 * 1000;      // three hours away
  T().tick();
  t.check("keys, clicks and three hours away change nothing while it is paused", T().run.phase === "waiting" && T().run.level === 3 && stage() === "" && timers.size === 0);
  G.resume();
  const counting = T().run.phase === "countdown" && g.row(10).trim() === "a new round of 3 back in 3" && timers.size === 1;
  g.go(1500);
  const midCount = g.row(10).trim() === "a new round of 3 back in 2";
  g.tap("space");
  g.go(1560);
  t.check("coming back counts down 3, 2, 1, then starts the round again with new letters", counting && midCount && T().run.phase === "play" && T().run.level === 3 && T().run.letters.join("") !== oldLetters && T().run.closed === 0 && T().run.pressed.every((p) => !p));
  const second = T().run.letters.join("");
  goTo(4, 100);
  G.pause(); G.stop();
  t.check("pausing and then closing leaves no timer and no screen, and keeps the level", timers.size === 0 && T().timer === null && T().screen === null && g.root.children.length === 0 && t.store.twoBackRun_v1 === '{"level":3}');
  t.clock.now += 10 * 60 * 1000;
  g = t.open(G);
  const reopened = T().run.phase === "countdown" && T().run.level === 3 && g.row(10).trim() === "a new round of 3 back in 3" && stage() === "";
  g.go(R.COUNTDOWN_MS + 60);
  t.check("opening it again counts down and starts a fresh round at the same level", reopened && T().run.phase === "play" && T().run.letters.join("") !== second && T().run.letters.join("") !== oldLetters);
  goTo(25, 60);
  const ended = T().run.phase === "done";
  G.stop();
  g = t.open(G);
  t.check("closing after a round is done brings nothing back to start again", ended && T().run.phase === "idle" && JSON.parse(t.store.twoBackRun_v1 || "null") === null && T().run.level === T().records.at);
  G.stop();
  t.store.twoBackRun_v1 = "{ broken";
  t.store.twoBackBest_v1 = '{"best":"lots","at":99,"scores":[1,2,3]}';
  g = t.open(G);
  t.check("a damaged save does no harm: the game opens fresh at two back", T().run.phase === "idle" && T().run.level === 2 && T().records.best === 0 && g.rows().every((r) => r.length === 50 && !/NaN|undefined|null/.test(r)));
  G.pause();
  const idlePause = /^PAUSED /.test(g.row(10)) && T().run.phase === "idle" && g.row(12).trim() === "";
  G.resume(); g.go(4000);
  t.check("pausing when no round is going starts nothing", idlePause && T().run.phase === "idle" && g.row(12).trim() === "[start: 2 back]" && timers.size === 1);
  g.tap("space"); g.go(900);
  G.stop();
  const left = T();
  let threw = false;
  try { left.tick(); G.key("space"); G.keyUp("space"); G.pause(); G.resume(); G.stop(); } catch (e) { threw = true; }
  t.check("after closing nothing is left running, and late calls do nothing", timers.size === 0 && left.timer === null && left.screen === null && g.root.children.length === 0 && !threw);
  t.wipe();
};
