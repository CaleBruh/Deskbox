// Mental arithmetic: answer as many sums as you can in 60 seconds.
//
// Adding, taking away and times tables. Type the answer; there is no need
// to press Enter, because the sum changes as soon as the answer is right.
// A wrong digit is counted as a mistake and clears what you typed. The
// score is the number of right answers.
const DURATION = 60000;
const NO_MS = 500; // how long "no" shows after a wrong digit

function makeSum(rng, previous) {
  for (;;) {
    const kind = rng.int(3);
    let sum;
    if (kind === 0) { const a = 10 + rng.int(80), b = 2 + rng.int(88); sum = { text: a + " + " + b, answer: a + b }; }
    else if (kind === 1) { const a = 20 + rng.int(80), b = 2 + rng.int(a - 2); sum = { text: a + " - " + b, answer: a - b }; }
    else { const a = 2 + rng.int(11), b = 2 + rng.int(11); sum = { text: a + " x " + b, answer: a * b }; }
    if (!previous || sum.text !== previous.text) return sum;
  }
}

function newRun(rng, now) {
  return { sum: makeSum(rng, null), typed: "", right: 0, wrong: 0, noUntil: 0, startedAt: now, endsAt: now + DURATION, done: false, score: null };
}

// A digit was typed or clicked.
function digit(run, d, now, rng) {
  if (run.done || !/^[0-9]$/.test(String(d))) return;
  const answer = String(run.sum.answer);
  run.typed += String(d);
  if (run.typed === answer) {
    run.right++;
    run.sum = makeSum(rng, run.sum);
    run.typed = "";
  } else if (!answer.startsWith(run.typed)) {
    run.wrong++;
    run.typed = "";
    run.noUntil = now + NO_MS;
  }
}
function remove(run) { if (!run.done) run.typed = run.typed.slice(0, -1); }
function tick(run, now) {
  if (!run.done && now >= run.endsAt) { run.done = true; run.score = run.right; }
}

export const sums = {
  id: "sums",
  title: "mental arithmetic",
  label: "ARITHMETIC",
  how: ["answer as many sums as you can in 60 seconds", "", "type the answer, or click the digits", "there is no need to press enter", "", "a wrong digit clears what you typed"],
  tickMs: 100,
  timed: true,
  lowerIsBetter: false,
  format: (score) => score + " per min",
  rules: { DURATION, makeSum, newRun, digit, remove, tick },

  newRun,
  tick,
  key(run, name, now, rng) {
    if (/^[0-9]$/.test(name)) digit(run, name, now, rng);
    else if (name === "left") remove(run);
  },
  click(run, name, now, rng) {
    if (name.startsWith("digit:")) digit(run, name.slice(6), now, rng);
    else if (name === "del") remove(run);
  },

  status: (run, now) => ["TIME LEFT", Math.max(0, Math.ceil((run.endsAt - now) / 1000)) + " s    " + run.right + " right, " + run.wrong + " wrong"],
  progress: (run, now) => ((Math.min(now, run.endsAt) - run.startedAt) / DURATION) * 100,
  summary: (run) => run.right + " right in 60 seconds, " + run.wrong + " wrong",

  draw(screen, run, now, top) {
    if (!run.done) {
      const text = run.sum.text + " = " + (run.typed || "_");
      screen.put(Math.floor((50 - (run.sum.text.length + 5)) / 2), top + 3, text);
      if (now < run.noUntil) screen.put(23, top + 5, "no", true);
      // The digits to click, 1 to 9 and then 0, each with room around it.
      "1234567890".split("").forEach((d, i) => {
        screen.put(4 + i * 4, top + 8, "[" + d + "]");
        screen.area("digit:" + d, 3 + i * 4, top + 8, 4, 2);
      });
      screen.button("del", 45, top + 8, "del", run.typed === "");
    }
  },
};
