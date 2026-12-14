// The page the app shows: a column of six info panels, each hiding games,
// and under them a big clock and the crew's house.
//
// Each panel has a small plus sign at the end of its title line. Clicking it
// swaps the panel's text for a menu of games; clicking the minus sign, or
// pressing Esc, brings the text back. The clock and the house are shown
// while no game is open.
//
// The text of the first five panels comes from a script that is run once a
// minute. The sixth lists the best scores saved here.
import { run, log } from "./host.js";
import { PANELS } from "./arcade/config.js";
import { restoreIfEmpty } from "./arcade/storage.js";
import { initialState, updateState, view, init, refreshFrequency, commandFor } from "./column.js";
import { draw } from "./draw.js";
import { startTextPanels, textPanelReport, placeTextPanels } from "./textpanels.js";
import { startLayout, isMoving, useLayout, moveWidget, layoutReport } from "./layout.js";

const COMMAND = commandFor(window.__HOST.scripts);

// What the column remembers (see column.js), and the tree drawn last time.
let state = initialState;
let drawn = null;
let desk = null, timer = null;

// Every change goes through here: work out what is remembered now, then
// make the page match. A game or the decorations are only started or
// stopped when they change, never on a refresh of the text.
function dispatch(event) {
  state = updateState(event, state);
  drawn = draw(desk, view(state, dispatch), drawn);
}

// Ask the script for the panels' text. If it fails, the last good text stays.
function refresh() {
  return run(COMMAND).then(
    (output) => { dispatch({ type: "COMMAND_RAN", output }); return !!output; },
    () => { dispatch({ type: "COMMAND_RAN", error: true }); return false; });
}

// The app says where the pointer is, thirty times a second while it moves.
// The answer says whether the page has drawn something there: if so the app
// lets clicks reach the page, and if not they go through to the desktop.
// Over bare desktop the page gets no mouse events of its own, so the crew
// is told where the pointer is from here.
//
// While the widgets are being moved, the page takes every click.
window.__hostPointer = (x, y, buttons) => {
  if (isMoving()) return true;
  const at = document.elementFromPoint(x, y);
  const drawn = !!(at && at.closest && at.closest(".arcade-root"));
  if (!drawn && window.__arcadePointer) window.__arcadePointer({ type: "mousemove", clientX: x, clientY: y, buttons: buttons || 0, target: null });
  return drawn;
};

function start() {
  startLayout({ placeTextPanels });       // where everything goes (see layout.js), before anything is drawn
  startTextPanels(document.getElementById("textpanels"));
  desk = document.getElementById("desk");
  init(dispatch);
  dispatch({ type: "START" });      // the first drawing
  refresh();
  timer = setInterval(refresh, refreshFrequency);
  window.__deskReady = true;
}

