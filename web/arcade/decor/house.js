// The house the crew lives in, and their life indoors.
//
// It hangs from the big clock above it, on two ropes from a nail, and sways
// a little (the user asked on 14 Dec 2026 for a hanging house). It took the
// place of the cage. On 13 Dec 2026 the user sent a picture
// of how it should look, and it was redrawn to that: a plain two-floor house
// in black line on white, with a staircase on the left, a double door
// upstairs and a single door downstairs. One wall is cut away so the rooms
// can be seen. A second flight of stairs goes up to a hatch in the flat
// roof, which is how the crew come home.
//
// Each of the crew potters about doing the things it likes best, upstairs
// or down, using the stairs to get between. Now and then a few of them do
// something together, and every few minutes they gather at the chalkboard
// to plan; then some of them walk out of the door to go after the mouse
// (decor/crew.js takes over from there).
//
// The first half is sums with no drawing, so it can be tested. The second
// half draws it and puts it on the page.
import { figure } from "./figure.js";
import { CREW, byId } from "./crewlist.js";
import { textCrew } from "./textcrew.js";

// Measurements, in points from the top left of the box the house is in.
export const HOUSE_ROWS = 13;                     // rows of text the house is as tall as
const BOX_W = 332, BOX_H = HOUSE_ROWS * 13;
const LEFT = 6, RIGHT = 326, ROOF = 8, GROUND = BOX_H - 5, UPPER = Math.round((ROOF + GROUND) / 2);
const floorY = (floor) => (floor ? UPPER : GROUND);
// The two flights of stairs, each from its bottom (x0, y0) to its top
// (x1, y1): one from the ground floor to the upper floor, and one from the
// upper floor to the hatch in the roof.
const RISE = GROUND - UPPER;
const STAIRS = {
  low: { x0: 44, y0: GROUND, x1: 44 + RISE, y1: UPPER },
  roof: { x0: 82 + (UPPER - ROOF), y0: UPPER, x1: 82, y1: ROOF },
};
const HATCH = STAIRS.roof.x1;
// Where things are: how far along, and on which floor (0 down, 1 up).
const SPOTS = {
  board: { x: 250, floor: 1 }, shelf: { x: 100, floor: 1 }, window: { x: 218, floor: 1 }, mirror: { x: 150, floor: 1 },
  table: { x: 181, floor: 0 }, bed: { x: 296, floor: 0 }, door: { x: 247, floor: 0 },
};
const NAIL = { x: BOX_W / 2, y: -15 };             // where it hangs from, just under the clock
const BED_H = 10;                                 // how far above the floor the bed is lain on
const WALK = 28, RUN = 85, GRAVITY = 900;
const ROOM_L = LEFT + 12, ROOM_R = RIGHT - 12;

// The things they do indoors. at: where (a spot, or anywhere). pose: how
// they are drawn while doing it. time: for how many seconds, least and most.
const ACTS = {
  stand: { pose: "stand", time: [2, 5] },
  sit: { pose: "sit", time: [4, 9] },
  wave: { pose: "wave", time: [2, 3], say: "hi" },
  wander: { pose: "stand", time: [1, 2] },
  // Skye
  door: { at: "door", pose: "pick", time: [4, 7], face: 1 },
  window: { at: "window", pose: "think", time: [4, 8] },
  pace: { pose: "think", time: [1.5, 3], say: "hmm" },
  // Tank
  pushups: { pose: "pushup", time: [5, 9] },
  nap: { at: "bed", pose: "sleep", time: [10, 18], say: "zz", onBed: true },
  lift: { at: "table", pose: "reach", time: [3, 6], prop: "weights" },
  // Pepper
  laps: { pose: "stand", time: [0.5, 1], run: true, laps: 3 },
  cartwheel: { pose: "fall", time: [1.6, 2.4], spin: true },
  boo: { pose: "cheer", time: [1.5, 2.5], say: "boo!", near: true },
  // Sage
  read: { at: "shelf", pose: "read", time: [8, 14], prop: "book" },
  chalk: { at: "board", pose: "file", time: [5, 9], face: -1, draws: true },
  chess: { at: "table", pose: "read", time: [8, 12], prop: "chess", face: 1 },
  // Plum
  pose: { pose: "cheer", time: [2, 4], say: "ta-da" },
  juggle: { pose: "cheer", time: [5, 8], prop: "balls" },
  fence: { at: "mirror", pose: "swing", time: [4, 7], prop: "sword", face: 1 },
  // Dot
  follow: { pose: "stand", time: [2, 4], near: true },
  stack: { pose: "dig", time: [5, 9], prop: "blocks" },
  doze: { pose: "sleep", time: [6, 12], say: "z" },
  // The crew of four (14 Dec 2026)
  flips: { pose: "tumble", time: [1.2, 1.8], flip: true },                 // a somersault on the spot
  hops: { pose: "cheer", time: [2, 3.5], hop: true },                      // jumping up and down
  sneak: { pose: "cheer", time: [1.5, 2.5], say: "boo!", near: true },     // creeping up on somebody
  cake: { at: "table", pose: "read", time: [6, 10], prop: "cake", face: 1, say: "yum" },
  jokes: { pose: "wave", time: [3, 5], say: "ha ha!", near: true },
  bedbounce: { at: "bed", pose: "cheer", time: [4, 7], bounce: true },     // bouncing on the bed
  // Everybody, when told to
  land: { pose: "crouch", time: [0.8, 0.8] },
  sulk: { pose: "sit", time: [4, 6], say: "hmph" },
  // When the user takes a hand (15 Dec 2026): the house is tipped, or
  // knocked on, or the pointer comes to visit.
  spill: { pose: "tumble", time: [1, 1] },         // sliding across a tipped floor (see tip)
  recover: { pose: "getup", time: [1.4, 1.4] },    // getting up afterwards
  jump: { pose: "cheer", time: [0.7, 0.7], hop: true },
  // More ways to play (15 Dec 2026, "add more interactions").
  giggle: { pose: "shake", time: [1.3, 1.3] },            // tickled
  five: { pose: "wave", time: [1, 1], hop: true },         // a high five
  duck: { pose: "crouch", time: [1.1, 1.1] },              // the pointer swooped in
  chase: { pose: "cheer", time: [0.7, 0.7], run: true },   // running after the pointer
  lulled: { pose: "sleep", time: [7, 7] },                 // rocked to sleep
  // A second batch (15 Dec 2026, "Add more interactions").
  woken: { pose: "think", time: [1.6, 1.6] },              // the pointer woke it
  dizzy: { pose: "dizzy", time: [2.6, 2.6] },              // the pointer went round and round it
};
const COMMON = ["stand", "sit", "wave", "wander", "nap", "window"];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// One of the crew, indoors: how far along it is, and on which floor.
function newMember(id, x, floor) {
  const f = floor ? 1 : 0;
  return { id, x, floor: f, y: floorY(f), vy: 0, stair: null, facing: 1, act: "stand", phase: "do", tx: x, tfloor: f, until: 0, t: 0, say: "", lapsLeft: 0, order: null };
}

// Everyone at home, three to a floor, spread along the rooms.
function newHome() {
  const home = { members: {}, plan: null, group: null, nextGroupAt: 0, doodle: 0, doorOpenUntil: 0 };
  CREW.forEach((c, i) => { const floor = i % 2; home.members[c.id] = newMember(c.id, ROOM_L + 40 + Math.floor(i / 2) * 105 + floor * 36, floor); });
  return home;
}

const inside = (home) => Object.keys(home.members);

// Choose the next thing for one of them to do: mostly what it likes best.
function choose(home, m, now, rng) {
  const likes = byId(m.id).likes, pool = likes.concat(likes, likes, COMMON);
  let id = rng.pick(pool);
  if (id === m.act) id = rng.pick(pool);
  begin(home, m, id, now, rng);
}

function begin(home, m, id, now, rng) {
  const act = ACTS[id];
  m.act = id;
  m.phase = "go";
  m.t = 0;
  m.say = "";
  m.lapsLeft = act.laps || 0;
  m.tfloor = m.floor;
  const others = inside(home).filter((o) => o !== m.id);
  if (act.at) { m.tx = SPOTS[act.at].x + (act.at === "bed" ? 0 : (rng.next() - 0.5) * 6); m.tfloor = SPOTS[act.at].floor; }
  else if (act.near && others.length) { const o = home.members[rng.pick(others)]; m.tx = clamp(o.x + (o.x > m.x ? -18 : 18), ROOM_L, ROOM_R); m.tfloor = o.floor; }
  else if (act.run) m.tx = m.x < (ROOM_L + ROOM_R) / 2 ? ROOM_R : ROOM_L;
  else if (id === "stand" || id === "sit" || id === "wave" || act.spin || act.flip || act.hop) m.tx = m.x;   // done on the spot
  else { m.tx = ROOM_L + rng.next() * (ROOM_R - ROOM_L); if (rng.next() < 0.3) m.tfloor = 1 - m.floor; }   // now and then, the other floor
  m.tx = clamp(m.tx, ROOM_L, ROOM_R);
  m.span = act.time[0] + rng.next() * (act.time[1] - act.time[0]);
}

function walk(m, x, speed, dt) {
  const gap = x - m.x, move = Math.min(Math.abs(gap), speed * dt);
  m.facing = gap > 0 ? 1 : -1;
  m.x += Math.sign(gap) * move;
  m.t += move;
  m.y = floorY(m.floor);
}

// Take one of them a step nearer to a place (x on a floor), by the stairs
// if it is on the other floor. Gives true once it is there.
function moveToward(m, floor, x, speed, dt) {
  if (m.stair) {
    const flight = STAIRS[m.stair.flight];
    m.stair.p = Math.min(1, m.stair.p + (speed * dt) / Math.hypot(flight.x1 - flight.x0, flight.y1 - flight.y0));
    const k = m.stair.dir > 0 ? m.stair.p : 1 - m.stair.p;
    m.x = flight.x0 + (flight.x1 - flight.x0) * k;
    m.y = flight.y0 + (flight.y1 - flight.y0) * k;
    m.facing = (flight.x1 - flight.x0) * m.stair.dir > 0 ? 1 : -1;
    m.t += speed * dt;
    if (m.stair.p >= 1) { m.floor = m.stair.to; m.y = floorY(m.floor); m.stair = null; }
    return false;
  }
  if (m.floor !== floor) {
    const end = m.floor === 0 ? STAIRS.low.x0 : STAIRS.low.x1;
    if (Math.abs(end - m.x) > 0.5) walk(m, end, speed, dt);
    else { m.x = end; m.stair = { flight: "low", dir: m.floor === 0 ? 1 : -1, p: 0, to: 1 - m.floor }; }
    return false;
  }
  if (Math.abs(x - m.x) > 0.5) { walk(m, x, speed, dt); return false; }
  m.x = x;
  return true;
}

