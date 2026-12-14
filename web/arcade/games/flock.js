// Flock: a sandbox made of text.
//
// Thirty or so birds fly around a box. Each bird is one character that
// points the way it is flying. No bird is in charge. Each one only looks
// at the birds close to it and follows three simple rules:
//   apart     keep a little away from a bird that is too close;
//   align     turn to fly the same way as the birds nearby;
//   together  drift toward the middle of the birds nearby.
// From those three rules flocks form, split up and join again.
//
// The mouse pointer is a hawk, and birds flee from it. A click scatters
// seed, and birds come down to it for a few seconds. You can change how
// many birds there are and how strong each rule is.
//
// The box joins up at its edges: a bird that leaves one side comes back on
// the other.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE = "flockSettings_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 20;              // the box, in characters
// A character is about twice as tall as it is wide. So the birds live in
// a space measured in column widths, 50 across and 40 down, and two of
// those make one row on screen. That way a bird flies as fast up and down
// as it does from side to side, and a round flock looks round.
const ASPECT = 2;
const SPACE_W = WIDE, SPACE_H = HIGH * ASPECT;

const FEWEST = 5, MOST = 60, BIRDS_AT_FIRST = 30, BIRDS_STEP = 5;
const STRONGEST = 5, RULE_AT_FIRST = 3;  // each rule goes from 0 (off) to 5

const MIN_SPEED = 5, MAX_SPEED = 13, CRUISE = 8;     // column widths a second
const SEE = 7;                           // how far a bird can see other birds
const NEAR = 3;                          // closer than this is too close
const APART = 9, ALIGN = 0.6, TOGETHER = 0.3;       // how hard each rule pulls, for each point of strength
const SPEED_PULL = 1.5;                  // how quickly a bird gets back to its usual speed
const WHIM = 0.8, WHIM_FADES = 1.5;      // each bird also turns a little by chance
const HAWK_SEES = 9, FLEE = 90;          // how near the hawk scares a bird, and how hard it flees
const SEED_REACH = 18, SEED_PULL = 28, SEED_NEAR = 3, SEED_SECONDS = 6;

// The shortest way from a to b along one side of the box, allowing for
// the edges joining up. Negative means left (or up).
function wrapGap(gap, size) {
  if (gap > size / 2) return gap - size;
  if (gap < -size / 2) return gap + size;
  return gap;
}
const wrapPlace = (v, size) => ((v % size) + size) % size;

function newBird(rng) {
  const angle = rng.next() * 2 * Math.PI;
  return { x: rng.next() * SPACE_W, y: rng.next() * SPACE_H, vx: Math.cos(angle) * CRUISE, vy: Math.sin(angle) * CRUISE, whim: 0, scared: false };
}

// A flock of birds dotted about by chance. "hawk" and "seed" are places
// in the box, or null. "inStep" is worked out by step: see below.
function newFlock(count, rng) {
  const F = { birds: [], apart: RULE_AT_FIRST, align: RULE_AT_FIRST, together: RULE_AT_FIRST, hawk: null, seed: null, inStep: 0 };
  setCount(F, count, rng);
  return F;
}

// Make the flock a given size: new birds arrive at chance places, and the
// newest leave first.
function setCount(F, count, rng) {
  const n = Math.max(FEWEST, Math.min(MOST, Math.floor(Number(count) || 0)));
  while (F.birds.length < n) F.birds.push(newBird(rng));
  F.birds.length = n;
  return n;
}

// Scatter seed at a place.
function dropSeed(F, x, y) {
  F.seed = { x: wrapPlace(x, SPACE_W), y: wrapPlace(y, SPACE_H), left: SEED_SECONDS };
}

// Scratch paper for step: the push on each bird, worked out for all of
// them before any of them moves.
const pushX = new Float64Array(MOST), pushY = new Float64Array(MOST);

