// Disk Miner: an idle game made of text, driven by this Mac's real numbers.
//
// The grid is a map of your real disk: the fuller the disk, the more blocks
// of rock there are to drill, and the gaps are your free space. A drill
// works through one "platter" of blocks at a time, whether the game is open
// or not, and each block it breaks pays a few bytes. When a platter is
// cleared the drill waits for you to lower it again, to any depth you have
// opened: deeper platters take longer and pay more.
//
// Three more real numbers change the game:
//   how long the Mac has been on   the drill is warm: +5% a day, to +100%
//   how busy the Mac is            +10% for each 1.0 of load, to +50%
//   how much disk space is free    one gem for every 2 GB free (2 to 12)
// The drill only runs while the Mac is on: if the Mac was restarted while
// you were away, only the time since it came back on is counted.
//
// The first half of this file is the rules: plain sums with no drawing, so
// they can be tested. The second half draws the game and handles input.
import { createScreen } from "../screen.js";
import { load, save } from "../storage.js";
import { readMac } from "../files.js";

const SAVE = "diskMiner_v1";

// ------------------------------------------------------------------ rules
const WIDE = 50, DEEP = 5, CELLS = WIDE * DEEP;   // the map of the disk
const MOST_DEPTH = 24;

// How much work a block takes at a depth, and what it pays. Each depth is
// two and a half times harder than the last and pays a little more than
// that, so deeper is better if you have the time to wait for it.
const hardness = (d) => 2 * Math.pow(2.5, d);
const blockValue = (s, d) => Math.max(1, Math.round(3 * Math.pow(2.75, d) * (1 + 0.2 * s.sorter)));
const gemBlocks = (s) => 10 + 5 * s.lamp;         // a gem pays as much as this many blocks

// What bytes can buy. first: what the first one costs. grows: how many
// times dearer each next one is. most: how many you can have.
// (Tuned with a simulation; the pace is given under RANKS.)
const SHOP = [
  { id: "drills", name: "another drill", first: 40, grows: 1.8, most: 40 },
  { id: "bit", name: "harder bit", does: "drills 25% faster", first: 150, grows: 3.1, most: 20 },
  { id: "sorter", name: "ore sorter", does: "worth 20% more", first: 200, grows: 3.05, most: 20 },
  { id: "lamp", name: "gem lamp", does: "gems worth 5 more", first: 500, grows: 8, most: 10 },
];

// What you have mined, by what it would fill.
const RANKS = [
  { from: 0, name: "punch card" },
  { from: 1000, name: "floppy disk" },
  { from: 500e3, name: "compact disc" },
  { from: 100e6, name: "hard drive" },
  { from: 10e9, name: "server rack" },
  { from: 250e9, name: "data centre" },
];
// (From a simulation of one look every twelve hours on a Mac that has been
// on for ten days: a compact disc on about day four, a server rack in about
// ten days, a data centre in about a month. Looking in every hour comes to
// much the same, because the drill never stops while there is rock.)

// ---- the Mac's real numbers
const NO_MAC = { boot: 0, load: 0, used: 0.8, freeGB: 10, at: 0 };

// Read the three lines the Mac gives (see readMac in files.js). Gives only
// the numbers it could find.
function readingOf(text) {
  const out = {}, t = String(text || "");
  const boot = /sec = (\d+)/.exec(t);
  if (boot) out.boot = Number(boot[1]);
  const busy = /\{ ([\d.,]+) ([\d.,]+) ([\d.,]+) \}/.exec(t);
  if (busy) { const v = Number(busy[2].replace(",", ".")); if (isFinite(v)) out.load = v; }
  const disk = /^\S+\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%/m.exec(t);
  if (disk && Number(disk[1]) > 0) {
    const total = Number(disk[1]), free = Math.min(total, Number(disk[3]));
    out.used = 1 - free / total;
    out.freeGB = (free * 1024) / 1e9;
  }
  return out;
}
function takeReading(s, reading, now) {
  let any = false;
  ["boot", "load", "used", "freeGB"].forEach((k) => { if (typeof reading[k] === "number" && isFinite(reading[k]) && reading[k] >= 0) { s.mac[k] = reading[k]; any = true; } });
  if (any) s.mac.at = now;
  return any;
}

