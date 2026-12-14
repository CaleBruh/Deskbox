// Where the widgets go: five ready-made setups, and one arrangement of
// your own.
//
// Every widget has a place on the screen: the eighteen plain text panels and
// the column of panels (with the clock and the house under it). The app's
// Settings window shows the six choices and picks one. "Rearrange Widgets"
// puts a dashed box over every widget, to drag:
//
//   drag a box            move that widget
//   arrow keys            nudge the last one touched by 1 point (Shift: 10)
//   Esc or Enter          done
//
// Rearranging always changes "My own". If a ready-made setup is in use, My
// own starts as a copy of it. The five ready-made setups never change.
//
// Places are measured from the top left of the screen, in points, the same
// way as the map in arcade/decor/desktop-map.js. Moving a text panel changes
// its line in that map (the same objects), so the crew climbs on it where
// it now is.
import { DESKTOP_MAP, DESKTOP_FLOOR } from "./arcade/decor/desktop-map.js";
import { load, save } from "./arcade/storage.js";
import { log } from "./host.js";

export const SAVE_KEY = "deskLayouts_v2";
export const PRESETS = ["Classic", "Mirrored", "Column on the left", "Column between", "Spread out"];
export const OWN = PRESETS.length;               // the number of "My own"
export const CHOICES = PRESETS.concat(["My own"]);
export const COLUMN = { id: "column", x: 1116, y: 55, w: 348, h: 200 };   // the column's first place; its height changes, 200 is for keeping it on the screen

// The places the widgets had before anything moved them.
const FIRST = DESKTOP_MAP.map((m) => ({ id: m.id, x: m.x, y: m.y, w: m.w, h: m.h })).concat([Object.assign({}, COLUMN)]);

export const widgetIds = () => FIRST.map((w) => w.id);
export const widgetSizes = () => FIRST.map((w) => ({ id: w.id, w: w.w, h: w.h }));
const sizeOf = (id) => FIRST.find((w) => w.id === id);

// ---- the rules (no page needed, so they can be checked on their own)

// The text panels stand in three stacks (A, B, C, by where they first
// were), with the long Sessions line under them. Each setup says where the
// stacks, the column and the Sessions line go across the screen. Up and
// down nothing changes.
const stackOf = (w) => (w.id === "g:Sessions" ? "S" : w.x < 300 ? "A" : w.x < 700 ? "B" : "C");

export function presetSpots(n, width) {
  const W = 348, edge = 24;
  let across;
  if (n === 2) across = { column: edge, A: 388, B: 752, C: 1116, S: 388 };
  else if (n === 3) across = { A: edge, column: 388, B: 752, C: 1116, S: edge };
  else if (n === 4) {
    // Spread evenly over the whole width, the column at the right edge.
    const column = width - edge - W, gap = Math.max(16, Math.round((column - edge - 3 * W) / 3));
    across = { A: edge, B: edge + W + gap, C: edge + 2 * (W + gap), column, S: edge };
  } else across = { A: 24, B: 388, C: 752, column: 1116, S: 24 };       // Classic (and Mirrored, below)
  const spots = {};
  FIRST.forEach((w) => {
    const x = w.id === "column" ? across.column : across[stackOf(w)];
    spots[w.id] = { x: n === 1 ? width - x - w.w : x, y: w.y };       // Mirrored: Classic, left for right
  });
  return spots;
}

// Keep a widget on the screen and above the crew's floor. top: the height
// of the menu bar; height: the screen's height.
export function keepOnScreen(id, x, y, width, height, top) {
  const w = sizeOf(id);
  if (!w) return null;
  const n = (v, fallback) => (typeof v === "number" && isFinite(v) ? Math.round(v) : fallback);
  const lowest = id === "column" ? height - 60 : DESKTOP_FLOOR - w.h;
  return {
    x: Math.max(0, Math.min(width - w.w, n(x, w.x))),
    y: Math.max(top, Math.min(Math.max(top, lowest), n(y, w.y))),
  };
}

// Every widget's place in setup n (0 to 4) or in My own (5), on this screen.
export function spotsFor(state, n, width, height, top) {
  const from = n === OWN ? state.own : presetSpots(n, width);
  const spots = {};
  widgetIds().forEach((id) => { const p = from[id]; spots[id] = keepOnScreen(id, p.x, p.y, width, height, top); });
  return spots;
}

// What was saved, made safe: a choice from 0 to 5, and a place in My own for
// every widget (Classic's, where one is missing).
export function cleanSaved(saved, width, height, top) {
  const s = saved && typeof saved === "object" ? saved : {};
  const c = Number(s.current);
  const out = { v: 2, current: Number.isInteger(c) && c >= 0 && c <= OWN ? c : 0, own: {}, ownMade: s.ownMade === true };
  const had = s.own && typeof s.own === "object" ? s.own : {};
  const classic = presetSpots(0, width);
  widgetIds().forEach((id) => {
    const p = had[id] && typeof had[id] === "object" ? had[id] : classic[id];
    out.own[id] = keepOnScreen(id, p.x, p.y, width, height, top);
  });
  return out;
}

// ---- on the page

let state = null;
let moving = false, picked = null, drag = null;
let hooks = { placeTextPanels: () => {} };
let layer = null, banner = null;
const boxes = {};

const screenSize = () => {
  const top = Number((window.__HOST || {}).top) || 0;
  return { width: window.innerWidth || 1710, height: (window.innerHeight || 1073) + top, top };
};
const shownSpots = () => { const { width, height, top } = screenSize(); return spotsFor(state, state.current, width, height, top); };

