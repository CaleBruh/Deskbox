// The crew: looks after the four stick figures, in the house and out of it.
//
// Indoors they lead their own lives (decor/house.js). Every few minutes
// they gather at the chalkboard, and then two or three of them go out of
// the door after the mouse pointer, each with one of its own three weapons
// (decor/hunt.js does the hunting, decor/stickman.js the walking and
// climbing). When the raid is over they climb back onto the roof and drop
// down the chimney. Any of them can be picked up with the mouse and dropped
// back into the house.
//
// The user can play with them too (15 Dec 2026: "I want to be able to
// interact with the stick figures and give them rides on my mouse and stuff
// like that"). Click one and it hops onto the pointer for a ride. Press and
// drag to carry one, indoors or out, and let go with a flick to throw it.
// Pull the house over on its ropes and those inside slide and tumble. Knock
// on the house and they jump. See "playing with them" below.
//
// This took over from decor/keeper.js, which looked after the one stickman
// and his cage. That file is still there, but nothing starts it.
import { load, save } from "../storage.js";
import { fresh } from "../random.js";
import { writeReport } from "../report.js";
import { rules as man } from "./stickman.js";
import { house, houseRules } from "./house.js";
import { figure } from "./figure.js";
import { textCrew } from "./textcrew.js";
import { hunt } from "./hunt.js";
import { realMouse } from "./realmouse.js";
import { CREW, byId } from "./crewlist.js";
import { DESKTOP_MAP, DESKTOP_FLOOR } from "./desktop-map.js";

const SAVE = "stickCrew_v1";
const TICK_MS = 33;                  // thirty pictures a second
const MAX_DT = 0.25;                 // never jump further than this after a stall
const HANDLE_W = 36, HANDLE_H = 60;  // the unseen box over each of them that the mouse can take hold of
const GRIP = 26;                     // the mouse holds them this far above their feet
const NEAR_HOUSE = 12;               // letting go this close to the house counts
const PAD = 500;                     // size of the unseen sheet that follows the mouse
const LOST_MOUSE_MS = 4000;          // if the mouse goes quiet while holding one, let go
const MINUTE = 60000;
const FIRST_PLAN = [1, 2];           // minutes until the first plan
const LATER_PLAN = [4, 8];           // and after everyone is home again
const RAID_MAX_S = 90;               // a raid that gets nowhere is called off
const CORNER = 6;                    // the pointer is thrown this far in from the bottom left corner
const CLICK_MS = 350, CLICK_PX = 6;  // a press this short that hardly moves is a click
const RIDE_SEAT = 39;                // riders sit on one another's shoulders, this far apart
const PARKED_MS = 3000;              // a pointer that has been still this long: the riders get off
const SHAKE_TURNS = 4, SHAKE_MS = 900, SHAKE_PX = 8;   // this many quick turns of the pointer shake them off
const GUEST_HOME_MS = 9000;          // one taken out by hand heads home this long after it is put down
const PULL_MOST = 55;                // the house can be pulled this many degrees to either side
const SWING_K = 14, SWING_C = 1.0;   // how hard its ropes pull it back, and how soon it settles
const GREET_GAP_MS = 20000;          // they wave at a visiting pointer this often at most
const { LEFT, RIGHT, ROOF, GROUND, UPPER, HATCH, SPOTS, NAIL, BOX_W } = houseRules;

let layer = null, art = null, pad = null, timer = null, rng = null;
let houseBox = null;     // where the house is drawn, while it is on the page
let S = null;            // what is remembered: the scores, and when they next plan
let home = null;         // the house and everyone in it
let out = {};            // those outside: id -> { id, st, H, handle, homeward, replanAt }
let raid = null;         // the raid going on: { team: { hits }, until, endAt, over }
let drag = null;         // who the mouse has hold of: { id }
let world = null, worldAt = 0;
let last = 0, lastSave = 0, lastDrag = 0, lastArt = null, lastNote = 0;
let M = { x: 0, y: 0, seenAt: 0, travel: 0 };   // the pointer, as a place on the screen
let stats = null;
let measureFn = null;    // tests can say where the widgets are
let kick = 0;            // how hard the hanging house has just been knocked, in degrees
let swing = { a: 0, w: 0 };   // how far the user has pulled it over, in degrees, and how fast it is swinging back
let pull = null;         // while the mouse has hold of the house: { from, a0, downAt, x, y, moved }
let turns = [];          // when the pointer last turned sharply about (for shaking riders off)
let greetAt = 0;         // when they may next wave at a visiting pointer
let houseSeen = null;    // where the house was when it last hung straight
let playAt = { tickle: 0, five: 0, duck: 0, bounce: 0, spin: 0 };   // when each little game may next happen
let hover = { id: null, since: 0 };             // which sleeper the pointer is resting on, and since when
let circle = { id: null, sum: 0, last: 0, at: 0, from: 0 };   // how far round one of them the pointer has gone
const ROUND = Math.PI * 3;                      // one and a half times round makes it dizzy
let rocked = 0;          // for how many seconds the house has been rocked gently
let rockPause = 0;       // and for how long it has hung still since

// How they feel about the user (15 Dec 2026: "they will attack you if you
// do bad things to them and try to help you when you do good things").
// S.mood runs from -10 to 10 and drifts back to 0 over a few minutes.
// Angry (ANGRY or less), they come out after the pointer within seconds.
// Friendly (FRIENDLY or more), they come out with no weapons, keep the
// pointer company and hop on for a ride when it comes close. In between,
// they raid now and then as they always did.
const ANGRY = -3, FRIENDLY = 3;
const KIND = { ride: 1, thanks: 1, tickle: 1, five: 1, lull: 2, caught: 2, setDown: 1 };
const UNKIND = { tipped: -3, shaken: -2, thrown: -2, swoop: -1, putBack: -1, bowled: -1 };
const REVENGE_MS = 15000;            // an angry crew plans within this long
const CALM_S = 180;                  // one point of mood fades in this many seconds
const VISIT_MS = 45000;              // how long a friendly visit lasts
const VISIT_SOON_MS = 20000;         // a crew that has just made friends comes out within this long