// A short time passes (dt, in seconds). Every bird looks at the others as
// they were before the step, so the order they are taken in does not matter.
function step(F, dt, rng) {
  const birds = F.birds, n = birds.length;
  let stepSum = 0, stepCount = 0;
  for (let i = 0; i < n; i++) {
    const b = birds[i];
    // Look at every other bird near enough to see.
    let seen = 0, sumVx = 0, sumVy = 0, sumDx = 0, sumDy = 0, awayX = 0, awayY = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const o = birds[j];
      const dx = wrapGap(o.x - b.x, SPACE_W), dy = wrapGap(o.y - b.y, SPACE_H);
      const d2 = dx * dx + dy * dy;
      if (d2 > SEE * SEE) continue;
      seen++;
      sumVx += o.vx; sumVy += o.vy;
      sumDx += dx; sumDy += dy;
      if (d2 < NEAR * NEAR && d2 > 0) {
        // Too close: lean away, harder the closer it is.
        const d = Math.sqrt(d2), hard = (NEAR - d) / NEAR;
        awayX -= (dx / d) * hard; awayY -= (dy / d) * hard;
      }
    }
    // Rule 1, apart.
    let fx = awayX * APART * F.apart, fy = awayY * APART * F.apart;
    if (seen) {
      // Rule 2, align: toward the average heading of the birds it sees.
      fx += (sumVx / seen - b.vx) * ALIGN * F.align;
      fy += (sumVy / seen - b.vy) * ALIGN * F.align;
      // Rule 3, together: toward the middle of the birds it sees.
      fx += (sumDx / seen) * TOGETHER * F.together;
      fy += (sumDy / seen) * TOGETHER * F.together;
      // How nearly it is flying the same way as them: 1 is exactly, 0 is
      // across them, -1 is the opposite way.
      const theirs = Math.hypot(sumVx, sumVy), mine = Math.hypot(b.vx, b.vy);
      if (theirs > 0 && mine > 0) { stepSum += (b.vx * sumVx + b.vy * sumVy) / (theirs * mine); stepCount++; }
    }

    const speed = Math.hypot(b.vx, b.vy) || 1;
    let wanted = CRUISE;
    b.scared = false;
    // The hawk: flee straight away from it, flat out.
    if (F.hawk) {
      const dx = wrapGap(b.x - F.hawk.x, SPACE_W), dy = wrapGap(b.y - F.hawk.y, SPACE_H);
      const d = Math.hypot(dx, dy);
      if (d < HAWK_SEES) {
        const hard = FLEE * (1 - d / HAWK_SEES);
        if (d > 0) {
          fx += (dx / d) * hard; fy += (dy / d) * hard;
          // A bird cannot stop and go backwards. So if the hawk is ahead
          // it also swerves, to whichever side is already further from
          // the hawk; the more nearly dead ahead, the harder.
          const ahead = -(dx * b.vx + dy * b.vy) / (d * speed);
          if (ahead > 0) {
            const sideX = b.vy / speed, sideY = -b.vx / speed;
            const turn = (sideX * dx + sideY * dy >= 0 ? 1 : -1) * hard * ahead;
            fx += sideX * turn; fy += sideY * turn;
          }
        }
        b.scared = true;
        wanted = MAX_SPEED;
      }
    }
    // Seed: come down to it and slow, unless there is a hawk to flee.
    if (F.seed && !b.scared) {
      const dx = wrapGap(F.seed.x - b.x, SPACE_W), dy = wrapGap(F.seed.y - b.y, SPACE_H);
      const d = Math.hypot(dx, dy);
      if (d < SEED_REACH && d > 0) {
        fx += (dx / d) * SEED_PULL; fy += (dy / d) * SEED_PULL;
        if (d < SEED_NEAR) wanted = MIN_SPEED;
      }
    }
    // A little chance: a slow drift to the left or right that comes and
    // goes, so that no flock flies dead straight for ever.
    b.whim += (rng.next() - 0.5) * 2 * WHIM * Math.sqrt(3 * dt) - b.whim * Math.min(1, dt / WHIM_FADES);
    fx += -b.vy * b.whim; fy += b.vx * b.whim;
    // Back toward its usual speed.
    fx += (b.vx / speed) * (wanted - speed) * SPEED_PULL;
    fy += (b.vy / speed) * (wanted - speed) * SPEED_PULL;
    pushX[i] = fx; pushY[i] = fy;
  }

  // Now every bird turns and moves.
  for (let i = 0; i < n; i++) {
    const b = birds[i];
    b.vx += pushX[i] * dt; b.vy += pushY[i] * dt;
    let speed = Math.hypot(b.vx, b.vy);
    if (!(speed > 1e-9)) {
      // Stopped dead (it should never happen): set off a chance way.
      const angle = rng.next() * 2 * Math.PI;
      b.vx = Math.cos(angle) * MIN_SPEED; b.vy = Math.sin(angle) * MIN_SPEED;
      speed = MIN_SPEED;
    }
    // Never slower or faster than a bird can fly.
    const fit = speed < MIN_SPEED ? MIN_SPEED / speed : speed > MAX_SPEED ? MAX_SPEED / speed : 1;
    b.vx *= fit; b.vy *= fit;
    b.x = wrapPlace(b.x + b.vx * dt, SPACE_W);
    b.y = wrapPlace(b.y + b.vy * dt, SPACE_H);
  }
  if (F.seed) { F.seed.left -= dt; if (F.seed.left <= 0) F.seed = null; }
  F.inStep = stepCount ? stepSum / stepCount : 0;
}