const upDays = (mac, now) => (mac.boot > 0 && mac.boot * 1000 <= now ? (now - mac.boot * 1000) / 86400000 : 0);
const upBonus = (mac, now) => 1 + Math.min(1, upDays(mac, now) / 20);
const busyBonus = (mac) => 1 + Math.min(0.5, Math.max(0, mac.load) * 0.1);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Blocks of rock on a platter (gems included), and how many are gems.
const rocksFor = (mac) => CELLS - clamp(Math.round(CELLS * (1 - mac.used)), 10, 150);
const gemsFor = (mac) => clamp(Math.round(mac.freeGB / 2), 2, 12);

// Work the drill does each second.
const power = (s, now) => s.drills * Math.pow(1.25, s.bit) * upBonus(s.mac, now) * busyBonus(s.mac);

// ---- a platter
// A small generator of numbers that look random but are the same every
// time for the same seed, so a platter looks the same each time it is drawn.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The map of a platter. cells: one number for each place on the map
// (0 free space, 1 rock, 2 gem). order: the rock and gems in the order the
// drill meets them, left to right and top to bottom.
let mapKey = "", mapWas = null;
function mapOf(p) {
  const key = p.seed + ":" + p.rocks + ":" + p.gems;
  if (key === mapKey) return mapWas;
  const rnd = seeded(p.seed), at = [];
  for (let i = 0; i < CELLS; i++) at.push(i);
  for (let i = CELLS - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = at[i]; at[i] = at[j]; at[j] = t; }
  const cells = new Array(CELLS).fill(1), free = CELLS - p.rocks;
  for (let i = 0; i < free; i++) cells[at[i]] = 0;
  for (let i = free; i < free + p.gems; i++) cells[at[i]] = 2;
  mapKey = key;
  mapWas = { cells, order: cells.filter((c) => c > 0) };
  return mapWas;
}

const broken = (p) => (p ? Math.min(p.rocks, Math.floor(p.work / hardness(p.depth) + 1e-9)) : 0);
const isDone = (p) => !!p && broken(p) >= p.rocks;

// Lower the drill to a new platter at a depth you have opened. Gives false
// if the drill is still working, or the depth is not open.
function lower(s, depth, now) {
  if (s.platter && !isDone(s.platter)) return false;
  if (!Number.isInteger(depth) || depth < 0 || depth > s.open) return false;
  const rocks = rocksFor(s.mac);
  s.made++;
  s.platter = { depth, seed: (s.made * 7919 + depth * 104729 + 1) >>> 0, rocks, gems: Math.min(rocks, gemsFor(s.mac)), work: 0, paid: 0 };
  s.at = now;
  return true;
}

// Bring the drilling up to date and pay for every block broken since last
// time. Gives the bytes paid.
function grow(s, now) {
  let from = s.at;
  const boot = s.mac.boot * 1000;
  if (boot > from && boot <= now) from = boot;      // the Mac was off: only the time since counts
  if (now > s.at) s.at = now;
  const p = s.platter;
  if (!p || now <= from) return 0;
  p.work = Math.min(p.rocks * hardness(p.depth), p.work + (power(s, now) * (now - from)) / 1000);
  const upTo = broken(p);
  let got = 0;
  if (upTo > p.paid) {
    const order = mapOf(p).order, v = blockValue(s, p.depth), gem = gemBlocks(s);
    for (let i = p.paid; i < upTo; i++) got += order[i] === 2 ? v * gem : v;
    s.blocks += upTo - p.paid;
    p.paid = upTo;
    s.bytes += got;
    s.mined += got;
  }
  // Clearing the deepest platter you can reach opens the next depth.
  if (upTo >= p.rocks && p.depth === s.open && s.open < MOST_DEPTH) {
    if (s.target === s.open) s.target = s.open + 1;
    s.open++;
  }
  return got;
}