// Move one of them on by dt seconds. Gives true when it has reached the
// place it was told to go (only matters for those with orders).
function stepMember(home, m, dt, now, rng) {
  const floor = floorY(m.floor);
  if (m.act === "spill") return false;              // the tipped floor has it: see tip
  if (!m.stair && m.y < floor && !(m.phase === "do" && ACTS[m.act].onBed)) {
    // Dropped in from above: fall to the floor.
    m.vy += GRAVITY * dt;
    m.y = Math.min(floor, m.y + m.vy * dt);
    if (m.y >= floor) { m.vy = 0; m.act = m.sulks ? "sulk" : "land"; m.sulks = false; m.phase = "do"; m.t = 0; m.span = ACTS[m.act].time[0]; m.until = now + m.span * 1000; m.say = ACTS[m.act].say || ""; }
    return false;
  }
  const act = ACTS[m.act], order = m.order;
  const speed = order ? order.speed || (order.run ? RUN : WALK * 1.4) : act.run ? RUN : WALK;
  if (order || m.phase === "go" || m.stair) {
    const there = moveToward(m, order ? (order.floor === undefined ? m.floor : order.floor) : m.tfloor, order ? order.x : m.tx, speed, dt);
    if (!there) return false;
    if (order) { if (order.face) m.facing = order.face; m.t += dt; return true; }
    if (m.phase !== "go") return false;
    if (m.lapsLeft > 0) { m.lapsLeft--; m.tx = m.x < (ROOM_L + ROOM_R) / 2 ? ROOM_R : ROOM_L; return false; }
    m.phase = "do";
    m.t = 0;
    m.until = now + m.span * 1000;
    m.say = act.say || "";
    if (act.face) m.facing = act.face;
    if (act.onBed) m.y = floorY(m.floor) - BED_H;
    if (act.draws) home.doodle = Math.min(4, home.doodle + 1);
    return false;
  }
  m.t += dt;
  // (Kept well inside the walls: a cartwheel is wider than standing still.)
  if (act.spin) { m.x = clamp(m.x + m.facing * 42 * dt, ROOM_L + 18, ROOM_R - 18); if (m.x <= ROOM_L + 18 || m.x >= ROOM_R - 18) m.facing = -m.facing; }
  if (now >= m.until) { m.y = floorY(m.floor); choose(home, m, now, rng); }
  return false;
}