// The average distance from a bird to the bird nearest it.
function nearest(F) {
  const birds = F.birds;
  if (birds.length < 2) return 0;
  let sum = 0;
  birds.forEach((b, i) => {
    let best = Infinity;
    birds.forEach((o, j) => {
      if (i !== j) best = Math.min(best, Math.hypot(wrapGap(o.x - b.x, SPACE_W), wrapGap(o.y - b.y, SPACE_H)));
    });
    sum += best;
  });
  return sum / birds.length;
}

// The character for a bird flying a given way. Up the screen is less y.
const GLYPHS = [">", "/", "^", "\\", "<", "/", "v", "\\"];   // east, north-east, north, and on round
function glyph(vx, vy) {
  const eighth = Math.round(Math.atan2(-vy, vx) / (Math.PI / 4));
  return GLYPHS[((eighth % 8) + 8) % 8];
}

// The character cell a place in the box falls in.
function cellOf(x, y) {
  return { col: Math.max(0, Math.min(WIDE - 1, Math.floor(x))), row: Math.max(0, Math.min(HIGH - 1, Math.floor(y / ASPECT))) };
}

// The settings that are saved, made safe to use: anything that makes no
// sense gets the value it has at first.
function tidy(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  const whole = (v, lo, hi, or) => (Number.isInteger(v) && v >= lo && v <= hi ? v : or);
  return {
    birds: whole(s.birds, FEWEST, MOST, BIRDS_AT_FIRST),
    apart: whole(s.apart, 0, STRONGEST, RULE_AT_FIRST),
    align: whole(s.align, 0, STRONGEST, RULE_AT_FIRST),
    together: whole(s.together, 0, STRONGEST, RULE_AT_FIRST),
  };
}

export const rules = {
  WIDE, HIGH, ASPECT, SPACE_W, SPACE_H, FEWEST, MOST, BIRDS_AT_FIRST, BIRDS_STEP, STRONGEST, RULE_AT_FIRST, MIN_SPEED, MAX_SPEED, CRUISE,
  SEE, NEAR, HAWK_SEES, SEED_REACH, SEED_NEAR, SEED_SECONDS, GLYPHS,
  wrapGap, wrapPlace, newBird, newFlock, setCount, dropSeed, step, nearest, glyph, cellOf, tidy,
};

// ---------------------------------------------------------------- drawing
const ROWS = 24;
const ROW_SETTINGS = 1, BOX_TOP = 2;                     // rows 2 to 21 are the box
const ROW_SAYS = BOX_TOP + HIGH, ROW_BUTTONS = ROW_SAYS + 1;
const TICK_MS = 33, SAYS_MS = 4000;
const SCARED = "#ff9a4d", HAWK = "#ff6470", SEED = "#ffd84d";

// The four things you can change, where each is written on its row, and
// what the game says about it.
const SETTINGS = [
  { key: "birds", col: 0, says: "birds: how many there are, " + FEWEST + " to " + MOST },
  { key: "apart", col: 12, says: "apart: how hard they keep clear of each other" },
  { key: "align", col: 23, says: "align: how much they turn to fly the same way" },
  { key: "together", col: 34, says: "together: how much they drift to the middle" },
];
// Where the grains of seed lie round a click, in columns and rows.
const GRAINS = [[0, 0], [-2, 0], [2, 0], [-1, -1], [1, 1], [1, -1], [-1, 1]];

let screen = null, timer = null, rng = null;
let F = null;
let set = null;                          // the saved settings
let view = null;

