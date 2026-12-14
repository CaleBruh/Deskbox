// Opening and closing games, key presses, and closing a game that has been
// left alone.
//
// Every game is a small module with start(root) and stop(). A game is
// started when its panel is opened and stopped when it is closed, so a
// hidden game has no timers running and uses no power.
import { run } from "../host.js";
import { GAMES } from "./games/index.js";
import { backupNow, restoreIfEmpty, stopStorage } from "./storage.js";
import { writeReport, noteKey } from "./report.js";

// A game left open with no clicks, mouse movement or keys closes itself
// after this long.
export const IDLE_MS = 2 * 60 * 1000;

// ---- pausing when you leave the desktop
//
// While a game is open, the shell asks macOS once a second which app is in
// front. If it is the desktop (Finder, or Übersicht itself after a click
// on the widget) the game runs. If it is anything else, such as a browser,
// the game is paused, and it carries on when the desktop is in front again.
// The question is one small command that takes about a hundredth of a
// second, and it is only asked while a game is open.
const FRONT_COMMAND = '/usr/bin/lsappinfo info -only bundleid "$(/usr/bin/lsappinfo front)"';
const DESKTOP_APPS = ["com.apple.finder", "tracesOf.Uebersicht", "local.deskbox"];
const WATCH_MS = 1000;

// Pull the app's id out of the command's answer, which looks like
// "CFBundleIdentifier"="com.apple.finder". Gives "" if it makes no sense.
export function parseFront(output) {
  const found = /"CFBundleIdentifier"\s*=\s*"([^"]+)"/.exec(String(output || ""));
  return found ? found[1] : "";
}
// true: the desktop is in front. false: another app is. null: cannot tell.
export function onDesktop(appId) {
  if (!appId) return null;
  return DESKTOP_APPS.indexOf(appId) >= 0;
}

let paused = false;        // is the open game paused because you are away
let lastFront = "";        // the last app seen in front
let watchTimer = null;

function setPaused(want) {
  if (!running || want === paused) return;
  paused = want;
  try {
    if (want && running.pause) running.pause();
    if (!want && running.resume) running.resume();
  } catch (e) {
    // A game that fails to pause must not break the column.
  }
  if (!want) noteInput(); // coming back counts as activity
  setTimeout(() => writeReport(want ? "paused" : "resumed", { front: lastFront }), 300);
}

// Ask which app is in front and pause or resume to match. If the answer
// cannot be read, nothing changes.
export function checkFront() {
  if (!running) return Promise.resolve(null);
  return run(FRONT_COMMAND).then((output) => {
    const here = onDesktop(parseFront(output));
    if (here === null || !running) return null;
    lastFront = parseFront(output);
    setPaused(!here);
    return here;
  }).catch(() => null);
}
export const isPaused = () => paused;

let running = null;        // the game that is open right now, if any
let closeGame = () => {};  // asks the widget to close it
let lastInput = 0;         // when the player last did something
let idleTimer = null;

function startGame(id, root) {
  stopGame();
  const game = GAMES[id];
  if (!game) {
    root.textContent = "no game called " + id;
    return;
  }
  running = game;
  paused = false;
  lastInput = Date.now();
  idleTimer = setInterval(() => checkIdle(Date.now()), 5000);
  watchTimer = setInterval(checkFront, WATCH_MS);
  try {
    game.start(root);
  } catch (e) {
    root.textContent = "could not start " + id + ": " + e.message;
  }
  setTimeout(() => writeReport("opened " + id), 300);
}

function stopGame() {
  if (!running) return;
  if (idleTimer) { clearInterval(idleTimer); idleTimer = null; }
  if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
  paused = false;
  // A game may hand over a few measurements (how long its work took) to go
  // in the report from the real desktop.
  let measured;
  try {
    if (running.report) measured = running.report() || undefined;
  } catch (e) {}
  try {
    running.stop();
  } catch (e) {
    // A game that fails to stop must not block the others.
  }
  running = null;
  backupNow();
  setTimeout(() => writeReport("closed", measured ? { measured } : undefined), 300);
}

