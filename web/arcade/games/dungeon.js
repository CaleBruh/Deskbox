// Dungeon: a small cave crawl made of text, played a turn at a time.
//
// You are the @. Each floor is a handful of rooms joined by corridors, and
// somewhere on it are the stairs down (>). The letters are creatures: walk
// into one to hit it. They only move when you do, so take your time. Pick
// up gold ($) and potions (!); drink a potion when you are hurt. Deeper
// floors have tougher creatures and more gold. You only see the room you
// are in; places you have been are remembered, drawn faint.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen, meterText } from "../screen.js";
import { load, save } from "../storage.js";
import { fresh } from "../random.js";

const SAVE_BEST = "dungeonBest_v1";      // the deepest floor and the most gold
const SAVE_RUN = "dungeonRun_v1";        // the whole run in progress

// ------------------------------------------------------------------ rules
const WIDE = 50, HIGH = 18;              // a floor, in cells
const ROCK = "#", FLOOR = ".";
const START_HP = 20, MOST_HP = 999;
const FLOOR_HP = 2, FLOOR_HEAL = 4;      // each new floor: a little tougher, a little rest
const POTION_HEAL = 10, MOST_POTIONS = 9;
const HIT_LO = 2, HIT_HI = 4;            // what your own blow does, before any strength
const STRONGER_EVERY = 3;                // floors for each extra point of strength
const YOU_HIT = 0.9, THEY_HIT = 0.75;    // the chance a blow lands
const MOST_FLOOR = 999, MOST_GOLD = 99999;
const STEPS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

// The creatures, weakest first. from: the first floor they are met on.
// slow: moves every other turn. wild: wanders about instead of coming
// straight for you.
const KINDS = [
  { ch: "g", name: "glow grub", hp: 3, lo: 1, hi: 2, from: 1, slow: true },
  { ch: "n", name: "tunnel newt", hp: 5, lo: 1, hi: 3, from: 1 },
  { ch: "i", name: "dust imp", hp: 4, lo: 1, hi: 3, from: 2, wild: true },
  { ch: "c", name: "rust crab", hp: 9, lo: 2, hi: 4, from: 3 },
  { ch: "o", name: "stone owl", hp: 8, lo: 2, hi: 5, from: 5, wild: true },
  { ch: "L", name: "pit lurker", hp: 14, lo: 3, hi: 6, from: 7 },
  { ch: "H", name: "ember hound", hp: 16, lo: 4, hi: 8, from: 9 },
  { ch: "G", name: "cave giant", hp: 26, lo: 5, hi: 10, from: 12 },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const strengthAt = (depth) => Math.floor((depth - 1) / STRONGER_EVERY);
const maxHpAt = (depth) => Math.min(MOST_HP, START_HP + FLOOR_HP * (depth - 1));

// How tough a kind of creature is on a floor: the deeper below where it is
// first met, the tougher, so the last kind keeps getting worse for ever.
function statsOf(k, depth) {
  const kind = KINDS[k], below = Math.max(0, depth - kind.from);
  return { hp: Math.min(999, kind.hp + Math.floor(below / 2)), lo: kind.lo + Math.floor(below / 6), hi: Math.min(999, kind.hi + Math.floor(below / 3)) };
}

// Which kinds live on a floor: the three newest that have turned up by then.
function kindsAt(depth) {
  const list = [];
  KINDS.forEach((kind, k) => { if (kind.from <= depth) list.push(k); });
  return list.slice(-3);
}

const isFloor = (map, x, y) => x >= 0 && x < WIDE && y >= 0 && y < HIGH && map[y][x] === FLOOR;

// How many steps it is from one cell to every other, walking on floor
// only. A list with one number for each cell (row by row), -1 for cells
// that cannot be reached.
function distances(map, fromX, fromY) {
  const dist = new Array(WIDE * HIGH).fill(-1), queue = [fromY * WIDE + fromX];
  dist[queue[0]] = 0;
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q], x = c % WIDE, y = (c - x) / WIDE;
    if (x > 0 && dist[c - 1] < 0 && map[y][x - 1] === FLOOR) { dist[c - 1] = dist[c] + 1; queue.push(c - 1); }
    if (x < WIDE - 1 && dist[c + 1] < 0 && map[y][x + 1] === FLOOR) { dist[c + 1] = dist[c] + 1; queue.push(c + 1); }
    if (y > 0 && dist[c - WIDE] < 0 && map[y - 1][x] === FLOOR) { dist[c - WIDE] = dist[c] + 1; queue.push(c - WIDE); }
    if (y < HIGH - 1 && dist[c + WIDE] < 0 && map[y + 1][x] === FLOOR) { dist[c + WIDE] = dist[c] + 1; queue.push(c + WIDE); }
  }
  return dist;
}

