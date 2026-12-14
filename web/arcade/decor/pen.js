// The cage as a drawing, and the stickman's life inside it.
//
// The cage can be picked up with the mouse and shaken, turned by the knob
// on its roof, and unlocked by clicking its lock. Left alone and upright,
// he gets on with trying to escape (the routines and their timing are the
// ones in decor/cage.js, drawn here as poses). Shake or tip the cage and he
// is thrown about inside it like a ball in a box, until it is still again.
//
// The first half is sums with no drawing, so it can be tested. The second
// half puts it on the page.
import { cage, rules as cageRules, CAGE_ROWS } from "./cage.js";
import { SPRITES } from "./stickman.js";
import { figure } from "./figure.js";

// The cage is the text cage of decor/cage.js: 26 characters wide and 9
// rows tall. These are its measurements in points, from its middle. HOME is
// where that middle sits in the box the cage is drawn in.
const CELL_W = 6.6226, ROW_H = 13;                  // one character of 11px Menlo on 13px lines
const HW = 12 * CELL_W, TOP = -3.5 * ROW_H, BOT = 3.5 * ROW_H;    // the inside
const HOME = { x: 23 * CELL_W, y: 4.5 * ROW_H };
const OUTER = { x: -13 * CELL_W, y: -4.5 * ROW_H, w: 26 * CELL_W, h: 9 * ROW_H };   // walls and all
const BOX_W = 332;
const R = 11;                       // his size when he is being thrown about
const COL_W = CELL_W, MID_COL = 23; // decor/cage.js counts in text columns
const LOCK_Y = ROW_H;               // the lock is on the fifth row down
const G = 900;
const SPRING = 180, DAMP = 9;       // what pulls the cage back to its place
const SNAP = 0.26;                  // let go this close to upright (radians) and it rights itself
const ROUGH_TILT = 0.2, ROUGH_PUSH = 700, ROUGH_SPEED = 140;
const MOVE_X = 90, MOVE_UP = 70, MOVE_DOWN = 50;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const colToX = (col) => (col + 1.5 - MID_COL) * COL_W;
const xToCol = (x) => x / COL_W + MID_COL - 1.5;

// Which pose goes with each of the old text pictures.
const POSE_OF = new Map();
Object.keys(SPRITES).forEach((name) => {
  const pic = SPRITES[name];
  if (Array.isArray(pic[0])) pic.forEach((frame) => POSE_OF.set(frame, name));
  else POSE_OF.set(pic, name);
});

function newLife() {
  return {
    mode: "act",                    // "act": his routines. "loose": thrown about. "dizzy": getting over it.
    model: null, col: 20, sulk: false,
    body: { x: 0, y: BOT - R, vx: 0, vy: 0, spin: 0, rest: true, slide: false, wall: "floor", say: "", sayFor: 0 },
    pen: { ox: 0, oy: 0, px: 0, py: 0, vx: 0, vy: 0, ax: 0, ay: 0, ang: 0, grab: null, righting: false },
    calm: 0, dizzy: 0,
    door: false,                    // unlocked by the user
  };
}

// The cage itself: follows the mouse while held, springs back when let go.
function stepPen(pen, dt) {
  if (!(dt > 0)) return;
  const vx0 = pen.vx, vy0 = pen.vy;
  if (pen.grab === "move") {
    pen.vx = (pen.ox - pen.px) / dt;
    pen.vy = (pen.oy - pen.py) / dt;
  } else {
    pen.vx += (-SPRING * pen.ox - DAMP * pen.vx) * dt;
    pen.vy += (-SPRING * pen.oy - DAMP * pen.vy) * dt;
    pen.ox += pen.vx * dt;
    pen.oy += pen.vy * dt;
    if (Math.abs(pen.ox) < 0.3 && Math.abs(pen.oy) < 0.3 && Math.hypot(pen.vx, pen.vy) < 4) { pen.ox = 0; pen.oy = 0; pen.vx = 0; pen.vy = 0; }
  }
  pen.px = pen.ox;
  pen.py = pen.oy;
  pen.ax = clamp((pen.vx - vx0) / dt, -5000, 5000);
  pen.ay = clamp((pen.vy - vy0) / dt, -5000, 5000);
  if (pen.grab !== "turn" && pen.ang !== 0 && (pen.righting || Math.abs(pen.ang) < SNAP)) {
    pen.ang *= Math.max(0, 1 - 6 * dt);
    if (Math.abs(pen.ang) < 0.01) { pen.ang = 0; pen.righting = false; }
  }
}