function freshView(now) {
  return { lastTick: now, paused: false, held: false, chosen: 0, says: "", saysUntil: 0, down: {}, calm: null };
}

function keep() {
  save(SAVE, { v: 1, birds: set.birds, apart: set.apart, align: set.align, together: set.together });
}

function say(text, now) {
  view.says = text;
  view.saysUntil = now + SAYS_MS;
}

// The timer runs only while the birds are flying: not while you are away
// from the desktop, and not while you have stopped them.
function setTimer() {
  const wanted = !!screen && !view.paused && !view.held;
  if (wanted && !timer) {
    view.lastTick = Date.now();
    timer = setInterval(tick, TICK_MS);
  } else if (!wanted && timer) {
    clearInterval(timer);
    timer = null;
  }
}

// Change the chosen setting by one notch (five birds, or one point of strength).
function change(by, now) {
  const setting = SETTINGS[view.chosen], key = setting.key;
  if (key === "birds") {
    const to = set.birds + by * BIRDS_STEP;
    if (to < FEWEST || to > MOST) { say(to < FEWEST ? "no fewer than " + FEWEST + " birds" : "no more than " + MOST + " birds", now); return; }
    set.birds = setCount(F, to, rng);
  } else {
    const to = set[key] + by;
    if (to < 0 || to > STRONGEST) { say(to < 0 ? key + " is off already" : key + " is as strong as it goes", now); return; }
    set[key] = to;
    F[key] = to;
  }
  say(setting.says, now);
  keep();
}

// Everything the keys and the buttons can do.
function act(name, now) {
  if (!F || view.paused) return;
  if (name === "less") change(-1, now);
  else if (name === "more") change(1, now);
  else if (name === "up" || name === "down") {
    view.chosen = (view.chosen + (name === "down" ? 1 : SETTINGS.length - 1)) % SETTINGS.length;
    say(SETTINGS[view.chosen].says, now);
  } else if (name.indexOf("pick:") === 0) {
    view.chosen = Math.max(0, SETTINGS.findIndex((s) => s.key === name.slice(5)));
    say(SETTINGS[view.chosen].says, now);
  } else if (name === "hold") {
    view.held = !view.held;
    view.saysUntil = 0;
    setTimer();
  } else if (name === "seed") {
    // Seed at a chance place, away from the edges.
    dropSeed(F, 6 + rng.next() * (SPACE_W - 12), 6 + rng.next() * (SPACE_H - 12));
    say("seed! the birds near it come down to feed", now);
  } else if (name === "shuffle") {
    F.birds.length = 0;
    setCount(F, set.birds, rng);
    F.seed = null;
    say("a new flock, dotted about by chance", now);
  }
}

function tick() {
  if (!screen || view.paused || view.held) return;
  const now = Date.now();
  // Never count more than a tenth of a second for one tick, so a slow
  // moment does not become a jump.
  step(F, Math.min(100, Math.max(0, now - view.lastTick)) / 1000, rng);
  view.lastTick = now;
  draw(now);
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  screen.line(0, "FLOCK", "flying the same way " + Math.round(Math.max(0, Math.min(1, F.inStep)) * 100) + "%");

  // The settings: the chosen one in brackets, the others dim.
  SETTINGS.forEach((s, i) => {
    const value = s.key === "birds" ? F.birds.length : set[s.key];
    const on = i === view.chosen;
    screen.button("pick:" + s.key, s.col, ROW_SETTINGS, (on ? "[" : " ") + s.key + " " + value + (on ? "]" : " "), !on);
  });

  // The box: seed first, then the birds, then the hawk on top.
  if (F.seed) {
    const at = cellOf(F.seed.x, F.seed.y);
    const grains = Math.max(1, Math.ceil((F.seed.left / SEED_SECONDS) * GRAINS.length));
    for (let i = 0; i < grains; i++) {
      const col = at.col + GRAINS[i][0], row = at.row + GRAINS[i][1];
      if (col >= 0 && col < WIDE && row >= 0 && row < HIGH) screen.put(col, BOX_TOP + row, ".", SEED);
    }
  }
  F.birds.forEach((b) => {
    const at = cellOf(b.x, b.y);
    screen.put(at.col, BOX_TOP + at.row, glyph(b.vx, b.vy), b.scared ? SCARED : false);
  });
  if (F.hawk) {
    const at = cellOf(F.hawk.x, F.hawk.y);
    screen.put(at.col, BOX_TOP + at.row, "W", HAWK);
  }
  screen.area("box", 0, BOX_TOP, WIDE, HIGH);

  const says = view.paused ? "waiting for you to come back to the desktop"
    : now < view.saysUntil ? view.says
    : view.held ? "stopped. Space sets them flying again"
    : "the pointer is a hawk. click to scatter seed";
  screen.put(0, ROW_SAYS, says, true);

  screen.button("hold", 0, ROW_BUTTONS, view.held ? "[go]" : "[stop]");
  screen.button("less", 8, ROW_BUTTONS, "less");
  screen.button("more", 14, ROW_BUTTONS, "more");
  screen.button("seed", 20, ROW_BUTTONS, "seed");
  screen.button("shuffle", 26, ROW_BUTTONS, "shuffle");
  screen.flush();
}