// A new floor: rooms dug out of solid rock, corridors between them, then
// the stairs, the gold, the potions and the creatures.
function newFloor(depth, rng) {
  const cells = [];
  for (let y = 0; y < HIGH; y++) cells.push(new Array(WIDE).fill(ROCK));
  // Rooms: tried at random places, kept if they do not touch another.
  const rooms = [], want = 6 + rng.int(3);
  for (let tries = 0; tries < 300 && rooms.length < want; tries++) {
    const w = 4 + rng.int(8), h = 3 + rng.int(3);
    const x = 1 + rng.int(WIDE - w - 1), y = 1 + rng.int(HIGH - h - 1);
    if (rooms.some((r) => x <= r.x + r.w + 1 && r.x <= x + w + 1 && y <= r.y + r.h + 1 && r.y <= y + h + 1)) continue;
    rooms.push({ x, y, w, h });
  }
  rooms.sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
  rooms.forEach((r) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) cells[y][x] = FLOOR; });
  // Corridors: each room is joined to the next one along, with one bend.
  // A few more are dug so there is sometimes another way round.
  const mid = (r) => ({ x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) });
  const dig = (a, b) => {
    const acrossFirst = rng.int(2) === 0, bendX = acrossFirst ? b.x : a.x, bendY = acrossFirst ? a.y : b.y;
    for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) cells[acrossFirst ? a.y : b.y][x] = FLOOR;
    for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) cells[y][bendX] = FLOOR;
    cells[bendY][bendX] = FLOOR;
  };
  for (let i = 0; i + 1 < rooms.length; i++) dig(mid(rooms[i]), mid(rooms[i + 1]));
  for (let i = 0; i + 2 < rooms.length; i++) if (rng.next() < 0.3) dig(mid(rooms[i]), mid(rooms[i + 2]));
  const map = cells.map((row) => row.join(""));

  // You start in the middle of the first room. The stairs are in the room
  // that is the longest walk away.
  const start = mid(rooms[0]), dist = distances(map, start.x, start.y);
  let far = rooms[0];
  rooms.forEach((r) => { const m = mid(r), f = mid(far); if (dist[m.y * WIDE + m.x] > dist[f.y * WIDE + f.x]) far = r; });
  const taken = {};
  taken[start.x + "," + start.y] = true;
  // A free cell inside a room (not the first room, if there is another).
  const spot = (inRooms) => {
    for (let tries = 0; tries < 200; tries++) {
      const r = rng.pick(inRooms), x = r.x + rng.int(r.w), y = r.y + rng.int(r.h);
      if (!taken[x + "," + y]) { taken[x + "," + y] = true; return { x, y }; }
    }
    return null;
  };
  const stairs = spot([far]);
  const items = [];
  const golds = 3 + rng.int(3) + Math.min(3, Math.floor(depth / 4)), potions = 1 + (rng.next() < 0.45 ? 1 : 0);
  for (let i = 0; i < golds; i++) { const p = spot(rooms); if (p) items.push({ x: p.x, y: p.y, kind: "gold", amount: 2 + rng.int(6) + depth * (1 + rng.int(3)) }); }
  for (let i = 0; i < potions; i++) { const p = spot(rooms); if (p) items.push({ x: p.x, y: p.y, kind: "potion", amount: 1 }); }
  const monsters = [], others = rooms.length > 1 ? rooms.slice(1) : rooms, kinds = kindsAt(depth);
  const count = Math.min(10, 3 + Math.floor(depth * 0.6) + rng.int(2));
  for (let i = 0; i < count; i++) {
    const p = spot(others), k = rng.pick(kinds);
    if (p && Math.abs(p.x - start.x) + Math.abs(p.y - start.y) > 1) monsters.push({ x: p.x, y: p.y, k, hp: statsOf(k, depth).hp, awake: false });
  }
  return { map, rooms, start, stairs, items, monsters };
}

