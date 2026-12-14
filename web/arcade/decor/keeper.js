// The keeper: looks after the stickman, wherever he is.
//
// While he is in the cage it runs his life in there (decor/pen.js): his
// escape attempts, and being thrown about when the cage is shaken or
// turned. When he gets out, or is let out, it moves him about the desktop
// (decor/stickman.js) and sets him on the mouse pointer (decor/hunt.js).
// It lets the mouse pick him up, and if he is let go over the cage it
// shuts him in again.
//
// He is remembered between visits: whether he is in or out, where he was,
// and the scores.
import { load, save } from "../storage.js";
import { fresh } from "../random.js";
import { writeReport } from "../report.js";
import { rules as man } from "./stickman.js";
import { rules as cageRules } from "./cage.js";
import { pen, penRules } from "./pen.js";
import { ascii } from "./asciiart.js";
import { hunt } from "./hunt.js";
import { realMouse } from "./realmouse.js";
import { DESKTOP_MAP, DESKTOP_FLOOR } from "./desktop-map.js";

const SAVE = "stickman_v1";
const TICK_MS = 33;                  // thirty pictures a second
const MAX_DT = 0.25;                 // never jump further than this after a stall
const HANDLE_W = 36, HANDLE_H = 56;  // the unseen box over him that the mouse can take hold of
const GRIP = 26;                     // the mouse holds him this far above his feet
const NEAR_CAGE = 12;                // letting go this close to the cage counts
const PAD = 500;                     // size of the unseen sheet that follows the mouse
const LOST_MOUSE_MS = 4000;          // if the mouse goes quiet while holding something, let go
const MINUTE = 60000;
const FIRST_WAIT = [2, 4];           // minutes until the first escape
const LATER_WAIT = [8, 20];          // and until each one after that
const CORNER = 6;                    // the pointer is thrown this far in from the bottom left corner
const { HW, TOP, BOT, HOME, OUTER, R } = penRules;

