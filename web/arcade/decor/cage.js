// The cage, drawn in text, and what the stickman gets up to inside it.
//
// While he is locked in he tries one thing after another: rattling the
// door, kicking it, picking the lock, filing a bar, digging, jumping for
// the roof, shouting, sulking. When his time comes, one of them works: the
// door swings open and he walks out. decor/keeper.js then takes over and
// lets him loose on the desktop.
//
// The first half of this file works out what to show at a given moment:
// plain sums with no drawing, so it can be tested. The second half draws it.
import { createScreen } from "../screen.js";
import { SPRITES as F } from "./stickman.js";

export const CAGE_ROWS = 11;
const COLS = 50;
// The cage is 26 characters wide, in the middle. He lives in columns 11 to
// 34 and rows 1 to 7; the door is the right-hand wall.
const WALL_L = 10, WALL_R = 35, ROOF = 0, FLOOR = 8, FEET = 7;
const DOOR_TOP = 2, LOCK_ROW = 5;
const BARS = [14, 18, 22, 26, 30];
const IN_L = 11, IN_R = 32;            // the furthest left and right he can stand
const STATUS_ROW = 10;
const PACE = 7;                         // columns a second, walking about inside
const OUT_COL = 37.5;                   // where he ends up, just outside the door

const WALL = "rgba(255,255,255,.6)", BAR = "rgba(255,255,255,.28)", DOOR = "#c9d3dd", LOCK = "#ffd84d";
const MAN = "#62cbfb";                  // light blue, as the user asked
const SPARK = "#ffd84d", DIRT = "#c8a46a", WORD = "rgba(255,255,255,.75)";

const beat = (u, rate, n) => Math.floor(u * rate) % n;

// Each thing he tries. dur: how many seconds it goes on. at: which column
// he does it in. view(u, col): what it looks like u seconds in.
const SCENES = {
  wander: { dur: 3, at: (r) => 12 + r.int(20), view: () => ({ frame: F.stand }) },
  shake: { dur: 6, at: () => IN_R, view: (u) => ({ frame: F.shake[beat(u, 7, 2)], rattle: beat(u, 7, 2) === 1, say: u < 2 ? "rrgh" : "", fx: [{ col: 36, row: 3 + beat(u, 7, 3), text: "'" }] }) },
  kick: { dur: 5, at: () => IN_R, view: (u) => {
    if (u >= 3.3) return { frame: F.hop[beat(u, 5, 2)], rise: beat(u, 5, 2), say: "ow!" };
    const kicking = u % 1.6 < 0.35;
    return { frame: kicking ? F.kick : F.stand, rattle: kicking, fx: kicking ? [{ col: 36, row: 7, text: "*", look: SPARK }] : [] };
  } },
  pick: { dur: 9, at: () => IN_R, view: (u) => ({ frame: F.pick[beat(u, 4, 2)], lock: beat(u, 4, 2) ? "o" : "@", say: u > 6.5 ? "hmm" : "" }) },
  file: { dur: 9, at: () => 27, view: (u) => ({ frame: F.file[beat(u, 6, 2)], fx: [{ col: 30, row: 6, text: beat(u, 6, 2) ? "*" : "'", look: SPARK }], say: u > 7.5 ? "phew" : "" }) },
  dig: { dur: 8, at: (r) => 13 + r.int(12), view: (u, col) => ({ frame: u < 6 ? F.dig[beat(u, 4, 2)] : F.stand, fx: [{ col: Math.round(col) + 3, row: FEET, text: [".", ".:", ".:."][Math.min(2, Math.floor(u / 2))], look: DIRT }], say: u >= 6 ? "tink" : "" }) },
  jump: { dur: 5, at: (r) => 14 + r.int(16), view: (u) => (u % 1 < 0.45 ? { frame: F.reach, rise: 2 } : { frame: F.crouch }) },
  sulk: { dur: 12, at: () => 12, view: (u) => (u < 6 ? { frame: F.sit, say: u > 2 && u < 5 ? "..." : "" } : { frame: F.sleep, say: ["z", "zz", "zzz"][beat(u, 1, 3)] }) },
  yell: { dur: 4, at: (r) => 16 + r.int(12), view: (u) => ({ frame: F.cheer[beat(u, 4, 2)], say: u < 2 ? "hey!" : "let me out" }) },
  think: { dur: 5, at: (r) => 14 + r.int(16), view: (u) => (u < 3.5 ? { frame: F.think, say: "hmm" } : { frame: F.reach, say: "aha!" }) },
  // Just after being put back.
  caught: { dur: 6, at: null, view: (u) => ({ frame: F.sit, say: u < 4 ? "hmph" : "" }) },
};
const TRIES = ["wander", "shake", "kick", "pick", "file", "dig", "jump", "sulk", "yell", "think"];

