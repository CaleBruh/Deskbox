// Once he is out of the cage he goes after the mouse pointer.
//
// He pulls out a weapon, a different one each time. With the net or the
// little cage he shuts the pointer in: it really cannot move for 5 seconds.
// With the others he hits it, and on the third hit he throws it into the
// bottom left corner of the screen. Then he gloats, puts the weapon away,
// wanders for a while and starts again.
//
// This file only decides what happens and draws it. Holding and throwing
// the real pointer is done by the keeper, through decor/realmouse.js. (At
// first it was all for show, with hearts and a gravestone. The user asked
// on 13 Dec 2026 for the real thing, and for no health bar.)
//
// This file decides what he does and keeps track of what is in the air.
// The walking, climbing and leaping are done by decor/stickman.js.
import { rules as man } from "./stickman.js";
import { figure } from "./figure.js";

// kind: "melee" he leaps at the pointer, "shot" he shoots at it, "lob" he
// throws something that lands on it. traps: what it shuts the pointer in.
export const WEAPONS = {
  sword: { kind: "melee", word: "en garde" },
  hammer: { kind: "melee", word: "smash!" },
  bow: { kind: "shot", fire: "arrow", pose: "aim", word: "hold still" },
  bomb: { kind: "lob", fire: "bomb", word: "catch!" },
  net: { kind: "lob", fire: "net", traps: "net", word: "got a net" },
  trap: { kind: "melee", traps: "cage", word: "your turn" },
  // Added for the crew in the house (13 Dec 2026).
  boomerang: { kind: "shot", fire: "boomerang", pose: "throw", word: "heads up" },
  slingshot: { kind: "shot", fire: "pellet", pose: "aim", word: "ping!" },
  balloon: { kind: "lob", fire: "balloon", word: "splash!" },
  lasso: { kind: "lob", fire: "lasso", traps: "lasso", word: "yee-ha" },
  // Added for the crew of four (14 Dec 2026).
  // Bare hands: a leap that grabs the pointer and drags it off (see "drag").
  fists: { kind: "melee", drags: true, word: "come here" },
  // A big cage thrown from a distance, where the little one is carried up.
  bigcage: { kind: "lob", fire: "bigcage", traps: "cage", word: "in you go" },
  // Quick straight shots, one after another.
  blaster: { kind: "shot", fire: "bolt", pose: "aim", cool: 0.8, word: "pew pew" },
  // One slow rocket that goes off with a big bang.
  bazooka: { kind: "lob", fire: "rocket", pose: "aim", arc: 10, cool: 2.4, word: "fire!" },
};
// The six the lone stickman used; he picks from these unless told otherwise.
const NAMES = ["sword", "hammer", "bow", "bomb", "net", "trap"];
const ALL = Object.keys(WEAPONS);
// How far a thrown thing may land from the pointer and still count.
const LANDS = { bomb: 44, balloon: 40, net: 34, lasso: 30, bigcage: 38, rocket: 48 };
// What a thrown thing shuts the pointer in, if it lands on it.
const SHUTS = { net: "net", lasso: "lasso", bigcage: "cage" };
const BOOMERANG_S = 1.2;         // seconds a boomerang is out and back
const RANGE = { melee: 240, shot: 520, lob: 420 };
const RUN = 3.2;                 // how many times faster than a stroll he chases
const COOL_S = 1.7;              // seconds between attacks
const SEEN_MS = 4000;            // the pointer is "lost" if it has not moved over the desktop for this long
const HITS = 3;                  // on this many hits the pointer is thrown
const TRAP_MS = 5000;            // how long a net or cage holds the pointer
const ARROW_SPEED = 620, LOB_S = 0.85;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// How close point p comes to the straight line from a to b.
function nearLine(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const k = len2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0;
  return Math.hypot(p.x - a.x - dx * k, p.y - a.y - dy * k);
}

function newHunt(now, wait) {
  return { phase: "rest", weapon: null, last: null, until: now + (wait || 0), cool: 0, planAt: 0, shots: [], fx: [], hits: 0, trapped: null, lostSaid: false, gloat: "" };
}