let layer = null, handle = null, art = null, pad = null, timer = null, rng = null;
let cageBox = null;      // where the cage is drawn, while it is on the page
let S = null;            // what is remembered
let life = null;         // the cage, and him while he is in it
let st = null;           // where he is and what he is doing outside it
let H = null;            // his hunt for the pointer
let drag = null;         // what the mouse has hold of: { kind: "man" | "move" | "turn", ... }
let world = null, worldAt = 0;
let last = 0, lastSave = 0, lastDrag = 0, lastArt = null;
let M = { x: 0, y: 0, seenAt: 0, travel: 0 };   // the pointer, as a place on the screen
let stats = null;
let measureFn = null;    // tests can say where the widgets are

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Tell the report file about the big moments (not more than once every few
// seconds), so what happened on the real desktop can be read afterwards.
let lastNote = 0;
function note(what) {
  const now = Date.now();
  if (now - lastNote < 5000) return;
  lastNote = now;
  try { writeReport("stickman: " + what); } catch (e) {}
}
const waitFor = (range) => (range[0] + rng.next() * (range[1] - range[0])) * MINUTE;
// real: what the helper script last said when asked to hold or throw the pointer.
const newStats = () => ({ grabs: 0, moves: 0, drops: 0, shakes: 0, turns: 0, locks: 0, pointer: 0, box: null, real: null });

// The web page starts just under the menu bar, so a place on the page is
// this much higher than the same place on the screen.
function menuBar() {
  if (typeof window !== "undefined" && window.screen && window.screen.height && window.innerHeight) return Math.max(0, window.screen.height - window.innerHeight);
  return 39;
}
const screenWidth = () => (typeof window !== "undefined" && window.innerWidth) || 1710;

function normalise(saved, now) {
  const s = { v: 1, where: "cage", escapeAt: now + waitFor(FIRST_WAIT), escapes: 0, caught: 0, freed: 0, kills: 0, traps: 0, x: 0, y: 0 };
  if (!saved || typeof saved !== "object") return s;
  const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  ["escapes", "caught", "freed", "kills", "traps"].forEach((k) => { s[k] = count(saved[k]); });
  if (saved.where === "out" && isFinite(saved.x) && isFinite(saved.y)) {
    s.where = "out";
    s.x = clamp(Number(saved.x), 12, screenWidth() - 12);
    s.y = clamp(Number(saved.y), 0, DESKTOP_FLOOR);
  }
  // An escape time far in the future can only be a damaged save.
  if (typeof saved.escapeAt === "number" && saved.escapeAt > 0 && saved.escapeAt < now + 2 * LATER_WAIT[1] * MINUTE) s.escapeAt = saved.escapeAt;
  return s;
}

// Where the cage's own place is on the screen (not counting how far it has
// been pulled or turned), or null while it is off the page.
function cageRect() {
  if (!cageBox || !cageBox.children || !cageBox.children[0]) return null;
  const r = cageBox.children[0].getBoundingClientRect();
  if (!r || !r.width) return null;
  const cx = r.left + HOME.x, cy = r.top + menuBar() + HOME.y;
  return { id: "cage", x: cx + OUTER.x, y: cy + OUTER.y, w: OUTER.w, h: OUTER.h, cx, cy };
}

// A place inside the cage, as a place on the screen, and back again.
function toScreen(c, lx, ly) {
  const a = life.pen.ang, cs = Math.cos(a), sn = Math.sin(a);
  return { x: c.cx + life.pen.ox + lx * cs - ly * sn, y: c.cy + life.pen.oy + lx * sn + ly * cs };
}
function toCage(c, x, y) {
  const a = life.pen.ang, cs = Math.cos(a), sn = Math.sin(a), dx = x - c.cx - life.pen.ox, dy = y - c.cy - life.pen.oy;
  return { x: dx * cs + dy * sn, y: -dx * sn + dy * cs };
}

// Everything he can stand on: the GeekTool widgets (from the map the layout
// script wrote), the panels and clock in this column (measured on the
// page), and the cage while it is upright and in its place.
function measure() {
  if (measureFn) return measureFn();
  const rects = DESKTOP_MAP.slice();
  const add = (id, el) => {
    const r = el.getBoundingClientRect();
    if (r && r.width && r.height) rects.push({ id, x: r.left, y: r.top + menuBar(), w: r.width, h: r.height });
  };
  try {
    const root = document.querySelector(".arcade-root");
    if (root) {
      Array.from(root.querySelectorAll(".panel")).forEach((panel, i) => add("p:" + i, panel));
      const big = root.querySelector(".big-clock");
      if (big) add("clock", big);
    }
  } catch (e) {}
  const c = cageRect();
  if (c && life && penRules.steady(life.pen)) rects.push({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h });
  return man.makeWorld(rects, DESKTOP_FLOOR, screenWidth());
}

// Where things stand, in two lines of words. These used to be written under
// the cage. The user did not want them there (13 Dec 2026), so now they
// only go into the report file.
function statusText() {
  if (!S) return "";
  if (S.where === "out") {
    const top = st && st.held ? "got him. let go over the cage" : "he is out. drag him back into the cage";
    return top + "\nmouse thrown " + S.kills + "   trapped " + S.traps;
  }
  const top = S.escapes + S.caught + S.freed === 0 ? "he wants out" : "escaped " + S.escapes + "   let out " + S.freed + "   put back " + S.caught;
  return top + "\ndrag: shake   knob: turn   lock: let him out";
}

// ---------------------------------------------------------------- the page
// An unseen sheet under the mouse while something is held, so that a quick
// flick of the mouse does not leave it behind.
function movePad(e) {
  if (!pad || !layer) return;
  const host = layer.getBoundingClientRect();
  pad.style.left = Math.round(e.clientX - PAD / 2 - host.left) + "px";
  pad.style.top = Math.round(e.clientY - PAD / 2 - host.top) + "px";
}

function showPad(e) {
  if (!layer || pad) return;
  pad = document.createElement("div");
  pad.style.cssText = "position:absolute;width:" + PAD + "px;height:" + PAD + "px;z-index:5;cursor:grabbing;";
  pad.addEventListener("mousemove", onMove);
  pad.addEventListener("mouseup", onUp);
  layer.appendChild(pad);
  movePad(e);
}

function hidePad() {
  if (pad && layer) layer.removeChild(pad);
  pad = null;
}

// Which way he is facing, which of his text pictures to show, and what he
// is holding, out on the desktop.
function outView(now) {
  const s = st.step;
  if (s && s.type === "walk" && Math.abs(s.x - st.x) > 0.5) st.facing = s.x > st.x ? 1 : -1;
  else if (s && (s.type === "hop" || s.type === "leap") && s.toX !== s.fromX) st.facing = s.toX > s.fromX ? 1 : -1;
  else if (s && s.type === "climb" && world) {
    world.ledges.forEach((l) => { if (Math.abs(l.x0 + man.EDGE - st.x) < 1.5) st.facing = 1; else if (Math.abs(l.x1 - man.EDGE - st.x) < 1.5) st.facing = -1; });
  }
  const armed = H && H.weapon && !st.held && !(s && s.fired) ? H.weapon : null;
  const mode = s && s.type === "hang" ? "strike" : s && s.type === "idle" && s.pose === "aim" ? "aim" : "carry";
  return { frame: man.frameOf(st, now / 1000), facing: st.facing < 0 ? -1 : 1, weapon: armed, mode, say: st.say };
}

function redraw(now) {
  if (!S || !life) return;
  if (pen.shown()) pen.draw(life.pen, S.where === "cage" ? penRules.lifeView(life, now) : null, "");
  if (!layer || !art) return;
  let pic = "";
  if (S.where === "out" && st) {
    // Places on the screen become places on the page.
    const host = layer.getBoundingClientRect(), dx = -host.left, dy = -host.top - menuBar();
    handle.style.left = Math.round(st.x - HANDLE_W / 2 + dx) + "px";
    handle.style.top = Math.round(st.y - HANDLE_H + dy) + "px";
    handle.style.display = "block";
    pic = ascii.man(st.x + dx, st.y + dy, outView(now))
      + (H ? hunt.things(H, M, now).map((t) => ascii.thing(t.x + dx, t.y + dy, t.lines, t.colour)).join("") : "");
  } else if (handle.style.display !== "none") handle.style.display = "none";
  if (pic !== lastArt) { art.innerHTML = pic; lastArt = pic; }
}

// ---------------------------------------------------------------- the mouse
// Wherever the pointer is seen, it is noted: that is what he hunts.
function pointer(e) {
  if (!e || typeof e.clientX !== "number") return;
  const now = Date.now(), x = e.clientX, y = e.clientY + menuBar();
  if (now - M.seenAt < 1000) M.travel += Math.hypot(x - M.x, y - M.y);
  M.x = x; M.y = y; M.seenAt = now;
  if (stats) {
    stats.pointer++;
    if (stats.pointer === 150) note("pointer seen");
    const b = stats.box || (stats.box = [x, y, x, y]);
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
}

function applyDrag(e) {
  lastDrag = Date.now();
  movePad(e);
  if (drag.kind === "man" && st) {
    st.x = clamp(e.clientX, 12, screenWidth() - 12);
    st.y = e.clientY + menuBar() + GRIP;
  } else if (drag.kind === "move") {
    life.pen.ox = clamp(drag.ox + e.clientX - drag.x, -penRules.MOVE_X, penRules.MOVE_X);
    life.pen.oy = clamp(drag.oy + e.clientY - drag.y, -penRules.MOVE_UP, penRules.MOVE_DOWN);
  } else if (drag.kind === "turn") {
    const a = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
    let d = a - drag.a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    life.pen.ang += d;
    drag.turned += Math.abs(d);
    drag.a = a;
  }
}

function endDrag(now) {
  if (!drag) return;
  const kind = drag.kind, turned = drag.turned;
  drag = null;
  hidePad();
  if (kind === "man") { if (st && st.held) release(now); return; }
  life.pen.grab = null;
  note(kind === "turn" ? "cage turned" : "cage shaken");
  if (kind === "turn") {
    // A click on the knob without turning it stands the cage upright.
    if (turned < 0.06) life.pen.righting = true;
    while (life.pen.ang > Math.PI) life.pen.ang -= 2 * Math.PI;
    while (life.pen.ang < -Math.PI) life.pen.ang += 2 * Math.PI;
  }
  world = null;
}

function onDown(e) {
  if (!S || S.where !== "out" || !st || drag) return;
  if (e.preventDefault) e.preventDefault();
  pointer(e);
  stats.grabs++;
  man.grab(st);
  drag = { kind: "man" };
  showPad(e);
  applyDrag(e);
  redraw(Date.now());
}

// The mouse pressed on the cage, its knob or its lock.
function onCage(kind, e) {
  if (!S || !life || drag) return;
  if (e.preventDefault) e.preventDefault();
  pointer(e);
  if (kind === "lock") {
    stats.locks++;
    if (S.where === "cage") life.door = !life.door;
    redraw(Date.now());
    return;
  }
  const c = cageRect();
  if (!c) return;
  if (kind === "move") { stats.shakes++; drag = { kind, x: e.clientX, y: e.clientY, ox: life.pen.ox, oy: life.pen.oy }; }
  else {
    stats.turns++;
    const cx = c.cx + life.pen.ox, cy = c.cy - menuBar() + life.pen.oy;
    drag = { kind, cx, cy, a: Math.atan2(e.clientY - cy, e.clientX - cx), turned: 0 };
    life.pen.righting = false;
  }
  life.pen.grab = kind;
  world = null;
  showPad(e);
  applyDrag(e);
}

function onMove(e) {
  pointer(e);
  if (!drag) return;
  stats.moves++;
  // The button came up somewhere the page did not see.
  if (e.buttons === 0) { endDrag(Date.now()); return; }
  applyDrag(e);
  redraw(Date.now());
}

function onUp(e) {
  if (!drag) return;
  applyDrag(e);
  endDrag(Date.now());
}

// The whole page tells us about the mouse too (see shell.js), so he can see
// the pointer anywhere on the desktop, not only over a widget.
function onPage(e) {
  if (!e) return;
  if (e.type === "mouseup") onUp(e);
  else if (e.type === "mousemove") onMove(e);
  else pointer(e);
}

// He has been let go. Over the cage, he is shut in; anywhere else he falls.
function release(now) {
  stats.drops++;
  const c = cageRect(), x = st.x, y = st.y, middle = y - GRIP;
  if (c && x >= c.x - NEAR_CAGE && x <= c.x + c.w + NEAR_CAGE && middle >= c.y - NEAR_CAGE && middle <= c.y + c.h + NEAR_CAGE) {
    const at = toCage(c, x, middle), b = life.body;
    S.where = "cage";
    S.caught++;
    S.escapeAt = now + waitFor(LATER_WAIT);
    // He drops to the floor of the cage from where he was let go.
    b.x = clamp(at.x, -HW + R, HW - R); b.y = clamp(at.y, TOP + R, BOT - R);
    b.vx = 0; b.vy = 0; b.spin = 0; b.say = ""; b.rest = false; b.wall = null;
    life.mode = "loose";
    life.model = null;
    life.calm = 0;
    life.door = false;
    life.sulk = true;
    st = null;
    H = null;
    note("put back");
  } else {
    man.letGo(st, x, y);
  }
  save(SAVE, S);
  redraw(now);
}

// ------------------------------------------------------------------ time
// Out he goes. If he walked out of the door he climbs onto the roof of the
// cage to cheer; if he fell out of a tipped cage he just falls.
function goOut(now, how) {
  const c = cageRect(), opened = life.door;
  S.where = "out";
  if (opened) S.freed++; else S.escapes++;
  if (how.type === "walked") {
    const p = c ? toScreen(c, penRules.colToX(cageRules.OUT_COL), BOT) : { x: screenWidth() - 300, y: DESKTOP_FLOOR };
    st = man.newState(p.x, p.y);
    if (c && penRules.steady(life.pen)) {
      st.queue = [{ type: "idle", pose: "cheer", for: 3, say: "free!" }];
      man.begin(st, { type: "climb", toY: c.y, toX: c.x + c.w - man.EDGE, land: "cage" });
    }
  } else {
    const p = c ? toScreen(c, how.x, how.y + R) : { x: screenWidth() - 300, y: DESKTOP_FLOOR };
    st = man.newState(clamp(p.x, 12, screenWidth() - 12), Math.min(DESKTOP_FLOOR, p.y));
  }
  st.facing = 1;
  life.door = true;
  life.model = null;
  life.mode = "act";
  H = hunt.newHunt(now, how.type === "walked" ? 9000 : 4000);
  world = measure();
  worldAt = now;
  S.x = st.x;
  S.y = st.y;
  save(SAVE, S);
  note(opened ? "let out" : "escaped");
}

function tick() {
  if (!S || !life) return;
  const now = Date.now(), dt = clamp((now - last) / 1000, 0, MAX_DT);
  last = now;
  if (drag && now - lastDrag > LOST_MOUSE_MS) endDrag(now);
  if (S.where === "cage") {
    // His life in the cage only goes on while the cage can be seen.
    if (pen.shown()) {
      const out = penRules.advance(life, now, dt, rng, now >= S.escapeAt);
      if (out) goOut(now, out);
    }
  } else {
    penRules.stepPen(life.pen, dt);
    if (!world || now - worldAt > 2000) { world = measure(); worldAt = now; }
    if (st) {
      hunt.step(H, st, world, M, now, dt, rng).forEach((what) => {
        if (what !== "throw" && what !== "trap") return;
        // These two are done to the real pointer.
        const say = (answer) => { if (stats) stats.real = answer || "no answer"; };
        if (what === "trap") { S.traps++; realMouse.hold(M.x, M.y, hunt.TRAP_MS / 1000).then(say); }
        else {
          S.kills++;
          const bottom = (typeof window !== "undefined" && window.screen && window.screen.height) || DESKTOP_FLOOR + 97;
          realMouse.throwTo(M.x, M.y, CORNER, bottom - CORNER).then(say);
          M.seenAt = 0;                // it is gone; he has to find it again
        }
        save(SAVE, S);
        note(what === "throw" ? "mouse thrown" : "mouse trapped");
      });
      man.step(world, st, dt, rng);
      S.x = st.x;
      S.y = st.y;
    }
  }
  redraw(now);
  if (now - lastSave > 10000) { save(SAVE, S); lastSave = now; }
}

export const keeper = {
  // layerRoot: an empty box on the page that he is drawn in.
  start(layerRoot) {
    if (typeof window !== "undefined" && window.__arcadeWalkerStop) {
      try { window.__arcadeWalkerStop(); } catch (e) {}
    }
    keeper.stop();
    const now = Date.now();
    layer = layerRoot;
    rng = fresh();
    stats = newStats();
    S = normalise(load(SAVE, null), now);
    life = penRules.newLife();
    life.door = S.where === "out";
    st = S.where === "out" ? man.newState(S.x, S.y) : null;   // he drops onto whatever is under him
    H = st ? hunt.newHunt(now, 5000) : null;
    drag = null;
    world = null;
    last = now;
    lastSave = now;
    lastArt = null;
    art = document.createElement("div");
    art.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:4;";
    handle = document.createElement("div");
    handle.style.cssText = "position:absolute;width:" + HANDLE_W + "px;height:" + HANDLE_H + "px;cursor:grab;z-index:6;display:none;";
    handle.addEventListener("mousedown", onDown);
    handle.addEventListener("mousemove", onMove);
    handle.addEventListener("mouseup", onUp);
    layer.appendChild(art);
    layer.appendChild(handle);
    save(SAVE, S);
    timer = setInterval(tick, TICK_MS);
    if (typeof window !== "undefined") { window.__arcadeWalkerStop = keeper.stop; window.__arcadePointer = onPage; }
    tick();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) save(SAVE, S);
    hidePad();
    if (layer && handle) layer.removeChild(handle);
    if (layer && art) layer.removeChild(art);
    if (typeof window !== "undefined" && window.__arcadePointer === onPage) window.__arcadePointer = null;
    handle = art = layer = null;
    S = null; st = null; H = null; life = null; drag = null;
  },

  // The cage has been put on the page (or, with null, taken off it).
  setCage(box) {
    cageBox = box;
    world = null;
    if (box && S) redraw(Date.now());
  },

  tick, onCage, pointer: onPage,
  measureWith(fn) { measureFn = fn; world = null; },
  status: statusText,
  // For the report from the real desktop.
  report() {
    if (!S) return null;
    const c = cageRect(), now = Date.now();
    return {
      where: S.where, escapes: S.escapes, letOut: S.freed, caught: S.caught, mouseThrown: S.kills, mouseTrapped: S.traps,
      escapeInSeconds: S.where === "cage" ? Math.round((S.escapeAt - now) / 1000) : null,
      doing: S.where === "cage" ? (life.mode === "act" ? (life.model ? life.model.scene : "waiting for the cage to be shown") : life.mode) : st.held ? "held" : st.step ? st.step.type : "thinking",
      weapon: H ? H.weapon : null, hunt: H ? H.phase : null, standing: statusText().split("\n"),
      x: st ? Math.round(st.x) : null, y: st ? Math.round(st.y) : null, on: st ? st.ledge : null,
      ledges: world ? world.ledges.map((l) => l.id) : null,
      cage: c ? { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w), h: c.h, turned: Math.round((life.pen.ang * 180) / Math.PI), door: life.door } : null,
      pointerSeenSecondsAgo: M.seenAt ? Math.round((now - M.seenAt) / 1000) : null,
      mouse: stats,
    };
  },
  peek: () => ({ S, st, H, M, life, drag, world, handle, art, pad, timer, layer, stats, cageRect }),
};

// The widget attaches this to the empty box he is drawn in. It is always
// the same function, so redrawing the panels does not restart him.
export function walkerHost(root) {
  if (root) keeper.start(root);
  else keeper.stop();
}
