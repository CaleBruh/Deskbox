// Typing speed: type the words shown for 30 seconds.
//
// The clock starts on the first key. A wrong key does not move you on; it
// is counted as a mistake and you try that letter again. The score is
// words per minute, where a "word" is 5 letters typed correctly, which is
// the usual way typing speed is measured.
const DURATION = 30000;
const LINE_W = 46;
const LINES = 30; // far more than anyone can type in 30 seconds

const WORDS = ("about above after again air all also always among and animal another answer any around ask " +
  "away back because before began begin below between big book both boy bring build but call came can " +
  "car carry change children city close come could country cut day did different does done door down " +
  "draw each early earth eat end enough even every example eye face family far father feet few find " +
  "first follow food form found four friend from garden gave girl give good great green group grow had " +
  "hand hard have head hear help here high hold home house idea into just keep kind know land large " +
  "last later learn leave left letter life light line list little live long look made make many mean " +
  "might mile more most mother mountain move much must name near need never new next night number often " +
  "old once only open order other over own page paper part people picture place plant play point put " +
  "question quick read right river room run said same school second see sentence should show side small " +
  "some song soon sound spell stand start state still stop story study such take talk tell than that " +
  "their them then there these thing think this those thought three through time together took tree " +
  "try turn under until very walk want watch water well went were what when where which while white " +
  "why will with without word work world would write year young").split(" ");

// Lines of random words. Each line ends with a space, which is typed too,
// so the whole text is one unbroken stream.
function makeLines(rng) {
  const lines = [];
  let last = "";
  while (lines.length < LINES) {
    let line = "";
    for (;;) {
      let word = rng.pick(WORDS);
      while (word === last) word = rng.pick(WORDS);
      if (line.length + word.length + 1 > LINE_W) break;
      line += word + " ";
      last = word;
    }
    lines.push(line);
  }
  return lines;
}

// Words per minute: 5 correct letters count as one word.
const wpm = (correct, ms) => (ms > 0 ? Math.round((correct / 5) / (ms / 60000)) : 0);
const accuracy = (run) => (run.correct + run.wrong ? Math.round((run.correct / (run.correct + run.wrong)) * 100) : 100);

function newRun(rng) {
  return { lines: makeLines(rng), line: 0, col: 0, correct: 0, wrong: 0, miss: false, startedAt: 0, endsAt: 0, done: false, score: null };
}

// One key was typed.
function type(run, ch, now) {
  if (run.done) return;
  if (!run.startedAt) { run.startedAt = now; run.endsAt = now + DURATION; }
  if (ch !== run.lines[run.line][run.col]) { run.wrong++; run.miss = true; return; }
  run.correct++;
  run.miss = false;
  run.col++;
  if (run.col >= run.lines[run.line].length) { run.line++; run.col = 0; }
  if (run.line >= run.lines.length) end(run);
}
function end(run) {
  run.done = true;
  run.score = wpm(run.correct, DURATION);
}

export const typing = {
  id: "typing",
  title: "typing speed",
  label: "TYPING SPEED",
  how: ["type the words as fast as you can for 30 seconds", "", "the clock starts on your first key", "a wrong key does not move you on", "", "this test needs the keyboard"],
  tickMs: 100,
  timed: true,
  lowerIsBetter: false,
  format: (score) => score + " wpm",
  rules: { DURATION, WORDS, makeLines, wpm, accuracy, type },

  newRun,
  tick(run, now) { if (run.startedAt && now >= run.endsAt) end(run); },
  key(run, name, now) {
    if (name === "space") type(run, " ", now);
    else if (name.length === 1) type(run, name, now);
  },
  click() {},

  status(run, now) {
    if (!run.startedAt) return ["TIME", "30 s"];
    const left = Math.max(0, Math.ceil((run.endsAt - now) / 1000));
    const speed = run.done ? run.score : wpm(run.correct, Math.max(1000, now - run.startedAt));
    return ["TIME LEFT", left + " s    " + speed + " wpm    " + accuracy(run) + "%"];
  },
  progress: (run, now) => (run.startedAt ? ((Math.min(now, run.endsAt) - run.startedAt) / DURATION) * 100 : 0),
  message: (run) => (run.startedAt ? "" : "start typing"),
  summary: (run) => run.score + " wpm, " + accuracy(run) + "% accurate",

  // The line being typed, with a mark under the next letter, and the two
  // lines that follow. Letters already typed are bright; the rest are dim.
  draw(screen, run, now, top) {
    const line = run.lines[run.line] || "";
    screen.put(2, top + 2, line.slice(0, run.col));
    screen.put(2 + run.col, top + 2, line.slice(run.col), true);
    if (!run.done) screen.put(2 + run.col, top + 3, run.miss ? "!" : "^");
    screen.put(2, top + 5, run.lines[run.line + 1] || "", true);
    screen.put(2, top + 7, run.lines[run.line + 2] || "", true);
  },
};