// gameHost("desk-plant") gives the function that the widget attaches to the
// empty box where the game goes. The same function is handed back every
// time, so a redraw of the panel text does not restart the game.
const hosts = {};
export function gameHost(id) {
  if (!hosts[id]) {
    hosts[id] = (root) => {
      if (root) startGame(id, root);
      else if (running === GAMES[id]) stopGame();
    };
  }
  return hosts[id];
}

// The player did something. "now" is only passed in by the tests.
export function noteInput(now) {
  lastInput = now === undefined ? Date.now() : now;
}

// Close the open game if it has been left alone too long. Closing saves it
// first, so nothing is lost. Gives true if it closed something.
export function checkIdle(now) {
  if (!running || now - lastInput < IDLE_MS) return false;
  closeGame();
  return true;
}

// The names a game sees for key presses: "left", "right", "up", "down",
// "space", "enter", or a single lowercase letter or digit. Anything else
// gives null and is left alone.
const NAMES = {
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down",
  " ": "space", Spacebar: "space", Enter: "enter",
};
export function keyName(e) {
  if (NAMES[e.key]) return NAMES[e.key];
  if (e.key && e.key.length === 1 && /[a-z0-9]/i.test(e.key)) return e.key.toLowerCase();
  return null;
}

// Set everything up. "close" is how the shell asks the widget to close the
// open game.
export function initShell(close) {
  closeGame = close;

  const onKeyDown = (e) => {
    noteKey(e.key);
    if (e.key === "Escape") { closeGame(); return; }
    if (!running || e.metaKey || e.ctrlKey || e.altKey) return;
    const name = keyName(e);
    if (!name) return;
    noteInput();
    e.preventDefault(); // so Space and the arrows do nothing else
    if (paused) { checkFront(); return; } // a key while paused: look again, do not play it
    if (running.key) running.key(name);
  };
  const onKeyUp = (e) => {
    if (!running) return;
    const name = keyName(e);
    if (name && running.keyUp) running.keyUp(name);
  };
  // Mouse movement or a click anywhere in the column counts as activity.
  // A click on a paused game means you are back, so check straight away.
  const onMouse = (e) => {
    // The stickman wants to know where the pointer is, wherever it is.
    if (typeof window !== "undefined" && window.__arcadePointer) window.__arcadePointer(e);
    if (!running || !e.target || !e.target.closest || !e.target.closest(".arcade-root")) return;
    noteInput();
    if (paused && e.type === "mousedown") checkFront();
  };
  // The window stops being the active one the moment you click another
  // app, and becomes it again when you click the widget. Do not wait for
  // the once-a-second check: look straight away.
  const onBlur = () => { checkFront(); };
  const onFocus = () => { checkFront(); };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  document.addEventListener("mousemove", onMouse);
  document.addEventListener("mousedown", onMouse);
  document.addEventListener("mouseup", onMouse);
  window.addEventListener("blur", onBlur);
  window.addEventListener("focus", onFocus);

  // When Übersicht reloads the widget (after a file is edited), the old copy
  // is thrown away without warning. Clean up after it here.
  if (window.__arcadeStop) window.__arcadeStop();
  window.__arcadeStop = () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    document.removeEventListener("mousemove", onMouse);
    document.removeEventListener("mousedown", onMouse);
    document.removeEventListener("mouseup", onMouse);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("focus", onFocus);
    stopGame();
    stopStorage();
  };

  // The five old game widgets left timers running in the page, even after
  // their files were moved away. The old Desk Plant would keep overwriting
  // the save every 5 seconds. Each old game left a "stop" function; call it.
  ["__deskPlantStop", "__asteroidStop", "__antFarmStop", "__numberRecallStop", "__lightsOutStop"].forEach((name) => {
    try {
      if (typeof window[name] === "function") window[name]();
      window[name] = null;
    } catch (e) {}
  });

  // Saves: bring them back from the file if the browser storage is empty,
  // otherwise make sure the file has a copy of what is there now.
  restoreIfEmpty().then((restored) => { if (!restored) backupNow(); });

  // Measure the column once it has had time to draw.
  setTimeout(() => writeReport("loaded"), 2500);
}