// ------------------------------------------------- things they do together
// Now and then a few of them do something together. (The user asked on 13
// Dec 2026 for them to "interact with each other and play card games and
// stuff". These are this crew's own games, made up for this house.)
//
// need: how few and how many can take part. time: for how many seconds.
// spots(k, n, ms, rng): where the k-th of n stands to begin, and which way
// it faces. run(g, ms, u, dt, now, rng): what they do, u seconds in; it
// sets each one's order (pose, prop, where to go) and what it says.
const TABLE_X = 181;
const CARD_WORDS = ["snap!", "hmm", "ha!", "pass", "your go", "ooh"];
const CHAT_WORDS = ["so then", "no way", "ha ha", "really?", "and then", "hmm"];
const STORY_WORDS = ["once upon", "and then", "suddenly", "but no", "at last"];
const HANDS = ["rock", "paper", "scissors"];
const ending = (g, u, seconds) => u > g.dur - seconds;
// Where the balloon is in the keep-it-up game, u seconds in.
function balloonAt(ms, u, floorAt) {
  const mid = (ms[0].x + ms[ms.length - 1].x) / 2, half = Math.abs(ms[ms.length - 1].x - ms[0].x) / 2 + 8, bob = Math.abs(Math.sin(u * 1.8));
  return { x: mid + Math.sin(u * 0.9) * half, y: floorAt - 54 - bob * 16, low: bob < 0.4 };
}
const GROUPS = {
  // Cards at the table: they sit round it with a hand each and take turns.
  cards: {
    need: [2, 4], floor: 0, time: [14, 22],
    spots: (k) => [{ x: TABLE_X - 21, face: 1 }, { x: TABLE_X + 21, face: -1 }, { x: TABLE_X - 36, face: 1 }, { x: TABLE_X + 36, face: -1 }][k],
    run(g, ms, u, dt, now, rng) {
      if (g.data.winner === undefined) g.data.winner = rng.int(ms.length);
      const turn = Math.floor(u / 2.2), over = ending(g, u, 2.6);
      ms.forEach((m, k) => {
        if (over) { m.order.pose = k === g.data.winner ? "cheer" : "sit"; m.order.prop = null; m.say = k === g.data.winner ? "I win!" : k === (g.data.winner + 1) % ms.length ? "aww" : ""; }
        else { m.order.pose = "read"; m.order.prop = "cards"; m.say = turn % ms.length === k && u % 2.2 < 1.2 ? CARD_WORDS[(turn * 5 + k) % CARD_WORDS.length] : ""; }
      });
    },
  },
  // Arm wrestling across the table.
  armwrestle: {
    need: [2, 2], floor: 0, time: [6, 9],
    spots: (k) => [{ x: TABLE_X - 17, face: 1 }, { x: TABLE_X + 17, face: -1 }][k],
    run(g, ms, u, dt, now, rng) {
      if (g.data.winner === undefined) g.data.winner = rng.int(2);
      const over = ending(g, u, 1.8);
      ms.forEach((m, k) => {
        if (over) { m.order.pose = k === g.data.winner ? "cheer" : "dizzy"; m.say = k === g.data.winner ? "yes!" : ""; }
        else { m.order.pose = "shake"; m.say = Math.floor(u / 1.5) % 2 === k ? "grr" : ""; }
      });
    },
  },
  // Tag: one chases the other up and down the room. A touch, and they swap.
  tag: {
    need: [2, 2], time: [10, 14],
    spots: (k, n, ms) => ({ x: ms[k].x, face: ms[k].facing }),
    run(g, ms, u, dt, now) {
      if (g.data.it === undefined) { g.data.it = 0; g.data.restUntil = 0; }
      const it = ms[g.data.it], other = ms[1 - g.data.it], resting = now < g.data.restUntil;
      if (!resting && Math.abs(it.x - other.x) < 9) { g.data.it = 1 - g.data.it; g.data.restUntil = now + 900; it.say = "tag!"; other.say = ""; return; }
      const away = other.x >= it.x ? ROOM_R : ROOM_L;
      // If the one running is cornered, it doubles back past the chaser.
      other.order.x = Math.abs(other.x - away) < 3 ? (away === ROOM_R ? ROOM_L : ROOM_R) : other.order.x === ROOM_L || other.order.x === ROOM_R ? other.order.x : away;
      other.order.speed = 72; other.order.run = true; other.order.pose = "stand";
      it.order.x = resting ? it.x : other.x; it.order.speed = 84; it.order.run = true; it.order.pose = "stand";
      if (!resting) { it.say = ""; other.say = ""; }
    },
  },
  // A high five in passing.
  highfive: {
    need: [2, 2], time: [1.8, 1.8],
    spots: (k, n, ms) => { const mid = clamp((ms[0].x + ms[1].x) / 2, ROOM_L + 12, ROOM_R - 12); return [{ x: mid - 8, face: 1 }, { x: mid + 8, face: -1 }][k]; },
    run(g, ms, u) {
      ms.forEach((m, k) => { m.order.pose = u < 0.6 ? "reach" : "cheer"; m.order.lift = u < 0.6 ? Math.sin((u / 0.6) * Math.PI) * 6 : 0; m.say = k === 0 && u < 1.2 ? "yeah!" : ""; });
    },
  },
  // Catch: a ball thrown back and forth across the room.
  catch: {
    need: [2, 2], floor: 1, time: [10, 14],
    spots: (k) => [{ x: 108, face: 1 }, { x: 252, face: -1 }][k],
    run(g, ms, u) {
      const p = (u % 1.8) / 1.8, thrower = Math.floor(u / 1.8) % 2;
      ms.forEach((m, k) => {
        if (k === thrower) { m.order.pose = p < 0.25 ? "throw" : "stand"; m.order.o = { p: Math.min(1, p * 4) }; }
        else { m.order.pose = p > 0.75 ? "reach" : "stand"; m.order.o = null; }
        m.say = "";
      });
    },
  },
  // A pillow fight by the bed.
  pillows: {
    need: [2, 2], floor: 0, time: [8, 12],
    spots: (k) => [{ x: 248, face: 1 }, { x: 274, face: -1 }][k],
    run(g, ms, u) {
      ms.forEach((m, k) => {
        const p = (u * 1.3 + k * 0.5) % 1, hit = (u * 1.3 + (1 - k) * 0.5) % 1;
        m.order.pose = "swing"; m.order.o = { p }; m.order.prop = "pillow";
        m.say = hit > 0.7 && hit < 0.95 ? "oof!" : "";
      });
    },
  },
  // A dance: three or four in a row, all doing the same steps.
  dance: {
    need: [3, 4], floor: 1, time: [9, 13],
    spots: (k, n) => ({ x: TABLE_X - 14 * (n - 1) + 28 * k - 20, face: 1 }),
    run(g, ms, u) {
      const beat = Math.floor(u * 2.2);
      ms.forEach((m) => {
        m.order.pose = ["wave", "cheer", "reach", "cheer"][beat % 4];
        m.order.lift = Math.abs(Math.sin(u * 2.2 * Math.PI)) * 4;
        m.facing = Math.floor(beat / 4) % 2 ? -1 : 1; m.order.face = m.facing;
        m.say = "";
      });
    },
  },
  // Tank gives Dot a ride on its shoulders, up and down the room.
  piggyback: {
    need: [2, 2], needs: "custard", lead: "custard", time: [9, 13],
    spots: (k, n, ms) => (k === 0 ? { x: ms[0].x, face: ms[0].facing } : { x: clamp(ms[0].x - 10, ROOM_L, ROOM_R), face: ms[0].facing }),
    run(g, ms, u) {
      const tank = ms[0], dot = ms[1];
      if (g.data.to === undefined) g.data.to = tank.x < (ROOM_L + ROOM_R) / 2 ? ROOM_R - 10 : ROOM_L + 10;
      if (Math.abs(tank.x - g.data.to) < 1) g.data.to = g.data.to > (ROOM_L + ROOM_R) / 2 ? ROOM_L + 10 : ROOM_R - 10;
      tank.order.x = g.data.to; tank.order.speed = 34; tank.order.pose = "stand"; tank.say = "";
      dot.x = tank.x; dot.facing = tank.facing; dot.order.x = dot.x; dot.order.carried = true;
      // Dot sits on Tank's shoulders, low enough to clear the ceiling.
      dot.order.pose = "sit"; dot.order.lift = 30; dot.say = Math.floor(u / 2.5) % 2 ? "whee!" : "";
    },
  },
  // A chat: two of them, taking turns.
  chat: {
    need: [2, 2], time: [6, 9],
    spots: (k, n, ms) => { const at = clamp(ms[0].x, ROOM_L + 4, ROOM_R - 26); return [{ x: at, face: 1 }, { x: at + 22, face: -1 }][k]; },
    run(g, ms, u) {
      const turn = Math.floor(u / 1.8);
      ms.forEach((m, k) => { const speaking = turn % 2 === k; m.order.pose = speaking ? (turn % 4 < 2 ? "wave" : "think") : "stand"; m.say = speaking ? CHAT_WORDS[(turn * 3 + k) % CHAT_WORDS.length] : ""; });
    },
  },
};
// A second batch, added the same day when the user said "do more".
Object.assign(GROUPS, {
  // Tug of war: two sides on a rope, until one side is pulled over.
  tugofwar: {
    need: [2, 4], floor: 1, time: [8, 12],
    spots: (k) => ({ x: 196 + (k % 2 ? 1 : -1) * (22 + 18 * Math.floor(k / 2)), face: k % 2 ? -1 : 1 }),
    run(g, ms, u, dt, now, rng) {
      if (!g.data.base) { g.data.base = ms.map((m) => m.x); g.data.winner = rng.int(2); g.data.shift = 0; }
      const over = ending(g, u, 1.6);
      if (!over) g.data.shift = Math.sin(u * 1.7) * 5 + (g.data.winner ? 1 : -1) * Math.max(0, u - (g.dur - 4.5)) * 7;
      ms.forEach((m, k) => {
        const side = k % 2;
        m.order.carried = true;
        m.x = clamp(g.data.base[k] + g.data.shift, ROOM_L, ROOM_R); m.order.x = m.x;
        if (over) { m.order.pose = side === g.data.winner ? "cheer" : "flat"; m.say = side === g.data.winner && k < 2 ? "we win!" : ""; }
        else { m.order.pose = "shake"; m.say = Math.floor(u / 1.4) % ms.length === k ? "heave!" : ""; }
      });
    },
  },
  // Leapfrog: one crouches, the other vaults over, and so on along the room.
  leapfrog: {
    need: [2, 2], time: [9, 13],
    spots: (k) => [{ x: 140, face: 1 }, { x: 110, face: 1 }][k],
    run(g, ms, u) {
      const T = 1.5;
      if (g.data.X === undefined) { g.data.X = ms[0].x; g.data.dir = 1; g.data.crouch = 0; g.data.n = 0; }
      while (Math.floor(u / T) > g.data.n) {
        g.data.n++;
        const next = g.data.X + 30 * g.data.dir;
        if (next + 30 * g.data.dir > ROOM_R - 4 || next + 30 * g.data.dir < ROOM_L + 4) g.data.dir = -g.data.dir;   // at the wall: back the other way
        else { g.data.X = next; g.data.crouch = 1 - g.data.crouch; }
      }
      const p = (u % T) / T, low = ms[g.data.crouch], high = ms[1 - g.data.crouch];
      low.x = g.data.X; low.order.x = low.x; low.order.carried = true; low.order.pose = "crouch"; low.order.lift = 0; low.facing = g.data.dir; low.order.face = 0; low.say = "";
      high.x = clamp(g.data.X - 30 * g.data.dir + 60 * g.data.dir * p, ROOM_L, ROOM_R); high.order.x = high.x; high.order.carried = true;
      high.order.pose = "leap"; high.order.lift = Math.sin(p * Math.PI) * 18; high.facing = g.data.dir; high.order.face = 0; high.say = p < 0.3 ? "hup!" : "";
    },
  },
  // Hide and seek: one counts at the wall, the rest hide, and are found.
  hideseek: {
    need: [3, 4], floor: 0, time: [28, 38],
    // The seeker counts at the wall downstairs. The hiding places: behind the
    // crate upstairs, by the bed, and under the stairs.
    spots: (k) => [{ x: ROOM_L + 2, face: -1, floor: 0 }, { x: 76, face: 1, floor: 1 }, { x: 304, face: -1, floor: 0 }, { x: 96, face: 1, floor: 0 }][k],
    run(g, ms, u, dt, now) {
      const seeker = ms[0], hiders = ms.slice(1);
      if (g.data.next === undefined) { g.data.next = 0; g.data.found = []; g.data.sayUntil = 0; }
      hiders.forEach((m, i) => { m.order.pose = g.data.found[i] ? "wave" : "crouch"; if (now >= g.data.sayUntil) m.say = ""; });
      if (u < 4) { seeker.order.pose = "think"; seeker.say = ["1", "2", "3", "ready?"][Math.floor(u)]; return; }
      seeker.order.face = 0;
      if (g.data.next >= hiders.length) { seeker.order.pose = "cheer"; seeker.say = "got you all"; if (g.dur > u + 2) g.dur = u + 2; return; }
      const target = hiders[g.data.next], stop = clamp(target.x + (seeker.x < target.x ? -14 : 14), ROOM_L, ROOM_R);
      seeker.order.x = stop; seeker.order.floor = target.floor; seeker.order.speed = 52; seeker.order.pose = "stand";
      if (now >= g.data.sayUntil) seeker.say = "";
      if (!seeker.stair && seeker.floor === target.floor && Math.abs(seeker.x - stop) < 1.5) { g.data.found[g.data.next] = true; target.say = "aww"; seeker.say = "found you!"; g.data.sayUntil = now + 1200; g.data.next++; }
    },
  },
  // A paper-ball fight from one end of the room to the other.
  ballfight: {
    need: [2, 4], floor: 0, time: [9, 13],
    spots: (k) => ({ x: k % 2 ? 282 - 24 * Math.floor(k / 2) : 60 + 24 * Math.floor(k / 2), face: k % 2 ? -1 : 1 }),
    run(g, ms, u) {
      ms.forEach((m, k) => {
        const p = ((u + k * 0.37) % 1.5) / 1.5;
        if (p < 0.22) { m.order.pose = "throw"; m.order.o = { p: p / 0.22 }; m.say = ""; }
        else if (p > 0.55 && p < 0.75) { m.order.pose = "crouch"; m.order.o = null; m.say = k % 2 === Math.floor(u / 1.5) % 2 ? "missed!" : ""; }
        else { m.order.pose = "stand"; m.order.o = null; m.say = ""; }
      });
    },
  },
  // Skipping: two turn the rope and one jumps it, counting.
  jumprope: {
    need: [3, 3], floor: 1, time: [9, 13],
    spots: (k) => [{ x: 150, face: 1 }, { x: 214, face: -1 }, { x: 182, face: 1 }][k],
    run(g, ms, u) {
      const a = u * 5, turns = Math.floor(a / (2 * Math.PI));
      ms.forEach((m, k) => {
        if (k < 2) { m.order.pose = "pick"; m.say = ""; }
        else { m.order.pose = "stand"; m.order.lift = Math.max(0, Math.sin(a)) * 14; m.say = a % (2 * Math.PI) < 2 ? String(turns + 1) : ""; }
      });
    },
  },
  // Story time: one reads aloud and the others sit and listen.
  story: {
    need: [3, 4], lead: "fern", floor: 1, time: [10, 16],
    spots: (k) => (k === 0 ? { x: SPOTS.shelf.x, face: 1 } : { x: SPOTS.shelf.x + 14 + 22 * k, face: -1 }),
    run(g, ms, u) {
      const page = Math.floor(u / 2.6);
      ms.forEach((m, k) => {
        if (k === 0) { m.order.pose = "read"; m.order.prop = "book"; m.say = u % 2.6 < 1.6 ? (ending(g, u, 2.6) ? "the end" : STORY_WORDS[page % STORY_WORDS.length]) : ""; }
        else { m.order.pose = "sit"; m.say = page % 3 === k - 1 && u % 2.6 > 1.7 ? "ooh" : ""; }
      });
    },
  },
  // Rock, paper, scissors: best of a few rounds.
  rps: {
    need: [2, 2], time: [8, 11],
    spots: (k, n, ms) => { const mid = clamp((ms[0].x + ms[1].x) / 2, ROOM_L + 14, ROOM_R - 14); return [{ x: mid - 11, face: 1 }, { x: mid + 11, face: -1 }][k]; },
    run(g, ms, u, dt, now, rng) {
      const round = Math.floor(u / 2.6), p = u % 2.6;
      if (!g.data.hands) { g.data.hands = []; g.data.winner = rng.int(2); }
      if (!g.data.hands[round]) g.data.hands[round] = [rng.int(3), rng.int(3)];
      const over = ending(g, u, 1.8);
      ms.forEach((m, k) => {
        if (over) { m.order.pose = k === g.data.winner ? "cheer" : "dizzy"; m.say = k === g.data.winner ? "ha!" : ""; }
        else if (p < 1.5) { m.order.pose = "shake"; m.say = k === 0 ? String(Math.floor(p / 0.5) + 1) : ""; }
        else { m.order.pose = "pick"; m.say = HANDS[g.data.hands[round][k]]; }
      });
    },
  },
  // A conga line: one leads up and down the room and the rest follow close behind.
  conga: {
    need: [3, 4], time: [10, 14],
    spots: (k, n, ms) => ({ x: clamp(ms[0].x - 18 * k, ROOM_L, ROOM_R), face: 1 }),
    run(g, ms, u) {
      const lead = ms[0];
      if (g.data.to === undefined) g.data.to = lead.x < (ROOM_L + ROOM_R) / 2 ? ROOM_R - 6 : ROOM_L + 6;
      if (Math.abs(lead.x - g.data.to) < 1) g.data.to = g.data.to > (ROOM_L + ROOM_R) / 2 ? ROOM_L + 6 : ROOM_R - 6;
      const dir = g.data.to > lead.x ? 1 : -1;
      lead.order.x = g.data.to; lead.order.speed = 30; lead.order.pose = "cheer"; lead.order.face = 0; lead.say = Math.floor(u / 2) % 2 ? "cha cha" : "";
      ms.slice(1).forEach((m, i) => { m.order.x = clamp(ms[i].x - 18 * dir, ROOM_L, ROOM_R); m.order.speed = 60; m.order.pose = "cheer"; m.order.face = 0; m.say = ""; });
    },
  },
  // A play sword fight, ending with a wave.
  duel: {
    need: [2, 2], floor: 1, time: [8, 12],
    spots: (k) => [{ x: 200, face: 1 }, { x: 230, face: -1 }][k],
    run(g, ms, u) {
      if (!g.data.base) g.data.base = ms.map((m) => m.x);
      const over = ending(g, u, 1.6), sway = Math.sin(u * 1.3) * 12;
      ms.forEach((m, k) => {
        m.order.carried = true;
        if (over) { m.order.pose = "wave"; m.order.prop = null; m.order.o = null; m.say = k === 0 ? "good fight" : ""; return; }
        m.x = clamp(g.data.base[k] + sway, ROOM_L, ROOM_R); m.order.x = m.x;
        const p = (u * 1.5 + k * 0.5) % 1;
        m.order.pose = "swing"; m.order.o = { p }; m.order.prop = "sword";
        m.say = p > 0.8 && k === Math.floor(u * 1.5) % 2 ? "clang!" : "";
      });
    },
  },
  // Keep the balloon up: whoever is nearest bats it back into the air.
  keepup: {
    need: [2, 3], floor: 1, time: [9, 13],
    spots: (k, n) => ({ x: TABLE_X - 17 * (n - 1) + 34 * k, face: k < n / 2 ? 1 : -1 }),
    run(g, ms, u) {
      const b = balloonAt(ms, u, floorY(g.floor));
      let nearest = 0;
      ms.forEach((m, k) => { if (Math.abs(m.x - b.x) < Math.abs(ms[nearest].x - b.x)) nearest = k; });
      ms.forEach((m, k) => { const hitting = k === nearest && b.low; m.order.pose = hitting ? "reach" : "stand"; m.order.lift = hitting ? 4 : 0; m.say = hitting && u % 3 < 1 ? "mine!" : ""; });
    },
  },
  // Exercise class: push-ups in a row, with one counting.
  workout: {
    need: [3, 4], lead: "custard", floor: 0, time: [9, 13],
    spots: (k) => ({ x: 70 + 50 * k, face: 1 }),
    run(g, ms, u) {
      const over = ending(g, u, 2), count = Math.floor((u * 3) / (2 * Math.PI)) + 1;
      ms.forEach((m, k) => {
        if (over) { m.order.pose = k === 0 ? "cheer" : "flat"; m.say = k === 0 ? "again!" : k === 1 ? "no..." : ""; }
        else { m.order.pose = "pushup"; m.t = u; m.say = k === 0 && (u * 3) % (2 * Math.PI) < 2.5 ? count + "!" : ""; }
      });
    },
  },
});
const GROUP_GAP_S = [8, 20];          // seconds between one thing done together and the next
const GROUP_GATHER_S = 30;            // if they have not all got there by then, it is called off

