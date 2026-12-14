// Code breaker: work out a hidden code of four digits in 8 guesses.
//
// Each digit is from 1 to 6 and a digit can be used more than once. After
// each guess you are told how many digits are right and in the right
// place, and how many more are in the code but in the wrong place. The
// score is the number of guesses used; fewer is better. There is no clock.
const LENGTH = 4;
const HIGHEST = 6;       // digits run from 1 to this
const MAX_GUESSES = 8;

function makeCode(rng) {
  const code = [];
  for (let i = 0; i < LENGTH; i++) code.push(1 + rng.int(HIGHEST));
  return code;
}

// Compare a guess with the code. "place" counts digits that are right and
// in the right place. "misplaced" counts the other digits that are in the
// code somewhere else. Each digit of the code is only counted once.
function feedback(code, guess) {
  let place = 0;
  const codeLeft = {}, guessLeft = {};
  for (let i = 0; i < code.length; i++) {
    if (guess[i] === code[i]) { place++; continue; }
    codeLeft[code[i]] = (codeLeft[code[i]] || 0) + 1;
    guessLeft[guess[i]] = (guessLeft[guess[i]] || 0) + 1;
  }
  let misplaced = 0;
  Object.keys(guessLeft).forEach((d) => { misplaced += Math.min(guessLeft[d], codeLeft[d] || 0); });
  return { place, misplaced };
}

function newRun(rng) {
  return { code: makeCode(rng), guesses: [], entry: [], won: false, done: false, score: null };
}

// A digit was chosen. The fourth digit sends the guess.
function digit(run, d) {
  if (run.done || !Number.isInteger(d) || d < 1 || d > HIGHEST) return;
  run.entry.push(d);
  if (run.entry.length < LENGTH) return;
  const result = feedback(run.code, run.entry);
  run.guesses.push({ digits: run.entry, place: result.place, misplaced: result.misplaced });
  run.entry = [];
  if (result.place === LENGTH) { run.won = true; run.done = true; run.score = run.guesses.length; }
  else if (run.guesses.length >= MAX_GUESSES) { run.done = true; run.score = null; } // not cracked: no score
}
// Take back the last digit of a guess not yet sent.
function remove(run) { if (!run.done) run.entry.pop(); }

export const code = {
  id: "code",
  title: "code breaker",
  label: "CODE BREAKER",
  how: ["find the hidden code of four digits, each 1 to 6", "a digit can be used more than once", "", "after each guess you are told how many digits", "are in the right place, and how many more are", "in the code but in the wrong place", "", "8 guesses.  type digits or click them"],
  tickMs: 250,
  timed: false,
  lowerIsBetter: true,
  format: (score) => score + (score === 1 ? " guess" : " guesses"),
  rules: { LENGTH, HIGHEST, MAX_GUESSES, makeCode, feedback, newRun, digit, remove },

  newRun,
  tick() {},
  key(run, name) {
    if (/^[1-9]$/.test(name)) digit(run, Number(name));
    else if (name === "left") remove(run);
  },
  click(run, name) {
    if (name.startsWith("digit:")) digit(run, Number(name.slice(6)));
    else if (name === "del") remove(run);
  },

  status: (run) => ["GUESS", Math.min(MAX_GUESSES, run.guesses.length + (run.done ? 0 : 1)) + " of " + MAX_GUESSES],
  progress: (run) => (run.guesses.length / MAX_GUESSES) * 100,
  summary: (run) => (run.won ? "cracked in " + run.guesses.length + (run.guesses.length === 1 ? " guess" : " guesses") : "out of guesses.  the code was " + run.code.join(" ")),

  // One row for each guess, then the guess being typed, then the digits
  // to click.
  draw(screen, run, now, top) {
    run.guesses.forEach((g, i) => {
      screen.put(2, top + i, String(i + 1), true);
      screen.put(7, top + i, g.digits.join(" "));
      screen.put(19, top + i, g.place + " in place,  " + g.misplaced + " misplaced", g.place + g.misplaced === 0);
    });
    if (!run.done) {
      const row = top + run.guesses.length, shown = [];
      for (let i = 0; i < LENGTH; i++) shown.push(i < run.entry.length ? String(run.entry[i]) : "_");
      screen.put(2, row, String(run.guesses.length + 1), true);
      screen.put(7, row, shown.join(" "));
      for (let d = 1; d <= HIGHEST; d++) {
        screen.put(7 + (d - 1) * 5, top + 9, "[" + d + "]");
        screen.area("digit:" + d, 6 + (d - 1) * 5, top + 9, 5, 2);
      }
      screen.button("del", 40, top + 9, "del", run.entry.length === 0);
    }
  },
};