// The room a cell is inside, or null (a corridor).
function roomAt(run, x, y) {
  return run.rooms.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) || null;
}

// Can you see a cell from where you stand? You see the whole room you are
// in, walls and all, and whatever is right next to you.
function visible(run, x, y) {
  if (Math.abs(x - run.x) <= 1 && Math.abs(y - run.y) <= 1) return true;
  const r = roomAt(run, run.x, run.y);
  return !!r && x >= r.x - 1 && x <= r.x + r.w && y >= r.y - 1 && y <= r.y + r.h;
}

// Remember everything you can see now.
function look(run) {
  const r = roomAt(run, run.x, run.y);
  const x0 = r ? r.x - 1 : run.x - 1, x1 = r ? r.x + r.w : run.x + 1, y0 = r ? r.y - 1 : run.y - 1, y1 = r ? r.y + r.h : run.y + 1;
  const mark = (ax, bx, ay, by) => {
    for (let y = Math.max(0, ay); y <= Math.min(HIGH - 1, by); y++) {
      const row = run.seen[y], a = Math.max(0, ax), b = Math.min(WIDE - 1, bx);
      if (row.slice(a, b + 1).indexOf("0") >= 0) run.seen[y] = row.slice(0, a) + "1".repeat(b - a + 1) + row.slice(b + 1);
    }
  };
  mark(x0, x1, y0, y1);
}

const monsterAt = (run, x, y) => run.monsters.find((m) => m.x === x && m.y === y) || null;
const itemAt = (run, x, y) => run.items.find((it) => it.x === x && it.y === y) || null;
const onStairs = (run) => run.x === run.stairs.x && run.y === run.stairs.y;

// Arrive on a floor.
function enterFloor(run, depth, rng) {
  const f = newFloor(depth, rng);
  run.depth = depth;
  run.map = f.map; run.rooms = f.rooms; run.stairs = f.stairs; run.items = f.items; run.monsters = f.monsters;
  run.x = f.start.x; run.y = f.start.y;
  run.seen = f.map.map(() => "0".repeat(WIDE));
  look(run);
}

function newRun(rng) {
  const run = { state: "play", depth: 1, hp: START_HP, maxHp: START_HP, gold: 0, potions: 1, turns: 0, kills: 0, msg: "find the stairs down (>). walk into creatures", by: "" };
  enterFloor(run, 1, rng);
  return run;
}

// The creatures take their turn. says: what happened, to be shown.
function monstersTurn(run, rng, says) {
  let dist = null, harm = 0, missed = 0, last = "";
  run.monsters.forEach((m) => {
    if (run.hp <= 0) return;
    const kind = KINDS[m.k];
    // A creature sleeps until you come into view.
    if (!m.awake) { if (visible(run, m.x, m.y)) m.awake = true; return; }
    if (kind.slow && run.turns % 2 === 1) return;
    if (Math.abs(m.x - run.x) + Math.abs(m.y - run.y) === 1) {
      last = kind.name;
      if (rng.next() < THEY_HIT) {
        const s = statsOf(m.k, run.depth), blow = s.lo + rng.int(s.hi - s.lo + 1);
        harm += blow;
        run.hp -= blow;
        if (run.hp <= 0) { run.hp = 0; run.state = "dead"; run.by = kind.name; }
      } else missed++;
      return;
    }
    // Otherwise it moves: a step nearer to you, or (if it is a wild one,
    // now and then) any step at all.
    if (!dist) dist = distances(run.map, run.x, run.y);
    const ways = [];
    Object.keys(STEPS).forEach((d) => {
      const x = m.x + STEPS[d][0], y = m.y + STEPS[d][1];
      if (isFloor(run.map, x, y) && !monsterAt(run, x, y) && !(x === run.x && y === run.y)) ways.push({ x, y, far: dist[y * WIDE + x] });
    });
    if (!ways.length) return;
    let to = null;
    if (kind.wild && rng.next() < 0.35) to = rng.pick(ways);
    else {
      const here = dist[m.y * WIDE + m.x];
      ways.forEach((w) => { if (w.far >= 0 && (here < 0 || w.far < here) && (!to || w.far < to.far)) to = w; });
    }
    if (to) { m.x = to.x; m.y = to.y; }
  });
  if (harm > 0) says.push("you take " + harm);
  else if (missed > 1) says.push("they miss you");
  else if (missed === 1) says.push("the " + last + " misses");
}