function feel(change, now) {
  if (!S || !home) return;
  const was = S.mood || 0;
  S.mood = clamp(was + change, -10, 10);
  // (Said by one who is not in the middle of answering the pointer already.)
  const say = (word) => { const id = houseRules.freeOnes(home).find((o) => ["giggle", "five", "duck", "lulled", "jump", "chase"].indexOf(home.members[o].act) < 0); if (id) houseRules.react(home.members[id], "jump", now, word); };
  // (With the hatch shut they can feel what they like: nobody is going out.)
  // (What they come out for is settled now, S.outing: the feeling itself
  // will have faded a little by the time they are through the door.)
  const soon = (ms, why) => { if (!raid && !S.locked) { S.nextPlanAt = Math.min(S.nextPlanAt, now + ms); S.outing = why; } };
  if (S.mood <= ANGRY) {
    if (was > ANGRY) { say("grr!"); note("crew angry"); }
    if (change < 0) soon(REVENGE_MS, "angry");
  } else if (S.mood >= FRIENDLY && was < FRIENDLY) { say("friends!"); note("crew friendly"); soon(VISIT_SOON_MS, "friendly"); }
}

// How far the house has swung on its ropes: always a little, more just
// after somebody has landed on it or been dropped into it, and as far as
// the user has pulled it.
const tilt = (now) => 0.6 * Math.sin(now / 1400) + kick * Math.sin(now / 420) + swing.a;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const waitFor = (range) => (range[0] + rng.next() * (range[1] - range[0])) * MINUTE;
const newStats = () => ({ grabs: 0, moves: 0, drops: 0, pointer: 0, box: null, real: null });

// Tell the report file about the big moments, not more than once every few seconds.
function note(what) {
  const now = Date.now();
  if (now - lastNote < 5000) return;
  lastNote = now;
  try { writeReport("crew: " + what); } catch (e) {}
}

// The web page starts just under the menu bar, so a place on the page is
// this much higher than the same place on the screen.
function menuBar() {
  if (typeof window !== "undefined" && window.screen && window.screen.height && window.innerHeight) return Math.max(0, window.screen.height - window.innerHeight);
  return 39;
}
const screenWidth = () => (typeof window !== "undefined" && window.innerWidth) || 1710;

function normalise(saved, now) {
  const s = { v: 1, thrown: 0, trapped: 0, dragged: 0, raids: 0, rides: 0, spills: 0, mood: 0, nextPlanAt: now + waitFor(FIRST_PLAN) };
  if (!saved || typeof saved !== "object") return s;
  const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  ["thrown", "trapped", "dragged", "raids", "rides", "spills"].forEach((k) => { s[k] = count(saved[k]); });
  s.locked = saved.locked === true;           // the hatch stays as the user left it
  s.mood = typeof saved.mood === "number" && isFinite(saved.mood) ? clamp(saved.mood, -10, 10) : 0;
  // A plan far in the future can only be a damaged save. One in the past
  // (the widget was reloaded mid-wait) happens soon, not at once.
  if (typeof saved.nextPlanAt === "number" && saved.nextPlanAt > now && saved.nextPlanAt < now + 2 * LATER_PLAN[1] * MINUTE) s.nextPlanAt = saved.nextPlanAt;
  return s;
}

// Where the house is on the screen, or null while it is off the page.
function houseRect() {
  if (!houseBox || !houseBox.children || !houseBox.children[0]) return null;
  // Pulled far over, its outline on the page is not where it hangs from:
  // go by where it was when it last hung straight.
  if (houseSeen && Math.abs(swing.a) > 2) return houseSeen;
  const r = houseBox.children[0].getBoundingClientRect();
  if (!r || !r.width) return null;
  const left = r.left, top = r.top + menuBar();
  houseSeen = { id: "house", x: left + LEFT, y: top + ROOF, w: RIGHT - LEFT, h: GROUND + 2 - ROOF, left, top };
  return houseSeen;
}

// A place on the screen as a place in the house, allowing for how far the
// house has swung about its nail. Gives null while the house is off the page.
function inHouse(px, py, now) {
  const h = houseRect();
  if (!h) return null;
  const a = (-tilt(now) * Math.PI) / 180, dx = px - (h.left + NAIL.x), dy = py - (h.top + NAIL.y);
  return { x: NAIL.x + dx * Math.cos(a) - dy * Math.sin(a), y: NAIL.y + dx * Math.sin(a) + dy * Math.cos(a), h };
}
const inRooms = (p) => !!p && p.x >= LEFT && p.x <= RIGHT && p.y >= ROOF && p.y <= GROUND + 4;
// How far round the nail a place on the screen is, in degrees: 0 straight
// below it, and more than 0 for a house swung clockwise.
const roundNail = (px, py, h) => (-Math.atan2(px - (h.left + NAIL.x), py - (h.top + NAIL.y)) * 180) / Math.PI;

// Everything they can stand on: the plain text panels (from the map in
// desktop-map.js), the panels and clock in this column, and the house.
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
  const h = houseRect();
  if (h) rects.push({ id: h.id, x: h.x, y: h.y, w: h.w, h: h.h });
  return man.makeWorld(rects, DESKTOP_FLOOR, screenWidth());
}

// ---------------------------------------------------------------- the page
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

