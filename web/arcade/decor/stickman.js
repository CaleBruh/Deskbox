// The stickman: what he looks like, and how he gets about once he is out
// of his cage.
//
// He is three characters wide and four rows tall. Out of the cage he can
// stand and walk on the top edge of any widget, climb up and down their
// sides, hop across a small gap to the next one, and fall if there is
// nothing under him. This file decides where he goes; decor/keeper.js puts
// him on the page.
//
// Everything here is plain sums with no drawing, so it can be tested.

// --------------------------------------------------------------- pictures
// Each picture is four rows of three characters: head, arms, body, legs.
// (He was three rows tall at first; the user asked for four on 13 Dec 2026.)
export const SPRITES = {
  stand: [" o ", "/|\\", " | ", "/ \\"],
  walk: [[" o ", "/|\\", " | ", "/ \\"], [" o ", "/|\\", " | ", " | "]],
  climb: [["\\o ", " |\\", " | ", "/ |"], [" o/", "/| ", " | ", "| \\"]],
  held: [["\\o/", " | ", " | ", "/ \\"], ["_o_", " | ", " | ", "| |"], ["\\o_", " | ", " | ", "/ /"]],
  fall: ["\\o/", " | ", " | ", "/ \\"],
  flat: ["    ", "    ", "    ", "o--<"],
  getup: ["   ", " o ", "/|\\", " /_"],
  crouch: ["   ", " o ", "/|\\", "] ["],
  sit: ["   ", " o ", "[|\\", " ]]"],
  wave: [[" o/", "/| ", " | ", "/ \\"], [" o_", "/| ", " | ", "/ \\"]],
  cheer: [["\\o/", " | ", " | ", "/ \\"], [" o ", "/|\\", " | ", "/ \\"]],
  reach: ["\\o/", " | ", " | ", "/ \\"],
  think: [" o ", "/|)", " | ", "/ \\"],
  shake: [["\\o/", " | ", " | ", "/ \\"], ["|o|", " | ", " | ", "/ \\"]],
  kick: [" o ", "/|\\", " | ", "/ -"],
  hop: [[" o ", "/|\\", " | ", "/  "], [" o ", "/|\\", " | ", " | "]],
  pick: [[" o ", "/|-", " | ", "/ \\"], [" o ", "/|~", " | ", "/ \\"]],
  file: [[" o ", "/|=", " | ", "/ \\"], [" o ", "/|-", " | ", "/ \\"]],
  dig: [["   ", " o ", "/|v", "/ \\"], ["   ", " o ", "/|,", "/ \\"]],
  sleep: ["    ", "    ", "    ", "o<-<"],
  leap: [" o/", "/| ", " |\\", "/  "],
  tumble: ["   ", " o ", "(|)", "| |"],
};

// ------------------------------------------------------------- the world
const WALK = 30;          // points a second along a ledge
const CLIMB = 24;         // points a second up or down a side
const GRAVITY = 900, MAX_FALL = 620;
const EDGE = 4;           // how far in from a corner he climbs
const UP_REACH = 30;      // he can reach a widget this far above his ledge
const HOP_GAP = 60, HOP_RISE = 70, HOP_S = 0.7, HOP_HEIGHT = 26;
const HARD_LANDING = 80;  // a fall longer than this leaves him flat for a bit

// The widgets become ledges: the top edge of each is somewhere to stand.
// rects: [{ id, x, y, w, h }] in screen points. floor: the lowest he can go.
function makeWorld(rects, floor, width) {
  return {
    ledges: rects.filter((r) => r && r.w > 0 && r.h > 0).map((r) => ({ id: r.id, x0: r.x, x1: r.x + r.w, y: r.y, bottom: r.y + r.h })),
    floor, width,
  };
}

// The ledge with this name. The name null means the floor.
function ledgeOf(world, id) {
  if (id === null) return { id: null, x0: 12, x1: world.width - 12, y: world.floor, bottom: world.floor };
  return world.ledges.find((l) => l.id === id) || null;
}

// What he would land on, falling from (x, y): the highest ledge under him,
// or the floor.
function surfaceBelow(world, x, y) {
  let best = null;
  world.ledges.forEach((l) => {
    if (x >= l.x0 - 1 && x <= l.x1 + 1 && l.y >= y && (!best || l.y < best.y)) best = l;
  });
  return best || ledgeOf(world, null);
}