const secondsLeft = (s, now) => (s.platter ? Math.max(0, s.platter.rocks * hardness(s.platter.depth) - s.platter.work) / power(s, now) : 0);
// What a new platter at a depth would take, and pay.
const platterSeconds = (s, d, now) => (rocksFor(s.mac) * hardness(d)) / power(s, now);
const platterWorth = (s, d) => { const rocks = rocksFor(s.mac), gems = Math.min(rocks, gemsFor(s.mac)); return blockValue(s, d) * (rocks - gems + gems * gemBlocks(s)); };

const have = (s, id) => (id === "drills" ? s.drills - 1 : s[id]);
function costOf(s, id) {
  const item = SHOP.find((x) => x.id === id);
  if (!item || have(s, id) >= item.most) return Infinity;
  return Math.ceil(item.first * Math.pow(item.grows, have(s, id)));
}
function buy(s, id) {
  const cost = costOf(s, id);
  if (!isFinite(cost) || s.bytes < cost) return false;
  s.bytes -= cost;
  s[id]++;
  return true;
}

function rankOf(mined) {
  let i = 0;
  while (i + 1 < RANKS.length && mined >= RANKS[i + 1].from) i++;
  return { ...RANKS[i], next: RANKS[i + 1] || null };
}

// A number of bytes written short: 950 B, 12.3 kB, 4.56 MB.
function size(n) {
  n = Math.floor(Math.max(0, n));
  if (n < 1000) return n + " B";
  const units = ["kB", "MB", "GB", "TB", "PB", "EB"];
  let v = n, u = -1;
  while (v >= 1000 && u < units.length - 1) { v /= 1000; u++; }
  return (v >= 100 ? Math.floor(v) : v >= 10 ? Math.floor(v * 10) / 10 : Math.floor(v * 100) / 100) + " " + units[u];
}

// How long, in a few characters: "40 s", "12 min", "3.5 h", "4.2 d".
function span(seconds) {
  if (seconds < 90) return Math.max(1, Math.round(seconds)) + " s";
  if (seconds < 5400) return Math.round(seconds / 60) + " min";
  if (seconds < 172800) return Math.round(seconds / 360) / 10 + " h";
  return Math.round(seconds / 8640) / 10 + " d";
}

// The one thing most worth knowing, in words. "" when there is nothing.
function advice(s) {
  if (!s.platter) return "press Space to lower the drill to depth " + s.target;
  if (isDone(s.platter)) return "platter cleared. press Space to drill at depth " + s.target;
  return "";
}

function blank(now) {
  return { v: 1, bytes: 0, mined: 0, blocks: 0, drills: 1, bit: 0, sorter: 0, lamp: 0, open: 0, target: 0, made: 0, platter: null, mac: { ...NO_MAC }, at: now };
}

// Make whatever was saved safe to use.
function normalise(saved, now) {
  const s = blank(now);
  if (!saved || typeof saved !== "object") return s;
  const whole = (v, lo, hi) => (Number.isInteger(v) && v >= lo ? Math.min(v, hi) : lo);
  const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : 0);
  s.bytes = Math.floor(num(saved.bytes));
  s.mined = Math.floor(num(saved.mined));
  s.blocks = Math.floor(num(saved.blocks));
  s.drills = whole(saved.drills, 1, 41);
  s.bit = whole(saved.bit, 0, 20);
  s.sorter = whole(saved.sorter, 0, 20);
  s.lamp = whole(saved.lamp, 0, 10);
  s.open = whole(saved.open, 0, MOST_DEPTH);
  s.target = whole(saved.target, 0, s.open);
  s.made = whole(saved.made, 0, 1e9);
  if (typeof saved.at === "number" && saved.at > 0 && saved.at <= now) s.at = saved.at;
  const m = saved.mac;
  if (m && typeof m === "object") {
    s.mac.boot = Math.floor(num(m.boot));
    s.mac.load = Math.min(999, num(m.load));
    if (typeof m.used === "number" && m.used >= 0 && m.used <= 1) s.mac.used = m.used;
    if (typeof m.freeGB === "number" && isFinite(m.freeGB) && m.freeGB >= 0) s.mac.freeGB = m.freeGB;
    s.mac.at = typeof m.at === "number" && m.at > 0 && m.at <= now ? m.at : 0;
  }
  const p = saved.platter;
  if (p && typeof p === "object" && Number.isInteger(p.depth) && p.depth >= 0 && p.depth <= s.open && Number.isInteger(p.rocks) && p.rocks >= 1 && p.rocks <= CELLS) {
    const gems = whole(p.gems, 0, p.rocks);
    s.platter = { depth: p.depth, seed: whole(p.seed, 0, 4294967295), rocks: p.rocks, gems, work: Math.min(p.rocks * hardness(p.depth), num(p.work)), paid: 0 };
    s.platter.paid = Math.min(broken(s.platter), whole(p.paid, 0, p.rocks));
  }
  return s;
}