// Those who are free to join in: indoors, on their feet or on the bed, not
// on the stairs, not under orders, and not still getting over landing or
// being put back.
const freeOnes = (home) => inside(home).filter((id) => { const m = home.members[id]; return !m.order && !m.stair && m.act !== "sulk" && m.act !== "land" && m.act !== "spill" && m.act !== "recover" && (m.y >= floorY(m.floor) - 0.5 || ACTS[m.act].onBed); });

// Start one of the things they do together. id: which (any that can be
// done, if not given). Gives false if not enough of them are free.
function startGroup(home, now, rng, id) {
  if (home.plan || home.group) return false;
  const free = freeOnes(home);
  // Some need one of them in particular (only Custard gives piggyback rides).
  const can = (gid) => { const G = GROUPS[gid]; return free.length >= G.need[0] && (!G.needs || free.indexOf(G.needs) >= 0); };
  const ids = Object.keys(GROUPS).filter(can);
  const pick = id || (ids.length ? rng.pick(ids) : null);
  if (!pick || !can(pick)) return false;
  const G = GROUPS[pick];
  let who = G.who;
  if (!who) {
    const pool = free.slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(i + 1); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    // Some things have a natural leader, who goes first if free.
    if (G.lead && pool.indexOf(G.lead) > 0) { pool.splice(pool.indexOf(G.lead), 1); pool.unshift(G.lead); }
    who = pool.slice(0, G.need[0] + rng.int(Math.min(G.need[1], pool.length) - G.need[0] + 1));
  }
  const ms = who.map((w) => home.members[w]);
  // It happens on its own floor if it has one, or else where the first of them is.
  const floor = G.floor === undefined ? ms[0].floor : G.floor;
  ms.forEach((m, k) => {
    const spot = G.spots(k, ms.length, ms, rng);
    m.y = floorY(m.floor);
    m.say = "";
    m.order = { x: clamp(spot.x, ROOM_L, ROOM_R), floor: spot.floor === undefined ? floor : spot.floor, face: spot.face, pose: "stand", group: pick };
  });
  home.group = { id: pick, ids: who.slice(), floor, phase: "gather", t0: now, dur: G.time[0] + rng.next() * (G.time[1] - G.time[0]), data: {} };
  return true;
}

function endGroup(home, now, rng) {
  const g = home.group;
  if (!g) return;
  g.ids.forEach((id) => { const m = home.members[id]; if (m && m.order && m.order.group) { m.order = null; m.say = ""; choose(home, m, now, rng); } });
  home.group = null;
  home.nextGroupAt = now + (GROUP_GAP_S[0] + rng.next() * (GROUP_GAP_S[1] - GROUP_GAP_S[0])) * 1000;
}

function stepGroup(home, dt, now, rng, arrived) {
  const g = home.group;
  if (!g) {
    if (!home.nextGroupAt) home.nextGroupAt = now + 6000;
    else if (now >= home.nextGroupAt && !startGroup(home, now, rng)) home.nextGroupAt = now + 5000;
    return;
  }
  const ms = g.ids.map((id) => home.members[id]);
  if (ms.some((m) => !m || !m.order)) { endGroup(home, now, rng); return; }
  const age = (now - g.t0) / 1000;
  if (g.phase === "gather") {
    if (g.ids.every((id) => arrived[id])) { g.phase = "do"; g.t0 = now; }
    else if (age > GROUP_GATHER_S) endGroup(home, now, rng);
    return;
  }
  if (age >= g.dur) { endGroup(home, now, rng); return; }
  GROUPS[g.id].run(g, ms, age, dt, now, rng);
}

// Call them to the chalkboard, upstairs. party: how many should go out
// afterwards. Gives false if there are not enough of them at home.
function startPlan(home, now, rng, size) {
  const ids = inside(home).filter((id) => { const m = home.members[id]; return m.act !== "spill" && (m.stair || m.y >= floorY(m.floor) - 0.5 || ACTS[m.act].onBed); });
  if (home.plan || ids.length < 2) return false;
  home.group = null;                     // whatever they were doing together stops for the plan
  const shuffled = ids.slice();
  for (let i = shuffled.length - 1; i > 0; i--) { const j = rng.int(i + 1); const t = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = t; }
  const leader = ids.indexOf("fern") >= 0 ? "fern" : shuffled[0];
  const party = shuffled.slice(0, clamp(size, 1, ids.length));
  let seat = 0;
  ids.forEach((id) => {
    const m = home.members[id];
    if (!m.stair) m.y = floorY(m.floor);
    m.order = id === leader ? { x: SPOTS.board.x, floor: 1, face: 1, pose: "file" } : { x: SPOTS.board.x - 26 - 22 * seat++, floor: 1, face: 1, pose: seat % 2 ? "think" : "stand" };
    m.say = "";
  });
  home.plan = { phase: "gather", t0: now, leader, party, left: [] };
  return true;
}

const GATHER_S = 26, TALK_S = 5, LEAVE_GAP_S = 0.9, GO_S = 40;

// Move the whole house on by dt seconds. Gives a list of what happened:
// { type: "exit", id } when one of them walks out of the door.
function stepHome(home, dt, now, rng) {
  const events = [], plan = home.plan;
  const arrived = {};
  inside(home).forEach((id) => { arrived[id] = stepMember(home, home.members[id], dt, now, rng); });
  if (!plan) { stepGroup(home, dt, now, rng, arrived); return events; }
  const here = inside(home), age = (now - plan.t0) / 1000;
  if (plan.phase === "gather") {
    if (here.every((id) => arrived[id]) || age > GATHER_S) {
      plan.phase = "talk"; plan.t0 = now; home.doodle = 4;
      if (home.members[plan.leader]) home.members[plan.leader].say = "the plan!";
    }
  } else if (plan.phase === "talk") {
    if (age > TALK_S) {
      plan.phase = "go"; plan.t0 = now;
      // The ones going out head downstairs for the door, one after another. The rest go back to what they were doing.
      here.forEach((id) => {
        const m = home.members[id], turn = plan.party.indexOf(id);
        if (turn < 0) { m.order = null; choose(home, m, now, rng); }
        else { m.order = { x: m.x, floor: m.floor, face: 1, pose: "cheer", leaveAt: now + turn * LEAVE_GAP_S * 1000 }; m.say = turn === 0 ? "go!" : ""; }
      });
    }
  } else {
    plan.party.forEach((id) => {
      const m = home.members[id];
      if (!m) return;
      if (m.order && m.order.leaveAt !== undefined && now >= m.order.leaveAt) m.order = { x: SPOTS.door.x, floor: SPOTS.door.floor, face: 1, pose: "run", run: true, leaving: true };
      else if (m.order && m.order.leaving && arrived[id]) {
        delete home.members[id];
        home.doorOpenUntil = now + 900;
        plan.left.push(id);
        events.push({ type: "exit", id });
      }
    });
    if (plan.party.every((id) => !home.members[id]) || age > GO_S) {
      inside(home).forEach((id) => { home.members[id].order = null; });
      home.plan = null;
    }
  }
  return events;
}