const busy = (st) => st.ledge === undefined || (!!st.step && st.step.type !== "walk" && !(st.step.type === "idle" && !st.step.lock));

// A hit on the pointer.
function strike(H, M, now, rng, ev, traps) {
  let won = false;                 // (a star used to flash here; the user did not like it)
  if (traps) { H.trapped = { kind: traps, until: now + TRAP_MS, x: M.x, y: M.y }; ev.push("trap"); won = true; }
  else {
    // Hits are counted for the whole team when he is one of a crew.
    const tally = H.team || H;
    tally.hits++;
    ev.push("hit");
    if (tally.hits >= HITS) { tally.hits = 0; ev.push("throw"); won = true; }
  }
  if (won) { H.phase = "rest"; H.weapon = null; H.until = now + 10000 + rng.next() * 8000; H.gloat = traps ? "gotcha!" : "stay out!"; }
}

// Head for the pointer: along this ledge if it is over it, or else the
// first leg of the way to the ledge underneath it.
function approach(st, world, M) {
  const here = man.ledgeOf(world, st.ledge);
  if (!here) return;
  const along = [{ type: "walk", x: clamp(M.x, here.x0 + 4, here.x1 - 4), fast: RUN }];
  const target = man.surfaceBelow(world, M.x, M.y - 1);
  const path = target.id === st.ledge ? [] : man.route(world, st.ledge, target.id);
  st.step = null;
  st.queue = path && path.length ? man.travel(path[0], RUN) : along;
}