export const rules = {
  WIDE, DEEP, CELLS, MOST_DEPTH, SHOP, RANKS, NO_MAC,
  hardness, blockValue, gemBlocks, readingOf, takeReading, upDays, upBonus, busyBonus, rocksFor, gemsFor, power,
  mapOf, broken, isDone, lower, grow, secondsLeft, platterSeconds, platterWorth, have, costOf, buy, rankOf, size, span, advice, blank, normalise,
};

// ---------------------------------------------------------------- drawing
const ROWS = 18;
const GRID_ROW = 3, ROW_WORK = 8, ROW_MAC = 9, ROW_DISK = 10, ROW_DEPTH = 11, ROW_SAYS = 12, ROW_SHOP = 14;
const DIM = "rgba(255,255,255,.3)", GEM = "#ffd866", HEAD = "#ffffff";
// The rock is a different colour at each depth, going round.
const ROCK = ["#b9a27a", "#c98f5a", "#9aa7b8", "#7fb2a0", "#b48ac9", "#d97a7a"];
const TICK_MS = 1000, MAC_EVERY_MS = 60000, WAIT_FOR_MAC_MS = 5000;

let screen = null, timer = null;
let S = null;
let view = null;

function say(text, now) {
  view.says = text;
  view.saysUntil = now + 8000;
}

function askMac(now) {
  view.askedAt = now;
  try { Promise.resolve(readMac()).then((text) => diskMiner.macIs(text), () => diskMiner.macIs("")); } catch (e) {}
}

// The first catching-up after the game is opened. It waits for the Mac's
// numbers (so a restart while you were away is known about), but not for long.
function settle(now) {
  if (view.settled) return;
  view.settled = true;
  const away = now - S.at, restarted = S.mac.boot * 1000 > S.at, wasDone = isDone(S.platter), had = !!S.platter;
  const got = grow(S, now);
  if (!had || away < 60000) return;
  if (restarted) say("the Mac was off for a while. mined " + size(got) + " since", now);
  else if (!wasDone && isDone(S.platter)) say("while you were away the platter was cleared", now);
  else if (got > 0) say("while you were away the drill mined " + size(got), now);
}

function act(name, now) {
  if (!S || view.paused) return;
  settle(now);
  const before = rankOf(S.mined).name;
  grow(S, now);
  const p = S.platter;
  if (name !== "giveup") view.sureUntil = 0;
  if (name === "use") {
    if (!p || isDone(p)) {
      const d = S.target;
      if (lower(S, d, now)) say("drilling at depth " + d + ": " + S.platter.rocks + " blocks, " + S.platter.gems + " gems", now);
    } else say(p.rocks - broken(p) + " blocks to go. done in " + span(secondsLeft(S, now)), now);
  } else if (name === "depth:next" || name === "depth:back") {
    S.target = clamp(S.target + (name === "depth:next" ? 1 : -1), 0, S.open);
    view.saysUntil = 0;
  } else if (name === "giveup") {
    if (!p || isDone(p)) say("there is nothing to give up", now);
    else if (now < view.sureUntil) { S.platter = null; view.sureUntil = 0; say("the drill is up. the rest of that platter is left", now); }
    else { view.sureUntil = now + 6000; say("press G again to give up this platter", now); }
  } else if (name.indexOf("buy:") === 0) {
    const id = name.slice(4), item = SHOP.find((x) => x.id === id);
    if (!item) return;
    const cost = costOf(S, id);
    if (!isFinite(cost)) say("you cannot have any more of those", now);
    else if (buy(S, id)) {
      say(id === "drills" ? "another drill. you have " + S.drills
        : id === "bit" ? "a harder bit. the drills are 25% faster"
        : id === "sorter" ? "a better sorter. a block here is now worth " + size(blockValue(S, p ? p.depth : S.target))
        : "a brighter lamp. a gem is now worth " + gemBlocks(S) + " blocks", now);
    } else say("that costs " + size(cost), now);
  } else return;
  const after = rankOf(S.mined).name;
  if (after !== before) say("you have mined enough to fill a " + after, now);
  save(SAVE, S);
}