const rough = (pen) => Math.abs(pen.ang) > ROUGH_TILT || Math.hypot(pen.ax, pen.ay) > ROUGH_PUSH || Math.hypot(pen.vx, pen.vy) > ROUGH_SPEED;
const steady = (pen) => Math.abs(pen.ang) < ROUGH_TILT && Math.abs(pen.ox) < 6 && Math.abs(pen.oy) < 6;

const OUCH = ["ow", "oof", "hey!", "whoa", "stop!"];

// Him, as a ball in a box. Everything is worked out as the cage sees it,
// so "down" swings round as the cage is turned, and a jerk of the cage
// throws him the other way.
function stepBody(b, pen, dt, doorOpen, rng) {
  const sn = Math.sin(pen.ang), cs = Math.cos(pen.ang);
  const wx = -pen.ax, wy = G - pen.ay;
  const gx = wx * cs + wy * sn, gy = -wx * sn + wy * cs;
  b.vx = clamp(b.vx + gx * dt, -900, 900);
  b.vy = clamp(b.vy + gy * dt, -900, 900);
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  let hit = 0;
  const touch = {};
  const wall = (name, over, into, bounce) => { if (over) { touch[name] = true; if (into > 0) { hit = Math.max(hit, into); bounce(); } } };
  wall("floor", b.y >= BOT - R, b.vy, () => { b.vy *= -0.3; b.vx *= 0.85; });
  wall("roof", b.y <= TOP + R, -b.vy, () => { b.vy *= -0.3; b.vx *= 0.85; });
  wall("left", b.x <= -HW + R, -b.vx, () => { b.vx *= -0.3; b.vy *= 0.85; });
  if (!doorOpen) wall("right", b.x >= HW - R, b.vx, () => { b.vx *= -0.3; b.vy *= 0.85; });
  b.y = clamp(b.y, TOP + R, BOT - R);
  b.x = doorOpen ? Math.max(-HW + R, b.x) : clamp(b.x, -HW + R, HW - R);
  // Which wall is he pressed against, if any?
  const press = { floor: touch.floor ? gy : 0, roof: touch.roof ? -gy : 0, left: touch.left ? -gx : 0, right: touch.right ? gx : 0 };
  const on = Object.keys(press).reduce((best, k) => (press[k] > press[best] ? k : best), "floor");
  b.rest = false;
  b.slide = false;
  b.wall = null;
  if (press[on] > 150) {
    const flat = on === "floor" || on === "roof";
    const away = flat ? Math.abs(b.vy) : Math.abs(b.vx), pull = flat ? gx : gy;
    if (away < 45) {
      b.wall = on;
      if (flat) b.vy = 0; else b.vx = 0;
      const along = flat ? b.vx : b.vy;
      if (Math.abs(pull) < 0.5 * press[on] && Math.abs(along) < 60) { if (flat) b.vx = 0; else b.vy = 0; b.rest = true; }
      else { const slow = Math.max(0, 1 - 2 * dt); if (flat) b.vx *= slow; else b.vy *= slow; b.slide = true; }
    }
  }
  if (b.wall) b.spin = 0;
  else b.spin += dt * (4 + Math.hypot(b.vx, b.vy) / 60) * (b.vx >= 0 ? 1 : -1);
  if (b.sayFor > 0) { b.sayFor -= dt; if (b.sayFor <= 0) b.say = ""; }
  if (hit > 220) { b.say = rng ? rng.pick(OUCH) : OUCH[0]; b.sayFor = 0.9; }
}

// What he is doing while the cage is left alone.
function actView(life, now) {
  const m = life.model, u = Math.max(0, (now - m.t0) / 1000);
  if (m.scene === "freed") {
    // The user opened the door: a moment of disbelief, then he is off.
    const wait = 0.7, walk = Math.abs(cageRules.OUT_COL - m.from) / (cageRules.PACE * 1.6);
    const still = { rise: 0, fx: [], rattle: false, lock: "@", doorOpen: true, facing: 1, over: false };
    if (u < wait) return { ...still, col: m.from, pose: "think", frame: SPRITES.think, t: u, say: "?", done: false };
    const p = Math.min(1, (u - wait) / walk);
    return { ...still, col: m.from + (cageRules.OUT_COL - m.from) * p, pose: "run", frame: SPRITES.walk[Math.floor(u * 8) % 2], t: u * 14, say: p < 0.5 ? "ha!" : "", done: p >= 1 };
  }
  const v = cageRules.cageView(m, now), name = POSE_OF.get(v.frame) || "stand";
  const walkingIn = u < Math.abs(m.at - m.from) / cageRules.PACE;
  return { ...v, pose: name, t: name === "walk" ? u * 9 : u, facing: walkingIn && m.at < m.from ? -1 : 1 };
}