// Which way one of them is facing, and which pose it is in, outside.
function outView(m, now) {
  const st = m.st, s = st.step;
  if (s && s.type === "walk" && Math.abs(s.x - st.x) > 0.5) st.facing = s.x > st.x ? 1 : -1;
  else if (s && (s.type === "hop" || s.type === "leap") && s.toX !== s.fromX) st.facing = s.toX > s.fromX ? 1 : -1;
  else if (s && s.type === "climb" && world) {
    world.ledges.forEach((l) => { if (Math.abs(l.x0 + man.EDGE - st.x) < 1.5) st.facing = 1; else if (Math.abs(l.x1 - man.EDGE - st.x) < 1.5) st.facing = -1; });
  }
  const face = st.facing < 0 ? -1 : 1, o = {};
  let name = "stand", t = now / 1000;
  // Riding on the pointer: sitting, or arms up when it is going fast.
  if (m.ride) return { name: pointerSpeed(now) > 260 ? "cheer" : "sit", t, o, face: M.dir < 0 ? -1 : 1, weapon: null };
  if (st.held) { name = "held"; t = st.t; }
  else if (!s) name = "stand";
  else if (s.type === "walk") { name = s.fast ? "run" : "walk"; t = st.travelled / (s.fast ? 7 : 4.5); }
  else if (s.type === "climb") { name = "climb"; t = st.travelled / 5; }
  else if (s.type === "hop" || s.type === "fall") { name = "fall"; t = st.t; }
  else if (s.type === "leap") name = "leap";
  else if (s.type === "hang") { name = "swing"; o.p = Math.min(1, st.t / s.for); }
  else if (s.type === "land") name = s.hard ? (st.t < s.for - 0.9 ? "flat" : "getup") : "crouch";
  else if (s.type === "idle") {
    name = s.pose;
    t = st.t;
    o.p = Math.min(1, st.t / s.for);
    if (s.pose === "aim") o.aim = Math.atan2(M.y - (st.y - 36), (M.x - st.x) * face);
  }
  const armed = m.H.weapon && !st.held && !(s && s.fired) ? m.H.weapon : null;
  return { name, t, o, face, weapon: armed };
}

function redraw(now) {
  if (!S || !home) return;
  if (house.shown()) house.draw(home, now, tilt(now));
  if (!layer || !art) return;
  const ids = Object.keys(out);
  let pic = "";
  if (ids.length) {
    // Everything in here is placed by where it is on the screen.
    const host = layer.getBoundingClientRect(), mb = menuBar();
    let people = "", things = "";
    ids.forEach((id) => {
      const m = out[id], st = m.st, who = byId(id), v = outView(m, now);
      m.handle.style.left = Math.round(st.x - HANDLE_W / 2 - host.left) + "px";
      m.handle.style.top = Math.round(st.y - mb - HANDLE_H - host.top) + "px";
      // (They were line drawings until 14 Dec 2026: figure.svg and hunt.svg are still there.)
      const dx = -host.left, dy = -host.top - mb;
      people += textCrew.person(st.x + dx, st.y + dy, { name: v.name, t: v.t, facing: v.face, colour: who.colour, look: who.text, weapon: v.weapon, say: st.say });
      textCrew.thingsOf(m.H, M, now).forEach((t) => { things += textCrew.thing(t.x + dx, t.y + dy, t.lines, t.colour); });
    });
    pic = people + things;
  }
  if (pic !== lastArt) { art.innerHTML = pic; lastArt = pic; }
}

// ---------------------------------------------------------------- the mouse
// Wherever the pointer is seen, it is noted: that is what they hunt.
function pointer(e) {
  if (!e || typeof e.clientX !== "number") return;
  const now = Date.now(), x = e.clientX, y = e.clientY + menuBar();
  if (now - M.seenAt < 1000) M.travel += Math.hypot(x - M.x, y - M.y);
  // How fast it is going, and which way; and each time it turns sharply about.
  const gap = now - M.seenAt, dx = x - M.x;
  if (gap > 0 && gap < 250) M.speed = 0.6 * (M.speed || 0) + 0.4 * ((Math.hypot(dx, y - M.y) / gap) * 1000);
  else if (gap >= 250) M.speed = 0;
  if (gap > 0 && gap < 250) { M.vx = 0.5 * (M.vx || 0) + 0.5 * ((dx / gap) * 1000); M.vy = 0.5 * (M.vy || 0) + 0.5 * (((y - M.y) / gap) * 1000); }
  else if (gap >= 250) { M.vx = 0; M.vy = 0; }
  if (Math.abs(dx) >= SHAKE_PX) { const dir = dx > 0 ? 1 : -1; if (M.dir && dir !== M.dir) turns.push(now); M.dir = dir; }
  if (x !== M.x || y !== M.y || !M.movedAt) M.movedAt = now;
  M.x = x; M.y = y; M.seenAt = now;
  if (stats) {
    stats.pointer++;
    if (stats.pointer === 150) note("pointer seen");
    const b = stats.box || (stats.box = [x, y, x, y]);
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
}

// How fast the pointer is going now, in points a second (nothing, if it has
// not been heard from for a moment).
const pointerSpeed = (now) => (now - M.seenAt < 200 ? M.speed || 0 : 0);

function follow(e) {
  const m = drag && out[drag.id];
  if (!m) return;
  lastDrag = Date.now();
  drag.moved = Math.max(drag.moved || 0, Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0));
  movePad(e);
  m.st.x = clamp(e.clientX, 12, screenWidth() - 12);
  m.st.y = e.clientY + menuBar() + GRIP;
}

function grabOne(id, e) {
  const m = out[id];
  if (!S || !m || drag) return;
  if (e.preventDefault) e.preventDefault();
  pointer(e);
  stats.grabs++;
  man.grab(m.st);
  drag = { id, downAt: Date.now(), x0: e.clientX, y0: e.clientY, moved: 0 };
  showPad(e);
  follow(e);
  redraw(Date.now());
}

function onMove(e) {
  pointer(e);
  if (pull) { if (e.buttons === 0) letHouseGo(Date.now()); else pullHouse(Date.now()); return; }
  if (!drag) return;
  stats.moves++;
  // The button came up somewhere the page did not see.
  if (e.buttons === 0) { release(Date.now()); return; }
  follow(e);
  redraw(Date.now());
}

function onUp(e) {
  if (pull) { pointer(e); letHouseGo(Date.now()); return; }
  if (!drag) return;
  follow(e);
  release(Date.now());
}