function tick() {
  if (!screen || view.paused) return;
  const now = Date.now();
  if (!view.settled && now - view.startedAt >= WAIT_FOR_MAC_MS) settle(now);
  if (view.settled) {
    const before = rankOf(S.mined).name, openWas = S.open;
    grow(S, now);
    const after = rankOf(S.mined).name;
    if (after !== before) say("you have mined enough to fill a " + after, now);
    else if (S.open > openWas) say("platter cleared. depth " + S.open + " is now open", now);
    if (now - view.askedAt >= MAC_EVERY_MS) askMac(now);
    if (now - view.lastSave >= 15000) { save(SAVE, S); view.lastSave = now; }
  }
  draw(now);
}

function drawGrid(now) {
  const p = S.platter;
  if (!p) {
    for (let r = 0; r < DEEP; r++) screen.put(0, GRID_ROW + r, " ".repeat(WIDE), DIM);
    const text = "the drill is up";
    screen.put(Math.floor((WIDE - text.length) / 2), GRID_ROW + 2, text, DIM);
    return;
  }
  const map = mapOf(p), done = broken(p), rock = ROCK[p.depth % ROCK.length];
  let k = 0;
  for (let r = 0; r < DEEP; r++) {
    // Runs of the same colour are written together.
    let run = "", colour = null, from = 0;
    const flush = (col) => { if (run) screen.put(from, GRID_ROW + r, run, colour); run = ""; from = col; };
    for (let c = 0; c < WIDE; c++) {
      const cell = map.cells[r * WIDE + c];
      let ch = " ", col = DIM;
      if (cell) {
        if (k < done) { ch = "."; col = DIM; }
        else if (k === done) { ch = "@"; col = HEAD; }
        else if (cell === 2) { ch = "*"; col = GEM; }
        else { ch = "#"; col = rock; }
        k++;
      }
      if (col !== colour) { flush(c); colour = col; }
      run += ch;
    }
    flush(WIDE);
  }
}

function macLine(now) {
  if (!S.mac.at) return view.settled ? "could not read the Mac's numbers: no bonus" : "reading the Mac's numbers";
  const days = upDays(S.mac, now), on = days < 1 ? Math.round(days * 24) + " h" : Math.floor(days) + " d";
  const pct = (b) => "+" + Math.round((b - 1) * 100) + "%";
  return "Mac on " + on + ": drill " + pct(upBonus(S.mac, now)) + ". busy " + Math.round(S.mac.load * 10) / 10 + ": " + pct(busyBonus(S.mac));
}
function diskLine() {
  if (!S.mac.at) return "";
  const free = S.mac.freeGB;
  return "disk " + Math.round(S.mac.used * 100) + "% full, " + (free < 10 ? Math.round(free * 10) / 10 : Math.round(free)) + " GB free: " + rocksFor(S.mac) + " blocks, " + gemsFor(S.mac) + " gems";
}