// For the app's --selftest: try the real page without anyone looking, and
// say what happened.
window.__deskSelfTest = async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ready: !!window.__deskReady, inner: [window.innerWidth, window.innerHeight], screen: [window.screen.width, window.screen.height] };
  try {
    out.echo = (await run("printf 'hello from the shell'")).trim();
    out.failingCommand = await run("exit 3").then(() => "resolved", () => "rejected");
    out.refreshed = await refresh();
    const root = document.querySelector(".arcade-root");
    const boxes = Array.from(root.querySelectorAll(".panel"));
    const r = root.getBoundingClientRect();
    out.column = { left: r.left, top: r.top, width: r.width, height: Math.round(r.height) };
    out.panels = boxes.map((b) => b.querySelector("pre").firstChild.nodeValue.trim().replace(/\s+/g, " ").slice(0, 40));
    out.bodyRows = boxes.map((b) => { const pres = b.querySelectorAll("pre"); return pres[2] ? pres[2].textContent.split("\n").length : 0; });
    out.panelCount = boxes.length === PANELS.length;
    const title = root.querySelector(".panel pre").getBoundingClientRect();
    out.titleLine = { width: Math.round(title.width * 100) / 100, height: title.height };
    out.font = window.getComputedStyle(root).fontFamily + " " + window.getComputedStyle(root).fontSize;
    out.clock = (root.querySelector(".big-clock") || {}).textContent || null;
    out.houseDrawn = !!root.querySelector(".decor pre");
    out.houseRows = root.querySelectorAll(".decor pre").length;
    // A refresh of the text must not restart the decorations: the house's box stays the same box.
    const houseBox = root.querySelector(".decor");
    await refresh();
    out.decorKeptOnRefresh = houseBox === root.querySelector(".decor") && root.querySelectorAll(".decor").length === 1;
    out.pointerOverColumn = window.__hostPointer(r.left + 100, r.top + 40, 0);
    out.pointerOverDesktop = window.__hostPointer(60, 600, 0);
    // Open the arcade menu, start the first game with a key, close it with Esc.
    boxes[1].querySelector(".toggle").click();
    await wait(400);
    const rowsOf = () => Array.from(root.querySelectorAll(".game pre > div")).map((d) => d.textContent);
    out.menu = rowsOf().slice(0, 7);
    out.decorHiddenWhileOpen = !root.querySelector(".decor");
    const key = (k, type) => window.dispatchEvent(new KeyboardEvent(type || "keydown", { key: k, bubbles: true }));
    key("Enter"); key("Enter", "keyup");
    await wait(400);
    out.game = rowsOf().slice(0, 2);
    const gameBoxNow = root.querySelector(".game");
    await refresh();
    out.gameKeptOnRefresh = gameBoxNow === root.querySelector(".game") && rowsOf().length > 2;
    out.toggleShows = boxes.map((b) => b.querySelector(".toggle").textContent).join("");
    key("Escape");
    await wait(300);
    out.closedAgain = !root.querySelector(".game") && !!root.querySelector(".decor");
    out.saves = Object.keys(localStorage).length;
    // The plain text panels: give the slow ones a few seconds, then say what each shows.
    for (let i = 0; i < 16 && textPanelReport().some((p) => p.rows === 0); i++) await wait(500);
    out.textPanels = textPanelReport();
    // Layouts: try every ready-made setup, then rearrange (which makes My
    // own) and move one panel a little, then go back to Classic.
    const cpu = () => { const r = document.querySelector(".text-panel").getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; };
    const col = () => { const r = document.querySelector(".arcade-root").getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; };
    const setups = [];
    for (let n = 0; n < 5; n++) { useLayout(n); setups.push({ name: layoutReport().name, cpu: cpu(), column: col() }); }
    useLayout(0);
    window.__deskLayout({ rearrange: true });
    const boxesShown = document.querySelectorAll(".mover").length;
    const takesAllClicks = window.__hostPointer(60, 600, 0);
    moveWidget("g:CPU", 30, 60);
    const nudged = cpu(), ownNow = layoutReport().name;
    window.__deskLayout({ move: false });
    useLayout(0);
    out.layout = { setups, boxesShown, takesAllClicks, nudged, ownNow, back: cpu(), boxesGone: document.querySelectorAll(".mover").length === 0,
      letsClicksThroughAgain: window.__hostPointer(60, 600, 0) === false, current: layoutReport().name };
  } catch (e) { out.failed = String(e && e.message || e); }
  out.errors = window.__deskErrors.slice();
  // The lock-down: the page may not reach the web, and may not be sent
  // anywhere else. (Both are stopped before anything leaves the Mac.)
  try { await fetch("https://example.com/"); out.webRequestBlocked = false; } catch (e) { out.webRequestBlocked = true; }
  const away = document.createElement("a");
  away.href = "file:///etc/hosts";
  document.body.appendChild(away); away.click(); away.remove();
  await wait(300);
  out.stillOnOwnPage = location.protocol === "deskbox:";
  return JSON.stringify(out);
};

// Saves handed over by the app (it was started with --import-saves). They
// take the place of anything saved here under the same name.
function importSaves() {
  const text = window.__HOST && window.__HOST.importSaves;
  if (!text) return 0;
  let count = 0;
  try {
    const saves = (JSON.parse(text) || {}).saves || {};
    let index = [];
    try { index = JSON.parse(localStorage.getItem("arcadeKeys_v1")) || []; } catch (e) {}
    Object.keys(saves).forEach((key) => {
      if (typeof saves[key] !== "string") return;
      localStorage.setItem(key, saves[key]);
      if (!index.includes(key)) index.push(key);
      count += 1;
    });
    localStorage.setItem("arcadeKeys_v1", JSON.stringify(index));     // the list storage.js keeps of what to back up
  } catch (e) { window.__deskErrors.push("import: " + e.message); }
  log("imported " + count + " saves");
  return count;
}

// Saves come back first (from an import, or from the app's own file if the
// page's storage is empty), and only then does anything start. Otherwise the
// crew would save its fresh start before the old saves were looked for, and
// the old saves would be passed over.
const go = () => { try { start(); } catch (e) { window.__deskErrors.push("start: " + e.message); log("start failed: " + e.message); } };
window.__deskImported = importSaves();
restoreIfEmpty().then(go, go);