// M: the pointer { x, y, seenAt }. Gives a list of what happened: "hit",
// "throw" (the third hit), "trap", and "free" when a trap lets go.
function step(H, st, world, M, now, dt, rng) {
  const ev = [], known = now - M.seenAt < SEEN_MS;
  // Things in the air.
  H.shots = H.shots.filter((s) => {
    s.t += dt;
    if (s.kind === "boomerang") {
      // Out along a line and back again.
      const from = { x: s.x, y: s.y }, k = Math.sin(Math.PI * Math.min(1, s.t / BOOMERANG_S));
      s.x = s.x0 + s.ux * s.reach * k; s.y = s.y0 + s.uy * s.reach * k;
      if (known && nearLine(M, from, s) < 14) { strike(H, M, now, rng, ev, null); return false; }
      return s.t < BOOMERANG_S;
    }
    if (s.kind === "arrow" || s.kind === "pellet" || s.kind === "bolt") {
      const from = { x: s.x, y: s.y };
      s.vy += 60 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      // An arrow is fast: check the whole stretch it flew this time, or it
      // could pass clean through the pointer between two pictures.
      if (known && nearLine(M, from, s) < 14) { strike(H, M, now, rng, ev, null); return false; }
      return s.t < 1.4;
    }
    const p = Math.min(1, s.t / LOB_S);
    s.x = s.x0 + (s.tx - s.x0) * p;
    s.y = s.y0 + (s.ty - s.y0) * p - 4 * (s.arc === undefined ? 60 : s.arc) * p * (1 - p);
    if (p < 1) return true;
    if (s.kind === "bomb" || s.kind === "rocket") H.fx.push({ kind: "boom", x: s.tx, y: s.ty, until: now + 450 });
    if (s.kind === "balloon") H.fx.push({ kind: "splash", x: s.tx, y: s.ty, until: now + 450 });
    if (known && dist({ x: s.tx, y: s.ty }, M) < (LANDS[s.kind] || 34)) strike(H, M, now, rng, ev, SHUTS[s.kind] || null);
    return false;
  });
  H.fx = H.fx.filter((f) => now < f.until);
  if (H.trapped && now > H.trapped.until) {
    H.trapped = null;
    ev.push("free");
  }
  // Picked up: he drops whatever he was holding.
  if (st.held) {
    if (H.weapon || H.phase !== "rest") { H.weapon = null; H.phase = "rest"; H.until = now + 5000; H.gloat = ""; }
    return ev;
  }
  if (H.phase === "rest") {
    if (busy(st)) return ev;
    if (H.gloat) { st.queue = []; man.begin(st, { type: "idle", pose: "cheer", for: 3, lock: true, say: H.gloat }); H.gloat = ""; return ev; }
    if (now >= H.until && !H.trapped) {
      // One of his own weapons (a crew member has three), not the last one.
      const own = H.choices && H.choices.length ? H.choices : NAMES, fresh = own.filter((name) => name !== H.last);
      H.weapon = rng.pick(fresh.length ? fresh : own);
      H.last = H.weapon;
      H.phase = "arm";
      st.queue = [];
      man.begin(st, { type: "idle", pose: "draw", for: 0.9, lock: true, say: WEAPONS[H.weapon].word });
    }
    return ev;
  }
  const s = st.step;
  if (H.phase === "arm") {
    if (!s || s.pose !== "draw") H.phase = "hunt";
    return ev;
  }
  // Hunting.
  if (!known) {
    if (!H.lostSaid && !busy(st)) { st.say = "?"; st.sayFor = 1.5; H.lostSaid = true; }
    return ev;                       // he wanders, weapon in hand, until the pointer shows itself
  }
  H.lostSaid = false;
  H.cool -= dt;
  const W = WEAPONS[H.weapon], face = st.facing < 0 ? -1 : 1;
  // The end of a leap: did it land?
  if (s && s.type === "hang" && !s.used) {
    s.used = true;
    if (dist({ x: st.x + face * 16, y: st.y - 38 }, M) < 30) {
      strike(H, M, now, rng, ev, W.traps || null);
      if (W.drags) ev.push("drag");       // bare hands: the pointer is dragged off
    }
    else { st.say = "missed"; st.sayFor = 1; }
  }
  // Letting go of an arrow, a bomb or a net.
  if (s && s.fire && !s.fired && st.t >= s.for * 0.75) {
    s.fired = true;
    const from = { x: st.x + face * 10, y: st.y - 36 }, d = dist(from, M) || 1, ux = (M.x - from.x) / d, uy = (M.y - from.y) / d;
    if (s.fire === "boomerang") H.shots.push({ kind: "boomerang", x: from.x, y: from.y, x0: from.x, y0: from.y, ux, uy, reach: Math.max(120, d * 1.15), t: 0 });
    else if (s.fire === "arrow" || s.fire === "pellet" || s.fire === "bolt") {
      const speed = s.fire === "pellet" ? 760 : s.fire === "bolt" ? 900 : ARROW_SPEED;
      H.shots.push({ kind: s.fire, x: from.x, y: from.y, vx: ux * speed, vy: uy * speed, t: 0 });
    } else H.shots.push({ kind: s.fire, x: st.x, y: st.y - 46, x0: st.x, y0: st.y - 46, tx: M.x, ty: M.y, t: 0, arc: W.arc });
  }
  if (busy(st)) return ev;
  st.facing = M.x >= st.x ? 1 : -1;
  if (H.cool <= 0 && dist({ x: st.x, y: st.y - 32 }, M) < RANGE[W.kind]) {
    H.cool = W.cool || COOL_S;
    st.queue = [];
    if (W.kind === "melee") {
      const d = dist({ x: st.x, y: st.y - 32 }, M);
      man.begin(st, { type: "leap", toX: clamp(M.x - st.facing * 12, 12, world.width - 12), toY: Math.min(world.floor, M.y + 34), dur: clamp(0.3 + d / 500, 0.35, 0.8), height: 18, hang: 0.28 });
    } else if (W.kind === "shot") man.begin(st, { type: "idle", pose: W.pose || "aim", for: 0.6, lock: true, fire: W.fire || "arrow" });
    else man.begin(st, { type: "idle", pose: W.pose || "throw", for: 0.5, lock: true, fire: W.fire || H.weapon });
    return ev;
  }
  if (now >= H.planAt) { H.planAt = now + 700; approach(st, world, M); }
  return ev;
}