// The whole page tells us about the mouse too (see shell.js), so they can
// see the pointer anywhere on the desktop, not only over a widget.
function onPage(e) {
  if (!e) return;
  if (e.type === "mouseup") onUp(e);
  else if (e.type === "mousemove") onMove(e);
  else pointer(e);
}

// One of them has been let go. Over the house, it is put indoors; anywhere
// else it falls.
function release(now) {
  const m = drag && out[drag.id], held = drag;
  drag = null;
  hidePad();
  if (!m) return;
  stats.drops++;
  // A press that was short and hardly moved is a click: it hops onto the
  // pointer for a ride.
  if (held.downAt !== undefined && now - held.downAt <= CLICK_MS && (held.moved || 0) <= CLICK_PX) { mount(m, now); redraw(now); return; }
  const h = houseRect(), st = m.st, x = st.x, y = st.y, middle = y - GRIP;
  if (h && x >= h.x - NEAR_HOUSE && x <= h.x + h.w + NEAR_HOUSE && middle >= h.y - NEAR_HOUSE && middle <= h.y + h.h + NEAR_HOUSE) {
    // One the user only lifted out and set down again does not sulk about it.
    feel(m.guest ? KIND.setDown : UNKIND.putBack, now);
    bringIn(m.id, now, x - h.left, !m.guest, middle - h.top);
    kick = Math.min(3, kick + 1.8);                 // the house swings when one is dropped into it
    note("put back");
  } else {
    man.letGo(st, x, y);
    // Let go with a flick, it is thrown.
    const fast = pointerSpeed(now);
    if (fast > 350) { st.step.vx = clamp(M.vx || 0, -700, 700); st.vy = clamp(M.vy || 0, -520, 200); st.say = "wheee!"; st.sayFor = 1; S.tossed = (S.tossed || 0) + 1; feel(UNKIND.thrown, now); note("thrown by hand"); }
    if (m.guest) m.homeAt = now + GUEST_HOME_MS;
    m.freeAt = now;
  }
  redraw(now);
}

// ------------------------------------------------------ playing with them
// It hops onto the pointer and rides there, wherever the pointer goes.
function mount(m, now) {
  const st = m.st;
  man.grab(st);                                      // nothing else moves it while it rides
  m.ride = { since: now };
  m.H.shots = [];
  st.say = "hup!"; st.sayFor = 0.9;
  if (m.handle) m.handle.style.pointerEvents = "none";   // so it never gets in the way of a click
  turns = [];
  M.movedAt = now;
  S.rides = (S.rides || 0) + 1;
  feel(KIND.ride, now);
  note("ride");
}

// It gets off. Over the house it climbs in where it is; anywhere else it
// drops to whatever is underneath.
function dismount(m, now, word) {
  const st = m.st, p = inHouse(st.x, st.y - 8, now);
  m.ride = null;
  if (m.handle) m.handle.style.pointerEvents = "auto";
  if (inRooms(p) && Math.abs(swing.a) < 4) { bringIn(m.id, now, p.x, false, p.y); kick = Math.min(3, kick + 0.8); return; }
  man.letGo(st, st.x, st.y);
  st.say = word; st.sayFor = 1.1;
  if (m.guest) m.homeAt = now + GUEST_HOME_MS;
  m.freeAt = now;
}

// The little games played with the pointer while it is in the house, and
// rocking the house to send them to sleep.
function stepPlay(now, dt) {
  // Rocked gently (never far enough to tip them over) for four seconds.
  const fallen = houseRules.inside(home).some((id) => ["spill", "recover"].indexOf(home.members[id].act) >= 0);
  const a = Math.abs(swing.a);
  // (To and fro it passes through the middle: only a real pause ends the rocking.)
  if (fallen || a >= houseRules.SPILL_AT) rocked = 0;
  else if (a >= 2.5) { rocked += dt; rockPause = 0; }
  else { rockPause += dt; if (rockPause > 1.5) rocked = 0; }
  if (rocked >= 4) { rocked = 0; if (houseRules.lull(home, now)) { S.lulls = (S.lulls || 0) + 1; feel(KIND.lull, now); note("rocked to sleep"); } }
  if (pull || drag || riders().length || now - M.seenAt > 1500 || a > 2) return;
  const p = inHouse(M.x, M.y, now);
  if (!inRooms(p)) return;
  const moving = now - (M.movedAt || 0) < 300, fast = pointerSpeed(now);
  const over = houseRules.memberAt(home, p.x, p.y);
  // Resting on one that is asleep: it wakes up.
  if (over && houseRules.asleep(home, over)) {
    if (hover.id !== over) hover = { id: over, since: now };
    else if (now - hover.since >= 800 && houseRules.wake(home, over, now)) { hover = { id: null, since: 0 }; greetAt = Math.max(greetAt, now + 3000); }      // (no wave on top of its "huh?")
    return;
  }
  hover.id = null;
  // Flicked upward through one of them: it bounces.
  if (over && moving && (M.vy || 0) < -500 && fast < 1800 && now >= playAt.bounce) { if (houseRules.bounce(home, over, now)) { playAt.bounce = now + 1200; turns = []; greetAt = Math.max(greetAt, now + 2000); } return; }
  // Round and round one of them: it gets dizzy.
  const by = over ? null : houseRules.nearest(home, p.x, p.y, 50);
  if (by) {
    const mb = home.members[by], angle = Math.atan2(p.y - (mb.y - 25), p.x - mb.x);
    if (circle.id !== by || now - circle.at > 400 || now - circle.from > 6000) circle = { id: by, sum: 0, last: angle, at: now, from: now };
    else {
      let d = angle - circle.last;
      if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
      circle.sum += d; circle.last = angle; circle.at = now;
      if (Math.abs(circle.sum) >= ROUND && now >= playAt.spin) { circle.sum = 0; circle.from = now; if (houseRules.spin(home, by, now)) { playAt.spin = now + 3000; greetAt = Math.max(greetAt, now + 4000); } return; }
    }
  }
  // Wiggled over one of them: tickled.
  if (over && turns.length >= 3 && now >= playAt.tickle) { if (houseRules.tickle(home, over, now)) { playAt.tickle = now + 1500; turns = []; feel(KIND.tickle, now); } return; }
  // Swooping in fast: they duck.
  if (fast > 1800 && now >= playAt.duck) { if (houseRules.duck(home, now)) { playAt.duck = now + 6000; feel(UNKIND.swoop, now); } return; }
  // Waiting just above a head: a high five.
  if (!moving && now - M.movedAt > 600 && now >= playAt.five) { if (houseRules.highFive(home, p.x, p.y, now)) { playAt.five = now + 4000; feel(KIND.five, now); } return; }
  // Drawn slowly along a floor: they run after it.
  const floor = p.y < UPPER ? 1 : 0, line = houseRules.floorY(floor);
  if (moving && !over && fast > 30 && fast < 700 && p.y >= line - 22 && p.y <= line + 4 && !(by && Math.abs(circle.sum) > 0.6)) houseRules.chase(home, p.x, floor, now);
}