function loosen(life) {
  const b = life.body;
  b.x = clamp(colToX(life.col), -HW + R, HW - R);
  b.y = BOT - R;
  b.vx = 0; b.vy = 0; b.spin = 0;
  life.mode = "loose";
  life.model = null;
  life.calm = 0;
}

// Move everything on by dt seconds. Gives null, or how he got out:
// { type: "walked" } through the door, or { type: "fell", x, y } out of it.
function advance(life, now, dt, rng, escapeNow) {
  const pen = life.pen;
  stepPen(pen, dt);
  const shaken = rough(pen);
  if (life.mode === "act") {
    if (!shaken) {
      if (life.door && (!life.model || life.model.scene !== "freed")) life.model = { scene: "freed", from: life.col, t0: now };
      if (!life.model) {
        life.model = life.sulk ? cageRules.caughtScene(life.col, now) : cageRules.nextScene({ at: life.col }, now, rng, false);
        life.sulk = false;
      }
      const v = actView(life, now);
      life.col = v.col;
      if (v.done) return { type: "walked" };
      if (v.over) life.model = cageRules.nextScene(life.model, now, rng, escapeNow);
      return null;
    }
    loosen(life);
  }
  if (life.mode === "dizzy") {
    if (!shaken) {
      life.dizzy -= dt;
      if (life.dizzy <= 0) { life.mode = "act"; life.model = null; }
      return null;
    }
    loosen(life);
  }
  const b = life.body;
  stepBody(b, pen, dt, life.door, rng);
  if (life.door && b.x > HW + 2) return { type: "fell", x: b.x, y: b.y };
  life.calm = !shaken && b.rest && b.wall === "floor" ? life.calm + dt : 0;
  if (life.calm > 0.8) {
    life.mode = "dizzy";
    life.dizzy = 1.3;
    life.col = clamp(xToCol(b.x), cageRules.IN_L, cageRules.IN_R);
  }
  return null;
}

// What to draw of him: { frame (his text picture), x, y, rot, pivot, say,
// doorOpen, ... }. grid: true when he stands upright in the cage and can be
// written straight into its text; then col, rise, fx, rattle and lock are
// as decor/cage.js wants them. (pose, t, facing and sayAt are for the drawn
// version, which is no longer shown.)
function lifeView(life, now) {
  const base = { rot: 0, pivot: 0, facing: 1, say: "", doorOpen: life.door, rattle: false, lockOpen: false, fx: [], o: {} };
  if (life.mode === "act" && life.model) {
    const v = actView(life, now), x = colToX(v.col), y = BOT - (v.rise || 0) * ROW_H;
    return { ...base, ...v, grid: true, pose: v.pose, t: v.t, x, y, facing: v.facing, say: v.say || "", sayAt: [x, y - 56], doorOpen: !!v.doorOpen || life.door, rattle: !!v.rattle, lockOpen: v.lock === "o", fx: v.fx || [] };
  }
  if (life.mode === "dizzy" || life.mode === "act") {
    const x = colToX(life.col);
    return { ...base, grid: true, col: life.col, rise: 0, frame: SPRITES.stand, lock: "@", pose: life.mode === "dizzy" ? "dizzy" : "stand", t: now / 1000, x, y: BOT, say: life.mode === "dizzy" ? "@_@" : "", sayAt: [x, BOT - 56] };
  }
  const b = life.body, sayAt = [b.x, b.y - 24];
  if (b.wall) {
    const at = { floor: [b.x, BOT, 0], roof: [b.x, TOP, 180], left: [-HW, b.y, 90], right: [HW, b.y, -90] }[b.wall];
    return { ...base, grid: false, col: xToCol(b.x), frame: b.slide ? SPRITES.sit : SPRITES.crouch, pose: b.slide ? "sit" : "crouch", t: 0, x: at[0], y: at[1], rot: at[2], facing: b.vx < 0 ? -1 : 1, say: b.say, sayAt };
  }
  return { ...base, grid: false, col: xToCol(b.x), frame: SPRITES.tumble, pose: "tumble", t: 0, x: b.x, y: b.y + 20, rot: (b.spin * 180) / Math.PI, pivot: 20, say: b.say, sayAt };
}