// Which key does what. Up and down choose a setting; left and right change it.
const KEYS = { up: "up", down: "down", left: "less", right: "more", space: "hold", enter: "seed", r: "shuffle" };
const REPEATS = { up: true, down: true, left: true, right: true };     // these may be held down

// Where the mouse is, as a place in the box.
function placeOf(col, row, e, rect) {
  if (e && rect && rect.width && rect.height) {
    return { x: ((e.clientX - rect.left) / rect.width) * WIDE, y: (((e.clientY - rect.top) / rect.height) * ROWS - BOX_TOP) * ASPECT };
  }
  return { x: col + 0.5, y: (row - BOX_TOP + 0.5) * ASPECT };
}

export const flock = {
  id: "flock",
  title: "Flock",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    rng = fresh();
    view = freshView(now);
    set = tidy(load(SAVE, null));
    // The birds are not saved: every visit starts with a new flock.
    F = newFlock(set.birds, rng);
    F.apart = set.apart; F.align = set.align; F.together = set.together;
    step(F, 0, rng);                     // no time passes: this only works out "flying the same way"
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name, e, rect) => {
      const at = Date.now();
      if (name === "box") {
        if (!view.paused) {
          const place = placeOf(col, row, e, rect);
          dropSeed(F, place.x, place.y);
          // The hawk goes away while the pointer stays by the seed.
          F.hawk = null;
          view.calm = { col, row };
          say("seed! the birds near it come down to feed", at);
        }
      } else if (name) act(name, at);
      draw(at);
    });
    screen.onMove((col, row, e, rect) => {
      if (!F || view.paused) return;
      const before = F.hawk;
      if (col === null || row < BOX_TOP || row >= BOX_TOP + HIGH) {
        F.hawk = null;
        view.calm = null;
      } else if (view.calm && Math.abs(col - view.calm.col) <= 2 && Math.abs(row - view.calm.row) <= 1) {
        F.hawk = null;
      } else {
        view.calm = null;
        F.hawk = placeOf(col, row, e, rect);
      }
      // While the birds are stopped nothing else redraws, so do it here.
      if (view.held && (before || F.hawk)) draw(Date.now());
    });
    setTimer();
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (set && view) keep();
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop: the birds hang where they are.
  pause() {
    if (!screen || view.paused) return;
    view.paused = true;
    view.down = {};
    F.hawk = null;                       // the pointer has gone elsewhere
    view.calm = null;
    setTimer();
    keep();
    draw(Date.now());
  },

  // You are back: they fly on from where they were.
  resume() {
    if (!screen || !view.paused) return;
    view.paused = false;
    setTimer();
    draw(Date.now());
  },

  // Up and down choose one of the four settings, and left and right turn
  // it down and up. Space stops the birds and sets them going. Enter
  // scatters seed somewhere, and R makes a new flock. Space, Enter and R
  // count once however long they are held.
  key(name) {
    if (!screen || view.paused || !KEYS[name]) return;
    if (view.down[name] && !REPEATS[name]) return;
    view.down[name] = true;
    const now = Date.now();
    act(KEYS[name], now);
    draw(now);
  },

  keyUp(name) {
    if (view) delete view.down[name];
  },

  // Used by the checks to look inside.
  peek: () => ({ F, set, view, screen, tick, timer }),
};