// One thing you do: "up", "down", "left", "right", "drink" or "descend".
// Gives true if it used a turn (then the creatures have had theirs).
function act(run, what, rng) {
  if (run.state !== "play") return false;
  const says = [], step = STEPS[what];
  if (step) {
    const x = run.x + step[0], y = run.y + step[1], m = monsterAt(run, x, y);
    if (m) {
      // Walking into a creature is a blow at it.
      const name = KINDS[m.k].name;
      m.awake = true;
      if (rng.next() < YOU_HIT) {
        const blow = HIT_LO + rng.int(HIT_HI - HIT_LO + 1) + strengthAt(run.depth);
        m.hp -= blow;
        if (m.hp <= 0) { run.monsters.splice(run.monsters.indexOf(m), 1); run.kills++; says.push("you kill the " + name); }
        else says.push("you hit the " + name + ": " + blow);
      } else says.push("you miss the " + name);
    } else if (!isFloor(run.map, x, y)) { run.msg = "solid rock that way"; return false; }
    else {
      run.x = x; run.y = y;
      const it = itemAt(run, x, y);
      if (it && it.kind === "gold") {
        run.gold = Math.min(MOST_GOLD, run.gold + it.amount);
        says.push("you find " + it.amount + " gold");
        run.items.splice(run.items.indexOf(it), 1);
      } else if (it && run.potions < MOST_POTIONS) {
        run.potions++;
        says.push("you find a potion");
        run.items.splice(run.items.indexOf(it), 1);
      } else if (it) says.push("a potion, but you can carry no more");
      else if (onStairs(run)) says.push("stairs down: press Enter");
    }
  } else if (what === "drink") {
    if (run.potions < 1) { run.msg = "you have no potion"; return false; }
    if (run.hp >= run.maxHp) { run.msg = "you are not hurt"; return false; }
    const heal = Math.min(POTION_HEAL, run.maxHp - run.hp);
    run.potions--;
    run.hp += heal;
    says.push("you drink a potion: +" + heal);
  } else if (what === "descend") {
    if (!onStairs(run)) { run.msg = "there are no stairs here"; return false; }
    // Down a floor. No creature follows, and nobody gets a turn.
    const depth = Math.min(MOST_FLOOR, run.depth + 1), stronger = strengthAt(depth) > strengthAt(run.depth);
    run.maxHp = Math.max(run.maxHp, maxHpAt(depth));
    run.hp = Math.min(run.maxHp, run.hp + FLOOR_HEAL);
    run.turns++;
    enterFloor(run, depth, rng);
    run.msg = "down to floor " + depth + (stronger ? ". you feel stronger" : "");
    return true;
  } else return false;
  run.turns++;
  look(run);
  monstersTurn(run, rng, says);
  run.msg = says.join(". ");
  return true;
}

// The best so far: the deepest floor and the most gold, made safe to use.
function tidyBest(saved) {
  const whole = (v, hi) => (Number.isInteger(v) && v >= 0 && v <= hi ? v : 0);
  return { floor: whole(saved && saved.floor, MOST_FLOOR), gold: whole(saved && saved.gold, MOST_GOLD) };
}