// Those outside, standing on something: a pointer that sweeps through one
// knocks it flat, and one the user took out waves at a pointer that stops by it.
function stepOutside(now) {
  if (drag || now - M.seenAt > 1500) return;
  Object.keys(out).forEach((id) => {
    const m = out[id], st = m.st;
    if (m.ride || st.held || st.ledge === undefined || (st.step && st.step.type !== "walk" && st.step.type !== "idle")) return;
    const far = Math.hypot(M.x - st.x, M.y - (st.y - 26));
    if (far < 18 && Math.abs(M.vx || 0) > 900 && now - (M.movedAt || 0) < 150 && now >= (m.bowlAt || 0)) {
      man.begin(st, { type: "land", hard: true, for: 2.4, say: "oof" });
      st.queue = [];
      m.bowlAt = now + 4000;
      S.bowled = (S.bowled || 0) + 1;
      feel(UNKIND.bowled, now);
      note("bowled over");
      return;
    }
    if (m.guest && !m.friend && !m.homeward && far >= 18 && far < 48 && now - (M.movedAt || 0) > 700 && now >= (m.waveAt || 0)) {
      st.step = null; st.queue = [{ type: "idle", pose: "wave", for: 1.4 }];
      st.facing = M.x >= st.x ? 1 : -1;
      st.say = "hi!"; st.sayFor = 1.2;
      m.waveAt = now + 6000;
    }
  });
}

// One that is falling grabs the pointer if the pointer gets under it in time.
function stepCatch(now) {
  if (drag || now - M.seenAt > 300) return;
  Object.keys(out).forEach((id) => {
    const m = out[id], st = m.st;
    if (m.ride || st.held || !st.step || st.step.type !== "fall" || !m.freeAt || now - m.freeAt < 900 || (M.movedAt || 0) < m.freeAt + 300) return;
    if (Math.hypot(M.x - st.x, M.y - (st.y - 26)) > 24) return;
    mount(m, now);
    st.say = "caught!";
    S.catches = (S.catches || 0) + 1;
    feel(KIND.caught, now);
    note("caught");
  });
}

// Those riding, the one who got on first at the bottom.
const riders = () => Object.keys(out).filter((id) => out[id].ride).sort((a, b) => out[a].ride.since - out[b].ride.since);

function stepRides(now) {
  const ids = riders();
  turns = turns.filter((t) => now - t < SHAKE_MS);
  if (!ids.length) return;
  // Shaken off, or the pointer has stopped (or gone off to another window).
  if (turns.length >= SHAKE_TURNS) { ids.forEach((id) => dismount(out[id], now, "waah!")); turns = []; feel(UNKIND.shaken, now); note("shaken off"); return; }
  if (now - (M.movedAt || 0) > PARKED_MS) { ids.forEach((id) => dismount(out[id], now, "thanks!")); feel(KIND.thanks, now); return; }
  ids.forEach((id, k) => {
    const st = out[id].st;
    st.x = clamp(M.x + 2, 12, screenWidth() - 12);
    st.y = M.y + 4 - k * RIDE_SEAT;
    if (!st.say && pointerSpeed(now) > 900) { st.say = k % 2 ? "faster!" : "whee!"; st.sayFor = 0.8; }
  });
}

// One of those indoors is picked up, straight out of the house.
function takeOut(id, e, now) {
  if (!houseRules.takeOut(home, id)) return;
  addOut(id, man.newState(e.clientX, e.clientY + menuBar() + GRIP), now, true);
  note("picked up indoors");
  grabOne(id, e);
}

// The mouse button has gone down somewhere on the house.
function onHouseDown(e) {
  if (!S || !home || drag || pull || !e || typeof e.clientX !== "number") return;
  pointer(e);
  const now = Date.now(), p = inHouse(M.x, M.y, now);
  if (!p || p.x < -6 || p.x > BOX_W + 6 || p.y < NAIL.y - 6 || p.y > GROUND + 10) return;
  if (e.preventDefault) e.preventDefault();
  const id = houseRules.memberAt(home, p.x, p.y);
  if (id) { takeOut(id, e, now); return; }
  // On the hatch in the roof: it is shut, or opened again. While it is shut
  // nobody goes out on a raid (those already out can still come home).
  if (houseRules.onHatch(p.x, p.y)) {
    S.locked = houseRules.lock(home, !S.locked, now);
    if (!S.locked) S.nextPlanAt = Math.max(S.nextPlanAt, now + waitFor(FIRST_PLAN));
    save(SAVE, S);
    note(S.locked ? "hatch shut" : "hatch opened");
    redraw(now);
    return;
  }
  // Not on one of them: the house itself is taken hold of.
  pull = { from: roundNail(M.x, M.y, p.h), a0: swing.a, downAt: now, x: M.x, y: M.y, moved: 0, h: p.h, at: now };
  swing.w = 0;
  if (stats) stats.pulls = (stats.pulls || 0) + 1;
}