// The picture of the cage, with him in it (or, with no view, empty and
// open). Measured from the middle of the cage; the page turns and moves it.
function penSvg(view) {
  const open = !view || view.doorOpen, j = view && view.rattle ? 1.5 : 0, n = figure.n;
  const line = (x1, y1, x2, y2, colour, width) => `<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" fill="none"/>`;
  let s = "";
  if (view) {
    s += figure.svg(figure.pose(view.pose, view.t, view.o), view);
    (view.fx || []).forEach((f) => {
      const x = (f.col + 0.5 - MID_COL) * COL_W, y = BOT - (cageRules.FEET - f.row) * ROW_H - 5;
      if (f.text[0] === ".") s += `<path d="M${n(x - 2)} ${BOT}q${3 * f.text.length} ${-5 * f.text.length} ${6 * f.text.length} 0z" fill="#c8a46a"/>`;
      else s += `<path d="M${n(x - 4)} ${n(y)}h8M${n(x)} ${n(y - 4)}v8M${n(x - 3)} ${n(y - 3)}l6 6M${n(x + 3)} ${n(y - 3)}l-6 6" stroke="#ffd84d" stroke-width="1.2" stroke-linecap="round"/>`;
    });
  }
  // The bars go over him.
  [-48, -24, 0, 24, 48].forEach((x) => { s += line(x, TOP, x, BOT, "rgba(255,255,255,.42)", 2); });
  s += line(-HW - 1, TOP, -HW - 1, BOT, "#9aa7b4", 3.5);
  s += line(-HW - 4, TOP - 3, HW + 4, TOP - 3, "#9aa7b4", 5) + line(-HW - 4, BOT + 3, HW + 4, BOT + 3, "#9aa7b4", 5);
  // The knob on the roof, for turning the cage.
  s += line(0, TOP - 5, 0, TOP - 10, "#9aa7b4", 2.5) + `<circle cx="0" cy="${TOP - 15}" r="5.5" fill="none" stroke="#ffd84d" stroke-width="2.5"/>`;
  if (open) s += line(HW + 1, TOP, HW + 1 + 79, TOP + 29, "#c9d3dd", 3.5);     // the door, swung up out of the way
  else {
    s += line(HW + 1 + j, TOP, HW + 1 - j, BOT, "#c9d3dd", 3.5);
    s += `<circle cx="${HW + 1}" cy="${LOCK_Y}" r="5" fill="${view && view.lockOpen ? "#fff3b0" : "#ffd84d"}" stroke="#8a6d00" stroke-width="1"/><path d="M${HW + 1} ${LOCK_Y - 1}v3.5" stroke="#5c4800" stroke-width="1.6" stroke-linecap="round"/>`;
  }
  if (view && view.say) s += figure.words(view.say, clamp(view.sayAt[0], -HW + 16, HW - 10), Math.max(TOP + 9, view.sayAt[1]));
  return s;
}

export const penRules = {
  HW, TOP, BOT, HOME, OUTER, CELL_W, ROW_H, R, G, SNAP, MOVE_X, MOVE_UP, MOVE_DOWN, POSE_OF,
  colToX, xToCol, newLife, stepPen, stepBody, rough, steady, advance, actView, lifeView, penSvg,
};

// ---------------------------------------------------------------- the page
// The cage is written as text by decor/cage.js, inside a box that is moved
// and turned as one piece. While he is being thrown about he is a small
// piece of text of his own, so that he can be anywhere and any way up.
const BLANK = ["   ", "   ", "   ", "   "];
const TEXT = "position:absolute;margin:0;font:11px/13px Menlo,monospace;white-space:pre;pointer-events:none;";
let host = null, box = null, turner = null, manEl = null, statusEl = null, lastStatus = null, lastTurn = null, lastMan = null;

const hitArea = (left, top, width, height, cursor) => {
  const el = document.createElement("div");
  el.style.cssText = "position:absolute;left:" + left + "px;top:" + top + "px;width:" + width + "px;height:" + height + "px;cursor:" + cursor + ";";
  return el;
};