// A saved run made safe to use (or null if it cannot be).
function tidyRun(saved) {
  if (!saved || typeof saved !== "object" || saved.state !== "play") return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const rowsOk = (rows, chars) => Array.isArray(rows) && rows.length === HIGH && rows.every((r) => typeof r === "string" && r.length === WIDE && chars.test(r));
  if (!whole(saved.depth, 1, MOST_FLOOR) || !whole(saved.maxHp, START_HP, MOST_HP) || !whole(saved.hp, 1, saved.maxHp)) return null;
  if (!whole(saved.gold, 0, MOST_GOLD) || !whole(saved.potions, 0, MOST_POTIONS)) return null;
  if (!rowsOk(saved.map, /^[#.]+$/) || !rowsOk(saved.seen, /^[01]+$/)) return null;
  const map = saved.map.slice();
  // The edge must be solid rock, so that nothing can walk off the floor.
  if (map[0].indexOf(FLOOR) >= 0 || map[HIGH - 1].indexOf(FLOOR) >= 0 || map.some((r) => r[0] === FLOOR || r[WIDE - 1] === FLOOR)) return null;
  const onFloor = (p) => !!p && whole(p.x, 0, WIDE - 1) && whole(p.y, 0, HIGH - 1) && map[p.y][p.x] === FLOOR;
  if (!onFloor(saved) || !onFloor(saved.stairs)) return null;
  if (distances(map, saved.x, saved.y)[saved.stairs.y * WIDE + saved.stairs.x] < 0) return null;    // the stairs must be reachable
  if (!Array.isArray(saved.rooms) || saved.rooms.length < 1 || saved.rooms.length > 12) return null;
  const rooms = [];
  for (const r of saved.rooms) {
    if (!r || !whole(r.x, 1, WIDE - 2) || !whole(r.y, 1, HIGH - 2) || !whole(r.w, 1, WIDE - 2) || !whole(r.h, 1, HIGH - 2) || r.x + r.w > WIDE - 1 || r.y + r.h > HIGH - 1) return null;
    rooms.push({ x: r.x, y: r.y, w: r.w, h: r.h });
  }
  if (!Array.isArray(saved.items) || saved.items.length > 40 || !Array.isArray(saved.monsters) || saved.monsters.length > 40) return null;
  const used = {}, items = [], monsters = [];
  used[saved.x + "," + saved.y] = true;
  for (const it of saved.items) {
    if (!onFloor(it) || (it.kind !== "gold" && it.kind !== "potion") || !whole(it.amount, 1, 9999) || used["i" + it.x + "," + it.y]) return null;
    if (it.x === saved.stairs.x && it.y === saved.stairs.y) return null;
    used["i" + it.x + "," + it.y] = true;
    items.push({ x: it.x, y: it.y, kind: it.kind, amount: it.kind === "gold" ? it.amount : 1 });
  }
  for (const m of saved.monsters) {
    if (!onFloor(m) || !whole(m.k, 0, KINDS.length - 1) || !whole(m.hp, 1, 999) || used[m.x + "," + m.y]) return null;
    used[m.x + "," + m.y] = true;
    monsters.push({ x: m.x, y: m.y, k: m.k, hp: m.hp, awake: m.awake === true });
  }
  const msg = typeof saved.msg === "string" && /^[ -~]{0,50}$/.test(saved.msg) ? saved.msg : "";
  return {
    state: "play", depth: saved.depth, hp: saved.hp, maxHp: saved.maxHp, gold: saved.gold, potions: saved.potions,
    turns: whole(saved.turns, 0, 1e9) ? saved.turns : 0, kills: whole(saved.kills, 0, 1e9) ? saved.kills : 0, msg, by: "",
    map, rooms, stairs: { x: saved.stairs.x, y: saved.stairs.y }, items, monsters, x: saved.x, y: saved.y, seen: saved.seen.slice(),
  };
}

// A simple player, for the tests. It drinks when it is badly hurt, hits
// whatever is next to it, walks to the nearest thing worth having or the
// nearest place it has not seen, and takes the stairs when the floor has
// nothing more to show. It gives back what to do next (see act).
function pilot(run) {
  if (run.state !== "play") return null;
  if (run.potions > 0 && run.hp <= Math.max(6, run.maxHp * 0.4)) return "drink";
  let prey = null, hit = null;
  Object.keys(STEPS).forEach((d) => {
    const m = monsterAt(run, run.x + STEPS[d][0], run.y + STEPS[d][1]);
    if (m && (!prey || m.hp < prey.hp)) { prey = m; hit = d; }
  });
  if (hit) return hit;
  // Search outwards over the floor it has seen. It stops at the first cell
  // that has something to pick up, or that it has not seen yet.
  const first = new Array(WIDE * HIGH).fill(null), queue = [run.y * WIDE + run.x];
  first[queue[0]] = "here";
  let found = null;
  const want = (x, y) => run.seen[y][x] === "0" || (!!itemAt(run, x, y) && !(itemAt(run, x, y).kind === "potion" && run.potions >= MOST_POTIONS));
  for (let q = 0; q < queue.length && !found; q++) {
    const c = queue[q], cx = c % WIDE, cy = (c - cx) / WIDE;
    for (const d of Object.keys(STEPS)) {
      const x = cx + STEPS[d][0], y = cy + STEPS[d][1], to = y * WIDE + x;
      if (!isFloor(run.map, x, y) || first[to] !== null) continue;
      first[to] = first[c] === "here" ? d : first[c];        // the first step of the way there
      if (want(x, y)) { found = first[to]; break; }
      queue.push(to);
    }
  }
  if (found) return found;
  if (onStairs(run)) return "descend";
  // Nothing left to see: walk to the stairs.
  const dist = distances(run.map, run.stairs.x, run.stairs.y), here = dist[run.y * WIDE + run.x];
  for (const d of Object.keys(STEPS)) {
    const x = run.x + STEPS[d][0], y = run.y + STEPS[d][1];
    if (isFloor(run.map, x, y) && dist[y * WIDE + x] >= 0 && dist[y * WIDE + x] < here) return d;
  }
  return null;
}

export const rules = {
  WIDE, HIGH, ROCK, FLOOR, START_HP, MOST_HP, FLOOR_HP, FLOOR_HEAL, POTION_HEAL, MOST_POTIONS, HIT_LO, HIT_HI, STRONGER_EVERY, YOU_HIT, THEY_HIT, MOST_FLOOR, MOST_GOLD, STEPS, KINDS,
  strengthAt, maxHpAt, statsOf, kindsAt, isFloor, distances, newFloor, roomAt, visible, look, monsterAt, itemAt, onStairs, enterFloor, newRun, monstersTurn, act, tidyBest, tidyRun, pilot,
};

// ---------------------------------------------------------------- drawing
const ROWS = 22;
const ROW_FACTS = 1, MAP_TOP = 2;        // rows 2 to 19 are the floor
const ROW_SAYS = 20, ROW_BUTTONS = 21;
const WALL = "#8a97a8", GOLD = "#ffd84d", POTION = "#d58cff", STAIRS = "#9be27a", BEAST = "#ff9a4d", YOU = "#ffffff", HURT = "#ff6470", GOOD = "#9be27a";
const AGAIN_AFTER_MS = 500;
// What each key does. Arrows or W A S D walk; Space or Q drinks; Enter or E
// takes the stairs.
const CONTROLS = { up: "up", w: "up", down: "down", s: "down", left: "left", a: "left", right: "right", d: "right", space: "drink", q: "drink", enter: "descend", e: "descend" };
const ITEM_CH = { gold: "$", potion: "!" };

let screen = null, rng = null;
let run = null;
let view = null;
let best = { floor: 0, gold: 0 };

// Keep the best floor and the most gold as soon as they are beaten, so a
// run that is never finished still counts.
function noteBest() {
  if (run.depth <= best.floor && run.gold <= best.gold) return;
  best = { floor: Math.max(best.floor, run.depth), gold: Math.max(best.gold, run.gold) };
  save(SAVE_BEST, best);
}

function begin() {
  run = newRun(rng);
  noteBest();
  save(SAVE_RUN, run);
}

// Do one thing, then see what came of it.
function doIt(what, now) {
  if (view.paused || !what) return;
  if (run.state === "dead") {
    // A new run. Not straight after dying, so a key still held does not
    // skip what happened.
    if ((what === "drink" || what === "descend" || what === "new") && now - view.deadAt >= AGAIN_AFTER_MS) begin();
    return;
  }
  if (what === "new") return;
  const floorWas = run.depth;
  act(run, what, rng);
  noteBest();
  if (run.state === "dead") { view.deadAt = now; save(SAVE_RUN, null); }
  else if (run.depth !== floorWas) save(SAVE_RUN, run);
}

function draw() {
  if (!screen) return;
  screen.clear();
  screen.line(0, "DUNGEON", "floor " + run.depth + "   best floor " + best.floor + ", " + best.gold + " gold");
  const low = run.hp <= run.maxHp * 0.3;
  screen.put(0, ROW_FACTS, "hp " + run.hp + "/" + run.maxHp, low ? HURT : false);
  screen.put(12, ROW_FACTS, meterText((100 * run.hp) / run.maxHp, 10), low ? HURT : false);
  screen.put(24, ROW_FACTS, "gold " + run.gold, GOLD);
  screen.put(36, ROW_FACTS, "potions " + run.potions, run.potions ? POTION : true);

  // The floor: only what has been seen. What is in view now is bright;
  // what is only remembered is faint.
  for (let y = 0; y < HIGH; y++) {
    for (let x = 0; x < WIDE; x++) {
      if (run.seen[y][x] !== "1") continue;
      const lit = visible(run, x, y), rock = run.map[y][x] === ROCK;
      screen.put(x, MAP_TOP + y, rock ? "#" : ".", lit ? (rock ? WALL : false) : true);
    }
  }
  const shown = (p) => run.seen[p.y][p.x] === "1";
  if (shown(run.stairs)) screen.put(run.stairs.x, MAP_TOP + run.stairs.y, ">", visible(run, run.stairs.x, run.stairs.y) ? STAIRS : true);
  run.items.forEach((it) => { if (shown(it)) screen.put(it.x, MAP_TOP + it.y, ITEM_CH[it.kind], visible(run, it.x, it.y) ? (it.kind === "gold" ? GOLD : POTION) : true); });
  run.monsters.forEach((m) => { if (visible(run, m.x, m.y)) screen.put(m.x, MAP_TOP + m.y, KINDS[m.k].ch, BEAST); });
  screen.put(run.x, MAP_TOP + run.y, run.state === "dead" ? "x" : "@", run.state === "dead" ? HURT : YOU);
  // A click on the floor is a step that way.
  screen.area("map", 0, MAP_TOP, WIDE, HIGH);

  let says = run.msg, tint = false;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (run.state === "dead") { says = "the " + run.by + " got you on floor " + run.depth + ". " + run.gold + " gold"; tint = HURT; }
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), tint);

  let col = 0;
  const button = (name, text) => { screen.button(name, col, ROW_BUTTONS, "[" + text + "]"); col += text.length + 3; };
  if (run.state === "dead") button("new", "new run");
  else {
    if (run.potions > 0 && run.hp < run.maxHp) button("drink", "drink");
    if (onStairs(run)) button("descend", "go down");
  }
  const help = run.state === "dead" ? "Space: a new run" : "arrows walk, Space drinks";
  screen.put(screen.cols - help.length, ROW_BUTTONS, help, true);
  screen.flush();
}

export const dungeon = {
  id: "dungeon",
  title: "Dungeon",
  rows: ROWS,
  rules,

  start(root) {
    rng = fresh();
    best = tidyBest(load(SAVE_BEST, null));
    view = { paused: false, deadAt: 0, held: {} };
    // A run that was left part-way comes back just as it was.
    run = tidyRun(load(SAVE_RUN, null));
    if (run) noteBest(); else begin();
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => {
      const now = Date.now();
      if (name === "map" && run.state === "play") {
        // Step towards the cell that was clicked.
        const dx = col - run.x, dy = row - MAP_TOP - run.y;
        if (dx || dy) doIt(Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down", now);
      } else if (name === "map") doIt("new", now);
      else if (name) doIt(name, now);
      draw();
    });
    // Nothing moves unless you do, so there is no timer at all.
    draw();
  },

  stop() {
    // Keep the whole run, so it can be carried on next time.
    if (run && view) save(SAVE_RUN, run.state === "play" ? run : null);
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. Nothing was moving anyway: the run is saved, and
  // keys do nothing until you are back.
  pause() {
    if (!screen || view.paused) return;
    view.paused = true;
    view.held = {};
    if (run.state === "play") save(SAVE_RUN, run);
    draw();
  },

  resume() {
    if (!screen || !view.paused) return;
    view.paused = false;
    view.held = {};
    draw();
  },

  // A held arrow keeps walking. Drinking and the stairs take a new press
  // each time, so holding the key down does not waste potions.
  key(name) {
    if (!screen || view.paused) return;
    const what = CONTROLS[name];
    if (what) {
      const newPress = !view.held[name];
      view.held[name] = true;
      if (STEPS[what] ? run.state === "play" : newPress) doIt(what, Date.now());
    }
    draw();
  },

  keyUp(name) {
    if (view) delete view.held[name];
  },

  // There is no timer, so a tick only draws.
  peek: () => ({ run, view, screen, tick: draw, timer: null, best }),
};