// The house follows the mouse round its nail.
function pullHouse(now) {
  if (!pull) return;
  pull.moved = Math.max(pull.moved, Math.hypot(M.x - pull.x, M.y - pull.y));
  if (pull.moved <= CLICK_PX) return;
  const was = swing.a, dt = Math.max(0.01, (now - pull.at) / 1000);
  swing.a = clamp(pull.a0 + roundNail(M.x, M.y, pull.h) - pull.from, -PULL_MOST, PULL_MOST);
  swing.w = clamp(0.5 * swing.w + 0.5 * ((swing.a - was) / dt), -260, 260);   // so it keeps going when let go
  pull.at = now;
  redraw(now);
}

// Let go of, it swings back on its ropes. A press that hardly moved was a
// knock on the wall.
function letHouseGo(now) {
  const p = pull;
  pull = null;
  if (!p) return;
  if (now - p.downAt <= CLICK_MS && p.moved <= CLICK_PX) {
    swing.w = 0;
    kick = Math.min(3, kick + 1.2);
    if (houseRules.startle(home, now)) note("knock");
  }
}

// ------------------------------------------------------------------ time
// One of them walks out of the door and climbs up the front of the house
// onto the roof.
function goOut(id, now) {
  const h = houseRect();
  if (!h) { houseRules.comeIn(home, id, SPOTS.door.x, false, GROUND - 1); return; }
  if (!raid) {
    // What kind of outing this is depends on how they feel about the user.
    const mood = S.mood || 0;
    const friendly = mood >= FRIENDLY || (S.outing === "friendly" && mood > 0), angry = mood <= ANGRY || (S.outing === "angry" && mood < 0);
    S.outing = null;
    raid = { team: { hits: 0 }, until: now + RAID_MAX_S * 1000, endAt: 0, over: false, friendly, angry };
    if (raid.friendly) { S.visits = (S.visits || 0) + 1; note("friendly visit"); } else { S.raids++; note(raid.angry ? "revenge raid" : "raid"); }
  }
  const st = man.newState(h.left + SPOTS.door.x, h.top + GROUND);
  st.facing = 1;
  man.begin(st, { type: "climb", toY: h.y, toX: h.left + SPOTS.door.x + 30 - 18 * Object.keys(out).length, land: "house" });
  addOut(id, st, now, raid.friendly);
  if (raid.friendly) { out[id].friend = true; out[id].homeAt = now + VISIT_MS; st.say = "hi!"; st.sayFor = 1.5; }
  else if (raid.angry) { st.say = "grr!"; st.sayFor = 1.5; }
  kick = Math.min(3, kick + 0.4);
}

// A friendly one keeps the pointer company: it walks along under it, and
// hops on for a ride if the pointer comes close.
function befriend(m, now) {
  const st = m.st;
  if (m.ride || st.held || m.homeward || now - M.seenAt > 2000) return;
  if (st.ledge !== undefined && (!st.step || st.step.type === "walk" || st.step.type === "idle") && now - (m.freeAt || 0) > 4000 && Math.hypot(M.x - st.x, M.y - (st.y - 26)) < 30) {
    mount(m, now);
    st.say = "ride!";
    return;
  }
  if (now < m.replanAt || hunt.busy(st) || st.ledge === undefined || !world) return;
  m.replanAt = now + 1500;
  const here = man.ledgeOf(world, st.ledge);
  if (!here) return;
  const to = clamp(M.x, here.x0 + 6, here.x1 - 6);
  if (st.step && st.step.type === "walk" && Math.abs(st.step.x - to) < 20) return;      // already on its way there
  if (Math.abs(to - st.x) > 12) { st.step = null; st.queue = [{ type: "walk", x: to, fast: 2 }, { type: "idle", pose: "wave", for: 1.2 }]; }
}

// One of them is now outside. guest: the user took it out by hand, so it
// is not after the mouse, and goes home by itself once it is put down.
function addOut(id, st, now, guest) {
  const H = hunt.newHunt(now, raid && raid.angry ? 1500 : 4500);      // angry, they waste no time
  H.choices = byId(id).weapons.slice();
  H.team = raid ? raid.team : { hits: 0 };
  if (guest) { H.weapon = null; H.phase = "rest"; H.until = Infinity; }
  const handle = document.createElement("div");
  handle.style.cssText = "position:absolute;width:" + HANDLE_W + "px;height:" + HANDLE_H + "px;cursor:grab;z-index:6;";
  handle.addEventListener("mousedown", (e) => grabOne(id, e));
  handle.addEventListener("mousemove", onMove);
  handle.addEventListener("mouseup", onUp);
  if (layer) layer.appendChild(handle);
  out[id] = { id, st, H, handle, homeward: false, replanAt: 0, guest: !!guest, homeAt: 0, ride: null };
  world = null;
}

// One of them is indoors again. With no place given it comes in by the
// hatch in the roof. x, y: where in the house the mouse let it go.
function bringIn(id, now, x, sulks, y) {
  const m = out[id];
  if (!m) return;
  if (layer && m.handle) layer.removeChild(m.handle);
  delete out[id];
  houseRules.comeIn(home, id, x, sulks, y);
  if (!Object.keys(out).length) {
    // (After a raid they wait a while before the next plan. One the user
    // only took out to play with changes nothing.)
    if (raid) S.nextPlanAt = now + waitFor(LATER_PLAN);
    if (raid && raid.angry) S.mood = Math.max(S.mood || 0, ANGRY + 2);      // they have had their revenge
    raid = null;
    save(SAVE, S);
  }
}

// The raid is over: weapons away, and home they go.
function callOff() {
  if (!raid || raid.over) return;
  raid.over = true;
  Object.keys(out).forEach((id) => {
    const m = out[id];
    m.homeward = true;
    m.H.weapon = null;
    m.H.phase = "rest";
    m.H.until = Infinity;
    m.H.shots = [];
  });
}