// Where he can climb between two widgets when one sits just above the
// other: just inside each end of the part where they overlap. If the top
// one is no wider than the bottom one, that is up its sides; if it is
// wider, he climbs across its face.
function climbPlaces(upper, lower) {
  const gap = lower.y - upper.bottom;
  if (gap < -1 || gap > UP_REACH) return [];
  const from = Math.max(upper.x0, lower.x0) + EDGE, to = Math.min(upper.x1, lower.x1) - EDGE;
  return to < from ? [] : to - from < 1 ? [from] : [from, to];
}

// Everything he could do from a ledge, apart from just walking along it.
function options(world, ledge) {
  const out = [];
  if (ledge.id !== null) {
    // Down either side of the widget he is on.
    [ledge.x0 + EDGE, ledge.x1 - EDGE].forEach((x) => {
      const to = surfaceBelow(world, x, ledge.y + 1);
      out.push({ kind: "down", x, to: to.id, toY: to.y, bottom: ledge.bottom });
    });
  }
  world.ledges.forEach((r) => {
    if (r.id === ledge.id) return;
    // Up onto a widget that sits just above this ledge.
    climbPlaces(r, ledge).forEach((x) => out.push({ kind: "up", x, to: r.id, toY: r.y }));
    // Down onto a narrower widget just under the one he is on.
    if (ledge.id !== null) {
      climbPlaces(ledge, r).forEach((x) => {
        if (Math.abs(x - ledge.x0 - EDGE) > 1 && Math.abs(x - ledge.x1 + EDGE) > 1) out.push({ kind: "down", x, to: r.id, toY: r.y, bottom: ledge.bottom });
      });
    }
    // A hop across to a ledge beside this one, at about the same height.
    if (ledge.id !== null && Math.abs(r.y - ledge.y) <= HOP_RISE) {
      const right = r.x0 - ledge.x1, left = ledge.x0 - r.x1;
      if (right >= 0 && right <= HOP_GAP) out.push({ kind: "hop", x: ledge.x1 - EDGE, to: r.id, toX: r.x0 + 8, toY: r.y });
      if (left >= 0 && left <= HOP_GAP) out.push({ kind: "hop", x: ledge.x0 + EDGE, to: r.id, toX: r.x1 - 8, toY: r.y });
    }
  });
  return out;
}

// Every ledge he could get to from this one, sooner or later.
function reachable(world, from) {
  const seen = new Set([from]), queue = [from];
  while (queue.length) {
    const ledge = ledgeOf(world, queue.shift());
    if (!ledge) continue;
    options(world, ledge).forEach((o) => { if (!seen.has(o.to)) { seen.add(o.to); queue.push(o.to); } });
  }
  return seen;
}

// ---------------------------------------------------------------- his mind
// What he is doing is a list of steps. When the list runs out he thinks of
// something new.
// The shortest way from one ledge to another, as a list of the things to
// do (see options). Empty if he is there already; null if there is no way.
function route(world, from, to) {
  if (from === to) return [];
  const seen = new Set([from]), queue = [[from, []]];
  while (queue.length) {
    const [id, path] = queue.shift(), ledge = ledgeOf(world, id);
    if (!ledge) continue;
    for (const o of options(world, ledge)) {
      if (seen.has(o.to)) continue;
      const next = path.concat([o]);
      if (o.to === to) return next;
      seen.add(o.to);
      queue.push([o.to, next]);
    }
  }
  return null;
}

// The steps that carry out one of the options. fast: how many times quicker
// than a stroll (he runs when he is after something).
function travel(o, fast) {
  const walk = { type: "walk", x: o.x, fast };
  if (o.kind === "up") return [walk, { type: "climb", toY: o.toY, land: o.to, fast }];
  if (o.kind === "hop") return [walk, { type: "hop", toX: o.toX, toY: o.toY, land: o.to }];
  if (o.toY - o.bottom <= UP_REACH) return [walk, { type: "climb", toY: o.toY, land: o.to, fast }];
  return [walk, { type: "climb", toY: o.bottom, fast }, { type: "fall" }];
}

