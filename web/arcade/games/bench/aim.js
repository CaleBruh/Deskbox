// Aim: hit 20 targets as fast as you can.
//
// A target is a letter in brackets, like (k), somewhere in the box. Click
// it, or press its letter. A click anywhere else, or a wrong letter, is a
// miss. The score is the average time for one target, in thousandths of a
// second.
const TARGETS = 20;
const FIELD_W = 50, FIELD_H = 11;
const LETTERS = "asdfghjklqwertyuiopzxcvbnm";

// A new target, kept well away from the one before so that the mouse
// always has to travel.
function place(rng, old) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const t = { x: 1 + rng.int(FIELD_W - 4), y: rng.int(FIELD_H), letter: LETTERS[rng.int(LETTERS.length)] };
    if (!old) return t;
    if ((Math.abs(t.x - old.x) >= 10 || Math.abs(t.y - old.y) >= 4) && t.letter !== old.letter) return t;
  }
  return { x: old.x > 24 ? 3 : 44, y: old.y > 5 ? 1 : 9, letter: old.letter === "a" ? "s" : "a" };
}

function newRun(rng, now) {
  return { hits: 0, misses: 0, times: [], target: place(rng, null), shownAt: now, done: false, score: null };
}
function hit(run, now, rng) {
  if (run.done) return;
  run.times.push(now - run.shownAt);
  run.hits++;
  if (run.hits >= TARGETS) {
    run.done = true;
    run.score = Math.round(run.times.reduce((a, b) => a + b, 0) / run.times.length);
    return;
  }
  run.target = place(rng, run.target);
  run.shownAt = now;
}
function miss(run) { if (!run.done) run.misses++; }

export const aim = {
  id: "aim",
  title: "aim",
  label: "AIM",
  how: ["hit 20 targets as fast as you can", "", "a target looks like this:  (k)", "click it, or press its letter", "", "a click anywhere else is a miss"],
  tickMs: 100,
  timed: true,
  lowerIsBetter: true,
  format: (score) => score + " ms",
  rules: { TARGETS, FIELD_W, FIELD_H, LETTERS, place, newRun, hit, miss },

  newRun,
  tick() {},
  key(run, name, now, rng) {
    if (name.length !== 1 || LETTERS.indexOf(name) < 0) return;
    if (name === run.target.letter) hit(run, now, rng); else miss(run);
  },
  click(run, name, now, rng) {
    if (name === "target") hit(run, now, rng);
    else if (name === "field") miss(run);
  },

  status: (run) => ["TARGETS", run.hits + " of " + TARGETS + "    " + run.misses + (run.misses === 1 ? " miss" : " misses")],
  progress: (run) => (run.hits / TARGETS) * 100,
  summary: (run) => "average " + run.score + " ms a target, " + run.misses + (run.misses === 1 ? " miss" : " misses"),

  draw(screen, run, now, top) {
    screen.area("field", 0, top, FIELD_W, FIELD_H);
    if (run.done) return;
    const t = run.target;
    screen.put(t.x, top + t.y, "(" + t.letter + ")");
    screen.area("target", t.x, top + t.y, 3, 1);
  },
};