// The one that works. Three ways out; all end with the door open.
const METHODS = { pick: "click!", file: "snap!", shake: "crash!" };
const FINALE = { work: 4, gloat: 1.5, leave: 2.5 };
const FINALE_S = FINALE.work + FINALE.gloat + FINALE.leave;
function finaleView(u, method) {
  if (u < FINALE.work) {
    if (method === "pick") return { frame: F.pick[beat(u, 6, 2)], lock: beat(u, 6, 2) ? "o" : "@" };
    if (method === "file") return { frame: F.file[beat(u, 8, 2)], fx: [{ col: 36, row: 4, text: beat(u, 8, 2) ? "*" : "'", look: SPARK }] };
    return { frame: F.shake[beat(u, 9, 2)], rattle: beat(u, 9, 2) === 1 };
  }
  if (u < FINALE.work + FINALE.gloat) return { frame: F.cheer[beat(u, 4, 2)], doorOpen: true, say: METHODS[method] };
  const p = Math.min(1, (u - FINALE.work - FINALE.gloat) / FINALE.leave);
  return { frame: F.walk[beat(u, 5, 2)], doorOpen: true, col: IN_R + (OUT_COL - IN_R) * p, say: p < 0.4 ? "ha!" : "", done: p >= 1 };
}

// A new thing to do. model: { scene, method, at, from, t0, last }.
// If it is time to escape, the next thing is the one that works.
function nextScene(model, now, rng, escapeNow) {
  const from = model && model.at !== undefined ? model.at : 20;
  if (escapeNow) return { scene: "finale", method: rng.pick(Object.keys(METHODS)), at: IN_R, from, t0: now, last: "finale" };
  let scene = rng.pick(TRIES);
  if (model && scene === model.last) scene = TRIES[(TRIES.indexOf(scene) + 1) % TRIES.length];
  return { scene, method: null, at: SCENES[scene].at(rng), from, t0: now, last: scene };
}

// Being put back in at a column.
function caughtScene(col, now) {
  const at = Math.max(IN_L, Math.min(IN_R, Math.round(col)));
  return { scene: "caught", method: null, at, from: at, t0: now, last: "caught" };
}

const walkIn = (model) => Math.abs(model.at - model.from) / PACE;
const sceneLength = (model) => walkIn(model) + (model.scene === "finale" ? FINALE_S : SCENES[model.scene].dur);

// What to draw now: { col, rise, frame, say, fx, rattle, lock, doorOpen, done, over }.
// "over" means this thing is finished and it is time for the next.
function cageView(model, now) {
  const u = Math.max(0, (now - model.t0) / 1000), walk = walkIn(model);
  const base = { col: model.at, rise: 0, frame: F.stand, say: "", fx: [], rattle: false, lock: "@", doorOpen: false, done: false, over: u >= sceneLength(model) };
  if (u < walk) return { ...base, col: model.from + (model.at - model.from) * (u / walk), frame: F.walk[beat(u, 5, 2)] };
  const seen = model.scene === "finale" ? finaleView(u - walk, model.method) : SCENES[model.scene].view(u - walk, model.at);
  return { ...base, ...seen };
}

export const rules = {
  COLS, WALL_L, WALL_R, ROOF, FLOOR, FEET, IN_L, IN_R, OUT_COL, BARS, SCENES, TRIES, METHODS, FINALE_S, PACE,
  nextScene, caughtScene, sceneLength, cageView,
};

// ---------------------------------------------------------------- drawing
let screen = null;

// view: what cageView gave, or null for an empty cage with the door open.
function draw(view, status) {
  if (!screen) return;
  screen.clear();
  const open = !view || view.doorOpen;
  screen.put(WALL_L, ROOF, "+" + "-".repeat(WALL_R - WALL_L - 1) + "+", WALL);
  screen.put(WALL_L, FLOOR, "+" + "-".repeat(WALL_R - WALL_L - 1) + "+", WALL);
  for (let row = ROOF + 1; row < FLOOR; row++) {
    screen.put(WALL_L, row, "|", WALL);
    BARS.forEach((col) => screen.put(col, row, "|", BAR));
    if (row < DOOR_TOP) screen.put(WALL_R, row, "|", WALL);
    else if (!open) screen.put(WALL_R, row, row === LOCK_ROW ? view.lock : view.rattle ? "%" : "#", row === LOCK_ROW ? LOCK : DOOR);
    else screen.put(WALL_R + 1 + Math.floor((FEET - row) / 2), row, "/", DOOR);   // the door, standing ajar
  }
  if (view) {
    const col = Math.round(view.col), feet = FEET - (view.rise || 0);
    (view.fx || []).forEach((f) => screen.put(f.col, f.row, f.text, f.look || WORD));
    // He is drawn last, in front of the bars. Each row of his picture that
    // has anything in it covers all three columns, so a bar (or the open
    // door) never shows beside his body or between his legs and gets
    // mistaken for part of him.
    const top = feet - (view.frame.length - 1);          // the row his head is on when standing
    view.frame.forEach((line, i) => {
      if (line.trim()) screen.put(col, top + i, line, MAN);
    });
    if (view.say) {
      // What he says goes just above his head, wherever his head is in
      // this picture (lower when he is sitting or lying down).
      const head = top + Math.max(0, view.frame.findIndex((line) => line.trim() !== ""));
      const left = Math.max(IN_L, Math.min(WALL_R - view.say.length, col + 1 - Math.floor(view.say.length / 2)));
      screen.put(left, Math.max(ROOF + 1, head - 1), view.say, WORD);
    }
  }
  screen.put(0, STATUS_ROW, (status || "").slice(0, COLS), true);
  screen.flush();
}

export const cage = {
  rules,
  start(root) {
    if (screen) screen.destroy();
    screen = createScreen(root, CAGE_ROWS);
    draw(null, "");
  },
  stop() {
    if (screen) { screen.destroy(); screen = null; }
  },
  draw,
  shown: () => !!screen,
  peek: () => ({ screen }),
};