// Everything that is not him: what is in the air, the bomb going off, and
// the net or cage round the pointer. Positions are places on the screen.
// The things themselves are drawn by decor/figure.js, in his style.
function svg(H, M, now) {
  const n = figure.n;
  let s = "";
  H.shots.forEach((q) => {
    if (q.kind === "arrow") {
      const d = Math.hypot(q.vx, q.vy) || 1;
      s += figure.arrowSvg(q.x, q.y, q.vx / d, q.vy / d, 18);
    } else if (q.kind === "pellet") s += figure.pelletSvg(q.x, q.y);
    else if (q.kind === "bolt") { const d = Math.hypot(q.vx, q.vy) || 1; s += figure.boltSvg(q.x, q.y, q.vx / d, q.vy / d); }
    else if (q.kind === "rocket") { const d = Math.hypot(q.tx - q.x0, q.ty - q.y0) || 1; s += figure.rocketSvg(q.x, q.y, (q.tx - q.x0) / d, (q.ty - q.y0) / d); }
    else if (q.kind === "bigcage") s += figure.cageSvg(q.x, q.y, 22, 22);
    else if (q.kind === "boomerang") s += figure.boomerangSvg(q.x, q.y, q.t * 14);
    else if (q.kind === "bomb") s += figure.bombSvg(q.x, q.y);
    else if (q.kind === "balloon") s += figure.balloonSvg(q.x, q.y);
    else if (q.kind === "lasso") s += figure.lassoSvg(q.x, q.y, 6 + 9 * Math.min(1, q.t / LOB_S));
    else s += figure.netSvg(q.x, q.y, 8 + 11 * Math.min(1, q.t / LOB_S));
  });
  H.fx.forEach((f) => {
    // A bomb going off: a ball of fire that swells and fades.
    const left = Math.max(0, f.until - now), r = 44 * (1 - left / 450);
    if (f.kind === "splash") s += figure.splashSvg(f.x, f.y, 1 - left / 450);
    else s += `<circle cx="${n(f.x)}" cy="${n(f.y)}" r="${n(r)}" fill="rgba(255,150,40,${n(left / 600)})" stroke="#f2c94c" stroke-width="3"/>`;
  });
  if (H.trapped) {
    // Drawn where the pointer was caught: it cannot move from there.
    const x = H.trapped.x + 4, y = H.trapped.y + 7;
    s += H.trapped.kind === "net" ? figure.netSvg(x, y, 20) : H.trapped.kind === "lasso" ? figure.lassoSvg(x, y, 17) : figure.cageSvg(x, y, 34, 36);
  }
  return s;
}

// The same things as text, which is how they are shown now: a list of
// { x, y, lines, colour }, each with its middle at (x, y) on the screen.
function arrowLines(vx, vy) {
  const way = ((Math.round(Math.atan2(vy, vx) / (Math.PI / 4)) % 8) + 8) % 8;   // 0 right, 2 down, 4 left, 6 up
  return [["-->"], ["\\ ", " \\"], ["|", "v"], [" /", "/ "], ["<--"], ["\\ ", " \\"], ["^", "|"], [" /", "/ "]][way];
}
function things(H, M, now) {
  const out = [];
  H.shots.forEach((q) => {
    if (q.kind === "arrow") out.push({ x: q.x, y: q.y, lines: arrowLines(q.vx, q.vy), colour: "#e8d5a8" });
    else if (q.kind === "bomb") out.push({ x: q.x, y: q.y, lines: ["@'"], colour: "#e8eef5" });
    else out.push({ x: q.x, y: q.y, lines: ["(%)"], colour: "#d8e0e8" });
  });
  H.fx.forEach((f) => out.push({ x: f.x, y: f.y, lines: ["BOOM"], colour: "#ff9d2e" }));
  if (H.trapped) {
    // Drawn where the pointer was caught: it cannot move from there.
    const net = H.trapped.kind === "net";
    out.push({ x: H.trapped.x + 4, y: H.trapped.y + 7, lines: net ? [" .-. ", "(%%%)", " '-' "] : ["+---+", "|||||", "+---+"], colour: net ? "#d8e0e8" : "#c9d3dd" });
  }
  return out;
}

export const hunt = { arrowLines, things, nearLine, WEAPONS, NAMES, ALL, LANDS, RANGE, RUN, SEEN_MS, HITS, TRAP_MS, newHunt, busy, approach, step, svg };