// One of them comes home. With no place given it comes in by the hatch in
// the roof and walks down the stairs. Dropped in by the mouse at (x, y), it
// falls to the floor of whichever room that is in, and sulks.
function comeIn(home, id, x, sulks, y) {
  let m;
  if (x === undefined) {
    m = newMember(id, STAIRS.roof.x1, 1);
    m.y = ROOF;
    m.stair = { flight: "roof", dir: -1, p: 0, to: 1 };
    m.act = "wander"; m.phase = "go"; m.tx = STAIRS.roof.x0; m.tfloor = 1; m.span = 1;
  } else {
    const floor = y !== undefined && y < UPPER - 2 ? 1 : 0;
    m = newMember(id, clamp(x, ROOM_L, ROOM_R), floor);
    m.y = clamp(y === undefined ? floorY(floor) - 40 : y, floor ? ROOF + 6 : UPPER + 8, floorY(floor) - 1);
    m.sulks = !!sulks;
  }
  home.members[id] = m;
  return m;
}

// ------------------------------------------------ when the user takes a hand
// The user got the idea for all this from a toy: a little box with a stick
// figure in it, who falls over when the box is turned. So the house can be
// pulled over on its ropes with the mouse (decor/crew.js does the pulling),
// and those inside lose their footing.
const SPILL_AT = 10;        // tipped this many degrees, they lose their footing
const SETTLE_AT = 6;        // and they can get up again once it is back under this
const SLIDE = 520;          // how hard a floor tipped right over would pull them along it
const HEAP = 20;            // in a heap against a wall, they lie this far apart
const SPILL_WORDS = ["whoa!", "aah!", "hey!", "", ""], UP_WORDS = ["dizzy", "phew", "again!", "whoa"];

// The house is tipped tilt degrees (to the right if more than 0). Move
// those who have lost their footing on by dt seconds. Gives a list of what
// it spoiled: "plan" if they were planning, "group" if doing something
// together.
function tip(home, tilt, dt, now, rng) {
  const spoiled = [], steep = Math.abs(tilt) >= SPILL_AT;
  if (steep) {
    if (home.group) { home.group = null; home.nextGroupAt = now + 15000; spoiled.push("group"); }
    if (home.plan) { home.plan = null; spoiled.push("plan"); }
  }
  inside(home).forEach((id) => {
    const m = home.members[id];
    if (steep && m.act !== "spill") {
      // Whatever it was doing, and wherever (on the stairs, on the bed), it is now on the floor.
      if (m.stair) { m.floor = m.stair.flight === "roof" || m.y < (UPPER + GROUND) / 2 ? 1 : 0; m.stair = null; }
      m.order = null; m.sulks = false; m.vy = 0;
      m.y = floorY(m.floor);
      m.act = "spill"; m.phase = "do"; m.t = 0; m.vx = 0; m.roll = 0; m.calm = 0;
      m.say = rng.pick(SPILL_WORDS);
    }
    if (m.act !== "spill") return;
    m.t += dt;
    m.vx = (m.vx + SLIDE * Math.sin((tilt * Math.PI) / 180) * dt) * Math.exp(-1.5 * dt);
    if (Math.abs(tilt) < SETTLE_AT) m.vx *= Math.exp(-5 * dt);          // a level floor soon stops them
    m.x += m.vx * dt;
    m.roll += m.vx * dt * 5;
    if (Math.abs(m.vx) > 4) m.facing = m.vx > 0 ? 1 : -1;
  });
  const fallen = inside(home).map((id) => home.members[id]).filter((m) => m.act === "spill");
  // Words side by side would run together: one speaks at a time on a floor.
  const quiet = (m) => inside(home).every((id) => { const o = home.members[id]; return o === m || o.floor !== m.floor || !o.say || Math.abs(o.x - m.x) > 70; });
  // Each stops at the wall, or against whoever on its floor is nearer the
  // wall: the nearest to the low wall lies against it, the next one this
  // far short of it, and so on.
  const dir = tilt >= SETTLE_AT ? 1 : tilt <= -SETTLE_AT ? -1 : 0;
  [0, 1].forEach((floor) => {
    const row = fallen.filter((m) => m.floor === floor).sort((p, q) => (dir < 0 ? p.x - q.x : q.x - p.x) || (p.id < q.id ? -1 : 1));
    row.forEach((m, k) => {
      const lo = ROOM_L + (dir < 0 ? HEAP * k : 0), hi = ROOM_R - (dir > 0 ? HEAP * k : 0);
      if (m.x >= lo && m.x <= hi) return;
      if (Math.abs(m.vx) > 60) m.say = quiet(m) ? "oof" : "";
      m.x = clamp(m.x, lo, hi);
      m.vx = 0;
    });
  });
  fallen.forEach((m) => {
    m.calm = Math.abs(tilt) < SETTLE_AT && Math.abs(m.vx) < 12 ? m.calm + dt : 0;
    if (m.calm > 0.9) { m.act = "recover"; m.phase = "do"; m.t = 0; m.vx = 0; m.span = ACTS.recover.time[0]; m.until = now + m.span * 1000; m.say = quiet(m) ? rng.pick(UP_WORDS) : ""; }
  });
  return spoiled;
}

// Which of them is at this place in the house, if any (the nearest, if two are).
function memberAt(home, x, y) {
  let best = null, gap = 15;
  inside(home).forEach((id) => { const m = home.members[id], far = Math.abs(x - m.x); if (far < gap && y >= m.y - 56 && y <= m.y + 5) { gap = far; best = id; } });
  return best;
}

// One of them is lifted out of the house by the mouse. Gives where it was.
function takeOut(home, id) {
  const m = home.members[id];
  if (!m) return null;
  delete home.members[id];
  return { x: m.x, y: m.y };
}

// A knock on the house: everybody who is free jumps, and one of them asks who it is.
function startle(home, now) {
  const free = freeOnes(home);
  free.forEach((id, k) => { const m = home.members[id]; m.y = floorY(m.floor); m.act = "jump"; m.phase = "do"; m.t = 0; m.span = ACTS.jump.time[0]; m.until = now + m.span * 1000; m.say = k === 0 ? "who's there" : "!"; });
  return free.length;
}

// One of them does something on the spot because of the pointer.
function react(m, act, now, say) {
  m.y = floorY(m.floor);
  m.act = act; m.phase = "do"; m.t = 0; m.span = ACTS[act].time[0]; m.until = now + m.span * 1000; m.say = say || "";
}
const isFree = (home, id) => freeOnes(home).indexOf(id) >= 0;

// The pointer is wiggled over one of them: it is tickled.
function tickle(home, id, now) {
  if (!isFree(home, id)) return false;
  react(home.members[id], "giggle", now, "hee hee");
  return true;
}

// The pointer waits just above the head of one of them: a high five.
function highFive(home, x, y, now) {
  const id = freeOnes(home).find((o) => { const m = home.members[o]; return !ACTS[m.act].onBed && m.act !== "five" && Math.abs(m.x - x) < 12 && y <= m.y - 58 && y >= m.y - 84; });
  if (!id) return null;
  react(home.members[id], "five", now, "high five");
  home.members[id].facing = x >= home.members[id].x ? 1 : -1;
  return id;
}

// The pointer swoops in fast: everybody who is free ducks.
function duck(home, now) {
  const free = freeOnes(home);
  free.forEach((id, k) => react(home.members[id], "duck", now, k === 0 ? "eek!" : ""));
  return free.length;
}

// The pointer is drawn along a floor: those free on that floor run after it.
function chase(home, x, floor, now) {
  let n = 0;
  freeOnes(home).forEach((id) => {
    const m = home.members[id];
    if (m.floor !== floor || ACTS[m.act].onBed || ["giggle", "five", "duck", "jump", "dizzy", "woken", "lulled"].indexOf(m.act) >= 0) return;
    if (m.act !== "chase") { m.say = n === 0 ? "get it!" : ""; m.t = 0; }
    m.act = "chase"; m.tfloor = floor; m.lapsLeft = 0; m.span = ACTS.chase.time[0];
    m.tx = clamp(x + (m.x < x ? -10 - 12 * n : 10 + 12 * n), ROOM_L, ROOM_R);
    if (Math.abs(m.tx - m.x) > 1) m.phase = "go"; else if (m.phase === "go") m.tx = m.x;
    m.until = now + 700;
    n++;
  });
  return n;
}

// The house is rocked gently for a while: they nod off where they are.
function lull(home, now) {
  const free = freeOnes(home).filter((id) => home.members[id].act !== "lulled" && !ACTS[home.members[id].act].onBed);
  free.forEach((id, k) => react(home.members[id], "lulled", now, k % 2 ? "z" : "zz"));
  return free.length;
}

// Is this one asleep (rocked to sleep, or having a nap)?
const asleep = (home, id) => { const m = home.members[id]; return !!m && inside(home).indexOf(id) >= 0 && (m.act === "lulled" || (m.act === "nap" && m.phase === "do")); };

// The pointer rests on one that is asleep: it wakes up.
function wake(home, id, now) {
  if (!isFree(home, id) || !asleep(home, id)) return false;
  react(home.members[id], "woken", now, "huh?");
  return true;
}