const IDLE_POSES = ["stand", "stand", "sit", "sit", "wave", "think", "cheer"];
const IDLE_WORDS = { wave: ["hi", "hello"], think: ["hmm"], cheer: ["ha!", "free!"], sit: ["", "", "la la"] };

function newState(x, y) {
  return { x, y, ledge: undefined, step: null, queue: [], t: 0, vy: 0, travelled: 0, fallFrom: y, cameFrom: undefined, held: false, say: "", sayFor: 0 };
}

function decide(world, st, rng) {
  const ledge = ledgeOf(world, st.ledge);
  if (!ledge) return [{ type: "fall" }];
  const span = ledge.x1 - ledge.x0;
  const stroll = { kind: "walk", x: span < 30 ? (ledge.x0 + ledge.x1) / 2 : ledge.x0 + 12 + rng.next() * (span - 24) };
  // He would rather not go straight back where he came from, and he is not
  // keen on a way down that ends in a drop.
  const drop = (o) => o.kind === "down" && o.toY - o.bottom > UP_REACH;
  const choices = [[stroll, 3]].concat(options(world, ledge).map((o) => [o, drop(o) ? 0.4 : o.to === st.cameFrom ? 0.6 : 2]));
  let pick = rng.next() * choices.reduce((sum, c) => sum + c[1], 0), chosen = stroll;
  for (const [option, weight] of choices) { pick -= weight; if (pick < 0) { chosen = option; break; } }
  const walk = { type: "walk", x: chosen.x };
  if (chosen.kind === "walk") {
    const pose = rng.pick(IDLE_POSES), words = IDLE_WORDS[pose];
    return [walk, { type: "idle", pose, for: 1.5 + rng.next() * 4.5, say: words ? rng.pick(words) : "" }];
  }
  st.cameFrom = ledge.id;
  if (chosen.kind === "up") return [walk, { type: "climb", toY: chosen.toY, land: chosen.to }];
  if (chosen.kind === "hop") return [walk, { type: "hop", toX: chosen.toX, toY: chosen.toY, land: chosen.to }];
  // Down: all the way if the next ledge is close under this widget, or to
  // the bottom of the widget and then a drop.
  if (chosen.toY - chosen.bottom <= UP_REACH) return [walk, { type: "climb", toY: chosen.toY, land: chosen.to }];
  return [walk, { type: "climb", toY: chosen.bottom }, { type: "fall" }];
}

function begin(st, step) {
  st.step = step;
  st.t = 0;
  st.travelled = 0;
  if (step.type === "fall") { st.vy = 0; st.fallFrom = st.y; st.ledge = undefined; }
  if (step.type === "hop" || step.type === "leap") { step.fromX = st.x; step.fromY = st.y; st.ledge = undefined; }
  if (step.type === "climb") st.ledge = undefined;
  if (step.say) { st.say = step.say; st.sayFor = 2.5; }
}