function keep() {
  if ((window.__HOST || {}).selfTest) return;       // a trial changes nothing that is kept
  save(SAVE_KEY, state);
}

// Tell the app what the choices are, which is in use, and whether widgets
// are being moved, so its Settings window can draw small pictures of them.
function tellApp() {
  const { width, height, top } = screenSize();
  const layouts = CHOICES.map((name, n) => ({ name, spots: spotsFor(state, n, width, height, top) }));
  try {
    window.webkit.messageHandlers.host.postMessage({ kind: "layout", current: state.current, moving, ownMade: state.ownMade,
      screen: { width, height, top }, widgets: widgetSizes(), layouts });
  } catch (e) {}
}

// Put every widget where the choice in use says.
function apply() {
  const spots = shownSpots();
  const top = screenSize().top;
  DESKTOP_MAP.forEach((m) => { const p = spots[m.id]; if (p) { m.x = p.x; m.y = p.y; } });
  const c = spots.column;
  document.documentElement.style.setProperty("--column-x", c.x + "px");
  document.documentElement.style.setProperty("--column-y", (c.y - top) + "px");
  hooks.placeTextPanels();
  if (moving) drawBoxes();
}

// Read what was saved and put the widgets in place. Called once, before
// anything else is drawn. placeTextPanels: moves the text panels to where
// the map now says.
export function startLayout(given) {
  hooks = Object.assign(hooks, given || {});
  const { width, height, top } = screenSize();
  state = cleanSaved(load(SAVE_KEY, null), width, height, top);
  apply();
  tellApp();
  // The app's Settings window talks to the page through this.
  window.__deskLayout = (ask) => {
    ask = ask || {};
    if (Number.isInteger(ask.use)) useLayout(ask.use);
    if (ask.rearrange) startMoving();
    if (ask.move === false) stopMoving();
    if (ask.tell) tellApp();
    return layoutReport();
  };
}

export function useLayout(n) {
  if (!state || !(n >= 0 && n <= OWN)) return;
  state.current = n;
  apply(); keep(); tellApp();
  log("layout: " + CHOICES[n]);
}

// From here on the changes go to My own. If a ready-made setup is in use,
// My own starts as a copy of it.
function makeOwn() {
  if (state.current === OWN) return;
  state.own = shownSpots();
  state.current = OWN;
}

// Move one widget (for dragging and nudging, and for the self-test).
export function moveWidget(id, x, y) {
  const { width, height, top } = screenSize();
  const p = keepOnScreen(id, x, y, width, height, top);
  if (!p) return;
  makeOwn();
  state.own[id] = p;
  state.ownMade = true;
  apply();
}

export function layoutReport() {
  return { current: state ? state.current : null, name: state ? CHOICES[state.current] : null, moving, spots: state ? shownSpots() : null };
}

export const isMoving = () => moving;

// ---- rearranging: a box over each widget, to drag

export function startMoving() {
  if (moving) return;
  makeOwn();
  moving = true;
  apply();
  layer = document.createElement("div");
  layer.className = "movers";
  banner = document.createElement("pre");
  banner.className = "movers-banner";
  banner.textContent = "REARRANGING WIDGETS   drag a box to move it   arrow keys nudge   Esc when done";
  layer.appendChild(banner);
  widgetIds().forEach((id) => {
    const box = document.createElement("div");
    box.className = "mover";
    const label = document.createElement("pre");
    label.textContent = id === "column" ? "the column" : id.slice(2);
    box.appendChild(label);
    box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const p = state.own[id];
      picked = id;
      drag = { id, dx: e.clientX - p.x, dy: e.clientY + screenSize().top - p.y };
      try { box.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
      drawBoxes();
    });
    box.addEventListener("pointermove", (e) => {
      if (!drag || drag.id !== id) return;
      moveWidget(id, e.clientX - drag.dx, e.clientY + screenSize().top - drag.dy);
    });
    const end = () => { if (drag && drag.id === id) { drag = null; keep(); } };
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
    boxes[id] = box;
    layer.appendChild(box);
  });
  document.body.appendChild(layer);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", swallow, true);
  drawBoxes();
  keep();
  tellApp();
}

export function stopMoving() {
  if (!moving) return;
  moving = false; drag = null; picked = null;
  window.removeEventListener("keydown", onKey, true);
  window.removeEventListener("keyup", swallow, true);
  if (layer) layer.remove();
  layer = null; banner = null;
  Object.keys(boxes).forEach((k) => delete boxes[k]);
  keep();
  tellApp();
}

// Keys belong to the boxes while rearranging: nothing reaches the games.
function swallow(e) { e.stopImmediatePropagation(); e.preventDefault(); }

function onKey(e) {
  swallow(e);
  if (e.key === "Escape" || e.key === "Enter") { stopMoving(); return; }
  const step = e.shiftKey ? 10 : 1;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (d && picked) {
    const p = state.own[picked];
    moveWidget(picked, p.x + d[0], p.y + d[1]);
    keep();
  }
}

function drawBoxes() {
  if (!layer) return;
  const { top } = screenSize();
  widgetIds().forEach((id) => {
    const box = boxes[id], p = state.own[id];
    let h = sizeOf(id).h;
    if (id === "column") {
      const root = document.querySelector(".arcade-root");
      if (root) h = Math.max(40, Math.round(root.getBoundingClientRect().height));
    }
    box.style.left = p.x + "px";
    box.style.top = (p.y - top) + "px";
    box.style.width = sizeOf(id).w + "px";
    box.style.height = h + "px";
    box.classList.toggle("picked", id === picked);
  });
}