// The pointer flicks upward through one of them: up it goes.
function bounce(home, id, now) {
  if (!isFree(home, id) || asleep(home, id) || home.members[id].act === "jump") return false;
  react(home.members[id], "jump", now, "boing!");
  return true;
}

// The pointer goes round and round one of them: it turns to watch, and is dizzy.
function spin(home, id, now) {
  if (!isFree(home, id) || asleep(home, id)) return false;
  react(home.members[id], "dizzy", now, "whoa");
  return true;
}

// The free one whose middle is nearest this place, if any is within reach.
function nearest(home, x, y, reach) {
  let best = null, gap = reach;
  freeOnes(home).forEach((id) => { const m = home.members[id], far = Math.hypot(x - m.x, y - (m.y - 25)); if (far < gap) { gap = far; best = id; } });
  return best;
}

// Is this place in the house on the hatch in the roof (or its lid)?
const onHatch = (x, y) => x >= HATCH - 22 && x <= HATCH + 16 && y >= ROOF - 14 && y <= ROOF + 7;

// The hatch is shut or opened by the user. Shut, nobody goes out: a plan
// under way is dropped, and one of them says so.
function lock(home, shut, now) {
  home.locked = !!shut;
  if (shut && home.plan) { inside(home).forEach((id) => { home.members[id].order = null; }); home.plan = null; }
  const id = freeOnes(home)[0];
  if (id) react(home.members[id], "jump", now, shut ? "locked!" : "open!");
  return home.locked;
}

// The pointer has come to visit, at x on a floor: the nearest one who is
// free and on that floor turns to it and waves. Gives who, or null.
function greet(home, x, floor, now) {
  let best = null, gap = Infinity;
  freeOnes(home).forEach((id) => { const m = home.members[id]; if (m.floor === floor && !ACTS[m.act].onBed && ["lulled", "woken", "dizzy"].indexOf(m.act) < 0 && Math.abs(m.x - x) < gap) { gap = Math.abs(m.x - x); best = id; } });      // (nobody waves in their sleep)
  if (!best) return null;
  const m = home.members[best];
  m.act = "wave"; m.phase = "do"; m.t = 0; m.span = 2; m.until = now + 2000; m.say = "hi!"; m.facing = x >= m.x ? 1 : -1;
  return best;
}

// What to draw of each of them: { id, pose, t, x, y, facing, rot, say, prop, floor }.
function viewOf(m, now) {
  const act = ACTS[m.act], order = m.order, base = { id: m.id, x: m.x, y: m.y, facing: m.facing, rot: 0, say: m.say, prop: null, floor: m.stair ? 1 : m.floor };
  // Sliding across a tipped floor it rolls over and over; at the wall it lies flat.
  if (m.act === "spill") { const rolling = Math.abs(m.vx || 0) > 25; return { ...base, pose: rolling ? "tumble" : "flat", t: m.t, rot: rolling ? m.roll || 0 : 0 }; }
  if (!m.stair && m.y < floorY(m.floor) && !(act.onBed && m.phase === "do")) return { ...base, pose: "fall", t: now / 1000, say: "" };
  const farOff = order ? (order.floor !== undefined && order.floor !== m.floor) || Math.abs(order.x - m.x) > 0.5 : m.phase === "go";
  if (m.stair || (farOff && !(order && order.carried))) { const fast = order ? order.run : act.run; return { ...base, pose: fast ? "run" : "walk", t: m.t / (fast ? 7 : 4.5) }; }
  if (order) return { ...base, pose: order.pose || "stand", t: m.t, y: m.y - (order.lift || 0), prop: order.prop || null, o: order.o || { p: (m.t * 0.7) % 1 } };
  // Some things lift them off the floor: hopping, bouncing on the bed, a somersault.
  const turn = act.flip ? Math.min(1, m.t / (m.span || 1)) : 0;
  const lift = act.hop ? Math.abs(Math.sin(m.t * 6)) * 10 : act.bounce ? BED_H + Math.abs(Math.sin(m.t * 5)) * 12 : act.flip ? Math.sin(turn * Math.PI) * 20 : 0;
  return { ...base, pose: act.pose, t: m.t, y: m.y - lift, rot: act.spin ? m.t * 300 * m.facing : act.flip ? turn * 720 * m.facing : 0, prop: act.prop || null, o: { p: (m.t * 0.8) % 1 } };
}

// ---------------------------------------------------------------- drawing
const LINE = "#15181d", PAPER = "#f5f5f1";    // black line on white, as in the user's picture
const ink = (d, colour, width, fill) => `<path d="${d}" fill="${fill || "none"}" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

// A flight of stairs as a zigzag of steps, with the sloping board under it.
function stairSvg(flight) {
  const steps = 8, dx = (flight.x1 - flight.x0) / steps, dy = (flight.y1 - flight.y0) / steps, n = figure.n;
  let d = `M${n(flight.x0)} ${n(flight.y0)}`;
  for (let i = 0; i < steps; i++) d += `v${n(dy)}h${n(dx)}`;
  const under = dx > 0 ? 12 : -12;
  return ink(d, LINE, 1.5) + ink(`M${n(flight.x0 + under)} ${n(flight.y0)}L${n(flight.x1 + under)} ${n(flight.y1)}`, LINE, 1.5);
}

// A door with a pane of glass and a handle.
function doorSvg(x, floorAt, w, h, handleSide) {
  const top = floorAt - h, hx = handleSide > 0 ? x + w - 5 : x + 5;
  return `<rect x="${x}" y="${top}" width="${w}" height="${h}" fill="${PAPER}" stroke="${LINE}" stroke-width="1.6"/>`
    + `<rect x="${x + 4}" y="${top + 5}" width="${w - 8}" height="${Math.round(h * 0.36)}" fill="none" stroke="${LINE}" stroke-width="1.3"/>`
    + ink(`M${hx} ${floorAt - Math.round(h * 0.42)}v6`, LINE, 1.6);
}

// The empty house: two floors, the stairs, the doors, and a few plain things.
function houseSvg(home, now) {
  const open = now < home.doorOpenUntil, door = SPOTS.door.x;
  let s = `<rect x="${LEFT}" y="${ROOF}" width="${RIGHT - LEFT}" height="${GROUND - ROOF}" fill="${PAPER}"/>`;
  // Upstairs: the chalkboard they plan at, the double door, and a crate.
  s += `<rect x="262" y="${ROOF + 16}" width="54" height="34" fill="none" stroke="${LINE}" stroke-width="1.6"/>`;
  const marks = ["M270 34l6 12 2 -5 5 -1z", "M293 32l8 8M301 32l-8 8", "M281 44q8 -10 14 -6", "M269 52h22M295 50l4 3 -4 3"];
  for (let i = 0; i < Math.min(home.doodle, marks.length); i++) s += ink(marks[i], LINE, 1.1);
  s += doorSvg(190, UPPER, 28, 56, 1) + doorSvg(218, UPPER, 28, 56, -1);
  s += `<rect x="60" y="${UPPER - 18}" width="28" height="18" fill="${PAPER}" stroke="${LINE}" stroke-width="1.6"/>`;
  // Downstairs: the way out, a table and a bed.
  if (open) s += `<rect x="${door - 15}" y="${GROUND - 60}" width="30" height="60" fill="#c9ccd1" stroke="${LINE}" stroke-width="1.6"/>` + ink(`M${door + 15} ${GROUND - 60}l12 5V${GROUND + 3}l-12 -3`, LINE, 1.6, PAPER);
  else s += doorSvg(door - 15, GROUND, 30, 60, -1);
  s += ink(`M166 ${GROUND - 22}h30M170 ${GROUND - 22}V${GROUND}M192 ${GROUND - 22}V${GROUND}`, LINE, 1.6);
  s += `<rect x="272" y="${GROUND - BED_H}" width="48" height="${BED_H}" fill="${PAPER}" stroke="${LINE}" stroke-width="1.6"/><rect x="308" y="${GROUND - BED_H - 5}" width="11" height="5" rx="2" fill="${PAPER}" stroke="${LINE}" stroke-width="1.3"/>`;
  // The posts, the stairs, and the floor between the two storeys.
  s += ink(`M24 ${ROOF}V${GROUND}M27 ${ROOF}V${GROUND}M140 ${UPPER}V${GROUND}M143 ${UPPER}V${GROUND}`, LINE, 1.2);
  s += stairSvg(STAIRS.low) + stairSvg(STAIRS.roof);
  s += ink(`M${LEFT} ${UPPER}H${RIGHT}M${LEFT} ${UPPER + 4}H${RIGHT}`, LINE, 1.4);
  // The two ropes it hangs by, up to a nail under the clock.
  s += ink(`M${LEFT + 46} ${ROOF}L${NAIL.x} ${NAIL.y}L${RIGHT - 46} ${ROOF}`, "#d9b77a", 2) + `<circle cx="${NAIL.x}" cy="${NAIL.y}" r="3" fill="#c9d3dd" stroke="${LINE}" stroke-width="1.2"/>`;
  // The outside: walls, and the flat roof with its hatch.
  s += `<rect x="${LEFT}" y="${ROOF}" width="${RIGHT - LEFT}" height="${GROUND - ROOF}" fill="none" stroke="${LINE}" stroke-width="2.6"/>`;
  s += ink(`M${HATCH - 12} ${ROOF}h24`, PAPER, 2.8) + ink(`M${HATCH - 12} ${ROOF}l-9 -5`, LINE, 2);
  return s;
}

// What one of them is holding or playing with.
function propSvg(v, now) {
  const n = figure.n, f = v.facing < 0 ? -1 : 1;
  if (v.prop === "book") return `<rect x="${n(v.x + f * 5 - 4)}" y="${n(v.y - 21)}" width="9" height="7" rx="1" fill="#e9edf2" stroke="#8c96a0" stroke-width="1"/>`;
  if (v.prop === "chess") return `<rect x="${n(v.x + f * 10 - 5)}" y="${n(v.y - 23)}" width="11" height="3" fill="#e9edf2"/>` + ink(`M${n(v.x + f * 10 - 2)} ${n(v.y - 23)}v-4M${n(v.x + f * 10 + 3)} ${n(v.y - 23)}v-3`, "#c9d3dd", 1.6);
  if (v.prop === "balls") { let s = ""; for (let i = 0; i < 3; i++) { const a = now / 260 + (i * Math.PI * 2) / 3; s += `<circle cx="${n(v.x + Math.cos(a) * 9)}" cy="${n(v.y - 64 + Math.sin(a) * 6)}" r="2.4" fill="${["#ff7fb0", "#ffd84d", "#62cbfb"][i]}"/>`; } return s; }
  if (v.prop === "blocks") { let s = ""; const high = 1 + Math.min(4, Math.floor(v.t / 1.6)); for (let i = 0; i < high; i++) s += `<rect x="${n(v.x + f * 15 - 4 + (i % 2))}" y="${n(v.y - 7 - i * 7)}" width="8" height="7" fill="${["#ff7fb0", "#62cbfb", "#9fb85a", "#b58cff", "#ffd84d"][i]}" stroke="rgba(0,0,0,.4)" stroke-width="0.8"/>`; return s; }
  if (v.prop === "cards") { let c = ""; for (let i = -1; i <= 1; i++) c += `<rect x="${n(v.x + f * 8 + i * 2.6 - 2)}" y="${n(v.y - 27 - (i === 0 ? 1 : 0))}" width="4" height="6" rx="0.8" fill="#ffffff" stroke="#8c96a0" stroke-width="0.6"/>`; return c; }
  if (v.prop === "pillow") { const a = -2.3 + 2.9 * ((v.o && v.o.p) || 0); return `<rect x="${n(v.x + f * 17 * Math.cos(a) - 6)}" y="${n(v.y - 38 + 17 * Math.sin(a) - 4)}" width="12" height="8" rx="3.5" fill="#e9edf2" stroke="#8c96a0" stroke-width="0.8"/>`; }
  if (v.prop === "cake") return `<rect x="${n(v.x + f * 11 - 5)}" y="${n(v.y - 29)}" width="10" height="6" rx="1" fill="#f3d9b1" stroke="#15181d" stroke-width="0.8"/><rect x="${n(v.x + f * 11 - 5)}" y="${n(v.y - 31)}" width="10" height="3" rx="1.2" fill="#ff8fb5" stroke="#15181d" stroke-width="0.8"/><circle cx="${n(v.x + f * 11)}" cy="${n(v.y - 32.5)}" r="1.3" fill="#ff5a52"/>`;
  if (v.prop === "weights") return ink(`M${n(v.x - 12)} ${n(v.y - 58)}h24`, "#c9d3dd", 2.4) + `<circle cx="${n(v.x - 13)}" cy="${n(v.y - 58)}" r="4" fill="#59616b"/><circle cx="${n(v.x + 13)}" cy="${n(v.y - 58)}" r="4" fill="#59616b"/>`;
  return "";
}