// Move him on by dt seconds.
function step(world, st, dt, rng) {
  st.t += dt;
  if (st.sayFor > 0) { st.sayFor -= dt; if (st.sayFor <= 0) st.say = ""; }
  if (st.held) return;
  // If what he was standing on has gone (a game opened, say), he falls.
  if (st.ledge !== undefined) {
    const l = ledgeOf(world, st.ledge);
    if (!l || Math.abs(l.y - st.y) > 1 || st.x < l.x0 - 2 || st.x > l.x1 + 2) { st.queue = []; begin(st, { type: "fall" }); }
  }
  if (!st.step) {
    if (!st.queue.length) st.queue = st.ledge === undefined ? [{ type: "fall" }] : decide(world, st, rng);
    begin(st, st.queue.shift());
  }
  const s = st.step;
  if (s.type === "walk") {
    const gap = s.x - st.x, move = Math.min(Math.abs(gap), WALK * (s.fast || 1) * dt);
    st.x += Math.sign(gap) * move;
    st.travelled += move;
    if (Math.abs(s.x - st.x) < 0.01) st.step = null;
  } else if (s.type === "idle") {
    if (st.t >= s.for) st.step = null;
  } else if (s.type === "climb") {
    const gap = s.toY - st.y, move = Math.min(Math.abs(gap), CLIMB * (s.fast || 1) * dt);
    st.y += Math.sign(gap) * move;
    st.travelled += move;
    if (s.toX !== undefined) st.x += Math.sign(s.toX - st.x) * Math.min(Math.abs(s.toX - st.x), WALK * dt);
    if (Math.abs(s.toY - st.y) < 0.01) {
      st.y = s.toY;
      if (s.toX !== undefined) st.x = s.toX;
      if (s.land !== undefined) st.ledge = s.land;
      st.step = null;
    }
  } else if (s.type === "hop") {
    const p = Math.min(1, st.t / HOP_S);
    st.x = s.fromX + (s.toX - s.fromX) * p;
    st.y = s.fromY + (s.toY - s.fromY) * p - 4 * HOP_HEIGHT * p * (1 - p);
    if (p >= 1) { st.x = s.toX; st.y = s.toY; st.ledge = s.land; st.step = null; }
  } else if (s.type === "fall") {
    // Thrown, it keeps going sideways for a while as it falls.
    if (s.vx) { st.x = Math.max(12, Math.min(((world && world.width) || 1710) - 12, st.x + s.vx * dt)); s.vx *= Math.exp(-1.2 * dt); }
    const under = surfaceBelow(world, st.x, st.y - 0.5);
    st.vy = Math.min(MAX_FALL, st.vy + GRAVITY * dt);
    st.y += st.vy * dt;
    if (st.y >= under.y) {
      const hard = under.y - st.fallFrom > HARD_LANDING;
      st.y = under.y;
      st.ledge = under.id;
      st.vy = 0;
      begin(st, { type: "land", hard, for: hard ? 2.4 : 0.5, say: hard ? "oof" : "" });
    }
  } else if (s.type === "leap") {
    // A jump through the air at something, then a moment hanging there.
    const p = Math.min(1, st.t / s.dur);
    st.x = s.fromX + (s.toX - s.fromX) * p;
    st.y = s.fromY + (s.toY - s.fromY) * p - 4 * (s.height || 0) * p * (1 - p);
    if (p >= 1) begin(st, { type: "hang", for: s.hang || 0.25 });
  } else if (s.type === "hang") {
    if (st.t >= s.for) begin(st, { type: "fall" });
  } else if (s.type === "land") {
    if (st.t >= s.for) st.step = null;
  } else st.step = null;
}

// Picked up by the mouse.
function grab(st) {
  st.held = true;
  st.step = null;
  st.queue = [];
  st.ledge = undefined;
  st.t = 0;
  st.say = "";
}

// Let go at (x, y): he falls from there.
function letGo(st, x, y) {
  st.held = false;
  st.x = x;
  st.y = y;
  st.queue = [];
  begin(st, { type: "fall" });
}

// Which picture to show. "clock" is the time in seconds.
function frameOf(st, clock) {
  const S = SPRITES;
  if (st.held) return S.held[Math.floor(st.t * 6) % 3];
  const s = st.step;
  if (!s) return S.stand;
  if (s.type === "walk") return S.walk[Math.floor(st.travelled / (s.fast ? 10 : 7)) % 2];
  if (s.type === "leap") return S.leap;
  if (s.type === "hang") return S.pick[0];                 // one arm out: the blow
  if (s.type === "climb") return S.climb[Math.floor(st.travelled / 9) % 2];
  if (s.type === "hop" || s.type === "fall") return S.fall;
  if (s.type === "land") return s.hard ? (st.t < s.for - 0.9 ? S.flat : S.getup) : S.crouch;
  if (s.type === "idle") {
    // Aiming, throwing and pulling out a weapon borrow pictures he already has.
    const pic = s.pose === "aim" ? S.pick[0] : s.pose === "throw" ? S.wave[0] : s.pose === "draw" ? S.wave[1] : S[s.pose] || S.stand;
    return Array.isArray(pic[0]) ? pic[Math.floor(clock * 3) % pic.length] : pic;
  }
  return S.stand;
}

export const rules = {
  WALK, CLIMB, EDGE, UP_REACH, HOP_GAP, HOP_RISE, HARD_LANDING,
  makeWorld, ledgeOf, surfaceBelow, climbPlaces, options, reachable, route, travel, newState, decide, begin, step, grab, letGo, frameOf,
};
