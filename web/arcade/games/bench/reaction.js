// Reaction time: wait for the block to appear, then press Space or click.
//
// Five rounds. The wait before each block is a different length, so it
// cannot be guessed. Pressing before the block appears does not count and
// that round is tried again. The score is the average of the five times,
// in thousandths of a second.
const ROUNDS = 5;
const MIN_WAIT = 1500, MAX_WAIT = 4000;
const SHOW_RESULT_MS = 1000; // how long each time is shown
const TOO_SOON_MS = 1200;

const waitFor = (rng) => MIN_WAIT + Math.floor(rng.next() * (MAX_WAIT - MIN_WAIT));

function newRun(rng, now) {
  return { times: [], early: 0, state: "wait", goAt: now + waitFor(rng), shownAt: 0, until: 0, done: false, score: null };
}

function tick(run, now, rng) {
  if (run.done) return;
  if (run.state === "wait" && now >= run.goAt) { run.state = "go"; run.shownAt = now; }
  else if ((run.state === "result" || run.state === "early") && now >= run.until) { run.state = "wait"; run.goAt = now + waitFor(rng); }
}

// Space was pressed or the box was clicked.
function react(run, now) {
  if (run.done) return;
  if (run.state === "wait") { run.early++; run.state = "early"; run.until = now + TOO_SOON_MS; return; }
  if (run.state !== "go") return;
  run.times.push(now - run.shownAt);
  if (run.times.length >= ROUNDS) {
    run.done = true;
    run.state = "result";
    run.score = Math.round(run.times.reduce((a, b) => a + b, 0) / run.times.length);
  } else {
    run.state = "result";
    run.until = now + SHOW_RESULT_MS;
  }
}

export const reaction = {
  id: "reaction",
  title: "reaction time",
  label: "REACTION TIME",
  how: ["wait for the block to appear", "then press space or click as fast as you can", "", "five rounds; the score is the average", "pressing too soon does not count"],
  tickMs: 16,
  timed: true,
  lowerIsBetter: true,
  format: (score) => score + " ms",
  rules: { ROUNDS, MIN_WAIT, MAX_WAIT, waitFor, newRun, tick, react },

  newRun,
  tick,
  key(run, name, now) { if (name === "space" || name === "enter") react(run, now); },
  click(run, name, now) { if (name === "pad") react(run, now); },

  status: (run) => ["ROUND", Math.min(ROUNDS, run.times.length + (run.done ? 0 : 1)) + " of " + ROUNDS],
  progress: (run) => (run.times.length / ROUNDS) * 100,
  summary: (run) => "average " + run.score + " ms" + (run.early ? ", " + run.early + " too soon" : ""),

  draw(screen, run, now, top) {
    const middle = (row, text, dim) => screen.put(Math.floor((50 - text.length) / 2), row, text, dim);
    if (run.state === "go") {
      for (let r = 1; r <= 7; r++) screen.put(5, top + r, "#".repeat(40));
      screen.put(22, top + 4, " NOW! ");
    } else if (run.state === "early") {
      middle(top + 4, "too soon. wait for the block");
    } else if (run.state === "result") {
      middle(top + 4, run.times[run.times.length - 1] + " ms");
    } else {
      middle(top + 4, "wait for it", true);
    }
    if (run.times.length) middle(top + 9, run.times.map((t) => t + " ms").join("   "), true);
    screen.area("pad", 0, top, 50, 11);
  },
};