// Head for the roof of the house, and in by the hatch.
function headHome(m, now) {
  const st = m.st, h = houseRect();
  if (!h) return;                                    // no house on the page: wander until it is back
  if (st.step && st.step.enter) { if (st.t >= st.step.for * 0.9) { bringIn(m.id, now); kick = Math.min(3, kick + 0.6); } return; }
  if (hunt.busy(st) || now < m.replanAt) return;
  m.replanAt = now + 1000;
  if (st.ledge === "house") {
    // Walk to the chimney and straight in. (Both are lined up together: if
    // the walk ended with nothing after it, he would wander off again
    // before this was looked at next.)
    const hatch = h.left + HATCH, drop = { type: "idle", pose: "crouch", for: 0.6, lock: true, enter: true };
    st.queue = [];
    if (Math.abs(st.x - hatch) < 1) man.begin(st, drop);
    else { st.step = null; st.queue = [{ type: "walk", x: hatch, fast: 2 }, drop]; }
    return;
  }
  const path = man.route(world, st.ledge, "house");
  if (path && path.length) { st.step = null; st.queue = man.travel(path[0], 2); return; }
  // No way to climb there from here: get as near as this ledge allows, and
  // then make one great leap for the nearest corner of the roof.
  const here = man.ledgeOf(world, st.ledge);
  if (!here) return;
  const corner = st.x < h.x + h.w / 2 ? h.x + 12 : h.x + h.w - 12;
  const near = clamp(corner, here.x0 + 4, here.x1 - 4);
  st.queue = [];
  if (Math.abs(near - st.x) > 4 && Math.abs(corner - st.x) > 200) { st.step = null; st.queue = [{ type: "walk", x: near, fast: 2 }]; return; }
  const far = Math.hypot(corner - st.x, h.y - st.y);
  man.begin(st, { type: "leap", toX: corner, toY: h.y, dur: clamp(0.5 + far / 500, 0.5, 1.8), height: 60, hang: 0.05 });
}

function tick() {
  if (!S || !home) return;
  const now = Date.now(), dt = clamp((now - last) / 1000, 0, MAX_DT);
  last = now;
  if (drag && now - lastDrag > LOST_MOUSE_MS) release(now);
  if (pull && now - M.seenAt > LOST_MOUSE_MS) letHouseGo(now);
  // Feelings fade.
  if (S.mood) S.mood = S.mood > 0 ? Math.max(0, S.mood - dt / CALM_S) : Math.min(0, S.mood + dt / CALM_S);
  kick *= Math.exp(-dt / 3);
  // Let go of, the house swings back on its ropes and settles.
  if (!pull) {
    swing.w += (-SWING_K * swing.a - SWING_C * swing.w) * dt;
    swing.a = clamp(swing.a + swing.w * dt, -PULL_MOST, PULL_MOST);
    if (Math.abs(swing.a) < 0.02 && Math.abs(swing.w) < 0.05) { swing.a = 0; swing.w = 0; }
  }
  stepRides(now);
  stepCatch(now);
  stepOutside(now);
  // Life indoors only goes on while the house can be seen.
  if (house.shown()) {
    // Tipped far enough, those inside lose their footing.
    const steady = Math.abs(tilt(now)) < houseRules.SETTLE_AT;
    const fallen = () => houseRules.inside(home).filter((id) => home.members[id].act === "spill").length;
    const before = fallen();
    const spoiled = houseRules.tip(home, tilt(now), dt, now, rng);
    if (spoiled.indexOf("plan") >= 0) S.nextPlanAt = now + waitFor(FIRST_PLAN);
    if (!before && fallen()) { S.spills = (S.spills || 0) + 1; feel(UNKIND.tipped, now); note("house tipped"); }
    // The pointer has come to visit: now and then, one of them waves at it.
    if (steady && !pull && !drag && now >= greetAt && now - M.seenAt < 1500 && !riders().length) {
      const p = inHouse(M.x, M.y, now);
      if (inRooms(p) && houseRules.greet(home, p.x, p.y < UPPER ? 1 : 0, now)) greetAt = now + GREET_GAP_MS;
    }
    if (!home.plan) stepPlay(now, dt);
    if (steady && !S.locked && !home.plan && !raid && !Object.keys(out).length && now >= S.nextPlanAt) {
      if (!houseRules.startPlan(home, now, rng, 2 + rng.int(2))) S.nextPlanAt = now + MINUTE;
    }
    houseRules.stepHome(home, dt, now, rng).forEach((e) => { if (e.type === "exit") goOut(e.id, now); });
  }
  const ids = Object.keys(out);
  if (ids.length) {
    if (!world || now - worldAt > 2000) { world = measure(); worldAt = now; }
    ids.forEach((id) => {
      const m = out[id];
      if (!m) return;
      // One the user took out goes home by itself a while after it is put down.
      if (m.guest && m.homeAt && now >= m.homeAt && !m.st.held) { m.homeward = true; m.homeAt = 0; }
      if (m.friend) befriend(m, now);
      const happened = m.ride ? [] : hunt.step(m.H, m.st, world, M, now, dt, rng);
      const say = (answer) => { if (stats) stats.real = answer || "no answer"; };
      // Bare hands: the pointer is dragged off toward the nearest of the
      // others, or straight down if there is nobody else out. (Not if that
      // same blow was the third hit: then it is thrown instead.)
      if (happened.indexOf("drag") >= 0 && happened.indexOf("throw") < 0) {
        let to = { x: M.x, y: Math.min(DESKTOP_FLOOR - 10, M.y + 170) }, best = Infinity;
        ids.forEach((o) => { if (o === id || !out[o]) return; const far = Math.hypot(out[o].st.x - M.x, out[o].st.y - M.y); if (far < best) { best = far; to = { x: out[o].st.x, y: out[o].st.y - 34 }; } });
        realMouse.throwTo(M.x, M.y, to.x, to.y).then(say);
        M.x = to.x; M.y = to.y;                       // that is where it is now
        S.dragged = (S.dragged || 0) + 1;
        note("mouse dragged");
      }
      happened.forEach((what) => {
        if (what !== "throw" && what !== "trap") return;
        // These two are done to the real pointer.
        if (what === "trap") { S.trapped++; realMouse.hold(M.x, M.y, hunt.TRAP_MS / 1000).then(say); if (raid) raid.endAt = now + hunt.TRAP_MS + 500; }
        else {
          S.thrown++;
          const bottom = (typeof window !== "undefined" && window.screen && window.screen.height) || DESKTOP_FLOOR + 97;
          realMouse.throwTo(M.x, M.y, CORNER, bottom - CORNER).then(say);
          M.seenAt = 0;
          if (raid) raid.endAt = now + 3500;
        }
        save(SAVE, S);
        note(what === "throw" ? "mouse thrown" : "mouse trapped");
      });
      if (out[id] && m.homeward && !m.st.held) headHome(m, now);
      if (out[id]) man.step(world, m.st, dt, rng);
    });
    if (raid && !raid.over && ((raid.endAt && now >= raid.endAt) || now >= raid.until)) callOff();
  }
  redraw(now);
  if (now - lastSave > 10000) { save(SAVE, S); lastSave = now; }
}