// What goes with the thing they are doing together: the cards on the table,
// the ball in the air, the feathers, the music.
function groupSvg(home, now) {
  const g = home.group, n = figure.n;
  if (!g || g.phase !== "do") return "";
  const u = (now - g.t0) / 1000, ms = g.ids.map((id) => home.members[id]).filter(Boolean);
  if (ms.length < 2) return "";
  const base = floorY(g.floor);
  if (g.id === "cards" && !ending(g, u, 2.6)) { let c = ""; for (let i = 0; i < 4; i++) c += `<rect x="${n(TABLE_X - 7 + i * 3)}" y="${n(base - 26 - (i % 2))}" width="5" height="4" rx="0.8" fill="#ffffff" stroke="#15181d" stroke-width="0.6" transform="rotate(${i * 9 - 12} ${TABLE_X} ${base - 24})"/>`; return c; }
  if (g.id === "catch") {
    const p = (u % 1.8) / 1.8, from = ms[Math.floor(u / 1.8) % 2], to = ms[1 - (Math.floor(u / 1.8) % 2)], k = clamp((p - 0.2) / 0.6, 0, 1);
    return `<circle cx="${n(from.x + (to.x - from.x) * k)}" cy="${n(base - 44 - Math.sin(k * Math.PI) * 26)}" r="3.4" fill="#ff7fb0" stroke="rgba(0,0,0,.4)" stroke-width="0.8"/>`;
  }
  if (g.id === "pillows") { let f = ""; const mid = (ms[0].x + ms[1].x) / 2; for (let i = 0; i < 6; i++) { const a = u * 2 + i * 1.05; f += `<circle cx="${n(mid + Math.cos(a) * (6 + i * 2))}" cy="${n(base - 40 + ((u * 14 + i * 9) % 34))}" r="1.1" fill="#ffffff"/>`; } return f; }
  if (g.id === "dance") {
    let notes = ""; const mid = (ms[0].x + ms[ms.length - 1].x) / 2;
    for (let i = 0; i < 3; i++) { const rise = (u * 16 + i * 14) % 42, x = mid - 30 + i * 30 + Math.sin(u * 2 + i) * 4, y = base - 62 - rise; notes += `<circle cx="${n(x)}" cy="${n(y)}" r="2.2" fill="#ffd84d"/>` + ink(`M${n(x + 2)} ${n(y)}v-8l4 1.5`, "#ffd84d", 1.3); }
    return notes;
  }
  if (g.id === "tugofwar" && !ending(g, u, 1.6)) {
    const xs = ms.map((m) => m.x), y = base - 26, mid = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2;
    return ink(`M${n(Math.min.apply(null, xs) - 8)} ${y}H${n(Math.max.apply(null, xs) + 8)}`, "#d9b77a", 2.2) + ink(`M${n(mid)} ${y}v7`, "#ff5a5a", 2.2);
  }
  if (g.id === "ballfight") {
    let balls = "";
    ms.forEach((m, k) => {
      const p = ((u + k * 0.37) % 1.5) / 1.5, to = ms[k % 2 ? 0 : 1];
      if (p > 0.2 && p < 0.8) { const q = (p - 0.2) / 0.6; balls += `<circle cx="${n(m.x + (to.x - m.x) * q)}" cy="${n(base - 40 - Math.sin(q * Math.PI) * 18)}" r="2.6" fill="#ffffff" stroke="#8c96a0" stroke-width="0.6"/>`; }
    });
    return balls;
  }
  if (g.id === "jumprope") {
    const sn = Math.sin(u * 5), y = base - 22, top = y + (sn > 0 ? sn * 24 : sn * 40), x1 = ms[0].x + 12, x2 = ms[1].x - 12;
    return ink(`M${n(x1)} ${y}Q${n((x1 + x2) / 2)} ${n(2 * top - y)} ${n(x2)} ${y}`, "#d9b77a", 1.8);
  }
  if (g.id === "keepup") { const b = balloonAt(ms, u, base); return `<circle cx="${n(b.x)}" cy="${n(b.y)}" r="6" fill="#ff7fb0" stroke="rgba(0,0,0,.35)" stroke-width="0.8"/>` + ink(`M${n(b.x)} ${n(b.y + 6)}q2 4 0 8`, "#c9d3dd", 0.9); }
  return "";
}

// The house with everyone who is in it.
function svg(home, now) {
  let s = houseSvg(home, now) + groupSvg(home, now), words = "";
  // Those further left are drawn first. On a white wall each needs a dark
  // edge, or the pale ones would not show.
  inside(home).map((id) => viewOf(home.members[id], now)).sort((a, b) => a.x - b.x).forEach((v) => {
    const who = byId(v.id), lying = v.pose === "sleep";
    // One or two of them are never quite still, even standing.
    const y = who.bounce && v.pose === "stand" ? v.y - Math.abs(Math.sin(now / 170)) * 2.2 : v.y;
    s += figure.svg(figure.poseFor(who.features, v.pose, v.t, v.o || {}), { x: v.x, y, facing: v.facing, rot: v.rot, pivot: v.rot ? 24 : 0, colour: who.colour, scale: who.size, features: who.features, outline: LINE, weapon: v.prop === "sword" ? "sword" : null });
    s += propSvg(v, now);
    if (v.say) words += figure.words(v.say, clamp(v.x, LEFT + 16, RIGHT - 16), Math.max((v.floor ? ROOF : UPPER + 4) + 9, v.y - (lying ? 16 : 58 * who.size)));
  });
  return s + words;
}

// ------------------------------------------------- drawing, in text
// On 14 Dec 2026 the user asked for the house and the crew to be ASCII art.
// The line drawing above is kept, but this is what is shown now. Nothing
// about where things are has changed: a floor is a row of underscores, which
// sit at the bottom of their row, exactly where the feet are.
const T_LINE = "#c9d3dd", T_ROPE = "#d9b77a", T_CHALK = "#ffffff";
const T_COLS = 50, T_ROWS = HOUSE_ROWS, T_TOP = ROOF - 13;   // the text starts one row above the roof line
const CW = textCrew.CELL_W;
const colOf = (x) => Math.floor(x / CW);
const rowAt = (y) => Math.round((y - T_TOP) / 13) - 1;      // the row whose bottom edge is at this height