function draw(now) {
  if (!screen) return;
  screen.clear();
  const rank = rankOf(S.mined), p = S.platter;
  screen.line(0, "DISK MINER", size(S.bytes));
  screen.put(0, 1, (rank.name + (rank.next ? ". next: " + rank.next.name + " at " + size(rank.next.from) : "")).slice(0, screen.cols), true);

  drawGrid(now);
  screen.area("use", 0, GRID_ROW, WIDE, DEEP);

  const work = !p ? "no platter under the drill"
    : isDone(p) ? "depth " + p.depth + ": all " + p.rocks + " blocks mined"
    : "depth " + p.depth + ": " + broken(p) + " of " + p.rocks + " blocks mined. done in " + span(secondsLeft(S, now));
  screen.put(0, ROW_WORK, work.slice(0, screen.cols), true);
  screen.put(0, ROW_MAC, macLine(now).slice(0, screen.cols), true);
  screen.put(0, ROW_DISK, diskLine().slice(0, screen.cols), true);

  // The depth the drill would go to next, with arrows to change it.
  const name = "depth " + S.target;
  screen.put(0, ROW_DEPTH, "next:", true);
  screen.button("depth:back", 6, ROW_DEPTH, "<");
  screen.put(8, ROW_DEPTH, name, ROCK[S.target % ROCK.length]);
  screen.button("depth:next", 9 + name.length, ROW_DEPTH, ">");
  const facts = "takes " + span(platterSeconds(S, S.target, now)) + ", pays " + size(platterWorth(S, S.target));
  screen.put(screen.cols - facts.length, ROW_DEPTH, facts, true);

  let says;
  if (view.paused) says = "waiting for you to come back to the desktop";
  else if (now < view.saysUntil) says = view.says;
  else says = advice(S);
  screen.put(0, ROW_SAYS, says.slice(0, screen.cols), true);

  SHOP.forEach((item, i) => {
    const row = ROW_SHOP + i, cost = costOf(S, item.id), dim = S.bytes < cost, price = isFinite(cost) ? size(cost) : "done";
    screen.put(0, row, (i + 1) + " " + item.name, dim);
    screen.put(17, row, item.id === "drills" ? "you have " + S.drills : item.does, true);
    if (item.id !== "drills") screen.put(37, row, "x" + S[item.id], true);
    screen.put(screen.cols - price.length, row, price, dim);
    screen.area("buy:" + item.id, 0, row, screen.cols);
  });
  screen.flush();
}

export const diskMiner = {
  id: "disk-miner",
  title: "Disk Miner",
  rows: ROWS,
  rules,

  start(root) {
    const now = Date.now();
    S = normalise(load(SAVE, null), now);
    view = { says: "", saysUntil: 0, lastSave: now, paused: false, askedAt: 0, startedAt: now, settled: false, sureUntil: 0 };
    screen = createScreen(root, ROWS);
    screen.onClick((col, row, name) => { if (name) act(name, Date.now()); draw(Date.now()); });
    timer = setInterval(tick, TICK_MS);
    askMac(now);
    draw(now);
  },

  // The answer to askMac: three lines of the Mac's own numbers, or "".
  macIs(text) {
    if (!screen || !S) return;
    const now = Date.now();
    if (view.settled && !view.paused) grow(S, now);   // the old numbers apply up to now
    takeReading(S, readingOf(text), now);
    if (!view.paused) settle(now);
    draw(now);
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) { if (view && view.settled && !view.paused) grow(S, Date.now()); save(SAVE, S); }
    if (screen) { screen.destroy(); screen = null; }
  },

  // You left the desktop. The drill goes on working, as when the game is closed.
  pause() {
    if (!screen || !timer) return;
    clearInterval(timer); timer = null;
    const now = Date.now();
    if (view.settled) grow(S, now);
    save(SAVE, S);
    view.paused = true;
    draw(now);
  },

  resume() {
    if (!screen || timer) return;
    const now = Date.now();
    view.paused = false;
    if (view.settled) grow(S, now);
    view.lastSave = now;
    timer = setInterval(tick, TICK_MS);
    askMac(now);
    draw(now);
  },

  // Space or Enter lowers the drill to the chosen depth when the platter is
  // cleared (and says how long is left when it is not). The arrows choose
  // the depth. G twice gives up a platter. 1 to 4 buy from the list.
  key(name) {
    if (!screen || view.paused) return;
    const now = Date.now();
    if (name === "space" || name === "enter") act("use", now);
    else if (name === "right" || name === "down") act("depth:next", now);
    else if (name === "left" || name === "up") act("depth:back", now);
    else if (name === "g") act("giveup", now);
    else if (name >= "1" && name <= String(SHOP.length)) act("buy:" + SHOP[Number(name) - 1].id, now);
    draw(now);
  },

  peek: () => ({ S, view, screen, tick, timer }),
};