export const crew = {
  // layerRoot: an empty box on the page that those outside are drawn in.
  start(layerRoot) {
    if (typeof window !== "undefined" && window.__arcadeWalkerStop) {
      try { window.__arcadeWalkerStop(); } catch (e) {}
    }
    crew.stop();
    const now = Date.now();
    layer = layerRoot;
    rng = fresh();
    stats = newStats();
    S = normalise(load(SAVE, null), now);
    home = houseRules.newHome();          // everyone starts the day indoors
    home.locked = !!S.locked;
    out = {};
    raid = null;
    drag = null;
    pull = null;
    swing = { a: 0, w: 0 };
    playAt = { tickle: 0, five: 0, duck: 0, bounce: 0, spin: 0 };
    hover = { id: null, since: 0 };
    circle = { id: null, sum: 0, last: 0, at: 0, from: 0 };
    rocked = 0;
    turns = [];
    greetAt = now + 5000;
    world = null;
    last = now;
    lastSave = now;
    lastArt = null;
    art = document.createElement("div");
    art.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:4;";
    layer.appendChild(art);
    save(SAVE, S);
    timer = setInterval(tick, TICK_MS);
    if (typeof window !== "undefined") { window.__arcadeWalkerStop = crew.stop; window.__arcadePointer = onPage; }
    tick();
  },

  stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (S) save(SAVE, S);
    hidePad();
    if (layer) {
      Object.keys(out).forEach((id) => { if (out[id].handle) layer.removeChild(out[id].handle); });
      if (art) layer.removeChild(art);
    }
    if (typeof window !== "undefined" && window.__arcadePointer === onPage) window.__arcadePointer = null;
    art = layer = null;
    S = null; home = null; out = {}; raid = null; drag = null; pull = null;
  },

  // The house has been put on the page (or, with null, taken off it).
  setHouse(box) {
    if (houseBox && houseBox.removeEventListener) houseBox.removeEventListener("mousedown", onHouseDown);
    houseBox = box;
    houseSeen = null;
    pull = null;
    // The house can be taken hold of, and so can those in it.
    if (box && box.addEventListener) { box.addEventListener("mousedown", onHouseDown); if (box.style) box.style.cursor = "grab"; }
    world = null;
    if (box && S) redraw(Date.now());
  },

  tick, pointer: onPage,
  measureWith(fn) { measureFn = fn; world = null; },
  // For tests and for trying things: call them to the chalkboard now.
  planNow() { if (S) S.nextPlanAt = 0; },
  // For the report from the real desktop.
  report() {
    if (!S || !home) return null;
    const now = Date.now(), h = houseRect();
    return {
      indoors: houseRules.inside(home).map((id) => { const m = home.members[id]; return byId(id).name + ": " + (m.order ? (m.order.group ? "together: " + m.order.group : "at the plan") : m.act); }),
      together: home.group ? home.group.id : null,
      outside: Object.keys(out).map((id) => ({ who: byId(id).name, doing: out[id].st.held ? "held" : out[id].st.step ? out[id].st.step.type : "thinking", weapon: out[id].H.weapon, on: out[id].st.ledge, goingHome: out[id].homeward })),
      plan: home.plan ? home.plan.phase : null, raid: raid ? (raid.over ? "over, going home" : "on") : null,
      nextPlanInSeconds: Math.round((S.nextPlanAt - now) / 1000),
      raids: S.raids, mouseThrown: S.thrown, mouseTrapped: S.trapped, mouseDragged: S.dragged, houseTilt: Math.round(tilt(now) * 100) / 100,
      mood: Math.round((S.mood || 0) * 10) / 10, feeling: (S.mood || 0) <= ANGRY ? "angry" : (S.mood || 0) >= FRIENDLY ? "friendly" : "as usual", friendlyVisits: S.visits || 0,
      riding: riders().map((id) => byId(id).name), rides: S.rides || 0, houseTipped: S.spills || 0, thrownByHand: S.tossed || 0, housePulled: !!pull,
      house: h ? { x: Math.round(h.x), y: Math.round(h.y), w: h.w, h: h.h } : null,
      pointerSeenSecondsAgo: M.seenAt ? Math.round((now - M.seenAt) / 1000) : null,
      mouse: stats,
    };
  },
  peek: () => ({ S, home, out, raid, drag, M, world, art, pad, timer, layer, stats, houseRect, swing, pull, riders, tilt, turns, rocked, playAt }),
  houseDown: onHouseDown, feel, ANGRY, FRIENDLY,
};

// The widget attaches this to the empty box those outside are drawn in. It
// is always the same function, so redrawing the panels does not restart them.
export function crewHost(root) {
  if (root) crew.start(root);
  else crew.stop();
}