// The empty house as 13 rows of 50 characters.
function houseGrid(home, now) {
  const g = [];
  for (let r = 0; r < T_ROWS; r++) g.push(new Array(T_COLS).fill(" "));
  const put = (r, c, text) => { for (let k = 0; k < text.length; k++) if (r >= 0 && r < T_ROWS && c + k >= 0 && c + k < T_COLS) g[r][c + k] = text[k]; };
  const top = rowAt(ROOF), mid = rowAt(UPPER), low = rowAt(GROUND);
  // The roof, the floor between the storeys, the ground, and the walls.
  [top, mid, low].forEach((r) => put(r, 1, "_".repeat(T_COLS - 2)));
  for (let r = top + 1; r <= low; r++) { put(r, 0, "|"); put(r, T_COLS - 1, "|"); }
  // The hatch in the roof, with its lid up.
  const hatch = colOf(HATCH);
  // (The user can click it shut: then it is a lid of "=" and nobody goes out.)
  if (home.locked) put(top, hatch - 1, "===");
  else { put(top, hatch - 1, "   "); put(top, hatch - 2, "\\"); }
  // Upstairs: the chalkboard they plan at, the double door, and a crate.
  put(mid - 4, 40, ".------."); put(mid - 3, 40, "|      |"); put(mid - 2, 40, "|      |"); put(mid - 1, 40, "'------'");
  put(mid - 4, 30, "___ ___"); put(mid - 3, 29, "|   |   |"); put(mid - 2, 29, "|   |   |"); put(mid - 1, 29, "|  .|.  |"); put(mid, 29, "|___|___|");
  put(mid, 9, "[##]");
  // Downstairs: the way out (dotted when it is open), a table and a bed.
  const door = colOf(SPOTS.door.x) - 2, open = now < home.doorOpenUntil;
  put(low - 5, door + 1, "___");
  for (let r = low - 4; r <= low; r++) put(r, door, open ? (r === low ? ":___:" : ":   :") : r === low ? "|___|" : r === low - 2 ? "|.  |" : "|   |");
  const table = colOf(TABLE_X) - 2;
  put(low - 1, table, ".---."); put(low, table, "|"); put(low, table + 4, "|");
  put(low, 41, "[=====)]");
  // The two flights of stairs, a step to a row.
  const s1 = colOf(STAIRS.low.x0);
  put(low, s1 + 1, "|");
  for (let k = 1; k <= 5; k++) put(low - k, s1 + 2 * k, "_|");
  const s2 = colOf(STAIRS.roof.x0);
  put(mid, s2 - 1, "|");
  for (let k = 1; k <= 5; k++) put(mid - k, s2 - 1 - 2 * k, "|_");
  return g.map((row) => row.join(""));
}

// The two ropes it hangs by, up to a nail under the clock: two rows of text,
// the lower one sharing its row with the roof.
function ropeRows() {
  const a = new Array(T_COLS).fill(" "), b = new Array(T_COLS).fill(" "), nail = colOf(NAIL.x);
  // (Short and steep, so they meet the roof clear of the hatch.)
  const upper = " '--..___", lower = "'-.";
  a[nail] = "o";
  for (let k = 1; k < upper.length; k++) { a[nail - k] = upper[k]; a[nail + k] = upper[k]; }
  for (let k = 0; k < lower.length; k++) { b[nail - upper.length - k] = lower[k]; b[nail + upper.length + k] = lower[k]; }
  return [a.join(""), b.join("")];
}

// What one of them is holding or playing with, in text. (A book and a hand
// of cards are part of the reading picture itself.)
function propText(v, now) {
  const f = v.facing < 0 ? -1 : 1, t = textCrew.thing;
  if (v.prop === "chess") return t(v.x + f * 17, v.y - 20, ["_i_"], "#e9edf2");
  if (v.prop === "balls") { let s = ""; const colours = ["#ff7fb0", "#ffd84d", "#6fb6ff"]; for (let i = 0; i < 3; i++) { const a = now / 260 + (i * Math.PI * 2) / 3; s += t(v.x + Math.cos(a) * 10, v.y - 64 + Math.sin(a) * 7, ["o"], colours[i]); } return s; }
  if (v.prop === "blocks") { const high = 1 + Math.min(4, Math.floor(v.t / 1.6)); return t(v.x + f * 17, v.y - high * 6.5, new Array(high).fill("[]"), "#e9edf2"); }
  if (v.prop === "pillow") { const a = -2.3 + 2.9 * ((v.o && v.o.p) || 0); return t(v.x + f * 17 * Math.cos(a), v.y - 38 + 17 * Math.sin(a), ["(=)"], "#e9edf2"); }
  if (v.prop === "cake") return t(v.x + f * 15, v.y - 30, [" i ", "[=]"], "#f3d9b1");
  if (v.prop === "weights") return t(v.x, v.y - 58, ["O---O"], "#c9d3dd");
  return "";
}

// What goes with the thing they are doing together, in text.
function groupText(home, now) {
  const g = home.group, t = textCrew.thing;
  if (!g || g.phase !== "do") return "";
  const u = (now - g.t0) / 1000, ms = g.ids.map((id) => home.members[id]).filter(Boolean);
  if (ms.length < 2) return "";
  const base = floorY(g.floor), xs = ms.map((m) => m.x), lo = Math.min.apply(null, xs), hi = Math.max.apply(null, xs), mid = (lo + hi) / 2;
  const line = (x1, x2, top, text) => textCrew.block(x1, top, [[[text, T_ROPE]]]);
  const cols = (x1, x2) => Math.max(2, Math.round((x2 - x1) / CW));
  if (g.id === "cards" && !ending(g, u, 2.6)) return t(TABLE_X, base - 32.5, ["[][]"], "#e9edf2");
  if (g.id === "catch") {
    const p = (u % 1.8) / 1.8, from = ms[Math.floor(u / 1.8) % 2], to = ms[1 - (Math.floor(u / 1.8) % 2)], k = clamp((p - 0.2) / 0.6, 0, 1);
    return t(from.x + (to.x - from.x) * k, base - 44 - Math.sin(k * Math.PI) * 26, ["o"], "#ff7fb0");
  }
  if (g.id === "pillows") { let s = ""; for (let i = 0; i < 6; i++) { const a = u * 2 + i * 1.05; s += t(mid + Math.cos(a) * (12 + i * 3), base - 44 + Math.sin(a) * 14, [i % 2 ? "'" : ","], "#ffffff"); } return s; }
  if (g.id === "dance") { let s = ""; for (let i = 0; i < 3; i++) s += t(mid - 30 + i * 30 + Math.sin(u * 2 + i) * 4, base - 60 - ((u * 16 + i * 7) % 20), ["d"], "#ffd84d"); return s; }
  if (g.id === "tugofwar" && !ending(g, u, 1.6)) return line(lo - 8, hi + 8, base - 39, "-".repeat(cols(lo - 8, hi + 8))) + t(mid, base - 32.5, ["|"], "#ff5a5a");
  if (g.id === "ballfight") {
    let s = "";
    ms.forEach((m, k) => {
      const p = ((u + k * 0.37) % 1.5) / 1.5, to = ms[k % 2 ? 0 : 1];
      if (p > 0.2 && p < 0.8) { const q = (p - 0.2) / 0.6; s += t(m.x + (to.x - m.x) * q, base - 40 - Math.sin(q * Math.PI) * 18, ["*"], "#ffffff"); }
    });
    return s;
  }
  if (g.id === "jumprope") {
    // The rope is over their heads, at their hands, or under their feet.
    const sn = Math.sin(u * 5), x1 = lo + 12, x2 = hi - 12, n = cols(x1, x2);
    if (sn > 0.33) return line(x1, x2, base - 13, "\\" + "_".repeat(n - 2) + "/");
    if (sn < -0.33) return line(x1, x2, base - 65, "." + "-".repeat(n - 2) + ".");
    return line(x1, x2, base - 39, "-".repeat(n));
  }
  if (g.id === "keepup") { const b = balloonAt(ms, u, base); return t(b.x, b.y, ["O"], "#ff7fb0"); }
  return "";
}

// The house with everyone who is in it, as blocks of text.
function textOf(home, now) {
  let s = textCrew.block(0, T_TOP - 13, ropeRows().map((l) => [[l, T_ROPE]]));
  s += textCrew.block(0, T_TOP, houseGrid(home, now).map((l) => [[l, T_LINE]]));
  // What has been chalked on the board so far.
  const board = rowAt(UPPER), marks = [[board - 3, 41, "/\\"], [board - 3, 45, "x"], [board - 2, 42, "~~"], [board - 2, 45, ">"]];
  for (let i = 0; i < Math.min(home.doodle, marks.length); i++) s += textCrew.block(marks[i][1] * CW, T_TOP + marks[i][0] * 13, [[[marks[i][2], T_CHALK]]]);
  s += groupText(home, now);
  // Those further left are drawn first.
  inside(home).map((id) => viewOf(home.members[id], now)).sort((a, b) => a.x - b.x).forEach((v) => {
    const who = byId(v.id);
    // One or two of them are never quite still, even standing.
    const y = who.bounce && v.pose === "stand" ? v.y - Math.abs(Math.sin(now / 170)) * 2.2 : v.y;
    s += textCrew.person(v.x, y, { name: v.pose, t: v.t, facing: v.facing, colour: who.colour, look: who.text, say: v.say, rot: v.rot });
    s += propText(v, now);
  });
  return s;
}

export const houseRules = {
  HOUSE_ROWS, BOX_W, BOX_H, NAIL, LEFT, RIGHT, ROOF, UPPER, GROUND, HATCH, STAIRS, SPOTS, BED_H, ROOM_L, ROOM_R, ACTS, COMMON, GATHER_S, TALK_S, GROUPS, TABLE_X,
  floorY, newMember, newHome, inside, choose, begin, moveToward, stepMember, startPlan, stepHome, comeIn, viewOf, houseSvg, propSvg, svg,
  freeOnes, startGroup, endGroup, stepGroup, groupSvg,
  houseGrid, ropeRows, propText, groupText, textOf, rowAt, colOf,
  SPILL_AT, SETTLE_AT, HEAP, tip, memberAt, takeOut, startle, greet, react, tickle, highFive, duck, chase, lull, onHatch, lock, asleep, wake, bounce, spin, nearest,
};

// ---------------------------------------------------------------- the page
let host = null, box = null, art = null, lastArt = null;

export const house = {
  rules: houseRules,
  start(root) {
    house.stop();
    host = root;
    box = document.createElement("div");
    box.style.cssText = "position:relative;width:" + BOX_W + "px;height:" + BOX_H + "px;transform-origin:" + NAIL.x + "px " + NAIL.y + "px;";
    art = document.createElement("div");
    art.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;";
    box.appendChild(art);
    host.appendChild(box);
    lastArt = null;
  },
  // tilt: how far it has swung on its ropes, in degrees.
  draw(home, now, tilt) {
    if (!box) return;
    const turn = "rotate(" + Math.round((tilt || 0) * 100) / 100 + "deg)";
    if (box.style.transform !== turn) box.style.transform = turn;
    const pic = textOf(home, now);          // (it was a line drawing: see svg above)
    if (pic !== lastArt) { art.innerHTML = pic; lastArt = pic; }
  },
  shown: () => !!box,
  stop() {
    if (host && box) host.removeChild(box);
    host = box = art = null;
  },
  peek: () => ({ box, art, lastArt }),
};