export const pen = {
  rules: penRules,
  // grab(kind, event) is called when the mouse is pressed on the cage
  // ("move"), on its knob ("turn") or on its lock ("lock").
  start(root, grab) {
    pen.stop();
    host = root;
    box = document.createElement("div");
    box.style.cssText = "position:relative;width:" + BOX_W + "px;height:" + CAGE_ROWS * ROW_H + "px;";
    turner = document.createElement("div");
    turner.style.cssText = "position:absolute;left:" + HOME.x + "px;top:" + HOME.y + "px;width:0;height:0;";
    const grid = document.createElement("div");
    grid.style.cssText = "position:absolute;left:" + -HOME.x + "px;top:" + -HOME.y + "px;width:" + BOX_W + "px;pointer-events:none;";
    cage.start(grid);
    manEl = document.createElement("pre");
    manEl.style.cssText = TEXT + "color:#62cbfb;display:none;";
    // The knob on the roof, for turning the cage.
    const knob = document.createElement("pre");
    knob.style.cssText = TEXT + "color:#ffd84d;left:" + -1.5 * CELL_W + "px;top:" + (OUTER.y - ROW_H) + "px;";
    knob.textContent = "(O)";
    const bodyEl = hitArea(OUTER.x, OUTER.y, OUTER.w, OUTER.h, "move");
    const knobEl = hitArea(-12, OUTER.y - ROW_H - 3, 24, 18, "grab");
    const lockEl = hitArea(HW - 5, LOCK_Y - 10, 18, 20, "pointer");
    const on = (el, kind) => el.addEventListener("mousedown", (e) => { if (grab) grab(kind, e); });
    on(bodyEl, "move"); on(knobEl, "turn"); on(lockEl, "lock");
    [grid, manEl, knob, bodyEl, knobEl, lockEl].forEach((el) => turner.appendChild(el));
    statusEl = document.createElement("pre");
    statusEl.style.cssText = "position:absolute;left:0;top:" + 9 * ROW_H + "px;margin:0;width:" + BOX_W + "px;font:11px/13px Menlo,monospace;color:rgba(255,255,255,.6);white-space:pre;";
    box.appendChild(turner);
    box.appendChild(statusEl);
    host.appendChild(box);
    lastStatus = lastTurn = lastMan = null;
    pen.parts = { bodyEl, knobEl, lockEl, knob };
  },

  // penState: where the cage is. view: what lifeView gave, or null for an
  // empty open cage. status: the two lines of words under it.
  draw(penState, view, status) {
    if (!box) return;
    const round = (v) => Math.round(v * 10) / 10;
    const turn = "translate(" + round(penState.ox) + "px," + round(penState.oy) + "px) rotate(" + Math.round(penState.ang * 1000) / 1000 + "rad)";
    if (turn !== lastTurn) { turner.style.transform = turn; lastTurn = turn; }
    let man = "";
    if (!view) cage.draw(null, "");
    else if (view.grid) cage.draw(view, "");
    else {
      // Thrown about: the cage is written without him, and he goes on top.
      cage.draw({ col: view.col, rise: 0, frame: BLANK, say: view.say, fx: [], rattle: false, lock: "@", doorOpen: view.doorOpen }, "");
      man = view.frame.join("\n") + "|" + round(view.x - 1.5 * CELL_W) + "|" + round(view.y - 4 * ROW_H) + "|" + Math.round(view.rot || 0) + "|" + (4 * ROW_H - (view.pivot || 0));
    }
    if (man !== lastMan) {
      lastMan = man;
      if (!man) manEl.style.display = "none";
      else {
        const part = man.split("|");
        manEl.textContent = view.frame.join("\n");
        manEl.style.left = part[part.length - 4] + "px";
        manEl.style.top = part[part.length - 3] + "px";
        manEl.style.transformOrigin = "50% " + part[part.length - 1] + "px";
        manEl.style.transform = "rotate(" + part[part.length - 2] + "deg)";
        manEl.style.display = "block";
      }
    }
    if (status !== lastStatus) { statusEl.textContent = status; lastStatus = status; }
  },

  shown: () => !!box,
  stop() {
    cage.stop();
    if (host && box) host.removeChild(box);
    host = box = turner = manEl = statusEl = null;
    pen.parts = null;
  },
  parts: null,
  peek: () => ({ box, turner, manEl, statusEl, lastStatus, lastTurn, lastMan, screen: cage.peek().screen }),
};
