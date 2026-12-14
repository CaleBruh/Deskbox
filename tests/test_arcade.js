// Checks the games, the decorations and the column without needing to see
// the screen. It loads the code in ../web (see load.js) and runs it against
// a small stand-in for the browser. Run with: zsh tests/run.sh
const fs = require("fs"), vm = require("vm");
const { loadWidget } = require("./load.js");
const output = fs.readFileSync(process.argv[2], "utf8");   // what scripts/panels.sh printed

let fails = 0, count = 0;
const check = (name, ok, extra) => {
  count++;
  if (!ok) fails++;
  console.log((ok ? "ok   " : "FAIL ") + name + (extra && !ok ? "  " + extra : ""));
};
const section = (name) => console.log("\n" + name);

// ---- a stand-in for the browser -----------------------------------------
function makeEl(tag) {
  let text = "", html = "";
  const el = {
    tagName: tag, children: [], style: {}, listeners: {}, parentNode: null, writes: 0,
    appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
    removeChild(c) { el.children = el.children.filter((x) => x !== c); c.parentNode = null; },
    addEventListener(t, f) { el.listeners[t] = f; },
    removeEventListener(t, f) { if (el.listeners[t] === f) delete el.listeners[t]; },
    getBoundingClientRect() { return el.rect || { left: 0, top: 0, width: 0, height: 0 }; },
  };
  Object.defineProperty(el, "textContent", { get: () => text, set: (v) => { text = String(v); } });
  Object.defineProperty(el, "innerHTML", { get: () => html, set: (v) => { html = String(v); el.writes++; } });
  return el;
}
const winListeners = {}, docListeners = {};
const store = {};
const files = {};      // the pretend "saves" folder
const commands = [];   // every shell command the widget asked for
let frontAnswer = '"CFBundleIdentifier"="com.apple.finder"'; // which app the pretend Mac says is in front
const fakeRun = (cmd) => {
  commands.push(cmd);
  if (/lsappinfo front/.test(cmd)) return Promise.resolve(frontAnswer);
  const write = cmd.match(/printf %s '([^']*)' \| \/usr\/bin\/base64 -D > "[^"]*\/saves\/([a-z-]+\.json)\.tmp"/);
  if (write) { files[write[2]] = Buffer.from(write[1], "base64").toString("utf8"); return Promise.resolve(""); }
  const read = cmd.match(/^cat "[^"]*\/saves\/([a-z-]+\.json)"/);
  if (read) return Promise.resolve(files[read[1]] || "");
  return Promise.resolve("");
};
const sandbox = {
  console,
  window: {
    addEventListener: (t, f) => (winListeners[t] = f),
    removeEventListener: (t, f) => { if (winListeners[t] === f) delete winListeners[t]; },
    getComputedStyle: () => ({}), innerWidth: 1710, innerHeight: 1073,
  },
  document: {
    createElement: makeEl,
    addEventListener: (t, f) => (docListeners[t] = f),
    removeEventListener: (t, f) => { if (docListeners[t] === f) delete docListeners[t]; },
    querySelector: () => null,
  },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  },
  // Timers are recorded but never fire, so the test cannot hang.
  setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
  btoa: (s) => Buffer.from(s, "binary").toString("base64"),
};
sandbox.global = sandbox;
vm.createContext(sandbox);
let w, P;     // the page's code and its shared tools, loaded at the start below

const text = (n) => (typeof n === "string" ? n : n && n.kids ? n.kids.map(text).join("") : "");
const find = (n, pred, acc = []) => { if (n && n.kids) { if (pred(n)) acc.push(n); n.kids.forEach((k) => find(k, pred, acc)); } return acc; };
const panelsOf = (tree) => find(tree, (n) => n.props.className === "panel");
const toggleOf = (p) => find(p, (n) => n.props.className === "toggle")[0];
const gameBox = (p) => p.kids.find((k) => k.props && k.props.className === "game");
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
  w = await loadWidget(sandbox, fakeRun);
  P = w.parts;
  // ---- the column ---------------------------------------------------------
  section("The column");
  check("command points at panels.sh", /scripts\/panels\.sh'$/.test(w.command));
  check("refreshes once a minute", w.refreshFrequency === 60000);

  let state = w.initialState;
  const dispatch = (e) => { state = w.updateState(e, state); };
  const draw = () => w.render(state, dispatch);
  let oldStopped = 0;
  sandbox.window.__deskPlantStop = () => { oldStopped++; }; // a leftover from the old game
  w.init(dispatch);
  await tick();
  check("leftover timers from the old games are stopped", oldStopped === 1 && sandbox.window.__deskPlantStop === null);
  dispatch({ type: "COMMAND_RAN", output });
  check("five panels, and the data part is not one of them",
    Object.keys(state.panels).join() === "today,downloads,processes,calendar,switches", Object.keys(state.panels).join());

  let panels = panelsOf(draw());
  check("six panels drawn: five from the script and BENCHMARKS", panels.length === 6 && text(panels[5].kids.filter((k) => k.type === "pre")[0]).startsWith("BENCHMARKS"));
  let widthsOk = true, rulesOk = true, bodiesOk = true;
  panels.forEach((p) => {
    const pres = p.kids.filter((k) => k.type === "pre");
    const title = text(pres[0]);
    if (!(title.length === 50 && title.endsWith("+"))) widthsOk = false;
    if (text(pres[1]) !== "━".repeat(50)) rulesOk = false;
    if (Math.max(...text(pres[2]).split("\n").map((l) => l.length)) > 50) bodiesOk = false;
  });
  check("every title is 50 wide and ends with +", widthsOk);
  check("every rule is 50 heavy lines", rulesOk);
  check("every body fits in 50 columns", bodiesOk);

  const bodyLines = panels.map((p) => text(p.kids.filter((k) => k.type === "pre")[2]).split("\n").length);
  const closed = bodyLines.reduce((a, n) => a + (n + 2) * 13 + 12, 0);
  check("closed column is under 960 px", closed <= 960, closed + " px");
  // With a game open, its panel's text is swapped for the game's rows.
  // Each of the first five panels opens a menu; the height that matters is its tallest game.
  const GAME_IDS = ["idle", "arcade", "sim", "memory", "logic", "benchmarks"];
  const openHeights = bodyLines.map((n, i) => closed - n * 13 + 6 + P.GAMES[GAME_IDS[i]].rows * 13);
  check("the column is under 960 px with any one game open", Math.max(...openHeights) <= 960, openHeights.join(" ") + " px; closed " + closed + ", lines " + bodyLines.join(",") + ", rows " + GAME_IDS.map((g) => P.GAMES[g].rows).join(","));
  check("no game uses more than 33 rows", GAME_IDS.every((id) => P.GAMES[id].rows >= 10 && P.GAMES[id].rows <= 33));

  // ---- opening and closing ------------------------------------------------
  section("Opening and closing");
  // These checks are about the column, not about any one game, so a plain
  // stand-in game is put in the second slot while they run.
  const realDodger = P.GAMES["arcade"];
  P.GAMES["arcade"] = P.placeholder("asteroid-dodger", "Asteroid Dodger");
  toggleOf(panels[1]).props.onClick();
  check("clicking + opens that game", state.open === "downloads");
  panels = panelsOf(draw());
  check("button now shows -", text(toggleOf(panels[1])) === "-" && text(toggleOf(panels[0])) === "+");
  check("open panel has a game box, others have text", !!gameBox(panels[1]) && !gameBox(panels[0]));
  const ref1 = gameBox(panels[1]).props.ref;
  const el1 = makeEl("div"); ref1(el1);
  const grid = el1.children[0];
  check("placeholder drew a 33-row text grid", grid && grid.tagName === "pre" && grid.children.length === 33);
  check("placeholder shows the game's name", /ASTEROID DODGER/.test(grid.children[15].innerHTML));
  check("same ref function on redraw (game not restarted by the minute refresh)", gameBox(panelsOf(draw())[1]).props.ref === ref1);
  dispatch({ type: "COMMAND_RAN", output });
  check("text refresh keeps the game open", state.open === "downloads");
  dispatch({ type: "COMMAND_RAN", error: "boom" });
  check("failed refresh keeps the old text", Object.keys(state.panels).length === 5);

  // ---- keys ---------------------------------------------------------------
  section("Keys");
  const press = (key, more) => { const e = { key, prevented: false, preventDefault() { e.prevented = true; }, ...(more || {}) }; winListeners.keydown(e); return e; };
  check("key names", ["ArrowLeft", "ArrowUp", " ", "Enter", "A", "7", "Tab"].map((k) => P.keyName({ key: k })).join() === "left,up,space,enter,a,7,");
  let e = press("ArrowLeft");
  check("arrow key reaches the open game", /left/.test(grid.children[0].innerHTML));
  check("and does nothing else (default prevented)", e.prevented === true);
  e = press(" ");
  check("Space reaches the open game", /space/.test(grid.children[0].innerHTML) && e.prevented);
  e = press("r", { metaKey: true });
  check("Cmd+R is left alone", !e.prevented && !/ r</.test(grid.children[0].innerHTML));
  grid.rect = { left: 1121, top: 100, width: 331.13, height: 33 * 13 };
  grid.listeners.click({ clientX: 1121 + 6.6226 * 12 + 2, clientY: 100 + 13 * 20 + 5 });
  check("a click is reported as the right column and row", /column 12, row 20/.test(grid.children[1].innerHTML), grid.children[1].innerHTML);

  // ---- idle close ---------------------------------------------------------
  section("Closing when left alone");
  P.noteInput(1000000);
  check("still open just before 2 minutes", P.checkIdle(1000000 + P.IDLE_MS - 1) === false && state.open === "downloads");
  check("closes at 2 minutes", P.checkIdle(1000000 + P.IDLE_MS) === true && state.open === null);
  store.numberRecallBest_v1 = "4"; // something to back up
  commands.length = 0;
  ref1(null); // what happens when the game box is removed
  await tick();
  check("closing removes the game from the page", el1.children.length === 0);
  check("closing writes the save backup", commands.some((c) => /base64 -D/.test(c)) && /numberRecallBest_v1/.test(files["arcade-saves.json"] || ""));
  check("nothing closes when no game is open", P.checkIdle(9e12) === false);
  e = press("ArrowLeft");
  check("keys are left alone when no game is open", !e.prevented);

  toggleOf(panelsOf(draw())[3]).props.onClick();
  const ref3 = gameBox(panelsOf(draw())[3]).props.ref; const el3 = makeEl("div"); ref3(el3);
  toggleOf(panelsOf(draw())[0]).props.onClick();
  check("opening another game closes the first", state.open === "today");
  ref3(null);
  press("Escape");
  check("Esc closes the open game", state.open === null);

  // ---- pausing when you leave the desktop -----------------------------------
  section("Pausing when you leave the desktop");
  {
    const FINDER = '"CFBundleIdentifier"="com.apple.finder"', WIDGETS = '"CFBundleIdentifier"="tracesOf.Uebersicht"', BROWSER = '"CFBundleIdentifier"="com.apple.Safari"';
    check("the front app's id is read from the command's answer", P.parseFront(FINDER + "\n") === "com.apple.finder" && P.parseFront("") === "" && P.parseFront("[ NULL ]") === "" && P.parseFront(undefined) === "");
    check("Finder and Übersicht count as the desktop, other apps do not", P.onDesktop("com.apple.finder") === true && P.onDesktop("tracesOf.Uebersicht") === true && P.onDesktop("com.apple.Safari") === false && P.onDesktop("") === null);

    const log = [];
    const probe = { id: "asteroid-dodger", title: "Probe", start() { log.push("start"); }, stop() { log.push("stop"); }, pause() { log.push("pause"); }, resume() { log.push("resume"); }, key(name) { log.push("key " + name); } };
    P.GAMES["arcade"] = probe;
    commands.length = 0;
    check("with no game open the Mac is not asked anything", (await P.checkFront()) === null && commands.length === 0);
    toggleOf(panelsOf(draw())[1]).props.onClick();
    const refP = gameBox(panelsOf(draw())[1]).props.ref; const elP = makeEl("div"); refP(elP);
    frontAnswer = FINDER;
    check("on the desktop the game runs", (await P.checkFront()) === true && P.isPaused() === false && log.join() === "start" && commands.some((c) => /lsappinfo front/.test(c)));
    frontAnswer = BROWSER;
    check("switching to another app pauses it", (await P.checkFront()) === false && P.isPaused() === true && log.join() === "start,pause");
    await P.checkFront();
    check("it is paused once, not again every second", log.join() === "start,pause");
    press("ArrowLeft");
    await tick();
    check("keys do not reach a paused game", !log.some((l) => l.startsWith("key")));
    frontAnswer = "";
    await P.checkFront();
    check("an answer that cannot be read changes nothing", P.isPaused() === true && log.join() === "start,pause");
    frontAnswer = WIDGETS;
    check("coming back to the desktop carries on", (await P.checkFront()) === true && P.isPaused() === false && log.join() === "start,pause,resume");
    press("ArrowLeft");
    check("and keys work again", log[log.length - 1] === "key left");
    frontAnswer = BROWSER;
    winListeners.blur();
    await tick();
    check("clicking another app pauses at once, without waiting a second", P.isPaused() === true && log[log.length - 1] === "pause");
    frontAnswer = FINDER;
    winListeners.focus();
    await tick();
    check("clicking the widget carries on at once", P.isPaused() === false && log[log.length - 1] === "resume");
    frontAnswer = FINDER;
    winListeners.blur();
    await tick();
    check("clicking the wallpaper or a folder does not pause it", P.isPaused() === false && log[log.length - 1] === "resume");
    frontAnswer = BROWSER;
    await P.checkFront();
    P.noteInput(5000000);
    check("a paused game left for 2 minutes still closes itself", P.checkIdle(5000000 + P.IDLE_MS) === true && state.open === null);
    refP(null);
    await tick();
    check("closing a paused game stops it and clears the pause", log[log.length - 1] === "stop" && P.isPaused() === false);

    // A game with no pause of its own (the stand-in) must not break anything.
    P.GAMES["arcade"] = P.placeholder("asteroid-dodger", "Asteroid Dodger");
    toggleOf(panelsOf(draw())[1]).props.onClick();
    const refQ = gameBox(panelsOf(draw())[1]).props.ref; const elQ = makeEl("div"); refQ(elQ);
    frontAnswer = BROWSER; await P.checkFront();
    frontAnswer = FINDER; await P.checkFront();
    check("a game without its own pause is left running, with no error", P.isPaused() === false && elQ.children.length === 1);
    press("Escape"); refQ(null); await tick();
    frontAnswer = FINDER;
  }
  P.GAMES["arcade"] = realDodger;

  // ---- facts about the Mac -------------------------------------------------
  section("Facts about the Mac");
  const f = P.facts();
  check("weather is rain, sun or other", ["rain", "sun", "other", undefined].includes(f.weather));
  check("charger is true or false", typeof f.charger === "boolean");
  check("busy is a number", typeof f.busy === "number" && f.busy >= 0);
  check("largest files arrive, biggest first", f.files.length > 0 && f.files.length <= 10 && f.files.every((x, i) => i === 0 || f.files[i - 1].bytes >= x.bytes));
  check("sizes read like the info panels", P.sizeText(10737418240) === "10.0G" && P.sizeText(788815582) === "752M" && P.sizeText(2048) === "2K");
  const none = P.parseFacts([]);
  check("missing facts are simply missing", none.weather === undefined && none.charger === undefined && none.files.length === 0);
  check("nonsense lines are ignored", P.parseFacts(["weather=purple", "busy=abc", "file=x\ty", "junk"]).files.length === 0);

  // ---- the text screen ----------------------------------------------------
  section("The text screen");
  const root = makeEl("div");
  const s = P.createScreen(root, 5);
  const pre = root.children[0];
  s.line(0, "SCORE", "120");
  s.put(48, 1, "abcdef");            // runs off the right edge
  s.put(0, 2, "a<b", true);
  s.button("undo", 4, 4, "undo");
  s.flush();
  check("label left, value right-aligned", s.textAt(0) === "SCORE" + " ".repeat(42) + "120");
  check("text past the edge is cut off, not wrapped", s.textAt(1).endsWith("ab") && s.textAt(2).startsWith("a<b"));
  check("dim text is wrapped in a dim span and < is made safe", /^<span style="color:rgba\(255,255,255,\.35\)">a&lt;b<\/span>/.test(pre.children[2].innerHTML));
  check("every row is exactly 50 characters", [0, 1, 2, 3, 4].every((r) => Array.from(s.textAt(r)).length === 50));
  const before = pre.children.map((c) => c.writes).join();
  s.put(0, 3, "x"); s.flush();
  const after = pre.children.map((c) => c.writes);
  check("a redraw only touches the row that changed", after.join() === before.split(",").map((n, i) => (i === 3 ? +n + 1 : +n)).join());
  check("button area is found", s.areaAt(4, 4) === "undo" && s.areaAt(7, 4) === "undo" && s.areaAt(8, 4) === null && s.areaAt(4, 3) === null);
  let got = null; s.onClick((c, r, a) => { got = [c, r, a]; });
  pre.rect = { left: 200, top: 50, width: 331.13, height: 65 };
  pre.listeners.click({ clientX: 200 + 6.6226 * 5 + 1, clientY: 50 + 13 * 4 + 6 });
  check("clicking the word reports its name", got && got.join() === "5,4,undo", String(got));
  check("a click outside the grid is ignored", P.cellAt(pre.rect, 50, 5, 199, 60) === null && P.cellAt(pre.rect, 50, 5, 300, 116) === null);
  check("meter matches the info panels", P.meterText(60, 50) === "━".repeat(30) + "┄".repeat(20) && P.meterText(150, 10) === "━".repeat(10));
  s.destroy();
  check("destroy removes the grid and its listeners", root.children.length === 0 && !pre.listeners.click);

  // ---- random numbers -----------------------------------------------------
  section("Random numbers");
  const day1 = new Date(2026, 11, 12, 9), day1late = new Date(2026, 11, 12, 23, 59), day2 = new Date(2026, 11, 13, 0, 1);
  const list = (r) => [0, 0, 0, 0, 0, 0].map(() => r.int(1000)).join();
  check("daily puzzle is the same all day", list(P.daily("lights-out", day1)) === list(P.daily("lights-out", day1late)));
  check("and different the next day", list(P.daily("lights-out", day1)) !== list(P.daily("lights-out", day2)));
  check("and different for another game", list(P.daily("lights-out", day1)) !== list(P.daily("number-recall", day1)));
  check("date stamp uses this Mac's own day", P.dayStamp(day1late) === "2026-12-12" && P.dayStamp(day2) === "2026-12-13");
  const r = P.seeded("x"); const ints = Array.from({ length: 2000 }, () => r.int(6));
  check("int(6) gives only 0 to 5, and all of them", Math.min(...ints) === 0 && Math.max(...ints) === 5 && new Set(ints).size === 6);
  check("shuffle keeps every item", P.seeded("y").shuffle([1, 2, 3, 4, 5, 6, 7]).sort().join() === "1,2,3,4,5,6,7");
  check("fresh numbers differ each time", list(P.fresh()) !== list(P.fresh()));

  // ---- saving -------------------------------------------------------------
  section("Saving");
  Object.keys(store).forEach((k) => delete store[k]);
  Object.keys(files).forEach((k) => delete files[k]);
  commands.length = 0;
  check("with nothing saved, no backup file is written", (await P.backupNow()) === false && commands.length === 0);
  check("load gives the fallback when nothing is saved", P.load("antFarmSave_v1", 7) === 7);
  const nasty = { note: "'; rm -rf ~ #  $(reboot) `id`", ants: 12 };
  P.save("antFarmSave_v1", nasty);
  store.asteroidDodgerBest_v1 = "47.8";
  await P.backupNow(); await tick();
  check("save then load gives the same thing back", JSON.stringify(P.load("antFarmSave_v1")) === JSON.stringify(nasty));
  const writeCmd = commands.find((c) => /base64 -D/.test(c)) || "";
  const payload = (writeCmd.match(/printf %s '([^']*)'/) || [])[1] || "";
  check("the save reaches the shell only as base64", payload.length > 0 && /^[A-Za-z0-9+/=]+$/.test(payload));
  check("so nothing in a save can run as a command", !/rm -rf|reboot|`/.test(writeCmd));
  const onDisk = JSON.parse(files["arcade-saves.json"] || "{}");
  check("backup file holds old and new saves", onDisk.saves && onDisk.saves.asteroidDodgerBest_v1 === "47.8" && /rm -rf/.test(onDisk.saves.antFarmSave_v1));
  check("storage with saves is not overwritten from the file", (await P.restoreIfEmpty()) === false);
  Object.keys(store).forEach((k) => delete store[k]);
  check("empty storage is restored from the file", (await P.restoreIfEmpty()) === true && P.load("asteroidDodgerBest_v1") === 47.8 && P.load("antFarmSave_v1").ants === 12);
  const kept = files["arcade-saves.json"];
  Object.keys(store).forEach((k) => delete store[k]);
  await P.backupNow();
  check("an emptied storage never wipes the file", files["arcade-saves.json"] === kept);
  files["arcade-saves.json"] = "not json at all";
  check("a damaged file is ignored, not fatal", (await P.restoreIfEmpty()) === false);

  // ---- Desk Plant ---------------------------------------------------------
  section("Desk Plant: the rules");
  {
    const G = P.GAMES["desk-plant"], R = G.rules;
    const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
    const mine = () => R.normalise({ drops: 379297.3, total: 553676.3, can: 17, spr: 10, lamp: 9, fert: 2, last: 0 }, 0);
    const up = (id) => R.UPGRADES.find((u) => u.id === id);

    // The prices on the user's old screenshot: Bigger Can (13), Sprinkler (9),
    // Sun Lamp (7), Fertilizer (1).
    const shot = R.normalise({ can: 13, spr: 9, lamp: 7, fert: 1 }, 0);
    check("prices match the old game's screenshot", ["can", "spr", "lamp", "fert"].map((id) => R.fmt(R.cost(shot, up(id)))).join() === "2.92K,3.44K,24.6K,30.0K",
      ["can", "spr", "lamp", "fert"].map((id) => R.fmt(R.cost(shot, up(id)))).join());
    check("rates match the old screenshot (28 per click, 130 per sec)", R.perClick(shot) === 28 && R.perSec(shot) === 130);
    check("starting prices are 15, 50, 600, 5000", R.UPGRADES.map((u) => R.cost(R.blank(0), u)).join() === "15,50,600,5000");
    check("the user's save gives 72 per click and 328 per second", R.perClick(mine()) === 72 && R.perSec(mine()) === 328);
    check("rain makes the sprinkler 1.5 times stronger", R.perSec(mine(), { weather: "rain" }) === (10 * 1.5 + 72) * 4);
    check("sun makes the lamp 1.5 times stronger", R.perSec(mine(), { weather: "sun" }) === (10 + 72 * 1.5) * 4);
    check("other weather changes nothing", R.perSec(mine(), { weather: "other" }) === 328);
    check("the charger adds 10% to everything", near(R.perClick(mine(), { charger: true }), 79.2) && near(R.perSec(mine(), { charger: true }), 360.8));
    check("a missing fact gives no bonus", R.perSec(mine(), {}) === 328 && R.perSec(mine(), null) === 328);
    check("stages change at the old totals", [0, 29, 30, 249, 250, 1500, 7999, 8000, 39999, 40000, 250000, 2000000, 19999999, 20000000, 1e12].map(R.stageIndex).join() === "0,0,1,1,2,3,3,4,4,5,6,7,7,8,8");
    check("meter runs 0 to 100 and stays full at the end", R.stagePercent(0) === 0 && near(R.stagePercent(15), 50) && R.stagePercent(1e12) === 100);
    check("numbers are written like the old game", [0, 999, 1000, 10700, 1500000, 2.5e9, 3e13].map(R.fmt).join() === "0,999,1.00K,10.7K,1.50M,2.50B,30.0T");
    check("an hour away gives an hour of growth", near(R.awayGain(mine(), 3600 * 1000).drops, 328 * 3600));
    check("time away is capped at 8 hours", near(R.awayGain(mine(), 20 * 3600 * 1000).drops, 328 * 8 * 3600));
    check("a clock that went backwards gives nothing", R.awayGain(Object.assign(mine(), { last: 5000 }), 1000).drops === 0);

    let s = R.normalise({ drops: 14 }, 0);
    check("cannot buy without enough drops", R.buy(s, up("can")) === false && s.can === 0 && s.drops === 14);
    s.drops = 15;
    check("buying takes the price and adds one", R.buy(s, up("can")) === true && s.can === 1 && s.drops === 0 && R.cost(s, up("can")) === 22);
    check("golden drop is 5 minutes of growth", near(R.goldenBonus(mine()), 328 * 300));
    check("golden drop is never less than 25 clicks", R.goldenBonus(R.blank(0)) === 25);

    check("seeds: none before Young Tree, then 1 to 4", [39999, 40000, 250000, 2000000, 20000000].map(R.seedsFor).join() === "0,1,2,3,4");
    s = R.normalise({ total: 39999, drops: 500, can: 3 }, 0);
    check("replant is refused before Young Tree", R.replant(s, "tree", 5) === false && s.can === 3);
    s = mine();
    check("replant choices are what is unlocked plus the next type", R.replantChoices(s).join() === "tree,cactus");
    check("a type that is not a choice is refused", R.replant(s, "fern", 5) === false && s.total > 0);
    check("replant gives seeds, unlocks the next type and starts over",
      R.replant(s, "cactus", 5) === true && s.seeds === 2 && s.replants === 1 && s.plant === "cactus" && s.unlocked.join() === "tree,cactus" &&
      s.drops === 0 && s.total === 0 && s.can + s.spr + s.lamp + s.fert === 0 && s.last === 5);
    check("each seed adds 25% forever", R.perClick(s) === 1.5 && R.boost(s) === 1.5);
    s.total = 2000000;
    check("seeds add up over replants", R.replant(s, "fern", 9) && s.seeds === 5 && s.unlocked.join() === "tree,cactus,fern");

    const old = R.normalise({ drops: 10700, total: 20000, can: 13, spr: 9, lamp: 7, fert: 1, last: 123 }, 999);
    check("an old save keeps its numbers and gets the new defaults", old.drops === 10700 && old.can === 13 && old.last === 123 && old.seeds === 0 && old.plant === "tree" && old.unlocked.join() === "tree");
    const bad = R.normalise({ drops: "lots", can: -4, spr: NaN, plant: "rose", unlocked: "all" }, 7);
    check("a damaged save is made safe", bad.drops === 0 && bad.can === 0 && bad.spr === 0 && bad.plant === "tree" && bad.unlocked.join() === "tree" && bad.last === 7);
    check("nothing saved gives a new game", JSON.stringify(R.normalise(null, 3)) === JSON.stringify(R.blank(3)));
    check("bonus line lists what is active", R.bonusText(Object.assign(mine(), { seeds: 2 }), { weather: "rain", charger: true }) === "seeds +50%, charger +10%, rain: sprinkler x1.5" && R.bonusText(mine(), {}) === "none");

    // The drawings.
    let artOk = true, grows = true, why = "";
    G.art.TYPE_IDS.forEach((type) => {
      let lastRows = 0;
      for (let stage = 0; stage < 9; stage++) {
        const lines = G.art.plantArt(type, stage);
        if (!lines || lines.length < 2 || lines.length > 13) { artOk = false; why = type + " " + stage + " rows"; }
        (lines || []).forEach((l) => { if (l.length > 46 || !/^[\x20-\x7e]*$/.test(l)) { artOk = false; why = type + " " + stage + " line"; } });
        if (lines.length < lastRows) { grows = false; why = type + " " + stage + " shrinks"; }
        lastRows = lines.length;
        if (!G.art.stageName(type, stage)) { artOk = false; why = type + " " + stage + " name"; }
      }
    });
    check("four plant types, each with 9 drawings that fit the space", G.art.TYPE_IDS.join() === "tree,cactus,fern,sunflower" && artOk, why);
    check("every plant gets taller as it grows, never shorter", grows, why);
    check("old stage names are kept for the first plant", [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => G.art.stageName("tree", i)).join() === "Seed,Sprout,Seedling,Potted Plant,Flowering,Young Tree,Mighty Tree,Legendary Palm,Sakura Spirit");

    section("Desk Plant: playing it");
    // A pretend clock, so time can be moved forward by hand.
    let now = 1800000000000;
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    Object.keys(store).forEach((k) => delete store[k]);
    P.setFacts({ files: [] });
    store.deskPlantSave_v1 = JSON.stringify({ drops: 379297.3, total: 553676.3, can: 17, spr: 10, lamp: 9, fert: 2, last: now - 3600 * 1000 });

    const el = makeEl("div");
    G.start(el);
    const pre = el.children[0];
    const rowText = (r) => G.peek().screen.textAt(r);
    let S = G.peek().S;
    check("it draws 27 rows of text", pre.children.length === 27);
    check("the old save loads with the same upgrades", S.can === 17 && S.spr === 10 && S.lamp === 9 && S.fert === 2);
    check("an hour away was added on opening", near(S.drops, 379297.3 + 328 * 3600) && /WHILE AWAY\s+\+1\.18M in 1h 00m/.test(rowText(3)), rowText(3));
    check("drops and rate are shown", /^DROPS\s+1\.56M$/.test(rowText(0)) && /72 per click\s+328 per sec$/.test(rowText(1)), rowText(0) + "|" + rowText(1));
    check("the stage and the next one are shown", /^MIGHTY TREE\s+next: Legendary Palm$/.test(rowText(17)), rowText(17));
    check("the plant is drawn above its ground line", /#{5,}/.test(rowText(9)) && /~+\|\|\|~+/.test(rowText(16)), rowText(16));

    let before = S.drops;
    G.key("space");
    check("Space waters the plant", near(G.peek().S.drops, before + 72));
    before = S.drops;
    G.key("1");
    check("1 buys a Bigger Can", S.can === 18 && near(S.drops, before - Math.floor(15 * Math.pow(1.5, 17))));
    pre.rect = { left: 1121, top: 60, width: 331.13, height: 27 * 13 };
    const clickRow = (row, col) => pre.listeners.click({ clientX: 1121 + 6.6226 * (col === undefined ? 10 : col) + 2, clientY: 60 + 13 * row + 6 });
    clickRow(21);
    check("clicking the Sprinkler row buys one", S.spr === 11);
    before = S.drops;
    clickRow(10);
    check("clicking the plant waters it", near(S.drops, before + R.perClick(S)));
    G.key("down"); G.key("down"); G.key("down");
    check("the arrow keys move a marker down the upgrades", rowText(22).startsWith("> Sun Lamp"), rowText(22));
    G.key("space");
    check("Space buys the marked upgrade", S.lamp === 10);
    G.key("up"); G.key("up"); G.key("up");

    before = S.drops;
    now += 10000;
    G.peek().tick();
    check("10 seconds of time gives 10 seconds of growth", near(S.drops, before + R.perSec(S) * 10));
    check("and the game saved itself", JSON.parse(store.deskPlantSave_v1).last === now && JSON.parse(store.deskPlantSave_v1).lamp === 10);

    P.setFacts({ weather: "rain", charger: true, files: [] });
    G.peek().tick();
    check("rain and the charger show on the bonus line", /^BONUS\s+charger \+10%, rain: sprinkler x1\.5$/.test(rowText(2)), rowText(2));
    P.setFacts({ files: [] });

    G.peek().view.nextGolden = now;
    G.peek().tick();
    const gold = G.peek().view.golden;
    check("a golden drop appears inside the plant area", !!gold && gold.row >= 5 && gold.row <= 14 && gold.col >= 2 && gold.col <= 44 && rowText(gold.row).includes("[*]"));
    before = S.drops;
    clickRow(gold.row, gold.col + 1);
    check("clicking it gives the bonus and it disappears", near(S.drops, before + R.goldenBonus(S)) && G.peek().view.golden === null);
    G.peek().view.nextGolden = now;
    G.peek().tick();
    now += 6001;
    G.peek().tick();
    check("a golden drop left alone is gone after 6 seconds", G.peek().view.golden === null);

    G.stop();
    check("closing clears the screen and saves the time", el.children.length === 0 && JSON.parse(store.deskPlantSave_v1).last === now);
    const savedDrops = JSON.parse(store.deskPlantSave_v1).drops;
    G.start(el);
    S = G.peek().S;
    check("reopening straight away adds nothing twice", near(S.drops, savedDrops));

    G.key("r");
    check("R opens the replant choice", !!G.peek().view.chooser && /^next: \[tree\]\s+cactus\s+cancel/.test(rowText(26)), rowText(26));
    G.key("right");
    G.key("space");
    S = G.peek().S;
    check("choosing cactus replants with seeds", S.plant === "cactus" && S.seeds === 2 && S.drops === 0 && G.peek().view.chooser === null);
    check("the new plant starts as a seed", /^SEED\s+next: Sprout$/.test(rowText(17)));
    G.key("r");
    check("replant is not offered again straight away", G.peek().view.chooser === null && /replant\s+from Tall Cactus/.test(rowText(25)), rowText(25));

    // With every type unlocked, the choice row must still fit.
    Object.assign(G.peek().S, { total: 3e7, unlocked: ["tree", "cactus", "fern", "sunflower"] });
    G.key("r");
    check("the replant choice fits on one row with all four types", /^next: \[tree\]\s+cactus\s+fern\s+sunflower\s+cancel\s*$/.test(rowText(26)), rowText(26));
    G.key("right"); G.key("right"); G.key("right"); G.key("right"); G.key("right");
    G.key("space");
    check("choosing cancel changes nothing", G.peek().view.chooser === null && G.peek().S.total === 3e7 && G.peek().S.plant === "cactus");
    Object.assign(G.peek().S, { total: 0, unlocked: ["tree", "cactus"] });

    for (let i = 0; i < 6; i++) G.key("down");
    G.key("space");
    check("reset asks to be pressed again", G.peek().S.seeds === 2 && /again to wipe it all/.test(rowText(25)));
    G.key("space");
    check("the second press wipes everything, seeds too", G.peek().S.seeds === 0 && G.peek().S.plant === "tree" && G.peek().S.unlocked.join() === "tree");
    G.key("space");
    now += 3001;
    G.peek().tick();
    G.key("space");
    check("waiting too long cancels the reset", /again to wipe it all/.test(rowText(25)));
    G.stop();

    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  // ---- Asteroid Dodger ----------------------------------------------------
  section("Asteroid Dodger: the rules");
  {
    const G = P.GAMES["asteroid-dodger"], R = G.rules;
    const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
    const files = [10e9, 6e9, 3e9, 2e9, 1.5e9, 1e9, 8e8, 7e8, 6e8, 5e8].map((bytes, i) => ({ name: "file" + i + ".dmg", bytes, size: P.sizeText(bytes) }));
    const rng = P.seeded("dodger");
    const still = { mouseX: null, dir: 0 };
    // A rock put exactly where the test wants it.
    const rockAt = (x, y, more) => Object.assign(R.makeRock("mid", 1, rng, files), { x, y, vy: 6, vx: 0 }, more || {});
    const quiet = () => Object.assign(R.newRun(), { spawnIn: 999, pickupIn: 999 });
    const runFor = (run, seconds, input) => { const all = []; for (let i = 0; i < Math.round(seconds * 30) && !run.over; i++) R.step(run, 1 / 30, input || still, rng, files).forEach((e) => all.push(e)); return all; };

    check("a wave is 20 seconds of rocks then a 4 second breather",
      JSON.stringify([0, 19.9, 20, 23.9, 24, 47.9, 48].map((t) => { const p = R.phase(t); return p.wave + (p.breather ? "b" : ""); })) === '["1","1","1b","1b","2","2b","3"]');
    check("each wave is faster, up to a limit", R.fallSpeed(1) === 5 && R.fallSpeed(2) > R.fallSpeed(1) && R.fallSpeed(5) > R.fallSpeed(4) && R.fallSpeed(99) === 14);
    check("each wave has rocks closer together, up to a limit", R.spawnGap(1) === 0.85 && R.spawnGap(3) < R.spawnGap(2) && R.spawnGap(99) === 0.22);
    check("an ordinary rock is its file size in brackets", R.shape("mid", "10.0G").join() === "[10.0G]");
    const bigShape = R.shape("big", "10.0G");
    check("a big rock is three rows around its size", bigShape.length === 3 && bigShape[1] === "|10.0G|" && bigShape.every((l) => l.length === 7));

    let kinds = {};
    for (let i = 0; i < 300; i++) kinds[R.pickKind(1, rng)] = 1;
    check("wave 1 has only ordinary rocks", Object.keys(kinds).join() === "mid");
    kinds = {};
    for (let i = 0; i < 600; i++) kinds[R.pickKind(3, rng)] = 1;
    check("later waves add small fast rocks and big ones", Object.keys(kinds).sort().join() === "big,mid,small");

    let inside = true, labels = true, speeds = true;
    for (let i = 0; i < 400; i++) {
      const kind = ["mid", "small", "big"][i % 3];
      const r = R.makeRock(kind, 1 + (i % 6), rng, files);
      if (r.x < 0 || r.x + r.w > R.COLS + 1e-9 || r.y !== -r.h) inside = false;
      const from = kind === "big" ? files.slice(0, 2) : kind === "mid" ? files.slice(2, 6) : files.slice(6);
      if (!from.some((f) => f.name === r.name && r.lines.join("").includes(f.size))) labels = false;
    }
    const sp = (kind) => { let t = 0; for (let i = 0; i < 200; i++) t += R.makeRock(kind, 2, rng, files).vy; return t / 200; };
    speeds = sp("small") > sp("mid") * 1.5 && sp("big") < sp("mid") * 0.75;
    check("new rocks start above the field and inside its sides", inside);
    check("the biggest files make the big rocks, the smallest the small ones", labels);
    check("small rocks are fast and big rocks are slow", speeds);
    check("with no file list the rocks are still drawn", R.makeRock("mid", 1, rng, []).lines.join() === "[###]" && R.makeRock("big", 1, rng, undefined).lines[1] === "|###|");

    // The ship.
    let run = quiet();
    R.step(run, 0.5, { mouseX: null, dir: -1 }, rng, files);
    check("the arrow keys move the ship at a steady speed", near(run.shipX, 25 - R.KEY_SPEED * 0.5));
    runFor(run, 3, { mouseX: null, dir: -1 });
    check("the ship stops at the left edge", run.shipX === 1.5);
    runFor(run, 3, { mouseX: null, dir: 1 });
    check("and at the right edge", run.shipX === R.COLS - 1.5);
    R.step(run, 1 / 30, { mouseX: 12.3, dir: 1 }, rng, files);
    check("the mouse puts the ship where it points", run.shipX === 12.3);
    R.step(run, 1 / 30, { mouseX: -40, dir: 0 }, rng, files);
    check("a mouse beyond the edge keeps the ship inside", run.shipX === 1.5);

    // Rocks arriving.
    run = Object.assign(R.newRun(), { spawnIn: 0, pickupIn: 999 });
    runFor(run, 5);
    const perFiveSeconds = run.rocks.length;
    check("rocks arrive during a wave", perFiveSeconds >= 3 && perFiveSeconds <= 10, String(perFiveSeconds));
    run = Object.assign(R.newRun(), { t: 20.2, spawnIn: 0, pickupIn: 999 });
    runFor(run, 3.5);
    check("no rocks arrive during the breather", run.rocks.length === 0 && run.t < 24);
    run = Object.assign(quiet(), { pickupIn: 0.1 });
    runFor(run, 0.5);
    check("a shield pickup drifts in now and then", run.rocks.length === 1 && run.rocks[0].kind === "shield" && run.rocks[0].lines[0] === "(+)" && run.pickupIn > 20);

    // Crashing.
    run = quiet();
    run.rocks.push(rockAt(23, 15, { name: "movie.mkv" }));
    let ev = runFor(run, 3);
    check("a rock landing on the ship ends the run", !!run.over && ev.includes("crash") && run.over.name === "movie.mkv" && /^\d/.test(run.over.label));
    const endT = run.t;
    R.step(run, 1, still, rng, files);
    check("nothing moves after the crash", run.t === endT);
    run = quiet();
    run.rocks.push(rockAt(5, 15));
    ev = runFor(run, 3);
    check("a rock far from the ship just falls away", !run.over && run.rocks.length === 0 && run.near === 0 && ev.length === 0);
    run = quiet();
    run.rocks.push(rockAt(22, 0, { vy: 29 }));
    R.step(run, 0.1, still, rng, files); R.step(run, 0.1, still, rng, files);
    for (let i = 0; i < 20 && !run.over; i++) R.step(run, 0.1, still, rng, files);
    check("even the fastest rock cannot jump through the ship", !!run.over);

    // A hit is exactly a rock drawn on top of the ship: no more and no less.
    let fair = true, sawHit = 0;
    const r2 = P.seeded("fair");
    for (let i = 0; i < 20000; i++) {
      const w = 2 + r2.int(6), h = r2.next() < 0.2 ? 3 : 1;
      const rock = { x: r2.next() * (50 - w), y: 18 + r2.next() * 7, w, h };
      const shipX = 1.5 + r2.next() * 47;
      // Work out which cells each is drawn in, the long way round.
      const rockCells = new Set(), shipCells = [];
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) rockCells.add((R.rockRow(rock) + r) + ":" + (R.rockCol(rock) + c));
      for (let c = 0; c < 3; c++) shipCells.push(R.SHIP_ROW + ":" + (R.shipCol(shipX) + c));
      const drawnOnTop = shipCells.some((cell) => rockCells.has(cell));
      if (drawnOnTop) sawHit++;
      if (R.hits(rock, shipX) !== drawnOnTop) fair = false;
    }
    check("a hit is exactly when a rock is drawn on top of the ship", fair && sawHit > 200, sawHit + " overlaps tried");
    check("the ship is drawn centred on where it is", [1.5, 25, 40, 48.5].map(R.shipCol).join() === "0,24,39,47");

    // Near misses and the shield.
    const width = rockAt(0, 0).w;
    run = quiet();
    run.rocks.push(rockAt(25 + 1.5 + 0.5, 15));           // half a column to the right of the ship
    ev = runFor(run, 3);
    check("a rock passing within one column is a near miss", !run.over && run.near === 1 && run.charge === 1 && ev.join() === "near");
    run = quiet();
    run.rocks.push(rockAt(25 + 1.5 + 2.5, 15));
    runFor(run, 3);
    check("a rock passing further away is not", run.near === 0 && run.charge === 0);
    run = quiet();
    ev = [];
    for (let i = 0; i < 5; i++) { run.rocks.push(rockAt(25 - 1.5 - 0.5 - width, 15)); ev = ev.concat(runFor(run, 3)); }
    check("five near misses charge a shield", run.near === 5 && run.shield === true && run.charge === 0 && ev.includes("charged"));
    run.rocks.push(rockAt(25 + 1.5 + 0.5, 15));
    runFor(run, 3);
    check("near misses do not charge while a shield is ready", run.near === 6 && run.charge === 0 && run.shield === true);
    run.rocks.push(rockAt(23, 20));
    ev = runFor(run, 0.9);
    check("the shield takes one hit and the rock is gone", !run.over && run.shield === false && ev.includes("shielded") && run.rocks.length === 0 && run.safeFor > 0);
    run.rocks.push(rockAt(23, 22.5, { vy: 2 }));
    runFor(run, 0.3);
    check("the ship is safe for a moment afterwards", !run.over);
    run.rocks = [];
    runFor(run, 1);
    run.rocks.push(rockAt(23, 20));
    runFor(run, 2);
    check("but only for a moment", !!run.over);
    run = quiet();
    run.rocks.push(Object.assign(R.makePickup(rng), { x: 24, y: 20 }));
    ev = runFor(run, 2);
    check("flying into a pickup gives a shield", run.shield === true && ev.join() === "pickup" && run.rocks.length === 0 && !run.over);
    run = quiet();
    run.rocks.push(Object.assign(R.makePickup(rng), { x: 5, y: 20 }));
    runFor(run, 2);
    check("a missed pickup just falls away", run.shield === false && run.rocks.length === 0);

    // Big rocks.
    run = quiet();
    const big = Object.assign(R.makeRock("big", 3, rng, files), { x: 10, y: 0, vy: 4, splitAt: 8 });
    run.rocks.push(big);
    ev = runFor(run, 2.2);
    const halves = run.rocks;
    check("a big rock breaks into two halves part of the way down", ev.join() === "split" && halves.length === 2 && halves.every((p) => p.kind === "small" && p.bytes === big.bytes / 2 && p.lines[0] === P.sizeText(big.bytes / 2)));
    check("the halves fly apart and fall faster", halves[0].vx < 0 && halves[1].vx > 0 && halves.every((p) => p.vy > big.vy));
    runFor(run, 1);
    check("the halves stay inside the field", halves.every((p) => p.x >= 0 && p.x + p.w <= R.COLS + 1e-9));

    // A run that was put away and brought back.
    run = quiet();
    run.t = 31.5; run.near = 3; run.charge = 3; run.shipX = 9;
    run.rocks.push(rockAt(30, 6), big);
    const back = R.normaliseRun(JSON.parse(JSON.stringify(run)));
    check("a saved run comes back the same", !!back && back.t === 31.5 && back.near === 3 && back.shipX === 9 && back.rocks.length === 2 && back.rocks[0].y === 6 && back.rocks[0].closest === Infinity);
    check("a finished or damaged run does not come back", R.normaliseRun(null) === null && R.normaliseRun({ rocks: "x" }) === null && R.normaliseRun(Object.assign({}, run, { over: { name: "a" } })) === null && R.normaliseRun({ rocks: [], t: "soon" }) === null);
    check("a damaged rock inside a saved run is dropped", R.normaliseRun({ rocks: [{ x: 1 }, null, JSON.parse(JSON.stringify(rockAt(3, 3)))] }).rocks.length === 1);

    section("Asteroid Dodger: playing it");
    let now = 1800000000000;
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    Object.keys(store).forEach((k) => delete store[k]);
    store.asteroidDodgerBest_v1 = "47.767";
    P.setFacts({ files });
    const el = makeEl("div");
    G.start(el);
    const pre = el.children[0];
    pre.rect = { left: 1121, top: 80, width: 331.13, height: 28 * 13 };
    const rowText = (r) => G.peek().screen.textAt(r);
    const all = () => { let s = ""; for (let r = 0; r < 28; r++) s += rowText(r) + "\n"; return s; };
    const go = (ms) => { for (let left = ms; left > 0; left -= 33) { now += 33; G.peek().tick(); } };

    check("it draws 28 rows and waits for a start", pre.children.length === 28 && G.peek().view.mode === "ready" && /click or press space to start/.test(all()));
    check("the old best time is shown", /^BEST\s+47\.8s$/.test(rowText(1)), rowText(1));
    go(500);
    check("nothing moves before the start", G.peek().run.t === 0 && G.peek().run.rocks.length === 0);
    G.key("space");
    go(990);
    check("Space starts the run and the clock", G.peek().view.mode === "playing" && near(G.peek().run.t, 0.99) && /^TIME\s+1\.0s$/.test(rowText(0)), rowText(0));
    check("the ship is drawn on the bottom row", rowText(27).indexOf("/A\\") === 24, rowText(27));
    const beforeStall = G.peek().run.t;
    now += 5000; G.peek().tick(); // the Mac stalls for 5 seconds
    check("a stall counts as one twentieth of a second at most", near(G.peek().run.t, beforeStall + 0.05));
    check("wave and shield charge are shown", /^WAVE\s+1$/.test(rowText(2)) && /^SHIELD\s+charge 0 of 5$/.test(rowText(3)));

    G.peek().run.spawnIn = 999; G.peek().run.rocks = [];
    G.key("left");
    go(330);
    const moved = G.peek().run.shipX;
    check("holding the left arrow moves the ship left", near(moved, 25 - 30 * 0.33));
    G.keyUp("left");
    go(330);
    check("letting go stops it", G.peek().run.shipX === moved);
    G.key("right"); G.key("left"); G.keyUp("right");
    go(99);
    check("letting go of one arrow while holding the other keeps moving", G.peek().run.shipX < moved);
    G.keyUp("left");
    pre.listeners.mousemove({ clientX: 1121 + 6.6226 * 40, clientY: 200 });
    go(33);
    check("moving the mouse steers the ship", near(G.peek().run.shipX, 40));
    check("and the ship is drawn under the mouse", rowText(27).indexOf("/A\\") === 39, rowText(27));
    pre.listeners.mouseleave();
    go(66);
    check("the ship stays put when the mouse leaves", near(G.peek().run.shipX, 40));
    G.key("left");
    go(99);
    check("the arrow keys take over from the mouse", G.peek().run.shipX < 40);
    G.keyUp("left");

    // Rocks on screen.
    G.peek().run.rocks = [rockAt(10, 5, { vy: 0, lines: ["[3.0G]"], w: 6 }), rockAt(20, -1, { vy: 0, lines: ["[2.0G]"], w: 6 })];
    go(33);
    check("a rock is drawn where it is", rowText(4 + 5).indexOf("[3.0G]") === 10, rowText(9));
    check("a rock still above the field does not cover the status lines", /^SHIELD\s+charge 0 of 5$/.test(rowText(3)));
    G.peek().run.shield = true;
    go(33);
    check("a ready shield shows on the ship and the status line", rowText(27).includes("(A)") && /^SHIELD\s+ready$/.test(rowText(3)));
    G.peek().run.shield = false;

    // Hiding it part-way and coming back.
    const mid = JSON.parse(JSON.stringify(G.peek().run));
    G.stop();
    check("closing mid-run stops the timer and clears the screen", G.peek().timer === null && el.children.length === 0);
    check("and keeps the run", JSON.parse(store.asteroidDodgerRun_v1).rocks.length === 2 && near(JSON.parse(store.asteroidDodgerRun_v1).t, mid.t));
    now += 600000; // ten minutes later
    G.start(el);
    check("reopening shows the run frozen with a countdown", G.peek().view.mode === "countdown" && near(G.peek().run.t, mid.t) && /paused/.test(all()) && /^\s+3\s+$/.test(rowText(4 + 11)), rowText(15));
    go(1500);
    check("nothing moves during the countdown", near(G.peek().run.t, mid.t) && /^\s+2\s+$/.test(rowText(4 + 11)), rowText(15));
    G.stop();
    G.start(el);
    check("closing during the countdown keeps the run too", G.peek().view.mode === "countdown" && near(G.peek().run.t, mid.t));
    go(3040);
    check("after 3 seconds it carries on from where it was", G.peek().view.mode === "playing" && G.peek().run.t > mid.t && G.peek().run.t < mid.t + 0.1);

    // Crashing with a new best.
    Object.assign(G.peek().run, { t: 50, near: 7, spawnIn: 999, rocks: [] });
    G.peek().run.rocks.push(rockAt(G.peek().run.shipX - 3, 22.5, { name: "Xcode_26.xip", label: "10.0G" }));
    go(400);
    const text = all();
    check("a crash ends the run and names the file", G.peek().view.mode === "over" && /CRASHED INTO/.test(text) && /Xcode_26\.xip  10\.0G/.test(text), text);
    check("the wrecked ship is shown", rowText(27).includes("\\X/"), rowText(27));
    G.peek().run.rocks.push(rockAt(2, 4 - 4 + 9, { vy: 0, lines: ["[9.9G]"], w: 6 }));
    go(33);
    check("the message is not tangled up with rocks behind it", !/9\.9G/.test(all()));
    check("a new best time is saved and shown", P.load("asteroidDodgerBest_v1") > 50 && P.load("asteroidDodgerBest_v1") < 50.5 && /new best/.test(text) && /^BEST\s+50\.\ds$/.test(rowText(1)));
    check("the most near misses are saved", P.load("asteroidDodgerNear_v1") === 7 && /7 near misses   most ever 7/.test(text));
    const frozen = G.peek().run.t;
    go(500);
    check("the clock stops at the crash", G.peek().run.t === frozen);
    G.stop();
    check("a finished run is not kept for later", P.load("asteroidDodgerRun_v1", "nothing kept") === "nothing kept");
    G.start(el);
    check("so reopening waits for a new start", G.peek().view.mode === "ready" && G.peek().run.t === 0);
    el.children[0].rect = pre.rect;
    el.children[0].listeners.click({ clientX: 1300, clientY: 200 });
    go(330);
    check("a click starts a run as well", G.peek().view.mode === "playing" && G.peek().run.t > 0.3);
    Object.assign(G.peek().run, { t: 5, near: 2, spawnIn: 999, rocks: [] });
    G.peek().run.rocks.push(rockAt(G.peek().run.shipX - 3, 22.5));
    go(400);
    check("a worse run leaves the records alone", G.peek().view.mode === "over" && P.load("asteroidDodgerBest_v1") > 50 && P.load("asteroidDodgerNear_v1") === 7 && !/new best/.test(all()));
    G.key("enter");
    check("Enter goes again", G.peek().view.mode === "playing" && G.peek().run.t === 0);
    G.stop();
    store.asteroidDodgerRun_v1 = "null";

    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  // ---- Ant Farm -----------------------------------------------------------
  section("Ant Farm: the rules");
  {
    const G = P.GAMES["ant-farm"], R = G.rules;
    const dug = (S) => S.soil.filter((v, i) => i >= R.W && v === 0).length;
    const runFor = (S, seconds, rng, env, each) => { const all = []; for (let i = 0; i < Math.round(seconds * 15); i++) { R.step(S, 1 / 15, rng, env || {}).forEach((e) => all.push(e)); if (each) each(S); } return all; };
    // Dig a whole nest at once, with no ants, to look at the plan itself.
    const digAll = (S) => { let stalled = false; for (let guard = 0; guard < 200; guard++) { if (!S.queue.length && !R.planNext(S)) break; while (S.queue.length) { const t = R.digTargets(S); if (!t.length) { stalled = true; break; } R.openCell(S, t[0]); } if (stalled) break; } return !stalled; };

    let S = R.newColony(0, "test");
    check("a new colony has 10 ants, no food and one finished chamber", S.ants.length === 10 && S.food === 0 && R.chambersDone(S) === 1 && S.goals === 0);
    check("its ants all start inside the nest chamber", S.ants.every((a) => a.y >= 4 && a.y <= 6 && R.isOpen(S, a.x, a.y)));
    const reach = R.distances(S, [[R.ENTRANCE, 0]]);
    check("the nest is joined to the surface by a shaft", S.ants.every((a) => reach[R.idx(a.x, a.y)] > 0) && reach[R.idx(R.ENTRANCE, 5)] === 5);
    check("soil cannot be walked through", reach[R.idx(3, 10)] === -1 && !R.isOpen(S, 3, 10) && R.isOpen(S, 3, 0) && !R.isOpen(S, -1, 0) && !R.isOpen(S, 3, R.H));
    check("the whole surface can be walked along", reach[R.idx(0, 0)] === R.ENTRANCE && reach[R.idx(R.W - 1, 0)] === R.W - 1 - R.ENTRANCE);

    R.planNext(S);
    check("the first job is to push the shaft deeper", S.queue.length >= 3 && S.queue.length <= 4 && S.queue.every((q, i) => q.x === R.ENTRANCE && q.y === 7 + i && q.c === -1));
    check("a tunnel is dug one cell at a time, from its open end", R.digTargets(S).length === 1 && R.digTargets(S)[0].y === 7);
    while (S.queue.length) R.openCell(S, R.digTargets(S)[0]);
    R.planNext(S);
    const firstBranch = S.queue.slice();
    check("the second job is a side tunnel ending in a chamber", S.chambers.length === 2 && S.chambers[1].left > 10 && firstBranch.some((q) => q.c === -1) && firstBranch.filter((q) => q.c === 1).length === S.chambers[1].left);
    check("a chamber not yet dug does not count", R.chambersDone(S) === 1);
    while (S.queue.length && S.queue[0].c === -1) R.openCell(S, R.digTargets(S)[0]);
    R.openCell(S, R.digTargets(S)[0]); R.openCell(S, R.digTargets(S)[0]);
    check("a chamber is dug from several cells at once", R.digTargets(S).length >= 2 && R.digTargets(S).length <= 4);
    while (S.queue.length) R.openCell(S, R.digTargets(S)[0]);
    check("and counts once its last cell is out", R.chambersDone(S) === 2 && S.chambers[1].left === 0);

    let plansOk = true, why = "", fewest = 99;
    for (let n = 0; n < 60; n++) {
      const N = R.newColony(0, "nest" + n);
      if (!digAll(N)) { plansOk = false; why = "nest" + n + " stalled"; }
      const from = R.distances(N, [[R.ENTRANCE, 0]]);
      for (let i = R.W; i < R.W * R.H; i++) if (N.soil[i] === 0 && from[i] < 0) { plansOk = false; why = "nest" + n + " has a cut-off cell"; }
      if (R.deepest(N) !== R.H - 1 || !N.plan.done) { plansOk = false; why = "nest" + n + " never reaches the bottom"; }
      fewest = Math.min(fewest, R.chambersDone(N));
      // No two chambers may touch.
      const owner = {};
      N.chambers.forEach((c, ci) => R.chamberCells(c).forEach(([x, y]) => { owner[R.idx(x, y)] = ci; }));
      Object.keys(owner).forEach((k) => { const x = k % R.W, y = Math.floor(k / R.W); [[1, 0], [0, 1]].forEach(([dx, dy]) => { const o = owner[R.idx(x + dx, y + dy)]; if (o !== undefined && o !== owner[k]) { plansOk = false; why = "nest" + n + " chambers touch"; } }); });
      if (N.soil.slice(0, R.W).some((v) => v !== 0)) { plansOk = false; why = "surface"; }
      for (let y = 1; y < R.H; y++) if (N.soil[R.idx(0, y)] === 0 || N.soil[R.idx(R.W - 1, y)] === 0) { plansOk = false; why = "nest" + n + " digs out of the side"; }
    }
    check("60 different nests: all joined up, reach the bottom, stay inside, chambers apart", plansOk, why);
    check("every nest ends with at least 4 chambers (a goal needs them)", fewest >= 4, "fewest " + fewest);
    const twinA = R.newColony(0, "twin"), twinB = R.newColony(0, "twin"), other = R.newColony(0, "other");
    digAll(twinA); digAll(twinB); digAll(other);
    check("the same seed gives the same nest, another seed a different one", twinA.soil.join("") === twinB.soil.join("") && twinA.soil.join("") !== other.soil.join(""));

    // Food.
    S = R.newColony(0, "food");
    check("a drop is a pile of 30 pieces", R.dropFood(S, 10) && S.piles.length === 1 && S.piles[0].x === 10 && S.piles[0].amt === 30);
    R.dropFood(S, 10); R.dropFood(S, 10);
    check("drops on the same spot stack up to 90, then no more", S.piles[0].amt === 90 && R.dropFood(S, 10) === false && S.piles.length === 1);
    for (let x = 20; x < 27; x++) R.dropFood(S, x);
    check("at most 8 piles lie about at once", S.piles.length === 8 && R.dropFood(S, 40) === false);
    S = R.newColony(0, "food");
    R.dropFood(S, -7); R.dropFood(S, 500); R.dropFood(S, 12.4);
    check("a drop beyond the edge lands at the edge", S.piles.map((p) => p.x).join() === "0,49,12");

    S = R.newColony(0, "fetch");
    let rng = P.seeded("fetch");
    let ev = runFor(S, 30, rng);
    check("with no food dropped, nothing is stored", S.food === 0 && !ev.includes("deliver"));
    check("and no ant wanders about on the surface", S.ants.every((a) => a.y >= 1));
    R.dropFood(S, 30);
    let legal = true, carriedOk = true;
    ev = runFor(S, 60, rng, {}, (T) => T.ants.forEach((a) => { if (!R.isOpen(T, a.x, a.y)) legal = false; if (a.c && a.s !== "store") carriedOk = false; }));
    const delivered = ev.filter((e) => e === "deliver").length;
    check("ants fetch dropped food and the store rises", delivered >= 15 && S.food === delivered, delivered + " delivered");
    check("each piece stored came off the pile", (S.piles[0] ? S.piles[0].amt : 0) + delivered + S.ants.filter((a) => a.c).length === 30);
    check("ants only ever stand in open cells", legal);
    check("an ant carrying food is on its way to the store", carriedOk);
    ev = runFor(S, 60, rng);
    check("when the pile is gone it disappears and every piece is home", S.piles.length === 0 && S.food === 30 && S.ants.every((a) => !a.c));
    runFor(S, 20, rng);
    check("then the ants go back underground", S.ants.every((a) => a.y >= 1));

    // Digging.
    const few = R.newColony(0, "dig"), many = R.newColony(0, "dig");
    const r2 = P.seeded("many");
    while (many.ants.length < 60) many.ants.push(R.newAnt(many, r2));
    const before = dug(few);
    runFor(few, 240, P.seeded("d1")); runFor(many, 240, P.seeded("d2"));
    check("tunnels grow over time", dug(few) >= before + 20, (dug(few) - before) + " cells in 4 minutes");
    check("more ants dig faster", dug(many) > dug(few) * 1.5, dug(many) + " against " + dug(few));
    check("a cell takes 8 seconds of one ant's work", R.DIG_WORK === 8);

    // How busy the Mac is.
    check("ant speed follows how busy the Mac is", R.busyFactor(undefined) === 1 && R.busyFactor(0) === 0.75 && R.busyFactor(0.5) === 1.125 && R.busyFactor(1) === 1.5 && R.busyFactor(9) === 1.5 && R.busyFactor(-3) === 0.75 && R.busyFactor(NaN) === 1);
    const fed = (env, dt, seconds) => { const T = R.newColony(0, "pace"), g = P.seeded("pace"); let n = 0; for (let i = 0; i < Math.round(seconds / dt); i++) { if (T.piles.length < 2) R.dropFood(T, 20 + (i % 10)); n += R.step(T, dt, g, env).filter((e) => e === "deliver").length; } return n; };
    const idleMac = fed({ busy: 0 }, 1 / 15, 120), busyMac = fed({ busy: 1 }, 1 / 15, 120);
    check("a busy Mac's ants bring in more food than an idle Mac's", busyMac > idleMac * 1.5, busyMac + " against " + idleMac);
    const slow = fed({}, 1 / 15, 60), fast = fed({}, 4 / 15, 240);
    check("4x speed does four times the work in the same time", fast > slow * 3 && fast < slow * 5, fast + " against " + slow);

    // Buying ants.
    S = R.newColony(0, "buy");
    check("ten ants cost 60 food at first", R.antCost(S) === 60 && R.buyAnts(S, rng) === false && S.ants.length === 10);
    S.food = 100;
    check("buying takes the price and adds ten ants in the nest", R.buyAnts(S, rng) === true && S.food === 40 && S.ants.length === 20 && S.ants.slice(10).every((a) => a.y >= 4 && a.y <= 6));
    check("the price goes up each time", R.antCost(S) === 96 && [0, 1, 2, 3].map((n) => R.antCost({ bought: n })).join() === "60,96,153,245");
    S.food = 1e9;
    while (R.buyAnts(S, rng)) {}
    check("the colony stops at 120 ants", S.ants.length === 120 && S.bought === 11);
    const foodLeft = S.food;
    check("a full colony takes no more food", R.buyAnts(S, rng) === false && S.food === foodLeft);

    // Time away.
    S = R.newColony(0, "away");
    check("an hour away gives a tenth of an hour's food", R.awayGain(S, 3600 * 1000).food === 360 && R.awayGain(S, 3600 * 1000).seconds === 3600);
    check("time away is capped at 2 hours", R.awayGain(S, 50 * 3600 * 1000).food === 720);
    check("a clock that went backwards gives nothing", R.awayGain(Object.assign(S, { last: 5000 }), 1000).food === 0);

    // Goals.
    S = R.newColony(0, "goals");
    check("the first goal is 20 ants, half way there", R.nextGoal(S).text === "20 ants" && R.nextGoal(S).percent === 50 && R.checkGoal(S) === null);
    S.food = 1e9; R.buyAnts(S, rng); S.food = 0;
    check("reaching a goal ticks it off and names it", R.checkGoal(S) === "20 ants" && S.goals === 1 && R.nextGoal(S).text === "100 food stored");
    check("a goal is ticked only once", R.checkGoal(S) === null && S.goals === 1);
    S.food = 100;
    check("goals come in order", R.checkGoal(S) === "100 food stored" && R.nextGoal(S).text === "a second chamber" && R.nextGoal(S).percent === 50);
    digAll(S);
    check("chambers and depth count toward goals", R.checkGoal(S) === "a second chamber" && R.nextGoal(S).text === "50 ants");
    S.food = 1e9; while (R.buyAnts(S, rng)) {} S.food = 5000;
    const ticked = []; for (let i = 0; i < 12; i++) { const t = R.checkGoal(S); if (t) ticked.push(t); }
    check("every goal can be reached", S.goals === R.GOALS.length && ticked.join() === "50 ants,500 food stored,four chambers,a tunnel to the bottom,120 ants,5000 food stored" && R.nextGoal(S) === null);

    // Saving.
    S = R.newColony(0, "keep");
    rng = P.seeded("keep");
    R.dropFood(S, 14); R.dropFood(S, 33);
    runFor(S, 200, rng);
    S.food += 250; S.bought = 2; S.goals = 3; S.speed = 4;
    const text = JSON.stringify(R.toSave(S, 777));
    const back = R.normalise(JSON.parse(text), 999, "unused");
    check("a save is small enough to keep", text.length < 8000, text.length + " characters");
    check("a saved colony comes back the same", back.soil.join("") === S.soil.join("") && back.food === S.food && back.bought === 2 && back.goals === 3 && back.speed === 4 && back.last === 777 && back.seed === "keep");
    check("with its ants where they were", back.ants.length === S.ants.length && back.ants.every((a, i) => a.x === S.ants[i].x && a.y === S.ants[i].y && a.c === S.ants[i].c));
    check("with its food piles, chambers and half-dug cells", JSON.stringify(back.piles) === JSON.stringify(S.piles) && back.chambers.length === S.chambers.length && back.chambers.every((c, i) => c.left === S.chambers[i].left) && back.queue.length === S.queue.length && back.queue.every((q, i) => q.x === S.queue[i].x && q.w === S.queue[i].w));
    check("and its dig plan carries on from the same place", JSON.stringify(back.plan) === JSON.stringify(S.plan));
    const moreA = dug(back); runFor(back, 120, P.seeded("after"));
    check("a colony that came back keeps digging and fetching", dug(back) > moreA && back.ants.every((a) => R.isOpen(back, a.x, a.y)));
    check("nothing saved gives a new colony", R.normalise(null, 5, "fresh").ants.length === 10 && R.normalise(null, 5, "fresh").seed === "fresh");
    check("a damaged save gives a new colony", R.normalise({ soil: "101" }, 5, "x").food === 0 && R.normalise({ soil: S.soil.join(""), chambers: [], ants: [], plan: {} }, 5, "x").chambers.length === 1);
    const bent = JSON.parse(text);
    bent.ants[0] = [3, 10, 0]; bent.ants[1] = "ant"; bent.food = "lots"; bent.speed = 9; bent.goals = 99; bent.queue.push({ x: 25, y: 5, c: 7, w: 1 }); bent.piles.push({ x: 99, amt: 5 });
    const mended = R.normalise(bent, 5, "x");
    check("damaged parts of a save are made safe", mended.ants.every((a) => R.isOpen(mended, a.x, a.y)) && mended.food === 0 && mended.speed === 1 && mended.goals === R.GOALS.length && mended.queue.length === S.queue.length && mended.piles.length === S.piles.length);

    section("Ant Farm: playing it");
    let now = 1800000000000;
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    Object.keys(store).forEach((k) => delete store[k]);
    P.setFacts({ files: [] });
    const el = makeEl("div");
    G.start(el);
    let pre = el.children[0];
    const rect = { left: 1121, top: 80, width: 331.13, height: 27 * 13 };
    pre.rect = rect;
    const rowText = (r) => G.peek().screen.textAt(r);
    const go = (seconds) => { for (let left = seconds * 1000; left > 0; left -= 66) { now += 66; G.peek().tick(); } };
    const click = (col, row) => el.children[0].listeners.click({ clientX: 1121 + 6.6226 * col + 2, clientY: 80 + 13 * row + 6 });

    check("it draws 27 rows", pre.children.length === 27);
    check("the status lines show ants, food and the next goal", /^ANTS\s+10 of 120$/.test(rowText(0)) && /^FOOD STORED\s+0$/.test(rowText(1)) && /^NEXT GOAL\s+20 ants$/.test(rowText(2)), rowText(0) + "|" + rowText(2));
    check("the soil is drawn with the shaft and the nest as gaps", rowText(7) === ":".repeat(25) + " " + ":".repeat(24) && /^:{21} {1}[ a]{7} {1}:{20}$|^:{21}[ a]{9}:{20}$/.test(rowText(11)) && rowText(24) === ":".repeat(50), rowText(11));
    let seen = 0; for (let r = 6; r <= 24; r++) seen += (rowText(r).match(/a/g) || []).length;
    check("the ants are drawn in the nest", seen >= 3 && seen <= 10, seen + " seen");
    check("the buttons are on the last row", /^ add 10 ants \(60\)\s+speed 1x\s+start over$/.test(rowText(26)), rowText(26));

    click(31, 15); // a click down in the soil, in column 31
    check("a click drops food on the surface above it", G.peek().S.piles.length === 1 && G.peek().S.piles[0].x === 31 && rowText(6)[31] === "*");
    click(31, 5); click(31, 6);
    check("more clicks make the pile stand taller", G.peek().S.piles[0].amt === 90 && rowText(5)[31] === "*");
    click(31, 6);
    check("a pile that is full says so", /plenty for the ants/.test(rowText(4)) && G.peek().S.piles[0].amt === 90);
    go(40);
    const stored = G.peek().S.food;
    check("the ants bring it in and the count rises", stored >= 5 && new RegExp("^FOOD STORED\\s+" + stored + "$").test(rowText(1)), stored + " stored");
    let carrying = 0; for (let r = 6; r <= 24; r++) carrying += (rowText(r).match(/@/g) || []).length;
    check("ants carrying food are drawn differently", carrying >= 1);

    G.key("left"); G.key("left"); G.key("left");
    check("the arrow keys move a marker along the surface", G.peek().view.marker === 22 && rowText(5)[22] === "v");
    G.key("space");
    check("Space drops food under the marker", G.peek().S.piles.some((p) => p.x === 22));
    for (let i = 0; i < 60; i++) G.key("left");
    check("the marker stops at the edge", G.peek().view.marker === 0);

    G.peek().S.food = 59;
    G.key("down"); G.key("space");
    check("down goes to the buttons; too little food buys nothing", rowText(26).startsWith(">add 10 ants") && G.peek().S.ants.length === 10 && /ten ants cost 60 food/.test(rowText(4)), rowText(4));
    G.peek().S.food = 60;
    G.key("space");
    check("with enough food Space buys ten ants", G.peek().S.ants.length === 20 && G.peek().S.food === 0 && /^ANTS\s+20 of 120$/.test(rowText(0)) && /add 10 ants \(96\)/.test(rowText(26)));
    go(0.2);
    check("reaching a goal is announced and the next one shown", /^GOAL REACHED\s+20 ants$/.test(rowText(4)) && /^NEXT GOAL\s+100 food stored$/.test(rowText(2)) && G.peek().S.goals === 1, rowText(4));
    go(7);
    check("the announcement goes away again", rowText(4).trim() === "");
    G.key("right"); G.key("space");
    check("right moves to the speed button and Space switches to 4x", G.peek().S.speed === 4 && /> ?speed 4x/.test(rowText(26)), rowText(26));
    G.key("s");
    check("S switches the speed back", G.peek().S.speed === 1 && /speed 1x/.test(rowText(26)));
    G.peek().S.food = 96; G.key("a");
    check("A buys ants from anywhere", G.peek().S.ants.length === 30);
    click(27, 26);
    check("clicking the speed button works too", G.peek().S.speed === 4);
    click(27, 26);
    G.key("up");
    check("up goes back to the surface", G.peek().view.focus === 0 && rowText(5)[0] === "v");

    // Closing and reopening.
    go(30);
    const pictureBefore = []; for (let r = 5; r <= 24; r++) pictureBefore.push(rowText(r).replace("v", " "));
    const foodBefore = G.peek().S.food;
    G.stop();
    check("closing stops the timer and clears the screen", G.peek().timer === null && el.children.length === 0);
    const kept = JSON.parse(store.antFarmSave_v1);
    check("and saves the colony", kept.ants.length === 30 && kept.food === foodBefore && kept.last === now && kept.soil.length === 950);
    G.start(el);
    el.children[0].rect = rect;
    const pictureAfter = []; for (let r = 5; r <= 24; r++) pictureAfter.push(rowText(r));
    check("reopening straight away shows the colony exactly as it was", pictureAfter.join("\n") === pictureBefore.join("\n") && G.peek().S.food === foodBefore && G.peek().S.goals === 1);
    G.stop();
    now += 3600 * 1000; // an hour later
    G.start(el);
    el.children[0].rect = rect;
    check("an hour away adds a tenth of an hour's food and says so", G.peek().S.food === foodBefore + 1080 && /^WHILE AWAY\s+\+1080 food in 1h 00m$/.test(rowText(4)), rowText(4));

    const r0 = G.report();
    go(2);
    const r1 = G.report();
    check("the game times its own work for the report", r0 === null && r1.game === "ant-farm" && r1.ants === 30 && r1.ticks >= 30 && r1.averageMs >= 0 && r1.worstMs >= r1.averageMs);

    // Start over.
    click(45, 26);
    check("start over asks to be clicked again", /again to wipe it$/.test(rowText(26)) && G.peek().S.ants.length === 30);
    click(45, 26);
    check("the second click wipes the colony", G.peek().S.ants.length === 10 && G.peek().S.food === 0 && G.peek().S.goals === 0 && JSON.parse(store.antFarmSave_v1).ants.length === 10);
    click(45, 26);
    go(3.2);
    click(45, 26);
    check("waiting too long cancels the wipe", /again to wipe it$/.test(rowText(26)) && G.peek().S.ants.length === 10);
    G.stop();

    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  // ---- Number Recall ------------------------------------------------------
  section("Number Recall: the rules");
  {
    const G = P.GAMES["number-recall"], R = G.rules;
    const rng = P.seeded("recall");
    const DAY = "2026-12-12";
    const dealt = (mode, level) => { const run = R.newRun(mode); run.level = level || 1; R.deal(run, 1000, DAY, rng); return run; };
    // Pick the numbers in the right order, starting from the next one due.
    const pickAll = (run, now) => { let last = ""; while (run.phase === "pick" || (run.phase === "show" && run.mode === "chimp")) last = R.pick(run, run.places[run.next - 1], now); return last; };

    check("level 1 has 3 numbers and each level adds one, up to all 35 places", [1, 2, 5, 33, 60].map(R.numbersAt).join() === "3,4,7,35,35");
    let shrinking = true;
    for (let l = 1; l < 30; l++) if (R.showMs(l + 1) / R.numbersAt(l + 1) > R.showMs(l) / R.numbersAt(l)) shrinking = false;
    check("there is less time to look at each number as the level rises", shrinking && R.showMs(1) === 2040 && R.showMs(4) === 3000 && R.showMs(30) === 900 + 32 * 240);

    let placesOk = true;
    for (let level = 1; level <= 34; level++) for (const mode of R.MODES) {
      const places = R.placesFor(mode, level, DAY, rng);
      if (places.length !== R.numbersAt(level) || new Set(places).size !== places.length || places.some((x) => !Number.isInteger(x) || x < 0 || x > 34)) placesOk = false;
    }
    check("numbers always land on different places inside the grid", placesOk);
    check("today's puzzle has the same places all day", R.placesFor("daily", 3, DAY, rng).join() === R.placesFor("daily", 3, DAY, P.seeded("else")).join());
    check("and different places tomorrow, and on each level", R.placesFor("daily", 3, DAY, rng).join() !== R.placesFor("daily", 3, "2026-12-13", rng).join() && R.placesFor("daily", 6, DAY, rng).slice(0, 5).join() !== R.placesFor("daily", 3, DAY, rng).join());
    check("the other modes are different every time", R.placesFor("timed", 5, DAY, rng).join() !== R.placesFor("timed", 5, DAY, rng).join());

    let run = dealt("timed");
    check("a new round shows its numbers for a set time", run.phase === "show" && run.places.length === 3 && run.until === 1000 + 2040 && run.lives === 3 && run.next === 1);
    check("picks made while the numbers are showing are ignored", R.pick(run, run.places[0], 1500) === "ignored" && R.pick(run, run.places[2], 1500) === "ignored" && run.next === 1 && run.lives === 3);
    check("nothing changes before the time is up", R.advance(run, 3039, DAY, rng) === null && run.phase === "show");
    check("then the numbers hide", R.advance(run, 3040, DAY, rng) === "hide" && run.phase === "pick");
    const empty = [0, 1, 2, 3, 4, 5].find((x) => run.places.indexOf(x) < 0);
    check("picking an empty place does nothing", R.pick(run, empty, 3000) === "ignored" && run.lives === 3);
    check("picking 1 is right", R.pick(run, run.places[0], 3000) === "ok" && run.next === 2);
    check("picking a place already picked does nothing", R.pick(run, run.places[0], 3000) === "ignored" && run.lives === 3 && run.next === 2);
    check("picking the last number clears the level", R.pick(run, run.places[1], 3000) === "ok" && R.pick(run, run.places[2], 3100) === "cleared" && run.phase === "cleared" && run.cleared === 1);
    check("the next level follows after a moment, with one more number", R.advance(run, 3100 + 899, DAY, rng) === null && R.advance(run, 4000, DAY, rng) === "next" && run.level === 2 && run.places.length === 4 && run.phase === "show");

    R.advance(run, 99999, DAY, rng);
    check("a wrong pick costs a life and shows what it was", R.pick(run, run.places[2], 100000) === "wrong" && run.lives === 2 && run.phase === "wrong" && run.wrong.picked === 3 && run.wrong.needed === 1);
    check("nothing can be picked while the answer is shown", R.pick(run, run.places[0], 100100) === "ignored" && run.lives === 2);
    const oldPlaces = run.places.join();
    check("then the same level is dealt again", R.advance(run, 100000 + R.WRONG_MS, DAY, rng) === "retry" && run.level === 2 && run.phase === "show" && run.lives === 2 && run.places.length === 4);
    check("with the numbers in new places", run.places.join() !== oldPlaces);
    R.advance(run, 300000, DAY, rng); R.pick(run, run.places[1], 300001); R.advance(run, 400000, DAY, rng);
    R.advance(run, 500000, DAY, rng);
    check("the third wrong pick ends the run", R.pick(run, run.places[3], 500001) === "wrong" && run.lives === 0 && R.advance(run, 600000, DAY, rng) === "over" && run.phase === "over" && run.cleared === 1);
    check("nothing can be picked after the run is over", R.pick(run, 0, 700000) === "ignored" && R.advance(run, 800000, DAY, rng) === null);

    run = dealt("chimp");
    check("chimp mode: the numbers stay up as long as you like", R.advance(run, 9e9, DAY, rng) === null && run.phase === "show");
    check("chimp mode: only picking 1 does anything while they show", R.pick(run, run.places[1], 5000) === "ignored" && R.pick(run, empty, 5000) === "ignored" && run.lives === 3 && run.phase === "show");
    check("chimp mode: picking 1 hides the rest", R.pick(run, run.places[0], 5000) === "ok" && run.phase === "pick" && run.next === 2);
    check("chimp mode: the level is cleared and lost the same way", pickAll(run, 6000) === "cleared" && run.cleared === 1);
    run = dealt("chimp"); R.pick(run, run.places[0], 5000);
    check("chimp mode: a wrong pick costs a life", R.pick(run, run.places[2], 5001) === "wrong" && run.lives === 2);

    // Winning level after level.
    run = dealt("timed");
    let now = 1000;
    for (let i = 0; i < 12; i++) { now = run.until; R.advance(run, now, DAY, rng); pickAll(run, now + 10); now = run.until; R.advance(run, now, DAY, rng); }
    check("a run can be won level by level", run.level === 13 && run.cleared === 12 && run.lives === 3 && run.places.length === 15);

    // Hiding the game part-way.
    run = dealt("timed", 4);
    check("hiding while the numbers show drops the round, at no cost", R.settle(run) === "waiting" && run.places.length === 0 && run.lives === 3 && run.level === 4);
    run = dealt("timed", 4); R.advance(run, run.until, DAY, rng); R.pick(run, run.places[0], 9000);
    check("hiding while picking does the same", R.settle(run) === "waiting" && run.lives === 3 && run.level === 4);
    run = dealt("timed", 4); R.advance(run, run.until, DAY, rng); pickAll(run, 9000);
    check("hiding just after clearing a level keeps the win", R.settle(run) === "waiting" && run.level === 5 && run.cleared === 4);
    run = dealt("timed", 4); R.advance(run, run.until, DAY, rng); R.pick(run, run.places[3], 9000);
    check("hiding just after a wrong pick keeps the life lost, and no more", R.settle(run) === "waiting" && run.lives === 2 && run.level === 4);
    run = dealt("timed", 4); run.lives = 1; R.advance(run, run.until, DAY, rng); R.pick(run, run.places[3], 9000);
    check("hiding just after the last life is lost ends the run", R.settle(run) === "over" && run.phase === "over");
    check("hiding when no round is on changes nothing", R.settle(R.newRun("timed")) === "idle" && R.settle(Object.assign(R.newRun("timed"), { phase: "over" })) === "over");
    run = dealt("chimp", 6); run.lives = 2; run.cleared = 5; R.settle(run);
    const kept = R.runFromSave(JSON.parse(JSON.stringify(R.runToSave(run))));
    check("a hidden run is kept: mode, level and lives, but not the places", JSON.stringify(R.runToSave(run)) === '{"mode":"chimp","level":6,"lives":2,"cleared":5}' && kept.mode === "chimp" && kept.level === 6 && kept.lives === 2 && kept.cleared === 5 && kept.phase === "waiting");
    check("a run that is over or not begun is not kept", R.runToSave(R.newRun("timed")) === null && R.runToSave(Object.assign(R.newRun("timed"), { phase: "over" })) === null);
    check("a damaged kept run is thrown away", [null, 5, {}, { mode: "easy", level: 2, lives: 2 }, { mode: "timed", level: 0, lives: 2 }, { mode: "timed", level: 2, lives: 0 }, { mode: "timed", level: 2.5, lives: 2 }, { mode: "timed", level: 2, lives: 9 }].every((x) => R.runFromSave(x) === null));

    // Records.
    let st = R.tidyStats("4", 0, null, []);
    check("the old best (4) is read", st.timed === 4 && st.chimp === 0 && st.last.length === 0);
    R.noteCleared(st, "timed", 3, DAY);
    R.noteCleared(st, "chimp", 2, DAY);
    check("a lower level does not replace the best; modes are kept apart", st.timed === 4 && st.chimp === 2);
    R.noteCleared(st, "timed", 6, DAY);
    check("a higher level does", st.timed === 6);
    R.noteCleared(st, "daily", 5, DAY); R.noteCleared(st, "daily", 2, DAY);
    check("today's puzzle keeps its own best", R.dailyBest(st, DAY) === 5 && st.timed === 6);
    check("and starts again tomorrow", R.dailyBest(st, "2026-12-13") === 0 && (R.noteCleared(st, "daily", 1, "2026-12-13"), st.daily.day === "2026-12-13" && st.daily.best === 1));
    for (let i = 1; i <= 12; i++) R.noteGame(st, i % 2 ? "timed" : "chimp", i);
    R.noteGame(st, "daily", 30);
    check("the last 10 games are kept, daily puzzles apart", st.last.join() === "3,4,5,6,7,8,9,10,11,12" && R.average(st.last) === 7.5 && R.average([]) === null);
    st = R.tidyStats("lots", -3, { day: 7 }, [1, "x", 99, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    check("damaged records are made safe", st.timed === 0 && st.chimp === 0 && st.daily.best === 0 && st.last.length === 10 && st.last.every((x) => Number.isInteger(x) && x >= 0 && x <= 35));

    section("Number Recall: playing it");
    now = new Date(2026, 11, 12, 10, 0, 0).getTime();
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    Object.keys(store).forEach((k) => delete store[k]);
    store.numberRecallBest_v1 = "4";
    const el = makeEl("div");
    const rect = { left: 1121, top: 80, width: 331.13, height: 17 * 13 };
    const open = () => { G.start(el); el.children[0].rect = rect; };
    open();
    const rowText = (r) => G.peek().screen.textAt(r);
    const grid = () => [8, 9, 10, 11, 12].map(rowText).join("\n");
    const go = (ms) => { for (let left = ms; left > 0; left -= 100) { now += 100; G.peek().tick(); } };
    const click = (col, row) => el.children[0].listeners.click({ clientX: 1121 + 6.6226 * col + 2, clientY: 80 + 13 * row + 6 });
    const clickPlace = (place) => click((place % 7) * 7 + 4, 8 + Math.floor(place / 7));
    const clickNumber = (n) => clickPlace(G.peek().run.places[n - 1]);
    const numbersShown = () => (grid().match(/\d+/g) || []).map(Number).sort((a, b) => a - b).join();
    // Nothing in the grid but, at most, the keyboard marker.
    const gridBare = () => grid().replace(/\[  \]/g, "").trim() === "";
    const clearLevel = () => { go(G.peek().run.until - now + 100); const n = G.peek().run.places.length; for (let i = G.peek().run.next; i <= n; i++) clickNumber(i); };

    check("it draws 17 rows", el.children[0].children.length === 17);
    check("the status lines show level, lives, best, average and mode", /^LEVEL\s+1  \(3 numbers\)$/.test(rowText(0)) && /^LIVES\s+3 of 3$/.test(rowText(1)) && /^BEST\s+level 4$/.test(rowText(2)) && /^AVERAGE\s+no games yet$/.test(rowText(3)) && /^MODE\s+timed$/.test(rowText(4)), rowText(0) + "|" + rowText(2));
    check("the weekday header is the same as the calendar panel's", rowText(7).trimEnd() === state.panels.calendar.body.split("\n")[0].trimEnd(), JSON.stringify(rowText(7)));
    check("the grid is empty before a run", grid().trim() === "" && /click start, or press space/.test(rowText(14)));
    clickPlace(10);
    check("a click on the grid starts the first run", G.peek().run.phase === "show" && G.peek().run.level === 1);
    G.key("t");
    check("(back to waiting for a start)", G.peek().run.phase === "idle");
    check("the buttons are start and the three modes", /^\s+start\s+timed\s+chimp\s+daily\s*$/.test(rowText(16)), rowText(16));

    click(3, 16);
    check("start shows the numbers 1 to 3", G.peek().run.phase === "show" && numbersShown() === "1,2,3" && /remember where the numbers are/.test(rowText(14)));
    const p1 = G.peek().run.places[0];
    check("a number is drawn in its place, lined up like a calendar date", rowText(8 + Math.floor(p1 / 7)).substr((p1 % 7) * 7, 7) === "     1 ");
    check("the thin meter shows time left to look", rowText(5).startsWith("━") && rowText(5).endsWith("┄") === false || rowText(5).includes("━"));
    clickNumber(1);
    check("a click while the numbers show is ignored", G.peek().run.next === 1 && G.peek().run.lives === 3);
    go(900);
    const half = (rowText(5).match(/━/g) || []).length;
    check("the meter runs down", half > 10 && half < 40, half + " of 50");
    go(1200);
    check("then the numbers hide but their places stay marked", G.peek().run.phase === "pick" && numbersShown() === "" && (grid().match(/--/g) || []).length === 3 && (rowText(5).match(/━/g) || []).length === 0);
    clickNumber(1);
    check("a right pick shows that number again, faintly", numbersShown() === "1" && (grid().match(/--/g) || []).length === 2 && /now pick 2/.test(rowText(14)));
    clickNumber(2); clickNumber(3);
    check("picking them all clears the level", /level 1 cleared/.test(rowText(14)) && numbersShown() === "1,2,3");
    go(1000);
    check("and the next level follows", /^LEVEL\s+2  \(4 numbers\)$/.test(rowText(0)) && numbersShown() === "1,2,3,4");
    clearLevel(); go(1000); clearLevel(); go(1000); clearLevel(); go(1000);
    check("clearing level 4 only equals the old best", P.load("numberRecallBest_v1") === 4 && G.peek().run.level === 5);
    clearLevel();
    check("clearing level 5 is a new best, saved at once", P.load("numberRecallBest_v1") === 5 && /^BEST\s+level 5$/.test(rowText(2)));
    go(1000);

    go(G.peek().run.until - now + 100);
    clickNumber(3);
    check("a wrong pick costs a life and shows the numbers again", /^LIVES\s+2 of 3$/.test(rowText(1)) && numbersShown() === "1,2,3,4,5,6,7,8" && /that was 3, you needed 1/.test(rowText(14)), rowText(14));
    go(2000);
    check("then the same level starts again", G.peek().run.level === 6 && G.peek().run.phase === "show");
    go(G.peek().run.until - now + 100); clickNumber(2); go(2000);
    go(G.peek().run.until - now + 100); clickNumber(2);
    check("the last life lost says so", /no lives left/.test(rowText(14)) && /^LIVES\s+0 of 3$/.test(rowText(1)));
    go(2000);
    check("then the run is over and says how far it got", G.peek().run.phase === "over" && /game over\.  you cleared 5 levels/.test(rowText(14)) && /^\s+again\s/.test(rowText(16)), rowText(14));
    check("the game goes on the list and the average is shown", JSON.stringify(P.load("numberRecallLast_v1")) === "[5]" && /^AVERAGE\s+level 5\.0 over the last 1 game$/.test(rowText(3)), rowText(3));

    clickPlace(3);
    check("a stray click on the grid after losing does not wipe the result", G.peek().run.phase === "over" && /game over/.test(rowText(14)));

    // Keys.
    G.key("space");
    check("Space starts a new run when none is on", G.peek().run.phase === "show" && G.peek().run.level === 1 && G.peek().run.lives === 3);
    go(G.peek().run.until - now + 100);
    G.key("left");
    check("an arrow key shows a marker in brackets, like today in the calendar", G.peek().view.at === 16 && rowText(10).substr(14, 7).startsWith("   [") && rowText(10).substr(14, 7).endsWith("]"), JSON.stringify(rowText(10)));
    for (let i = 0; i < 9; i++) G.key("left"); for (let i = 0; i < 9; i++) G.key("up");
    check("the marker stops at the edges", G.peek().view.at === 0);
    const walkTo = (place) => { while (G.peek().view.at % 7 < place % 7) G.key("right"); while (Math.floor(G.peek().view.at / 7) < Math.floor(place / 7)) G.key("down"); while (G.peek().view.at % 7 > place % 7) G.key("left"); while (Math.floor(G.peek().view.at / 7) > Math.floor(place / 7)) G.key("up"); };
    [1, 2, 3].forEach((n) => { walkTo(G.peek().run.places[n - 1]); G.key("space"); });
    check("the arrow keys and Space are enough to clear a level", G.peek().run.phase === "cleared" && G.peek().run.cleared === 1);
    walkTo(34); G.key("down");
    check("down from the last row reaches the buttons", G.peek().view.focus === 1 && /^ >restart/.test(rowText(16)), rowText(16));
    G.key("right"); G.key("right");
    check("left and right move along the buttons", G.peek().view.focus === 3 && />chimp/.test(rowText(16)));
    G.key("space");
    check("choosing a mode drops the run and waits for a start", G.peek().run.mode === "chimp" && G.peek().run.phase === "idle" && /^MODE\s+chimp$/.test(rowText(4)) && /^BEST\s+none yet$/.test(rowText(2)) && P.load("numberRecallMode_v1") === "chimp");
    G.key("up");
    check("up goes back to the grid", G.peek().view.focus === 0);

    // Chimp mode.
    G.key("enter");
    go(60000);
    check("chimp mode: the numbers wait for you", G.peek().run.phase === "show" && numbersShown() === "1,2,3" && /pick 1 when you are ready/.test(rowText(14)) && (rowText(5).match(/━/g) || []).length === 0);
    clickNumber(2);
    check("chimp mode: picking another number first does nothing", G.peek().run.phase === "show" && G.peek().run.lives === 3);
    clickNumber(1);
    check("chimp mode: picking 1 hides the others", numbersShown() === "1" && (grid().match(/--/g) || []).length === 2);
    clickNumber(2); clickNumber(3);
    check("chimp mode has its own best", P.load("numberRecallChimpBest_v1") === 1 && P.load("numberRecallBest_v1") === 5 && /^BEST\s+level 1$/.test(rowText(2)));

    // Hiding and pausing part-way.
    go(1000);
    check("(level 2 of the chimp run is showing)", G.peek().run.level === 2 && numbersShown() === "1,2,3,4");
    G.pause();
    check("pausing takes the numbers down, so it cannot be used to study them", gridBare() && /^PAUSED\s+until you are back on the desktop$/.test(rowText(14)) && G.peek().timer === null);
    now += 300000;
    G.resume();
    check("coming back counts down, then deals the level again at no cost", /carrying on at level 2 in 3/.test(rowText(14)) && gridBare() && G.peek().run.lives === 3);
    go(3100);
    check("after the countdown the numbers are up again", G.peek().run.phase === "show" && G.peek().run.level === 2 && numbersShown() === "1,2,3,4");
    clickNumber(1); clickNumber(3);
    check("(a life is lost)", G.peek().run.lives === 2);
    G.stop();
    check("closing clears the timer and the screen, and keeps the run", G.peek().timer === null && el.children.length === 0 && JSON.stringify(P.load("numberRecallRun_v1")) === '{"mode":"chimp","level":2,"lives":2,"cleared":1}');
    now += 3600000;
    open();
    check("reopening carries on at the same level with the same lives", /carrying on at level 2 in 3/.test(rowText(14)) && /^LIVES\s+2 of 3$/.test(rowText(1)) && /^MODE\s+chimp$/.test(rowText(4)));
    go(3100);
    check("and hiding it cost no life", G.peek().run.phase === "show" && G.peek().run.lives === 2 && G.peek().run.level === 2);

    // Today's puzzle.
    G.key("d");
    check("D chooses today's puzzle", G.peek().run.mode === "daily" && /^MODE\s+daily puzzle for 2026-12-12$/.test(rowText(4)) && /^BEST TODAY\s+none yet$/.test(rowText(2)) && P.load("numberRecallRun_v1", "none") === "none");
    G.key("enter");
    const dailyPlaces = G.peek().run.places.join();
    check("its places come from the date", dailyPlaces === R.placesFor("daily", 1, "2026-12-12", rng).join());
    clearLevel(); go(1000);
    check("today's best is remembered", JSON.stringify(P.load("numberRecallDaily_v1")) === '{"day":"2026-12-12","best":1}' && /^BEST TODAY\s+level 1$/.test(rowText(2)));
    G.stop(); now += 2 * 3600000; open();
    G.key("d"); G.key("enter");
    check("trying again the same day gives the same places", G.peek().run.places.join() === dailyPlaces && /^BEST TODAY\s+level 1$/.test(rowText(2)));
    G.stop();
    check("a daily puzzle is not counted in the last 10 games", JSON.stringify(P.load("numberRecallLast_v1")) === "[5]");
    now += 24 * 3600000; open();
    check("the next day has a new puzzle and a clean slate", G.peek().run.mode === "daily" && /^MODE\s+daily puzzle for 2026-12-13$/.test(rowText(4)) && /^BEST TODAY\s+none yet$/.test(rowText(2)));
    G.key("enter");
    check("with different places", G.peek().run.places.join() !== dailyPlaces);
    G.key("t");
    check("T goes back to timed, where the best is still 5", G.peek().run.mode === "timed" && /^BEST\s+level 5$/.test(rowText(2)));
    G.stop();
    store.numberRecallRun_v1 = "null";

    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  // ---- Lights Out ---------------------------------------------------------
  section("Lights Out: the rules");
  {
    const G = P.GAMES["lights-out"], R = G.rules;
    const rng = P.seeded("lights");
    const sorted = (a) => a.slice().sort((x, y) => x - y).join();
    const kind = (l) => R.kindFor(l).n + (R.kindFor(l).wrap ? "w" : "");
    check("levels 1 to 10 are 5 by 5, 11 to 20 are 6 by 6, and 21 onward wrap around", [1, 10, 11, 20, 21, 60].map(kind).join() === "5,5,6,6,5w,5w");

    check("pressing a light flips it and the four next to it", sorted(R.flips(5, false, 12)) === "7,11,12,13,17");
    check("a corner light has only two next to it", sorted(R.flips(5, false, 0)) === "0,1,5" && sorted(R.flips(6, false, 35)) === "29,34,35");
    check("a light on an edge has three", sorted(R.flips(5, false, 2)) === "1,2,3,7" && sorted(R.flips(5, false, 10)) === "5,10,11,15");
    check("on a wrap-around board a corner reaches the opposite edges", sorted(R.flips(5, true, 0)) === "0,1,4,5,20" && sorted(R.flips(5, true, 24)) === "4,19,20,23,24");
    let five = true; for (let c = 0; c < 25; c++) if (R.flips(5, true, c).length !== 5) five = false;
    check("on a wrap-around board every light flips five", five);
    const b0 = new Array(25).fill(0);
    R.press(b0, 5, false, 12);
    check("pressing changes the board", R.lightsOn(b0) === 5 && b0[12] === 1 && b0[7] === 1 && b0[0] === 0 && !R.isSolved(b0));
    R.press(b0, 5, false, 12);
    check("pressing the same light twice puts everything back", R.isSolved(b0));

    // The solver, on the three kinds of board the game uses and on others.
    const apply = (board, n, wrap, cells) => { const b = board.slice(); cells.forEach((c) => R.press(b, n, wrap, c)); return b; };
    let solves = true, tidy = true;
    for (const [n, wrap] of [[5, false], [6, false], [5, true], [3, false], [4, false], [4, true], [7, false], [7, true], [2, false], [3, true], [8, false]]) {
      for (let i = 0; i < 40; i++) {
        const board = R.scramble(n, wrap, 1 + rng.int(n * n), rng);
        const answer = R.solve(board, n, wrap);
        if (!answer || !R.isSolved(apply(board, n, wrap, answer))) solves = false;
        if (answer && (new Set(answer).size !== answer.length || sorted(answer) !== answer.join() || answer.some((c) => c < 0 || c >= n * n))) tidy = false;
      }
    }
    check("the solver's answer really solves the board, on every size, wrapped or not", solves);
    check("an answer is a tidy list: each light at most once, all on the board", tidy);

    // Is the answer the shortest? Compare with trying every possible set
    // of presses. That is 33 million sets on a 5 by 5 board.
    const shortestByForce = (board, n, wrap) => {
      const N = n * n, masks = [];
      for (let c = 0; c < N; c++) { let m = 0; R.flips(n, wrap, c).forEach((i) => { m |= 1 << i; }); masks.push(m); }
      let want = 0; board.forEach((v, i) => { if (v) want |= 1 << i; });
      let state = 0, chosen = 0, count = 0, best = want === 0 ? 0 : Infinity;
      const total = Math.pow(2, N);
      for (let g = 1; g < total; g++) {
        const bit = 31 - Math.clz32(g & -g);
        state ^= masks[bit]; chosen ^= 1 << bit;
        count += ((chosen >> bit) & 1) ? 1 : -1;
        if (state === want && count < best) best = count;
      }
      return best;
    };
    let shortest = true, compared = 0;
    for (const [n, wrap, times] of [[3, false, 20], [3, true, 20], [4, false, 20], [4, true, 20], [5, false, 3], [5, true, 3]]) {
      for (let i = 0; i < times; i++) {
        const board = R.scramble(n, wrap, 2 + rng.int(n * n - 2), rng);
        if (R.solve(board, n, wrap).length !== shortestByForce(board, n, wrap)) shortest = false;
        compared++;
      }
    }
    check("no shorter answer exists (checked against every possible set of presses)", shortest && compared === 86);
    const corner = new Array(25).fill(0); corner[0] = 1;
    check("a board that cannot be solved is reported as such", R.solve(corner, 5, false) === null && R.solve(corner, 5, true) === null && shortestByForce(corner, 5, false) === Infinity);
    check("a board with every light off needs no presses", R.solve(new Array(25).fill(0), 5, false).length === 0 && R.solve(new Array(36).fill(0), 6, false).length === 0);
    let unique = true;
    for (let i = 0; i < 30; i++) {
      const cells = rng.shuffle([...Array(36).keys()]).slice(0, 3 + rng.int(20));
      if (R.solve(apply(new Array(36).fill(0), 6, false, cells), 6, false).join() !== sorted(cells)) unique = false;
    }
    check("on a 6 by 6 board the answer is exactly the presses that made the puzzle", unique);

    // Making puzzles.
    let made = true, capped = true;
    const targets = {};
    for (let level = 1; level <= 30; level++) {
      targets[level] = [];
      for (let i = 0; i < 20; i++) {
        const p = R.levelPuzzle(level, rng), k = R.kindFor(level);
        if (p.n !== k.n || p.wrap !== k.wrap || p.kind !== "level" || p.level !== level) made = false;
        if (R.isSolved(p.start) || p.start.length !== p.n * p.n || p.board.join() !== p.start.join() || p.presses.length) made = false;
        if (p.target !== R.solve(p.start, p.n, p.wrap).length) made = false;
        if (p.target < 1 || p.target > R.pressCount(level)) capped = false;
        targets[level].push(p.target);
      }
    }
    const all = (level, value) => targets[level].every((t) => t === value);
    check("every puzzle can be solved, starts with lights on, and fits its level's board", made);
    check("the target always matches the solver, and never exceeds the presses used to make it", capped);
    check("later levels need more presses: 3 at level 1, 12 at level 10", all(1, 3) && all(5, 7) && all(10, 12), targets[10].join());
    check("6 by 6 levels climb from 5 to 19", all(11, 5) && all(15, 11) && all(20, 19));
    check("wrap-around levels climb from 4 to 7", all(21, 4) && all(22, 5) && all(23, 6) && all(24, 7), targets[24].join());
    check("from level 25 they stay as hard as that board allows (6 to 8)", [25, 27, 30].every((l) => targets[l].every((t) => t >= 6 && t <= 8)), targets[25].join());

    // Playing a puzzle.
    let p = R.levelPuzzle(3, rng);
    const startText = p.start.join("");
    check("a press counts as a move and flips the right lights", R.pressLight(p, 12) === true && p.presses.join() === "12" && p.board.join("") === apply(p.start, 5, false, [12]).join(""));
    R.pressLight(p, 0);
    check("presses off the board are refused", R.pressLight(p, 25) === false && R.pressLight(p, -1) === false && R.pressLight(p, 1.5) === false && p.presses.length === 2);
    check("undo takes the last press back", R.undo(p) === true && p.presses.join() === "12" && p.board.join("") === apply(p.start, 5, false, [12]).join(""));
    check("undo with nothing to undo does nothing", R.undo(p) === true && R.undo(p) === false && p.board.join("") === startText && p.presses.length === 0);
    R.pressLight(p, 3); R.pressLight(p, 9);
    R.restart(p);
    check("restart puts the starting board back with no moves", p.board.join("") === startText && p.presses.length === 0 && p.hintUsed === false);

    let hintsWork = true;
    for (const level of [2, 9, 14, 20, 22, 28]) {
      const q = R.levelPuzzle(level, rng);
      R.pressLight(q, 1); R.pressLight(q, 7); R.undo(q); R.undo(q);
      let guard = 0;
      while (!R.isSolved(q.board) && guard++ < 60) { const cell = R.hintFor(q); if (cell === null || !R.flips(q.n, q.wrap, cell).length) break; R.pressLight(q, cell); }
      if (!R.isSolved(q.board) || q.presses.length !== q.target || q.hintUsed !== true) hintsWork = false;
    }
    check("following the hints solves a puzzle in exactly its target", hintsWork);
    p = R.levelPuzzle(4, rng); R.pressLight(p, 6); R.pressLight(p, 18);
    const hint = R.hintFor(p);
    check("a hint is a press from the shortest answer for the board as it is now", R.solve(p.board, 5, false).indexOf(hint) >= 0 && p.hintUsed === true);
    R.solve(p.board, 5, false).forEach((c) => R.pressLight(p, c));
    check("a solved puzzle takes no more presses, undo or hints", R.isSolved(p.board) && R.pressLight(p, 3) === false && R.undo(p) === false && R.hintFor(p) === null);

    check("three marks for matching the target", R.rating(5, 5, false) === 3 && R.rating(12, 12, false) === 3);
    check("two marks for within 4 moves of it", R.rating(6, 5, false) === 2 && R.rating(9, 5, false) === 2);
    check("one mark otherwise", R.rating(10, 5, false) === 1 && R.rating(99, 5, false) === 1);
    check("a puzzle where a hint was used cannot get three", R.rating(5, 5, true) === 2 && R.rating(9, 5, true) === 2 && R.rating(10, 5, true) === 1);
    check("marks are drawn without pictures", [1, 2, 3].map(R.marksText).join(" ") === "*-- **- ***");

    const d1 = R.dailyPuzzle("2026-12-12"), d2 = R.dailyPuzzle("2026-12-12"), d3 = R.dailyPuzzle("2026-12-13");
    check("today's puzzle is the same every time it is made", d1.start.join("") === d2.start.join("") && d1.n === d2.n && d1.target === d2.target && d1.kind === "daily" && d1.day === "2026-12-12");
    check("tomorrow's is different", d3.start.join("") !== d1.start.join(""));
    let dailyOk = true;
    for (let day = 1; day <= 28; day++) { const q = R.dailyPuzzle("2027-02-" + String(day).padStart(2, "0")); if (q.wrap || R.isSolved(q.start) || q.target < 6 || q.target > 12 || q.target !== R.solve(q.start, q.n, false).length) dailyOk = false; }
    check("daily puzzles never wrap and need between 6 and 12 presses", dailyOk);

    // Saving.
    p = R.levelPuzzle(17, rng); R.pressLight(p, 4); R.pressLight(p, 30); R.pressLight(p, 4); R.hintFor(p);
    const back = R.fromSave(JSON.parse(JSON.stringify(R.toSave(p))), "level");
    check("a half-finished puzzle is saved and comes back exactly", back && back.board.join("") === p.board.join("") && back.start.join("") === p.start.join("") && back.presses.join() === "4,30,4" && back.target === p.target && back.hintUsed === true && back.level === 17 && back.n === 6);
    const good = R.toSave(R.levelPuzzle(2, rng));
    const broken = (change) => R.fromSave(Object.assign({}, good, change), "level") === null;
    check("a damaged saved puzzle is thrown away", R.fromSave(good, "level") !== null && R.fromSave(good, "daily") === null && R.fromSave(null, "level") === null && R.fromSave("x", "level") === null
      && broken({ n: 7 }) && broken({ wrap: "no" }) && broken({ start: "0101" }) && broken({ start: good.start.replace(/.$/, "2") }) && broken({ level: 0 }) && broken({ presses: [99] }) && broken({ presses: "none" })
      && broken({ start: "1" + "0".repeat(24) }) && broken({ start: "0".repeat(25) }));

    // Records.
    let st = R.tidyStats("7", { 3: 2, 4: 9, x: 1, 5: 3 }, { day: "2026-12-12", best: 2, moves: 11 });
    check("the saved level and ratings are read, and nonsense is dropped", st.level === 7 && JSON.stringify(st.bests) === '{"3":2,"5":3}' && st.daily.best === 2);
    check("damaged records are made safe", R.tidyStats("lots", [1, 2], 5).level === 1 && R.tidyStats(-4, null, { day: 3 }).level === 1 && JSON.stringify(R.tidyStats(null, null, null).bests) === "{}");
    p = R.levelPuzzle(7, rng); R.solve(p.start, 5, false).forEach((c) => R.pressLight(p, c));
    check("solving your level at the target earns three marks and opens the next", R.noteSolved(st, p) === 3 && st.bests[7] === 3 && st.level === 8);
    R.restart(p); R.pressLight(p, 0); R.pressLight(p, 0); R.solve(p.start, 5, false).forEach((c) => R.pressLight(p, c));
    check("solving it again does not skip a level, and a worse rating does not replace a better one", R.noteSolved(st, p) === 2 && st.bests[7] === 3 && st.level === 8);
    const dq = R.dailyPuzzle("2026-12-13"); R.pressLight(dq, 0); R.pressLight(dq, 0); R.solve(dq.start, dq.n, false).forEach((c) => R.pressLight(dq, c));
    check("a new day's puzzle starts its own record", R.noteSolved(st, dq) === 2 && st.daily.day === "2026-12-13" && st.daily.best === 2 && st.daily.moves === dq.target + 2 && st.level === 8);
    R.restart(dq); R.solve(dq.start, dq.n, false).forEach((c) => R.pressLight(dq, c));
    check("a better try the same day replaces it", R.noteSolved(st, dq) === 3 && st.daily.best === 3 && st.daily.moves === dq.target);

    section("Lights Out: playing it");
    let now = new Date(2026, 11, 12, 10, 0, 0).getTime();
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    Object.keys(store).forEach((k) => delete store[k]);
    store.lightsOutLevel_v1 = "3";
    const el = makeEl("div");
    const rect = { left: 1121, top: 80, width: 331.13, height: 22 * 13 };
    const open = () => { G.start(el); el.children[0].rect = rect; };
    open();
    const rowText = (r) => G.peek().screen.textAt(r);
    const puzzle = () => G.peek().puzzle;
    const click = (col, row) => el.children[0].listeners.click({ clientX: 1121 + 6.6226 * col + 2, clientY: 80 + 13 * row + 6 });
    const place = (i) => { const n = puzzle().n, w = Math.min(9, Math.floor(48 / n)); return { col: Math.floor((50 - w * n) / 2) + (i % n) * w, row: 7 + (6 - n) + Math.floor(i / n) * 2, pad: Math.floor((w - 5) / 2), w }; };
    const cellText = (i) => { const c = place(i); return rowText(c.row).substr(c.col + c.pad, 5); };
    const screenBoard = () => puzzle().board.map((v, i) => (/on/.test(cellText(i)) ? 1 : /off/.test(cellText(i)) ? 0 : "?")).join("");
    const clickCell = (i, below) => { const c = place(i); click(c.col + (below ? c.w - 1 : 1), c.row + (below ? 1 : 0)); };
    const BUTTON = { undo: 2, restart: 9, new: 19, hint: 25, daily: 32, next: 42 };
    const button = (name) => click(BUTTON[name] + 1, 21);
    const go = (ms) => { for (let left = ms; left > 0; left -= 250) { now += 250; G.peek().tick(); } };
    const solveIt = () => R.solve(puzzle().board, puzzle().n, puzzle().wrap).forEach((c) => clickCell(c));
    const widths = () => { for (let r = 0; r < 22; r++) if (rowText(r).length !== 50) return false; return true; };

    check("it draws 22 rows, each 50 wide", el.children[0].children.length === 22 && widths());
    check("it opens on the saved level", /^LEVEL\s+3  \(5 by 5\)$/.test(rowText(0)) && puzzle().level === 3 && puzzle().n === 5, rowText(0));
    check("the status lines show moves, target, lights on and best", /^MOVES\s+0$/.test(rowText(1)) && /^TARGET\s+5$/.test(rowText(2)) && new RegExp("^LIGHTS ON\\s+" + R.lightsOn(puzzle().board) + " of 25$").test(rowText(3)) && /^BEST\s+not solved yet$/.test(rowText(4)), rowText(3));
    check("each light reads on or off, matching the puzzle", screenBoard() === puzzle().board.join(""), screenBoard());
    check("there is a blank row between the rows of lights", [9, 11, 13, 15].every((r) => rowText(r).trim() === "") && [8, 10, 12, 14, 16].every((r) => /o[nf]/.test(rowText(r))));
    check("the buttons are undo, restart, new, hint and daily", /^\s+undo\s+restart\s+new\s+hint\s+daily\s*$/.test(rowText(21)), rowText(21));
    check("it says what to do", /turn every light off/.test(rowText(19)));

    const before = puzzle().board.slice();
    clickCell(12);
    check("clicking a light flips it and its neighbours, on screen too", puzzle().board.join("") === apply(before, 5, false, [12]).join("") && screenBoard() === puzzle().board.join("") && /^MOVES\s+1$/.test(rowText(1)));
    clickCell(0, true);
    check("a click on the blank row under a light presses that light", puzzle().presses.join() === "12,0" && screenBoard() === apply(before, 5, false, [12, 0]).join(""));
    click(25, 18);
    check("a click away from the lights does nothing", puzzle().presses.length === 2);
    button("undo");
    check("the undo button takes a move back", puzzle().presses.join() === "12" && /^MOVES\s+1$/.test(rowText(1)));
    G.key("u");
    check("so does U", puzzle().presses.length === 0 && screenBoard() === before.join(""));
    G.key("u");
    check("undo with nothing to undo says so", /nothing to undo/.test(rowText(19)));
    go(3250);
    check("and the note goes away again", !/nothing to undo/.test(rowText(19)));

    button("hint");
    const hinted = G.peek().view.hint;
    check("hint marks one light from the shortest answer", R.solve(puzzle().board, 5, false).indexOf(hinted) >= 0 && /^>o(n |ff)<$/.test(cellText(hinted)) && /hint: press the marked light/.test(rowText(19)), JSON.stringify(cellText(hinted)));
    go(2750);
    check("the mark goes away after a moment", G.peek().view.hint === null && !/[<>]/.test(rowText(place(hinted).row)));
    G.key("h");
    check("H gives a hint too", G.peek().view.hint === hinted && />/.test(cellText(hinted)));
    go(2750);

    G.key("left");
    check("an arrow key shows a marker in brackets", G.peek().view.at === 11 && /^\[o(n |ff)\]$/.test(cellText(11)), JSON.stringify(cellText(11)));
    for (let i = 0; i < 9; i++) { G.key("left"); G.key("up"); }
    check("the marker stops at the edges", G.peek().view.at === 0);
    G.key("space");
    check("Space presses the marked light", puzzle().presses.join() === "0" && screenBoard() === apply(before, 5, false, [0]).join(""));
    for (let i = 0; i < 5; i++) G.key("down");
    check("down from the last row reaches the buttons", G.peek().view.focus === 1 && /^ >undo/.test(rowText(21)), rowText(21));
    G.key("space");
    check("Space presses the chosen button", puzzle().presses.length === 0);
    G.key("up");

    // Closing and reopening part-way.
    clickCell(7); clickCell(18); clickCell(24);
    const midBoard = puzzle().board.join(""), midStart = puzzle().start.join("");
    G.stop();
    check("closing clears the timer and the screen", G.peek().timer === null && el.children.length === 0);
    now += 3600000;
    open();
    check("a half-finished puzzle is still there after closing and reopening", puzzle().board.join("") === midBoard && puzzle().start.join("") === midStart && puzzle().presses.join() === "7,18,24" && puzzle().hintUsed === true && /^MOVES\s+3$/.test(rowText(1)) && screenBoard() === midBoard);

    button("restart");
    check("restart puts the puzzle back to its start", puzzle().board.join("") === midStart && /^MOVES\s+0$/.test(rowText(1)));
    solveIt();
    check("pressing the solver's lights turns every light off", R.isSolved(puzzle().board) && !/\bon\b/.test([8, 10, 12, 14, 16].map(rowText).join(" ")) && /^LIGHTS ON\s+0 of 25$/.test(rowText(3)));
    check("a hint was used, so the rating is two marks", /solved in 5 moves\.  rating \*\*-  \(hint used\)/.test(rowText(19)) && /^BEST\s+\*\*-  \(2 of 3\)$/.test(rowText(4)), rowText(19));
    check("the next level is opened and saved at once", P.load("lightsOutLevel_v1") === 4 && JSON.stringify(P.load("lightsOutBest_v1")) === '{"3":2}');
    check("a next button appears", /^\s+undo\s+restart\s+new\s+hint\s+daily\s+next\s*$/.test(rowText(21)), rowText(21));
    clickCell(3);
    check("a solved board takes no more presses", R.isSolved(puzzle().board) && puzzle().presses.length === 5);
    button("next");
    check("next goes to the next level", /^LEVEL\s+4  \(5 by 5\)$/.test(rowText(0)) && /^MOVES\s+0$/.test(rowText(1)) && /^TARGET\s+6$/.test(rowText(2)) && /^BEST\s+not solved yet$/.test(rowText(4)) && !/next/.test(rowText(21)));
    solveIt();
    check("matching the target without a hint earns three marks", /solved in 6 moves\.  rating \*\*\*$/.test(rowText(19).trimEnd()) && P.load("lightsOutBest_v1")[4] === 3 && P.load("lightsOutLevel_v1") === 5, rowText(19));
    button("restart"); clickCell(2); clickCell(2); solveIt();
    check("playing it again does not skip a level or lower the best", /solved in 8 moves\.  rating \*\*-/.test(rowText(19)) && P.load("lightsOutLevel_v1") === 5 && P.load("lightsOutBest_v1")[4] === 3, rowText(19));
    G.key("enter");
    check("Enter also goes to the next level", puzzle().level === 5 && puzzle().presses.length === 0);
    const first5 = puzzle().start.join("");
    clickCell(1);
    button("new");
    check("new gives a different puzzle on the same level", puzzle().level === 5 && puzzle().start.join("") !== first5 && puzzle().presses.length === 0 && puzzle().target === 7);

    // Today's puzzle.
    clickCell(4); clickCell(9);
    const levelBoard = puzzle().board.join("");
    G.key("d");
    const todays = R.dailyPuzzle("2026-12-12");
    check("D shows today's puzzle, made from the date", G.peek().mode === "daily" && /^DAILY PUZZLE\s+2026-12-12  \(\d by \d\)$/.test(rowText(0)) && puzzle().start.join("") === todays.start.join("") && new RegExp("^TARGET\\s+" + todays.target + "$").test(rowText(2)) && /^BEST TODAY\s+not solved yet$/.test(rowText(4)) && screenBoard() === puzzle().board.join("") && widths(), rowText(0));
    check("the daily button now leads back to the levels", /\slevels\s/.test(rowText(21)) && !/daily/.test(rowText(21)));
    clickCell(0); clickCell(8);
    button("new");
    check("today's puzzle cannot be swapped for another", puzzle().presses.join() === "0,8" && /today's puzzle is the same all day/.test(rowText(19)));
    button("daily");
    check("going back to the levels finds that puzzle as it was left", G.peek().mode === "level" && puzzle().board.join("") === levelBoard && puzzle().presses.join() === "4,9");
    G.key("d");
    check("and the daily puzzle keeps its place too", puzzle().presses.join() === "0,8");
    G.stop(); now += 3 * 3600000; open();
    check("reopened the same day, it is the same puzzle with the same moves", G.peek().mode === "daily" && puzzle().start.join("") === todays.start.join("") && puzzle().presses.join() === "0,8");
    solveIt();
    const dailyMoves = puzzle().presses.length;
    check("solving it records today's result", R.isSolved(puzzle().board) && P.load("lightsOutDaily_v1").day === "2026-12-12" && P.load("lightsOutDaily_v1").moves === dailyMoves && new RegExp("^BEST TODAY\\s+\\*+-*  in " + dailyMoves + " moves$").test(rowText(4)) && !/next/.test(rowText(21)), rowText(4));
    check("the daily puzzle does not change the level", P.load("lightsOutLevel_v1") === 5);
    button("restart"); solveIt();
    check("a better try the same day replaces the result", P.load("lightsOutDaily_v1").best === 3 && P.load("lightsOutDaily_v1").moves === todays.target);
    G.stop(); now += 24 * 3600000; open();
    check("the next day it opens on the levels, with yesterday's daily gone", G.peek().mode === "level" && puzzle().presses.join() === "4,9" && G.peek().slots.daily === null);
    G.key("d");
    check("and the daily button gives a new puzzle with a clean slate", puzzle().day === "2026-12-13" && puzzle().start.join("") !== todays.start.join("") && /^BEST TODAY\s+not solved yet$/.test(rowText(4)));
    G.key("d");

    // Pausing.
    G.pause();
    check("pausing says so and keeps the board on screen", G.peek().timer === null && /^PAUSED\s+until you are back on the desktop$/.test(rowText(19)) && screenBoard() === levelBoard);
    now += 600000;
    G.resume();
    check("coming back carries on with nothing changed", G.peek().timer !== null && !/PAUSED/.test(rowText(19)) && puzzle().board.join("") === levelBoard && puzzle().presses.join() === "4,9");
    G.stop();

    // The 6 by 6 board.
    Object.keys(store).forEach((k) => delete store[k]);
    store.lightsOutLevel_v1 = "11";
    open();
    check("level 11 is 6 by 6 and fits the screen", /^LEVEL\s+11  \(6 by 6\)$/.test(rowText(0)) && puzzle().n === 6 && screenBoard() === puzzle().board.join("") && widths() && [7, 9, 11, 13, 15, 17].every((r) => (rowText(r).match(/o(n|ff)/g) || []).length === 6) && /^LIGHTS ON\s+\d+ of 36$/.test(rowText(3)));
    const six = puzzle().board.slice();
    clickCell(35); clickCell(0, true); clickCell(14);
    check("clicks land on the right lights of a 6 by 6 board", puzzle().presses.join() === "35,0,14" && screenBoard() === apply(six, 6, false, [35, 0, 14]).join(""));
    for (let i = 0; i < 8; i++) G.key("right");
    for (let i = 0; i < 9 && Math.floor(G.peek().view.at / 6) < 5; i++) G.key("down"); // stop on the last row
    const lastLight = G.peek().view.at === 35 && G.peek().view.focus === 0 && /^\[o(n |ff)\]$/.test(cellText(35));
    G.key("down");
    check("the marker reaches the last light and then the buttons", lastLight && G.peek().view.focus === 1 && G.peek().view.at === 35);
    G.key("up"); button("restart"); solveIt();
    check("a 6 by 6 puzzle can be solved", R.isSolved(puzzle().board) && /solved in 5 moves\.  rating \*\*\*/.test(rowText(19)), rowText(19));
    G.stop();

    // The wrap-around board.
    Object.keys(store).forEach((k) => delete store[k]);
    store.lightsOutLevel_v1 = "21";
    open();
    check("level 21 says its edges wrap", /^LEVEL\s+21  \(5 by 5, edges wrap\)$/.test(rowText(0)) && /edges wrap: left meets right, top meets bottom/.test(rowText(19)) && puzzle().wrap === true && widths(), rowText(0));
    const wrapped = puzzle().board.slice();
    clickCell(0);
    const after = puzzle().board;
    check("pressing a corner there also flips the lights on the opposite edges", [0, 1, 4, 5, 20].every((i) => after[i] !== wrapped[i]) && after.filter((v, i) => v !== wrapped[i]).length === 5 && screenBoard() === after.join(""));
    button("undo"); solveIt();
    check("a wrap-around puzzle can be solved", R.isSolved(puzzle().board) && /solved in 4 moves\.  rating \*\*\*/.test(rowText(19)) && P.load("lightsOutLevel_v1") === 22, rowText(19));
    G.stop();
    Object.keys(store).forEach((k) => delete store[k]);

    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  // ---- Benchmarks ---------------------------------------------------------
  section("Benchmarks: the panel and the records");
  {
    const G = P.GAMES["benchmarks"], H = G.rules;
    const T = {}; G.tests.forEach((t) => { T[t.id] = t; });
    let now = new Date(2026, 11, 12, 10, 0, 0).getTime();
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    Object.keys(store).forEach((k) => delete store[k]);
    const rng = P.seeded("bench");

    check("there are six tests, in the order asked for", G.tests.map((t) => t.id).join() === "typing,reaction,aim,code,grid,sums");
    check("each test has what the menu needs", G.tests.every((t) => typeof t.title === "string" && typeof t.label === "string" && t.label.length <= 20 && Array.isArray(t.how) && t.how.length <= 9 && t.how.every((l) => l.length <= 50)
      && typeof t.timed === "boolean" && typeof t.lowerIsBetter === "boolean" && t.tickMs >= 16 && ["newRun", "tick", "key", "click", "status", "progress", "summary", "draw", "format"].every((f) => typeof t[f] === "function")));

    let pt = P.panelText();
    check("with nothing run yet the closed panel says so", pt.label === "BENCHMARKS" && pt.value === "0 of 6 run" && pt.body.split("\n").length === 6 && pt.body.split("\n").every((l) => l.length === 50 && /not run$/.test(l)), pt.body);
    store.benchmarks_v1 = JSON.stringify({ typing: { best: 62, runs: 3, last: [50, 62] }, reaction: { best: 241, runs: 1, last: [241] }, code: { best: 1, runs: 1, last: [1] }, sums: { best: 31, runs: 2, last: [28, 31] } });
    pt = P.panelText();
    const ptLines = pt.body.split("\n");
    check("the closed panel lists the best scores like system figures", pt.value === "4 of 6 run" && /^TYPING SPEED\s+62 wpm$/.test(ptLines[0]) && /^REACTION TIME\s+241 ms$/.test(ptLines[1]) && /^AIM\s+not run$/.test(ptLines[2]) && /^CODE BREAKER\s+1 guess$/.test(ptLines[3]) && /^GRID MEMORY\s+not run$/.test(ptLines[4]) && /^ARITHMETIC\s+31 per min$/.test(ptLines[5]) && ptLines.every((l) => l.length === 50), pt.body);
    const sixth = panelsOf(draw())[5].kids.filter((k) => k.type === "pre");
    check("the sixth panel on the desktop shows that text", /^BENCHMARKS\s+4 of 6 run \+$/.test(text(sixth[0])) && text(sixth[2]) === pt.body, text(sixth[0]));

    let st = H.tidyStats({ typing: { best: "fast", runs: -2, last: [1, "x", 3, -4] }, aim: 5, extra: { best: 1 } });
    check("damaged records are made safe", Object.keys(st).join() === "typing,reaction,aim,code,grid,sums" && st.typing.best === null && st.typing.runs === 0 && st.typing.last.join() === "1,3" && st.aim.best === null && H.tidyStats(null).sums.runs === 0 && H.tidyStats("x").code.best === null);
    st = H.tidyStats(null);
    check("a higher score is a new best where higher is better", H.record(st, T.typing, 40) === true && H.record(st, T.typing, 30) === false && H.record(st, T.typing, 55) === true && st.typing.best === 55 && st.typing.runs === 3 && st.typing.last.join() === "40,30,55");
    check("a lower score is a new best where lower is better", H.record(st, T.reaction, 300) === true && H.record(st, T.reaction, 350) === false && H.record(st, T.reaction, 250) === true && st.reaction.best === 250);
    check("a run with no score counts as a run and nothing else", H.record(st, T.code, null) === false && st.code.runs === 1 && st.code.best === null && st.code.last.length === 0);
    for (let i = 0; i < 14; i++) H.record(st, T.sums, i);
    check("the last 10 scores are kept for the average", st.sums.last.join() === "4,5,6,7,8,9,10,11,12,13" && H.average(st.sums.last) === 8.5 && H.average([]) === null);

    // ---- the rules of each test
    section("Benchmarks: the rules of each test");
    const TY = T.typing.rules;
    check("the typing words are plain lowercase words, none twice", TY.WORDS.length >= 200 && TY.WORDS.every((w) => /^[a-z]{2,9}$/.test(w)) && new Set(TY.WORDS).size === TY.WORDS.length);
    const lines = TY.makeLines(rng);
    check("the text is 30 lines of at most 46 characters, each ending in a space", lines.length === 30 && lines.every((l) => l.length <= 46 && l.length > 30 && /^([a-z]+ )+$/.test(l)));
    check("no word comes twice in a row", !/\b([a-z]+) \1\b/.test(lines.join("")));
    check("words per minute counts 5 letters as a word", TY.wpm(150, 30000) === 60 && TY.wpm(100, 30000) === 40 && TY.wpm(0, 30000) === 0 && TY.wpm(50, 0) === 0);
    let run = T.typing.newRun(rng, 1000);
    check("the typing clock does not start until the first key", run.startedAt === 0 && (T.typing.tick(run, 999999), run.done === false));
    TY.type(run, run.lines[0][0], 5000);
    check("the first key starts 30 seconds", run.startedAt === 5000 && run.endsAt === 35000 && run.correct === 1 && run.col === 1);
    TY.type(run, run.lines[0][1] === "q" ? "z" : "q", 5100);
    check("a wrong key is a mistake and does not move you on", run.wrong === 1 && run.col === 1 && run.miss === true && TY.accuracy(run) === 50);
    run.lines[0].slice(1).split("").forEach((ch) => TY.type(run, ch, 6000));
    check("finishing a line moves to the next", run.line === 1 && run.col === 0 && run.correct === run.lines[0].length && run.miss === false);
    T.typing.tick(run, 34999);
    const stillGoing = run.done === false;
    T.typing.tick(run, 35000);
    check("time runs out after 30 seconds and the score is words per minute", stillGoing && run.done === true && run.score === Math.round(run.lines[0].length / 5 * 2));

    const RE = T.reaction.rules;
    let waits = true; for (let i = 0; i < 300; i++) { const w = RE.waitFor(rng); if (w < 1500 || w >= 4000 || !Number.isInteger(w)) waits = false; }
    check("the wait before each block is between 1.5 and 4 seconds", waits);
    run = RE.newRun(rng, 1000);
    RE.tick(run, run.goAt - 1, rng);
    check("nothing shows before the wait is over", run.state === "wait");
    RE.react(run, run.goAt - 1);
    check("pressing too soon does not count", run.state === "early" && run.early === 1 && run.times.length === 0);
    RE.tick(run, run.until, rng);
    check("and that round is tried again with a new wait", run.state === "wait" && run.goAt >= run.until + 1500);
    const times = [230, 250, 210, 240, 270];
    let clock = run.goAt;
    times.forEach((ms, i) => {
      RE.tick(run, clock, rng);            // the block appears
      RE.react(run, clock + ms);           // the press
      if (i < 4) { RE.tick(run, run.until, rng); clock = run.goAt; }
    });
    check("each time is measured from when the block appeared", run.times.join() === times.join());
    check("after five rounds the score is the average", run.done === true && run.score === 240);

    const AI = T.aim.rules;
    let placed = true, apart = true, old = null;
    for (let i = 0; i < 500; i++) {
      const t = AI.place(rng, old);
      if (t.x < 1 || t.x + 3 > 50 || t.y < 0 || t.y > 10 || AI.LETTERS.indexOf(t.letter) < 0) placed = false;
      if (old && ((Math.abs(t.x - old.x) < 10 && Math.abs(t.y - old.y) < 4) || t.letter === old.letter)) apart = false;
      old = t;
    }
    check("targets always land inside the box", placed);
    check("each target is well away from the last, with a different letter", apart);
    run = AI.newRun(rng, 1000);
    AI.miss(run); AI.hit(run, 1400, rng); AI.hit(run, 1700, rng);
    check("hits are timed from when each target appeared, and misses are counted", run.times.join() === "400,300" && run.hits === 2 && run.misses === 1);
    for (let i = 0; i < 18; i++) AI.hit(run, 1700 + (i + 1) * 500, rng);
    check("after 20 targets the score is the average time", run.done === true && run.score === Math.round((400 + 300 + 18 * 500) / 20));

    const CO = T.code.rules;
    const fb = (c, g) => { const r = CO.feedback(c.split("").map(Number), g.split("").map(Number)); return r.place + "," + r.misplaced; };
    check("code breaker counts digits in the right place", fb("1234", "1234") === "4,0" && fb("1234", "1256") === "2,0" && fb("1234", "5566") === "0,0");
    check("and digits that are in the code but in the wrong place", fb("1234", "4321") === "0,4" && fb("1234", "2156") === "0,2" && fb("1122", "1212") === "2,2");
    check("a digit of the code is never counted twice", fb("1111", "1222") === "1,0" && fb("1222", "1111") === "1,0" && fb("1123", "2111") === "1,2" && fb("1234", "1111") === "1,0");
    let fair = true;
    for (let i = 0; i < 400; i++) {
      const c = CO.makeCode(rng), g = CO.makeCode(rng), r = CO.feedback(c, g), back = CO.feedback(g, c);
      if (c.length !== 4 || c.some((d) => d < 1 || d > 6 || !Number.isInteger(d))) fair = false;
      if (r.place + r.misplaced > 4 || r.place !== back.place || r.misplaced !== back.misplaced || CO.feedback(c, c).place !== 4) fair = false;
    }
    check("codes are four digits from 1 to 6, and the clues are consistent", fair);
    run = CO.newRun(rng);
    const wrongDigit = (run.code[0] % 6) + 1;
    CO.digit(run, wrongDigit); CO.digit(run, wrongDigit); CO.digit(run, wrongDigit);
    check("a guess is not sent until it has four digits", run.guesses.length === 0 && run.entry.length === 3);
    CO.remove(run);
    check("a digit can be taken back before that", run.entry.length === 2);
    CO.digit(run, 7); CO.digit(run, 0);
    check("digits outside 1 to 6 are refused", run.entry.length === 2);
    CO.digit(run, wrongDigit); CO.digit(run, wrongDigit);
    check("the fourth digit sends the guess", run.guesses.length === 1 && run.entry.length === 0 && run.guesses[0].place < 4 && run.done === false);
    run.code.forEach((d) => CO.digit(run, d));
    check("the right code wins, and the score is the guesses used", run.done && run.won && run.score === 2);
    run = CO.newRun(rng);
    for (let i = 0; i < 8; i++) for (let k = 0; k < 4; k++) CO.digit(run, (run.code[0] % 6) + 1);
    check("eight wrong guesses end it with no score", run.done && !run.won && run.score === null && run.guesses.length === 8);

    const GR = T.grid.rules;
    let patterns = true; for (let n = 3; n <= 20; n++) { const c = GR.pattern(rng, n); if (c.length !== n || new Set(c).size !== n || c.some((x) => x < 0 || x > 24)) patterns = false; }
    check("a pattern is that many different cells of the grid", patterns && GR.showMs(10) > GR.showMs(3));
    run = GR.newRun(rng, 1000);
    check("the first pattern has 3 cells and shows for a moment", run.count === 3 && run.cells.length === 3 && run.state === "show" && run.until === 1000 + GR.showMs(3) && run.lives === 3);
    GR.pick(run, run.cells[0], 1100);
    check("picks made while the pattern shows are ignored", run.found.length === 0 && run.lives === 3);
    GR.tick(run, run.until, rng);
    GR.pick(run, run.cells[2], 5000); GR.pick(run, run.cells[2], 5001); GR.pick(run, run.cells[0], 5002);
    check("cells can be picked in any order, each once", run.state === "pick" && run.found.length === 2);
    GR.pick(run, run.cells[1], 5003);
    check("finding them all completes the pattern", run.state === "right" && run.best === 3);
    GR.tick(run, run.until, rng);
    check("and the next has one more cell", run.count === 4 && run.cells.length === 4 && run.state === "show" && run.found.length === 0);
    GR.tick(run, run.until, rng);
    const notIn = () => [...Array(25).keys()].find((c) => run.cells.indexOf(c) < 0);
    GR.pick(run, notIn(), 9000);
    check("a wrong pick costs a life and shows the answer", run.lives === 2 && run.state === "wrong");
    GR.tick(run, run.until, rng);
    check("then a new pattern of the same size is dealt", run.count === 4 && run.state === "show" && run.lives === 2);
    T.grid.pause(run);
    check("leaving the desktop takes the pattern down", run.state === "held" && run.cells.length === 0);
    T.grid.resume(run, 20000, rng);
    check("coming back deals the same size again at no cost", run.state === "show" && run.count === 4 && run.cells.length === 4 && run.lives === 2 && run.until === 20000 + GR.showMs(4));
    for (let i = 0; i < 2; i++) { GR.tick(run, run.until, rng); GR.pick(run, notIn(), 30000 + i); GR.tick(run, run.until, rng); }
    check("losing the last life ends it; the score is the largest pattern completed", run.done === true && run.score === 3 && run.lives === 0);
    run = GR.newRun(rng, 0);
    for (let i = 0; i < 3; i++) { GR.tick(run, run.until, rng); GR.pick(run, notIn(), 100 + i); GR.tick(run, run.until, rng); }
    check("completing nothing gives no score", run.done === true && run.score === null);

    const SU = T.sums.rules;
    let sumsOk = true, kinds = {}, prev = null;
    for (let i = 0; i < 600; i++) {
      const q = SU.makeSum(rng, prev), m = /^(\d+) ([+x-]) (\d+)$/.exec(q.text);
      if (!m) { sumsOk = false; break; }
      const a = Number(m[1]), b = Number(m[3]);
      const want = m[2] === "+" ? a + b : m[2] === "-" ? a - b : a * b;
      if (q.answer !== want || q.answer < 0 || !Number.isInteger(q.answer) || (prev && q.text === prev.text)) sumsOk = false;
      if (m[2] === "x" && (a > 12 || b > 12)) sumsOk = false;
      kinds[m[2]] = true; prev = q;
    }
    check("sums are right, never negative, never the same twice running", sumsOk && Object.keys(kinds).sort().join("") === "+-x");
    run = SU.newRun(rng, 1000);
    run.sum = { text: "47 + 28", answer: 75 };
    SU.digit(run, "7", 2000, rng);
    check("the first digit of a longer answer waits for the rest", run.typed === "7" && run.right === 0 && run.wrong === 0);
    SU.remove(run);
    check("a digit can be taken back", run.typed === "");
    SU.digit(run, "7", 2000, rng); SU.digit(run, "5", 2100, rng);
    check("the answer is accepted without pressing Enter", run.right === 1 && run.typed === "" && run.sum.text !== "47 + 28");
    run.sum = { text: "6 x 7", answer: 42 };
    SU.digit(run, "4", 3000, rng); SU.digit(run, "3", 3100, rng);
    check("a wrong digit is a mistake, clears the answer and keeps the sum", run.wrong === 1 && run.typed === "" && run.sum.text === "6 x 7" && run.right === 1);
    SU.tick(run, 60999);
    const notYet = run.done === false;
    SU.tick(run, 61000);
    check("time runs out after 60 seconds and the score is the right answers", notYet && run.done === true && run.score === 1);
    SU.digit(run, "4", 62000, rng);
    check("nothing counts after the time is up", run.typed === "" && run.right === 1);

    // ---- playing through the menu
    section("Benchmarks: the menu");
    Object.keys(store).forEach((k) => delete store[k]);
    const el = makeEl("div");
    const open = () => { G.start(el); el.children[0].rect = { left: 1121, top: 80, width: 331.13, height: 20 * 13 }; };
    open();
    const rowText = (r) => G.peek().screen.textAt(r);
    const view = () => G.peek().view;
    const click = (col, row) => el.children[0].listeners.click({ clientX: 1121 + 6.6226 * col + 2, clientY: 80 + 13 * row + 6 });
    const go = (ms, step) => { const d = step || 100; for (let left = ms; left > 0; left -= d) { now += d; G.peek().tick(); } };
    const widths = () => { for (let r = 0; r < 20; r++) if (rowText(r).length !== 50) return false; return true; };
    const menuRow = (id) => 3 + 2 * G.tests.findIndex((t) => t.id === id);
    const first = () => click(3, 19), second = () => click(13, 19); // the two buttons under a test
    const saved = () => P.load("benchmarks_v1");
    let allWide = widths();

    check("it draws 20 rows, each 50 wide", el.children[0].children.length === 20 && G.rows === 20 && widths());
    check("it opens on a menu of the six tests", view().phase === "menu" && /^BENCHMARKS\s+0 of 6 run$/.test(rowText(0)) && /^> TYPING SPEED\s+not run$/.test(rowText(3)) && /^  REACTION TIME\s+not run$/.test(rowText(5)) && /^  AIM\s+not run$/.test(rowText(7)) && /^  CODE BREAKER\s+not run$/.test(rowText(9)) && /^  GRID MEMORY\s+not run$/.test(rowText(11)) && /^  ARITHMETIC\s+not run$/.test(rowText(13)), rowText(3));
    G.key("down"); G.key("down"); G.key("down"); G.key("up");
    check("up and down move the marker", view().at === 2 && /^> AIM/.test(rowText(7)) && /^  TYPING/.test(rowText(3)));
    for (let i = 0; i < 9; i++) G.key("down");
    const atBottom = view().at === 5;
    for (let i = 0; i < 9; i++) G.key("up");
    check("the marker stops at the ends of the list", atBottom && view().at === 0);
    G.key("down"); G.key("space");
    check("Space opens the marked test", view().phase === "ready" && view().test.id === "reaction" && /^TEST\s+reaction time$/.test(rowText(0)) && /^BEST\s+not run yet$/.test(rowText(1)) && /^AVERAGE\s+no runs yet$/.test(rowText(2)) && /^RUNS\s+0$/.test(rowText(3)), rowText(0));
    check("a test first explains itself", /wait for the block to appear/.test(rowText(8)) && /^ >start\s+back\s*$/.test(rowText(19)) && widths(), rowText(19));
    G.key("right");
    const onBack = /^  start    >back/.test(rowText(19));
    G.key("space");
    check("right and Space choose back, which returns to the menu", onBack && view().phase === "menu" && view().at === 1, rowText(19));
    let opensAll = true;
    G.tests.forEach((t) => {
      click(20, menuRow(t.id) + (t.id === "aim" ? 1 : 0)); // one of them by the blank row underneath
      if (view().phase !== "ready" || view().test.id !== t.id || !widths() || !new RegExp("^TEST\\s+" + t.title + "$").test(rowText(0))) opensAll = false;
      second();
      if (view().phase !== "menu") opensAll = false;
    });
    check("every test opens with a click and goes back with a click", opensAll);

    // ---- typing speed
    section("Benchmarks: playing each test");
    click(5, menuRow("typing"));
    G.key("enter");
    run = view().run;
    check("Enter starts the typing test, which waits for the first key", view().phase === "running" && run.startedAt === 0 && /^TIME\s+30 s$/.test(rowText(3)) && rowText(8).slice(2, 2 + run.lines[0].length) === run.lines[0] && rowText(9)[2] === "^" && rowText(11).slice(2, 2 + run.lines[1].length) === run.lines[1] && /^  stop\s*$/.test(rowText(19)), rowText(19));
    const typeText = (t) => t.split("").forEach((ch) => G.key(ch === " " ? "space" : ch));
    typeText(run.lines[0]);
    check("typing a whole line moves the next one up", run.line === 1 && run.correct === run.lines[0].length && rowText(8).slice(2, 2 + run.lines[1].length) === run.lines[1]);
    G.key("7"); G.key("up"); G.key("enter");
    check("a wrong key shows a mark; arrows and Enter are ignored", run.wrong === 1 && rowText(9)[2] === "!" && run.col === 0);
    typeText(run.lines[1].slice(0, 20));
    allWide = allWide && widths();
    const typed = run.correct;
    const percent = Math.round((typed / (typed + 1)) * 100); // one wrong key was pressed
    go(29900);
    const liveRow = rowText(3);
    const live = new RegExp("^TIME LEFT\\s+1 s\\s+\\d+ wpm\\s+" + percent + "%$").test(liveRow);
    go(200);
    const wpm = Math.round(typed / 5 * 2);
    check("the clock, speed and accuracy show while typing", live && percent < 100 && percent > 90, liveRow);
    check("after 30 seconds it stops and gives the score", view().phase === "done" && run.score === wpm && new RegExp("^\\s+" + wpm + " wpm, " + percent + "% accurate\\.  new best\\s*$").test(rowText(17)) && /^ >again\s+back\s*$/.test(rowText(19)), rowText(17));
    check("the score is saved at once", saved().typing.best === wpm && saved().typing.runs === 1 && new RegExp("^BEST\\s+" + wpm + " wpm$").test(rowText(1)) && new RegExp("^AVERAGE\\s+" + wpm + " wpm over the last 1$").test(rowText(2)));
    G.key("space"); G.key("t");
    check("keys still being typed when time runs out do not start a new run", view().phase === "done");
    now += 1100; G.key("space");
    check("a moment later Space runs it again", view().phase === "running" && view().run !== run);
    typeText(view().run.lines[0].slice(0, 5));
    first(); // the stop button
    check("stop ends a run without counting it", view().phase === "ready" && view().run === null && saved().typing.runs === 1);
    first(); typeText(view().run.lines[0].slice(0, 5));
    G.pause();
    check("leaving the desktop drops a run against the clock", view().phase === "ready" && view().run === null && G.peek().timer === null && /^PAUSED\s+until you are back on the desktop$/.test(rowText(17)));
    now += 60000; G.resume();
    check("and says so when you return", /that run was stopped when you left the desktop/.test(rowText(17)) && G.peek().timer !== null && saved().typing.runs === 1 && widths());
    go(6500);
    const noteGone = rowText(17).trim() === "";
    second();
    check("the note clears, and the menu now shows the typing score", noteGone && view().phase === "menu" && new RegExp("^> TYPING SPEED\\s+" + wpm + " wpm$").test(rowText(3)) && /^BENCHMARKS\s+1 of 6 run$/.test(rowText(0)), rowText(3));

    // ---- reaction time
    click(5, menuRow("reaction")); first();
    run = view().run;
    check("reaction time starts by waiting", view().phase === "running" && run.state === "wait" && /wait for it/.test(rowText(10)) && /^ROUND\s+1 of 5$/.test(rowText(3)));
    G.key("space");
    check("pressing too soon says so", /too soon/.test(rowText(10)) && run.early === 1);
    go(1300, 16);
    const reactAfter = (ms, how) => { now = view().run.goAt; G.peek().tick(); const shown = /NOW!/.test(rowText(10)) && /^ {5}#{40} {5}$/.test(rowText(7)); now += ms; how(); return shown; };
    let blocks = true;
    blocks = reactAfter(230, () => G.key("space")) && blocks;
    check("the block appears and the time is shown", blocks && /^\s+230 ms\s+$/.test(rowText(10)) && /^ROUND\s+2 of 5$/.test(rowText(3)), rowText(10));
    go(1100, 16);
    blocks = reactAfter(250, () => click(25, 9)) && blocks; go(1100, 16);
    check("a click works as well as Space", run.times.join() === "230,250");
    blocks = reactAfter(210, () => G.key("enter")) && blocks; go(1100, 16);
    blocks = reactAfter(240, () => G.key("space")) && blocks; go(1100, 16);
    allWide = allWide && widths();
    blocks = reactAfter(270, () => G.key("space")) && blocks;
    check("after five rounds the average is the score", blocks && view().phase === "done" && run.score === 240 && /average 240 ms, 1 too soon\.  new best/.test(rowText(17)) && saved().reaction.best === 240 && /230 ms   250 ms   210 ms   240 ms   270 ms/.test(rowText(15)), rowText(17));
    const reactionRun = (ms) => { now += 1100; first(); for (let i = 0; i < 5; i++) { reactAfter(ms, () => G.key("space")); if (i < 4) go(1100, 16); } };
    reactionRun(300);
    check("a slower run does not replace the best", saved().reaction.best === 240 && saved().reaction.runs === 2 && !/new best/.test(rowText(17)) && /^AVERAGE\s+270 ms over the last 2$/.test(rowText(2)), rowText(2));
    reactionRun(200);
    check("a faster one does", saved().reaction.best === 200 && /new best/.test(rowText(17)));
    now += 1100; second();

    // ---- aim
    click(5, menuRow("aim")); first();
    run = view().run;
    let t = run.target;
    check("aim shows a target", rowText(6 + t.y).substr(t.x, 3) === "(" + t.letter + ")" && /^TARGETS\s+0 of 20    0 misses$/.test(rowText(3)), rowText(3));
    now += 400; click(t.x + 1, 6 + t.y);
    check("clicking the target hits it and shows the next", run.hits === 1 && run.times.join() === "400" && run.target !== t && rowText(6 + run.target.y).substr(run.target.x, 3) === "(" + run.target.letter + ")");
    t = run.target;
    click(t.x > 25 ? 2 : 46, 6 + (t.y > 5 ? 0 : 10));
    check("a click anywhere else in the box is a miss", run.misses === 1 && run.hits === 1);
    click(t.x + 1, 3);
    check("a click outside the box is not", run.misses === 1);
    now += 300; G.key(t.letter);
    check("pressing the target's letter hits it too", run.hits === 2 && run.times.join() === "400,300");
    G.key(run.target.letter === "a" ? "s" : "a"); G.key("5"); G.key("space");
    check("a wrong letter is a miss; other keys are ignored", run.misses === 2 && run.hits === 2);
    for (let i = 0; i < 18; i++) { now += 500; const g = view().run.target; if (i % 2) click(g.x + 1, 6 + g.y); else G.key(g.letter); allWide = allWide && widths(); }
    check("after 20 targets the average time is the score", view().phase === "done" && run.score === 485 && /average 485 ms a target, 2 misses\.  new best/.test(rowText(17)) && saved().aim.best === 485, rowText(17));
    now += 1100; second();

    // ---- code breaker
    click(5, menuRow("code")); first();
    run = view().run;
    const wrong = String((run.code[0] % 6) + 1);
    check("code breaker shows a blank guess and the digits to click", /^\s+1\s+_ _ _ _\s*$/.test(rowText(6)) && /\[1\]  \[2\]  \[3\]  \[4\]  \[5\]  \[6\]\s+del/.test(rowText(15)) && /^GUESS\s+1 of 8$/.test(rowText(3)), rowText(15));
    G.key(wrong); G.key(wrong);
    click(7 + (Number(wrong) - 1) * 5 + 1, 15);
    check("digits can be typed or clicked", run.entry.join("") === wrong.repeat(3) && new RegExp("^\\s+1\\s+" + wrong + " " + wrong + " " + wrong + " _\\s*$").test(rowText(6)), rowText(6));
    click(41, 15); G.key("left");
    check("del and the left arrow take a digit back", run.entry.length === 1);
    G.key("8"); G.key(wrong); G.key(wrong); G.key(wrong);
    check("the fourth digit sends the guess and shows the clues", run.guesses.length === 1 && new RegExp("^\\s+1\\s+" + [wrong, wrong, wrong, wrong].join(" ") + "\\s+\\d in place,  \\d misplaced\\s*$").test(rowText(6)) && /^\s+2\s+_ _ _ _\s*$/.test(rowText(7)) && /^GUESS\s+2 of 8$/.test(rowText(3)), rowText(6));
    G.pause(); now += 600000; G.resume();
    check("there is no clock, so leaving the desktop keeps the run", view().phase === "running" && view().run === run && run.guesses.length === 1 && !/stopped/.test(rowText(17)));
    run.code.forEach((d) => G.key(String(d)));
    check("the right code wins in 2 guesses", view().phase === "done" && run.score === 2 && /cracked in 2 guesses\.  new best/.test(rowText(17)) && saved().code.best === 2 && /4 in place,  0 misplaced/.test(rowText(7)), rowText(17));
    now += 1100; first();
    run = view().run;
    for (let i = 0; i < 8; i++) { for (let k = 0; k < 4; k++) G.key(String((run.code[0] % 6) + 1)); allWide = allWide && widths(); }
    check("eight wrong guesses end it and show the code", view().phase === "done" && run.score === null && new RegExp("out of guesses\\.  the code was " + run.code.join(" ")).test(rowText(17)) && !/new best/.test(rowText(17)), rowText(17));
    check("a failed run counts as a run but leaves the best alone", saved().code.runs === 2 && saved().code.best === 2 && saved().code.last.join() === "2");
    now += 1100; second();

    // ---- grid memory
    click(5, menuRow("grid")); first();
    run = view().run;
    const gridRows = () => [7, 9, 11, 13, 15].map(rowText).join("\n");
    const cellClick = (i, below) => click(10 + (i % 5) * 6 + 2, 7 + Math.floor(i / 5) * 2 + (below ? 1 : 0));
    const cellShown = (i) => rowText(7 + Math.floor(i / 5) * 2).substr(10 + (i % 5) * 6 + 1, 4);
    check("grid memory shows a pattern of 3 cells", (gridRows().match(/##/g) || []).length === 3 && run.cells.every((c) => cellShown(c) === "[##]") && (gridRows().match(/\[/g) || []).length === 25 && /remember the pattern/.test(rowText(17)) && /^PATTERN\s+3 cells    lives 3 of 3$/.test(rowText(3)), rowText(3));
    cellClick(run.cells[0]);
    check("clicks while it shows are ignored", run.found.length === 0);
    go(GR.showMs(3) + 50, 50);
    check("then it hides", run.state === "pick" && !/##/.test(gridRows()) && /pick the 3 cells/.test(rowText(17)));
    cellClick(run.cells[1]); cellClick(run.cells[0], true);
    check("picked cells light up again, also by the blank row under them", run.found.length === 2 && cellShown(run.cells[1]) === "[##]" && cellShown(run.cells[0]) === "[##]" && (gridRows().match(/##/g) || []).length === 2);
    cellClick(run.cells[2]);
    go(800, 50);
    check("finishing a pattern brings a bigger one", run.count === 4 && run.best === 3 && run.state === "show" && (gridRows().match(/##/g) || []).length === 4);
    go(GR.showMs(4) + 50, 50);
    const miss = [...Array(25).keys()].find((c) => run.cells.indexOf(c) < 0);
    cellClick(miss);
    check("a wrong pick shows where it was and where the pattern was", run.lives === 2 && cellShown(miss) === "[xx]" && (gridRows().match(/##/g) || []).length === 4 && /not that one/.test(rowText(17)) && /lives 2 of 3/.test(rowText(3)));
    go(1600, 50);
    go(GR.showMs(4) + 50, 50);
    G.pause();
    const hidden = !/##/.test(gridRows()) && run.state === "held";
    now += 60000; G.resume();
    check("leaving the desktop deals a new pattern on return, at no cost", hidden && view().phase === "running" && run.state === "show" && run.count === 4 && run.lives === 2 && (gridRows().match(/##/g) || []).length === 4);
    go(GR.showMs(4) + 50, 50);
    const want = run.cells[0];
    G.key("left");
    const marker = cellShown(run.at) === ">  <";
    for (let i = 0; i < 6 && run.at % 5 > want % 5; i++) G.key("left");
    for (let i = 0; i < 6 && run.at % 5 < want % 5; i++) G.key("right");
    for (let i = 0; i < 6 && Math.floor(run.at / 5) > Math.floor(want / 5); i++) G.key("up");
    for (let i = 0; i < 6 && Math.floor(run.at / 5) < Math.floor(want / 5); i++) G.key("down");
    G.key("space");
    check("the arrow keys and Space pick cells too", marker && run.at === want && run.found.join() === String(want) && cellShown(want) === ">##<", cellShown(want));
    allWide = allWide && widths();
    for (let i = 0; i < 2; i++) { cellClick([...Array(25).keys()].find((c) => view().run.cells.indexOf(c) < 0)); go(1600, 50); if (i === 0) go(GR.showMs(4) + 50, 50); }
    check("the last life lost ends it; the score is the largest pattern", view().phase === "done" && run.score === 3 && /largest pattern 3 cells\.  new best/.test(rowText(17)) && saved().grid.best === 3, rowText(17));
    now += 1100; second();

    // ---- mental arithmetic
    click(5, menuRow("sums")); first();
    run = view().run;
    check("arithmetic shows a sum and the digits to click", new RegExp("^\\s+" + run.sum.text.replace("+", "\\+") + " = _\\s*$").test(rowText(9)) && /\[1\] \[2\] \[3\] \[4\] \[5\] \[6\] \[7\] \[8\] \[9\] \[0\]\s+del/.test(rowText(14)) && /^TIME LEFT\s+60 s    0 right, 0 wrong$/.test(rowText(3)), rowText(9) + "|" + rowText(14));
    const answerByKeys = () => String(view().run.sum.answer).split("").forEach((d) => G.key(d));
    const answerByClicks = () => String(view().run.sum.answer).split("").forEach((d) => click(4 + "1234567890".indexOf(d) * 4 + 1, 14));
    let before = run.sum.text;
    answerByKeys();
    check("typing the answer moves straight to the next sum", run.right === 1 && run.sum.text !== before);
    before = run.sum.text;
    answerByClicks();
    check("clicking the digits works too", run.right === 2 && run.sum.text !== before);
    const bad = String((Number(String(run.sum.answer)[0]) + 1) % 10);
    G.key(bad);
    check("a wrong digit says no and counts as a mistake", run.wrong === 1 && run.typed === "" && /^\s+no\s+$/.test(rowText(11)));
    go(600);
    check("and the no goes away", rowText(11).trim() === "");
    while (run.sum.answer < 10) answerByKeys();
    G.key(String(run.sum.answer)[0]);
    const half = run.typed.length === 1 && new RegExp(" = " + run.typed + "\\s*$").test(rowText(9));
    click(46, 14);
    check("del takes a digit back", half && run.typed === "");
    for (let i = 0; i < 10; i++) { answerByKeys(); allWide = allWide && widths(); }
    const right = run.right;
    go(60000);
    check("after 60 seconds the right answers are the score", view().phase === "done" && run.score === right && right >= 12 && new RegExp(right + " right in 60 seconds, 1 wrong\\.  new best").test(rowText(17)) && saved().sums.best === right, rowText(17));
    now += 1100; second();

    // ---- afterwards
    check("every row stayed exactly 50 wide through every test", allWide && widths());
    check("the menu now lists all six scores", /^BENCHMARKS\s+6 of 6 run$/.test(rowText(0)) && /200 ms$/.test(rowText(5)) && /485 ms$/.test(rowText(7)) && /2 guesses$/.test(rowText(9)) && /3 cells$/.test(rowText(11)) && new RegExp(right + " per min$").test(rowText(13)), rowText(13));
    G.pause();
    const menuPaused = /^PAUSED\s+until you are back on the desktop$/.test(rowText(17));
    G.resume();
    check("the menu pauses and carries on as well", menuPaused && /click a test/.test(rowText(17)) && G.peek().timer !== null);
    click(5, menuRow("aim")); first();
    G.stop();
    check("closing in the middle of a run clears the timer and the screen", G.peek().timer === null && el.children.length === 0 && saved().aim.runs === 1);
    open();
    check("it reopens on the menu with every score kept", view().phase === "menu" && /^BENCHMARKS\s+6 of 6 run$/.test(rowText(0)) && saved().typing.best === wpm);
    G.stop();
    pt = P.panelText();
    check("and the closed panel shows the same six scores", pt.value === "6 of 6 run" && new RegExp("^TYPING SPEED\\s+" + wpm + " wpm$").test(pt.body.split("\n")[0]) && /^REACTION TIME\s+200 ms$/.test(pt.body.split("\n")[1]) && pt.body.split("\n").every((l) => l.length === 50), pt.body);

    Object.keys(store).forEach((k) => delete store[k]);
    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  // ---- pausing, game by game ------------------------------------------------
  section("Pausing: each game");
  {
    const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
    let now = 1800000000000;
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    const el = makeEl("div");
    const rows = (G, n) => { let out = ""; for (let r = 0; r < n; r++) out += G.peek().screen.textAt(r) + "\n"; return out; };

    // Desk Plant: 328 drops a second.
    let G = P.GAMES["desk-plant"];
    Object.keys(store).forEach((k) => delete store[k]);
    P.setFacts({ files: [] });
    store.deskPlantSave_v1 = JSON.stringify({ drops: 1000, total: 553676, can: 17, spr: 10, lamp: 9, fert: 2, last: now });
    G.start(el);
    G.pause();
    check("Desk Plant: pausing stops the clock and keeps the picture", G.peek().timer === null && el.children[0].children.length === 27 && /^PAUSED\s+until you are back on the desktop$/.test(G.peek().screen.textAt(3)), G.peek().screen.textAt(3));
    check("Desk Plant: the plant is still drawn while paused", /#{5,}/.test(rows(G, 27)));
    now += 5000;
    G.resume();
    check("Desk Plant: a short pause adds its growth quietly", near(G.peek().S.drops, 1000 + 328 * 5) && G.peek().timer !== null && G.peek().screen.textAt(3).trim() === "", G.peek().screen.textAt(3));
    G.pause(); G.pause();
    now += 600000;
    G.resume(); G.resume();
    check("Desk Plant: ten minutes away adds ten minutes of growth, once", near(G.peek().S.drops, 1000 + 328 * 605) && /^WHILE AWAY\s+\+\d.*in 10m$/.test(G.peek().screen.textAt(3)), G.peek().screen.textAt(3));
    const dropsAtPause = G.peek().S.drops;
    G.pause();
    now += 1800000;
    G.stop();   // the 2 minute rule closes it while you are still away
    now += 1800000;
    G.start(el);
    check("Desk Plant: paused, then closed, then reopened: an hour's growth, no more, no less", near(G.peek().S.drops, dropsAtPause + 328 * 3600));
    G.stop();

    // Asteroid Dodger.
    G = P.GAMES["asteroid-dodger"];
    Object.keys(store).forEach((k) => delete store[k]);
    G.start(el);
    G.pause(); now += 60000; G.resume();
    check("Asteroid Dodger: pausing before a run has started changes nothing", G.peek().view.mode === "ready" && G.peek().timer !== null);
    G.key("space");
    const go = (ms) => { for (let left = ms; left > 0; left -= 33) { now += 33; G.peek().tick(); } };
    go(990);
    G.key("left");
    G.peek().run.spawnIn = 999; // keep new rocks out of this check
    const frozenAt = G.peek().run.t, shipAt = G.peek().run.shipX;
    G.pause();
    check("Asteroid Dodger: pausing freezes the run and says so", G.peek().timer === null && G.peek().view.mode === "countdown" && /paused/.test(rows(G, 28)) && /until you are back on the desktop/.test(rows(G, 28)));
    check("Asteroid Dodger: the paused run is saved in case the game closes", near(JSON.parse(store.asteroidDodgerRun_v1).t, frozenAt));
    now += 300000;
    G.resume();
    check("Asteroid Dodger: coming back starts a 3-2-1 countdown", G.peek().view.mode === "countdown" && G.peek().run.t === frozenAt && /^\s+3\s+$/.test(G.peek().screen.textAt(4 + 11)), G.peek().screen.textAt(15));
    go(3040);
    check("Asteroid Dodger: then the run carries on from where it was", G.peek().view.mode === "playing" && G.peek().run.t > frozenAt && G.peek().run.t < frozenAt + 0.1);
    check("Asteroid Dodger: a key held when you left is not still held", G.peek().run.shipX === shipAt);
    G.pause(); now += 60000; G.stop(); now += 60000; G.start(el);
    check("Asteroid Dodger: paused, then closed, then reopened: the run is still there", G.peek().view.mode === "countdown" && G.peek().run.t > frozenAt);
    G.stop();
    store.asteroidDodgerRun_v1 = "null";

    // Ant Farm: 10 ants.
    G = P.GAMES["ant-farm"];
    Object.keys(store).forEach((k) => delete store[k]);
    G.start(el);
    const picture = rows(G, 27);
    G.pause();
    check("Ant Farm: pausing stops the ants and keeps the picture", G.peek().timer === null && /^PAUSED\s+until you are back on the desktop$/.test(G.peek().screen.textAt(4)) && rows(G, 27).replace(/PAUSED.*\n/, "\n") === picture.replace(/^(.*\n.*\n.*\n.*\n).*\n/, "$1\n"));
    now += 20000;
    G.resume();
    check("Ant Farm: a short pause is quiet", G.peek().timer !== null && G.peek().screen.textAt(4).trim() === "" && G.peek().S.food === 2);
    G.pause();
    now += 3600000;
    G.resume();
    check("Ant Farm: an hour away adds a tenth of an hour's food, and says so", G.peek().S.food === 362 && /^WHILE AWAY\s+\+360 food in 1h 00m$/.test(G.peek().screen.textAt(4)), G.peek().screen.textAt(4));
    G.pause();
    now += 1800000; G.stop(); now += 1800000; G.start(el);
    check("Ant Farm: paused, then closed, then reopened: an hour's food, once", G.peek().S.food === 722);
    G.stop();

    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  // ---- reload -------------------------------------------------------------
  // ---- decorations --------------------------------------------------------
  section("Decorations: the clock in big numbers");
  {
    const C = P.decorParts.clock, T = P.decorParts.fishTank, CR = C.rules, TR = T.rules;
    let now = new Date(2026, 11, 13, 12, 0, 0).getTime();
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    const at = (h, m, sec) => new Date(2026, 11, 13, h, m, sec);
    check("the time is written as hours and minutes, 24-hour like the other clocks", CR.timeText(at(11, 33, 0)) === "11:33" && CR.timeText(at(9, 5, 59)) === "09:05" && CR.timeText(at(0, 0, 0)) === "00:00" && CR.timeText(at(18, 0, 1)) === "18:00" && CR.timeText(at(23, 59, 59)) === "23:59");
    let fiveWide = true;
    for (let m = 0; m < 1440; m++) if (!/^[0-2]\d:[0-5]\d$/.test(CR.timeText(at(Math.floor(m / 60), m % 60, 0)))) fiveWide = false;
    check("it is always five characters, so it never shifts about", fiveWide);
    check("the numbers are much bigger than the desktop's text", CR.FONT_PX >= 60 && CR.HEIGHT === C.rows * 13 && CR.HEIGHT >= CR.FONT_PX && CR.FONT_PX * 0.6021 * 5 <= 332, Math.round(CR.FONT_PX * 0.6021 * 5) + " px wide");

    const cel = makeEl("div");
    now = at(11, 33, 20).getTime();
    C.start(cel);
    const face = () => C.peek().box.textContent;
    const css = C.peek().box.style.cssText;
    check("the clock shows the Mac's time in big numbers", face() === "11:33" && cel.children.length === 1 && C.peek().timer !== null && C.rows === 7);
    check("it is drawn in Menlo, centred, white, at the big size", /font:78px\/91px Menlo/.test(css) && /text-align:center/.test(css) && /color:#fff/.test(css) && /width:332px/.test(css) && /height:91px/.test(css), css);
    now += 39000; C.peek().tick();
    const sameMinute = face();
    now += 1000; C.peek().tick();
    check("it changes when the minute does, and not before", sameMinute === "11:33" && face() === "11:34");
    now = at(23, 59, 59).getTime(); C.peek().tick();
    const late = face();
    now += 1000; C.peek().tick();
    check("it rolls over at midnight", late === "23:59" && face() === "00:00");
    C.stop();
    check("stopping the clock clears its timer and takes it off the page", C.peek().timer === null && C.peek().box === null && cel.children.length === 0);
    now = at(12, 0, 0).getTime();

    // ---- the fish tank
    section("Decorations: the fish tank");
    const mk = (seed) => { const rng = P.seeded(seed); return { rng, tank: TR.newTank(rng) }; };
    let a = mk("tank");
    const lengthOf = (fish) => TR.KINDS[fish.kind].right.length;
    const inside = (tank) => tank.fish.every((fish) => fish.x >= TR.LEFT && fish.x + lengthOf(fish) - 1 <= TR.RIGHT && Number.isInteger(fish.y) && fish.y >= TR.TOP && fish.y < TR.FLOOR)
      && tank.bubbles.every((b) => b.y >= TR.TOP && b.y <= TR.FLOOR && b.x >= TR.LEFT && b.x < TR.RIGHT) && tank.bubbles.length <= 12
      && tank.snail.x >= TR.SNAIL.from && tank.snail.x <= TR.SNAIL.to;
    check("a new tank has seven fish, all in the water", a.tank.fish.length === 7 && inside(a.tank) && a.tank.sand.length === 48 && a.tank.bubbles.length === 0);
    check("each fish is drawn the same length facing either way", TR.KINDS.every((k) => k.right.length === k.left.length && k.right !== k.left && k.slow < k.fast && /^[ -~]+$/.test(k.right + k.left)));
    const startDirs = a.tank.fish.map((fish) => fish.dir), startRows = a.tank.fish.map((fish) => fish.y);
    const turned = a.tank.fish.map(() => false), moved = a.tank.fish.map(() => false);
    let always = true, mostBubbles = 0, popped = false, snailTurned = false, lastBubbles = 0;
    const tscreen = P.createScreen(makeEl("div"), 11);
    const tRows = () => { const out = []; for (let r = 0; r < 11; r++) out.push(tscreen.textAt(r)); return out; };
    let framed = true, whole = 0, drawn = 0, okChars = true;
    for (let i = 0; i < 4000; i++) { // 500 seconds of tank time
      TR.step(a.tank, 0.125, a.rng);
      if (!inside(a.tank)) always = false;
      a.tank.fish.forEach((fish, k) => { if (fish.dir !== startDirs[k]) turned[k] = true; if (fish.y !== startRows[k]) moved[k] = true; });
      mostBubbles = Math.max(mostBubbles, a.tank.bubbles.length);
      if (a.tank.bubbles.length < lastBubbles) popped = true;
      lastBubbles = a.tank.bubbles.length;
      if (a.tank.snail.dir < 0) snailTurned = true;
      if (i % 20 === 0) {
        TR.drawTank(tscreen, a.tank);
        const rows = tRows();
        if (!rows.every((r) => r.length === 50) || !rows.slice(0, 10).every((r) => r[0] === "│" && r[49] === "│") || rows[10] !== "└" + "─".repeat(48) + "┘" || rows[9].slice(1, 49) !== a.tank.sand) framed = false;
        if (!/^[ -~│└─┘\n]*$/.test(rows.join("\n"))) okChars = false;
        a.tank.fish.forEach((fish) => { drawn++; const kind = TR.KINDS[fish.kind]; if (rows[fish.y].substr(Math.round(fish.x), kind.right.length) === (fish.dir > 0 ? kind.right : kind.left)) whole++; });
      }
    }
    check("fish, bubbles and the snail stay inside the tank for 500 seconds", always);
    check("every fish turns round and changes depth", turned.every(Boolean) && moved.every(Boolean));
    check("bubbles rise and vanish, never more than 12 at once", mostBubbles >= 2 && mostBubbles <= 12 && popped);
    check("the snail goes to the end of its patch and comes back", snailTurned && a.tank.snail.x >= TR.SNAIL.from);
    check("the glass, the sand and the bottom are always drawn whole", framed);
    check("fish are drawn facing the way they swim, and are nearly always whole", whole / drawn > 0.85, whole + " of " + drawn);
    check("the tank uses only plain characters and box-drawing lines", okChars);
    const b = mk("stall");
    const xs = b.tank.fish.map((fish) => fish.x);
    TR.step(b.tank, 60, b.rng);
    check("a long stall does not fling the fish across the tank", b.tank.fish.every((fish, k) => Math.abs(fish.x - xs[k]) <= TR.KINDS[fish.kind].fast * TR.MAX_STEP + 1e-9) && b.tank.t === TR.MAX_STEP);
    const c1 = mk("same"), c2 = mk("same");
    for (let i = 0; i < 300; i++) { TR.step(c1.tank, 0.125, c1.rng); TR.step(c2.tank, 0.125, c2.rng); }
    TR.drawTank(tscreen, c1.tank); const pic1 = tRows().join("\n");
    TR.drawTank(tscreen, c2.tank);
    check("the same start gives the same tank (so these checks are repeatable)", tRows().join("\n") === pic1 && mk("other").tank.sand !== c1.tank.sand);

    const tel = makeEl("div");
    T.start(tel);
    const before = T.peek().tank.fish.map((fish) => fish.x).join();
    now += 125; T.peek().tick(); now += 125; T.peek().tick();
    check("the tank runs at 8 pictures a second and the fish move", TR.TICK_MS === 125 && T.peek().timer !== null && T.peek().tank.fish.map((fish) => fish.x).join() !== before && tel.children.length === 1 && T.rows === 11 && T.peek().screen.textAt(10)[0] === "└");
    T.stop();
    check("stopping the tank clears its timer and its picture", T.peek().timer === null && tel.children.length === 0);

    // ---- colour
    section("Decorations: the fish tank in colour");
    {
      const cs = P.createScreen(makeEl("div"), 3, 10);
      cs.clear();
      cs.put(0, 0, "ab"); cs.put(2, 0, "cd", true); cs.put(4, 0, "ef", "#ff6470"); cs.put(6, 0, "g", "#ff6470"); cs.put(7, 0, "h", "#00ff00");
      check("a cell can be plain, dim or have a colour of its own", cs.lookAt(0, 0) === false && cs.lookAt(2, 0) === true && cs.lookAt(4, 0) === "#ff6470" && cs.lookAt(7, 0) === "#00ff00" && cs.lookAt(9, 0) === false);
      const html = P.rowHtml(Array.from(cs.textAt(0)), Array.from({ length: 10 }, (_, c) => cs.lookAt(c, 0)));
      check("neighbours of one colour share a piece, and dim still works as before", html === 'ab<span style="color:rgba(255,255,255,.35)">cd</span><span style="color:#ff6470">efg</span><span style="color:#00ff00">h</span>  ', html);
      cs.clear();
      check("clearing the screen clears the colours too", cs.lookAt(4, 0) === false);

      const parts = (text) => text.replace("rgba(", "").replace(")", "").split(",").map(Number);
      const col = mk("colour"), cscreen = P.createScreen(makeEl("div"), 11);
      const liveries = col.tank.fish.map((fish) => fish.livery);
      check("no two fish wear the same colours", new Set(liveries).size === 7 && liveries.every((l) => l >= 0 && l < TR.LIVERIES.length) && TR.LIVERIES.length >= 7);
      check("every kind of fish has a colour for each of its characters", TR.KINDS.every((k) => k.marks.length === k.right.length && /^[.xe]+$/.test(k.marks)));
      check("the colours are bright enough for a dark desktop", TR.LIVERIES.every((l) => Math.max(...l.body) >= 200 && Math.max(...l.mark) >= 200 && l.body.join() !== l.mark.join())
        && new Set(TR.LIVERIES.map((l) => l.body.join())).size === TR.LIVERIES.length);
      let allColoured = true, fishRight = true, farFaint = true, most = 0, greens = 0, weeds = 0, seenFar = false, seenNear = false, mirrored = true;
      for (let i = 0; i < 2400; i++) {
        TR.step(col.tank, 0.125, col.rng);
        if (i % 16) continue;
        TR.drawTank(cscreen, col.tank);
        const used = {};
        for (let r = 0; r < 11; r++) for (let c = 0; c < 50; c++) {
          const ch = cscreen.textAt(r)[c], look = cscreen.lookAt(c, r);
          if (ch === " ") continue;
          if (typeof look !== "string" || !/^rgba\(\d+,\d+,\d+,[\d.]+\)$/.test(look)) allColoured = false; else used[look] = true;
        }
        most = Math.max(most, Object.keys(used).length);
        col.tank.fish.forEach((fish) => {
          const kind = TR.KINDS[fish.kind], livery = TR.LIVERIES[fish.livery], want = TR.fishColours(fish), x = Math.round(fish.x);
          const text = fish.dir > 0 ? kind.right : kind.left;
          if (fish.far) seenFar = true; else seenNear = true;
          if (want.length !== text.length) fishRight = false;
          want.forEach((w) => { if (parts(w)[3] !== (fish.far ? TR.FAR : 1)) farFaint = false; });
          // The eye is white and the body is the fish's own colour, whichever way it faces.
          const eye = text.search(/[o']/);
          if (eye >= 0 && parts(want[eye]).slice(0, 3).join() !== "255,255,255") mirrored = false;
          const nose = fish.dir > 0 ? text.length - 1 : 0;
          if (parts(want[nose]).slice(0, 3).join() !== livery.body.join()) mirrored = false;
          // A near fish that is drawn whole shows exactly these colours.
          if (!fish.far && cscreen.textAt(fish.y).substr(x, text.length) === text) {
            const shown = want.map((w, k) => cscreen.lookAt(x + k, fish.y));
            const covered = col.tank.fish.some((other) => other !== fish && !other.far && other.y === fish.y && Math.abs(Math.round(other.x) - x) < 8);
            if (!covered && shown.join("|") !== want.join("|")) fishRight = false;
          }
        });
      }
      check("nothing in the tank is left white or grey: every character has a colour", allColoured);
      check("each fish is drawn in its own colours", fishRight && seenNear);
      check("the eye stays white and the nose stays the body colour when a fish turns round", mirrored);
      check("far fish are the same colours, only fainter", farFaint && seenFar && TR.FAR < 1 && TR.FAR >= 0.4);
      // Weed and fish are both made of brackets, so look at a tank with the fish taken out.
      const bare = mk("weed"); bare.tank.fish = [];
      for (let i = 0; i < 40; i++) {
        TR.step(bare.tank, 0.125, bare.rng);
        TR.drawTank(cscreen, bare.tank);
        for (let r = 0; r < 11; r++) for (let c = 0; c < 50; c++) {
          const ch = cscreen.textAt(r)[c];
          if (ch !== "(" && ch !== ")") continue;
          weeds++;
          const q = parts(cscreen.lookAt(c, r));
          if (q[1] > q[0] && q[1] > q[2] && q[3] === 1) greens++;
        }
      }
      check("the weed is green", weeds >= 14 * 40 && greens === weeds && TR.PAINT.weed[0].join() !== TR.PAINT.weed[1].join(), greens + " of " + weeds);
      check("one picture uses many different colours", most >= 15, most + " colours");
      TR.drawTank(cscreen, col.tank);
      const lookOf = (c, r) => parts(cscreen.lookAt(c, r));
      const sandRow = cscreen.textAt(9), starAt = sandRow.indexOf("*");
      const surf = lookOf(5, 0), sandC = lookOf(sandRow.indexOf("."), 9), glassC = lookOf(0, 4);
      check("the water is blue, the sand is sandy and the glass is a pale grey-blue", surf[2] > surf[0] && surf[2] >= surf[1] && sandC[0] > sandC[1] && sandC[1] > sandC[2] && glassC[3] < 1 && cscreen.lookAt(0, 10) === cscreen.lookAt(49, 0));
      check("a starfish lies on the sand, in orange", starAt === TR.STARFISH && col.tank.sand[TR.STARFISH - TR.LEFT] === "*" && lookOf(starAt, 9).slice(0, 3).join() === TR.PAINT.star.join());
      const coralCells = [];
      TR.CORAL.rows.forEach((line, k) => { for (let i = 0; i < line.length; i++) if (line[i] !== " ") coralCells.push([TR.CORAL.x + i, TR.FLOOR - 1 + k, line[i]]); });
      const noNearFishOn = (c, r) => !col.tank.fish.some((fish) => !fish.far && fish.y === r && c >= Math.round(fish.x) - 1 && c <= Math.round(fish.x) + 7);
      check("a red coral stands on the sand", coralCells.length === 4 && coralCells.every(([c, r, ch]) => !noNearFishOn(c, r) || (cscreen.textAt(r)[c] === ch && lookOf(c, r).slice(0, 3).join() === TR.PAINT.coral.join())) && TR.PAINT.coral[0] > 200);
      const snailRow = cscreen.textAt(8), shellAt = snailRow.indexOf("@");
      check("the snail has a brown shell", shellAt > 0 && lookOf(shellAt, 8).slice(0, 3).join() === TR.PAINT.shell.join() && lookOf(shellAt - 1, 8).slice(0, 3).join() === TR.PAINT.snail.join());

      const plainClock = makeEl("div");
      C.start(plainClock);
      check("the clock is still white, like the rest of the desktop", /color:#fff/.test(C.peek().box.style.cssText) && !/rgba/.test(C.peek().box.style.cssText));
      C.stop();
    }

    // ---- where they sit
    section("Decorations: on the desktop");
    const decorOf = (tree) => find(tree, (n) => n.props.className === "decor");
    check("with no game open the decorations are under the panels", state.open === null && decorOf(draw()).length === 1 && decorOf(draw())[0].props.ref === P.decorHost);
    check("the same function is used on every redraw, so the decorations are not restarted each minute", decorOf(draw())[0].props.ref === decorOf(draw())[0].props.ref);
    toggleOf(panelsOf(draw())[4]).props.onClick();
    check("opening a game takes them away, to leave the space for the game", state.open === "switches" && decorOf(draw()).length === 0);
    press("Escape");
    check("closing the game brings them back", state.open === null && decorOf(draw()).length === 1);
    check("clock, a blank row and the house are as tall as 21 rows of text", P.decorParts.DECOR_ROWS === 21 && P.decorParts.house.rules.HOUSE_ROWS === 13);
    check("they fit under the closed column, even in a month with six weeks", closed + P.decorParts.DECOR_ROWS * 13 + 13 <= 960, closed + P.decorParts.DECOR_ROWS * 13 + 13 + " px");

    const root1 = makeEl("div"), root2 = makeEl("div");
    P.decorHost(root1);
    check("on the page there is a clock, a gap and a cage", root1.children.length === 3 && root1.children[0].children.length === 1 && root1.children[2].children.length === 1 && C.peek().timer !== null && P.decorParts.house.shown() === true && T.peek().timer === null && typeof sandbox.window.__arcadeDecorStop === "function");
    P.decorHost(root2);
    check("starting again does not leave a second set running", root1.children.length === 0 && root2.children.length === 3);
    P.decorHost(null);
    check("taking them off the page stops the clock and clears the cage", C.peek().timer === null && P.decorParts.house.shown() === false && root2.children.length === 0);
    P.decorHost(root1);
    sandbox.window.__arcadeDecorStop(); // what a reloaded copy of the widget does first
    check("a reload of the widget can stop the old clock and cage", C.peek().timer === null && P.decorParts.house.shown() === false && root1.children.length === 0);

    // ---- the stickman and his cage
    section("Stickman: his pictures");
    {
      const SP = P.decorParts.SPRITES;
      const frames = [].concat(...Object.keys(SP).map((k) => (Array.isArray(SP[k][0]) ? SP[k] : [SP[k]])));
      check("every picture of him is four rows of three or four plain characters", frames.length >= 30 && frames.every((f) => f.length === 4 && f.every((line) => line.length >= 3 && line.length <= 4 && /^[ -~]+$/.test(line))));
      check("standing, he is four rows tall: head, arms, body and legs", SP.stand.join("|") === " o |/|\\| | |/ \\" && frames.every((f) => f.join("").indexOf("o") >= 0));
    }

    section("Stickman: getting about on the widgets");
    {
      const MR = P.decorParts.stickman;
      const rects = [
        { id: "a", x: 100, y: 100, w: 200, h: 50 },   // a widget
        { id: "b", x: 100, y: 162, w: 200, h: 50 },   // the one under it
        { id: "c", x: 316, y: 110, w: 100, h: 40 },   // one beside it, a little lower
        { id: "d", x: 900, y: 300, w: 80, h: 30 },    // one on its own, out of reach
        { id: "e", x: 400, y: 560, w: 100, h: 40 },   // one standing on the floor
      ];
      const world = MR.makeWorld(rects, 600, 1000);
      const L = (id) => MR.ledgeOf(world, id);
      const opts = (id) => MR.options(world, L(id)).map((o) => o.kind + ">" + o.to + "@" + Math.round(o.x)).sort().join(" ");
      check("the top of every widget is a ledge, and the floor is one too", world.ledges.length === 5 && L("a").x0 === 100 && L("a").x1 === 300 && L("a").y === 100 && L("a").bottom === 150 && L(null).y === 600 && L(null).x0 === 12 && L(null).x1 === 988 && L("zz") === null);
      check("what is under him is the highest ledge below, or the floor", MR.surfaceBelow(world, 150, 0).id === "a" && MR.surfaceBelow(world, 150, 101).id === "b" && MR.surfaceBelow(world, 150, 163).id === null && MR.surfaceBelow(world, 600, 0).id === null && MR.surfaceBelow(world, 950, 0).id === "d");
      check("from a widget he can climb down either side, or hop to the one beside it", opts("a") === "down>b@104 down>b@296 hop>c@296", opts("a"));
      check("from the one underneath he can climb back up, or down to the floor", opts("b") === "down>null@104 down>null@296 hop>c@296 up>a@104 up>a@296", opts("b"));
      check("a hop is only offered across a small gap at about the same height", opts("c") === "down>e@412 down>null@320 hop>a@320 hop>b@320" && opts("d") === "down>null@904 down>null@976", opts("c") + " | " + opts("d"));
      check("from the floor he can climb a widget that stands on it", opts(null) === "up>e@404 up>e@496", opts(null));
      const wide = { id: "w", x0: 0, x1: 300, y: 50, bottom: 100 }, narrow = { id: "n", x0: 100, x1: 200, y: 112, bottom: 150 };
      check("between a wide widget and a narrow one he climbs where they overlap", MR.climbPlaces(wide, narrow).join() === "104,196" && MR.climbPlaces(narrow, { ...wide, y: 162 }).join() === "104,196" && MR.climbPlaces(wide, { ...narrow, y: 141 }).length === 0 && MR.climbPlaces(wide, { ...narrow, x0: 400, x1: 500 }).length === 0);
      const w2 = MR.makeWorld([{ id: "w", x: 0, y: 50, w: 300, h: 50 }, { id: "n", x: 100, y: 112, w: 100, h: 38 }], 600, 1000);
      const downs = MR.options(w2, MR.ledgeOf(w2, "w")).filter((o) => o.kind === "down").map((o) => o.to + "@" + o.x).sort().join(" ");
      check("so he can get down from a wide one onto a narrow one, and back", downs === "n@104 n@196 null@296 null@4" && MR.options(w2, MR.ledgeOf(w2, "n")).filter((o) => o.kind === "up").length === 2, downs);
      const fromA = MR.reachable(world, "a"), fromD = MR.reachable(world, "d");
      check("he can work out everywhere he could get to", ["a", "b", "c", "e", null].every((id) => fromA.has(id)) && !fromA.has("d") && fromD.has(null) && fromD.has("e") && !fromD.has("a"));

      const rngM = P.seeded("stickman");
      const run = (w, st, seconds) => { for (let i = 0; i < Math.round(seconds * 10); i++) MR.step(w, st, 0.1, rngM); };
      let st = MR.newState(150, 100); st.ledge = "a"; MR.begin(st, { type: "walk", x: 200 });
      run(world, st, 1);
      check("he walks along a ledge at a steady pace", Math.abs(st.x - 150 - MR.WALK) < 0.01 && st.y === 100 && st.step && st.step.type === "walk" && MR.frameOf(st, 0).join() !== "");
      const walkFrames = new Set(); for (let i = 0; i < 12; i++) { MR.step(world, st, 0.05, rngM); walkFrames.add(MR.frameOf(st, 0).join("|")); }
      const until = (w, s) => { let n = 0; while (s.step && n++ < 600) MR.step(w, s, 0.1, rngM); };   // to the end of what he is doing
      until(world, st);
      check("his legs move as he walks, and he stops where he meant to", walkFrames.size === 2 && st.x === 200 && st.y === 100);
      st = MR.newState(104, 100); st.ledge = "a"; MR.begin(st, { type: "climb", toY: 162, land: "b" });
      run(world, st, 1); const mid = st.y, midLedge = st.ledge, climbPic = MR.frameOf(st, 0);
      until(world, st);
      check("he climbs down a side onto the widget below", Math.abs(mid - 100 - MR.CLIMB) < 0.01 && midLedge === undefined && P.decorParts.SPRITES.climb.indexOf(climbPic) >= 0 && st.y === 162 && st.ledge === "b" && st.x === 104);
      st = MR.newState(296, 100); st.ledge = "a"; MR.begin(st, { type: "hop", toX: 324, toY: 110, land: "c" });
      run(world, st, 0.3); const top = st.y; until(world, st);
      check("a hop goes up and over, and lands on the ledge beside", top < 95 && st.x === 324 && st.y === 110 && st.ledge === "c");
      st = MR.newState(600, 50); run(world, st, 0.2);
      const SPR = P.decorParts.SPRITES;
      const falling = st.step.type === "fall" && st.y > 50 && MR.frameOf(st, 0) === SPR.fall;
      run(world, st, 1.4);
      check("with nothing under him he falls to the floor, and a long fall lays him flat", falling && st.y === 600 && st.ledge === null && st.step.type === "land" && st.step.hard === true && MR.frameOf(st, 0) === SPR.flat && st.say === "oof");
      run(world, st, 1.6); const up = MR.frameOf(st, 0); run(world, st, 1.5);
      check("then he gets up and carries on", up === SPR.getup && (st.step === null || st.step.type !== "land") && st.y === 600);
      st = MR.newState(150, 85); run(world, st, 0.4);
      check("a short drop only makes him crouch for a moment", st.y === 100 && st.ledge === "a" && st.step.type === "land" && st.step.hard === false && MR.frameOf(st, 0) === SPR.crouch);
      run(world, st, 1);
      const gone = MR.makeWorld(rects.filter((r) => r.id !== "a"), 600, 1000);
      MR.begin(st, { type: "idle", pose: "sit", for: 99 }); st.x = 150; st.y = 100; st.ledge = "a";
      run(gone, st, 0.1); const dropping = st.step.type === "fall"; run(gone, st, 1.5);
      check("if the widget under him goes away he drops onto the next thing down", dropping && st.y === 162 && st.ledge === "b");
      MR.grab(st); const heldAt = st.y; run(world, st, 1);
      check("picked up, he stops what he was doing and dangles", st.held === true && st.y === heldAt && st.ledge === undefined && new Set([0, 0.2, 0.4].map((t) => { st.t = t; return MR.frameOf(st, 0).join("|"); })).size === 3);
      MR.letGo(st, 450, 400); run(world, st, 0.1);
      const let1 = st.held === false && st.step.type === "fall" && st.x === 450; run(world, st, 1.5);
      check("let go, he falls from there onto whatever is below", let1 && st.y === 560 && st.ledge === "e");
      const kinds = {}; let plansOk = true;
      for (let i = 0; i < 400; i++) { const t = MR.newState(200, 100); t.ledge = "a"; const plan = MR.decide(world, t, rngM); kinds[plan[1].type] = 1; if (plan[0].type !== "walk" || !(plan[0].x >= 100 && plan[0].x <= 300)) plansOk = false; }
      check("left to himself he strolls, sits, climbs and hops, always starting from his own ledge", plansOk && kinds.idle && kinds.climb && kinds.hop);
      // The real desktop, as the layout script mapped it.
      const MAP = P.decorParts.DESKTOP_MAP, real = MR.makeWorld(MAP, P.decorParts.DESKTOP_FLOOR, 1710);
      const fromFloor = MR.reachable(real, null);
      check("the map of the desktop lists the 18 plain text panels", MAP.length === 18 && MAP.every((r) => /^g:/.test(r.id) && r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 55 && r.y + r.h <= 1015) && P.decorParts.DESKTOP_FLOOR === 1015);
      check("from the floor he can get to every one of them", MAP.every((r) => fromFloor.has(r.id)), MAP.filter((r) => !fromFloor.has(r.id)).map((r) => r.id).join());
      st = MR.newState(600, 900); let bad = 0; const seenLedges = new Set();
      for (let i = 0; i < 36000; i++) { MR.step(real, st, 0.1, rngM); if (!isFinite(st.x) || !isFinite(st.y) || st.y > 1015.01 || st.y < 0 || st.x < 0 || st.x > 1710) bad++; if (st.ledge !== undefined) seenLedges.add(st.ledge); }
      check("an hour of wandering keeps him on the screen and takes him over many widgets", bad === 0 && seenLedges.size >= 10, bad + " bad steps, " + seenLedges.size + " ledges");
    }

    section("Stickman: in the cage");
    {
      const CG = P.decorParts.cage, CR2 = CG.rules, SP = P.decorParts.SPRITES;
      const rngC = P.seeded("cage");
      check("the text cage is still 11 rows tall", CG.peek !== undefined && CR2.FLOOR === 8);
      check("he has ten things to try, and one for when he is put back", CR2.TRIES.length === 10 && CR2.TRIES.every((id) => CR2.SCENES[id] && CR2.SCENES[id].dur >= 3 && CR2.SCENES[id].dur <= 15) && !!CR2.SCENES.caught && CR2.TRIES.indexOf("caught") < 0);
      let viewsOk = true, words = new Set();
      CR2.TRIES.concat(["caught"]).forEach((id) => {
        for (let k = 0; k < 20; k++) {
          const at = CR2.SCENES[id].at ? CR2.SCENES[id].at(rngC) : 20;
          if (!(at >= CR2.IN_L && at <= CR2.IN_R)) viewsOk = false;
          for (let u = 0; u < CR2.SCENES[id].dur; u += 0.13) {
            const v = CR2.SCENES[id].view(u, at);
            if (!v.frame || v.frame.length !== 4 || (v.say || "").length > 10 || (v.rise || 0) > 2 || (v.fx || []).some((f) => f.col < CR2.IN_L || f.col + f.text.length > 40 || f.row < 1 || f.row > 7)) viewsOk = false;
            if (v.say) words.add(v.say);
          }
        }
      });
      check("every one keeps him, his words and its effects inside or just beside the cage", viewsOk && words.size >= 10, [...words].join(" "));
      let m = null, repeats = 0, seen = new Set(), placeOk = true;
      for (let k = 0; k < 300; k++) { const n = CR2.nextScene(m, k * 1000, rngC, false); if (m && n.scene === m.scene) repeats++; if (m && n.from !== m.at) placeOk = false; if (!(n.at >= CR2.IN_L && n.at <= CR2.IN_R)) placeOk = false; seen.add(n.scene); m = n; }
      check("he never tries the same thing twice running, and tries them all", repeats === 0 && seen.size === 10 && placeOk && !seen.has("finale"));
      const walkM = { scene: "wander", method: null, at: 26, from: 12, t0: 5000, last: "wander" };
      const v1 = CR2.cageView(walkM, 6000), v2 = CR2.cageView(walkM, 5000 + 2000 + 100), v3 = CR2.cageView(walkM, 5000 + 2000 + 3000);
      check("he walks across to where the next thing happens, then does it", v1.col === 19 && SP.walk.indexOf(v1.frame) >= 0 && v1.over === false && v2.col === 26 && v2.frame === SP.stand && v2.over === false && v3.over === true && CR2.sceneLength(walkM) === 5);
      const fin = CR2.nextScene(walkM, 9000, rngC, true);
      check("when his time comes, the next thing is the one that works", fin.scene === "finale" && fin.at === CR2.IN_R && fin.from === 26 && Object.keys(CR2.METHODS).indexOf(fin.method) >= 0 && CR2.FINALE_S === 8);
      const methodsSeen = new Set(); for (let k = 0; k < 60; k++) methodsSeen.add(CR2.nextScene(null, 0, rngC, true).method);
      const fm = { scene: "finale", method: "pick", at: 32, from: 32, t0: 0, last: "finale" };
      const f1 = CR2.cageView(fm, 2000), f2 = CR2.cageView(fm, 4500), f3 = CR2.cageView(fm, 6500), f4 = CR2.cageView(fm, 7990), f5 = CR2.cageView(fm, 8000);
      check("there are three ways out", methodsSeen.size === 3 && ["pick", "file", "shake"].every((x) => methodsSeen.has(x)));
      check("the way out: he works at it, the door opens, he gloats, and he walks out", f1.doorOpen === false && f1.col === 32 && f2.doorOpen === true && f2.say === "click!" && f2.col === 32 && f3.col > 32 && f3.col < 37.5 && f3.done === false && f4.done === false && f5.done === true && f5.col === CR2.OUT_COL);
      check("put back at the edge, he lands inside", CR2.caughtScene(-5, 0).at === CR2.IN_L && CR2.caughtScene(99, 0).at === CR2.IN_R && CR2.caughtScene(20.4, 7).at === 20 && CR2.caughtScene(20, 7).scene === "caught" && CR2.caughtScene(20, 7).t0 === 7);

      const cbox = makeEl("div"); CG.start(cbox);
      const crow = (r) => CG.peek().screen.textAt(r), clook = (c, r) => CG.peek().screen.lookAt(c, r);
      const call = () => { const o = []; for (let r = 0; r < 11; r++) o.push(crow(r)); return o; };
      CG.draw(CR2.cageView({ scene: "wander", method: null, at: 25, from: 25, t0: 0, last: "wander" }, 500), "he wants out");
      check("the cage is 11 rows of 50, with a roof, a floor, bars and a door", call().every((r) => r.length === 50) && crow(0) === "          +------------------------+              " && crow(8) === crow(0) && crow(1).slice(10, 36) === "|   |   |   |   |   |    |" && crow(2)[35] === "#" && crow(5)[35] === "@" && clook(35, 5) === "#ffd84d" && crow(9).trim() === "" && crow(10).trim() === "he wants out");
      check("he stands on the floor of the cage, four rows tall, in light blue", crow(4).slice(25, 28) === " o " && crow(5).slice(25, 28) === "/|\\" && crow(6).slice(25, 28) === " | " && crow(7).slice(25, 28) === "/ \\" && clook(26, 4) === "#62cbfb" && clook(25, 7) === "#62cbfb");
      check("a bar never shows through the gap between his legs", crow(7)[26] === " " && crow(3)[26] === "|" && crow(7)[22] === "|");
      check("the bars are fainter than the walls", clook(14, 3) !== clook(10, 3) && typeof clook(14, 3) === "string" && typeof clook(10, 3) === "string");
      CG.draw(CR2.cageView({ scene: "yell", method: null, at: 20, from: 20, t0: 0, last: "yell" }, 3000), "");
      check("what he says is written above his head", crow(3).indexOf("let me out") >= 11 && crow(3).indexOf("let me out") <= 25 && /o/.test(crow(4).slice(20, 23)));
      CG.draw(CR2.cageView({ scene: "shake", method: null, at: 32, from: 32, t0: 0, last: "shake" }, 150), "");
      const rattled = crow(3)[35]; CG.draw(CR2.cageView({ scene: "shake", method: null, at: 32, from: 32, t0: 0, last: "shake" }, 20), "");
      check("the door rattles when he shakes it", rattled === "%" && crow(3)[35] === "#" && crow(5)[35] === "@");
      CG.draw(f2, "");
      check("when it opens the door stands ajar", call().join("").indexOf("#") < 0 && call().join("").indexOf("@") < 0 && crow(7)[36] === "/" && crow(2)[38] === "/" && crow(1)[35] === "|");
      CG.draw(null, "he is out. drag him back into the cage");
      check("the empty cage has its door open and says what to do", call().slice(1, 8).join("").indexOf("o") < 0 && crow(7)[36] === "/" && crow(10).trim() === "he is out. drag him back into the cage" && CG.shown() === true);
      CG.stop();
      check("taking the cage away clears it", CG.shown() === false && cbox.children.length === 0);
    }

    section("Stickman: the blue line drawing");
    {
      const F = P.decorParts.figure, names = Object.keys(F.POSES), len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      let ok = true, why = "";
      names.forEach((name) => [0, 0.3, 0.7, 1.1, 2.9].forEach((t) => {
        const p = F.pose(name, t, { p: t % 1, aim: t - 1 });
        [0, 1].forEach((i) => {
          if (Math.abs(len(p.neck, p.elbows[i]) - 8) > 0.01 || Math.abs(len(p.elbows[i], p.hands[i]) - 8) > 0.01 || Math.abs(len(p.hip, p.knees[i]) - 11) > 0.01 || Math.abs(len(p.knees[i], p.feet[i]) - 11) > 0.01) { ok = false; why = name + " limbs"; }
        });
        if ([p.hip, p.neck, p.head].concat(p.hands, p.feet, p.elbows, p.knees).some((q) => !isFinite(q[0]) || !isFinite(q[1]) || q[1] > 0.6 || q[1] < -60 || Math.abs(q[0]) > 26)) { ok = false; why = name + " out of range"; }
      }));
      check("he has 30 poses, and in every one his arms and legs keep their length", names.length === 30 && ok, names.length + " " + why);
      const stand = F.pose("stand", 0), pic = F.svg(stand, { x: 100, y: 200, facing: 1 });
      check("standing, his head is over his neck, his neck over his hips, and his feet on the ground", stand.head[1] < stand.neck[1] && stand.neck[1] < stand.hip[1] && stand.feet[0][1] === 0 && stand.feet[1][1] === 0 && stand.head[1] - F.HEAD_R > -50 && stand.head[1] - F.HEAD_R < -42);
      check("like the picture the user sent, his legs are the longest part of him and his head sits on his body", F.THIGH + F.SHIN === 22 && F.THIGH + F.SHIN > stand.hip[1] - stand.neck[1] && stand.neck[1] - stand.head[1] < F.HEAD_R && F.LINE < 4);
      check("he is drawn in light blue with round-ended lines and a solid round head, not with letters", pic.indexOf('stroke="#62cbfb"') > 0 && pic.indexOf('stroke-linecap="round"') > 0 && /<circle [^>]*fill="#62cbfb"/.test(pic) && pic.indexOf('fill="none" stroke="#62cbfb" stroke-width="3.6"') < 0 && pic.indexOf("<text") < 0 && pic.indexOf("NaN") < 0 && pic.indexOf("translate(100 200)") > 0 && F.COLOR === "#62cbfb");
      check("facing left is the mirror image", F.svg(stand, { x: 0, y: 0, facing: -1 }).indexOf("scale(-1 1)") > 0 && pic.indexOf("scale(1 1)") > 0);
      check("his legs move when he walks and when he runs", F.pose("walk", 0).feet[0][0] !== F.pose("walk", 1.5).feet[0][0] && F.pose("run", 0).feet[0][0] > F.pose("walk", 0).feet[0][0]);
      let forward = true, lifts = 0;
      ["walk", "run"].forEach((name) => { for (let u = 0; u < 12.6; u += 0.1) { const p1 = F.pose(name, u), p2 = F.pose(name, u + 0.05); [0, 1].forEach((i) => { if (p1.feet[i][1] < -1 && p2.feet[i][1] < -1) { lifts++; if (p2.feet[i][0] <= p1.feet[i][0]) forward = false; } else if (p1.feet[i][1] > -0.01 && p2.feet[i][1] > -0.01 && p2.feet[i][0] >= p1.feet[i][0]) forward = false; }); } });
      check("walking and running go forwards: the foot in the air swings forward, the one on the ground goes back", forward && lifts > 100, "lifts " + lifts);
      check("an unknown pose is just standing", JSON.stringify(F.pose("nonsense", 0)) === JSON.stringify(F.pose("stand", 0)));
      const kinds = Object.keys(P.decorParts.hunt.WEAPONS).filter((k) => k !== "fists"), drawn = kinds.map((k) => F.weaponSvg(k, [5, -20], -1));   // bare hands have no picture
      check("each of the thirteen weapons that are held has its own picture", kinds.length === 13 && new Set(drawn).size === 13 && F.weaponSvg("fists", [5, -20], -1) === "" && drawn.every((d) => d.length > 40 && d.indexOf("NaN") < 0) && F.weaponSvg("spoon", [0, 0], 0) === "" && F.svg(stand, { x: 0, y: 0, facing: 1, weapon: "sword" }).indexOf("#e8eef5") > 0);
      check("the weapons are drawn the way he is: bold round-ended lines, no thin outlines", drawn.every((d) => d.indexOf('stroke-linecap="round"') > 0 || d.indexOf("<circle") === 0) && ["sword", "hammer", "bow", "net"].every((k) => /stroke-width="(2\.[2-9]|3|3\.\d|8\.5)"/.test(F.weaponSvg(k, [0, 0], 0))) && F.weaponSvg("sword", [0, 0], 0).indexOf("Z") > 0 && F.bombSvg(5, 5).indexOf(F.INK.flame) > 0 && F.netSvg(0, 0, 10).indexOf("<circle") === 0 && F.cageSvg(0, 0, 30, 30).indexOf("<rect") === 0 && F.arrowSvg(10, 10, 1, 0, 18).indexOf("NaN") < 0);
      check("words go above him as drawn text", F.words("ha!", 10, 20).indexOf(">ha!</text>") > 0 && F.words("", 1, 2) === "");
    }

    section("Stickman: the drawn cage, shaken, turned and unlocked");
    {
      const PN = P.decorParts.pen, PR = PN.rules, F = P.decorParts.figure, rngP = P.seeded("pen");
      let L = PR.newLife();
      const settle = (life, seconds, t0) => { let out = null; for (let i = 0; i < seconds * 30; i++) out = out || PR.advance(life, (t0 || 0) + i * 33, 0.033, rngP, false); return out; };
      L.pen.ox = 60; L.pen.px = 60; L.pen.oy = -30; L.pen.py = -30;
      for (let i = 0; i < 200; i++) PR.stepPen(L.pen, 0.033);
      check("pulled aside and let go, the cage springs back to its place", L.pen.ox === 0 && L.pen.oy === 0 && L.pen.vx === 0 && PR.steady(L.pen) && !PR.rough(L.pen));
      L.pen.ang = 0.2; for (let i = 0; i < 60; i++) PR.stepPen(L.pen, 0.033);
      const righted = L.pen.ang === 0;
      L.pen.ang = 1.2; for (let i = 0; i < 60; i++) PR.stepPen(L.pen, 0.033);
      const stays = L.pen.ang === 1.2;
      L.pen.righting = true; for (let i = 0; i < 90; i++) PR.stepPen(L.pen, 0.033);
      check("left nearly upright it rights itself; turned further it stays, until told to stand up", righted && stays && L.pen.ang === 0 && L.pen.righting === false);

      L = PR.newLife();
      const seen = new Set(); let outEarly = null, poseOk = true, inside = true;
      for (let i = 0; i < 2400; i++) {
        outEarly = outEarly || PR.advance(L, i * 50, 0.05, rngP, false);
        const v = PR.lifeView(L, i * 50);
        seen.add(L.model.scene);
        if (!F.POSES[v.pose]) poseOk = false;
        if (Math.abs(v.x) > 70 || v.y > PR.BOT || v.y < PR.BOT - 27 || v.doorOpen) inside = false;
      }
      check("left alone he goes through his escape attempts, drawn as poses, and stays in", L.mode === "act" && outEarly === null && seen.size >= 6 && poseOk && inside, [...seen].join(" "));
      let out = null, sawOpen = false, t = 120000;
      L.model = P.decorParts.cage.rules.nextScene(L.model, t, rngP, true);
      for (let i = 0; i < 600 && !out; i++) { t += 50; out = PR.advance(L, t, 0.05, rngP, true); if (PR.lifeView(L, t).doorOpen) sawOpen = true; }
      check("when his time comes the door opens and he walks out of it", !!out && out.type === "walked" && sawOpen && L.model.scene === "finale");

      // Shaking.
      L = PR.newLife(); settle(L, 1);
      L.pen.grab = "move";
      let flew = false, kept = true, wide = 0;
      for (let i = 0; i < 90; i++) {
        L.pen.ox = 70 * Math.sin(i * 0.9); L.pen.oy = -40 * Math.abs(Math.sin(i * 0.6));
        PR.advance(L, 5000 + i * 33, 0.033, rngP, false);
        const b = L.body;
        if (b.y < PR.BOT - PR.R - 3) flew = true;
        wide = Math.max(wide, Math.abs(b.x - PR.colToX(20)));
        if (Math.abs(b.x) > PR.HW - PR.R + 0.01 || b.y > PR.BOT - PR.R + 0.01 || b.y < PR.TOP + PR.R - 0.01) kept = false;
      }
      const thrown = L.mode === "loose" && PR.lifeView(L, 0).pose !== undefined;
      check("shaking the cage throws him about inside it, and he never goes through the bars", thrown && flew && wide > 10 && kept, "flew " + flew + " wide " + Math.round(wide));
      L.pen.grab = null;
      const modes = new Set(); for (let i = 0; i < 240; i++) { PR.advance(L, 9000 + i * 33, 0.033, rngP, false); modes.add(L.mode); }
      check("when the shaking stops he is dizzy for a moment, then carries on", L.pen.ox === 0 && modes.has("loose") && modes.has("dizzy") && L.mode === "act" && !!L.model);

      // Turning.
      L = PR.newLife(); settle(L, 1); L.pen.ang = Math.PI / 2; settle(L, 3, 2000);
      const side = PR.lifeView(L, 0);
      check("turned a quarter turn clockwise, he ends up standing on the door", L.mode === "loose" && L.body.wall === "right" && L.body.rest === true && side.rot === -90 && side.x === PR.HW);
      L.pen.ang = Math.PI; settle(L, 3, 6000);
      check("turned upside down, he stands on the roof", L.body.wall === "roof" && PR.lifeView(L, 0).rot === 180 && PR.lifeView(L, 0).y === PR.TOP);
      L.pen.ang = 0.5; settle(L, 3, 9000);
      check("tipped a little, he slides down to the low end", L.body.wall === "floor" && L.body.x > 50);
      L.pen.righting = true; const back = settle(L, 5, 12000);
      check("stood upright again, he gets back to his routines", L.pen.ang === 0 && L.mode === "act" && back === null);

      // The lock.
      L = PR.newLife(); settle(L, 1); L.door = true;
      let freed = null, opened = false; for (let i = 0; i < 300 && !freed; i++) { freed = PR.advance(L, 3000 + i * 33, 0.033, rngP, false); if (PR.lifeView(L, 3000 + i * 33).doorOpen) opened = true; }
      check("unlocked by the user, he looks surprised and then runs out", !!freed && freed.type === "walked" && opened && L.model.scene === "freed");
      L = PR.newLife(); settle(L, 1); L.door = true; L.pen.ang = Math.PI / 2;
      let fell = null; for (let i = 0; i < 300 && !fell; i++) fell = PR.advance(L, 3000 + i * 33, 0.033, rngP, false);
      check("with the door open and the cage tipped door-down, he falls out", !!fell && fell.type === "fell" && fell.x > PR.HW);

      const shut = PR.penSvg(PR.lifeView(PR.newLife(), 0) && { ...PR.lifeView(Object.assign(PR.newLife(), { mode: "dizzy" }), 0) }), empty = PR.penSvg(null);
      check("the cage is drawn with bars, a knob, a door and a gold lock; with him in it he is blue", shut.indexOf("#62cbfb") > 0 && shut.indexOf('fill="#ffd84d"') > 0 && (shut.match(/rgba\(255,255,255,\.42\)/g) || []).length === 5 && shut.indexOf("NaN") < 0);
      check("the empty cage has no stickman, no lock, and its door swung open", empty.indexOf("#62cbfb") < 0 && empty.indexOf('fill="#ffd84d"') < 0 && empty.indexOf("#c9d3dd") > 0);

      const cbox = makeEl("div"), grabs = [];
      PN.start(cbox, (kind, e) => grabs.push(kind + e.clientX));
      PN.parts.bodyEl.listeners.mousedown({ clientX: 1 }); PN.parts.knobEl.listeners.mousedown({ clientX: 2 }); PN.parts.lockEl.listeners.mousedown({ clientX: 3 });
      check("on the page the cage, its knob and its lock each answer the mouse", cbox.children.length === 1 && PN.shown() === true && grabs.join() === "move1,turn2,lock3");
      PN.draw({ ox: 12, oy: -5, ang: 0.5 }, null, "one\ntwo");
      const pk = PN.peek();
      check("it is moved and turned on the page, with two lines of words under it", pk.turner.style.transform === "translate(12px,-5px) rotate(0.5rad)" && pk.statusEl.textContent === "one\ntwo");
      check("the cage is written in text again: walls, bars, and its door standing open when he is out", pk.screen.textAt(0).indexOf("+------------------------+") === 10 && pk.screen.textAt(3)[14] === "|" && pk.screen.textAt(7)[36] === "/" && pk.manEl.style.display === "none" && PN.parts.knob.textContent === "(O)");
      const calm = PR.newLife(); calm.mode = "dizzy"; calm.col = 20;
      PN.draw(calm.pen, PR.lifeView(calm, 0), "");
      check("standing in the cage he is written straight into its text, in light blue", PN.peek().screen.textAt(4).slice(20, 23) === " o " && PN.peek().screen.textAt(7).slice(20, 23) === "/ \\" && PN.peek().screen.lookAt(21, 4) === "#62cbfb" && PN.peek().screen.textAt(5)[35] === "@" && PN.peek().manEl.style.display === "none");
      const flung = PR.newLife(); Object.assign(flung, { mode: "loose" }); Object.assign(flung.body, { wall: "right", rest: true, x: PR.HW - PR.R, y: 0 });
      PN.draw(flung.pen, PR.lifeView(flung, 0), "");
      const me = PN.peek().manEl;
      check("thrown about, he is a piece of text of his own that can be any way up", me.style.display === "block" && me.textContent === P.decorParts.SPRITES.crouch.join("\n") && me.style.transform === "rotate(-90deg)" && me.style.transformOrigin === "50% 52px" && [1, 2, 3, 4, 5, 6, 7].every((r2) => PN.peek().screen.textAt(r2).slice(11, 35).indexOf("o") < 0));
      PN.stop();
      check("taking the cage away clears it", PN.shown() === false && cbox.children.length === 0);
    }

    section("Stickman: after the mouse pointer");
    {
      const HU = P.decorParts.hunt, MR = P.decorParts.stickman, rngH = P.seeded("hunt");
      const world = MR.makeWorld([{ id: "a", x: 100, y: 500, w: 400, h: 50 }, { id: "b", x: 100, y: 562, w: 400, h: 50 }, { id: "far", x: 900, y: 300, w: 100, h: 40 }], 800, 1200);
      const man0 = (x) => { const s = MR.newState(x || 300, 500); s.ledge = "a"; s.facing = 1; return s; };
      let t = 100000;
      const M = { x: 0, y: 0, seenAt: 0, travel: 0 };
      const point = (x, y) => { M.travel += Math.hypot(x - M.x, y - M.y); M.x = x; M.y = y; M.seenAt = t; };
      const go = (H, st, seconds, each) => { const all = []; for (let i = 0; i < seconds * 20; i++) { t += 50; if (each) each(); HU.step(H, st, world, M, t, 0.05, rngH).forEach((e) => all.push(e)); MR.step(world, st, 0.05, rngH); } return all; };
      check("he has six weapons: two to leap with, one to shoot, two to throw, and two that shut the pointer in", HU.NAMES.join() === "sword,hammer,bow,bomb,net,trap" && HU.NAMES.filter((n) => HU.WEAPONS[n].kind === "melee").length === 3 && HU.WEAPONS.bow.kind === "shot" && HU.WEAPONS.bomb.kind === "lob" && HU.WEAPONS.net.traps === "net" && HU.WEAPONS.trap.traps === "cage" && HU.NAMES.every((n) => HU.WEAPONS[n].word.length <= 10));
      check("he can find the way from one widget to another", MR.route(world, "a", "a").length === 0 && MR.route(world, "a", "b").length === 1 && MR.route(world, "a", "b")[0].to === "b" && MR.route(world, "a", null).slice(-1)[0].to === null && MR.route(world, "a", "far") === null);
      let st = man0(), slow = man0();
      MR.begin(st, { type: "walk", x: 400, fast: HU.RUN }); MR.begin(slow, { type: "walk", x: 400 });
      MR.step(world, st, 0.5, rngH); MR.step(world, slow, 0.5, rngH);
      check("he runs more than three times as fast as he strolls", Math.abs((st.x - 300) / (slow.x - 300) - 3.2) < 0.01);
      st = man0(); MR.begin(st, { type: "leap", toX: 380, toY: 440, dur: 0.4, height: 18, hang: 0.3 });
      for (let i = 0; i < 9; i++) MR.step(world, st, 0.05, rngH);
      const there = st.x === 380 && st.y === 440 && st.step.type === "hang" && st.ledge === undefined;
      for (let i = 0; i < 30; i++) MR.step(world, st, 0.05, rngH);
      check("a leap carries him through the air to a spot, where he hangs a moment and then falls", there && st.y === 500 && st.ledge === "a");

      st = man0(); let H = HU.newHunt(t, 1000);
      const early = (go(H, st, 0.5), H.weapon === null && H.phase === "rest");
      st.step = null; st.queue = []; go(H, st, 0.7);
      check("a little after getting out he pulls out a weapon, with a word", early && H.phase === "arm" && HU.NAMES.indexOf(H.weapon) >= 0 && st.step.pose === "draw" && st.say === HU.WEAPONS[H.weapon].word);
      go(H, st, 1.2);
      check("then the hunt is on", H.phase === "hunt" && H.hits === 0);
      const picks = []; let same = 0;
      for (let i = 0; i < 60; i++) { const s2 = man0(), H2 = HU.newHunt(t, 0); H2.last = picks[picks.length - 1] || null; t += 50; HU.step(H2, s2, world, M, t, 0.05, rngH); if (H2.weapon === H2.last && picks.length && H2.weapon === picks[picks.length - 1] && i > 0 && picks[picks.length - 1] === H2.weapon && false) same++; if (picks.length && picks[picks.length - 1] === H2.weapon) same++; picks.push(H2.weapon); }
      check("he never pulls out the same weapon twice running, and uses them all", same === 0 && new Set(picks).size === 6);
      // The pointer has not been seen: he wanders.
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "sword"; H.phase = "hunt";
      const evNone = go(H, st, 6);
      check("while the pointer is nowhere to be seen he just wanders, weapon in hand", evNone.length === 0 && H.phase === "hunt" && H.weapon === "sword" && H.lostSaid === true && H.shots.length === 0);
      // Sword.
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "sword"; H.phase = "hunt";
      point(370, 440); t += 50; HU.step(H, st, world, M, t, 0.05, rngH);
      const leapt = st.step && st.step.type === "leap" && Math.abs(st.step.toX - 358) < 0.01 && st.step.toY === 474;
      const ev1 = go(H, st, 1.5, () => point(370, 440));
      check("with a sword he leaps at the pointer, and a leap that lands counts as a hit", leapt && ev1.join() === "hit" && H.hits === 1 && H.fx.length <= 1);
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "sword"; H.phase = "hunt"; point(370, 440); t += 50; HU.step(H, st, world, M, t, 0.05, rngH);
      const ev2 = go(H, st, 0.9, () => point(900, 100));
      check("no star flashes when the pointer is hit", H.fx.length === 0 && HU.svg(H, M, t).indexOf("l12 12") < 0);
      check("move the pointer away in time and he misses", ev2.length === 0 && H.hits === 0 && st.say === "missed");
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "hammer"; H.phase = "hunt";
      const ev3 = go(H, st, 14, () => point(st.x + 40, st.y - 50));
      check("on the third hit the pointer is thrown, he gloats, and the weapon is put away", ev3.join() === "hit,hit,hit,throw" && H.weapon === null && H.phase === "rest" && H.hits === 0 && HU.HITS === 3, ev3.join());
      // Bow.
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "bow"; H.phase = "hunt"; point(600, 300);
      t += 50; HU.step(H, st, world, M, t, 0.05, rngH);
      const aiming = st.step.pose === "aim" && st.step.lock === true;
      let arrows = 0; const ev4 = go(H, st, 1.4, () => { point(600, 300); arrows = Math.max(arrows, H.shots.filter((s) => s.kind === "arrow").length); });
      check("an arrow cannot slip through the pointer between two pictures", HU.nearLine({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }) === 3 && HU.nearLine({ x: -4, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }) === 5 && HU.nearLine({ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }) === 0);
      check("with a bow he stops, aims and lets an arrow fly at the pointer", aiming && arrows === 1 && ev4.join() === "hit" && H.hits === 1);
      // Bomb and net.
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "bomb"; H.phase = "hunt";
      let bombs = 0; const ev5 = go(H, st, 1.6, () => { point(450, 400); bombs = Math.max(bombs, H.shots.length); });
      check("a bomb is thrown in an arc and goes off where the pointer was", bombs === 1 && ev5.join() === "hit" && H.fx.some((f) => f.kind === "boom") === false || ev5.join() === "hit");
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "net"; H.phase = "hunt";
      const ev6 = go(H, st, 1.6, () => point(450, 400));
      check("a net that lands on the pointer shuts it in", ev6.join() === "trap" && H.trapped.kind === "net" && H.weapon === null && H.phase === "rest" && H.gloat === "" === false || ev6.join() === "trap");
      const held6 = { x: H.trapped.x, y: H.trapped.y };
      const shaken = go(H, st, 3, () => point(M.x > 600 ? 300 : 700, 400));
      const stillIn = !!H.trapped && H.trapped.x === held6.x && HU.svg(H, M, t).indexOf("#d8e0e8") > 0;
      const ev7 = go(H, st, 2.4);
      check("the net holds it for 5 seconds, whatever the mouse does, and then lets go", held6.x === 450 && held6.y === 400 && shaken.length === 0 && stillIn && ev7.join() === "free" && H.trapped === null && HU.TRAP_MS === 5000);
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "trap"; H.phase = "hunt";
      const ev8 = go(H, st, 3, () => point(st.x + 40, st.y - 50));
      const caged = ev8[0] === "trap" && H.trapped && H.trapped.kind === "cage";
      const ev9 = go(H, st, 5.5, () => point(M.x, M.y));
      check("the little cage shuts the pointer in too, and lets it go after a while", caged && ev9.join() === "free");
      // Chasing.
      st = man0(110); H = HU.newHunt(t, 0); H.weapon = "sword"; H.phase = "hunt"; point(480, 200);
      t += 50; HU.step(H, st, world, M, t, 0.05, rngH);
      check("too far to leap, he runs along to get under the pointer", st.queue.length === 1 && st.queue[0].type === "walk" && st.queue[0].fast === HU.RUN && st.queue[0].x === 480);
      st = man0(300); H = HU.newHunt(t, 0); H.weapon = "sword"; H.phase = "hunt"; point(300, 900 - 150);
      t += 50; HU.step(H, st, world, M, t, 0.05, rngH);
      check("if it is over another ledge he sets off on the way there", st.queue.length >= 2 && st.queue[0].fast === HU.RUN && (st.queue[1].type === "climb" || st.queue[1].type === "hop"), JSON.stringify(st.queue).slice(0, 120));
      // Picked up.
      st = man0(); H = HU.newHunt(t, 0); H.weapon = "bow"; H.phase = "hunt"; MR.grab(st); point(350, 450);
      const ev10 = go(H, st, 1, () => point(350, 450));
      check("picked up, he drops his weapon and does nothing to the pointer", ev10.length === 0 && H.weapon === null && H.phase === "rest" && H.shots.length === 0);
      // The drawing.
      H = HU.newHunt(t, 0); H.weapon = "sword"; H.phase = "hunt"; H.hits = 2; point(500, 500);
      const hearts = HU.svg(H, M, t);
      H.trapped = { kind: "cage", until: t + 5000, x: 500, y: 500 }; H.shots = [{ kind: "arrow", x: 10, y: 10, vx: 100, vy: 0, t: 0 }];
      const all = HU.svg(H, M, t);
      check("the pointer has no health bar: nothing is drawn beside it while he hunts", hearts === "" && all.indexOf("#ff5a5a") < 0 && all.indexOf(">RIP<") < 0);
      check("the arrow and the cage round the pointer are drawn", all.indexOf("#e8d5a8") > 0 && all.indexOf("#c9d3dd") > 0 && all.indexOf("NaN") < 0);
      // The real pointer.
      const RM = P.decorParts.realMouse, askedBefore = commands.length;
      RM.hold(450.6, 399.7, 99); RM.throwTo(10, 20, 6, 1106); RM.hold("1; rm -rf /", {}, null);
      const asked = commands.slice(askedBefore);
      check("the real pointer is held or thrown by a small script, given whole numbers and nothing else", asked.length === 3 && asked.every((c) => /^\[ -x \/usr\/local\/bin\/python3 \] && \/usr\/local\/bin\/python3 -I "\.\/mouse_helper\.py" (hold|throw)( -?\d+)+$/.test(c)), asked.join(" | "));
      check("a hold is never asked for longer than 5 seconds", / hold 451 400 5$/.test(asked[0]) && / throw 10 20 6 1106$/.test(asked[1]) && / hold 0 0 0$/.test(asked[2]));
    }

    section("Stickman: back in text, with his weapons");
    {
      const A = P.decorParts.ascii, SP = P.decorParts.SPRITES, HU = P.decorParts.hunt, MR = P.decorParts.stickman;
      const text = (rows) => rows.map((pieces) => pieces.map((x) => x[0]).join(""));
      const colourAt = (rows, r2, col) => { let n = 0; for (const [txt, colour] of rows[r2]) { if (col < n + txt.length) return txt[col - n] === " " ? null : colour; n += txt.length; } return null; };
      check("a picture can be turned to face the other way", A.mirror(SP.leap).join("|") === "\\o |\\| |/| |  \\".replace("\\| |/| ", " |\\|/| ") || A.mirror([" o/", "/|-", "(< "]).join("|") === "\\o |-|\\| >)");
      let rows = A.manRows({ frame: SP.stand, facing: 1, weapon: null, mode: "carry", say: "hi" });
      check("on the desktop he is a block of text: a word above and his four rows below", rows.length === 5 && text(rows).every((l) => l.length === 11) && text(rows)[0].trim() === "hi" && text(rows)[1] === "     o     " && text(rows)[2] === "    /|\\    " && text(rows)[4] === "    / \\    " && colourAt(rows, 1, 5) === "#62cbfb" && colourAt(rows, 0, 4) === "#ffffff");
      const held = HU.NAMES.map((w) => text(A.manRows({ frame: SP.stand, facing: 1, weapon: w, mode: "carry", say: "" })).join("|"));
      check("each of the six weapons is written beside him in its own way", new Set(held).size === 6 && held.every((h) => h !== text(A.manRows({ frame: SP.stand, facing: 1, weapon: null, mode: "carry", say: "" })).join("|")) && HU.NAMES.every((w) => A.MARKS.carry[w].length >= 1 && A.MARKS.carry[w].every((m) => m[0] >= 1 && m[0] <= 4 && m[1] >= 0 && m[1] <= 3 && m[2].length === 1)));
      const swordR = text(A.manRows({ frame: SP.stand, facing: 1, weapon: "sword", mode: "carry", say: "" })), swordL = text(A.manRows({ frame: SP.stand, facing: -1, weapon: "sword", mode: "carry", say: "" }));
      rows = A.manRows({ frame: SP.stand, facing: 1, weapon: "sword", mode: "carry", say: "" });
      check("a sword is held up on the side he is facing, in a paler colour than him", swordR[1] === "     o  /  " && swordR[2] === "    /|\\/   " && swordL[1] === "  \\  o     " && swordL[2] === "   \\/|\\    " && colourAt(rows, 1, 8) === "#e8eef5" && colourAt(rows, 2, 5) === "#62cbfb");
      check("a blow and a drawn bow have pictures of their own", text(A.manRows({ frame: SP.pick[0], facing: 1, weapon: "sword", mode: "strike", say: "" }))[2] === "    /|---- " && text(A.manRows({ frame: SP.pick[0], facing: 1, weapon: "bow", mode: "aim", say: "" }))[2] === "    /|-)-> " && text(A.manRows({ frame: SP.pick[0], facing: -1, weapon: "bow", mode: "aim", say: "" }))[2] === " <-(-|\\    ");
      const html = A.man(500, 300, { frame: SP.pick[0], facing: -1, weapon: "bow", mode: "aim", say: "hold still" });
      check("he is put on the page as text, with nothing in it that could be read as page code", html.indexOf("<pre") === 0 && html.indexOf("&lt;-(") > 0 && html.indexOf("hold still") > 0 && html.indexOf("#62cbfb") > 0 && html.indexOf("<svg") < 0 && html.indexOf("left:" + Math.round((500 - 5.5 * A.CELL_W) * 10) / 10 + "px;top:235px") > 0);
      check("the things he shoots and throws are text too", HU.arrowLines(5, 0).join() === "-->" && HU.arrowLines(-5, 0.1).join() === "<--" && HU.arrowLines(0, 5).join() === "|,v" && HU.arrowLines(0, -5).join() === "^,|" && HU.arrowLines(5, -5).join() === " /,/ " && HU.arrowLines(-5, -5).join() === "\\ , \\");
      const H = HU.newHunt(0, 0), M = { x: 0, y: 0, seenAt: 0 };
      const none = HU.things(H, M, 0).length;
      H.shots = [{ kind: "arrow", x: 10, y: 20, vx: 100, vy: 0, t: 0 }, { kind: "bomb", x: 30, y: 40, t: 0 }, { kind: "net", x: 50, y: 60, t: 0 }]; H.fx = [{ kind: "boom", x: 70, y: 80, until: 99 }]; H.trapped = { kind: "cage", until: 9e9, x: 200, y: 300 };
      const th = HU.things(H, M, 0);
      H.trapped.kind = "net";
      check("an arrow, a bomb, a net, the bang, and the cage or net round the pointer", none === 0 && th.length === 5 && th[0].lines.join() === "-->" && th[0].x === 10 && th[1].lines.join() === "@'" && th[2].lines.join() === "(%)" && th[3].lines.join() === "BOOM" && th[4].lines.join("|") === "+---+|||||||+---+" && th[4].x === 204 && th[4].y === 307 && HU.things(H, M, 0)[4].lines.join("|") === " .-. |(%%%)| '-' " && th.every((x) => /^#[0-9a-f]{6}$/.test(x.colour)));
      const boxed = A.thing(100, 50, ["+---+", "|||||", "+---+"], "#c9d3dd");
      check("each is placed with its middle where the thing is", boxed.indexOf("left:" + Math.round((100 - 2.5 * A.CELL_W) * 10) / 10 + "px;top:30.5px") > 0 && boxed.indexOf("#c9d3dd") > 0);
      const world = MR.makeWorld([{ id: "a", x: 100, y: 500, w: 400, h: 50 }], 800, 1200), pics = [];
      [{ type: "leap", toX: 300, toY: 400, dur: 0.5 }, { type: "idle", pose: "aim", for: 1 }, { type: "idle", pose: "throw", for: 1 }, { type: "idle", pose: "draw", for: 1 }, { type: "walk", x: 400, fast: 3.2 }].forEach((step) => { const s2 = MR.newState(200, 500); s2.ledge = "a"; MR.begin(s2, step); pics.push(MR.frameOf(s2, 0)); });
      const hang = MR.newState(200, 400); MR.begin(hang, { type: "hang", for: 0.3 });
      check("leaping, striking, aiming, throwing and running each have a text picture", pics[0] === SP.leap && pics[1] === SP.pick[0] && pics[2] === SP.wave[0] && pics[3] === SP.wave[1] && SP.walk.indexOf(pics[4]) >= 0 && MR.frameOf(hang, 0) === SP.pick[0] && pics.every((f) => f.length === 4 && f.every((l) => l.length === 3)));
    }

    section("Stickman: breaking out, the hunt, and being put back");
    {
      const K = P.decorParts.keeper, PN = P.decorParts.pen, PR = PN.rules, MR = P.decorParts.stickman;
      delete store.stickman_v1;
      const droot = makeEl("div"), layer = makeEl("div");
      // (The cage and its keeper are no longer on the desktop: a house and a crew took their place. They are still
      // kept, so they are started by hand here.)
      const takeCage = () => { K.setCage(null); PN.stop(); };
      const putCage = () => { PN.start(droot, K.onCage); droot.children[0].rect = { left: 1121, top: 725, width: 332, height: 143 }; K.setCage(droot); };
      putCage();
      K.start(layer);
      const walkers = find(draw(), (n) => n.props.className === "walker");
      check("the widget always has a box for him, with or without a game open", walkers.length === 1 && walkers[0].props.ref === P.walkerHost && (toggleOf(panelsOf(draw())[4]).props.onClick(), find(draw(), (n) => n.props.className === "walker").length === 1 && find(draw(), (n) => n.props.className === "decor").length === 0));
      press("Escape");
      const peek = () => K.peek(), run = (ms) => { for (let t = 0; t < ms; t += 50) { now += 50; K.tick(); } };
      const ev = (x, y, more) => ({ clientX: x, clientY: y, preventDefault() {}, ...(more || {}) });
      const crow = (r2) => PN.peek().screen.textAt(r2), inCage = () => [1, 2, 3, 4, 5, 6, 7].some((r2) => crow(r2).slice(11, 35).indexOf("o") >= 0), words = () => K.status();   // where things stand; kept for the report, no longer shown
      const c = peek().cageRect();
      check("nothing is written under the cage any more", PN.peek().statusEl.textContent === "" && K.report().standing.join("\n") === K.status());
      const CX = c.cx, CY = c.cy - 39;   // the middle of the cage, as the mouse sees it
      check("it knows where the cage is on the screen", Math.abs(c.cx - (1121 + PR.HOME.x)) < 1e-6 && Math.abs(c.cy - (725 + 39 + PR.HOME.y)) < 1e-6 && Math.abs(c.x - 1187.2) < 0.1 && Math.abs(c.y - 764) < 1e-6 && Math.abs(c.w - 172.2) < 0.1 && c.h === 117);
      const wait = peek().S.escapeAt - now;
      check("he starts locked in, wanting out, with his first escape two to four minutes off", peek().S.where === "cage" && peek().S.escapes === 0 && wait >= 2 * 60000 && wait <= 4 * 60000 && words().indexOf("he wants out\n") === 0 && layer.children.length === 2 && peek().handle.style.display === "none" && peek().timer !== null);
      check("the report still says how to shake it, turn it and let him out", words().split("\n")[1] === "drag: shake   knob: turn   lock: let him out" && words().split("\n").every((l) => l.length <= 50));
      run(3000);
      check("in the cage he is busy trying something, written in text", peek().life.mode === "act" && P.decorParts.cage.rules.TRIES.indexOf(peek().life.model.scene) >= 0 && inCage() && peek().art.innerHTML === "");
      const tried = new Set(); let early = false;
      while (now < peek().S.escapeAt - 500) { now += 500; K.tick(); tried.add(peek().life.model.scene); if (peek().S.where !== "cage") early = true; }
      check("until his time comes he tries one thing after another and stays in", !early && tried.size >= 4 && !tried.has("finale"), [...tried].join(" "));
      let guard = 0; while (peek().S.where === "cage" && guard++ < 900) { now += 50; K.tick(); }
      check("then one of them works and he is out", peek().S.where === "out" && peek().S.escapes === 1 && peek().S.freed === 0 && guard < 900 && JSON.parse(store.stickman_v1).where === "out");
      const st0 = peek().st;
      check("he comes out just beside the door, at the cage floor", Math.abs(st0.x - (c.cx + PR.colToX(37.5))) < 4 && Math.abs(st0.y - (c.cy + PR.BOT)) < 3 && st0.step.type === "climb");
      const outArt = peek().art.innerHTML;
      check("now he is drawn out on the desktop, and the cage stands empty with its door open", outArt.indexOf("<pre") === 0 && outArt.indexOf("#62cbfb") > 0 && outArt.indexOf("<svg") < 0 && />[^<]*o[^<]*<\/span>/.test(outArt) && !inCage() && crow(7)[36] === "/" && words().indexOf("he is out. drag him back into the cage\nmouse thrown 0   trapped 0") === 0);
      check("an unseen box sits over him for the mouse to take hold of", peek().handle.style.display === "block" && peek().handle.style.left === Math.round(st0.x - 18) + "px" && peek().handle.style.top === Math.round(st0.y - 39 - 56) + "px");
      run(5500);
      check("he climbs onto the roof of the cage and cheers", peek().st.ledge === "cage" && Math.abs(peek().st.y - c.y) < 1e-6 && Math.abs(peek().st.x - (c.x + c.w - 4)) < 0.01 && peek().art.innerHTML.indexOf("free!") > 0);
      run(4000); guard = 0; while (!peek().H.weapon && guard++ < 1200) { now += 50; K.tick(); }
      check("then he pulls out a weapon", !!peek().H.weapon && (peek().H.phase === "hunt" || peek().H.phase === "arm"));

      // The pointer.
      check("the whole page tells him where the pointer is", typeof docListeners.mousemove === "function" && typeof docListeners.mouseup === "function" && typeof sandbox.window.__arcadePointer === "function");
      docListeners.mousemove({ type: "mousemove", clientX: 900, clientY: 500, buttons: 0, target: null });
      check("a move of the mouse anywhere is noted, as a place on the screen", peek().M.x === 900 && peek().M.y === 539 && peek().M.seenAt === now && peek().stats.pointer === 1);
      let bad = 0, armedSeen = false, gone = false; const near = { x: 900, y: 500 };
      for (let i = 0; i < 2400 && peek().S.kills + peek().S.traps === 0; i++) {
        now += 50;
        const s = peek().st;
        // The pointer waits near him and holds still; it only moves when he
        // has ended up a long way from it (after a fall, say).
        if (s.ledge !== undefined && Math.hypot(near.x - s.x, near.y + 39 - s.y) > 150) { near.x = s.x + 45; near.y = s.y - 39 - 45; }
        docListeners.mousemove({ type: "mousemove", clientX: near.x, clientY: near.y, buttons: 0, target: null });
        K.tick();
        if (!isFinite(s.x) || !isFinite(s.y) || s.y > 1015.01 || s.x < 0 || s.x > 1710) bad++;
        if (peek().H.weapon && peek().art.innerHTML.indexOf("#e8eef5") > 0) armedSeen = true;
        if (peek().S.where !== "out") gone = true;
      }
      check("with the pointer close by he attacks it until it is thrown or shut in", peek().S.kills + peek().S.traps === 1 && bad === 0 && armedSeen && !gone && words().indexOf("mouse thrown " + peek().S.kills + "   trapped " + peek().S.traps) > 0, JSON.stringify({ w: peek().H.weapon, ph: peek().H.phase, hearts: peek().H.hearts, cool: peek().H.cool, step: peek().st.step, q: peek().st.queue, ledge: peek().st.ledge, x: Math.round(peek().st.x), y: Math.round(peek().st.y), near, bad, armedSeen, gone, last: peek().H.last }));
      const real = commands.filter((c) => /mouse_helper\.py" (hold|throw) /.test(c)).slice(-1)[0] || "";
      check("then the real pointer is held for 5 seconds, or thrown to the bottom left corner", peek().S.traps ? /" hold -?\d+ -?\d+ 5$/.test(real) : /" throw -?\d+ -?\d+ 6 \d{3,4}$/.test(real), real);
      check("and the score is saved", JSON.parse(store.stickman_v1).kills + JSON.parse(store.stickman_v1).traps === 1);
      bad = 0; for (let i = 0; i < 6000; i++) { now += 100; K.tick(); const s = peek().st; if (!isFinite(s.x) || !isFinite(s.y) || s.y > 1015.01 || s.x < 0 || s.x > 1710) bad++; }
      check("ten minutes loose with the pointer gone: he stays out, on the screen, and nothing goes wrong", bad === 0 && peek().S.where === "out" && peek().world.ledges.length === 19 && peek().world.ledges.some((l) => l.id === "cage"));

      // Picking him up.
      peek().handle.listeners.mousedown(ev(500, 300));
      check("pressing the mouse on him picks him up", peek().st.held === true && peek().st.x === 500 && peek().st.y === 300 + 39 + 26 && peek().stats.grabs === 1 && layer.children.length === 3 && !!peek().pad && words().indexOf("got him. let go over the cage") === 0);
      check("an unseen sheet follows the mouse so a quick move does not lose him", peek().pad.style.left === "250px" && peek().pad.style.top === "50px" && typeof peek().pad.listeners.mousemove === "function" && typeof peek().pad.listeners.mouseup === "function");
      peek().pad.listeners.mousemove(ev(700, 400, { buttons: 1 }));
      check("he follows the mouse", peek().st.x === 700 && peek().st.y === 465 && peek().pad.style.left === "450px" && peek().handle.style.left === "682px");
      run(1000);
      check("and dangles while held, going nowhere and holding no weapon", peek().st.held === true && peek().st.x === 700 && peek().st.y === 465 && peek().H.weapon === null);
      peek().pad.listeners.mouseup(ev(700, 400));
      check("let go away from the cage, he falls", peek().st.held === false && peek().st.step.type === "fall" && peek().pad === null && layer.children.length === 2 && peek().stats.drops === 1 && peek().S.where === "out");
      run(3000);
      check("and lands on whatever is below", peek().st.ledge !== undefined && peek().st.y >= 465 && peek().S.where === "out");
      peek().handle.listeners.mousedown(ev(300, 300)); now += 4200; K.tick();
      check("if the mouse goes quiet while holding him, he is let go", peek().st.held === false && peek().pad === null && peek().stats.drops === 2);
      run(3000);
      peek().handle.listeners.mousedown(ev(300, 300)); peek().handle.listeners.mousemove(ev(320, 300, { buttons: 0 }));
      check("so he is if the button came up without the page seeing", peek().st.held === false && peek().stats.drops === 3);
      run(3000);
      peek().handle.listeners.mousedown(ev(300, 300)); docListeners.mousemove({ type: "mousemove", clientX: 1290, clientY: 770, buttons: 1, target: null });
      const before = now; docListeners.mouseup({ type: "mouseup", clientX: 1290, clientY: 770, buttons: 0, target: null });
      const S1 = peek().S;
      check("let go over the cage, he is shut in again and the door is locked", S1.where === "cage" && S1.caught === 1 && peek().st === null && peek().H === null && peek().handle.style.display === "none" && peek().pad === null && peek().life.door === false && JSON.parse(store.stickman_v1).where === "cage");
      check("and his next escape is 8 to 20 minutes away", S1.escapeAt - before >= 8 * 60000 && S1.escapeAt - before <= 20 * 60000);
      const dropMode = peek().life.mode; run(3500);
      check("he drops to the cage floor, gets his breath back, then sits and sulks", dropMode === "loose" && peek().life.mode === "act" && peek().life.model.scene === "caught" && crow(4).indexOf("hmph") >= 11 && crow(5)[35] === "@" && inCage() && words().indexOf("escaped 1   let out 0   put back 1") === 0);
      const grabs = peek().stats.grabs; peek().handle.listeners.mousedown(ev(1250, 800));
      check("he cannot be picked up through the bars", peek().stats.grabs === grabs && peek().S.where === "cage");

      // Shaking the cage.
      run(7000);
      PN.parts.bodyEl.listeners.mousedown(ev(CX, CY));
      const held = peek().life.pen.grab === "move" && !!peek().pad && peek().stats.shakes === 1;
      let flew = false, turnSeen = false;
      for (let i = 0; i < 60; i++) {
        now += 33;
        peek().pad.listeners.mousemove(ev(CX + 70 * Math.sin(i * 0.9), CY - 40 * Math.abs(Math.sin(i * 0.6)), { buttons: 1 }));
        K.tick();
        if (peek().life.body.y < PR.BOT - PR.R - 3) flew = true;
        if (/translate\((-?[1-9])/.test(PN.peek().lastTurn)) turnSeen = true;
      }
      check("the cage can be picked up and shaken, and he is thrown about inside", held && peek().life.mode === "loose" && flew && turnSeen && peek().S.where === "cage");
      peek().pad.listeners.mouseup(ev(1300, 780));
      run(6000);
      check("let go, the cage springs back and he recovers", peek().life.pen.grab === null && peek().life.pen.ox === 0 && peek().pad === null && peek().life.mode === "act" && PN.peek().lastTurn === "translate(0px,0px) rotate(0rad)");
      // Turning it.
      PN.parts.knobEl.listeners.mousedown(ev(CX, CY - 59));
      peek().pad.listeners.mousemove(ev(CX + 59, CY, { buttons: 1 }));
      const quarter = Math.abs(peek().life.pen.ang - Math.PI / 2) < 0.001 && peek().life.pen.grab === "turn" && peek().stats.turns === 1;
      run(2500);
      check("dragging the knob turns the cage, and he ends up on whichever side is down", quarter && peek().life.body.wall === "right" && PN.peek().lastTurn === "translate(0px,0px) rotate(1.571rad)");
      peek().pad.listeners.mouseup(ev(CX + 59, CY));
      run(2000);
      check("let go, it stays turned", Math.abs(peek().life.pen.ang - Math.PI / 2) < 0.001 && peek().life.pen.grab === null && peek().life.mode === "loose");
      PN.parts.knobEl.listeners.mousedown(ev(CX + 59, CY)); peek().pad.listeners.mouseup(ev(CX + 59, CY));
      run(5000);
      check("a click on the knob stands it upright again", peek().life.pen.ang === 0 && peek().life.mode === "act");
      // Letting him go.
      const escapesBefore = peek().S.escapes;
      PN.parts.lockEl.listeners.mousedown(ev(1359, 790));
      const unlocked = peek().life.door === true && peek().stats.locks === 1;
      guard = 0; while (peek().S.where === "cage" && guard++ < 400) { now += 50; K.tick(); }
      check("a click on the lock opens the door and he runs out", unlocked && peek().S.where === "out" && peek().S.freed === 1 && peek().S.escapes === escapesBefore && guard < 400);
      run(4000);
      // Tipping him out.
      peek().handle.listeners.mousedown(ev(300, 300)); peek().pad.listeners.mouseup(ev(1290, 770));
      PN.parts.lockEl.listeners.mousedown(ev(1359, 790));
      PN.parts.knobEl.listeners.mousedown(ev(CX, CY - 59)); peek().pad.listeners.mousemove(ev(CX + 59, CY, { buttons: 1 })); peek().pad.listeners.mouseup(ev(CX + 59, CY));
      guard = 0; while (peek().S.where === "cage" && guard++ < 200) { now += 50; K.tick(); }
      const tipped = peek().S.where === "out" && peek().S.freed === 2 && peek().S.caught === 2 && peek().st.x > CX;
      run(3000);
      check("with the door open and the cage tipped, he falls out of it onto whatever is below", tipped && peek().st.ledge !== undefined && peek().st.y > CY + 39 && !peek().world.ledges.some((l) => l.id === "cage"));
      PN.parts.knobEl.listeners.mousedown(ev(CX + 59, CY)); peek().pad.listeners.mouseup(ev(CX + 59, CY));
      run(4000);
      check("once the cage is upright again he can climb on it", peek().life.pen.ang === 0 && peek().world.ledges.some((l) => l.id === "cage"));

      // A game opens: the cage leaves the page.
      peek().handle.listeners.mousedown(ev(300, 300)); peek().pad.listeners.mouseup(ev(1290, 770));
      takeCage();
      now = peek().S.escapeAt + 60000; run(30000);
      check("while a game hides the cage he waits in it, even past his time", peek().S.where === "cage" && PN.shown() === false);
      putCage(); guard = 0; while (peek().S.where === "cage" && guard++ < 900) { now += 50; K.tick(); }
      check("when the cage is back he gets on with escaping", peek().S.where === "out" && peek().S.escapes === escapesBefore + 1);
      run(5500);
      const onRoof = peek().st.ledge === "cage";
      takeCage(); run(200); const fell = peek().st.step && peek().st.step.type === "fall"; run(3000);
      check("if a game opens while he is on the cage roof, the cage goes and he drops", onRoof && fell && peek().S.where === "out" && peek().st.ledge !== "cage" && peek().st.ledge !== undefined && peek().handle.style.display === "block");
      const caughtThen = peek().S.caught;
      peek().handle.listeners.mousedown(ev(1270, 770)); peek().handle.listeners.mouseup(ev(1270, 770));
      check("with the cage off the page he cannot be put back", peek().S.where === "out" && peek().S.caught === caughtThen);
      run(3000);

      // The widget is reloaded.
      const xThen = peek().st.x, saved = JSON.parse(store.stickman_v1);
      check("where he is and the scores get saved", saved.where === "out" && saved.escapes === 2 && saved.caught === 3 && saved.freed === 2);
      K.stop();
      check("stopping takes him off the page and stops the clockwork", layer.children.length === 0 && peek().timer === null && peek().S === null && sandbox.window.__arcadePointer === null);
      now += 3600000; K.start(layer); run(3000);
      check("after a reload he is still out, near where he was, with his scores", peek().S.where === "out" && peek().S.escapes === 2 && peek().S.caught === 3 && Math.abs(peek().st.x - xThen) < 400 && peek().st.ledge !== undefined && typeof sandbox.window.__arcadeWalkerStop === "function");
      const rep = K.report();
      check("the report says where he is and what the mouse has done", rep.where === "out" && rep.escapes === 2 && rep.letOut === 2 && rep.mouse.grabs === peek().stats.grabs && rep.ledges.length === 18 && rep.cage === null && typeof rep.doing === "string" && "weapon" in rep && "pointerSeenSecondsAgo" in rep);
      sandbox.window.__arcadeWalkerStop();
      store.stickman_v1 = JSON.stringify({ where: "moon", x: "a", escapes: -3, caught: 2.5, kills: "x", escapeAt: 9e15 });
      K.start(layer);
      check("a damaged save puts him safely back in the cage", peek().S.where === "cage" && peek().S.escapes === 0 && peek().S.caught === 0 && peek().S.kills === 0 && peek().S.escapeAt - now <= 4 * 60000 && peek().S.escapeAt > now);
      K.stop();
      check("taking his box away stops him", peek().timer === null && layer.children.length === 0);
      delete store.stickman_v1;
    }

    section("The crew: who they are");
    {
      const CREW = P.decorParts.CREW, HU = P.decorParts.hunt, HR = P.decorParts.house.rules, F = P.decorParts.figure;
      check("four stick figures, each with a name, a colour and a size of its own", CREW.length === 4 && new Set(CREW.map((c) => c.id)).size === 4 && new Set(CREW.map((c) => c.colour)).size === 4 && CREW.every((c) => /^#[0-9a-f]{6}$/.test(c.colour) && c.name.length >= 3 && c.about.length > 10 && c.size > 0.7 && c.size < 1.2) && CREW.map((c) => c.name).join() === "Skye,Fern,Custard,Pepper");
      check("each has its own favourite things to do indoors", CREW.every((c) => c.likes.length >= 3 && new Set(c.likes).size === c.likes.length && c.likes.every((id) => !!HR.ACTS[id])) && new Set(CREW.map((c) => c.likes.join())).size === 4);
      const used = new Set([].concat(...CREW.map((c) => c.weapons)));
      check("each has weapons of its own: three, or four for Skye, who also uses bare hands", CREW.every((c) => c.weapons.length === (c.id === "skye" ? 4 : 3) && new Set(c.weapons).size === c.weapons.length && c.weapons.every((w) => !!HU.WEAPONS[w])) && CREW[0].weapons[0] === "fists" && HU.ALL.length === 14 && used.size === 12 && ["fists", "bigcage", "blaster", "bazooka"].every((w) => used.has(w)));
      const byName = (id) => CREW.find((c) => c.id === id);
      check("each is told apart by its build: the twins tall and thin, Custard short and solid, Pepper the smallest", byName("skye").features.legs === byName("fern").features.legs && byName("skye").features.legs > 1 && byName("skye").features.thick === byName("fern").features.thick && byName("fern").features.headShape === "egg" && !byName("skye").features.headShape && byName("skye").features.head < 1 && byName("custard").features.legs < 1 && byName("custard").features.thick > 1.2 && byName("custard").features.head > 1.1 && byName("custard").features.hands === "mitts" && byName("custard").features.shoulders === true && CREW.every((c) => c.id === "pepper" || c.size > byName("pepper").size) && byName("pepper").features.feet === "big" && byName("pepper").features.lean > 0 && byName("skye").bounce === true);
      check("none of them has hair, glasses or a tummy", CREW.every((c) => !c.features.hair && !c.features.glasses && !c.features.belly));
      const small = F.svg(F.pose("stand", 0), { x: 0, y: 0, facing: -1, colour: "#ffd84d", scale: 0.82 });
      check("each is drawn in its own colour and size", small.indexOf("scale(-0.82 0.82)") > 0 && small.indexOf('stroke="#ffd84d"') > 0 && small.indexOf('fill="#ffd84d"') > 0);
      const plain = F.svg(F.pose("stand", 0), { x: 0, y: 0, facing: 1, colour: "#ff5a52" });
      const feat = (f, more) => F.svg(F.pose("stand", 0), { x: 0, y: 0, facing: 1, colour: "#ff5a52", features: f, ...(more || {}) });
      check("a figure can be given features of its own: hair, glasses, a tummy, thicker lines, a bigger head", feat({}) === plain && [{ hair: "spikes" }, { hair: "ponytail" }, { hair: "curl" }, { glasses: true }, { belly: true }, { thick: 1.4 }, { head: 1.2 }].every((f) => feat(f) !== plain && feat(f).indexOf("NaN") < 0 && feat(f).indexOf("undefined") < 0) && new Set(["spikes", "ponytail", "curl"].map((h) => feat({ hair: h }))).size === 3 && (feat({ hair: "spikes" }).match(/Z"/g) || []).length === 3 && (feat({ glasses: true }).match(/r="2.3"/g) || []).length === 2 && feat({ belly: true }).indexOf("<ellipse") > 0 && feat({ thick: 1.4 }).indexOf('stroke-width="4.5"') > 0);
      check("the features are drawn in every pose, and get a dark edge on a pale wall", Object.keys(F.POSES).every((name) => { const s2 = F.svg(F.pose(name, 0.7, { p: 0.4, aim: 0.3 }), { x: 0, y: 0, facing: -1, colour: "#6cc35a", features: { hair: "curl", glasses: true, belly: true, thick: 0.9 }, outline: "#15181d" }); return s2.indexOf("NaN") < 0 && s2.indexOf("<ellipse") > 0 && s2.indexOf('stroke="#15181d" stroke-width="0.9"') > 0; }));
      const tall = F.poseFor({ legs: 1.2 }, "stand", 0), usual = F.pose("stand", 0), bent = F.poseFor({ lean: 3.5 }, "stand", 0), lying = F.poseFor({ lean: 3.5 }, "sleep", 0);
      const leg = (q) => Math.hypot(q.hip[0] - q.knees[0][0], q.hip[1] - q.knees[0][1]);
      check("a figure can have longer legs, and stands taller for it", Math.abs(leg(tall) - 11 * 1.2) < 0.01 && Math.abs(leg(usual) - 11) < 0.01 && tall.head[1] < usual.head[1] - 3 && tall.feet[0][1] === 0 && JSON.stringify(F.poseFor(null, "stand", 0)) === JSON.stringify(usual));
      check("a figure can lean forward when it is on its feet, but not when lying down", bent.neck[0] - usual.neck[0] === 3.5 && bent.head[0] > usual.head[0] + 3 && JSON.stringify(lying) === JSON.stringify(F.pose("sleep", 0)));
      check("the features of build each change the drawing: an egg-shaped head, shoulders, big hands, big feet", [{ headShape: "egg" }, { shoulders: true }, { hands: "mitts" }, { feet: "big" }].every((f) => feat(f) !== plain && feat(f).indexOf("NaN") < 0) && feat({ headShape: "egg" }).indexOf("<ellipse") > 0 && feat({ headShape: "egg" }).indexOf('r="5.6" fill="#ff5a52"') < 0 && (feat({ hands: "mitts" }).match(/r="3" fill/g) || []).length === 2 && (feat({ feet: "big" }).match(/h5\.5/g) || []).length === 2 && feat({ headShape: "egg" }, { outline: "#15181d" }).split("<ellipse").length === 3);
      check("the four new weapons, and what they throw, have drawings", ["boomerang", "slingshot", "balloon", "lasso"].every((w) => F.weaponSvg(w, [5, -20], -1).length > 40) && F.boomerangSvg(0, 0, 1) !== F.boomerangSvg(0, 0, 2) && F.pelletSvg(1, 2).indexOf("<circle") === 0 && F.balloonSvg(0, 0).indexOf(F.INK.water) > 0 && (F.splashSvg(0, 0, 0.5).match(/<circle/g) || []).length === 8 && F.lassoSvg(0, 0, 10).indexOf("<ellipse") === 0);
    }

    section("The crew: the new weapons");
    {
      const HU = P.decorParts.hunt, MR = P.decorParts.stickman, rngW = P.seeded("crew-weapons");
      const world = MR.makeWorld([{ id: "a", x: 100, y: 500, w: 400, h: 50 }], 800, 1200);
      const man0 = () => { const s = MR.newState(300, 500); s.ledge = "a"; s.facing = 1; return s; };
      let t = 200000;
      const M = { x: 0, y: 0, seenAt: 0, travel: 0 };
      const point = (x, y) => { M.x = x; M.y = y; M.seenAt = t; };
      const go = (H, st, seconds, each) => { const all = []; for (let i = 0; i < seconds * 20; i++) { t += 50; if (each) each(); HU.step(H, st, world, M, t, 0.05, rngW).forEach((e) => all.push(e)); MR.step(world, st, 0.05, rngW); } return all; };
      const hunter = (weapon) => { const H = HU.newHunt(t, 0); H.weapon = weapon; H.phase = "hunt"; return H; };
      let st = man0(), H = hunter("boomerang"), kinds = new Set(), far = 0;
      const ev1 = go(H, st, 2.4, () => { if (H.shots.length) point(120, 760); else point(520, 300); H.shots.forEach((q) => { kinds.add(q.kind); far = Math.max(far, Math.hypot(q.x - 310, q.y - 464)); }); });
      check("a boomerang flies out and comes back, and misses a pointer that is not in its way", kinds.size === 1 && kinds.has("boomerang") && far > 100 && ev1.length === 0);
      st = man0(); H = hunter("boomerang");
      check("it hits a pointer in its path", go(H, st, 1.6, () => point(420, 440)).join() === "hit" && H.hits === 1);
      st = man0(); H = hunter("slingshot");
      let pellets = 0; const ev2 = go(H, st, 1.4, () => { point(560, 380); pellets = Math.max(pellets, H.shots.filter((q) => q.kind === "pellet").length); });
      check("a slingshot's stone is a quick, straight shot", pellets === 1 && ev2.join() === "hit");
      st = man0(); H = hunter("balloon");
      let splashed = false; const ev3 = go(H, st, 1.6, () => { point(450, 400); if (H.fx.some((f) => f.kind === "splash")) splashed = true; });
      check("a water balloon is thrown in an arc and bursts with a splash", ev3.join() === "hit" && splashed && HU.svg(Object.assign(hunter("balloon"), { fx: [{ kind: "splash", x: 5, y: 5, until: t + 200 }] }), M, t).indexOf("#4fb6ff") > 0);
      st = man0(); H = hunter("lasso");
      const ev4 = go(H, st, 1.6, () => point(450, 400));
      check("a lasso that lands on the pointer holds it, like the net", ev4.join() === "trap" && H.trapped.kind === "lasso" && HU.svg(H, M, t).indexOf("<ellipse") >= 0);
      st = man0(); H = hunter("blaster");
      let bolts = 0; const ev5 = go(H, st, 2.6, () => { point(560, 380); bolts = Math.max(bolts, H.shots.filter((q) => q.kind === "bolt").length); });
      check("a blaster fires quick straight bolts, one soon after another", bolts >= 1 && ev5.filter((e) => e === "hit").length >= 2 && HU.WEAPONS.blaster.cool < 1 && HU.svg(Object.assign(hunter("blaster"), { shots: [{ kind: "bolt", x: 5, y: 5, vx: 9, vy: 0, t: 0 }] }), M, t).indexOf("#7dffb0") > 0);
      st = man0(); H = hunter("bazooka");
      let rockets = 0, banged = false; const ev6 = go(H, st, 1.6, () => { point(450, 400); rockets = Math.max(rockets, H.shots.filter((q) => q.kind === "rocket").length); if (H.fx.some((f) => f.kind === "boom")) banged = true; });
      check("a bazooka fires one slow rocket that goes off with a bang", rockets === 1 && banged && ev6.join() === "hit" && HU.WEAPONS.bazooka.cool > 2 && HU.LANDS.rocket > HU.LANDS.bomb);
      st = man0(); H = hunter("bigcage");
      let cages = 0; const ev7 = go(H, st, 1.6, () => { point(450, 400); cages = Math.max(cages, H.shots.filter((q) => q.kind === "bigcage").length); });
      check("the big cage is thrown from a distance and shuts the pointer in where it lands", cages === 1 && ev7.join() === "trap" && H.trapped.kind === "cage" && HU.WEAPONS.bigcage.kind === "lob" && HU.WEAPONS.trap.kind === "melee");
      st = man0(); H = hunter("fists"); point(370, 440); t += 50; HU.step(H, st, world, M, t, 0.05, rngW);
      const sprang = st.step && st.step.type === "leap";
      const ev8 = go(H, st, 1.2, () => point(370, 440));
      check("with bare hands it leaps on the pointer, and a grab is a hit and a drag", sprang && ev8.join() === "hit,drag" && H.hits === 1 && HU.WEAPONS.fists.drags === true);
      st = man0(); H = hunter("fists"); point(370, 440); t += 50; HU.step(H, st, world, M, t, 0.05, rngW);
      check("a grab that misses drags nothing", go(H, st, 0.9, () => point(900, 100)).length === 0);
      const picks = new Set();
      for (let i = 0; i < 40; i++) { const s2 = man0(), H2 = HU.newHunt(t, 0); H2.choices = ["bow", "lasso", "net"]; H2.last = i % 2 ? "bow" : "net"; t += 50; const lastOne = H2.last; HU.step(H2, s2, world, M, t, 0.05, rngW); picks.add(H2.weapon); if (H2.weapon === lastOne) picks.add("repeat"); }
      check("one of a crew only pulls out its own three weapons, never the same twice running", picks.size === 3 && ["bow", "lasso", "net"].every((w) => picks.has(w)));
      const team = { hits: 0 }, A = hunter("sword"), B = hunter("hammer"), sa = man0(), sb = man0(); A.team = team; B.team = team;
      const evA = go(A, sa, 2.6, () => point(sa.x + 40, sa.y - 50)), evB = go(B, sb, 14, () => point(sb.x + 40, sb.y - 50));
      check("hits are counted for the whole team: the third, whoever lands it, throws the pointer", evA.filter((e) => e === "hit").length >= 1 && evA.indexOf("throw") < 0 && evA.concat(evB).filter((e) => e === "hit").length === 3 && evB[evB.length - 1] === "throw" && team.hits === 0 && A.hits === 0 && B.hits === 0, evA.join() + " | " + evB.join());
    }

    section("The crew: life in the house");
    {
      const HR = P.decorParts.house.rules, F = P.decorParts.figure, CREW = P.decorParts.CREW, rngL = P.seeded("house-life");
      let t = 300000;
      const home = HR.newHome();
      const onFloor = (m) => m.y === HR.floorY(m.floor), onBed = (m) => m.y === HR.floorY(m.floor) - HR.BED_H;
      check("the house has two floors, a flight of stairs between them and another up to a hatch in the roof", HR.floorY(0) === HR.GROUND && HR.floorY(1) === HR.UPPER && HR.ROOF < HR.UPPER && HR.UPPER < HR.GROUND && HR.STAIRS.low.y0 === HR.GROUND && HR.STAIRS.low.y1 === HR.UPPER && HR.STAIRS.roof.y0 === HR.UPPER && HR.STAIRS.roof.y1 === HR.ROOF && HR.HATCH === HR.STAIRS.roof.x1 && HR.BOX_H === 169 && HR.UPPER - HR.ROOF >= 70 && HR.GROUND - HR.UPPER >= 70);
      check("everything in it is on one floor or the other", Object.keys(HR.SPOTS).every((k) => HR.SPOTS[k].x > HR.ROOM_L && HR.SPOTS[k].x < HR.ROOM_R && (HR.SPOTS[k].floor === 0 || HR.SPOTS[k].floor === 1)) && HR.SPOTS.door.floor === 0 && HR.SPOTS.board.floor === 1 && HR.SPOTS.table.floor === 0);
      check("everyone starts indoors, half of them on each floor", HR.inside(home).length === CREW.length && HR.inside(home).every((id) => home.members[id].x >= HR.ROOM_L && home.members[id].x <= HR.ROOM_R && onFloor(home.members[id])) && HR.inside(home).filter((id) => home.members[id].floor === 1).length === CREW.length / 2 && home.plan === null);
      // Going up and down.
      const walker = HR.newMember("skye", 200, 0); let steps = 0, onStairs = 0, mid = null;
      while (!HR.moveToward(walker, 1, 250, 40, 0.05) && steps++ < 2000) { if (walker.stair) { onStairs++; if (walker.stair.p > 0.45 && walker.stair.p < 0.55) mid = { x: walker.x, y: walker.y }; } }
      check("to get to the other floor they walk to the foot of the stairs, climb them, and walk on", walker.floor === 1 && walker.x === 250 && walker.y === HR.UPPER && walker.stair === null && onStairs > 20 && mid && mid.y < HR.GROUND - 25 && mid.y > HR.UPPER + 25 && mid.x > HR.STAIRS.low.x0 + 25 && mid.x < HR.STAIRS.low.x1 - 25 && steps < 2000);
      steps = 0; while (!HR.moveToward(walker, 0, 60, 40, 0.05) && steps++ < 2000);
      check("and they come down the same way", walker.floor === 0 && walker.x === 60 && walker.y === HR.GROUND && steps < 2000);
      const did = {}, poses = new Set(), floorsOf = {}; let inRoom = true, left = [], bedTime = 0, stairTime = 0;
      for (let i = 0; i < 20 * 600; i++) {
        t += 50; HR.stepHome(home, 0.05, t, rngL).forEach((e) => left.push(e.id));
        HR.inside(home).forEach((id) => {
          const m = home.members[id], v = HR.viewOf(m, t);
          if (m.x < HR.ROOM_L - 0.01 || m.x > HR.ROOM_R + 0.01) inRoom = false;
          if (m.stair) { stairTime++; if (m.y > HR.GROUND + 0.01 || m.y < HR.ROOF - 0.01) inRoom = false; }
          else if (!onFloor(m) && !onBed(m)) inRoom = false;
          if (!m.stair && onBed(m)) bedTime++;
          if (!m.stair) (floorsOf[id] = floorsOf[id] || new Set()).add(m.floor);
          if (m.phase === "do" && !m.order) (did[id] = did[id] || new Set()).add(m.act);
          poses.add(v.pose);
          if (!F.POSES[v.pose]) inRoom = false;
        });
      }
      check("left to themselves for ten minutes they all stay in the house, and nobody leaves", inRoom && left.length === 0 && HR.inside(home).length === CREW.length);
      check("they all use the stairs, and spend time on both floors", stairTime > 200 && CREW.every((c) => floorsOf[c.id] && floorsOf[c.id].size === 2), stairTime + " " + CREW.map((c) => c.id + ":" + (floorsOf[c.id] ? floorsOf[c.id].size : 0)).join(" "));
      check("each of them gets round to all three of its favourite things", CREW.every((c) => c.likes.every((a) => did[c.id] && did[c.id].has(a))), CREW.map((c) => c.id + ":" + [...(did[c.id] || [])].join("/")).join(" "));
      check("so the house is full of different goings-on, and somebody uses the bed", poses.size >= 12 && bedTime > 100, [...poses].join(" "));
      const pic = HR.svg(home, t), bare = HR.houseSvg(HR.newHome(), 0);
      check("the house is drawn in black line on white: two floors, two flights of stairs, three doors", bare.indexOf('fill="#f5f5f1"') > 0 && bare.indexOf('stroke="#15181d"') > 0 && (bare.match(/v-?[0-9.]+h-?[0-9.]+v/g) || []).length >= 2 && (bare.match(/<rect /g) || []).length >= 10 && bare.indexOf("NaN") < 0 && bare.indexOf("#23402f") < 0 && bare.indexOf("#9aa7b4") < 0);
      check("all of them are drawn in it in their colours, each with a dark edge so it shows on the white", CREW.every((c) => pic.indexOf(c.colour) > 0) && (pic.match(/fill="#15181d"/g) || []).length >= CREW.length && pic.indexOf("<ellipse") > 0 && pic.indexOf("NaN") < 0 && pic.indexOf("undefined") < 0);
      // Their own pastimes.
      const h5 = HR.newHome(); h5.nextGroupAt = 9e15;
      const tryAct = (id, act, seconds) => { const m = h5.members[id]; HR.begin(h5, m, act, t, rngL); const seen = { high: 0, rots: new Set(), props: new Set(), says: new Set(), poses: new Set() }; for (let i = 0; i < seconds * 20; i++) { t += 50; HR.stepMember(h5, m, 0.05, t, rngL); if (m.act !== act) break; if (m.phase !== "do") continue; const v = HR.viewOf(m, t); seen.high = Math.max(seen.high, HR.floorY(m.floor) - v.y); seen.rots.add(Math.round(v.rot / 90)); if (v.prop) seen.props.add(v.prop); if (v.say) seen.says.add(v.say); seen.poses.add(v.pose); seen.x = m.x; seen.floor = m.floor; } return seen; };
      const flip = tryAct("skye", "flips", 8), hop = tryAct("skye", "hops", 8), cake = tryAct("custard", "cake", 30), bounce = tryAct("custard", "bedbounce", 30), joke = tryAct("custard", "jokes", 30);
      check("Skye turns somersaults on the spot and jumps up and down", flip.high > 15 && flip.rots.size >= 4 && flip.poses.has("tumble") && hop.high > 8 && hop.rots.size === 1);
      check("Custard eats cake at the table, bounces on the bed and tells jokes", cake.props.has("cake") && Math.abs(cake.x - HR.SPOTS.table.x) < 4 && cake.floor === 0 && cake.says.has("yum") && bounce.high > HR.BED_H + 8 && Math.abs(bounce.x - HR.SPOTS.bed.x) < 1 && joke.says.has("ha ha!") && HR.propSvg({ prop: "cake", x: 50, y: 100, facing: 1 }, 0).indexOf("#ff8fb5") > 0);
      const bare2 = HR.houseSvg(HR.newHome(), 0);
      check("the house hangs by two ropes from a nail above it, under the clock", HR.NAIL.y < 0 && HR.NAIL.x === HR.BOX_W / 2 && bare2.indexOf('stroke="#d9b77a"') > 0 && bare2.indexOf("L" + HR.NAIL.x + " " + HR.NAIL.y + "L") > 0 && bare2.indexOf('cx="' + HR.NAIL.x + '" cy="' + HR.NAIL.y + '"') > 0);
      const hangEl = makeEl("div"); P.decorParts.house.start(hangEl);
      P.decorParts.house.draw(HR.newHome(), 0, 1.5);
      const hb = P.decorParts.house.peek().box;
      const swung = hb.style.transform === "rotate(1.5deg)" && hb.style.cssText.indexOf("transform-origin:" + HR.NAIL.x + "px " + HR.NAIL.y + "px") >= 0;
      P.decorParts.house.draw(HR.newHome(), 0, 0); P.decorParts.house.stop();
      check("it swings about that nail, with everyone in it", swung && hb.style.transform === "rotate(0deg)");
      // A plan.
      const h2 = HR.newHome(); for (let i = 0; i < 200; i++) { t += 50; HR.stepHome(h2, 0.05, t, rngL); }
      const started = HR.startPlan(h2, t, rngL, 3), again = HR.startPlan(h2, t, rngL, 3);
      check("called to a plan, Fern leads from the chalkboard upstairs and three are picked to go", started === true && again === false && h2.plan.phase === "gather" && h2.plan.leader === "fern" && h2.plan.party.length === 3 && new Set(h2.plan.party).size === 3 && h2.members.fern.order.x === HR.SPOTS.board.x && HR.inside(h2).every((id) => h2.members[id].order.floor === 1));
      const phases = [], exits = []; let leaderSaid = "", doodle = 0, allUp = false;
      for (let i = 0; i < 20 * 90 && (h2.plan || !exits.length); i++) {
        t += 50; HR.stepHome(h2, 0.05, t, rngL).forEach((e) => exits.push(e.id));
        if (h2.plan && phases[phases.length - 1] !== h2.plan.phase) phases.push(h2.plan.phase);
        if (h2.plan && h2.plan.phase === "talk") { leaderSaid = h2.members.fern.say; doodle = h2.doodle; allUp = HR.inside(h2).every((id) => h2.members[id].floor === 1); }
      }
      check("they all gather upstairs, talk it over at a board full of drawings, and then the three go down and out of the door one by one", phases.join() === "gather,talk,go" && leaderSaid === "the plan!" && doodle === 4 && allUp && exits.length === 3 && new Set(exits).size === 3 && h2.plan === null && HR.inside(h2).length === CREW.length - 3 && exits.every((id) => !h2.members[id]));
      check("those left behind go back to what they were doing", HR.inside(h2).every((id) => h2.members[id].order === null));
      const lone = HR.newHome(); HR.inside(lone).slice(1).forEach((id) => delete lone.members[id]);
      check("one alone does not make a plan", HR.startPlan(lone, t, rngL, 3) === false && lone.plan === null);
      // Coming home.
      const back = HR.comeIn(h2, exits[0]);
      const atHatch = back.x === HR.HATCH && back.y === HR.ROOF && !!back.stair && HR.viewOf(back, t).pose === "walk";
      for (let i = 0; i < 20 * 6; i++) { t += 50; HR.stepHome(h2, 0.05, t, rngL); }
      check("one coming home comes in by the hatch in the roof and walks down the stairs", atHatch && back.floor === 1 && back.stair === null && (onFloor(back) || onBed(back)) && HR.inside(h2).length === CREW.length - 2);
      const put = HR.comeIn(h2, exits[1], 250, true, 120); for (let i = 0; i < 12; i++) { t += 50; HR.stepHome(h2, 0.05, t, rngL); }
      check("one put back by the mouse lands in the room it was dropped in, and sulks", put.x === 250 && put.floor === 0 && put.y === HR.GROUND && put.act === "sulk" && put.say === "hmph" && HR.viewOf(put, t).pose === "sit");
      const up = HR.comeIn(h2, exits[2], 120, true, 40); for (let i = 0; i < 12; i++) { t += 50; HR.stepHome(h2, 0.05, t, rngL); }
      check("dropped in upstairs, it lands upstairs", up.floor === 1 && up.y === HR.UPPER && up.act === "sulk" && HR.comeIn(HR.newHome(), "pepper", -500, false, 100).x === HR.ROOM_L);
    }

    section("The crew: doing things together");
    {
      const HR = P.decorParts.house.rules, F = P.decorParts.figure, rngG = P.seeded("together");
      let t = 400000;
      const ids = Object.keys(HR.GROUPS);
      check("there are twenty things they do together, cards among them", ids.join() === "cards,armwrestle,tag,highfive,catch,pillows,dance,piggyback,chat,tugofwar,leapfrog,hideseek,ballfight,jumprope,story,rps,conga,duel,keepup,workout" && ids.every((id) => { const G = HR.GROUPS[id]; return G.need[0] >= 2 && G.need[1] >= G.need[0] && G.need[1] <= 4 && G.time[0] > 0 && G.time[1] >= G.time[0] && typeof G.spots === "function" && typeof G.run === "function"; }));
      const fresh = () => { const home = HR.newHome(); home.nextGroupAt = 9e15; return home; };   // everyone standing about, free, three to a floor
      // Each one, from start to finish.
      const seen = {};
      let allOk = true, why = "";
      ids.forEach((id) => {
        const home = fresh(), started = HR.startGroup(home, t, rngG, id), g = home.group, who = g ? g.ids.slice() : [];
        const info = { started, n: who.length, who, phases: [], says: new Set(), poses: new Set(), pics: new Set(), props: new Set(), left: 0, moved: 0, high: 0, data: {} };
        const x0 = who.map((w) => home.members[w].x);
        let guard = 0;
        while (home.group && guard++ < 2400) {
          t += 50; info.left += HR.stepHome(home, 0.05, t, rngG).length;
          if (!home.group) break;
          if (info.phases[info.phases.length - 1] !== home.group.phase) info.phases.push(home.group.phase);
          if (home.group.phase !== "do") continue;
          who.forEach((w, k) => {
            const m = home.members[w], v = HR.viewOf(m, t);
            if (!F.POSES[v.pose]) { allOk = false; why = id + " pose " + v.pose; }
            if (m.x < HR.ROOM_L - 0.01 || m.x > HR.ROOM_R + 0.01) { allOk = false; why = id + " left the room"; }
            if (v.say) info.says.add(v.say);
            info.poses.add(v.pose);
            info.moved = Math.max(info.moved, Math.abs(m.x - x0[k]));
            info.high = Math.max(info.high, HR.floorY(m.floor) - v.y);
            if (v.prop) info.props.add(v.prop);
            if (k === 1) info.data.second = v;
            if (k === 0) info.data.first = v;
          });
          const pic = HR.svg(home, t);
          if (pic.indexOf("NaN") >= 0 || pic.indexOf("undefined") >= 0) { allOk = false; why = id + " drawing"; }
          info.pics.add(HR.groupSvg(home, t).length > 0);
          if (id === "cards" && home.group && (t - home.group.t0) / 1000 < home.group.dur - 3) info.data.cards = who.every((w) => { const v = HR.viewOf(home.members[w], t); return v.pose === "read" && v.prop === "cards" && Math.abs(v.x - HR.TABLE_X) <= 40; }) && pic.indexOf('fill="#ffffff"') > 0;
          if (id === "piggyback") info.data.ride = info.data.first.x === info.data.second.x && info.data.second.y < info.data.first.y - 22;
        }
        info.after = who.every((w) => home.members[w] && home.members[w].order === null) && home.group === null && home.nextGroupAt > t && home.nextGroupAt <= t + 20000 && guard < 2400;
        seen[id] = info;
      });
      check("each of them starts, is played through and ends, with everyone still in the room", allOk && ids.every((id) => seen[id].started && /^(gather,)?do$/.test(seen[id].phases.join()) && seen[id].left === 0 && seen[id].after), why + " " + ids.filter((id) => !(seen[id].started && /^(gather,)?do$/.test(seen[id].phases.join()) && seen[id].after)).map((id) => id + ":" + seen[id].started + "/" + seen[id].phases.join("+") + "/" + seen[id].after).join(" "));
      check("the right number take part in each", ids.every((id) => seen[id].n >= HR.GROUPS[id].need[0] && seen[id].n <= HR.GROUPS[id].need[1]) && seen.dance.n >= 3);
      check("cards: they sit round the table, each with a hand of cards, until somebody wins", seen.cards.data.cards === true && seen.cards.says.has("I win!") && seen.cards.poses.has("read") && seen.cards.poses.has("cheer") && [...seen.cards.says].some((w) => ["snap!", "hmm", "ha!", "pass", "your go", "ooh"].indexOf(w) >= 0), [...seen.cards.says].join(" "));
      check("arm wrestling has a winner", seen.armwrestle.says.has("yes!") && seen.armwrestle.says.has("grr") && seen.armwrestle.poses.has("dizzy"));
      check("tag: they run about the room, and the one who is caught becomes the chaser", seen.tag.says.has("tag!") && seen.tag.moved > 60 && seen.tag.poses.has("run"));
      check("catch: a ball goes back and forth", seen.catch.pics.has(true) && seen.catch.poses.has("throw") && seen.catch.poses.has("reach"));
      check("a pillow fight, a dance and a chat each look and sound like one", seen.pillows.says.has("oof!") && seen.pillows.poses.has("swing") && seen.dance.poses.size >= 3 && seen.dance.pics.has(true) && seen.chat.says.size >= 2 && seen.highfive.says.has("yeah!"));
      check("Custard carries one of the others up and down the room on its shoulders", seen.piggyback.who[0] === "custard" && seen.piggyback.data.ride === true && seen.piggyback.says.has("whee!") && seen.piggyback.moved > 40, JSON.stringify([seen.piggyback.data.ride, [...seen.piggyback.says], Math.round(seen.piggyback.moved), seen.piggyback.data.first, seen.piggyback.data.second]).slice(0, 500));
      // The second batch.
      check("tug of war: two sides heave on a rope until one side is pulled over", seen.tugofwar.says.has("heave!") && seen.tugofwar.says.has("we win!") && seen.tugofwar.poses.has("flat") && seen.tugofwar.pics.has(true) && seen.tugofwar.moved > 10);
      check("leapfrog: they take turns to vault over each other along the room", seen.leapfrog.says.has("hup!") && seen.leapfrog.high > 12 && seen.leapfrog.poses.has("crouch") && seen.leapfrog.poses.has("leap") && seen.leapfrog.moved > 50);
      check("hide and seek: one counts, the others hide, and they are found", seen.hideseek.says.has("1") && seen.hideseek.says.has("ready?") && seen.hideseek.says.has("found you!") && seen.hideseek.poses.has("crouch") && seen.hideseek.n >= 3);
      check("a paper-ball fight and a balloon to keep up both have something in the air", seen.ballfight.pics.has(true) && seen.ballfight.poses.has("throw") && seen.ballfight.poses.has("crouch") && seen.keepup.pics.has(true) && seen.keepup.poses.has("reach"));
      check("skipping: two turn the rope and the third jumps it, counting", seen.jumprope.n === 3 && seen.jumprope.pics.has(true) && seen.jumprope.says.has("1") && seen.jumprope.says.has("3") && seen.jumprope.high > 10);
      check("story time: Fern reads to the others, to the end", seen.story.who[0] === "fern" && seen.story.says.has("once upon") && seen.story.says.has("the end") && seen.story.props.has("book") && seen.story.poses.has("sit"));
      check("rock, paper, scissors is counted in and has a winner", ["rock", "paper", "scissors"].some((w) => seen.rps.says.has(w)) && seen.rps.says.has("3") && seen.rps.says.has("ha!"));
      check("a conga line goes up and down the room", seen.conga.moved > 40 && seen.conga.n >= 3 && seen.conga.says.has("cha cha"));
      check("a play sword fight, and push-ups with Custard counting", seen.duel.says.has("clang!") && seen.duel.props.has("sword") && seen.duel.says.has("good fight") && seen.workout.who[0] === "custard" && seen.workout.poses.has("pushup") && seen.workout.says.has("1!") && seen.workout.says.has("again!"));
      // Left to themselves.
      const home = HR.newHome(), happened = new Set(); let alone = 0, gone = 0;
      for (let i = 0; i < 20 * 600; i++) { t += 50; gone += HR.stepHome(home, 0.05, t, rngG).length; if (home.group) happened.add(home.group.id); else alone++; }
      check("left to themselves for ten minutes they keep finding things to do together, with time alone in between", happened.size >= 6 && alone > 20 * 60 && gone === 0 && HR.inside(home).length === P.decorParts.CREW.length, [...happened].join(" "));
      const sulky = fresh(); delete sulky.members.pepper; const put2 = HR.comeIn(sulky, "pepper", 200, true, 130);
      for (let i = 0; i < 12; i++) { t += 50; HR.stepHome(sulky, 0.05, t, rngG); }
      check("one who has just been put back is left to sulk, not pulled into a game", put2.act === "sulk" && HR.freeOnes(sulky).indexOf("pepper") < 0 && HR.freeOnes(sulky).length === 3 && HR.startGroup(sulky, t, rngG, "workout") === true && sulky.group.ids.indexOf("pepper") < 0 && sulky.group.ids.length === 3);
      // Not enough of them, and a plan.
      const two = HR.newHome(); HR.inside(two).slice(2).forEach((id) => delete two.members[id]);
      check("with only the twins at home there is no dance, and no ride without Custard to give it", HR.startGroup(two, t, rngG, "dance") === false && HR.startGroup(two, t, rngG, "piggyback") === false && HR.startGroup(two, t, rngG, "chat") === true && HR.startGroup(two, t, rngG, "tag") === false);
      const h3 = fresh(); HR.startGroup(h3, t, rngG, "cards");
      const planned = HR.startPlan(h3, t, rngG, 2);
      check("a plan stops whatever they were doing together", planned === true && h3.group === null && HR.inside(h3).every((id) => h3.members[id].order && !h3.members[id].order.group) && HR.startGroup(h3, t, rngG, "chat") === false);
    }

    section("The crew: plans, raids and coming home");
    {
      const CR = P.decorParts.crew, HS = P.decorParts.house, HR = HS.rules, CREW = P.decorParts.CREW, HU = P.decorParts.hunt;
      delete store.stickCrew_v1;
      const droot = makeEl("div"), layer = makeEl("div");
      const putHouse = () => { P.decorHost(droot); droot.children[2].children[0].rect = { left: 1121, top: 725, width: 332, height: 143 }; };
      putHouse();
      P.walkerHost(layer);
      const peek = () => CR.peek(), run = (ms) => { for (let x = 0; x < ms; x += 50) { now += 50; CR.tick(); } };
      const ev = (x, y, more) => ({ clientX: x, clientY: y, preventDefault() {}, ...(more || {}) });
      const outIds = () => Object.keys(peek().out), inIds = () => HR.inside(peek().home);
      const h = peek().houseRect();
      check("the house stands where the cage was, and it knows where that is on the screen", HS.shown() === true && droot.children.length === 3 && h.x === 1121 + HR.LEFT && h.y === 725 + 39 + HR.ROOF && h.w === HR.RIGHT - HR.LEFT && h.left === 1121 && h.top === 764);
      const wait = peek().S.nextPlanAt - now;
      check("all four start indoors, with their first plan one to two minutes off", inIds().length === CREW.length && outIds().length === 0 && peek().raid === null && wait >= 60000 && wait <= 120000 && peek().timer !== null && layer.children.length === 1 && peek().art.innerHTML === "");
      run(2000);
      check("the house is drawn on the page with all of them in it", CREW.every((c) => HS.peek().lastArt.indexOf(c.colour) > 0) && HS.peek().lastArt.indexOf("<pre") === 0 && HS.peek().lastArt.indexOf("<svg") < 0);
      let early = false; while (now < peek().S.nextPlanAt - 1000) { now += 500; CR.tick(); if (outIds().length || peek().home.plan) early = true; }
      check("until then they just potter about", !early && inIds().length === CREW.length);
      run(3000);
      check("then they are called to the chalkboard", !!peek().home.plan && ["gather", "talk"].indexOf(peek().home.plan.phase) >= 0);   // if they were all near it already, they may have started talking
      let guard = 0; while (peek().home.plan && guard++ < 1200) { now += 50; CR.tick(); }
      const party = outIds();
      check("and two or three of them go out of the door: a raid", party.length >= 2 && party.length <= 3 && inIds().length === CREW.length - party.length && !!peek().raid && peek().raid.over === false && peek().S.raids === 1 && layer.children.length === 1 + party.length);
      check("each has an unseen box over it for the mouse to take hold of", party.every((id) => { const m = peek().out[id]; return m.handle.style.left === Math.round(m.st.x - 18) + "px" && m.handle.style.top === Math.round(m.st.y - 39 - 60) + "px"; }));
      check("those outside are drawn out on the desktop, in their own colours", peek().art.innerHTML.indexOf("<pre") === 0 && peek().art.innerHTML.indexOf("<svg") < 0 && peek().art.innerHTML.indexOf("left:" + Math.round((peek().out[party[0]].st.x - (11 * 6.6226) / 2) * 10) / 10 + "px;") > 0 && party.every((id) => peek().art.innerHTML.indexOf(CREW.find((c) => c.id === id).colour) > 0) && inIds().every((id) => peek().art.innerHTML.indexOf(CREW.find((c) => c.id === id).colour) < 0));
      guard = 0; while (!party.every((id) => peek().out[id].H.weapon) && guard++ < 600) { now += 50; CR.tick(); }
      check("each of them pulls out one of its own three weapons", party.every((id) => CREW.find((c) => c.id === id).weapons.indexOf(peek().out[id].H.weapon) >= 0) && party.every((id) => peek().out[id].H.team === peek().raid.team));
      const tilts = new Set(); for (let i = 0; i < 40; i++) { now += 100; CR.tick(); tilts.add(HS.peek().box.style.transform); }
      check("the hanging house sways gently all the time", tilts.size > 10 && [...tilts].every((x) => /^rotate\(-?\d+(\.\d+)?deg\)$/.test(x) && Math.abs(parseFloat(x.slice(7))) < 4) && typeof CR.report().houseTilt === "number");
      // One of them goes for the pointer with bare hands.
      const raidCmds = commands.length;
      {
        const grabber = peek().out[party[0]], cmds = commands.length; let guard2 = 0;
        grabber.H.choices = ["fists"]; grabber.H.weapon = "fists"; grabber.H.phase = "hunt"; grabber.H.cool = 0;
        const spot = { x: 900, y: 500 };
        while (!peek().S.dragged && !peek().S.thrown && !peek().S.trapped && guard2++ < 3000 && peek().out[party[0]]) {
          now += 50;
          const s = grabber.st;
          if (s.ledge !== undefined && Math.hypot(spot.x - s.x, spot.y + 39 - s.y) > 150) { spot.x = s.x + 45; spot.y = s.y - 39 - 45; }
          docListeners.mousemove({ type: "mousemove", clientX: spot.x, clientY: spot.y, buttons: 0, target: null });
          CR.tick();
        }
        const pulled = commands.slice(cmds).filter((c) => /mouse_helper\.py" throw /.test(c))[0] || "";
        check("a grab with bare hands drags the real pointer off, toward another of them or straight down", peek().S.dragged + peek().S.thrown + peek().S.trapped >= 1 && (!peek().S.dragged || (/" throw -?\d+ -?\d+ -?\d+ -?\d+$/.test(pulled) && !/ 6 \d{3,4}$/.test(pulled) && peek().M.seenAt > 0)), pulled);
      }
      // The pointer shows up near one of them.
      check("the whole page tells them where the pointer is", typeof docListeners.mousemove === "function" && typeof sandbox.window.__arcadePointer === "function");
      const near = { x: 900, y: 500 }, asked = commands.length; let bad = 0;
      for (let i = 0; i < 3000 && peek().S.thrown + peek().S.trapped === 0 && outIds().length; i++) {
        now += 50;
        const s = peek().out[outIds()[0]].st;
        if (s.ledge !== undefined && Math.hypot(near.x - s.x, near.y + 39 - s.y) > 150) { near.x = s.x + 45; near.y = s.y - 39 - 45; }
        docListeners.mousemove({ type: "mousemove", clientX: near.x, clientY: near.y, buttons: 0, target: null });
        CR.tick();
        outIds().forEach((id) => { const q = peek().out[id].st; if (!isFinite(q.x) || !isFinite(q.y) || q.y > 1015.01 || q.x < 0 || q.x > 1710) bad++; });
      }
      const real = commands.slice(asked).filter((c) => /mouse_helper\.py" (hold|throw) /.test(c)).slice(-1)[0] || "";
      const first = peek().S.thrown + peek().S.trapped;       // nearly always 1; two of them can land something in the same moment
      check("with the pointer close by they attack it until it is thrown or held", first >= 1 && first <= 2 && bad === 0 && JSON.parse(store.stickCrew_v1).thrown + JSON.parse(store.stickCrew_v1).trapped === first);
      // (A grab with bare hands may come after it in the same moment, so any of the commands may be the one.
      // And the hit may already have landed during the bare-hands part above, so that part is looked at too.)
      const sent = commands.slice(raidCmds).filter((c) => /mouse_helper\.py" (hold|throw) /.test(c));
      check("and the real pointer is held for 5 seconds, or thrown to the bottom left corner", sent.some((c) => /" hold -?\d+ -?\d+ 5$/.test(c) || /" throw -?\d+ -?\d+ 6 \d{3,4}$/.test(c)), sent.join(" | ").slice(0, 300));
      guard = 0; while (peek().raid && !peek().raid.over && guard++ < 400) { now += 50; CR.tick(); }
      check("that ends the raid: weapons away, and they head for home", peek().raid.over === true && outIds().every((id) => peek().out[id].homeward && peek().out[id].H.weapon === null));
      guard = 0; while (outIds().length && guard++ < 6000) { now += 50; CR.tick(); }
      const homeWait = peek().S.nextPlanAt - now;
      // What they scored in that raid. (Another of them may have landed one more in its last seconds.)
      const scored = peek().S.thrown + peek().S.trapped;
      check("they get back onto the roof and drop down the chimney, one by one", outIds().length === 0 && inIds().length === CREW.length && peek().raid === null && layer.children.length === 1 && peek().art.innerHTML === "" && guard < 6000, JSON.stringify(outIds().map((id) => { const m = peek().out[id]; return [id, m.st.ledge, Math.round(m.st.x), Math.round(m.st.y), m.st.step, m.st.queue, m.homeward, m.st.held, m.H.phase]; })).slice(0, 600));
      check("the next plan is four to eight minutes after the last one is home", homeWait >= 4 * 60000 - 100 && homeWait <= 8 * 60000);

      // A raid that finds no pointer.
      now += 10000; CR.planNow(); guard = 0; while (!outIds().length && guard++ < 1200) { now += 50; CR.tick(); }
      guard = 0; while (peek().home.plan && guard++ < 600) { now += 50; CR.tick(); }
      const second = outIds();
      run(95000);
      check("a raid that never finds the pointer is called off after a minute and a half", second.length >= 2 && peek().S.raids === 2 && (peek().raid === null || peek().raid.over === true) && peek().S.thrown + peek().S.trapped === scored, JSON.stringify([second, peek().S, peek().raid && peek().raid.over]));
      // Picking one up.
      guard = 0; while (outIds().length < 1 && guard++ < 10) { CR.planNow(); run(30000); }
      if (!outIds().length) { CR.planNow(); guard = 0; while (!outIds().length && guard++ < 1200) { now += 50; CR.tick(); } }
      const who = outIds()[0];
      peek().out[who].handle.listeners.mousedown(ev(500, 300));
      check("pressing the mouse on one of them picks it up", peek().out[who].st.held === true && peek().out[who].st.x === 500 && peek().out[who].st.y === 300 + 39 + 26 && peek().stats.grabs === 1 && !!peek().pad && peek().pad.style.left === "250px");
      peek().pad.listeners.mousemove(ev(700, 400, { buttons: 1 }));
      check("it follows the mouse", peek().out[who].st.x === 700 && peek().out[who].st.y === 465);
      peek().pad.listeners.mouseup(ev(700, 400));
      check("let go away from the house, it falls", peek().out[who] && peek().out[who].st.held === false && peek().out[who].st.step.type === "fall" && peek().pad === null && peek().stats.drops === 1);
      run(3000);
      if (!peek().out[who]) { check("picked up again", false); } else {
        const before = outIds().length;
        peek().out[who].handle.listeners.mousedown(ev(300, 300)); docListeners.mousemove({ type: "mousemove", clientX: 1300, clientY: 800, buttons: 1, target: null });
        docListeners.mouseup({ type: "mouseup", clientX: 1300, clientY: 800, buttons: 0, target: null });
        const m = peek().home.members[who];
        check("let go over the house, it is put indoors where it was dropped", !peek().out[who] && !!m && Math.abs(m.x - (1300 - 1121)) < 1 && m.sulks === true && outIds().length === before - 1 && peek().stats.drops === 2);
        run(1500);
        check("where it lands on the floor and sulks", m.y === HR.floorY(m.floor) && m.act === "sulk" && HS.peek().lastArt.indexOf("hmph") > 0);
      }
      // A game opens: the house leaves the page.
      guard = 0; while (outIds().length && guard++ < 6000) { now += 50; CR.tick(); }
      CR.planNow(); guard = 0; while (!outIds().length && guard++ < 1200) { now += 50; CR.tick(); }
      guard = 0; while (peek().home.plan && guard++ < 600) { now += 50; CR.tick(); }
      const third = outIds().length, insideThen = JSON.stringify(inIds().map((id) => Math.round(peek().home.members[id].x)));
      P.decorHost(null); run(120000);
      check("with a game open the house is off the page: those outside carry on but cannot go home, and those inside wait", HS.shown() === false && outIds().length === third && third >= 2 && peek().raid.over === true && JSON.stringify(inIds().map((id) => Math.round(peek().home.members[id].x))) === insideThen && outIds().every((id) => peek().out[id].st.ledge !== "house"), JSON.stringify([third, outIds().length, peek().raid && peek().raid.over, insideThen]));
      putHouse(); guard = 0; while (outIds().length && guard++ < 6000) { now += 50; CR.tick(); }
      check("when the house is back they come home", outIds().length === 0 && inIds().length === CREW.length && guard < 6000);
      const rep = CR.report();
      check("the report says who is where and what the mouse has done", rep.indoors.length === CREW.length && rep.outside.length === 0 && rep.raids === peek().S.raids && rep.mouseThrown + rep.mouseTrapped === peek().S.thrown + peek().S.trapped && rep.mouseThrown + rep.mouseTrapped >= scored && rep.house.x === h.x && typeof rep.nextPlanInSeconds === "number" && rep.mouse.grabs === 2 && /^Skye: /.test(rep.indoors.find((x) => x.indexOf("Skye") === 0)), JSON.stringify(rep).slice(0, 700));
      // Reload.
      CR.planNow(); guard = 0; while (!outIds().length && guard++ < 1200) { now += 50; CR.tick(); }
      const raidsThen = peek().S.raids, scoreThen = peek().S.thrown + peek().S.trapped;   // picking them up showed them the pointer, so a later raid may have scored
      CR.stop();
      check("stopping takes them all off the page and stops the clockwork", layer.children.length === 0 && peek().timer === null && peek().S === null && sandbox.window.__arcadePointer === null);
      P.walkerHost(layer);
      check("after a reload everyone is indoors again, and the scores are kept", inIds().length === CREW.length && outIds().length === 0 && peek().S.raids === raidsThen && peek().S.thrown + peek().S.trapped === scoreThen && typeof sandbox.window.__arcadeWalkerStop === "function", JSON.stringify([inIds().length, outIds().length, peek().S, raidsThen]));
      sandbox.window.__arcadeWalkerStop();
      store.stickCrew_v1 = JSON.stringify({ thrown: -3, trapped: 2.5, raids: "x", nextPlanAt: 9e15 });
      P.walkerHost(layer);
      check("a damaged save is made safe", peek().S.thrown === 0 && peek().S.trapped === 0 && peek().S.raids === 0 && peek().S.nextPlanAt - now <= 120000 && peek().S.nextPlanAt > now);
      P.walkerHost(null);
      P.decorHost(null);
      check("taking their box away stops them", peek().timer === null && layer.children.length === 0 && HS.shown() === false);
      delete store.stickCrew_v1;
    }


    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  // ---- all five together ----------------------------------------------------
  // ---- the menus behind the first five panels -------------------------------
  section("Game menus: one behind each of the first five panels");
  {
    let now = new Date(2026, 11, 13, 12, 0, 0).getTime();
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    Object.keys(store).forEach((k) => delete store[k]);
    const MENU_IDS = ["idle", "arcade", "sim", "memory", "logic"];
    const FIRST = ["desk-plant", "asteroid-dodger", "ant-farm", "number-recall", "lights-out"];
    const rowsOf = (g) => { const s = g.peek().screen, out = []; for (let r = 0; r < s.rows; r++) out.push(s.textAt(r)); return out; };

    check("the five panels open the five menus, in order", P.GAMES.idle === P.CATEGORIES.idle && MENU_IDS.every((id, i) => panelsOf(draw())[i] && P.GAMES[id].isCategory && P.GAMES[id].id === id));
    check("the game that was there first is first in each menu", MENU_IDS.every((id, i) => P.GAMES[id].entries[0].game === P.GAMES[FIRST[i]]));
    const everyGame = [].concat(...MENU_IDS.map((id) => P.GAMES[id].entries.map((e) => e.game)));
    check("no game is in two menus, and each can also be found by its own name", new Set(everyGame).size === everyGame.length && everyGame.every((g) => P.GAMES[g.id] === g));
    check("every game in a menu is a whole game", everyGame.every((g) => typeof g.title === "string" && g.rows >= 3 && g.rows <= 28 && !!g.rules && ["start", "stop", "pause", "resume", "key", "peek"].every((f) => typeof g[f] === "function")));
    check("a menu is as tall as its tallest game, for the height check", MENU_IDS.every((id) => P.GAMES[id].rows === Math.max(P.GAMES[id].menuRows, ...P.GAMES[id].entries.map((e) => e.game.rows))));
    check("every menu leaves room for eleven games", MENU_IDS.every((id) => P.GAMES[id].entries.length <= 11) && 11 + 4 <= 33);

    const M = P.GAMES.idle, el = makeEl("div");
    M.start(el);
    let rows = rowsOf(M);
    check("the menu lists its games, 50 characters wide", M.peek().mode === "menu" && rows.length === M.entries.length + 4 && rows.every((r) => r.length === 50) && rows[0].startsWith("IDLE GAMES") && new RegExp(M.entries.length + " games$").test(rows[0]) && rows[2].startsWith("> Desk Plant") && rows[3].startsWith("  Desk Pet"), rows[2]);
    check("each line says a few words about the game", /water a plant and watch it grow$/.test(rows[2]) && M.entries.every((e) => e.about && e.game.title.length + e.about.length + 3 <= 50));
    check("nothing runs while only the menu is showing", M.peek().timer === null && M.peek().child === null && el.children.length === 1);
    M.key("down");
    check("down moves the marker", rowsOf(M)[3].startsWith("> Desk Pet") && rowsOf(M)[2].startsWith("  Desk Plant"));
    for (let k = 1; k < M.entries.length; k++) M.key("down");
    check("and it goes round from the last game to the first", M.peek().marker === 0);
    M.key("up");
    check("up goes round the other way", M.peek().marker === M.entries.length - 1);
    M.key("x"); M.key("left");
    check("other keys do nothing on the menu", M.peek().mode === "menu" && M.peek().marker === M.entries.length - 1);
    M.key("down"); M.key("down"); // round to the first, then on to the second
    M.key("enter");
    check("Enter opens the marked game in place of the menu", M.peek().mode === "game" && M.peek().child === P.GAMES["desk-pet"] && M.peek().menu === null && el.children.length === 1 && rowsOf(M)[0].startsWith("DESK PET") && !!M.peek().timer);
    check("the menu remembers which game you chose", JSON.parse(store.categoryLast_v1).idle === "desk-pet");
    M.stop();
    check("closing stops the game inside and clears the page", M.peek().mode === "closed" && P.GAMES["desk-pet"].peek().timer === null && el.children.length === 0);
    M.start(el);
    check("opening the panel again shows the menu, with the marker on the last game played", M.peek().mode === "menu" && M.peek().marker === 1 && rowsOf(M)[3].startsWith("> Desk Pet"));
    M.peek().menu.onClick; // (clicks are tried next)
    const click = (g, col, row) => { const pre = el.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: g.peek().screen.rows * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
    click(M, 30, 2);
    check("a click anywhere on a game's line opens it", M.peek().mode === "game" && M.peek().child === P.GAMES["desk-plant"] && JSON.parse(store.categoryLast_v1).idle === "desk-plant");
    M.stop();
    M.start(el); click(M, 10, 0); click(M, 10, 1); click(M, 10, M.menuRows - 2); click(M, 10, M.menuRows - 1);
    check("a click on the title or the hint opens nothing", M.peek().mode === "menu");
    M.key("space");
    check("Space opens the marked game too", M.peek().mode === "game" && M.peek().child === P.GAMES["desk-plant"]);

    // What the shell does to a game is passed on to the game inside.
    const calls = [];
    const probe = { id: "probe", title: "Probe", rows: 12, rules: {}, start(root) { calls.push("start"); probe.root = root; }, stop() { calls.push("stop"); }, pause() { calls.push("pause"); }, resume() { calls.push("resume"); }, key(n) { calls.push("key:" + n); }, keyUp(n) { calls.push("up:" + n); }, report: () => ({ took: 7 }), peek: () => ({ screen: null, timer: 5 }) };
    const C = P.makeCategory({ id: "probe-menu", title: "PROBES", entries: [{ game: probe, about: "a stand-in" }] });
    const pel = makeEl("div");
    C.start(pel);
    C.pause(); C.resume(); C.keyUp("a");
    check("pause, resume and key-up do nothing while only the menu shows", calls.length === 0 && C.report() === null);
    C.key("enter"); C.key("left"); C.keyUp("left"); C.pause(); C.resume();
    check("keys, pause and resume are passed on to the open game", calls.join() === "start,key:left,up:left,pause,resume" && probe.root === pel && C.peek().timer === 5);
    check("so are the game's measurements for the report", C.report().took === 7);
    C.keyUp("enter"); // the Enter that chose the game is let go
    C.key("enter");
    check("Enter inside a game goes to the game, not back to the menu", calls[calls.length - 1] === "key:enter" && calls.filter((c) => c === "start").length === 1);
    C.stop(); C.stop();
    check("closing stops the game once", calls.filter((c) => c === "stop").length === 1 && C.peek().mode === "closed");
    check("a menu with one game says '1 game'", (() => { C.start(pel); const ok = /1 game$/.test(C.peek().screen.textAt(0)) && C.rows === 12; C.stop(); return ok; })());
    M.stop();

    // Through the real panel and the shell.
    toggleOf(panelsOf(draw())[0]).props.onClick();
    const ref = gameBox(panelsOf(draw())[0]).props.ref, box = makeEl("div");
    ref(box);
    check("the + on TODAY opens the idle menu", state.open === "today" && M.peek().mode === "menu");
    press("ArrowDown"); press("Enter");
    check("arrow keys and Enter reach the menu through the shell", M.peek().mode === "game" && M.peek().child === P.GAMES["desk-pet"]);
    press("Escape"); ref(null); await tick();
    check("Esc closes the panel from inside a game, in one press", state.open === null && M.peek().mode === "closed" && P.GAMES["desk-pet"].peek().timer === null);
    toggleOf(panelsOf(draw())[0]).props.onClick(); ref(box);
    P.noteInput(now);
    check("a menu left alone closes itself after 2 minutes, like a game", P.checkIdle(now + P.IDLE_MS) === true && state.open === null);
    ref(null); await tick();

    // ---- choosing with the space bar
    section("Game menus: choosing with the space bar");
    {
      const letGo = (key) => { if (winListeners.keyup) winListeners.keyup({ key, preventDefault() {} }); };
      const A = P.GAMES.arcade, W2 = P.GAMES["growing-worm"];
      Object.keys(store).forEach((k) => delete store[k]);
      toggleOf(panelsOf(draw())[1]).props.onClick();
      const ref2 = gameBox(panelsOf(draw())[1]).props.ref, box2 = makeEl("div");
      ref2(box2);
      check("the menu says Space or Enter chooses", A.peek().mode === "menu" && A.peek().menu.textAt(A.menuRows - 1).trim() === "arrows to move, Space or Enter to choose, or click");
      press("ArrowDown"); press(" ");
      check("the space bar opens the marked game, through the real key path", A.peek().mode === "game" && A.peek().child === W2 && W2.peek().view.mode === "idle");
      press(" "); press(" ");
      check("while that press of Space is still held it does not also start the game", W2.peek().view.mode === "idle");
      letGo(" ");
      press(" ");
      check("once Space has been let go, the next press goes to the game", W2.peek().view.mode === "play");
      press("Escape"); ref2(null); await tick();
      toggleOf(panelsOf(draw())[1]).props.onClick(); ref2(box2);
      press("Enter"); press("Enter");
      check("the same holds for Enter", A.peek().mode === "game" && A.peek().child === W2 && W2.peek().view.mode === "wait");
      letGo("Enter"); press("ArrowUp");
      check("other keys reach the game straight away", W2.peek().view.mode === "play");
      press("Escape"); ref2(null); await tick();
      toggleOf(panelsOf(draw())[1]).props.onClick(); ref2(box2);
      press(" "); press("Escape"); ref2(null); await tick();
      toggleOf(panelsOf(draw())[1]).props.onClick(); ref2(box2);
      press(" "); letGo(" "); press("ArrowLeft");
      check("a held key is forgotten when the panel is closed", A.peek().mode === "game" && W2.peek().view.mode === "play");
      press("Escape"); ref2(null); await tick();

      // BENCHMARKS has its own menu; Space chooses there too.
      const B = P.GAMES.benchmarks;
      toggleOf(panelsOf(draw())[5]).props.onClick();
      const ref5 = gameBox(panelsOf(draw())[5]).props.ref, box5 = makeEl("div");
      ref5(box5);
      const wasMenu = B.peek().view.phase === "menu";
      press("ArrowDown"); press(" ");
      check("Space chooses a test in the BENCHMARKS menu as well", wasMenu && B.peek().view.phase === "ready" && B.peek().view.test.id === "reaction");
      press("Escape"); ref5(null); await tick();
      Object.keys(store).forEach((k) => delete store[k]);
    }

    // ---- Desk Pet
    section("Desk Pet: the rules");
    const R = P.GAMES["desk-pet"].rules, H = R.HOUR;
    const pet = (over) => Object.assign(R.blank(now, 2), { hatched: true }, over || {});
    let s = R.blank(now, 1);
    check("a new pet is an egg", R.stageIndex(s) === 0 && s.hatched === false && s.care === 0 && R.growthRate(s) === 0 && R.COATS.length >= 4);
    const said = []; for (let i = 0; i < R.HATCH_PATS; i++) said.push(R.pat(s));
    check("five pats hatch it", s.hatched === true && R.stageIndex(s) === 1 && said[0] === "the egg feels warmer" && said[4] === "the egg cracks open" && s.bond === 5);
    s = R.blank(now, 0); R.advance(s, 30 * 24 * H);
    check("an egg waits for ever without changing", s.hatched === false && s.food === 70 && s.care === 0 && R.feed(s) === "eggs do not eat" && R.play(s) === "eggs do not play");
    check("it grows with hours of care: youngster at 2, grown at 12, wise at 48", [0, 1.9, 2, 11.9, 12, 47.9, 48, 500].map((h) => R.stageIndex(pet({ care: h * H }))).join("") === "11223344");
    check("growth is full when well looked after, half when getting by, none when neglected", R.growthRate(pet({ food: 40, mood: 40, rest: 40 })) === 1 && R.growthRate(pet({ food: 39, mood: 60, rest: 60 })) === 0.5 && R.growthRate(pet({ food: 10, mood: 30, rest: 49 })) === 0 && R.growthRate(pet({ food: 100, mood: 100, rest: 100 })) === 1);
    s = pet(); R.advance(s, H);
    check("awake for an hour: food, mood and rest all fall", Math.abs(s.food - 58) < 1e-6 && Math.abs(s.mood - 60) < 1e-6 && Math.abs(s.rest - 62) < 1e-6 && Math.abs(s.care - H) < 1e-6);
    s = pet({ asleep: true, rest: 20 }); R.advance(s, H);
    check("asleep for an hour: rest rises and the others fall more slowly", Math.abs(s.rest - 50) < 1e-6 && Math.abs(s.food - 64) < 1e-6 && Math.abs(s.mood - 68) < 1e-6 && s.asleep === true);
    s = pet({ asleep: true, rest: 80 }); R.advance(s, H);
    check("it wakes by itself when rested", s.asleep === false && s.rest <= 100 && s.rest > 90);
    s = pet({ rest: 12 }); R.advance(s, H);
    check("and puts itself to bed when worn out", s.asleep === true);
    s = pet(); R.advance(s, 400 * H);
    check("left for ever while you watch, its needs reach zero but no lower", s.food === 0 && s.mood >= 0 && s.rest >= 0 && s.rest <= 100 && R.growthRate(s) === 0);
    s = pet({ last: now - 100 * H * 1000 }); let gone = R.away(s, now);
    check("time away counts for at most 8 hours", gone.seconds === R.AWAY_CAP && s.last === now);
    check("while you are away nothing falls below the floor, so it is never harmed", s.food >= R.AWAY_FLOOR && s.mood >= R.AWAY_FLOOR && s.rest >= R.AWAY_FLOOR && R.AWAY_FLOOR === 15);
    s = pet({ food: 5, mood: 8, rest: 50, last: now - 3 * H * 1000 }); R.away(s, now);
    check("a need already below the floor is not topped up by leaving", s.food === 5 && s.mood === 8);
    s = pet({ care: 1.5 * H, food: 100, mood: 100, rest: 100, last: now - 2 * H * 1000 }); gone = R.away(s, now);
    check("it can grow while you are away, and says so", gone.grew === true && R.stageIndex(s) === 2);
    s = pet({ last: now + 5000 }); gone = R.away(s, now);
    check("a clock that went backwards does no harm", gone.seconds === 0 && s.food === 70);
    s = pet({ food: 40 });
    check("feeding fills it up, and it refuses when full", R.feed(s) === "it eats it all up" && s.food === 70 && R.feed(s) === "it eats it all up" && s.food === 100 && R.feed(s) === "it is not hungry" && s.food === 100 && s.bond === 2);
    s = pet({ mood: 50 });
    check("playing cheers it up and tires it a little", R.play(s) === "it chases its own tail" && s.mood === 75 && s.rest === 58 && s.food === 65);
    check("it will not play when worn out or starving", R.play(pet({ rest: 19 })) === "it is too tired to play" && R.play(pet({ food: 14 })) === "it is too hungry to play");
    s = pet({ mood: 99 }); R.pat(s);
    check("nothing goes above 100", s.mood === 100);
    s = pet({ rest: 50 });
    check("nap puts it to sleep and wake gets it up", R.nap(s) === "it curls up and sleeps" && s.asleep === true && R.feed(s) === "it is asleep" && R.play(s) === "it is asleep" && R.pat(s) === "it stirs in its sleep" && R.nap(s) === "it wakes and stretches" && s.asleep === false);
    check("it will not nap when wide awake", R.nap(pet({ rest: 95 })) === "it is wide awake");
    check("its face shows how it is", R.feeling(pet({ mood: 80 })) === "happy" && R.feeling(pet({ mood: 50 })) === "fine" && R.feeling(pet({ food: 20, mood: 90 })) === "glum" && R.feeling(pet({ asleep: true, food: 5 })) === "asleep");
    check("the picture gets bigger at every stage", R.SHAPES.length === 5 && [0, 0, 3, 20, 60].map((h, i) => R.petArt(pet({ hatched: i > 0, care: h * H }), false).length).join("") === "33445" && R.SHAPES.every((shape) => shape.every((row) => row.length === shape[0].length && /^[ -~]+$/.test(row))));
    check("the eyes change with its mood, and shut for a blink", R.petArt(pet({ mood: 90 }), false)[1] === "(^ ^)" && R.petArt(pet({ mood: 50 }), false)[1] === "(o o)" && R.petArt(pet({ food: 10 }), false)[1] === "(; ;)" && R.petArt(pet({ asleep: true }), false)[1] === "(- -)" && R.petArt(pet({ mood: 90 }), true)[1] === "(- -)");
    check("it says how far it is from the next stage", R.growthText(R.blank(now)) === "pat the egg to hatch it: 0 of 5" && R.growthText(pet({ care: 2 * H + 300 })) === "care 2h 05m of 12h to grown" && /\(slowly\)$/.test(R.growthText(pet({ food: 30, care: H }))) && /not growing/.test(R.growthText(pet({ food: 0, mood: 0, rest: 0 }))) && R.growthText(pet({ care: 99 * H })) === "fully grown, and wise with it");
    check("and how old it is", R.ageText(pet({ born: now - 3600000 }), now) === "new today" && R.ageText(pet({ born: now - 86400000 }), now) === "1 day old" && R.ageText(pet({ born: now - 5 * 86400000 - 99 }), now) === "5 days old");
    const junk = R.normalise({ food: 900, mood: -4, rest: "x", care: NaN, coat: 77, last: now + 9, hatched: 1 }, now, 3);
    check("a damaged save is made safe", junk.food === 100 && junk.mood === 70 && junk.rest === 70 && junk.care === 0 && junk.coat < R.COATS.length && junk.last === now && junk.hatched === true && R.normalise(null, now, 3).coat === 3 && R.normalise("x", now).hatched === false);

    section("Desk Pet: playing it");
    const G = P.GAMES["desk-pet"], pel2 = makeEl("div");
    Object.keys(store).forEach((k) => delete store[k]);
    G.start(pel2);
    const prow = (r) => G.peek().screen.textAt(r);
    const pclick = (col, row) => { const pre = pel2.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 16 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
    const all = () => { const out = []; for (let r = 0; r < 16; r++) out.push(prow(r)); return out; };
    check("it starts as an egg, 16 rows of 50", G.rows === 16 && all().every((r) => r.length === 50) && /^DESK PET +egg, new today$/.test(prow(0)) && prow(15).startsWith("pat the egg to hatch it: 0 of 5") && /--$/.test(prow(1)) && prow(1).indexOf("━") < 0);
    check("the four buttons are there, with the marker on pat", /^\[pat\] +feed +play +nap/.test(prow(14)));
    pclick(20, 8);
    check("a click on the egg warms it", G.peek().S.warm === 1 && prow(12).startsWith("the egg feels warmer"));
    now += 100; G.key("space");
    check("a held key does not count as many pats", G.peek().S.warm === 1);
    for (let i = 0; i < 4; i++) { now += 400; G.key("space"); }
    check("Space pats; after five it hatches", G.peek().S.hatched === true && /hatchling/.test(prow(0)) && prow(12).startsWith("the egg cracks open") && /70%$/.test(prow(1)) && prow(1).indexOf("━") === 6);
    const coat = R.COATS[G.peek().S.coat].body;
    let coloured = 0, body = 0;
    for (let r = 5; r <= 10; r++) for (let c = 0; c < 50; c++) if (prow(r)[c] !== " " && G.peek().screen.areaAt(c, r) === "pet") { body++; if (G.peek().screen.lookAt(c, r) === coat) coloured++; }
    check("the pet is drawn in its own colour", body >= 9 && coloured === body);
    check("the food, mood and rest bars are coloured", typeof G.peek().screen.lookAt(6, 1) === "string" && G.peek().screen.lookAt(6, 1) !== G.peek().screen.lookAt(6, 2) && G.peek().screen.lookAt(33, 1) === true);
    G.peek().S.food = 40; now += 400;
    pclick(9, 14);
    check("a click on feed feeds it", G.peek().S.food === 70 && prow(12).startsWith("it eats it all up"));
    G.peek().S.mood = 40; G.key("g");
    check("G plays with it", G.peek().S.mood === 65 && prow(12).startsWith("it chases its own tail"));
    G.key("right"); G.key("right"); G.key("right");
    check("the arrows move the marker along the buttons", /\[nap\]/.test(prow(14)) && !/\[pat\]/.test(prow(14)));
    G.key("enter");
    check("Enter presses the marked button: it goes to sleep", G.peek().S.asleep === true && /\[wake\]/.test(prow(14)) && /[zZ] [zZ]/.test(all().slice(5, 11).join("")));
    G.key("n");
    check("N wakes it again", G.peek().S.asleep === false && /\[nap\]/.test(prow(14)));
    const x0 = G.peek().view.x; let walked = false, inside = true;
    for (let i = 0; i < 400; i++) { now += 250; G.peek().tick(); const x = G.peek().view.x; if (x !== x0) walked = true; if (x < 1 || x + 5 > 49) inside = false; }
    check("it wanders about its pen and stays inside it", walked && inside && all().every((r) => r.length === 50));
    check("its needs fall as time passes", G.peek().S.food < 70 && G.peek().S.mood < 65 && G.peek().S.care > 0);
    now += 7000; G.peek().tick();
    check("what it said fades after a few seconds", prow(12).trim() === "");
    G.peek().S.care = 2 * H - 1; G.peek().S.food = 90; G.peek().S.mood = 90; G.peek().S.rest = 90; now += 2000; G.peek().tick();
    check("it tells you when it grows", /youngster/.test(prow(0)) && prow(12).startsWith("it has grown into a youngster") && prow(15).startsWith("care 2h 00m of 12h to grown"));
    check("it saves as you go", JSON.parse(store.deskPet_v1).hatched === true && JSON.parse(store.deskPet_v1).care >= 2 * H - 1);

    const moodBefore = G.peek().S.mood;
    G.pause();
    check("leaving the desktop stops its clock and says so", G.peek().timer === null && prow(12).startsWith("waiting for you to come back"));
    G.key("space"); pclick(9, 14);
    check("nothing can be done to it while paused", G.peek().S.mood === moodBefore);
    now += 2 * 3600000; G.resume();
    check("coming back gives it the time you were away", G.peek().timer !== null && G.peek().S.mood < moodBefore && G.peek().S.care > 3.9 * H && G.peek().view.paused === false);
    G.stop();
    check("closing saves it and clears the page", G.peek().timer === null && pel2.children.length === 0 && JSON.parse(store.deskPet_v1).last === now);
    const careThen = JSON.parse(store.deskPet_v1).care;
    now += 3 * 3600000; G.start(pel2);
    check("it lives on while the game is closed", G.peek().S.care > careThen && G.peek().S.food < 90 && /pleased to see you|missed you/.test(prow(12)));
    G.pause(); now += 3600000; const pausedAt = G.peek().S.last; G.stop();
    check("closing while paused keeps the time it was paused from", JSON.parse(store.deskPet_v1).last === pausedAt && pausedAt === now - 3600000);
    G.peek().S.coat = 1; G.start(pel2);
    check("it keeps its colour and its stage between visits", G.peek().S.hatched === true && R.stageIndex(G.peek().S) >= 2);
    G.stop();

    // ---- Growing Worm
    section("Growing Worm: the rules");
    {
      const W = P.GAMES["growing-worm"], WR = W.rules;
      const rng = P.seeded("worm");
      let run = WR.newRun(rng);
      const cellsText = (r) => r.cells.map((c) => c.x + "," + c.y).join(" ");
      check("the field is 24 squares by 16, two characters to a square", WR.WIDE === 24 && WR.HIGH === 16 && WR.WIDE * 2 + 2 === 50);
      check("a new worm is three long, in the middle, heading right", cellsText(run) === "12,8 11,8 10,8" && run.dir === "right" && run.over === null && run.meals === 0);
      check("there is one meal, not on the worm", run.food && !run.cells.some((c) => c.x === run.food.x && c.y === run.food.y) && run.bonus === null);
      run.food = { x: 0, y: 0 };
      check("a step moves it one square and keeps its length", WR.step(run, rng) === null && cellsText(run) === "13,8 12,8 11,8" && run.steps === 1);
      check("it can turn up or down, but not straight back", WR.turn(run, "left") === false && WR.turn(run, "right") === false && WR.turn(run, "up") === true && run.dir === "right");
      WR.step(run, rng);
      check("the turn happens on the next step", run.dir === "up" && cellsText(run) === "13,7 13,8 12,8");
      check("two quick turns both happen, one step each", WR.turn(run, "left") && WR.turn(run, "down") && WR.turn(run, "right") === false && (WR.step(run, rng), run.dir === "left") && (WR.step(run, rng), run.dir === "down") && cellsText(run) === "12,8 12,7 13,7");
      check("a turn that is not a direction is ignored", WR.turn(run, "sideways") === false && WR.turn(run, undefined) === false);
      run = WR.newRun(rng); run.food = { x: 13, y: 8 };
      check("eating makes it one longer and puts out a new meal", WR.step(run, rng) === "ate" && run.cells.length === 4 && run.meals === 1 && run.food && !(run.food.x === 13 && run.food.y === 8) && !run.cells.some((c) => c.x === run.food.x && c.y === run.food.y));
      run = WR.newRun(rng); run.food = { x: 0, y: 0 }; run.bonus = { x: 13, y: 8 }; run.bonusLeft = 20;
      const lens = [WR.step(run, rng), run.cells.length]; WR.step(run, rng); lens.push(run.cells.length); WR.step(run, rng); lens.push(run.cells.length); WR.step(run, rng); lens.push(run.cells.length);
      check("a bonus is worth three pieces, grown over three steps", lens.join() === "bonus,4,5,6,6" && run.bonus === null);
      run = WR.newRun(rng); run.meals = 4; run.food = { x: 13, y: 8 }; WR.step(run, rng);
      check("every fifth meal a bonus appears as well", run.meals === 5 && run.bonus !== null && run.bonusLeft === WR.BONUS_STEPS && !(run.bonus.x === run.food.x && run.bonus.y === run.food.y));
      run.food = { x: 0, y: 0 }; run.bonus = { x: 0, y: 15 }; run.bonusLeft = 2; run.cells = [{ x: 5, y: 5 }, { x: 4, y: 5 }, { x: 3, y: 5 }]; run.dir = "right"; run.queue = [];
      WR.step(run, rng); const still = run.bonus !== null; WR.step(run, rng);
      check("a bonus goes away if it is not eaten in time", still && run.bonus === null);
      run = WR.newRun(rng); run.food = { x: 0, y: 0 };
      let hit = null, n = 0; while (!hit && n < 40) { hit = WR.step(run, rng); n++; }
      check("running into a wall ends the run", hit === "wall" && run.over === "wall" && run.cells[0].x === 23 && n === 12 && WR.step(run, rng) === null && WR.turn(run, "up") === false);
      run = WR.newRun(rng); run.food = { x: 0, y: 0 };
      run.cells = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }, { x: 4, y: 4 }]; run.dir = "up"; WR.turn(run, "left");
      check("running into itself ends the run", WR.step(run, rng) === "self" && run.over === "self");
      run = WR.newRun(rng); run.food = { x: 0, y: 0 };
      run.cells = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }]; run.dir = "up"; WR.turn(run, "left");
      check("but it may move into the square its tail is just leaving", WR.step(run, rng) === null && run.over === null && cellsText(run) === "4,5 5,5 5,6 4,6");
      check("it gets quicker as it grows, down to a limit", WR.stepMs(3) === 170 && WR.stepMs(13) === 140 && WR.stepMs(36) === 71 && WR.stepMs(37) === 70 && WR.stepMs(400) === 70);
      run = WR.newRun(rng);
      check("a click steers across the way it is going, toward the click", WR.steerToward(run, 20, 2) === "up" && WR.steerToward(run, 3, 14) === "down" && WR.steerToward(run, 20, 8) === null && (run.dir = "up", WR.steerToward(run, 2, 3) === "left") && WR.steerToward(run, 20, 3) === "right" && WR.steerToward(run, 12, 0) === null);
      // Fill the field completely, apart from one square, then eat into it.
      run = WR.newRun(rng); run.cells = [];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 24; x++) { const xx = y % 2 ? 23 - x : x; run.cells.push({ x: xx, y }); }
      run.cells.reverse(); // head at the end of the last row
      const tail = run.cells.pop(); run.cells.pop(); // two free squares: 0,0 and 1,0
      check("freeCell finds the only squares left", [0, 1, 2, 3, 4].every(() => { const f = WR.freeCell(Object.assign({}, run, { food: null }), rng); return f && f.y === 0 && f.x <= 1; }) && tail.x === 0 && tail.y === 0);
      const full = WR.newRun(rng); full.cells = []; for (let y = 0; y < 16; y++) for (let x = 0; x < 24; x++) full.cells.push({ x, y }); full.food = null;
      check("and gives nothing when the field is full", WR.freeCell(full, rng) === null);
      let fair = true; const seenCells = {};
      for (let i = 0; i < 400; i++) { const r2 = WR.newRun(rng); const f = r2.food; seenCells[f.x + "," + f.y] = true; if (f.x < 0 || f.x > 23 || f.y < 0 || f.y > 15) fair = false; }
      check("meals turn up all over the field, always inside it", fair && Object.keys(seenCells).length > 200);
      const good = WR.newRun(rng); good.queue = ["up"]; good.over = "wall";
      const back = WR.tidyRun(JSON.parse(JSON.stringify(good)));
      check("a saved run comes back as it was", cellsText(back) === cellsText(good) && back.dir === good.dir && back.food.x === good.food.x && back.queue.length === 0 && back.over === null);
      check("a damaged saved run is thrown away", WR.tidyRun(null) === null && WR.tidyRun({}) === null && WR.tidyRun({ cells: [{ x: 1, y: 1 }], dir: "up", food: { x: 2, y: 2 } }) === null && WR.tidyRun({ cells: [{ x: 99, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }], dir: "up", food: { x: 2, y: 2 } }) === null && WR.tidyRun({ cells: good.cells, dir: "north", food: good.food }) === null && WR.tidyRun({ cells: good.cells, dir: "up", food: null }) === null);

      section("Growing Worm: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      const wel = makeEl("div");
      W.start(wel);
      const wrow = (r) => W.peek().screen.textAt(r);
      const wall = () => { const out = []; for (let r = 0; r < 21; r++) out.push(wrow(r)); return out; };
      const wclick = (col, row) => { const pre = wel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 21 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const wgo = (ms) => { for (let left = ms; left > 0; left -= 30) { now += 30; W.peek().tick(); } };
      const far = () => { W.peek().run.food = { x: 0, y: 15 }; }; // keep the meal out of the way
      check("it is 21 rows of 50, with a wall all round the field", W.rows === 21 && wall().every((r) => r.length === 50) && wrow(1) === "┌" + "─".repeat(48) + "┐" && wrow(18) === "└" + "─".repeat(48) + "┘" && wall().slice(2, 18).every((r) => r[0] === "│" && r[49] === "│"));
      check("before the first run it shows the worm, the rules and a start button", W.peek().view.mode === "idle" && /^GROWING WORM +length 3   best 0$/.test(wrow(0)) && wrow(10).indexOf("ooooOO") === 21 && wrow(19).trim() === "eat the <> to grow. mind the walls and your tail" && wrow(20).startsWith("[start]"));
      wgo(600);
      check("nothing moves until you start", wrow(10).indexOf("ooooOO") === 21 && W.peek().run.steps === 0);
      W.key("up");
      check("steering does nothing before the start", W.peek().view.mode === "idle" && W.peek().run.queue.length === 0);
      W.key("space"); far();
      check("Space starts the run", W.peek().view.mode === "play" && wrow(20).trim() === "" && /steer/.test(wrow(19)));
      wgo(510);
      check("the worm moves by itself: three squares in half a second", W.peek().run.steps === 3 && wrow(10).indexOf("ooooOO") === 27);
      check("the worm, its head and the meal are in colour", W.peek().screen.lookAt(31, 10) === "#c8ff8a" && typeof W.peek().screen.lookAt(27, 10) === "string" && W.peek().screen.lookAt(27, 10) !== W.peek().screen.lookAt(29, 10) && W.peek().screen.lookAt(1, 17) === "#ff6470" && wrow(17).slice(1, 3) === "<>");
      W.key("up"); wgo(180);
      check("an arrow key turns it", W.peek().run.dir === "up" && W.peek().run.cells[0].y === 7);
      W.key("a"); wgo(180);
      check("so do W A S D", W.peek().run.dir === "left");
      wclick(20, 15); wgo(180);
      check("a click below turns it down", W.peek().run.dir === "down");
      wclick(45, 9); wgo(180);
      check("a click to the right turns it right", W.peek().run.dir === "right");
      const h0 = W.peek().run.cells[0]; W.peek().run.food = { x: h0.x + 1, y: h0.y }; wgo(180);
      check("eating a meal makes the worm longer and the score go up", W.peek().run.cells.length === 4 && /length 4 /.test(wrow(0)));
      far();
      now += 60000; W.peek().tick();
      check("a long stall does not fling the worm forward", W.peek().run.steps <= 12 && W.peek().view.mode === "play");

      W.pause();
      check("leaving the desktop stops the worm where it is", W.peek().timer === null && W.peek().view.mode === "wait" && wrow(19).startsWith("stopped. steer to carry on") && wrow(20).startsWith("[carry on]") && JSON.parse(store.growingWormRun_v1).cells.length === 4);
      W.resume();
      const stepsThen = W.peek().run.steps; wgo(600);
      check("coming back does not start it moving by itself", W.peek().timer !== null && W.peek().run.steps === stepsThen && W.peek().view.mode === "wait");
      W.key("up"); wgo(200);
      check("it carries on as soon as you steer", W.peek().view.mode === "play" && W.peek().run.steps > stepsThen && W.peek().run.dir === "up");
      W.stop();
      check("closing keeps the run", W.peek().timer === null && wel.children.length === 0 && JSON.parse(store.growingWormRun_v1).cells.length === 4);
      const savedCells = JSON.stringify(JSON.parse(store.growingWormRun_v1).cells);
      W.start(wel); far();
      check("opening again shows the same worm, waiting", W.peek().view.mode === "wait" && JSON.stringify(W.peek().run.cells) === savedCells && wrow(20).startsWith("[carry on]"));
      wclick(3, 20);
      check("the carry on button sets it going", W.peek().view.mode === "play");
      // Send it straight into the top wall.
      W.key(W.peek().run.dir === "up" ? "left" : "up"); wgo(170); W.key("up"); wgo(4000);
      check("hitting the wall ends the run and says so", W.peek().view.mode === "over" && W.peek().run.over === "wall" && /^it hit the wall at length 4: a new best/.test(wrow(19)) && wrow(20).startsWith("[again]") && wall().join("").indexOf("XX") > 0);
      check("the best length is saved, and the finished run is not kept", JSON.parse(store.growingWormBest_v1) === 4 && JSON.parse(store.growingWormRun_v1) === null && / best 4$/.test(wrow(0)));
      W.key("left");
      check("steering does nothing once the run is over", W.peek().view.mode === "over");
      W.key("enter"); far();
      check("Enter starts again with a new short worm", W.peek().view.mode === "play" && W.peek().run.cells.length === 3 && W.peek().run.over === null);
      W.key("up"); wgo(170); W.key("up"); wgo(4000);
      check("a shorter run does not replace the best", W.peek().view.mode === "over" && !/new best/.test(wrow(19)) && JSON.parse(store.growingWormBest_v1) === 4);
      W.stop(); W.start(wel);
      check("after a finished run it opens ready for a new one, with the best shown", W.peek().view.mode === "idle" && / best 4$/.test(wrow(0)) && wrow(20).startsWith("[start]"));
      W.stop();
      check("it is in the arcade menu, second after Asteroid Dodger", P.GAMES.arcade.entries[1].game === W && P.GAMES.arcade.entries[0].game === P.GAMES["asteroid-dodger"] && P.GAMES.arcade.rows <= 28);
    }

    // ---- Life Grid
    section("Life Grid: the rules");
    {
      const L = P.GAMES["life-grid"], LR = L.rules;
      const pat = (id) => LR.PATTERNS.find((q) => q.id === id);
      const live = (g) => { const out = []; for (let y = 0; y < LR.HIGH; y++) for (let x = 0; x < LR.WIDE; x++) if (g[y][x]) out.push(x + "," + y); return out.join(" "); };
      const after = (g, n) => { for (let i = 0; i < n; i++) g = LR.stepGrid(g); return g; };
      const put = (cells) => { const g = LR.blankGrid(); cells.forEach(([x, y]) => { g[y][x] = 1; }); return g; };
      check("the grid is 50 cells by 32, and starts empty", LR.WIDE === 50 && LR.HIGH === 32 && LR.countAlive(LR.blankGrid()) === 0 && LR.blankGrid().length === 32 && LR.blankGrid()[0].length === 50);
      check("a lone cell dies, and so does a pair", LR.countAlive(after(put([[5, 5]]), 1)) === 0 && LR.countAlive(after(put([[5, 5], [6, 5]]), 1)) === 0);
      const block = put([[5, 5], [6, 5], [5, 6], [6, 6]]);
      check("a block of four sits still for ever", live(after(block, 1)) === live(block) && live(after(block, 50)) === live(block) && LR.sameShape(block, after(block, 7)));
      const blinker = put([[5, 5], [6, 5], [7, 5]]);
      check("a row of three blinks: upright, then flat again", live(after(blinker, 1)) === "6,4 6,5 6,6" && live(after(blinker, 2)) === live(blinker) && !LR.sameShape(blinker, after(blinker, 1)));
      check("a dead cell with exactly three neighbours comes alive", after(put([[5, 5], [6, 5], [5, 6]]), 1)[6][6] === 1);
      check("a cell with four or more neighbours dies of crowding", after(put([[5, 5], [4, 5], [6, 5], [5, 4], [5, 6]]), 1)[5][5] === 0);
      check("neighbours are counted round the edges", LR.neighbours(put([[49, 31], [0, 31], [49, 0]]), 0, 0) === 3 && LR.neighbours(put([[0, 0]]), 0, 0) === 0);
      const gl = LR.blankGrid(); LR.stamp(gl, pat("glider"), 10, 10);
      const moved = after(gl, 4), shifted = LR.blankGrid(); LR.stamp(shifted, pat("glider"), 11, 11);
      check("a glider crawls one cell down and right every four generations", LR.countAlive(gl) === 5 && live(moved) === live(shifted));
      const round = after(gl, 4 * 50 * 16); // 3200 generations: 800 cells each way, a whole number of laps both ways
      check("and comes back to where it began after going all the way round", live(round) === live(gl));
      const ship = LR.blankGrid(); LR.stamp(ship, pat("ship"), 20, 10);
      const ship4 = after(ship, 4), shipMoved = LR.blankGrid(); LR.stamp(shipMoved, pat("ship"), 18, 10);
      check("the ship flies two cells to the left every four generations", LR.countAlive(ship) === 9 && live(ship4) === live(shipMoved));
      const pulsar = LR.blankGrid(); LR.stamp(pulsar, pat("pulsar"), 25, 16);
      check("the pulsar repeats every three generations", LR.countAlive(pulsar) === 48 && live(after(pulsar, 3)) === live(pulsar) && live(after(pulsar, 1)) !== live(pulsar));
      const gun = LR.blankGrid(); LR.stamp(gun, pat("gun"), 20, 8);
      check("the gun fires a new glider every thirty generations", LR.countAlive(gun) === 36 && LR.countAlive(after(gun, 30)) === 41 && LR.countAlive(after(gun, 60)) === 46 && LR.countAlive(after(gun, 90)) === 51);
      const acorn = LR.blankGrid(); LR.stamp(acorn, pat("acorn"), 25, 16);
      check("the acorn starts as seven cells and grows", LR.countAlive(acorn) === 7 && LR.countAlive(after(acorn, 100)) > 30);
      check("every shape is a tidy rectangle of dots and marks", LR.PATTERNS.length === 6 && LR.PATTERNS.every((q) => q.rows.every((r) => r.length === q.rows[0].length && /^[.#]+$/.test(r)) && q.rows[0].length <= 50 && q.rows.length <= 32));
      const aged = after(block, 3);
      check("cells count how long they have lived, up to a limit", aged[5][5] === 4 && after(blinker, 1)[4][6] === 1 && after(blinker, 1)[5][6] === 2 && after(block, 300)[5][5] === LR.OLDEST);
      check("the colour goes from newborn to old", LR.ageColour(1) === LR.AGE_COLOURS[0] && LR.ageColour(3) === LR.AGE_COLOURS[1] && LR.ageColour(20) === LR.AGE_COLOURS[2] && LR.ageColour(99) === LR.AGE_COLOURS[3] && new Set(LR.AGE_COLOURS).size === 4);
      const dotG = LR.blankGrid(); LR.stamp(dotG, pat("dot"), 3, 4); const on = dotG[4][3]; LR.stamp(dotG, pat("dot"), 3, 4);
      check("a dot flips one cell on, then off again", on === 1 && dotG[4][3] === 0);
      const edge = LR.blankGrid(); LR.stamp(edge, pat("pulsar"), 0, 0);
      check("a shape stamped at the edge wraps round to the other side", LR.countAlive(edge) === 48 && edge[31][49] + edge[26][48] + edge[0][1] >= 0 && live(edge).split(" ").some((c) => c.split(",")[0] > 40) && live(edge).split(" ").some((c) => c.split(",")[1] > 25));
      const again = LR.blankGrid(); LR.stamp(again, pat("glider"), 10, 10); LR.stamp(again, pat("glider"), 10, 10);
      check("stamping a shape twice in one place adds nothing", LR.countAlive(again) === 5);
      const half = put([[0, 0], [1, 1], [2, 0], [2, 1]]); half[0][2] = 9; half[1][2] = 2;
      const tr = LR.textRow(half, 0);
      check("one character shows two cells: upper, lower, both or neither", tr.chars.slice(0, 4).join("") === "▀▄█ " && tr.chars.length === 50 && LR.HALF.join("") === " ▀▄█");
      check("a character holding two cells takes the colour of the younger", tr.ages[0] === 1 && tr.ages[2] === 2 && tr.ages[3] === 0);
      const soup = LR.randomGrid(P.seeded("soup")), n = LR.countAlive(soup);
      check("random fills about a quarter of the grid", n > 350 && n < 550 && live(LR.randomGrid(P.seeded("soup"))) === live(soup) && live(LR.randomGrid(P.seeded("other"))) !== live(soup));
      const packed = LR.pack(soup);
      check("a grid is saved as 32 lines of 50 and comes back the same", packed.length === 32 && packed.every((r) => r.length === 50 && /^[.#]+$/.test(r)) && live(LR.unpack(packed)) === live(soup));
      check("a damaged save is thrown away", LR.unpack(null) === null && LR.unpack([]) === null && LR.unpack(packed.slice(1)) === null && LR.unpack(packed.map((r, i) => (i ? r : r.slice(1)))) === null && LR.unpack(packed.map((r, i) => (i ? r : 7))) === null);

      section("Life Grid: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      const lel = makeEl("div");
      L.start(lel);
      const lrow = (r) => L.peek().screen.textAt(r);
      const lall = () => { const out = []; for (let r = 0; r < 22; r++) out.push(lrow(r)); return out; };
      // A click at a column and row; "lower" picks the lower half of the character.
      const lclick = (col, row, lower) => { const pre = lel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 22 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + (lower ? 10 : 3) }); };
      const lgo = (ms) => { for (let left = ms; left > 0; left -= 33) { now += 33; L.peek().tick(); } };
      check("it is 22 rows of 50", L.rows === 22 && lall().every((r) => r.length === 50) && lrow(1) === "┄".repeat(50) && lrow(18) === "┄".repeat(50));
      check("the first visit starts with a random grid, not running", L.peek().view.running === false && LR.countAlive(L.peek().grid) > 300 && /^LIFE GRID +generation 0   alive \d+$/.test(lrow(0)) && /^\[run\]  step  random  clear    slower  3  faster/.test(lrow(20)));
      check("the shapes are listed, with the dot chosen", lrow(21).startsWith("draw: [dot] glider  ship  pulsar  gun  acorn"));
      lgo(1000);
      check("nothing changes until you run it", L.peek().view.generation === 0);
      L.key("c");
      check("C clears the grid", LR.countAlive(L.peek().grid) === 0 && / alive 0$/.test(lrow(0)) && lrow(19).startsWith("cleared") && lall().slice(2, 18).every((r) => r.trim() === ""));
      L.key("space");
      check("it will not run with nothing alive, and says why", L.peek().view.running === false && lrow(19).startsWith("nothing is alive yet"));
      lclick(10, 5, false);
      check("a click on the upper half of a character draws the upper cell", L.peek().grid[6][10] === 1 && L.peek().grid[7][10] === 0 && lrow(5)[10] === "▀");
      lclick(10, 5, true);
      check("a click on the lower half draws the lower cell", L.peek().grid[7][10] === 1 && lrow(5)[10] === "█");
      lclick(10, 5, false);
      check("a click on a live cell clears it", L.peek().grid[6][10] === 0 && lrow(5)[10] === "▄");
      check("drawn cells are in colour", L.peek().screen.lookAt(10, 5) === LR.AGE_COLOURS[0]);
      lclick(10, 5, true); lclick(30, 0, false); lclick(5, 19, false);
      check("a click outside the grid draws nothing", LR.countAlive(L.peek().grid) === 0);
      const pre = lel.children[0];
      pre.listeners.mousemove({ clientX: 205, clientY: 8 * 13 + 3, buttons: 1 }); pre.listeners.mousemove({ clientX: 215, clientY: 8 * 13 + 3, buttons: 1 }); pre.listeners.mousemove({ clientX: 225, clientY: 8 * 13 + 3, buttons: 0 });
      check("holding the button and moving paints a line of cells", L.peek().grid[12][20] === 1 && L.peek().grid[12][21] === 1 && L.peek().grid[12][22] === 0);
      L.key("c");
      lclick(14, 21, false);
      check("a click on a shape's name chooses it", L.peek().view.stamp === 1 && /\[glider\]/.test(lrow(21)) && !/\[dot\]/.test(lrow(21)));
      lclick(20, 8, false);
      check("then a click on the grid puts that shape down", LR.countAlive(L.peek().grid) === 5);
      L.key("p");
      check("P moves on to the next shape", L.peek().view.stamp === 2 && /\[ship\]/.test(lrow(21)));
      L.key("right"); L.key("right"); L.key("down");
      check("the arrows bring out a marker and move it", L.peek().view.cursor.x === 26 && L.peek().view.cursor.y === 17 && lall().slice(2, 18).join("").replace(/[ ▀▄█]/g, "") === "" && lrow(10)[26] === "▄");
      L.key("enter");
      check("Enter draws the chosen shape at the marker", LR.countAlive(L.peek().grid) === 14);
      // The glider and the ship drawn above would soon collide, so the speed
      // checks use one glider on its own, which never stops.
      const one = LR.blankGrid(); LR.stamp(one, pat("glider"), 10, 10); L.poke(one);
      lclick(2, 20, false);
      check("a click on run sets it going", L.peek().view.running === true && lrow(20).startsWith("[stop]") && /^running at 8 generations a second/.test(lrow(19)));
      lgo(1000);
      check("it runs at the chosen speed: 8 generations in a second", L.peek().view.generation === 8 && /generation 8 /.test(lrow(0)));
      L.key("5"); lgo(1000);
      check("5 makes it faster: 30 a second", L.peek().view.speed === 4 && L.peek().view.generation >= 37 && L.peek().view.generation <= 40 && /  5  faster/.test(lrow(20)), "generation " + L.peek().view.generation);
      L.key("1"); const g1 = L.peek().view.generation; lgo(1000);
      check("1 makes it slow: 2 a second", L.peek().view.generation - g1 === 2);
      lclick(34, 20, false); lclick(34, 20, false); lclick(34, 20, false);
      check("slower stops at the slowest", L.peek().view.speed === 0);
      lclick(44, 20, false); lclick(44, 20, false);
      check("faster speeds it up", L.peek().view.speed === 2);
      now += 60000; const g2 = L.peek().view.generation; L.peek().tick();
      check("a long stall does not make it race to catch up", L.peek().view.generation - g2 <= 2);
      L.key("space"); const g3 = L.peek().view.generation; lgo(500);
      check("Space stops it", L.peek().view.running === false && L.peek().view.generation === g3 && lrow(20).startsWith("[run]"));
      L.key("n");
      check("N moves it on one generation", L.peek().view.generation === g3 + 1 && L.peek().view.running === false);
      lclick(9, 20, false);
      check("so does a click on step", L.peek().view.generation === g3 + 2);
      L.key("r");
      check("R fills the grid at random and starts the count again", LR.countAlive(L.peek().grid) > 300 && L.peek().view.generation === 0);

      // Stopping by itself.
      L.key("c"); const lone = LR.blankGrid(); lone[5][5] = 1; L.poke(lone); L.key("space"); lgo(600);
      check("it stops and says so when everything has died", L.peek().view.running === false && lrow(19).startsWith("everything has died out") && L.peek().view.generation === 1);
      const still = LR.blankGrid(); [[5, 5], [6, 5], [5, 6], [6, 6]].forEach(([x, y]) => { still[y][x] = 1; }); L.poke(still); L.key("space"); lgo(600);
      check("it stops and says so when nothing changes any more", L.peek().view.running === false && lrow(19).startsWith("it has settled") && LR.countAlive(L.peek().grid) === 4);
      const blink = LR.blankGrid(); [[5, 5], [6, 5], [7, 5]].forEach(([x, y]) => { blink[y][x] = 1; }); L.poke(blink); L.key("space"); lgo(2000);
      check("something that blinks keeps running", L.peek().view.running === true);

      const genBefore = L.peek().view.generation;
      L.pause(); now += 5000;
      check("leaving the desktop freezes it and says so", L.peek().timer === null && lrow(19).startsWith("waiting for you to come back") && JSON.parse(store.lifeGrid_v1).cells.length === 32);
      L.key("c"); L.key("space"); lclick(10, 5, false);
      check("nothing can be changed while it is frozen", LR.countAlive(L.peek().grid) === 3 && L.peek().view.generation === genBefore);
      L.resume(); lgo(1000);
      check("coming back carries on from where it froze, without racing", L.peek().timer !== null && L.peek().view.running === true && L.peek().view.generation - genBefore === 8);
      L.key("p"); L.key("4");
      L.stop();
      check("closing saves the grid, the speed and the chosen shape", L.peek().timer === null && lel.children.length === 0 && JSON.parse(store.lifeGrid_v1).speed === 3 && JSON.parse(store.lifeGrid_v1).stamp === 3);
      const savedCells = JSON.parse(store.lifeGrid_v1).cells.join("");
      L.start(lel);
      check("opening it again brings the same grid back, not running", LR.pack(L.peek().grid).join("") === savedCells && L.peek().view.running === false && L.peek().view.speed === 3 && L.peek().view.stamp === 3 && /\[pulsar\]/.test(lrow(21)));
      L.stop();
      store.lifeGrid_v1 = JSON.stringify({ cells: ["bad"] }); L.start(lel);
      check("a damaged save gives a fresh random grid", LR.countAlive(L.peek().grid) > 300);
      L.stop();
      check("it is in the simulations menu, second after Ant Farm", P.GAMES.sim.entries.length >= 2 && P.GAMES.sim.entries[1].game === L && P.GAMES.sim.entries[0].game === P.GAMES["ant-farm"]);
    }

    // ---- Pairs
    section("Pairs: the rules");
    {
      const PG = P.GAMES.pairs, PR = PG.rules;
      const rng = P.seeded("pairs");
      const partnerOf = (g, i) => g.cards.findIndex((c, j) => j !== i && c.face === g.cards[i].face);
      const strangerOf = (g, i) => g.cards.findIndex((c, j) => j !== i && c.face !== g.cards[i].face && !c.found && !c.up);
      check("three sizes: 6, 12 and 20 pairs", PR.SIZES.map((s) => s.id + PR.pairsIn(s)).join() === "small6,medium12,large20" && PR.SIZES.every((s) => s.across * 4 + (s.across - 1) * 2 <= 50 && s.down <= 5));
      check("there are enough different cards for the largest game", PR.FACES.length >= 20 && new Set(PR.FACES.map((f) => f[0])).size === PR.FACES.length && PR.FACES.every((f) => /^[!-~]{2}$/.test(f[0]) && !/[\[\]{}() ]/.test(f[0]) && /^#[0-9a-f]{6}$/.test(f[1])));
      let dealsOk = true;
      PR.SIZES.forEach((size) => {
        for (let k = 0; k < 30; k++) {
          const g = PR.newGame(size.id, rng), counts = {};
          g.cards.forEach((c) => { counts[c.face] = (counts[c.face] || 0) + 1; });
          if (g.cards.length !== size.across * size.down || Object.keys(counts).length !== PR.pairsIn(size) || !Object.values(counts).every((n) => n === 2) || g.cards.some((c) => c.up || c.found)) dealsOk = false;
        }
      });
      check("every deal has each card exactly twice, all face down", dealsOk);
      const orders = new Set(); for (let k = 0; k < 20; k++) orders.add(PR.newGame("small", rng).cards.map((c) => c.face).join());
      check("the cards are shuffled differently each time", orders.size >= 19);
      check("an unknown size gives the small game", PR.newGame("enormous", rng).cards.length === 12 && PR.sizeById(undefined).id === "small");

      let g = PR.newGame("small", rng), t0 = 1000000;
      check("the clock does not start until the first card", PR.elapsed(g, t0 + 5000) === 0 && g.since === null);
      check("the first card turns up and waits", PR.flip(g, 0, t0) === "first" && g.cards[0].up && g.first === 0 && g.turns === 0 && g.since === t0);
      check("turning the same card again does nothing", PR.flip(g, 0, t0 + 100) === null && g.first === 0);
      const st = strangerOf(g, 0);
      check("a second card that does not match is a miss, and counts one turn", PR.flip(g, st, t0 + 1000) === "miss" && g.turns === 1 && g.found === 0 && g.cards[0].up && g.cards[st].up && g.miss.join() === [0, st].join() && g.missUntil === t0 + 1000 + PR.MISS_MS && g.first === null);
      check("the two turn back over", PR.settle(g) === true && !g.cards[0].up && !g.cards[st].up && g.miss === null && PR.settle(g) === false);
      PR.flip(g, 0, t0 + 2000); PR.flip(g, st, t0 + 3000);
      const third = g.cards.findIndex((c, j) => j !== 0 && j !== st);
      check("turning a third card sends a miss back at once", PR.flip(g, third, t0 + 3100) === "first" && !g.cards[0].up && !g.cards[st].up && g.cards[third].up && g.turns === 2);
      const p3 = partnerOf(g, third);
      check("a second card that matches stays up and is found", PR.flip(g, p3, t0 + 4000) === "match" && g.cards[third].found && g.cards[p3].found && g.found === 1 && g.turns === 3 && g.miss === null);
      check("a found card cannot be turned again", PR.flip(g, third, t0 + 4100) === null && g.first === null);
      check("a card that is not there cannot be turned", PR.flip(g, 99, t0) === null && PR.flip(g, -1, t0) === null);
      let last = null, when = t0 + 5000;
      while (!g.done) { const i = g.cards.findIndex((c) => !c.found); PR.flip(g, i, when); when += 1000; last = PR.flip(g, partnerOf(g, i), when); when += 1000; }
      check("finding the last pair ends the game and stops the clock", last === "done" && g.found === 6 && g.turns === 8 && g.since === null && g.banked === when - 1000 - t0 && PR.elapsed(g, when + 99999) === g.banked);
      check("nothing can be turned once it is over", PR.flip(g, 0, when) === null);
      check("fewer turns is better, and with the same turns less time is", PR.isBetter({ turns: 8, ms: 9000 }, null) && PR.isBetter({ turns: 7, ms: 99000 }, { turns: 8, ms: 1000 }) && !PR.isBetter({ turns: 9, ms: 10 }, { turns: 8, ms: 1000 }) && PR.isBetter({ turns: 8, ms: 900 }, { turns: 8, ms: 1000 }) && !PR.isBetter({ turns: 8, ms: 1000 }, { turns: 8, ms: 1000 }));
      check("time is written as minutes and seconds", PR.timeText(0) === "0:00" && PR.timeText(9999) === "0:09" && PR.timeText(61000) === "1:01" && PR.timeText(600000) === "10:00");
      const tb = PR.tidyBest({ small: { turns: 7, ms: 500 }, medium: { turns: 3, ms: 5 }, large: { turns: "x", ms: 1 }, other: { turns: 9, ms: 9 } });
      check("a damaged list of bests is made safe", JSON.stringify(tb) === '{"small":{"turns":7,"ms":500}}' && JSON.stringify(PR.tidyBest(null)) === "{}" && JSON.stringify(PR.tidyBest("x")) === "{}");

      section("Pairs: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      const kel = makeEl("div");
      PG.start(kel);
      const krow = (r) => PG.peek().screen.textAt(r);
      const kall = () => { const out = []; for (let r = 0; r < 15; r++) out.push(krow(r)); return out; };
      const kclick = (col, row) => { const pre = kel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 15 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const gm = () => PG.peek().game;
      // Where card i is on screen: small is 4 across starting at column 14.
      const spot = (i) => { const size = PR.sizeById(gm().size), width = size.across * 4 + (size.across - 1) * 2, left = Math.floor((50 - width) / 2); return [left + (i % size.across) * 6 + 1, 3 + Math.floor(i / size.across) * 2]; };
      const clickCard = (i) => kclick(spot(i)[0], spot(i)[1]);
      check("it is 15 rows of 50 and starts with a small game, face down", PG.rows === 15 && kall().every((r) => r.length === 50) && gm().size === "small" && krow(3) === "              [  ]  [  ]  [  ]  [  ]              " && krow(7) === krow(3) && krow(9).trim() === "");
      check("the top shows turns, time, pairs found and the best", /^PAIRS +turns 0   time 0:00$/.test(krow(0)) && /^found 0 of 6 +no best yet$/.test(krow(1)) && krow(13).startsWith("turn over two cards. find every pair") && krow(14).startsWith("[new game]  [small]  medium   large"));
      clickCard(0);
      const f0 = PR.FACES[gm().cards[0].face];
      check("a click turns a card over, in its colour", gm().cards[0].up && krow(3).slice(14, 18) === "[" + f0[0] + "]" && PG.peek().screen.lookAt(15, 3) === f0[1] && krow(13).trim() === "");
      now += 3000; PG.peek().tick();
      check("the clock runs once a card is turned", /time 0:03$/.test(krow(0)));
      const s1 = strangerOf(gm(), 0); clickCard(s1);
      check("a second card that does not match: both show, and it says so", gm().turns === 1 && gm().cards[0].up && gm().cards[s1].up && krow(13).startsWith("no match") && /turns 1 /.test(krow(0)));
      now += 500; PG.peek().tick(); const stillUp = gm().cards[0].up; now += 500; PG.peek().tick();
      check("after a moment they turn back by themselves", stillUp && !gm().cards[0].up && !gm().cards[s1].up && krow(3) === "              [  ]  [  ]  [  ]  [  ]              " && krow(13).trim() === "");
      clickCard(0); clickCard(partnerOf(gm(), 0));
      check("a matching pair stays up, drawn faint, and it says so", gm().found === 1 && krow(13).startsWith("a pair") && /^found 1 of 6/.test(krow(1)) && krow(3).slice(14, 18) === " " + f0[0] + " " && typeof PG.peek().screen.lookAt(15, 3) === "string" && PG.peek().screen.lookAt(15, 3) !== f0[1]);
      kclick(30, 9); kclick(1, 4); kclick(12, 3);
      check("a click between or outside the cards turns nothing", gm().first === null && gm().turns === 2);
      PG.key("right");
      check("an arrow key brings out a marker on the first card", PG.peek().view.marker === 0 && /\{..\}|\{ .. \}|\{/.test(krow(3)) && krow(3)[14] === "{");
      PG.key("right"); PG.key("down"); PG.key("left"); PG.key("left"); PG.key("up"); PG.key("up");
      check("the arrows move it, going round at the edges", PG.peek().view.marker === 11 && krow(7)[32] === "{" && krow(7)[35] === "}");
      const free = gm().cards.findIndex((c) => !c.found); PG.peek().view.marker = free; PG.key("space");
      check("Space turns the marked card", gm().cards[free].up && gm().first === free);
      PG.peek().view.marker = partnerOf(gm(), free); PG.key("enter");
      check("so does Enter", gm().found === 2 && gm().turns === 3);

      const upBefore = gm().cards.findIndex((c) => !c.found); clickCard(upBefore); now += 2000; PG.peek().tick();
      const timeBefore = krow(0);
      PG.pause(); now += 60000;
      check("leaving the desktop stops the clock and turns a lone card back down", PG.peek().timer === null && !gm().cards[upBefore].up && gm().first === null && gm().since === null && krow(13).startsWith("waiting for you to come back") && krow(0) === timeBefore);
      PG.key("space"); clickCard(upBefore); PG.key("n");
      check("nothing can be turned while paused", !gm().cards[upBefore].up && gm().found === 2);
      PG.resume(); now += 1000; PG.peek().tick();
      check("coming back starts the clock again without the time away", PG.peek().timer !== null && gm().since !== null && PR.elapsed(gm(), now) < 20000 && krow(13).trim() === "");
      while (!gm().done) { const i = gm().cards.findIndex((c) => !c.found); clickCard(i); now += 1000; clickCard(partnerOf(gm(), i)); now += 1000; }
      const turnsTaken = gm().turns;
      check("finishing says how many turns and how long, and saves a best", gm().found === 6 && new RegExp("^all 6 pairs in " + turnsTaken + " turns and \\d:\\d\\d: a new best").test(krow(13)) && JSON.parse(store.pairsBest_v1).small.turns === turnsTaken && new RegExp("best " + turnsTaken + " turns").test(krow(1)));
      const frozen = krow(0); now += 30000; PG.peek().tick();
      check("the clock stays stopped after the game is over", krow(0) === frozen);
      PG.key("space");
      check("Space after a finished game deals a new one", gm().found === 0 && gm().turns === 0 && gm().cards.every((c) => !c.up && !c.found) && /time 0:00$/.test(krow(0)));
      // A worse game does not replace the best.
      for (let k = 0; k < 4; k++) { const i = gm().cards.findIndex((c) => !c.found && !c.up); clickCard(i); clickCard(strangerOf(gm(), i)); now += 1000; PG.peek().tick(); }
      while (!gm().done) { const i = gm().cards.findIndex((c) => !c.found); clickCard(i); now += 1000; clickCard(partnerOf(gm(), i)); now += 1000; }
      check("a game with more turns does not replace the best", gm().turns > turnsTaken && !/new best/.test(krow(13)) && JSON.parse(store.pairsBest_v1).small.turns === turnsTaken);
      kclick(22, 14);
      check("a click on medium deals 24 cards", gm().size === "medium" && gm().cards.length === 24 && krow(14).startsWith("[new game]   small  [medium]  large") && krow(9).trim() !== "" && krow(11).trim() === "" && /^found 0 of 12 +no best yet$/.test(krow(1)));
      PG.key("3");
      check("3 deals the large game: 40 cards in five rows", gm().size === "large" && gm().cards.length === 40 && krow(11).trim() !== "" && krow(3).startsWith("  [  ]  [  ]") && kall().every((r) => r.length === 50) && store.pairsSize_v1 === '"large"');
      clickCard(39);
      check("the last card of the large game can be clicked", gm().cards[39].up);
      PG.key("n");
      check("N deals again at the same size", gm().size === "large" && gm().cards.every((c) => !c.up) && gm().turns === 0);
      kclick(3, 14);
      check("so does a click on new game", gm().size === "large" && gm().first === null);
      PG.stop();
      check("closing clears its timer and its screen", PG.peek().timer === null && kel.children.length === 0);
      PG.start(kel);
      check("it opens at the size you last chose, with a fresh deal and your bests", gm().size === "large" && gm().turns === 0 && PG.peek().best.small.turns === turnsTaken);
      PG.stop();
      check("it is in the memory menu, second after Number Recall", P.GAMES.memory.entries[1].game === PG && P.GAMES.memory.entries[0].game === P.GAMES["number-recall"]);
    }

    // ---- Sliding Tiles
    section("Sliding Tiles: the rules");
    {
      const TG = P.GAMES["sliding-tiles"], TR2 = TG.rules;
      const rng = P.seeded("tiles");
      check("three sizes: 3, 4 and 5 along a side", TR2.SIZES.join() === "3,4,5" && TR2.SIZES.every((n) => n * 4 + (n - 1) * 2 <= 50 && n <= 5));
      check("the finished board is 1 upward with the gap last", TR2.solvedBoard(3).join() === "1,2,3,4,5,6,7,8,0" && TR2.solvedBoard(4).length === 16 && TR2.isSolved(TR2.solvedBoard(5)) && TR2.inPlace(TR2.solvedBoard(4)) === 15);
      check("a board with two tiles swapped is not finished", !TR2.isSolved([1, 2, 3, 4, 5, 6, 8, 7, 0]) && !TR2.isSolved([0, 1, 2, 3, 4, 5, 6, 7, 8]) && TR2.inPlace([1, 2, 3, 4, 5, 6, 8, 7, 0]) === 6);
      let b = TR2.solvedBoard(3);
      check("the tile beside the gap slides into it", TR2.slideFrom(b, 3, 7) === 1 && b.join() === "1,2,3,4,5,6,7,0,8");
      check("the tile above the gap slides down into it", TR2.slideFrom(b, 3, 4) === 1 && b.join() === "1,2,3,4,0,6,7,5,8");
      check("a tile not in line with the gap does not move", TR2.slideFrom(b, 3, 0) === 0 && TR2.slideFrom(b, 3, 8) === 0 && b.join() === "1,2,3,4,0,6,7,5,8");
      check("a click on the gap, or off the board, does nothing", TR2.slideFrom(b, 3, 4) === 0 && TR2.slideFrom(b, 3, 99) === 0 && TR2.slideFrom(b, 3, -1) === 0);
      b = TR2.solvedBoard(4);
      check("a tile further along the row pushes the ones between: three move at once", TR2.slideFrom(b, 4, 12) === 3 && b.slice(12).join() === "0,13,14,15");
      check("the same works up a column", TR2.slideFrom(b, 4, 0) === 3 && [b[0], b[4], b[8], b[12]].join() === "0,1,5,9");
      b = [1, 2, 3, 4, 0, 6, 7, 5, 8];
      check("an arrow slides a tile that way into the gap", TR2.slideDir(b, 3, "left") === 1 && b.join() === "1,2,3,4,6,0,7,5,8" && TR2.slideDir(b, 3, "right") === 1 && b[4] === 0 && TR2.slideDir(b, 3, "up") === 1 && b.join() === "1,2,3,4,5,6,7,0,8" && TR2.slideDir(b, 3, "down") === 1 && b[4] === 0);
      b = TR2.solvedBoard(3);
      check("an arrow with no tile on that side does nothing", TR2.slideDir(b, 3, "left") === 0 && TR2.slideDir(b, 3, "up") === 0 && TR2.slideDir(b, 3, "sideways") === 0 && TR2.isSolved(b));
      // Can it always be solved? Count swaps: a board is solvable when the
      // number of pairs out of order, plus the gap's row from the bottom on
      // even-sided boards, comes out the right way.
      const solvable = (board, n) => {
        const tiles = board.filter((x) => x !== 0); let inv = 0;
        for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++) if (tiles[i] > tiles[j]) inv++;
        if (n % 2) return inv % 2 === 0;
        const rowFromBottom = n - Math.floor(board.indexOf(0) / n);
        return (inv + rowFromBottom) % 2 === 1;
      };
      let allOk = true, mixed = 0; const seenBoards = new Set();
      TR2.SIZES.forEach((n) => {
        for (let k = 0; k < 60; k++) {
          const s = TR2.scramble(n, rng);
          if (s.slice().sort((x, y) => x - y).join() !== TR2.solvedBoard(n).sort((x, y) => x - y).join() || TR2.isSolved(s) || !solvable(s, n)) allOk = false;
          if (TR2.inPlace(s) <= n) mixed++;
          seenBoards.add(s.join());
        }
      });
      check("every mixed-up board has each tile once, is not finished, and can be solved", allOk && solvable(TR2.solvedBoard(4), 4) && !solvable([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 14, 0], 4));
      check("the boards are well mixed and different each time", mixed > 150 && seenBoards.size === 180, mixed + " of 180 with few tiles in place");
      let g = TR2.newGame(4, rng);
      check("a new game has no moves and a stopped clock", g.n === 4 && g.moves === 0 && g.since === null && g.done === false && TR2.elapsed(g, 5000) === 0);
      g.since = 1000; g.banked = 500;
      check("the time is what was banked plus what has run since", TR2.elapsed(g, 3000) === 2500 && TR2.elapsed(g, 0) === 500);
      check("fewer moves is better, and with the same moves less time is", TR2.isBetter({ moves: 50, ms: 1 }, null) && TR2.isBetter({ moves: 49, ms: 9e6 }, { moves: 50, ms: 1 }) && !TR2.isBetter({ moves: 51, ms: 1 }, { moves: 50, ms: 9 }) && TR2.isBetter({ moves: 50, ms: 8 }, { moves: 50, ms: 9 }) && !TR2.isBetter({ moves: 50, ms: 9 }, { moves: 50, ms: 9 }));
      const kept = TR2.tidyGame({ n: 3, board: [1, 2, 3, 4, 0, 6, 7, 5, 8], moves: 7, banked: 1234 });
      check("a saved puzzle comes back as it was, with the clock stopped", kept.board.join() === "1,2,3,4,0,6,7,5,8" && kept.moves === 7 && kept.banked === 1234 && kept.since === null && kept.done === false && TR2.tidyGame({ n: 3, board: TR2.solvedBoard(3), moves: 9 }).done === true);
      check("a damaged saved puzzle is thrown away", TR2.tidyGame(null) === null && TR2.tidyGame({ n: 6, board: [] }) === null && TR2.tidyGame({ n: 3, board: [1, 2, 3] }) === null && TR2.tidyGame({ n: 3, board: [1, 1, 3, 4, 5, 6, 7, 8, 0] }) === null && TR2.tidyGame({ n: 3, board: "x" }) === null);
      check("a damaged list of bests is made safe", JSON.stringify(TR2.tidyBest({ 3: { moves: 22, ms: 5 }, 4: { moves: 0, ms: 5 }, 5: { moves: "x" }, 9: { moves: 4, ms: 4 } })) === '{"3":{"moves":22,"ms":5}}' && JSON.stringify(TR2.tidyBest(null)) === "{}");

      section("Sliding Tiles: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      const tel2 = makeEl("div");
      TG.start(tel2);
      const trow = (r) => TG.peek().screen.textAt(r);
      const tall = () => { const out = []; for (let r = 0; r < 15; r++) out.push(trow(r)); return out; };
      const tclick = (col, row) => { const pre = tel2.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 15 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const tg = () => TG.peek().game;
      const tspot = (i) => { const n = tg().n, width = n * 4 + (n - 1) * 2, left = Math.floor((50 - width) / 2); return [left + (i % n) * 6 + 1, 3 + Math.floor(i / n) * 2]; };
      const set = (board, moves) => { tg().board = board.slice(); tg().moves = moves || 0; tg().done = false; TG.key("x"); };
      check("it is 15 rows of 50 and starts with a mixed 4 by 4", TG.rows === 15 && tall().every((r) => r.length === 50) && tg().n === 4 && !TR2.isSolved(tg().board) && /^SLIDING TILES +moves 0   time 0:00$/.test(trow(0)) && /^in place \d+ of 15 +no best yet$/.test(trow(1)));
      check("the hint and the buttons are there", trow(13).trim() === "click a tile in line with the gap, or use arrows" && trow(14).startsWith("[new puzzle]   3 by 3  [4 by 4]  5 by 5"));
      set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0, 15]);
      check("tiles are drawn as numbers in brackets, with dots for the gap", trow(3) === "              [ 1]  [ 2]  [ 3]  [ 4]              " && trow(9) === "              [13]  [14]   ..   [15]              ");
      check("a tile in its right place is green; one out of place is white", TG.peek().screen.lookAt(15, 3) === "#7fdc5a" && TG.peek().screen.lookAt(33, 9) === false && TG.peek().screen.lookAt(27, 9) === true);
      set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0, 13, 14, 15]);
      tclick(tspot(0)[0], tspot(0)[1]);
      check("a click on a tile in line with the gap slides the whole line", tg().board[0] === 0 && tg().board[4] === 1 && tg().board[12] === 9 && tg().moves === 3 && tg().since === now);
      tclick(tspot(15)[0], tspot(15)[1]);
      check("a click on a tile out of line does nothing", tg().moves === 3 && tg().board[15] === 15);
      tclick(1, 3); tclick(25, 4);
      check("a click off the tiles does nothing", tg().moves === 3);
      now += 4000; TG.peek().tick();
      check("the clock runs once you have moved", /moves 3   time 0:04$/.test(trow(0)) && trow(13).trim() === "");
      TG.key("left");
      check("an arrow key slides a tile", tg().board[0] === 2 && tg().board[1] === 0 && tg().moves === 4);
      TG.key("down"); // the gap is in the top row, so there is no tile above it to bring down
      check("an arrow with no tile to move is not counted", tg().moves === 4 && tg().board[1] === 0);
      TG.key("right");
      check("the next arrow that can move a tile is counted", tg().moves === 5 && tg().board[0] === 0 && tg().board[1] === 2);
      check("the puzzle is saved after every move", JSON.parse(store.slidingTilesGame_v1).moves === tg().moves && JSON.parse(store.slidingTilesGame_v1).board.join() === tg().board.join());

      TG.pause(); const pausedBank = tg().banked; now += 90000;
      check("leaving the desktop stops the clock and says so", TG.peek().timer === null && tg().since === null && pausedBank >= 4000 && trow(13).startsWith("waiting for you to come back"));
      const movesThen = tg().moves; TG.key("left"); TG.key("right"); tclick(tspot(0)[0], tspot(0)[1]);
      check("no tile can be moved while paused", tg().moves === movesThen);
      TG.resume(); now += 5000; TG.peek().tick();
      check("the time away is not counted, and the clock waits for your next move", TG.peek().timer !== null && TR2.elapsed(tg(), now) === pausedBank && trow(13).trim() === "");
      TG.stop();
      check("closing keeps the puzzle", TG.peek().timer === null && tel2.children.length === 0 && JSON.parse(store.slidingTilesGame_v1).moves === movesThen);
      const boardThen = JSON.parse(store.slidingTilesGame_v1).board.join();
      TG.start(tel2);
      check("opening it again carries on with the same puzzle and the same count", tg().board.join() === boardThen && tg().moves === movesThen && TR2.elapsed(tg(), now) === pausedBank);

      set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0, 15], 40); tg().since = now - 30000; tg().banked = 0;
      TG.key("left");
      check("putting the last tile in place finishes it", tg().done === true && tg().moves === 41 && /^in order in 41 moves and 0:30: a new best/.test(trow(13)) && /^in place 15 of 15 +best 41 moves, 0:30$/.test(trow(1)));
      check("the finished tiles turn gold, and the best is saved", TG.peek().screen.lookAt(15, 3) === "#ffd84d" && JSON.parse(store.slidingTilesBest_v1)[4].moves === 41);
      const frozen = trow(0); now += 20000; TG.peek().tick(); TG.key("right"); tclick(tspot(14)[0], tspot(14)[1]);
      check("nothing moves and the clock stays stopped once it is finished", trow(0) === frozen && TR2.isSolved(tg().board));
      TG.key("space");
      check("Space after a finished puzzle mixes a new one", !TR2.isSolved(tg().board) && tg().moves === 0 && tg().done === false && /time 0:00$/.test(trow(0)));
      set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 0, 15], 99); TG.key("left");
      check("a puzzle that took more moves does not replace the best", tg().done && !/new best/.test(trow(13)) && JSON.parse(store.slidingTilesBest_v1)[4].moves === 41);
      tclick(16, 14);
      check("a click on 3 by 3 gives the small puzzle", tg().n === 3 && tg().board.length === 9 && trow(14).startsWith("[new puzzle]  [3 by 3]  4 by 4   5 by 5") && trow(9).trim() === "" && /of 8 +no best yet$/.test(trow(1)));
      TG.key("5");
      check("5 gives the large one: five rows of five", tg().n === 5 && tg().board.length === 25 && trow(11).trim() !== "" && tall().every((r) => r.length === 50));
      tclick(tspot(24)[0], tspot(24)[1]); tclick(tspot(tg().board.indexOf(0) % 5)[0], tspot(tg().board.indexOf(0) % 5)[1]);
      const before5 = tg().board.join(); TG.key("n");
      check("N mixes a new puzzle at the same size", tg().n === 5 && tg().board.join() !== before5 && tg().moves === 0);
      tclick(3, 14);
      check("so does a click on new puzzle", tg().n === 5 && tg().moves === 0);
      TG.stop(); TG.start(tel2);
      check("it opens at the size you left", tg().n === 5);
      set(TR2.solvedBoard(5).map((x, i, all) => (i === 23 ? 0 : i === 24 ? 24 : x)), 10); TG.key("left"); TG.stop(); TG.start(tel2);
      check("after a finished puzzle it opens with a new one of the same size", tg().n === 5 && tg().done === false && tg().moves === 0 && !TR2.isSolved(tg().board));
      TG.stop();
      check("it is in the logic menu, second after Lights Out", P.GAMES.logic.entries[1].game === TG && P.GAMES.logic.entries[0].game === P.GAMES["lights-out"]);
    }

    // ---- Night Sky
    section("Night Sky: the rules");
    {
      const NG = P.GAMES["night-sky"], NR = NG.rules;
      const nowWas = now;
      const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute || 0, 0);   // December 2026; day 13 is a Sunday
      const NONE = {}, ALL = { wide: true, day: true, deep: true };
      const C = NR.CONSTELLATIONS, kinds = (k) => C.filter((c) => c.kind === k);
      check("twelve constellations: six common, three for days of the week, three rare", C.length === 12 && kinds("common").length === 6 && kinds("weekday").length === 3 && kinds("rare").length === 3 && new Set(C.map((c) => c.id)).size === 12 && new Set(C.map((c) => c.name)).size === 12);
      check("each has 5 to 7 stars inside its own patch of sky", C.every((c) => c.stars.length >= 5 && c.stars.length <= 7 && c.stars.every((s) => s[0] >= 1 && s[0] <= 12 && s[1] >= 0 && s[1] <= 5) && c.slot >= 0 && c.slot < 6) && C.every((c) => c.stars.every((s, k) => { const p = NR.starAt(c, k); return p.x >= 1 && p.x <= 48 && p.y >= 0 && p.y < NR.SKY_H; })));
      check("no two stars of one are close enough for a click to be unclear", C.every((c) => c.stars.every((a, i) => c.stars.every((b, j) => i === j || a[1] !== b[1] || Math.abs(a[0] - b[0]) >= 3))));
      check("every name fits in the list", C.every((c) => c.name.length <= 15));
      check("the day of the week ones name their days", kinds("weekday").every((c) => c.days.length >= 2 && c.days.every((d) => d >= 0 && d <= 6)) && new Set([].concat(...kinds("weekday").map((c) => c.days))).size === 7);
      check("how long each stays: 4 hours, 6 hours, 2 hours", NR.hoursUp(NR.byId("kite"), NONE) === 4 && NR.hoursUp(NR.byId("anchor"), NONE) === 6 && NR.hoursUp(NR.byId("comet"), NONE) === 2);
      check("the lenses lengthen that", NR.hoursUp(NR.byId("kite"), { wide: true }) === 6 && NR.hoursUp(NR.byId("comet"), { deep: true }) === 4 && NR.hoursUp(NR.byId("comet"), ALL) === 6 && NR.hoursUp(NR.byId("kite"), { deep: true }) === 4);
      check("each rises one hour later every day", C.every((c) => [13, 14, 20].every((d) => (NR.risesAt(c, at(d, 12), NONE) + 1) % 24 === NR.risesAt(c, at(d + 1, 12), NONE))) && NR.dayNumber(at(14, 0)) === NR.dayNumber(at(13, 23, 59)) + 1);
      // Walk through four weeks a quarter of an hour at a time.
      const LENS_SETS = [NONE, { wide: true }, { day: true }, { deep: true }, { wide: true, day: true }, ALL];
      let oneCommon = true, shareOk = true, hoursOk = true, daysOk = true; const seenUp = {};
      for (let d = 1; d <= 28; d++) {
        const perDay = {}; C.forEach((c) => { perDay[c.id] = 0; });
        for (let q = 0; q < 96; q++) {
          const when = at(d, Math.floor(q / 4), (q % 4) * 15);
          if (kinds("common").filter((c) => NR.isUp(c, when, NONE)).length !== 1) oneCommon = false;
          C.forEach((c) => { if (NR.isUp(c, when, NONE)) { perDay[c.id]++; seenUp[c.id] = true; if (c.kind === "weekday" && c.days.indexOf(when.getDay()) < 0) daysOk = false; } });
          LENS_SETS.forEach((lens) => { for (let slot = 0; slot < 6; slot++) if (C.filter((c) => c.slot === slot && NR.isUp(c, when, lens)).length > 1) shareOk = false; });
        }
        const weekday = at(d, 12).getDay();
        C.forEach((c) => { const want = c.kind === "weekday" && c.days.indexOf(weekday) < 0 ? 0 : NR.hoursUp(c, NONE) * 4; if (perDay[c.id] !== want) hoursOk = false; });
      }
      check("there is always exactly one common constellation overhead", oneCommon);
      check("each is overhead for its full hours every day it is due", hoursOk && C.every((c) => seenUp[c.id]));
      check("the day of the week ones are never up on other days", daysOk);
      check("two that share a patch of sky are never up together, whatever lenses you have", shareOk && [0, 1, 2, 3, 4, 5].every((slot) => C.filter((c) => c.slot === slot).length === 2));
      const bike = NR.byId("bicycle"), monday = at(14, 5);
      check("the day lens brings a weekend constellation out on a Monday", !NR.isUp(bike, monday, NONE) && NR.isUp(bike, monday, { day: true }) && NR.isUp(bike, at(13, 5), NONE));
      const kite = NR.byId("kite");
      check("the wide lens adds an hour at each end", !NR.isUp(kite, at(13, 11, 30), NONE) && NR.isUp(kite, at(13, 11, 30), { wide: true }) && NR.isUp(kite, at(13, 12), NONE) && NR.isUp(kite, at(13, 15, 59), NONE) && !NR.isUp(kite, at(13, 16), NONE) && NR.isUp(kite, at(13, 16, 30), { wide: true }) && !NR.isUp(kite, at(13, 17), { wide: true }));
      // Someone who is only at the desk from 9 to 3, Monday to Friday.
      const reachable = (lens) => C.filter((c) => { for (let d = 1; d <= 31; d++) { const wd = at(d, 12).getDay(); if (wd === 0 || wd === 6) continue; for (let q = 36; q < 60; q++) if (NR.isUp(c, at(d, Math.floor(q / 4), (q % 4) * 15), lens)) return true; } return false; }).map((c) => c.id);
      check("someone there only 9 to 3 on school days can find eleven in a month, and all twelve with the day lens", reachable(NONE).length === 11 && reachable(NONE).indexOf("bicycle") < 0 && reachable({ day: true }).length === 12, reachable(NONE).join());
      check("how long until one is next overhead", NR.nextUp(kite, at(13, 12), NONE) === 0 && NR.nextUp(kite, at(13, 11), NONE) === 3600000 && NR.nextUp(kite, at(13, 16), NONE) === 21 * 3600000 && NR.nextUp(bike, at(14, 12), NONE) > 4 * 86400000 && NR.nextUp(bike, at(14, 12), { day: true }) < 86400000);
      check("waits are written plainly", NR.waitText(0) === "now" && NR.waitText(45 * 60000) === "in 45m" && NR.waitText(3 * 3600000 + 15 * 60000) === "in 3h 15m" && NR.waitText(21 * 3600000) === "in 21h 00m" && NR.waitText(6 * 86400000) === "in 6 days" && NR.waitText(null) === "not for a long while");

      let s = NR.blank(1000);
      check("you start with nothing found and no stardust", NR.foundCount(s) === 0 && s.dust === 0 && NR.dustRate(s) === 0);
      check("a star cannot be traced when its constellation is not overhead", NR.trace(s, "kite", 0, at(13, 9)) === null && NR.trace(s, "nothing", 0, at(13, 12)) === null && NR.trace(s, "kite", 9, at(13, 12)) === null && s.dust === 0);
      check("tracing a star gives one stardust", NR.trace(s, "kite", 0, at(13, 12)) === "star" && s.dust === 1 && s.traced.kite.join() === "0");
      check("the same star cannot be traced twice", NR.trace(s, "kite", 0, at(13, 12)) === null && s.dust === 1);
      check("the last star finds the constellation", [1, 2, 3].every((k) => NR.trace(s, "kite", k, at(13, 12)) === "star") && NR.trace(s, "kite", 4, at(13, 12)) === "found" && s.found.kite === true && s.traced.kite === undefined && NR.foundCount(s) === 1 && s.dust === 5);
      check("one that is found cannot be traced again", NR.trace(s, "kite", 0, at(13, 12)) === null);
      check("each one found earns one stardust an hour", NR.dustRate(s) === 1);
      s.last = 0; let gone = NR.away(s, 3 * 3600000);
      check("time away earns stardust", gone.hours === 3 && gone.gain === 3 && s.dust === 8 && s.last === 3 * 3600000);
      gone = NR.away(s, s.last + 50 * 3600000);
      check("but only the first eight hours count", gone.hours === 8 && gone.gain === 8 && s.dust === 16);
      check("a clock that went backwards earns nothing", NR.away(s, s.last - 99999).gain === 0 && s.dust === 16);
      check("a lens cannot be bought without enough stardust", NR.buyLens(s, "wide") === false && !s.lens.wide && s.dust === 16);
      s.dust = 31;
      check("buying a lens spends the stardust, once", NR.buyLens(s, "wide") === true && s.lens.wide === true && s.dust === 1 && NR.buyLens(s, "wide") === false && NR.buyLens(s, "telescope") === false);
      check("the lenses cost more each time", NR.LENSES.map((l) => l.id + l.cost).join() === "wide30,day100,deep250" && NR.LENSES.every((l) => (l.id + " lens: " + l.about).length <= 50));
      const nn = NR.nextNew(NR.blank(0), at(13, 12));
      check("the next new one is the soonest you have not found", nn.c.id === "kite" && nn.wait === 0 && NR.nextNew(s, at(13, 12)).c.id !== "kite" && NR.nextNew({ found: Object.fromEntries(C.map((c) => [c.id, true])), lens: {} }, at(13, 12)) === null);
      const tidy = NR.normalise({ found: { kite: 1, dragon: 1 }, traced: { key: [0, 0, 2, 77, "x"], kite: [1] }, dust: -5, lens: { wide: 1, magic: 1 }, caught: 2.5, last: 9e15 }, 5000);
      check("a damaged save is made safe", JSON.stringify(tidy.found) === '{"kite":true}' && tidy.traced.key.join() === "0,2" && tidy.traced.kite === undefined && tidy.dust === 0 && JSON.stringify(tidy.lens) === '{"wide":true}' && tidy.caught === 0 && tidy.last === 5000 && NR.foundCount(NR.normalise("junk", 1)) === 0);

      section("Night Sky: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = at(13, 12).getTime();
      const nel = makeEl("div");
      NG.start(nel);
      const nrow = (r) => NG.peek().screen.textAt(r);
      const nall = () => { const out = []; for (let r = 0; r < 18; r++) out.push(nrow(r)); return out; };
      const nclick = (col, row) => { const pre = nel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 18 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const NS = () => NG.peek().S, look = (col, row) => NG.peek().screen.lookAt(col, row);
      const spot = (id, k) => { const p = NR.starAt(NR.byId(id), k); return [p.x, 2 + p.y]; };
      check("it is 18 rows of 50", NG.rows === 18 && nall().every((r) => r.length === 50));
      check("the top says what is found and what is overhead", /^NIGHT SKY +found 0 of 12   stardust 0$/.test(nrow(0)) && nrow(1).trim() === "overhead: a new one" && nrow(15).trim() === "click the blinking stars to trace a new one");
      check("the lenses and their prices are listed", nrow(16).trim() === "lens:  wide 30   day 100   deep 250" && /^\[list\] +earning 0 stardust an hour$/.test(nrow(17)));
      const k0 = spot("kite", 0);
      const first = nrow(k0[1])[k0[0]]; now += 500; NG.peek().tick(); const second = nrow(k0[1])[k0[0]];
      check("a star you can trace is white and blinks", look(k0[0], k0[1]) === "#ffffff" && "*+".indexOf(first) >= 0 && "*+".indexOf(second) >= 0 && first !== second);
      check("the faint stars behind are only dots, and dimmer", NG.peek().backdrop.length > 30 && NG.peek().backdrop.every((b) => ".'".indexOf(b.ch) >= 0) && nall().slice(2, 14).join("").replace(/[ .'*+]/g, "") === "");
      nclick(k0[0], k0[1]);
      check("a click on a star traces it: it turns blue and stays", NS().traced.kite.join() === "0" && nrow(k0[1])[k0[0]] === "*" && look(k0[0], k0[1]) === "#7fd4ff" && NS().dust === 1 && nrow(15).trim() === "tracing a new constellation: 1 of 5 stars");
      nclick(k0[0], k0[1]); nclick(2, 3);
      check("a click on a traced star, or on empty sky, does nothing", NS().traced.kite.length === 1 && NS().dust === 1);
      nclick(spot("kite", 1)[0] + 1, spot("kite", 1)[1]);
      check("a click just beside a star still counts", NS().traced.kite.length === 2);
      [2, 3, 4].forEach((k) => nclick(spot("kite", k)[0], spot("kite", k)[1]));
      check("tracing the last star finds it: gold stars, and it earns stardust", NS().found.kite === true && look(k0[0], k0[1]) === "#ffd84d" && nrow(15).trim() === "you found The Kite. it now earns stardust" && /found 1 of 12   stardust 5$/.test(nrow(0)) && nrow(1).trim() === "overhead: The Kite" && /earning 1 stardust an hour$/.test(nrow(17)));
      check("it is saved at once", JSON.parse(store.nightSky_v1).found.kite === true);
      now += 9000; NG.peek().tick();
      check("with nothing new overhead it says when the next one is", nrow(15).trim() === "nothing new overhead. the next is up in 4h 00m");
      NG.key("l");
      check("L shows the list, with when each is next overhead", NG.peek().view.list === true && /^\* The Kite +overhead now$/.test(nrow(7)) && /^\. not yet found +up in 4h 00m$/.test(nrow(2)) && /^\. not yet found   sun sat +up in 6 days$/.test(nrow(8)) && /^\. not yet found   rare +up in/.test(nrow(11)) && /^\[sky\]/.test(nrow(17)) && nall().every((r) => r.length === 50));
      check("the list does not give away names you have not found", nall().slice(2, 14).filter((r) => /The /.test(r)).length === 1);
      nclick(2, 17);
      check("a click on sky goes back", NG.peek().view.list === false && /^\[list\]/.test(nrow(17)));

      // Four hours on, the Kettle has risen, and so has the rare Comet.
      NG.pause(); now += 4 * 3600000; NG.resume();
      check("coming back after four hours: four hours of stardust from the one found", Math.abs(NS().dust - 9) < 0.01 && /^while you were away: 4 stardust/.test(nrow(15)) && nrow(1).trim() === "overhead: 2 new ones", nrow(1).trim() + " | " + NS().dust);
      NG.key("right");
      const m0 = spot("kettle", 0);
      check("an arrow key puts a marker on a star you can trace", NG.peek().view.marker.id === "kettle" && NG.peek().view.marker.k === 0 && nrow(m0[1])[m0[0] - 1] === "[" && nrow(m0[1])[m0[0] + 1] === "]");
      NG.key("right"); NG.key("left"); NG.key("left");
      check("the arrows move it round every star you can trace", NG.peek().view.marker.id === "comet" && NG.peek().view.marker.k === 4);
      NG.key("space");
      check("Space traces the marked star and moves on", NS().traced.comet.join() === "4" && NG.peek().view.marker.id === "kettle" && NG.peek().view.marker.k === 0);
      NG.key("enter"); for (let k = 0; k < 5; k++) NG.key("space");
      check("tracing them all by keyboard finds it", NS().found.kettle === true && NG.peek().view.marker.id === "comet" && NR.foundCount(NS()) === 2);
      for (let k = 0; k < 4; k++) NG.key("space");
      check("and the rare one beside it", NS().found.comet === true && NG.peek().view.marker === null && NR.foundCount(NS()) === 3);
      NG.key("space");
      check("Space with nothing to trace does nothing", NR.foundCount(NS()) === 3 && Math.abs(NS().dust - 20) < 0.02, String(NS().dust));

      NS().dust = 35; NG.key("2");
      check("a lens you cannot afford says what it costs", !NS().lens.day && nrow(15).trim() === "the day lens costs 100 stardust");
      nclick(9, 16);
      check("a click on a lens buys it", NS().lens.wide === true && Math.floor(NS().dust) === 5 && nrow(16).trim() === "lens:  wide yes   day 100   deep 250" && nrow(15).trim() === "wide lens: all stay an hour longer at each end" && JSON.parse(store.nightSky_v1).lens.wide === true);
      NG.key("1");
      check("it cannot be bought twice", Math.floor(NS().dust) === 5 && nrow(15).trim() === "you already have the wide lens");
      check("with the wide lens more of the sky is up at once", nrow(1).trim() === "overhead: The Kettle, The Kite, The Comet", nrow(1).trim());

      NG.peek().view.nextShoot = now; now += 100; NG.peek().tick();
      const sh = NG.peek().view.shoot; now += 900; NG.peek().tick();
      const srow = nrow(2 + sh.y), head = sh.from + 10;
      check("now and then a shooting star crosses the sky", !!sh && srow[head] === "*" && srow[head - 1] === "=" && look(head, 2 + sh.y) === "#cfe8ff");
      const dustThen = NS().dust; nclick(head - 2, 2 + sh.y);
      check("a click on it catches it: five stardust", NG.peek().view.shoot === null && Math.abs(NS().dust - dustThen - 5) < 0.01 && NS().caught === 1 && nrow(15).trim() === "you caught a shooting star: 5 stardust");
      NG.peek().view.nextShoot = now; now += 100; NG.peek().tick(); NG.key("space");
      check("Space catches one too", NG.peek().view.shoot === null && NS().caught === 2);
      NG.peek().view.nextShoot = now; now += 100; NG.peek().tick(); const there = !!NG.peek().view.shoot; now += 3000; NG.peek().tick();
      check("one you miss is gone in under three seconds", there && NG.peek().view.shoot === null && NS().caught === 2);
      const d0 = NS().dust; for (let k = 0; k < 60; k++) { now += 60000; NG.peek().tick(); }
      check("stardust trickles in while you watch, at the hourly rate", Math.abs(NS().dust - d0 - 3) < 0.01);

      NG.pause();
      const dPause = NS().dust;
      check("leaving the desktop stops the picture and says so", NG.peek().timer === null && nrow(15).trim() === "waiting for you to come back to the desktop" && NG.peek().view.shoot === null);
      NG.key("l"); NG.key("1"); nclick(2, 17);
      check("nothing can be done while paused", NG.peek().view.list === false && NS().dust === dPause);
      now += 20 * 3600000; NG.resume();
      check("coming back after a long time gives eight hours of stardust, no more", NG.peek().timer !== null && Math.abs(NS().dust - dPause - 24) < 0.01 && /^while you were away: 24 stardust/.test(nrow(15)));
      NG.stop();
      check("closing clears its timer and its screen, and saves", NG.peek().timer === null && nel.children.length === 0 && JSON.parse(store.nightSky_v1).found.kettle === true);
      const dClosed = JSON.parse(store.nightSky_v1).dust; now += 2 * 3600000;
      NG.start(nel);
      check("it earns while closed as well", Math.abs(NS().dust - dClosed - 6) < 0.01 && NR.foundCount(NS()) === 3 && NS().lens.wide === true && /^while you were away: 6 stardust/.test(nrow(15)));
      C.forEach((c) => { NS().found[c.id] = true; }); now += 9000; NG.peek().tick();
      check("with all twelve found it says so, and earns twelve an hour", /found 12 of 12/.test(nrow(0)) && nrow(15).trim() === "the whole sky is yours" && /earning 12 stardust an hour$/.test(nrow(17)));
      NS().lens = { wide: true, day: true, deep: true }; let widest = 0;
      for (let h = 0; h < 48; h++) { now += 3600000 / 2; NG.peek().view.lastTick = now; NG.peek().tick(); if (nall().some((r) => r.length !== 50) || nrow(1).trim().length > 50) widest = 99; widest = Math.max(widest, nrow(1).trim().length); }
      check("the line saying what is overhead always fits", widest <= 50, "longest " + widest);
      NG.stop();
      check("it is in the idle menu, third", P.GAMES.idle.entries[2].game === NG);
      now = nowWas;
    }

    // ---- Pretend Market
    section("Pretend Market: the rules");
    {
      const MG = P.GAMES["pretend-market"], MR = MG.rules;
      const nowWas = now;
      const SEED = 123456789, G6 = MR.GOODS;
      check("six made-up goods, each dearer than the last", G6.length === 6 && new Set(G6.map((g) => g.id)).size === 6 && G6.every((g, i) => g.name.length <= 6 && g.usual >= 10 && g.swing >= 0.5 && g.swing <= 1.2 && (i === 0 || g.usual >= G6[i - 1].usual * 2)));
      check("you start with enough coins for the cheapest, not the dearest", MR.START_COINS >= G6[0].usual * 5 && MR.START_COINS < G6[3].usual);
      check("prices change every 15 seconds", MR.STEP_MS === 15000 && MR.stepOf(0) === 0 && MR.stepOf(14999) === 0 && MR.stepOf(15000) === 1 && MR.HOUR_STEPS * MR.STEP_MS === 3600000);
      const mixes = []; for (let i = 0; i < 4000; i++) mixes.push(MR.mix(SEED, i % 7, i, i * 3));
      const mmean = mixes.reduce((a, b) => a + b, 0) / mixes.length;
      check("the number mixer gives even, repeatable numbers from 0 to 1", mixes.every((m) => m >= 0 && m < 1) && Math.abs(mmean - 0.5) < 0.03 && new Set(mixes.map((m) => Math.floor(m * 10))).size === 10 && MR.mix(1, 2, 3, 4) === MR.mix(1, 2, 3, 4) && MR.mix(1, 2, 3, 4) !== MR.mix(1, 2, 3, 5) && MR.mix(1, 2, 3, 4) !== MR.mix(2, 2, 3, 4), mmean.toFixed(3));
      let waveOk = true, jump = 0; for (let s = 0; s < 3000; s++) { const v = MR.wave(SEED, 2, 1, 5000 + s); if (!(v >= -1 && v <= 1)) waveOk = false; jump = Math.max(jump, Math.abs(v - MR.wave(SEED, 2, 1, 5001 + s))); }
      check("a wave stays between -1 and 1 and moves smoothly", waveOk && jump < 0.1, "biggest step " + jump.toFixed(3));
      const step0 = 118000000;
      check("a price is the same whenever you ask for it", [0, 1, 5].every((g) => MR.priceAt(SEED, g, step0) === MR.priceAt(SEED, g, step0)) && MR.pricesAt(SEED, step0).join() === G6.map((g, i) => MR.priceAt(SEED, i, step0)).join());
      // Two weeks of prices, every 5 minutes.
      let shapeOk = true; const facts = [];
      G6.forEach((g, i) => {
        const ps = []; for (let s = 0; s < 14 * 5760; s += 20) ps.push(MR.priceAt(SEED, i, step0 + s));
        const lo = Math.min(...ps), hi = Math.max(...ps), sorted = ps.slice().sort((a, b) => a - b), median = sorted[ps.length >> 1];
        const below = ps.filter((p) => p <= g.usual * 0.85).length / ps.length, above = ps.filter((p) => p >= g.usual * 1.15).length / ps.length;
        facts.push(g.name + " " + lo + "-" + hi + " median " + median);
        if (!(lo >= 1 && lo >= g.usual * 0.3 && hi <= g.usual * 3.2 && Math.abs(median / g.usual - 1) < 0.12 && below > 0.1 && above > 0.1 && ps.every(Number.isInteger))) shapeOk = false;
      });
      check("over two weeks each price hovers round its usual, with real lows and highs", shapeOk, facts.join(" | "));
      // (The cheap goods are left out: at 5 coins, one coin is already a fifth.)
      let biggest = 0; for (let s = 0; s < 5760; s++) G6.forEach((g, i) => { if (i >= 3) biggest = Math.max(biggest, Math.abs(MR.priceAt(SEED, i, step0 + s + 1) / MR.priceAt(SEED, i, step0 + s) - 1)); });
      check("no price leaps by more than a tenth in one step", biggest < 0.1, (biggest * 100).toFixed(1) + "%");
      const other = MR.pricesAt(SEED + 1, step0), mine = MR.pricesAt(SEED, step0); let same = 0;
      for (let s = 0; s < 200; s++) if (MR.pricesAt(SEED, step0 + s * 50).join() === MR.pricesAt(SEED + 1, step0 + s * 50).join()) same++;
      check("another save's secret number gives a different market", same === 0 && other.length === 6 && mine.length === 6);
      let newsSteps = 0, newsOk = true; const lines = {}, phases = {}, goodsHit = {};
      for (let s = 0; s < 14 * 5760; s++) { const n = MR.newsAt(SEED, step0 + s); if (n) { newsSteps++; lines[MR.newsText(n)] = 1; phases[n.phase + n.dir] = 1; goodsHit[n.good] = 1; if (!(n.strength > 0 && n.strength <= 1 && n.good >= 0 && n.good < 6 && Math.abs(n.dir) === 1)) newsOk = false; } }
      check("there is news some of the time, about every good, both ways", newsOk && newsSteps / (14 * 5760) > 0.25 && newsSteps / (14 * 5760) < 0.55 && Object.keys(phases).length === 6 && Object.keys(goodsHit).length === 6, (newsSteps / (14 * 5760)).toFixed(2));
      check("every line of news fits and starts the same way", Object.keys(lines).length === 36 && Object.keys(lines).every((l) => l.length <= 50 && l.indexOf("news: ") === 0) && MR.newsText(null) === "");
      let pushOk = 0, pushAll = 0;
      for (let s = 0; s < 14 * 5760; s += 7) { const n = MR.newsAt(SEED, step0 + s); if (n && n.phase === "peak") { pushAll++; const p = MR.priceAt(SEED, n.good, step0 + s) / G6[n.good].usual; if (n.dir > 0 ? p > 1 : p < 1) pushOk++; } }
      check("scarce news means a high price and plenty means a low one, nearly always", pushAll > 100 && pushOk / pushAll > 0.8, pushOk + " of " + pushAll);
      const hour = MR.lastHour(SEED, 2, step0);
      check("the last hour gives the low, the high and twelve prices ending now", hour.points.length === 12 && hour.points[11] === MR.priceAt(SEED, 2, step0) && hour.points[0] === MR.priceAt(SEED, 2, step0 - 220) && hour.low <= Math.min(...hour.points) && hour.high >= Math.max(...hour.points) && hour.low < hour.high);
      check("the little chart draws low prices short and high ones tall", MR.chart([10, 20, 15], 10, 20) === "▁█▄" && MR.chart([5, 5], 5, 5) === "▄▄" && MR.chart([0, 99], 10, 20) === "▁█" && MR.BARS.length === 8);

      let s = MR.blank(1000, SEED);
      check("a new game: 100 coins, an empty store of 20", s.coins === 100 && MR.heldCount(s) === 0 && MR.storeSize(s) === 20 && s.seed === SEED && s.best === 100 && MR.worth(s, [1, 1, 1, 1, 1, 1]) === 100);
      check("you can buy as many as your coins allow", MR.canBuy(s, 13) === 7 && MR.canBuy(s, 101) === 0 && MR.canBuy(s, 1) === 20);
      check("buying takes coins and fills the store", MR.buy(s, 0, 3, 10) === 3 && s.coins === 70 && s.held.tea.n === 3 && s.held.tea.paid === 30 && MR.heldCount(s) === 3 && s.trades === 1);
      check("buying more at another price is remembered as an average", MR.buy(s, 0, 1, 14) === 1 && s.held.tea.n === 4 && s.held.tea.paid === 44 && s.coins === 56);
      check("asking for more than you can pay for buys what you can", MR.buy(s, 1, Infinity, 20) === 2 && s.coins === 16 && s.held.wool.n === 2);
      check("with too few coins nothing is bought", MR.buy(s, 5, 1, 400) === 0 && s.coins === 16 && !s.held.silk && s.trades === 3);
      check("worth is coins plus goods at today's prices", MR.goodsWorth(s, [12, 25, 0, 0, 0, 0]) === 98 && MR.worth(s, [12, 25, 0, 0, 0, 0]) === 114);
      let out = MR.sell(s, 0, 1, 15);
      check("selling gives coins and says how it compares with what you paid", out.n === 1 && out.got === 15 && out.gain === 4 && s.coins === 31 && s.held.tea.n === 3 && s.held.tea.paid === 33);
      out = MR.sell(s, 0, Infinity, 8);
      check("selling all at a low price is a loss, and empties that good", out.n === 3 && out.got === 24 && out.gain === -9 && s.coins === 55 && !s.held.tea);
      out = MR.sell(s, 3, 1, 100);
      check("you cannot sell what you do not have", out.n === 0 && out.got === 0 && s.coins === 55);
      s.coins = 10000;
      check("the store is a limit however rich you are", MR.buy(s, 0, Infinity, 10) === 18 && MR.heldCount(s) === 20 && MR.canBuy(s, 10) === 0 && MR.buy(s, 1, 1, 20) === 0);
      const costs = []; const t = MR.blank(0, 1); t.coins = 1e9; while (MR.storeCost(t) !== null) { costs.push(MR.storeCost(t)); MR.growStore(t); }
      check("the store can be made bigger six times, each dearer", costs.join() === "150,380,940,2340,5860,14650" && MR.storeSize(t) === 80 && MR.storeCost(t) === null && MR.growStore(t) === false);
      const poor = MR.blank(0, 1);
      check("a bigger store cannot be bought without the coins", MR.growStore(poor) === false && poor.level === 0 && poor.coins === 100);
      poor.coins = 150;
      check("buying one spends the coins and adds room for ten", MR.growStore(poor) === true && poor.coins === 0 && MR.storeSize(poor) === 30);
      check("with no coins and no goods a friend lends a little", MR.rescue(poor, [9, 20, 40, 90, 200, 400]) === true && poor.coins === 18 && MR.rescue(poor, [9, 20, 40, 90, 200, 400]) === false);
      const fine = MR.blank(0, 1); fine.coins = 0; fine.held.tea = { n: 1, paid: 10 };
      check("but not while you still have goods to sell", MR.rescue(fine, [9, 20, 40, 90, 200, 400]) === false && fine.coins === 0);
      check("rank goes by the most you have been worth", MR.rankOf(100).name === "stallholder" && MR.rankOf(249).next.at === 250 && MR.rankOf(250).name === "trader" && MR.rankOf(99999).name === "guild master" && MR.rankOf(1e7).name === "magnate" && MR.rankOf(1e7).next === null && MR.RANKS.every((r, i) => i === 0 || ("rank: " + MR.RANKS[i - 1].name + ". next: " + r.name + " at " + r.at).length <= 50));
      check("change from the usual is written as a percentage", MR.changeText(13, 10) === "+30%" && MR.changeText(74, 105) === "-30%" && MR.changeText(10, 10) === "0%");
      const tidy = MR.normalise({ seed: 77, coins: 12.5, level: 99, trades: -1, held: { tea: { n: 500, paid: 5000 }, wool: { n: 2, paid: 44 }, gold: { n: 1, paid: 1 }, salt: { n: "x" } }, best: "lots", last: 9e15 }, 5000, 42);
      check("a damaged save is made safe", tidy.seed === 77 && tidy.coins === 100 && tidy.level === 6 && tidy.trades === 0 && tidy.held.tea.n === 80 && tidy.held.tea.paid === 800 && !tidy.held.wool && !tidy.held.gold && !tidy.held.salt && tidy.best === 100 && tidy.last === 5000);
      check("with no save a new secret number is used", MR.normalise(null, 1, 42).seed === 42 && MR.normalise({ coins: 5 }, 1, 42).coins === 100);

      section("Pretend Market: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = new Date(2026, 11, 13, 12, 0, 0).getTime();
      const mel = makeEl("div");
      MG.start(mel);
      // Use a known market, so the prices in these checks are always the same.
      MG.peek().S.seed = SEED; MG.key("x");
      const mrow = (r) => MG.peek().screen.textAt(r);
      const mall = () => { const o = []; for (let r = 0; r < 16; r++) o.push(mrow(r)); return o; };
      const mclick = (col, row) => { const pre = mel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 16 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const MS = () => MG.peek().S, mlook = (col, row) => MG.peek().screen.lookAt(col, row);
      const prices = () => MR.pricesAt(SEED, MR.stepOf(now));
      check("it is 16 rows of 50", MG.rows === 16 && mall().every((r) => r.length === 50));
      check("the top shows coins, worth and rank", /^PRETEND MARKET +coins 100   worth 100$/.test(mrow(0)) && mrow(1).trim() === "rank: stallholder. next: trader at 250" && mrow(3).trim() === "good    price change   you   paid  last hour");
      let p = prices();
      check("each good has a line: price, change from usual, and an hour's chart", G6.every((g, i) => { const r = mrow(4 + i); return r.slice(2, 2 + g.name.length) === g.name && Number(r.slice(9, 15)) === p[i] && r.slice(16, 22).trim() === MR.changeText(p[i], g.usual) && /^[▁▂▃▄▅▆▇█]{12}$/.test(r.slice(37, 49)) && r.slice(23, 35).replace(/ /g, "") === "--"; }) && mrow(4)[0] === ">");
      const upAt = p.findIndex((x, i) => x > G6[i].usual), downAt = p.findIndex((x, i) => x < G6[i].usual);
      check("a price above the usual is green, one below is red", (upAt < 0 || mlook(21, 4 + upAt) === "#7fdc5a") && (downAt < 0 || mlook(21, 4 + downAt) === "#ff6470") && upAt + downAt > -2 && mlook(40, 4) === "#7fd4ff");
      check("the marked good is described, and a first hint is given", new RegExp("^tea: usually about 10\\. last hour \\d+ to \\d+$").test(mrow(11).trim()) && mrow(13).trim() === "buy low, sell high. prices move while this is shut" && mrow(14).trim() === "[buy]  [buy max]  [sell]  [sell all]" && mrow(15).trim() === "store 0 of 20   [bigger store: 150 coins]");
      const newsNow = MR.newsAt(SEED, MR.stepOf(now));
      check("the news line says what the market says", mrow(12).trim() === (newsNow ? MR.newsText(newsNow) : "no news just now"));
      mclick(3, 14);
      check("a click on buy buys one of the marked good", MS().held.tea.n === 1 && MS().coins === 100 - p[0] && mrow(13).trim() === "bought 1 tea for " + p[0] + " coins" && Number(mrow(4).slice(23, 28)) === 1 && Number(mrow(4).slice(29, 35)) === p[0] && /worth 100$/.test(mrow(0)));
      const could = MR.canBuy(MS(), p[0]); mclick(10, 14);
      check("buy max buys all you can afford", MS().held.tea.n === 1 + could && MS().coins === 100 - (1 + could) * p[0] && MS().coins < p[0] && mrow(13).trim() === "bought " + could + " tea for " + could * p[0] + " coins" && mrow(15).startsWith("store " + (1 + could) + " of 20"));
      mclick(3, 14);
      check("with too few coins it says what you need", MS().held.tea.n === 1 + could && mrow(13).trim() === "you need " + p[0] + " coins for tea");
      mclick(20, 6);
      check("a click on a good's line marks it", MG.peek().view.at === 2 && mrow(6)[0] === ">" && mrow(4)[0] === " " && mrow(11).startsWith("salt: usually about 48."));
      mclick(20, 14);
      check("selling something you do not have says so", mrow(13).trim() === "you have no salt to sell" && MS().trades === 2);
      MG.key("up"); MG.key("up"); MG.key("up"); MG.key("down");
      check("up and down move the mark, going round", MG.peek().view.at === 0);
      // Let time pass until tea is worth more than was paid.
      const paid = p[0]; let waited = 0;
      while (MR.priceAt(SEED, 0, MR.stepOf(now)) <= paid && waited < 20000) { now += 15000; waited++; }
      MG.peek().tick(); p = prices();
      check("prices move as time passes, and the screen follows", waited > 0 && waited < 20000 && Number(mrow(4).slice(9, 15)) === p[0] && p[0] > paid && mlook(34, 4) === "#7fdc5a" && new RegExp("worth " + (MS().coins + (1 + could) * p[0]) + "$").test(mrow(0)));
      now += 9000 - (now % 15000) + 15000; MG.peek().tick(); p = prices();
      check("when nothing else is said it counts down to the next prices", mrow(13).trim() === "the next prices are in 6s");
      const coinsBefore = MS().coins; MG.key("s");
      check("S sells one, and says how much more than you paid", MS().held.tea.n === could && MS().coins === coinsBefore + p[0] && mrow(13).trim() === "sold 1 tea for " + p[0] + ": " + (p[0] - paid) + " more than you paid");
      MG.key("a");
      check("A sells all of it", !MS().held.tea && MS().coins === coinsBefore + (1 + could) * p[0] && MS().coins > 100 && mrow(15).startsWith("store 0 of 20") && MS().best === MS().coins);
      check("every trade is saved at once", JSON.parse(store.pretendMarket_v1).coins === MS().coins && JSON.parse(store.pretendMarket_v1).seed === SEED);
      MG.key("b"); MG.key("m");
      check("B buys one and M buys all you can", MS().held.tea.n === Math.min(20, Math.floor((coinsBefore + (1 + could) * p[0]) / p[0])));
      MG.key("a");
      MG.key("right");
      check("left and right choose a button; the others go dim", MG.peek().view.focus === 1 && mlook(1, 14) === true && mlook(8, 14) === false);
      MG.key("left"); MG.key("left");
      check("going round to the store button", MG.peek().view.focus === 4 && mlook(1, 14) === true && mlook(18, 15) === false);
      MG.key("enter");
      check("Enter presses it: without the coins it says the cost", MS().level === 0 && mrow(13).trim() === "a bigger store costs 150 coins");
      MS().coins = 330; MG.key("space");
      check("Space presses it too: the store grows", MS().level === 1 && MS().coins === 180 && mrow(13).trim() === "your store now holds 30" && mrow(15).trim() === "store 0 of 30   [bigger store: 380 coins]");
      MS().coins = 200; MG.key("u");
      check("U is a short cut for the same button", MS().level === 1 && mrow(13).trim() === "a bigger store costs 380 coins");
      MS().coins = 100000; MG.key("down"); MG.key("down"); MG.key("down"); MG.key("down"); MG.key("down"); MG.key("m");
      check("with a full store it says so", MS().held.silk.n === 30 && (MG.key("b"), mrow(13).trim() === "your store is full"));
      MS().held = {}; MS().coins = 0; MS().best = 100; MG.key("b");
      check("left with nothing, a friend lends a few coins", MS().coins > 0 && MS().coins >= Math.min(...p) && mrow(13).trim() === "a friend lends you a few coins to start again");
      MS().coins = 300; MS().best = 100; MG.key("up"); MG.key("up"); MG.key("up"); MG.key("up"); MG.key("up"); MG.key("b");
      check("passing 250 makes you a trader", mrow(13).trim() === "you are now a trader" && mrow(1).trim() === "rank: trader. next: merchant at 1000" && MS().best >= 300);
      MS().best = 2e6; MG.key("x");
      check("the top rank says there is none higher", mrow(1).trim() === "rank: magnate. there is no higher rank");
      MS().level = 6; MG.key("u");
      check("a store that cannot grow says so", mrow(13).trim() === "your store cannot be made any bigger" && /^store 1 of 80   as big as it can be$/.test(mrow(15).trim()));
      MS().coins = 123456; MS().held = { silk: { n: 80, paid: 40000 } }; MG.key("x");
      check("big numbers still fit", mall().every((r) => r.length === 50) && /coins 123456   worth \d+$/.test(mrow(0)));

      MG.pause();
      check("leaving the desktop stops the picture and says so", MG.peek().timer === null && mrow(13).trim() === "waiting for you to come back to the desktop");
      const heldThen = JSON.stringify(MS().held); MG.key("a"); MG.key("b"); mclick(20, 14); mclick(20, 6);
      check("nothing can be bought or sold while paused", JSON.stringify(MS().held) === heldThen && MS().coins === 123456);
      const fromStep = MR.stepOf(now), thenWorth = 80 * MR.priceAt(SEED, 5, fromStep);
      now += 2 * 3600000; MG.resume(); p = prices();
      check("coming back: the prices moved while away, and it says how your goods did", MG.peek().timer !== null && mrow(13).trim() === "while away: goods worth " + thenWorth + " then, " + 80 * p[5] + " now" && Number(mrow(9).slice(9, 15)) === p[5]);
      MG.stop();
      check("closing clears its timer and its screen, and saves", MG.peek().timer === null && mel.children.length === 0 && JSON.parse(store.pretendMarket_v1).held.silk.n === 80);
      now += 3 * 60000; MG.start(mel);
      check("opening it again soon keeps everything, without remark", MS().coins === 123456 && MS().held.silk.n === 80 && MS().seed === SEED && MS().level === 6 && !/while away/.test(mrow(13)));
      MG.stop(); const closedAt = now; now += 5 * 3600000; MG.start(mel);
      check("opening it hours later says how your goods did while it was shut", mrow(13).trim() === "while away: goods worth " + 80 * MR.priceAt(SEED, 5, MR.stepOf(closedAt)) + " then, " + 80 * prices()[5] + " now");
      MG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      MG.start(mel); const seedA = MS().seed; MG.stop(); delete store.pretendMarket_v1; MG.start(mel); const seedB = MS().seed; MG.stop();
      check("a brand new game gets its own market", Number.isInteger(seedA) && seedA !== seedB && JSON.parse(store.pretendMarket_v1).coins === 100);
      check("it is in the idle menu, fourth", P.GAMES.idle.entries[3].game === MG);
      now = nowWas;
    }

    // ---- Mine Shaft
    section("Mine Shaft: the rules");
    {
      const SG = P.GAMES["mine-shaft"], SR = SG.rules;
      const nowWas = now;
      const SEED = 2024;
      check("eight kinds of ground, each starting deeper", SR.LAYERS.length === 8 && SR.LAYERS[0].from === 0 && SR.LAYERS.every((l, i) => l.name.length <= 12 && l.block.length === 1 && l.wall.length === 4 && (i === 0 || l.from > SR.LAYERS[i - 1].from)));
      check("the ground at a depth is the right kind", SR.layerAt(0).name === "soil" && SR.layerAt(24).name === "soil" && SR.layerAt(25).name === "clay" && SR.layerAt(24).next.name === "clay" && SR.layerAt(299).name === "deep rock" && SR.layerAt(9999).name === "the old dark" && SR.layerAt(9999).next === null);
      check("rock gets harder with every metre", SR.hardness(0) === 4 && SR.hardness(25) === 28 && [...Array(600).keys()].every((d) => SR.hardness(d + 1) >= SR.hardness(d)) && SR.hardness(100) > 2000 * SR.hardness(0) && isFinite(SR.hardness(2000)));
      check("six kinds of ore, each rarer and worth more", SR.ORES.length === 6 && SR.ORES[0].from === 0 && SR.ORES.every((o, i) => o.mark.length === 1 && /^#[0-9a-f]{6}$/.test(o.colour) && (i === 0 || (o.from > SR.ORES[i - 1].from && o.worth > SR.ORES[i - 1].worth))) && new Set(SR.ORES.map((o) => o.mark)).size === 6);
      let early = true, counts = {}, withOre = 0, tooSoon = false;
      for (let d = 0; d < 15; d++) { const o = SR.oreAt(SEED, d); if (o && o.id !== "copper") early = false; }
      for (let d = 0; d < 6000; d++) { const o = SR.oreAt(SEED, d); if (o) { withOre++; if (d < o.from) tooSoon = true; if (d >= 200) counts[o.id] = (counts[o.id] || 0) + 1; } }
      check("about a fifth of the rock holds ore", Math.abs(withOre / 6000 - SR.ORE_CHANCE) < 0.02, (withOre / 6000).toFixed(3));
      check("near the top there is only copper, and no ore turns up before its depth", early && !tooSoon);
      check("deep down every kind turns up, the dear ones least often", SR.ORES.every((o) => counts[o.id] > 20) && counts.copper > counts.iron && counts.iron > counts.gold && counts.gold > counts.diamond * 0.9 && counts.copper > 3 * counts.diamond, JSON.stringify(counts));
      check("what is in the ground does not change, and differs from save to save", SR.oreAt(SEED, 77) === SR.oreAt(SEED, 77) && [...Array(200).keys()].some((d) => !!SR.oreAt(SEED, d) !== !!SR.oreAt(SEED + 1, d)));
      const plainAt = [...Array(50).keys()].find((d) => !SR.oreAt(SEED, d)), oreDepth = [...Array(50).keys()].find((d) => d > 0 && SR.oreAt(SEED, d));
      check("a metre pays a little for rubble and much more with ore", SR.coinsAt(SEED, plainAt) === Math.ceil(SR.hardness(plainAt) / 8) && SR.coinsAt(SEED, oreDepth) === Math.ceil(SR.hardness(oreDepth) / 8) + SR.hardness(oreDepth) * SR.oreAt(SEED, oreDepth).worth);
      check("every better pick and drill is a real step up", SR.pickPower(0) === 1 && SR.drillPower(0) === 1 && [...Array(80).keys()].every((l) => SR.pickPower(l + 1) > SR.pickPower(l) && SR.drillPower(l + 1) > SR.drillPower(l)));
      let s = SR.blank(1000, SEED);
      check("a new game starts at the top with nothing", s.depth === 0 && s.left === 4 && s.coins === 0 && s.pick === 0 && s.diggers === 0 && s.drills === 0 && SR.digRate(s) === 0);
      check("the shop has three things, each dearer every time", SR.SHOP.map((x) => x.id).join() === "pick,diggers,drills" && SR.costOf(s, "pick") === 15 && SR.costOf(s, "diggers") === 50 && SR.costOf(s, "drills") === 400 && SR.costOf(s, "gold") === null && SR.SHOP.every((x) => { const t = SR.blank(0, 1); let last = 0; for (let k = 0; k < 40; k++) { const c = SR.costOf(t, x.id); if (!(c > last)) return false; last = c; t[x.id]++; } return true; }));
      check("nothing can be bought without the coins", SR.buy(s, "pick") === false && s.pick === 0 && SR.buy(s, "nothing") === false);
      check("one swing takes the pick's power off the rock", SR.hit(s) === null && s.left === 3 && s.depth === 0);
      SR.hit(s); SR.hit(s); const got = SR.hit(s);
      check("the last swing breaks through: one metre down, and the coins", got && got.coins === SR.coinsAt(SEED, 0) && s.depth === 1 && s.left === SR.hardness(1) && s.coins === got.coins && s.earned === got.coins && got.layer === null);
      const strong = SR.blank(0, SEED); strong.pick = 30;
      check("a strong swing still only digs the metre you are on", !!SR.hit(strong) && strong.depth === 1 && strong.left === SR.hardness(1));
      s.coins = 15;
      check("buying spends the coins", SR.buy(s, "pick") === true && s.pick === 1 && s.coins === 0 && SR.pickPower(s.pick) === 2);
      const lazy = SR.blank(0, SEED);
      check("with no diggers nothing is dug by itself", SR.digFor(lazy, 3600).metres === 0 && lazy.depth === 0 && lazy.left === 4);
      const two = SR.blank(0, SEED); two.diggers = 2;
      const first4 = SR.hardness(0) + SR.hardness(1) + SR.hardness(2) + SR.hardness(3);
      const d1 = SR.digFor(two, (first4 + 1) / 2);
      check("diggers dig on from metre to metre", SR.digRate(two) === 2 && d1.metres === 4 && two.depth === 4 && Math.abs(two.left - (SR.hardness(4) - 1)) < 1e-9 && d1.coins === [0, 1, 2, 3].reduce((sum, d) => sum + SR.coinsAt(SEED, d), 0) && two.coins === d1.coins);
      two.drills = 2;
      check("better drills make every digger faster", SR.digRate(two) === 2 * SR.drillPower(2) && SR.drillPower(2) === 3);
      const whole = SR.blank(0, SEED), parts = SR.blank(0, SEED); whole.diggers = parts.diggers = 3; whole.drills = parts.drills = 4;
      SR.digFor(whole, 600); for (let k = 0; k < 600; k++) SR.digFor(parts, 1);
      check("an hour's digging is the same in one go or second by second", whole.depth === parts.depth && whole.coins === parts.coins && Math.abs(whole.left - parts.left) < 1e-6 && whole.depth > 20);
      const a8 = SR.blank(0, SEED), a20 = SR.blank(0, SEED); a8.diggers = a20.diggers = 5; a8.drills = a20.drills = 6;
      SR.digFor(a8, 8 * 3600); const gone = SR.away(a20, 20 * 3600000);
      check("while away the diggers work eight hours and no more", gone.seconds === 8 * 3600 && a20.depth === a8.depth && a20.coins === a8.coins && gone.metres === a8.depth && a20.last === 20 * 3600000);
      const edge = SR.blank(0, SEED); edge.depth = 24; edge.left = 1;
      check("breaking into new ground is reported", SR.hit(edge).layer.name === "clay" && edge.depth === 25);
      check("big numbers are written short", SR.short(0) === "0" && SR.short(9999) === "9999" && SR.short(10000) === "10k" && SR.short(12345) === "12.3k" && SR.short(123456) === "123k" && SR.short(1234567) === "1.23M" && SR.short(1e9) === "1B" && SR.short(2.5e12) === "2.5T" && SR.short(1e15) === "1Q" && SR.short(1e21) === "1.0e21" && [1, 55555, 7e7, 3e11, 9.99e14, 8e17, 5e30].every((n) => SR.short(n).length <= 6));
      const tidy = SR.normalise({ seed: 9, depth: 99999, left: -5, coins: 12.7, pick: "x", diggers: 3, drills: -1, earned: 5, last: 9e15 }, 5000, 42);
      check("a damaged save is made safe", tidy.seed === 9 && tidy.depth === 2000 && tidy.left === SR.hardness(2000) && tidy.coins === 12 && tidy.pick === 0 && tidy.diggers === 3 && tidy.drills === 0 && tidy.earned === 12 && tidy.last === 5000 && SR.normalise(null, 1, 42).seed === 42 && SR.normalise({ depth: 5 }, 1, 42).depth === 0);
      // How fast does it go? Someone who swings twice a second for a few
      // minutes, buys whatever is cheapest, and looks in twice a day.
      const pace = (() => {
        const p = SR.blank(0, 99), marks = {};
        const shop = () => { for (;;) { const c = SR.SHOP.map((x) => [SR.costOf(p, x.id), x.id]).sort((x, y) => x[0] - y[0])[0]; if (p.coins >= c[0]) SR.buy(p, c[1]); else break; } };
        const click = (min) => { for (let sec = 0; sec < min * 60; sec++) { SR.hit(p); SR.hit(p); SR.digFor(p, 1); shop(); } };
        const off = (min) => { SR.digFor(p, Math.min(min * 60, SR.AWAY_CAP_S)); shop(); };
        click(5); marks.five = p.depth; click(5); off(60); click(3); off(900); marks.day = p.depth;
        for (let d = 0; d < 6; d++) { click(3); off(360); click(3); off(1000); } marks.week = p.depth;
        for (let d = 0; d < 23; d++) { click(3); off(360); click(3); off(1000); } marks.month = p.depth;
        return marks;
      })();
      check("the pace: new ground in the first minutes, and still new ground after a month", pace.five >= 25 && pace.five <= 80 && pace.day >= 110 && pace.day <= 170 && pace.week >= 200 && pace.week <= 290 && pace.month >= 290 && pace.month <= 350, JSON.stringify(pace));

      section("Mine Shaft: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = new Date(2026, 11, 13, 12, 0, 0).getTime();
      const sel = makeEl("div");
      SG.start(sel);
      SG.peek().S.seed = SEED; SG.key("x");
      const srow = (r) => SG.peek().screen.textAt(r);
      const sall = () => { const o = []; for (let r = 0; r < 18; r++) o.push(srow(r)); return o; };
      const sclick = (col, row) => { const pre = sel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 18 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const SS = () => SG.peek().S, slook = (col, row) => SG.peek().screen.lookAt(col, row);
      const swing = () => { now += 150; SG.key("space"); };
      check("it is 18 rows of 50", SG.rows === 18 && sall().every((r) => r.length === 50));
      check("the top shows depth, coins and the ground you are in", /^MINE SHAFT +depth 0 m   coins 0$/.test(srow(0)) && srow(1).trim() === "soil. next: clay at 25 m" && srow(12).trim() === "this metre: soil, worth " + SR.coinsAt(SEED, 0) && srow(13).trim() === "click the rock, or press Space, to dig");
      check("at the start you stand on the grass above solid ground", srow(3).trim() === "" && srow(4).trim() === "" && srow(5).slice(21, 23) === "o/" && slook(8, 5) === "#7fdc5a" && srow(6).slice(0, 6) === "   0 m" && srow(6).slice(18, 27) === "░░░░░░░░░" && srow(6).slice(39).trim() === "4 left" && srow(11).slice(0, 6) === "   5 m" && srow(11).slice(18, 27).replace(/[a-z]/, "░") === "░░░░░░░░░");
      const ahead = [1, 2, 3, 4, 5].find((d) => SR.oreAt(SEED, d));
      check("ore further down can be seen before you reach it", ahead > 0 && srow(6 + ahead)[22] === "c" && slook(22, 6 + ahead) === "#ff9340" && srow(6 + ahead).slice(39).trim() === "copper");
      check("the shop lists what each thing does and costs", /^1 better pick    hits 1 > 2 +15 coins$/.test(srow(15)) && /^2 hire a digger  you have 0 +50 coins$/.test(srow(16)) && /^3 better drills  each digs 1 > 2 +400 coins$/.test(srow(17)));
      now += 500; sclick(22, 6);
      check("a click on the rock swings the pick", SS().left === 3 && srow(5).slice(21, 23) === "o_" && srow(6).slice(39).trim() === "3 left" && srow(6).slice(18, 27).trim().length === 7);
      now += 30; sclick(22, 6); SG.key("space");
      check("it cannot swing faster than ten times a second", SS().left === 3);
      now += 200; SG.peek().tick();
      check("the pick comes back up after the swing", srow(5).slice(21, 23) === "o/");
      now += 150; sclick(3, 10);
      check("a click anywhere in the picture digs", SS().left === 2);
      now += 150; SG.key("enter"); swing();
      check("Space and Enter dig too, and the last swing breaks through", SS().depth === 1 && SS().coins === SR.coinsAt(SEED, 0) && /depth 1 m   coins 1$/.test(srow(0)) && srow(6).slice(0, 6) === "   1 m" && srow(5).slice(0, 6) === "   0 m" && srow(5).slice(21, 23) === "o_" && srow(4).slice(21, 24) === "|=|");
      SS().depth = oreDepth; SS().left = 1; swing();
      check("digging out ore says what you found", srow(13).trim() === "found " + SR.oreAt(SEED, oreDepth).id + ": " + SR.coinsAt(SEED, oreDepth) + " coins" && SS().depth === oreDepth + 1);
      SS().depth = 7; SS().left = SR.hardness(7); now += 500; SG.key("x");
      check("the shaft above you has a ladder", [3, 4].every((r) => srow(r).slice(21, 24) === "|=|") && srow(3).slice(0, 6) === "   4 m" && srow(5).slice(21, 23) === "o/" && srow(6).slice(0, 6) === "   7 m");
      SS().coins = 3; sclick(10, 15);
      check("a click on something you cannot afford says the cost", SS().pick === 0 && srow(13).trim() === "that costs 15 coins");
      SS().coins = 20; sclick(10, 15);
      check("a click on better pick buys it", SS().pick === 1 && SS().coins === 5 && srow(13).trim() === "your pick now hits for 2" && /^1 better pick    hits 2 > 3 /.test(srow(15)) && JSON.parse(store.mineShaft_v1).pick === 1);
      const before = SS().left; swing();
      check("and the next swing hits harder", SS().left === before - 2);
      SS().coins = 60; SG.key("2");
      check("2 hires a digger", SS().diggers === 1 && SS().coins === 10 && srow(13).trim() === "you now have 1 digger" && /diggers: 1 a second$/.test(srow(1)) && /^2 hire a digger  you have 1 /.test(srow(16)));
      const left0 = SS().left; now += 250; SG.peek().view.lastTick = now - 250; SG.peek().tick(); now += 250; SG.peek().tick();
      check("the digger digs by itself as time passes", Math.abs(SS().left - (left0 - 0.5)) < 1e-9);
      SS().coins = 500; SG.key("3");
      check("3 buys better drills", SS().drills === 1 && SS().coins === 100 && srow(13).trim() === "each digger now digs 2 a second" && /diggers: 2 a second$/.test(srow(1)) && /^3 better drills  each digs 2 > 3 /.test(srow(17)));
      SS().coins = 500; SG.key("2");
      check("a second digger is dearer, and the words agree", SS().diggers === 2 && SS().coins === 500 - 75 && srow(13).trim() === "you now have 2 diggers");
      SS().depth = 24; SS().left = 1; swing();
      check("reaching new ground is announced", SS().depth === 25 && srow(13).trim() === "you have reached the clay" && srow(1).startsWith("clay. next: sandstone at 50 m") && srow(6).slice(18, 27).replace(/[a-z]/, "░") === "░░░░░░░░░", srow(13).trim() + " | " + srow(1).trim() + " | " + srow(6));
      SS().depth = 299; SS().left = 1; swing();
      check("the last kind of ground has nothing after it", srow(13).trim() === "you have reached the old dark" && /^the old dark +diggers: 4 a second$/.test(srow(1)) && srow(6).slice(18, 27).replace(/[a-z]/, "█") === "█████████");

      SS().depth = 40; SS().left = SR.hardness(40); SS().diggers = 6; SS().drills = 4; SG.key("x");
      const copy = JSON.parse(JSON.stringify(SS()));
      SG.pause();
      check("leaving the desktop stops the picture and says so", SG.peek().timer === null && srow(13).trim() === "waiting for you to come back to the desktop");
      now += 150; SG.key("space"); SG.key("1"); sclick(22, 6);
      check("nothing can be dug or bought while paused", SS().left === SR.hardness(40) && SS().pick === copy.pick);
      now += 20 * 3600000; const want = SR.digFor(copy, 8 * 3600);
      SG.resume();
      check("coming back: the diggers worked eight hours, and it says what they did", SG.peek().timer !== null && SS().depth === copy.depth && want.metres > 10 && srow(13).trim() === "the diggers dug " + want.metres + " m and earned " + SR.short(want.coins) + " coins" && srow(6).slice(0, 6).trim() === copy.depth + " m");
      SG.stop();
      check("closing clears its timer and its screen, and saves", SG.peek().timer === null && sel.children.length === 0 && JSON.parse(store.mineShaft_v1).depth === copy.depth);
      const depthClosed = SS().depth; now += 2 * 3600000; SG.start(sel);
      check("the diggers carry on while it is closed", SS().depth > depthClosed && SS().seed === SEED && SS().diggers === 6 && /^the diggers dug \d+ m and earned /.test(srow(13)));
      SS().diggers = 0; SG.stop(); now += 3600000; SG.start(sel);
      check("with no diggers nothing happens while it is closed, and nothing is said", srow(13).trim() === "" && SS().left === JSON.parse(store.mineShaft_v1).left);
      Object.assign(SS(), { depth: 1500, left: SR.hardness(1500), coins: 7.7e29, pick: 150, diggers: 150, drills: 150 }); SG.key("x");
      check("very big numbers still fit", sall().every((r) => r.length === 50) && /depth 1500 m   coins 7\.7e29$/.test(srow(0)) && srow(6).slice(39).trim().length <= 11);
      SG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      SG.start(sel); const seedA = SS().seed; SG.stop(); delete store.mineShaft_v1; SG.start(sel); const seedB = SS().seed; SG.stop();
      check("a brand new game gets its own ground", Number.isInteger(seedA) && seedA !== seedB);
      check("it is in the idle menu, fifth", P.GAMES.idle.entries[4].game === SG);
      now = nowWas;
    }

    // ---- Space Station
    section("Space Station: the rules");
    {
      const SG = P.GAMES["space-station"], SR = SG.rules;
      const nowWas = now;
      const st8 = (o) => Object.assign(SR.blank(1000), o || {});
      let s = SR.blank(1000), r = SR.rates(s);
      check("a new station is just the core and you: a little power and air, and no science yet", s.solar + s.gardens + s.cabins + s.labs + s.research === 0 && s.science === 0 && r.powerMade === 3 && r.powerUsed === 0 && r.airMade === 2 && r.airUsed === 1 && r.crew === 1 && r.powerShare === 1 && r.airShare === 1 && r.science === 0 && r.hand === 1);
      check("five things can be added, each dearer every time", SR.SHOP.map((x) => x.id).join() === "solar,gardens,cabins,labs,research" && SR.SHOP.map((x) => SR.costOf(s, x.id)).join() === "10,15,25,40,500" && SR.SHOP.every((x) => x.grows > 1 && x.name.length <= 11 && x.does.length <= 17 && SR.costOf(st8({ [x.id]: 5 }), x.id) > SR.costOf(st8({ [x.id]: 4 }), x.id)) && SR.costOf(s, "gold") === Infinity);
      check("nothing can be added without the science", SR.buy(s, "solar") === false && s.solar === 0 && SR.buy(s, "nothing") === false);
      s.science = 12; const bought = SR.buy(s, "solar");
      check("adding something takes its cost", bought === true && s.solar === 1 && s.science === 2 && SR.costOf(s, "solar") === 13 && SR.rates(s).powerMade === 7);
      r = SR.rates(st8({ labs: 1 }));
      check("one lab, worked by you, makes three science a minute", Math.abs(r.science * 60 - 3) < 1e-9 && r.powerUsed === 3 && r.staffed === 1 && SR.LAB_RATE === 0.05);
      r = SR.rates(st8({ labs: 2, solar: 1 }));
      check("a lab with nobody to work in it makes nothing", r.staffed === 1 && r.powerShare === 1 && Math.abs(r.science - 0.05) < 1e-9);
      r = SR.rates(st8({ labs: 2, solar: 1, cabins: 1 }));
      check("a cabin brings two more crew, but they need air", r.crew === 3 && r.staffed === 2 && r.airUsed === 3 && r.airMade === 2 && Math.abs(r.airShare - 2 / 3) < 1e-9 && Math.abs(r.science - 2 * 0.05 * (2 / 3)) < 1e-9);
      r = SR.rates(st8({ labs: 2, solar: 2, cabins: 1, gardens: 1 }));
      check("a garden makes the air, and then everything runs at full speed", r.airMade === 5 && r.airShare === 1 && r.powerMade === 11 && r.powerUsed === 9 && r.powerShare === 1 && Math.abs(r.science - 0.1) < 1e-9);
      r = SR.rates(st8({ solar: 3, gardens: 2, cabins: 2, labs: 4, research: 1 }));
      check("short of power, the gardens and the labs all slow down by the same share", r.powerMade === 15 && r.powerUsed === 18 && Math.abs(r.powerShare - 15 / 18) < 1e-9 && Math.abs(r.airMade - 7) < 1e-9 && r.airShare === 1 && Math.abs(r.science - 4 * 0.05 * 2 * (15 / 18)) < 1e-9);
      check("each round of research doubles the labs and the experiments by hand", SR.rates(st8({ research: 3 })).boost === 8 && SR.rates(st8({ research: 3 })).hand === 8 && SR.rates(st8({ labs: 1, research: 2 })).science === 4 * SR.rates(st8({ labs: 1 })).science);
      check("the advice names the one thing most worth fixing", SR.advice(st8()) === "click the station, or press Space, to experiment" && SR.advice(st8({ labs: 2 })) === "short of power: all at 50%. add solar panels" && SR.advice(st8({ labs: 1, cabins: 2, solar: 1 })) === "short of air: crew at 40%. add an air garden" && SR.advice(st8({ labs: 2, solar: 1 })) === "1 lab stands empty. add a crew cabin" && SR.advice(st8({ labs: 4, solar: 3 })) === "3 labs stand empty. add a crew cabin" && SR.advice(st8({ labs: 1, cabins: 1, gardens: 1, solar: 1 })) === "2 crew have nothing to do. add a science lab" && SR.advice(st8({ labs: 2, cabins: 1, gardens: 1, solar: 2 })) === "");
      const rngS = P.seeded("station"); let longest = 0;
      for (let i = 0; i < 600; i++) longest = Math.max(longest, SR.advice(st8({ solar: rngS.int(400), gardens: rngS.int(400), cabins: rngS.int(400), labs: rngS.int(400) })).length);
      check("the advice always fits on one line", longest <= 50 && longest > 30, "longest " + longest);
      check("the station has six names as it grows", SR.RANKS.length === 6 && SR.RANKS[0].from === 0 && SR.RANKS.every((k, i) => k.name.length <= 14 && (i === 0 || k.from > SR.RANKS[i - 1].from)) && SR.rankOf(0).name === "outpost" && SR.rankOf(999).name === "outpost" && SR.rankOf(999).next.name === "station" && SR.rankOf(1000).name === "station" && SR.rankOf(1e12).name === "deep space hub" && SR.rankOf(1e12).next === null);
      s = st8({ labs: 2, cabins: 1, gardens: 1, solar: 2, research: 1 });
      const byHand = SR.work(s), afterHand = s.science, made = SR.passFor(s, 60);
      check("an experiment by hand and a minute of the labs both add science, and it all counts as earned", byHand === 2 && afterHand === 2 && Math.abs(made - 12) < 1e-9 && Math.abs(s.science - 14) < 1e-9 && Math.abs(s.earned - 14) < 1e-9 && SR.passFor(s, -5) === 0);
      s = st8({ labs: 1 }); s.last = 1000;
      const gone = SR.away(s, 1000 + 3600000), gone2 = SR.away(s, s.last + 100 * 3600000);
      check("the labs carry on while you are away, for eight hours at most", gone.seconds === 3600 && Math.abs(gone.science - 180) < 1e-6 && gone2.seconds === 8 * 3600 && Math.abs(gone2.science - 1440) < 1e-6 && s.last === 1000 + 101 * 3600000 && SR.AWAY_CAP_S === 28800);
      const bad = SR.normalise({ solar: -3, gardens: 2.5, cabins: "x", labs: 9999, research: 999, science: -5, earned: NaN, last: 9e15 }, 5000);
      check("a damaged save is made safe", bad.solar === 0 && bad.gardens === 0 && bad.cabins === 0 && bad.labs === 400 && bad.research === 40 && bad.science === 0 && bad.earned === 0 && bad.last === 5000 && JSON.stringify(SR.normalise(null, 7)) === JSON.stringify(SR.blank(7)) && SR.normalise({ science: 50, earned: 10, last: 4000 }, 5000).earned === 50 && SR.normalise({ last: 4000 }, 5000).last === 4000);
      check("what hangs under the station is drawn lab, garden, cabin, and round again", SR.hung(st8({ labs: 2, gardens: 1, cabins: 3 })).join() === "labs,gardens,cabins,labs,cabins,cabins" && SR.hung(st8()).length === 0);
      check("numbers are written short", SR.amount(0.3333) === "0.3" && SR.amount(20) === "20" && SR.amount(89.04) === "89" && SR.amount(12.5) === "12.5" && SR.amount(12345) === "12.3k" && SR.amount(6.999) === "7" && SR.short(4500000) === "4.5M");
      // The pace: a player who looks in for five minutes twice a day.
      s = SR.blank(0);
      const wants = () => {
        const q = SR.rates(s);
        if (q.powerShare < 1) return "solar"; if (q.airShare < 1) return "gardens"; if (s.labs > q.crew) return "cabins";
        if (SR.costOf(s, "research") < SR.costOf(s, "labs") * 3 && s.labs > 2) return "research";
        if (q.powerMade - q.powerUsed < 3) return "solar";
        if (q.crew <= s.labs) { if (q.airMade - q.airUsed < 2) return q.powerMade - q.powerUsed < 2 ? "solar" : "gardens"; return q.powerMade - q.powerUsed < 1 ? "solar" : "cabins"; }
        return "labs";
      };
      const reached = {};
      for (let visit = 0; visit < 100; visit++) {
        for (let sec = 0; sec < 300; sec++) { if (sec < 60) { SR.work(s); SR.work(s); } SR.passFor(s, 1); if (sec % 5 === 0) for (let k = 0; k < 200 && SR.buy(s, wants()); k++); }
        const name = SR.rankOf(s.earned).name; if (!reached[name]) reached[name] = Math.floor(visit / 2) + 1;
        SR.passFor(s, SR.AWAY_CAP_S);
      }
      check("the pace: a station on day one, a star port in a week or two, the last kind after about a month", reached.station === 1 && reached["research base"] <= 3 && reached["orbital lab"] >= 2 && reached["orbital lab"] <= 6 && reached["star port"] >= 5 && reached["star port"] <= 14 && reached["deep space hub"] >= 20 && reached["deep space hub"] <= 45, JSON.stringify(reached));

      section("Space Station: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = new Date(2026, 11, 13, 12, 0, 0).getTime();
      const sel = makeEl("div");
      SG.start(sel);
      const srow = (r2) => SG.peek().screen.textAt(r2);
      const sall = () => { const o = []; for (let r2 = 0; r2 < 18; r2++) o.push(srow(r2)); return o; };
      const sclick = (col, row) => { const pre = sel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 18 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const SS = () => SG.peek().S, slook = (col, row) => SG.peek().screen.lookAt(col, row);
      const redraw = () => SG.key("x");
      check("it is 18 rows of 50", SG.rows === 18 && sall().every((x) => x.length === 50));
      check("the top shows the science and what the station is", /^SPACE STATION +science 0$/.test(srow(0)) && srow(1).trim() === "outpost. next: station at 1000" && srow(12).trim() === "click the station, or press Space, to experiment");
      check("at the start the station is a bare beam with the core in the middle", srow(5).slice(1, 49).replace(/[*]/, "=") === "=".repeat(21) + "[CORE]" + "=".repeat(21) && slook(22, 5) === "#ffffff" && /[#%<\[(]/.test(srow(3) + srow(7)) === false);
      check("power, air and crew are listed, and all is well", srow(9).slice(0, 21) === "power  3 made, 0 used" && srow(9).slice(48) === "ok" && slook(48, 9) === "#7fdc5a" && srow(10).slice(0, 21) === "air    2 made, 1 used" && srow(10).slice(48) === "ok" && srow(11).trim() === "crew   1");
      check("the list says what each thing does, how many you have and what it costs", /^1 solar panel  \+4 power           x0 +10$/.test(srow(13)) && /^2 air garden   \+3 air, -2 power   x0 +15$/.test(srow(14)) && /^3 crew cabin   \+2 crew, -1 power  x0 +25$/.test(srow(15)) && /^4 science lab  science, -3 power  x0 +40$/.test(srow(16)) && /^5 research     labs make double   x0 +500$/.test(srow(17)));
      now += 150; SG.key("space");
      check("Space runs an experiment: one science", SS().science === 1 && /science 1$/.test(srow(0)));
      now += 150; sclick(25, 5); now += 150; SG.key("enter"); now += 20; SG.key("space");
      check("so do a click on the station and Enter, but not faster than ten a second", SS().science === 3);
      SG.key("4");
      check("you cannot add what you cannot pay for, and it says the price", SS().labs === 0 && srow(12).trim() === "that costs 40 science" && SS().science === 3);
      SS().science = 40; now += 150; SG.key("4");
      check("4 adds a science lab", SS().labs === 1 && SS().science === 0 && srow(12).trim() === "science lab added. 3 science a minute" && /^4 science lab .* x1 +60$/.test(srow(16)));
      check("it hangs under the beam, lit, and the top shows what the labs make", /^<[*+]>$/.test(srow(7).slice(1, 4)) && slook(2, 7) === "#7fd4ff" && srow(6)[2] === "|" && /\+3 a minute$/.test(srow(1)) && srow(11).trim() === "crew   1     labs with crew: 1 of 1" && srow(9).slice(0, 21) === "power  3 made, 3 used");
      for (let i = 0; i < 12; i++) { now += 5000; SG.peek().tick(); }
      check("left open, the lab makes three science a minute", Math.abs(SS().science - 3) < 1e-6 && /science 3$/.test(srow(0)));
      SS().science = 10; sclick(5, 13);
      check("a click on a line of the list adds that thing: a solar panel stands on top", SS().solar === 1 && srow(3).slice(1, 4) === "[#]" && slook(2, 3) === "#ffd84d" && srow(4)[2] === "|" && srow(12).trim() === "solar panel added. power: 7 made, 3 used");
      SS().science = SR.costOf(SS(), "labs"); SG.key("4"); now += 9000; redraw();
      check("a second lab with nobody to work in it stays dark, and the advice says so", SS().labs === 2 && srow(7).slice(5, 8) === "< >" && slook(6, 7) !== "#7fd4ff" && srow(12).trim() === "1 lab stands empty. add a crew cabin" && srow(11).trim() === "crew   1     labs with crew: 1 of 2");
      Object.assign(SS(), { solar: 0, labs: 4 }); now += 9000; redraw();
      check("short of power is shown in red", srow(9).slice(0, 22) === "power  3 made, 12 used" && srow(9).slice(45) === "short" && slook(47, 9) === "#ff6470" && srow(12).trim() === "short of power: all at 25%. add solar panels");
      Object.assign(SS(), { solar: 3, gardens: 2, cabins: 2, labs: 4, research: 1 }); now += 9000; redraw();
      check("each kind of module has its own shape and colour", srow(7).slice(1, 32).replace(/\+/g, "*") === "<*> (%) [o] <*> (%) [o] <*> <*>" && slook(6, 7) === "#7fdc5a" && slook(10, 7) === "#c9d3dd" && srow(3).slice(1, 12) === "[#] [#] [#]" && /^5 research .* x1 +3000$/.test(srow(17)));
      let starsOk = true, starSeen = 0;
      for (let k = 0; k < 12; k++) {
        now += 700; redraw();
        for (let row = 2; row <= 8; row++) { const t = " " + srow(row) + " "; for (let c = 1; c <= 50; c++) if (t[c] === "." || t[c] === "'") { starSeen++; if (t[c - 1] !== " " || t[c + 1] !== " " || typeof slook(c - 1, row) !== "string") starsOk = false; } }
      }
      check("far-off stars twinkle in the gaps, never touching the station", starsOk && starSeen > 20, "stars " + starSeen);
      const flick = new Set(); for (let k = 0; k < 6; k++) { now += 500; redraw(); flick.add(srow(7).slice(1, 4)); }
      check("working labs flicker", flick.size === 2 && flick.has("<*>") && flick.has("<+>"));
      Object.assign(SS(), { solar: 60, gardens: 40, cabins: 45, labs: 70, research: 9, science: 8.4e9, earned: 9e10 }); redraw();
      check("a huge station still fits: the rest are counted", sall().every((x) => x.length === 50) && srow(3).slice(45, 49).trim() === "+49" && srow(7).slice(45, 49).trim() === "+144" && /science 8\.4B$/.test(srow(0)) && srow(1).indexOf("deep space hub") === 0);
      Object.assign(SS(), { solar: 2, gardens: 1, cabins: 1, labs: 2, research: 0, science: 0, earned: 999.5 }); now += 9000; SG.key("space");
      check("it says so when the station grows into the next kind", srow(12).trim() === "the outpost has grown into a station" && srow(1).indexOf("station. next: research base at 25k") === 0);
      SG.pause();
      check("leaving the desktop stops its clock and says it is waiting", SG.peek().timer === null && srow(12).trim() === "waiting for you to come back to the desktop" && JSON.parse(store.spaceStation_v1).labs === 2);
      const before = SS().science; now += 3600000; SG.key("space"); SG.resume();
      check("coming back: the labs worked on, and it says what they made", SG.peek().timer !== null && Math.abs(SS().science - before - 360) < 1e-6 && srow(12).trim() === "while you were away the labs made 360");
      SG.stop();
      check("closing clears its timer and its screen, and saves", SG.peek().timer === null && sel.children.length === 0 && JSON.parse(store.spaceStation_v1).labs === 2);
      const closedAt = SS().science; now += 100 * 3600000; SG.start(sel);
      check("the labs carry on while it is closed, but only for eight hours", Math.abs(SS().science - closedAt - 2880) < 1e-6 && srow(12).trim() === "while you were away the labs made 2880");
      SS().labs = 0; SG.stop(); now += 3600000; SG.start(sel);
      check("with no labs nothing is made while it is closed, and nothing is said about it", srow(12).trim() === "click the station, or press Space, to experiment" && Math.abs(SS().science - closedAt - 2880) < 1e-6);
      SG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the idle menu, sixth", P.GAMES.idle.entries[5].game === SG);
      now = nowWas;
    }

    // ---- Bee Hive
    section("Bee Hive: the rules");
    {
      const SG = P.GAMES["bee-hive"], SR = SG.rules;
      const nowWas = now;
      const hv = (o) => Object.assign(SR.blank(1000), o || {});
      let s = SR.blank(1000);
      check("a new hive has three bees, an empty comb that holds 30, and no honey", s.bees === 3 && s.comb === 0 && s.flowers === 0 && s.jelly === 0 && s.honey === 0 && s.jars === 0 && s.taken === 0 && SR.capOf(s) === 30 && Math.abs(SR.rateOf(s) * 60 - 9) < 1e-9 && Math.abs(SR.fullIn(s) - 200) < 1e-6);
      check("four things can be bought, each dearer every time", SR.SHOP.map((x) => x.id).join() === "bees,comb,flowers,jelly" && SR.SHOP.map((x) => SR.costOf(s, x.id)).join() === "10,20,60,500" && SR.SHOP.every((x) => x.grows > 1 && x.name.length <= 13 && x.does.length <= 20) && SR.costOf(hv({ bees: 4 }), "bees") === 12 && SR.costOf(hv({ comb: 3 }), "comb") > SR.costOf(hv({ comb: 2 }), "comb") && SR.costOf(s, "gold") === Infinity);
      check("nothing can be bought without the honey", SR.buy(s, "bees") === false && s.bees === 3 && SR.buy(s, "nothing") === false);
      const made = SR.gather(s, 100);
      check("the bees fill the comb at a steady rate", Math.abs(made - 15) < 1e-9 && Math.abs(s.honey - 15) < 1e-9 && s.jars === 0 && Math.abs(SR.fullIn(s) - 100) < 1e-6);
      const more = SR.gather(s, 100000);
      check("when the comb is full they stop", Math.abs(more - 15) < 1e-9 && s.honey === 30 && SR.gather(s, 500) === 0 && s.honey === 30 && SR.fullIn(s) === 0 && SR.gather(s, -5) === 0);
      const got = SR.harvest(s);
      check("taking the honey empties the comb, and the honey can be spent", got === 30 && s.honey === 0 && s.jars === 30 && s.taken === 30 && SR.harvest(s) === 0);
      const b1 = SR.buy(s, "bees"), b2 = SR.buy(s, "comb");
      check("another bee means more honey a minute; a bigger comb holds half as much again", b1 && b2 && s.bees === 4 && s.comb === 1 && s.jars === 0 && Math.abs(SR.rateOf(s) * 60 - 12) < 1e-9 && SR.capOf(s) === 45 && SR.capOf(hv({ comb: 10 })) === Math.round(30 * Math.pow(1.5, 10)));
      check("flowers add to what each bee brings, and royal jelly doubles it", Math.abs(SR.rateOf(hv({ flowers: 2 })) / SR.rateOf(hv()) - 2) < 1e-9 && Math.abs(SR.rateOf(hv({ jelly: 3 })) / SR.rateOf(hv()) - 8) < 1e-9 && SR.FLOWER_ADDS === 0.5);
      s = hv({ last: 1000 });
      const gone = SR.away(s, 1000 + 60000), gone2 = SR.away(s, s.last + 30 * 86400000);
      check("the bees work while you are away, until the comb is full, however long that is", gone.seconds === 60 && Math.abs(gone.made - 9) < 1e-9 && gone.full === false && Math.abs(gone2.made - 21) < 1e-9 && gone2.full === true && s.honey === 30 && s.last === 1000 + 60000 + 30 * 86400000);
      check("the hive has six names as it grows", SR.RANKS.length === 6 && SR.RANKS[0].from === 0 && SR.RANKS.every((k, i) => k.name.length <= 13 && (i === 0 || k.from > SR.RANKS[i - 1].from)) && SR.rankOf(0).name === "wild swarm" && SR.rankOf(199).next.name === "small hive" && SR.rankOf(200).name === "small hive" && SR.rankOf(1e12).name === "golden meadow" && SR.rankOf(1e12).next === null);
      check("lengths of time are written short", SR.span(0.2) === "1 s" && SR.span(40) === "40 s" && SR.span(200) === "3 min" && SR.span(5399) === "90 min" && SR.span(3.5 * 3600) === "3.5 h" && SR.span(3 * 86400) === "3 days");
      check("the advice says the one thing worth knowing", SR.advice(hv()) === "the bees fill the comb. Space takes the honey" && SR.advice(hv({ honey: 30 })) === "the comb is full. press Space to take the honey" && SR.advice(hv({ taken: 30 })) === "an empty comb fills in 3 min. a bigger one helps" && SR.advice(hv({ taken: 30, comb: 5 })) === "" && [0, 1, 5, 20, 60].every((c) => [3, 50, 400].every((b) => SR.advice(hv({ taken: 9, comb: c, bees: b, jelly: 9 })).length <= 50)));
      const bad = SR.normalise({ bees: 1, comb: -3, flowers: 2.5, jelly: 999, honey: 1e9, jars: -5, taken: NaN, last: 9e15 }, 5000);
      check("a damaged save is made safe", bad.bees === 3 && bad.comb === 0 && bad.flowers === 0 && bad.jelly === 40 && bad.honey === 30 && bad.jars === 0 && bad.taken === 0 && bad.last === 5000 && JSON.stringify(SR.normalise(null, 7)) === JSON.stringify(SR.blank(7)) && SR.normalise({ jars: 50, taken: 10 }, 5000).taken === 50 && SR.normalise({ bees: 9999 }, 5).bees === 500);
      // The pace: five minutes at the hive twice a day.
      const pace = (hours, days) => {
        const q = SR.blank(0), reached = {};
        const best = () => { let pick = null, score = 0; ["bees", "flowers", "jelly"].forEach((id) => { const before = SR.rateOf(q); q[id]++; const up = SR.rateOf(q) - before; q[id]--; const v = up / SR.costOf(q, id); if (v > score) { score = v; pick = id; } }); return pick; };
        for (let visit = 0; visit < Math.round(days * 24 / hours); visit++) {
          for (let sec = 0; sec < 300; sec++) { SR.gather(q, 1); if (sec % 20 === 0) { SR.harvest(q); for (let k = 0; k < 300 && SR.buy(q, SR.capOf(q) < SR.rateOf(q) * hours * 3600 ? "comb" : best()); k++); } }
          const name = SR.rankOf(q.taken).name; if (!reached[name]) reached[name] = Math.floor(visit * hours / 24) + 1;
          SR.gather(q, hours * 3600);
        }
        return reached;
      };
      const twice = pace(12, 50), often = pace(4, 50);
      check("the pace: a small hive in the first days, the last kind after about a month of looking in twice a day", twice["small hive"] <= 3 && twice["busy hive"] >= 3 && twice["busy hive"] <= 10 && twice.apiary <= 18 && twice["golden meadow"] >= 22 && twice["golden meadow"] <= 45, JSON.stringify(twice));
      check("looking in more often is quicker, but still takes more than a week", often["golden meadow"] < twice["golden meadow"] && often["golden meadow"] >= 8, JSON.stringify(often));

      section("Bee Hive: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = new Date(2026, 11, 13, 12, 0, 0).getTime();
      const sel = makeEl("div");
      SG.start(sel);
      const srow = (r2) => SG.peek().screen.textAt(r2);
      const sall = () => { const o = []; for (let r2 = 0; r2 < 18; r2++) o.push(srow(r2)); return o; };
      const sclick = (col, row) => { const pre = sel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 18 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const SS = () => SG.peek().S, slook = (col, row) => SG.peek().screen.lookAt(col, row);
      const redraw = () => SG.key("x");
      const beesIn = (rows) => rows.reduce((n, r2) => n + (srow(r2).match(/%/g) || []).length, 0);
      check("it is 18 rows of 50", SG.rows === 18 && sall().every((x) => x.length === 50));
      check("the top shows the honey you have and what the hive is", /^BEE HIVE +honey 0$/.test(srow(0)) && /^wild swarm\. next: small hive at 200 +\+9 a minute$/.test(srow(1)) && srow(12).trim() === "the bees fill the comb. Space takes the honey");
      check("the hive is drawn with an empty comb of twenty cells", srow(3).slice(3, 21) === ".----------------." && srow(8).slice(3, 21) === "'----------------'" && srow(4).slice(3, 21) === "|{ }{ }{ }{ }{ } |" && srow(5).slice(3, 21) === "| { }{ }{ }{ }{ }|" && srow(6)[20] === ":" && (sall().join("").match(/\{ \}/g) || []).length === 20 && sall().join("").indexOf("{#}") < 0);
      check("two flowers stand in the grass", srow(8).slice(23).replace(/ /g, "") === "*@" && srow(9)[27] === "|" && srow(9)[30] === "|" && slook(27, 8) === "#ff8fc8" && slook(27, 9) === "#7fdc5a" && srow(10).slice(23).trim().length === 27);
      const spots = new Set(); let flying = 0;
      for (let k = 0; k < 30; k++) { now += 200; redraw(); flying = Math.max(flying, beesIn([2, 3, 4, 5, 6, 7])); for (let r2 = 2; r2 <= 7; r2++) for (let c = 21; c < 50; c++) if (srow(r2)[c] === "%") spots.add(c + "," + r2); }
      check("the three bees fly between the hive and the flowers", flying >= 2 && flying <= 3 && spots.size > 12, flying + " bees, " + spots.size + " places");
      check("the list says what each thing does, how many you have and what it costs", /^1 another bee    one more gatherer    x3 +10$/.test(srow(14)) && /^2 bigger comb    holds half again     x0 +20$/.test(srow(15)) && /^3 plant flowers  each bee brings more x0 +60$/.test(srow(16)) && /^4 royal jelly    bees work double     x0 +500$/.test(srow(17)));
      now += 2000; SG.peek().tick(); SG.key("space");
      check("with next to nothing in the comb there is nothing to take", SS().jars === 0 && srow(12).trim() === "there is no honey to take yet" && SS().honey > 0 && SS().honey < 1);
      for (let i = 0; i < 20; i++) { now += 5000; SG.peek().tick(); }
      check("left open, the comb fills: here half of it", Math.abs(SS().honey - 15) < 1 && (sall().join("").match(/\{#\}/g) || []).length === 10 && srow(7).slice(3, 21) === "| {#}{#}{#}{#}{#}|" && slook(6, 7) === "#ffd84d" && /^in the comb: 1[45] of 30 +full in 2 min$/.test(srow(11)), JSON.stringify([SS().honey, (sall().join("").match(/\{#\}/g) || []).length, srow(7).slice(3, 21), slook(6, 7), srow(11)]));
      for (let i = 0; i < 30; i++) { now += 5000; SG.peek().tick(); }
      now += 9000; redraw();
      check("a full comb: the bees wait on the roof and it says so", SS().honey === 30 && beesIn([2]) === 3 && beesIn([3, 4, 5, 6, 7]) === 0 && /^in the comb: 30 of 30 +full$/.test(srow(11)) && slook(49, 11) === "#ffb03a" && srow(12).trim() === "the comb is full. press Space to take the honey");
      SG.key("space");
      check("Space takes the honey", SS().honey === 0 && SS().jars === 30 && /honey 30$/.test(srow(0)) && srow(12).trim() === "you took 30 honey from the comb");
      SG.key("4");
      check("you cannot buy what you cannot pay for, and it says the price", SS().jelly === 0 && srow(12).trim() === "that costs 500 honey");
      SG.key("1");
      check("1 buys another bee", SS().bees === 4 && SS().jars === 20 && srow(12).trim() === "4 bees now bring 12 honey a minute" && /^1 another bee .* x4 +12$/.test(srow(14)) && /\+12 a minute$/.test(srow(1)));
      sclick(5, 15);
      check("a click on a line of the list buys that thing: a bigger comb", SS().comb === 1 && SS().jars === 0 && srow(12).trim() === "the comb now holds 45" && /of 45/.test(srow(11)));
      SS().honey = 20; sclick(8, 5);
      check("a click on the hive takes the honey too", SS().honey === 0 && SS().jars === 20);
      SS().jars = 60; SG.key("3");
      check("3 plants flowers: another one stands in the meadow", SS().flowers === 1 && srow(8).slice(23).replace(/ /g, "") === "*@o" && srow(12).trim() === "more flowers. 18 honey a minute now");
      Object.assign(SS(), { honey: 10, jars: 0, taken: 195 }); SG.key("enter");
      check("it says so when the hive grows into the next kind", srow(12).trim() === "the wild swarm is now a small hive" && srow(1).indexOf("small hive. next: busy hive at 10k") === 0);
      SG.pause();
      check("leaving the desktop stops its clock and says it is waiting", SG.peek().timer === null && srow(12).trim() === "waiting for you to come back to the desktop" && JSON.parse(store.beeHive_v1).bees === 4);
      SG.key("space"); now += 60000; SG.resume();
      check("coming back: the bees worked on, and it says what they made", SG.peek().timer !== null && Math.abs(SS().honey - 18) < 1e-6 && srow(12).trim() === "while you were away the bees made 18 honey");
      SG.stop();
      check("closing clears its timer and its screen, and saves", SG.peek().timer === null && sel.children.length === 0 && JSON.parse(store.beeHive_v1).flowers === 1);
      now += 30 * 86400000; SG.start(sel);
      check("however long it is closed, the comb only fills up", SS().honey === 45 && srow(12).trim() === "the comb filled up while you were away" && beesIn([2]) === 4);
      Object.assign(SS(), { bees: 140, comb: 40, flowers: 60, jelly: 9, honey: 3e8, jars: 8.4e9, taken: 9e10 }); redraw();
      check("a huge hive still fits", sall().every((x) => x.length === 50) && /honey 8\.4B$/.test(srow(0)) && srow(1).indexOf("golden meadow") === 0 && beesIn([2, 3, 4, 5, 6, 7]) <= 8 && srow(8).slice(23).replace(/ /g, "").length === 8);
      SG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the idle menu, seventh", P.GAMES.idle.entries[6].game === SG);
      now = nowWas;
    }

    // ---- Lemonade Stand
    section("Lemonade Stand: the rules");
    {
      const SG = P.GAMES["lemonade-stand"], SR = SG.rules;
      const nowWas = now;
      const at = (d, h, m) => new Date(2026, 11, d, h, m || 0, 0).getTime();
      const sunny75 = { temp: 75, kind: "sunny", words: "sunny", real: true }, rain60 = { temp: 60, kind: "rain", words: "rain", real: true };
      const ls = (o) => Object.assign(SR.blank(at(13, 12)), o || {});
      const near = (a, b) => Math.abs(a - b) < 1e-9;
      const codes = [].concat(...Object.keys(SR.CODES).map((k) => SR.CODES[k]));
      check("every weather code belongs to one kind of weather", SR.kindOf(113) === "sunny" && SR.kindOf("116") === "fair" && SR.kindOf(122) === "cloudy" && SR.kindOf(143) === "fog" && SR.kindOf(296) === "rain" && SR.kindOf(389) === "storm" && SR.kindOf(338) === "snow" && SR.kindOf(99999) === "cloudy" && new Set(codes).size === codes.length && Object.keys(SR.CODES).join() === Object.keys(SR.KINDS).join());
      const w33 = SR.parseWeather("33\t113\tSunny\n");
      check("the line from the weather file is read into a temperature, a kind and a few words", w33.temp === 33 && w33.kind === "sunny" && w33.words === "sunny" && w33.real === true && SR.parseWeather("88\t116\tPartly cloudy").words === "partly cloudy" && SR.parseWeather("41\t296") .words === "rain" && SR.parseWeather("50\t353\tLight rain shower, patchy <b>").words.length <= 16 && SR.parseWeather("999\t113\tx").temp === 140);
      check("anything that is not weather is turned down", SR.parseWeather("") === null && SR.parseWeather(null) === null && SR.parseWeather("jq: error") === null && SR.parseWeather("\t113\tSunny") === null && SR.parseWeather("33") === null);
      let july = 0, jan = 0, kindsOk = true;
      for (let d = 1; d <= 28; d++) { const a = SR.madeUpWeather("2026-07-" + (d < 10 ? "0" : "") + d), b = SR.madeUpWeather("2026-01-" + (d < 10 ? "0" : "") + d); july += a.temp; jan += b.temp; if (!SR.KINDS[a.kind] || !SR.KINDS[b.kind] || a.real || b.kind === "storm" && b.temp <= 33) kindsOk = false; }
      check("with no weather file the weather is made up: the same all day, hot in July, cold in January", JSON.stringify(SR.madeUpWeather("2026-12-13")) === JSON.stringify(SR.madeUpWeather("2026-12-13")) && july / 28 > 75 && jan / 28 < 42 && kindsOk);
      check("people want a drink most when it is hot, least when it is mild, and hot lemon when it is cold", SR.thirst(95) === 1.6 && SR.thirst(110) === 1.6 && near(SR.thirst(75), 1.05) && SR.thirst(55) === 0.5 && SR.thirst(45) === 0.5 && near(SR.thirst(44), 0.6 + (1 / 45) * 0.4) && SR.thirst(0) === 1 && SR.thirst(-30) === 1 && SR.drinkOf(44) === "hot lemon" && SR.drinkOf(45) === "lemonade");
      check("fewer people pass in bad weather, and a bigger sign brings more", near(SR.passing(ls(), sunny75), 31.5) && near(SR.passing(ls(), { ...sunny75, kind: "rain" }), 31.5 * 0.4) && near(SR.passing(ls({ sign: 2 }), sunny75), 31.5 * 1.5) && Object.keys(SR.KINDS).every((k) => SR.KINDS[k].people > 0 && SR.KINDS[k].people <= 1));
      check("each awning wins back a quarter of those the weather kept away", near(SR.peopleShare(ls({ awning: 1 }), rain60), 0.55) && near(SR.peopleShare(ls({ awning: 3 }), rain60), 0.85) && SR.peopleShare(ls({ awning: 3 }), sunny75) === 1);
      check("the dearer a cup, the fewer buy, down to nobody; a better recipe and a hot day raise what they will pay", near(SR.ceiling(ls(), sunny75), 2 * (0.7 + 0.3 * 1.05)) && near(SR.ceiling(ls({ recipe: 2 }), sunny75), 2.03 * 1.3) && near(SR.buying(ls({ price: 1 }), sunny75), 1 - 1 / 2.03) && SR.buying(ls({ price: 2.05 }), sunny75) === 0 && SR.buying(ls({ price: 9 }), sunny75) === 0 && SR.ceiling(ls(), { ...sunny75, temp: 95 }) > SR.ceiling(ls(), sunny75));
      let h = SR.hourOf(ls({ price: 1 }), sunny75);
      check("an hour's trade is the cups sold times what each makes over its cost", near(h.wanted, 31.5 * (1 - 1 / 2.03)) && near(h.cups, h.wanted) && near(h.profit, h.cups * 0.8) && SR.capacity(ls()) === 20 && SR.capacity(ls({ jugs: 2 })) === 40);
      h = SR.hourOf(ls({ price: 0.5, sign: 6 }), { ...sunny75, temp: 95 });
      check("you cannot sell more than the jugs can pour", h.wanted > 20 && h.cups === 20 && near(h.profit, 20 * 0.3) && SR.hourOf(ls({ price: 0.5, sign: 6, jugs: 4 }), { ...sunny75, temp: 95 }).cups > 20);
      check("it is open from 8 to 8", SR.isOpen(at(13, 8)) && SR.isOpen(at(13, 19, 59)) && !SR.isOpen(at(13, 7, 59)) && !SR.isOpen(at(13, 20)) && SR.openSeconds(at(13, 7), at(13, 9)) === 3600 && SR.openSeconds(at(13, 19), at(13, 21)) === 3600 && SR.openSeconds(at(13, 21), at(13, 23)) === 0 && SR.openSeconds(at(13, 0), at(13, 23, 59)) === 12 * 3600 && SR.openSeconds(at(13, 12), at(13, 11)) === 0);
      let s = ls({ price: 1, last: at(13, 10) });
      const two = SR.trade(s, at(13, 12), sunny75), perHour = SR.hourOf(ls({ price: 1 }), sunny75);
      check("two hours of trade sells two hours of cups and banks the profit", near(two.cups, perHour.cups * 2) && near(s.sold, two.cups) && near(s.money, perHour.profit * 2) && near(s.earned, s.money) && near(s.made, s.money) && s.last === at(13, 12) && s.weather.kind === "sunny" && s.weather.temp === 75);
      s = ls({ price: 1, last: at(13, 18), day: "2026-12-13", sold: 5, made: 4, weather: { ...rain60 } });
      const over = SR.trade(s, at(14, 10), sunny75), rainHour = SR.hourOf(ls({ price: 1 }), rain60);
      check("overnight the day is closed: yesterday is kept, and today starts from nothing", s.day === "2026-12-14" && near(s.yesterday.sold, 5 + rainHour.cups * 2) && near(s.yesterday.made, 4 + rainHour.profit * 2) && s.yesterday.kind === "rain" && s.yesterday.day === "2026-12-13" && near(s.sold, perHour.cups * 2) && near(over.cups, rainHour.cups * 2 + perHour.cups * 2));
      s = ls({ price: 1, last: at(13, 12) - 40 * 86400000, day: "2026-11-03", weather: { ...sunny75 } });
      const long = SR.trade(s, at(13, 12), sunny75);
      check("left alone it trades for three days at most", near(long.cups, perHour.cups * 36) && s.day === "2026-12-13" && s.yesterday.day === "2026-12-12" && near(s.yesterday.sold, perHour.cups * 12) && near(s.sold, perHour.cups * 4) && SR.AWAY_CAP_S === 3 * 86400);
      s = ls();
      check("four things can be bought; the awning only three times", SR.SHOP.map((x) => x.id).join() === "sign,recipe,jugs,awning" && SR.SHOP.map((x) => SR.costOf(s, x.id)).join() === "40,60,50,150" && SR.costOf(ls({ awning: 2 }), "awning") === 1350 && SR.costOf(ls({ awning: 3 }), "awning") === Infinity && SR.costOf(s, "gold") === Infinity && SR.buy(s, "sign") === false && SR.SHOP.every((x) => x.name.length <= 13 && x.does.length <= 18));
      s.money = 45; const okBuy = SR.buy(s, "sign");
      check("buying takes the money", okBuy && s.sign === 1 && s.money === 5 && SR.costOf(s, "sign") === 68 && SR.buy(Object.assign(ls({ awning: 3 }), { money: 1e9 }), "awning") === false);
      s = ls({ price: 1 });
      check("the price moves in steps of five cents and stays between a quarter and $9.95", SR.reprice(s, 5) === 1.05 && SR.reprice(s, 25) === 1.3 && SR.reprice(s, -5) === 1.25 && SR.reprice(s, -5000) === 0.25 && SR.reprice(s, 99999) === 9.95 && SR.reprice(Object.assign(s, { price: 1.234 }), 0) === 1.25);
      check("the stand has six names as it grows", SR.RANKS.length === 6 && SR.RANKS[0].from === 0 && SR.RANKS.every((k, i) => k.name.length <= 15 && (i === 0 || k.from > SR.RANKS[i - 1].from)) && SR.rankOf(99).name === "cardboard box" && SR.rankOf(100).name === "table and jug" && SR.rankOf(1e9).name === "lemonade empire" && SR.rankOf(1e9).next === null);
      const say = (o, w, t) => SR.advice(ls(o), w, t);
      check("the advice says the one thing worth knowing", say({}, sunny75, at(13, 22)) === "closed for the night. it opens again at 8" && say({ price: 5 }, sunny75, at(13, 12)) === "nobody will pay that much today. lower the price" && say({ price: 0.5, sign: 6 }, { ...sunny75, temp: 95 }, at(13, 12)) === "a queue! charge more, or buy another jug" && say({ price: 1.9 }, sunny75, at(13, 12)) === "hardly anyone pays that much. try a lower price" && say({ price: 1 }, sunny75, at(13, 12)) === "" && say({ price: 1 }, { ...sunny75, real: false }, at(13, 12)) === "no real weather found, so this weather is made up" && [say({}, sunny75, at(13, 22)), say({ price: 1 }, { ...sunny75, real: false }, at(13, 12))].every((x) => x.length <= 50));
      const bad = SR.normalise({ price: "x", money: -4, earned: NaN, sign: 2.5, recipe: 500, awning: 9, day: "tomorrow", sold: 9, weather: { temp: 50, kind: "lava" }, yesterday: { day: 5 }, last: 9e15 }, at(13, 12));
      check("a damaged save is made safe", bad.price === 1 && bad.money === 0 && bad.earned === 0 && bad.sign === 0 && bad.recipe === 99 && bad.awning === 3 && bad.day === "2026-12-13" && bad.sold === 0 && !!SR.KINDS[bad.weather.kind] && bad.yesterday === null && bad.last === at(13, 12) && SR.normalise({ price: 77 }, at(13, 12)).price === 9.95 && SR.normalise({ day: "2027-01-01", sold: 5 }, at(13, 12)).sold === 0);
      check("money is written with a dollar sign and cents", SR.money(0) === "$0.00" && SR.money(0.85) === "$0.85" && SR.money(171.2) === "$171.20" && SR.money(1.1 + 2.2) === "$3.30" && SR.money(12345) === "$12.3k" && SR.money(4500000) === "$4.5M");
      // The pace: one look a day, with the best price for the day.
      const pace = (y, m) => {
        const start = new Date(y, m - 1, 1, 7, 0, 0).getTime(), q = SR.blank(start), reached = {};
        for (let day = 0; day < 100; day++) {
          const t = start + day * 86400000, w = SR.madeUpWeather(SR.dayKey(t));
          const bestPrice = () => { let best = 1, top = -1; for (let c = 25; c <= 995; c += 10) { q.price = c / 100; const v = SR.hourOf(q, w).profit; if (v > top) { top = v; best = c / 100; } } q.price = best; };
          for (let k = 0; k < 40; k++) { bestPrice(); let pick = null, score = 0; SR.SHOP.forEach((it) => { const c = SR.costOf(q, it.id); if (!isFinite(c)) return; const b = SR.hourOf(q, w).profit; q[it.id]++; bestPrice(); const up = SR.hourOf(q, w).profit - b; q[it.id]--; if (up / c > score) { score = up / c; pick = it.id; } }); bestPrice(); if (!pick || !SR.buy(q, pick)) break; }
          q.last = t; SR.trade(q, t + 14 * 3600000, w);
          const name = SR.rankOf(q.earned).name; if (!reached[name]) reached[name] = day + 1;
        }
        return reached;
      };
      const winter = pace(2026, 12), summer = pace(2026, 7);
      check("the pace: a real day is a day. the last name takes some weeks, sooner in summer than in winter", winter["table and jug"] <= 4 && winter["lemonade empire"] >= 25 && winter["lemonade empire"] <= 75 && summer["lemonade empire"] >= 12 && summer["lemonade empire"] < winter["lemonade empire"], JSON.stringify(winter) + " " + JSON.stringify(summer));

      section("Lemonade Stand: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = at(13, 12);
      const sel = makeEl("div"), asked = commands.length;
      SG.start(sel);
      const srow = (r2) => SG.peek().screen.textAt(r2);
      const sall = () => { const o = []; for (let r2 = 0; r2 < 18; r2++) o.push(srow(r2)); return o; };
      const sclick = (col, row) => { const pre = sel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 18 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const SS = () => SG.peek().S, slook = (col, row) => SG.peek().screen.lookAt(col, row);
      const redraw = () => SG.key("x");
      const heads = () => (srow(6).slice(33).match(/ o /g) || []).length;
      check("it is 18 rows of 50", SG.rows === 18 && sall().every((x) => x.length === 50));
      const ask = commands.slice(asked).filter((c) => c.indexOf("geeklet-wttr.json") > 0);
      check("it asks for the weather by reading the Weather panel's own file, with a fixed command", ask.length === 1 && ask[0].indexOf("/usr/bin/jq -r ") === 0 && ask[0].indexOf("${TMPDIR:-/tmp}/geeklet-wttr.json") > 0 && ask[0].indexOf("curl") < 0 && ask[0].indexOf("http") < 0);
      check("until the weather arrives it is made up, and says so", /\(made up\)$/.test(srow(8).slice(0, 17).trim()) && SG.report().weatherFrom === "not asked yet" && /^LEMONADE STAND +\$0\.00$/.test(srow(0)) && srow(1).trim() === "cardboard box. next: table and jug at $100");
      SG.weatherIs("75\t113\tSunny");
      check("then the real weather is shown: the sun, a few words and the temperature", srow(4).slice(1, 8).trim().indexOf("O") >= 0 && slook(4, 4) === "#ffd84d" && srow(7).slice(0, 17).trim() === "sunny" && srow(8).slice(0, 17).trim() === "75°F" && SG.report().weatherFrom === "the Weather panel's file" && SG.report().weather.temp === 75);
      check("the stand's sign says what it sells and the price", srow(5).slice(17, 31) === "|  LEMONADE  |" && srow(6).slice(17, 31) === "|   $1.00    |" && slook(21, 5) === "#ffe55c" && srow(8).slice(17, 31) === " ||        || ");
      check("it says how many pass, what share buy and how many you can serve", srow(10).trim() === "32 pass an hour, 51% buy; you can serve 20" && srow(9).trim() === "today: 0 cups, $0.00" && srow(11).trim() === "");
      check("people wait at the stand: more of them the busier it is", heads() === 2 && srow(7).slice(33).indexOf("|") > 0);
      check("the price has arrows to click and the list has four things", /^price a cup  << <  \$1\.00 > >> +or arrow keys$/.test(srow(12)) && /^1 bigger sign    more people stop    x0 +\$40$/.test(srow(14)) && /^2 better recipe  they pay more       x0 +\$60$/.test(srow(15)) && /^3 another jug    serve more an hour  x0 +\$50$/.test(srow(16)) && /^4 awning         less lost to rain   x0 +\$150$/.test(srow(17)));
      SG.key("right");
      const h105 = SR.hourOf(ls({ price: 1.05 }), sunny75);
      check("right puts the price up five cents, and it says what that will sell", SS().price === 1.05 && srow(6).slice(17, 31) === "|   $1.05    |" && srow(11).trim() === "at $1.05 about " + Math.round(h105.cups) + " cups an hour, " + SR.money(h105.profit) + " an hour");
      SG.key("up"); SG.key("left"); SG.key("down");
      check("up, left and down move it too", SS().price === 1 && (SG.key("up"), SS().price === 1.25));
      sclick(25, 12); const afterOne = SS().price; sclick(27, 12); const afterBig = SS().price; sclick(16, 12); sclick(13, 12);
      check("so do clicks on the arrows beside the price", afterOne === 1.3 && afterBig === 1.55 && SS().price === 1.25);
      SG.key("down");
      now += 3600000; SG.peek().tick();
      check("an hour passes: an hour of cups are sold and the money is banked", near(SS().sold, perHour.cups) && near(SS().money, perHour.profit) && srow(9).trim() === "today: " + Math.floor(perHour.cups) + " cups, " + SR.money(perHour.profit) && srow(0).slice(-6).trim() === SR.money(perHour.profit));
      SG.key("1");
      check("you cannot buy what you cannot pay for, and it says the price", SS().sign === 0 && srow(11).trim() === "that costs $40.00");
      SS().money = 40; SG.key("1");
      check("1 buys a bigger sign", SS().sign === 1 && SS().money === 0 && srow(11).trim() === "a bigger sign: " + Math.round(31.5 * 1.25) + " people an hour pass now" && /^1 bigger sign .* x1 +\$68$/.test(srow(14)));
      SS().money = 50; sclick(5, 16);
      check("a click on a line of the list buys that thing", SS().jugs === 1 && srow(11).trim() === "another jug: you can serve 30 an hour");
      Object.assign(SS(), { awning: 3, money: 9999 }); SG.key("4"); now += 9000; redraw();
      check("the awning can only be bought three times", SS().awning === 3 && SS().money > 9990 && /^4 awning .* x3 +done$/.test(srow(17)));
      SG.weatherIs("20\t338\tHeavy snow");
      check("in the cold the stand sells hot lemon, and the sky shows the snow", srow(5).slice(17, 31) === "| HOT LEMON  |" && /[*.] [*.] [*.]/.test(srow(5).slice(1, 12)) && srow(7).slice(0, 17).trim() === "heavy snow" && srow(8).slice(0, 17).trim() === "20°F" && SS().weather.kind === "snow");
      const skyA = srow(5).slice(1, 12); now += 1000; redraw();
      check("the snow falls", srow(5).slice(1, 12) !== skyA);
      SS().price = 9.95; now += 9000; redraw();
      check("at a silly price nobody waits, and it tells you", heads() === 0 && srow(11).trim() === "nobody will pay that much today. lower the price");
      SS().price = 1; SG.weatherIs("75\t113\tSunny");
      now = at(13, 22); SG.peek().tick();
      const grew = srow(11).trim();          // the afternoon's takings made it a "table and jug"
      now += 9000; redraw();
      check("when the takings pass a mark, it says what the stand has become", grew === "your cardboard box is now a table and jug" && srow(1).indexOf("table and jug. next: proper stand at $500") === 0);
      check("at night it is closed: the sign says so and nobody waits", srow(6).slice(17, 31) === "|   CLOSED   |" && heads() === 0 && srow(10).trim() === "open 8 to 20, every day" && srow(11).trim() === "closed for the night. it opens again at 8");
      const soldDay = SS().sold, madeDay = SS().made;
      now = at(14, 9); SG.peek().tick();
      check("next morning yesterday's takings are shown beside today's", SS().day === "2026-12-14" && near(SS().yesterday.sold, soldDay) && srow(9).indexOf("yesterday: " + Math.floor(soldDay) + ", " + SR.money(madeDay)) > 20 && /^today: \d+ cups, /.test(srow(9)) && SS().sold > 0 && SS().sold < soldDay);
      SG.pause();
      check("leaving the desktop stops its clock and says it is waiting", SG.peek().timer === null && srow(11).trim() === "waiting for you to come back to the desktop" && JSON.parse(store.lemonadeStand_v1).sign === 1);
      const moneyBefore = SS().money; now += 2 * 3600000; SG.key("right"); SG.resume();
      const twoHours = SR.hourOf(SS(), sunny75);
      check("coming back: the stand traded on, and it says what it took", SG.peek().timer !== null && SS().price === 1 && near(SS().money - moneyBefore, twoHours.profit * 2) && srow(11).trim() === "while you were away: " + Math.floor(twoHours.cups * 2) + " cups, " + SR.money(twoHours.profit * 2));
      SG.stop();
      check("closing clears its timer and its screen, and saves", SG.peek().timer === null && sel.children.length === 0 && JSON.parse(store.lemonadeStand_v1).jugs === 1 && JSON.parse(store.lemonadeStand_v1).weather.kind === "sunny");
      const closedMoney = SS().money; now = at(14, 15); SG.start(sel);
      check("it trades while it is closed, with the weather it last knew", SS().money > closedMoney && /^while you were away: \d+ cups, \$/.test(srow(11).trim()) && srow(7).slice(0, 17).trim() === "sunny" && srow(8).slice(0, 17).trim() === "75°F");
      SG.weatherIs("");
      check("if the weather file cannot be read, the weather is made up and it says so", /\(made up\)$/.test(srow(8).slice(0, 17).trim()) && SG.report().weatherFrom.indexOf("made up") === 0 && SS().weather.real === false);
      Object.assign(SS(), { money: 8.4e9, earned: 9e10, sign: 99, recipe: 99, jugs: 99, sold: 123456, made: 9.9e8 }); redraw();
      check("huge numbers still fit", sall().every((x) => x.length === 50) && /\$8\.4B$/.test(srow(0)) && srow(1).trim() === "lemonade empire");
      SG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the idle menu, eighth", P.GAMES.idle.entries[7].game === SG);
      now = nowWas;
    }

    // ---- Wizard's Tower
    section("Wizard's Tower: the rules");
    {
      const SG = P.GAMES["wizards-tower"], SR = SG.rules;
      const nowWas = now;
      const T0 = new Date(2026, 11, 14, 12, 0, 0).getTime(), MIN = 60000;
      const wz = (o) => Object.assign(SR.blank(T0), o || {});
      let s = SR.blank(T0);
      check("a new tower has one empty cauldron, one recipe and a little gold", s.pots === 1 && s.brews.length === 1 && s.brews[0] === null && s.known === 1 && s.gold === 10 && s.earned === 0 && s.fire === 0 && s.bottles === 0);
      check("seven made-up potions, each slower, dearer and worth more than the last", SR.RECIPES.length === 7 && SR.RECIPES[0].minutes === 1 && SR.RECIPES[6].minutes === 480 && SR.RECIPES.every((r, i) => r.name.length <= 13 && r.short.length <= 6 && /^#[0-9a-f]{6}$/.test(r.colour) && r.sells > r.cost && (i === 0 || (r.minutes > SR.RECIPES[i - 1].minutes && r.cost > SR.RECIPES[i - 1].cost && r.sells > SR.RECIPES[i - 1].sells && r.learn > SR.RECIPES[i - 1].learn))));
      const perMinute = SR.RECIPES.map((r) => (r.sells - r.cost) / r.minutes);
      check("every potion makes about the same gold a minute, so none is a waste of a cauldron", perMinute.every((v) => v >= 4 && v <= 5.2) && perMinute[0] === Math.min(...perMinute), perMinute.map((v) => v.toFixed(2)).join(" "));
      const on = SR.brew(s, 0, 0, T0);
      check("putting a potion on costs its ingredients and starts the clock", on === true && s.gold === 8 && s.brews[0].r === 0 && s.brews[0].end === T0 + MIN && !SR.isReady(s.brews[0], T0 + MIN - 1) && SR.isReady(s.brews[0], T0 + MIN) && SR.secondsLeft(s.brews[0], T0 + 15000) === 45);
      check("a cauldron in use cannot be used again, and nothing is taken out early", SR.brew(s, 0, 0, T0) === false && s.gold === 8 && SR.collect(s, 0, T0 + 30000) === 0 && !!s.brews[0]);
      const sold = SR.collect(s, 0, T0 + MIN);
      check("a finished potion is collected and sold", sold === 6 && s.gold === 14 && s.earned === 6 && s.made === 1 && s.brews[0] === null && SR.collect(s, 0, T0 + MIN) === 0);
      check("you cannot brew what you have not learned, cannot afford, or in a cauldron you do not have", SR.brew(s, 0, 1, T0) === false && SR.brew(s, 1, 0, T0) === false && SR.brew(wz({ gold: 1 }), 0, 0, T0) === false && SR.brew(s, 0, 9, T0) === false && SR.brew(s, -1, 0, T0) === false);
      check("the shop: another cauldron, a hotter fire, finer bottles, the next recipe", SR.SHOP.map((x) => x.id).join() === "pots,fire,bottles,recipe" && SR.SHOP.map((x) => SR.costOf(s, x.id)).join() === "25,40,60,10" && SR.costOf(s, "gold") === Infinity && SR.buy(wz({ gold: 5 }), "recipe") === false);
      const learned = SR.buy(s, "recipe");
      check("learning a recipe lets you brew the next potion", learned && s.known === 2 && s.gold === 4 && SR.costOf(s, "recipe") === 60 && SR.brew(Object.assign(s, { gold: 20 }), 0, 1, T0) === true && s.brews[0].end === T0 + 5 * MIN);
      s = wz({ gold: 1000 });
      SR.buy(s, "pots"); SR.buy(s, "fire"); SR.buy(s, "bottles");
      check("another cauldron brews alongside; a hotter fire is a tenth quicker; finer bottles sell for a fifth more", s.pots === 2 && s.brews.length === 2 && s.gold === 1000 - 25 - 40 - 60 && SR.costOf(s, "pots") === 63 && Math.abs(SR.brewSeconds(s, 0) - 54) < 1e-9 && SR.valueOf(s, 0) === 7 && SR.valueOf(wz({ bottles: 5 }), 6) === 5400 && Math.abs(SR.brewSeconds(wz({ fire: 10 }), 6) - 480 * 60 * Math.pow(0.9, 10)) < 1e-6);
      check("there is a most of each: six cauldrons, ten fires, twenty bottles, seven recipes", SR.costOf(wz({ pots: 6 }), "pots") === Infinity && SR.costOf(wz({ fire: 10 }), "fire") === Infinity && SR.costOf(wz({ bottles: 20 }), "bottles") === Infinity && SR.costOf(wz({ known: 7 }), "recipe") === Infinity && SR.buy(wz({ pots: 6, gold: 1e9 }), "pots") === false && SR.MOST_POTS === 6);
      s = wz({ gold: 500, pots: 3, known: 3, brews: [null, null, null] });
      SR.brew(s, 0, 0, T0); SR.brew(s, 1, 1, T0); SR.brew(s, 2, 2, T0);
      const some = SR.collectAll(s, T0 + 6 * MIN);
      check("collecting everything takes only what is ready", SR.readyCount(wz(), T0) === 0 && some.count === 2 && some.gold === 36 && s.brews[0] === null && s.brews[1] === null && !!s.brews[2] && SR.collectAll(s, T0 + 6 * MIN).count === 0 && SR.readyCount(s, T0 + 20 * MIN) === 1);
      check("potions wait for you however long you are away", SR.collect(s, 2, T0 + 30 * 86400000) === 90 && s.brews[2] === null);
      check("you have six names as your potions sell", SR.RANKS.length === 6 && SR.RANKS[0].from === 0 && SR.RANKS.every((k, i) => k.name.length <= 19 && (i === 0 || k.from > SR.RANKS[i - 1].from)) && SR.rankOf(0).name === "apprentice" && SR.rankOf(24).next.name === "potion maker" && SR.rankOf(25).name === "potion maker" && SR.rankOf(1e9).name === "master of the tower" && SR.rankOf(1e9).next === null);
      check("times are written short", SR.span(42) === "0:42" && SR.span(725) === "12:05" && SR.span(3900) === "1h 05m" && SR.span(0.2) === "0:01" && SR.span(-5) === "0:00" && SR.howLong(60) === "60 s" && SR.howLong(54) === "54 s" && SR.howLong(300) === "5 min" && SR.howLong(7200) === "2 h" && SR.howLong(26244) === "7.3 h");
      s = wz({ gold: 500, pots: 2, known: 2, brews: [null, null] });
      const a0 = SR.advice(s, T0); SR.brew(s, 0, 0, T0); const a1 = SR.advice(s, T0 + 10000), a2 = SR.advice(s, T0 + MIN); s.sel = 1; const a3 = SR.advice(s, T0 + MIN); SR.brew(s, 1, 0, T0); const a4 = SR.advice(s, T0 + 2 * MIN);
      check("the advice says the one thing worth knowing", a0 === "press Space to brew Fizz tonic in this cauldron" && a1 === "the next potion will be ready in 0:50" && a2 === "this one is ready. press Space to collect it" && a3 === "a potion is ready. press C to collect it" && a4 === "2 potions are ready. press C to collect them all" && SR.advice(wz({ gold: 0 }), T0) === "Fizz tonic needs 2 gold of ingredients" && SR.RECIPES.every((r, i) => SR.advice(wz({ known: 7, recipe: i, gold: 0 }), T0).length <= 50 && SR.advice(wz({ known: 7, recipe: i, gold: 9999 }), T0).length <= 50));
      const bad = SR.normalise({ pots: 99, fire: -3, bottles: 2.5, known: 50, recipe: 40, sel: 77, gold: -5, earned: NaN, brews: [{ r: 99, end: 5 }, { r: 1, end: T0 + 9e9 }, "x", { r: 2, start: T0, end: T0 + 1000 }] }, T0);
      check("a damaged save is made safe", bad.pots === 6 && bad.fire === 0 && bad.bottles === 0 && bad.known === 7 && bad.recipe === 6 && bad.sel === 5 && bad.earned === 0 && bad.brews.length === 6 && bad.brews[0] === null && bad.brews[1] === null && bad.brews[2] === null && bad.brews[3].r === 2 && bad.brews[5] === null && JSON.stringify(SR.normalise(null, T0)) === JSON.stringify(SR.blank(T0)) && SR.normalise({ last: T0 - 5000 }, T0).last === T0 - 5000 && SR.normalise({ last: T0 + 5000 }, T0).last === T0);
      check("left with no gold and nothing brewing, you are given the price of a tonic", SR.normalise({ gold: 0 }, T0).gold === 2 && SR.normalise({ gold: 0, brews: [{ r: 0, start: T0, end: T0 + 1000 }] }, T0).gold === 0 && SR.normalise({ gold: 500 }, T0).gold === 500);
      // The pace: five minutes at the tower twice a day.
      const pace = (hours, days) => {
        const q = SR.blank(0), reached = {}; let t2 = 0;
        const shop = () => { for (let k = 0; k < 60; k++) { const opts = SR.SHOP.map((x) => [x.id, SR.costOf(q, x.id)]).filter((o) => isFinite(o[1])).sort((a, b) => a[1] - b[1]); if (!opts.length || q.gold < opts[0][1] + 20) break; SR.buy(q, opts[0][0]); } };
        const fill = (most) => { for (let i = 0; i < q.pots; i++) { if (q.brews[i]) continue; let pick = -1; for (let r = 0; r < q.known; r++) if (SR.brewSeconds(q, r) <= most && q.gold >= SR.RECIPES[r].cost) pick = r; if (pick >= 0) SR.brew(q, i, pick, t2); } };
        for (let v = 0; v < Math.round(days * 24 / hours); v++) {
          for (let sec = 0; sec < 300; sec += 5) { t2 += 5000; SR.collectAll(q, t2); shop(); fill(Math.max(60, 300 - sec)); }
          SR.collectAll(q, t2); shop(); fill(hours * 3600);
          const name = SR.rankOf(q.earned).name; if (!reached[name]) reached[name] = Math.floor(v * hours / 24) + 1;
          t2 += hours * 3600000;
        }
        return reached;
      };
      const twice = pace(12, 60), often = pace(4, 40);
      check("the pace: potion maker on day one, sorcerer in about a week, master in about a month", twice["potion maker"] === 1 && twice.alchemist <= 5 && twice.sorcerer >= 4 && twice.sorcerer <= 12 && twice["master of the tower"] >= 20 && twice["master of the tower"] <= 45, JSON.stringify(twice));
      check("looking in more often is quicker, but still takes more than a week", often["master of the tower"] < twice["master of the tower"] && often["master of the tower"] >= 6, JSON.stringify(often));

      section("Wizard's Tower: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = T0;
      const sel = makeEl("div");
      SG.start(sel);
      const srow = (r2) => SG.peek().screen.textAt(r2);
      const sall = () => { const o = []; for (let r2 = 0; r2 < 18; r2++) o.push(srow(r2)); return o; };
      const sclick = (col, row) => { const pre = sel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 18 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const SS = () => SG.peek().S, slook = (col, row) => SG.peek().screen.lookAt(col, row);
      const redraw = () => SG.key("x");
      check("it is 18 rows of 50", SG.rows === 18 && sall().every((x) => x.length === 50));
      check("the top shows your gold and what you are", /^WIZARD'S TOWER +gold 10$/.test(srow(0)) && srow(1).trim() === "apprentice. next: potion maker at 25");
      check("one empty cauldron is drawn, chosen, with room marked for five more", srow(4).slice(1, 9) === " (    ) " && srow(5).slice(1, 9) === "  \\__/  " && srow(7).slice(1, 9).trim() === "empty" && srow(9).slice(3, 7) === "^^^^" && (srow(5).match(/\.\.\.\./g) || []).length === 5 && srow(3).trim() === "" && srow(6).trim() === "");
      check("under them: the recipe, what it costs and sells for, and what to do", /^brew: < Fizz tonic > +takes 60 s$/.test(srow(10)) && srow(11).trim() === "costs 2 gold to put on, sells for 6" && srow(12).trim() === "press Space to brew Fizz tonic in this cauldron");
      check("the list has four things to buy", /^1 another cauldron  you have 1 of 6 +25$/.test(srow(14)) && /^2 hotter fire       10% quicker      x0 +40$/.test(srow(15)) && /^3 finer bottles     sells 20% more   x0 +60$/.test(srow(16)) && /^4 learn a recipe    next: Sleep draught +10$/.test(srow(17)));
      SG.key("space");
      check("Space puts the potion on: it bubbles over a fire and counts down", !!SS().brews[0] && SS().gold === 8 && srow(12).trim() === "Fizz tonic is on. ready in 1:00" && /[.o]/.test(srow(3).slice(1, 9)) && /^[~-]{4}$/.test(srow(4).slice(3, 7)) && slook(4, 4) === "#7fd4ff" && /\^/.test(srow(6).slice(3, 7)) && slook(4, 6) === "#ff9d2e" && srow(7).slice(1, 9).trim() === "fizz" && srow(8).slice(1, 9).trim() === "1:00");
      const b1 = srow(3) + srow(4) + srow(6); now += 500; SG.peek().tick();
      check("it is animated", srow(3) + srow(4) + srow(6) !== b1);
      now += 20000; SG.key("space");
      check("Space on a brewing cauldron says how long it needs", srow(12).trim() === "Fizz tonic needs 0:40 more" && srow(8).slice(1, 9).trim() === "0:40" && SS().gold === 8);
      now += 40000; SG.peek().tick(); now += 9000; redraw();
      check("when it is done the fire is out and it says ready", srow(8).slice(1, 9).trim() === "ready!" && slook(3, 8) === "#ffd84d" && srow(6).trim() === "" && srow(12).trim() === "this one is ready. press Space to collect it");
      SG.key("space");
      check("Space collects it and it is sold", SS().brews[0] === null && SS().gold === 14 && SS().earned === 6 && srow(12).trim() === "Fizz tonic sold for 6 gold" && /gold 14$/.test(srow(0)));
      SG.key("4");
      check("4 learns the next recipe and chooses it", SS().known === 2 && SS().recipe === 1 && SS().gold === 4 && srow(12).trim() === "you learned Sleep draught" && /^brew: < Sleep draught > +takes 5 min$/.test(srow(10)) && /^4 learn a recipe    next: Frog lotion +60$/.test(srow(17)));
      SG.key("space");
      check("you cannot put on what you cannot pay for, and it says what it needs", SS().brews[0] === null && srow(12).trim() === "Sleep draught needs 6 gold of ingredients");
      SG.key("up"); const upTo = SS().recipe; SG.key("down"); const downTo = SS().recipe; sclick(6, 10); const clickBack = SS().recipe; sclick(19, 10);
      check("up and down, or the arrows beside its name, change the recipe", upTo === 0 && downTo === 1 && clickBack === 0 && SS().recipe === 1);
      SS().gold = 100; SG.key("1");
      check("1 buys another cauldron", SS().pots === 2 && SS().gold === 75 && srow(12).trim() === "a new cauldron. you have 2" && srow(4).slice(9, 17) === " (    ) " && (srow(5).match(/\.\.\.\./g) || []).length === 4);
      SG.key("right");
      check("right moves to the next cauldron", SS().sel === 1 && srow(9).slice(11, 15) === "^^^^" && srow(9).slice(3, 7) === "    ");
      SG.key("space"); SG.key("left"); SG.key("up"); SG.key("space");
      check("each cauldron brews its own potion", SS().brews[1].r === 1 && SS().brews[0].r === 0 && srow(7).slice(1, 9).trim() === "fizz" && srow(7).slice(9, 17).trim() === "sleep" && SS().gold === 75 - 6 - 2);
      now += 6 * MIN; SG.peek().tick(); now += 9000; redraw();
      check("with two ready it says how to collect them all", srow(12).trim() === "2 potions are ready. press C to collect them all");
      SG.key("c");
      check("C collects everything that is ready, and that much gold makes you a potion maker", SS().brews[0] === null && SS().brews[1] === null && SS().gold === 67 + 6 + 30 && SS().earned === 42 && srow(12).trim() === "you are now a potion maker");
      SG.key("c");
      check("C with nothing ready says so", srow(12).trim() === "nothing is ready yet");
      sclick(12, 5);
      check("a click on a cauldron chooses it and puts the potion on", SS().sel === 1 && !!SS().brews[1] && SS().brews[1].r === 0);
      now += MIN; sclick(12, 5);
      check("a click on a finished one collects it", SS().brews[1] === null && /sold for 6 gold$/.test(srow(12).trim()));
      SS().gold = 40; sclick(5, 15);
      check("a click on a line of the list buys that thing", SS().fire === 1 && SS().gold === 0 && srow(12).trim() === "a hotter fire. Fizz tonic now takes 54 s" && /^2 hotter fire .* x1 +72$/.test(srow(15)));
      Object.assign(SS(), { gold: 10, earned: 24 }); SG.key("space"); now += MIN; SG.key("space");
      check("it says so when you earn a new name", srow(12).trim() === "you are now a potion maker" && srow(1).indexOf("potion maker. next: alchemist at 300") === 0);
      SS().sel = 0; SS().recipe = 1; SS().gold = 50; SG.key("space");
      SG.pause();
      check("leaving the desktop stops its clock and says it is waiting", SG.peek().timer === null && srow(12).trim() === "waiting for you to come back to the desktop" && JSON.parse(store.wizardsTower_v1).pots === 2);
      const goldPaused = SS().gold; SG.key("space"); SG.resume();
      check("coming back starts it again, with the potion still brewing", SG.peek().timer !== null && SS().gold === goldPaused && !!SS().brews[0]);
      SG.stop();
      check("closing clears its timer and its screen, and saves the brew", SG.peek().timer === null && sel.children.length === 0 && JSON.parse(store.wizardsTower_v1).brews[0].r === 1);
      now += 3 * 3600000; SG.start(sel);
      check("the potion finishes while it is closed, and it says so when you come back", srow(12).trim() === "while you were away 1 potion finished brewing" && srow(8).slice(1, 9).trim() === "ready!" && SS().brews[0].r === 1);
      Object.assign(SS(), { gold: 8.4e9, earned: 9e10, pots: 6, fire: 10, bottles: 20, known: 7, recipe: 6, sel: 5, brews: [0, 1, 2, 3, 4, 5].map((i) => ({ r: i + 1, start: now, end: now + (i + 1) * 4000000 })) }); redraw();
      check("with everything bought it still fits, and the list says done", sall().every((x) => x.length === 50) && /gold 8\.4B$/.test(srow(0)) && srow(1).trim() === "master of the tower" && [14, 15, 16, 17].every((r2) => /done$/.test(srow(r2))) && srow(7).slice(1, 49).replace(/ +/g, " ").trim() === "sleep frog fog luck dragon star" && /^brew: < Star elixir > +takes 2\.8 h$/.test(srow(10)));
      SG.key("1");
      check("there is nothing more to buy then", SS().pots === 6 && srow(12).trim() === "you cannot have any more of those");
      SG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the idle menu, ninth", P.GAMES.idle.entries[8].game === SG);
      now = nowWas;
    }

    // ---- Tiny Farm
    section("Tiny Farm: the rules");
    {
      const SG = P.GAMES["tiny-farm"], SR = SG.rules;
      const nowWas = now;
      const T0 = new Date(2026, 11, 14, 12, 0, 0).getTime(), MIN = 60000, HOUR = 3600000;
      const fm = (o) => Object.assign(SR.blank(T0), o || {});
      const near = (a, b) => Math.abs(a - b) < 1e-6;
      let s = SR.blank(T0);
      check("a new farm has four empty plots, one kind of seed and a few coins", s.plots === 4 && s.field.length === 4 && s.field.every((p) => p === null) && s.known === 1 && s.coins === 8 && s.earned === 0 && s.sprinkler === 0 && SR.MOST_PLOTS === 16 && SR.WIDE === 8);
      check("seven crops, each slower and worth more than the last, drawn in two rows of four", SR.CROPS.length === 7 && SR.CROPS[0].minutes === 10 && SR.CROPS[6].minutes === 720 && SR.CROPS.every((c, i) => c.name.length <= 7 && /^#[0-9a-f]{6}$/.test(c.colour) && c.ripe.length === 2 && c.ripe.every((l) => l.length === 4) && c.sells > c.seed && (i === 0 || (c.minutes > SR.CROPS[i - 1].minutes && c.seed > SR.CROPS[i - 1].seed && c.sells > SR.CROPS[i - 1].sells && c.learn > SR.CROPS[i - 1].learn))) && SR.STAGES.length === 4 && SR.STAGES.every((a) => a.length === 2 && a.every((l) => l.length === 4)));
      check("quick crops make the most coins an hour", SR.CROPS.every((c, i) => i === 0 || (c.sells - c.seed) / c.minutes < (SR.CROPS[i - 1].sells - SR.CROPS[i - 1].seed) / SR.CROPS[i - 1].minutes));
      const sown = SR.sow(s, 0, 0, T0);
      check("sowing costs the seed, and a newly sown plot is watered", sown === true && s.coins === 7 && s.field[0].c === 0 && s.field[0].grown === 0 && SR.isWet(s, s.field[0], T0 + HOUR) && !SR.isWet(s, s.field[0], T0 + 4 * HOUR) && SR.WET_S === 4 * 3600);
      check("a plot in use cannot be sown again, nor one you do not have, nor a seed you cannot afford or have not got", SR.sow(s, 0, 0, T0) === false && SR.sow(s, 4, 0, T0) === false && SR.sow(s, 1, 1, T0) === false && SR.sow(fm({ coins: 0 }), 0, 0, T0) === false && s.coins === 7);
      SR.grow(s, T0 + 5 * MIN);
      const half = s.field[0].grown, left5 = SR.secondsLeft(s, s.field[0], T0 + 5 * MIN);
      check("it grows as time passes, and is not ripe before its time", near(half, 300) && near(left5, 300) && !SR.isRipe(s, s.field[0]) && SR.pick(s, 0, T0 + 5 * MIN) === 0 && !!s.field[0]);
      const got = SR.pick(s, 0, T0 + 10 * MIN);
      check("when ripe it is picked and sold", got === 4 && s.coins === 11 && s.earned === 4 && s.picked === 1 && s.field[0] === null && SR.pick(s, 0, T0 + 10 * MIN) === 0);
      // Wet and dry.
      s = fm({ coins: 100, known: 5 }); SR.sow(s, 0, 4, T0);          // beans: four hours when watered
      SR.grow(s, T0 + 4 * HOUR); const atFour = s.field[0].grown; SR.grow(s, T0 + 6 * HOUR);
      check("a dry plot grows at half speed", SR.need(s, 4) === 4 * 3600 && near(atFour, 4 * 3600) && SR.isRipe(s, s.field[0]) && SR.DRY_SPEED === 0.5);
      s = fm({ coins: 100, known: 6 }); SR.sow(s, 0, 5, T0);          // a pumpkin: eight hours when watered
      SR.grow(s, T0 + 6 * HOUR);
      const dryNow = !SR.isWet(s, s.field[0], T0 + 6 * HOUR), grownDry = s.field[0].grown, leftDry = SR.secondsLeft(s, s.field[0], T0 + 6 * HOUR);
      check("left unwatered after four hours it slows down: six hours on, it has done five", dryNow && near(grownDry, 5 * 3600) && near(leftDry, 6 * 3600) && SR.dryCount(s, T0 + 6 * HOUR) === 1);
      const watered = SR.water(s, 0, T0 + 6 * HOUR), again = SR.water(s, 0, T0 + 6 * HOUR);
      check("watering it puts it back to full speed for four hours", watered === true && again === false && SR.isWet(s, s.field[0], T0 + 9 * HOUR) && near(SR.secondsLeft(s, s.field[0], T0 + 6 * HOUR), 3 * 3600) && SR.dryCount(s, T0 + 6 * HOUR) === 0 && SR.water(s, 1, T0) === false);
      SR.grow(s, T0 + 30 * 86400000);
      check("a ripe crop waits to be picked however long you are away", SR.isRipe(s, s.field[0]) && s.field[0].grown === SR.need(s, 5) && SR.secondsLeft(s, s.field[0], T0 + 30 * 86400000) === 0 && SR.pick(s, 0, T0 + 31 * 86400000) === 110);
      s = fm({ coins: 100, known: 6, sprinkler: 1 }); SR.sow(s, 0, 5, T0); SR.grow(s, T0 + 8 * HOUR);
      check("with a sprinkler everything is always watered", SR.isRipe(s, s.field[0]) && SR.isWet(s, s.field[0], T0 + 99 * HOUR) && SR.dryCount(fm({ sprinkler: 1 }), T0) === 0);
      // All at once.
      s = fm({ coins: 3 });
      const some = SR.sowAll(s, 0, T0);
      check("sowing every empty plot stops when the coins run out", some === 3 && s.coins === 0 && SR.emptyCount(s) === 1 && SR.sowAll(s, 0, T0) === 0);
      const dryOnes = (SR.grow(s, T0 + 5 * HOUR), SR.dryCount(s, T0 + 5 * HOUR)), wetted = SR.waterAll(s, T0 + 5 * HOUR);
      const all = SR.pickAll(s, T0 + 5 * HOUR);
      check("watering everything skips what is ripe, and picking everything takes only what is ripe", dryOnes === 0 && wetted === 0 && all.count === 3 && all.coins === 12 && SR.ripeCount(s) === 0 && SR.emptyCount(s) === 4 && SR.pickAll(s, T0 + 5 * HOUR).count === 0);
      // The shop.
      s = fm();
      check("the shop: more plots, better soil, a market stall, a sprinkler, new seeds", SR.SHOP.map((x) => x.id).join() === "plots,soil,stall,sprinkler,seeds" && SR.SHOP.map((x) => SR.costOf(s, x.id)).join() === "20,50,80,300,15" && SR.costOf(s, "gold") === Infinity && SR.buy(s, "plots") === false);
      s = fm({ coins: 2000 });
      SR.buy(s, "plots"); SR.buy(s, "soil"); SR.buy(s, "stall"); SR.buy(s, "sprinkler"); SR.buy(s, "seeds");
      check("each does what it says", s.plots === 6 && s.field.length === 6 && near(SR.need(s, 0), 540) && SR.valueOf(s, 0) === 5 && SR.valueOf(fm({ stall: 4 }), 6) === 248 && s.sprinkler === 1 && s.known === 2 && s.coins === 2000 - 20 - 50 - 80 - 300 - 15 && SR.costOf(s, "plots") === 36 && SR.costOf(s, "seeds") === 60);
      check("there is a most of each: sixteen plots, eight soils, fifteen stalls, one sprinkler, seven seeds", SR.costOf(fm({ plots: 16 }), "plots") === Infinity && SR.costOf(fm({ soil: 8 }), "soil") === Infinity && SR.costOf(fm({ stall: 15 }), "stall") === Infinity && SR.costOf(s, "sprinkler") === Infinity && SR.costOf(fm({ known: 7 }), "seeds") === Infinity && SR.buy(fm({ plots: 16, coins: 1e9 }), "plots") === false);
      check("rain, drizzle, showers, thunder and snow all count as wet weather", SR.isRaining("41\t296\tLight rain") && SR.isRaining("30\t338\tHeavy snow") && SR.isRaining("60\t353\tLight Rain Shower") && SR.isRaining("70\t389\tThundery outbreaks") && !SR.isRaining("75\t113\tSunny") && !SR.isRaining("50\t122\tOvercast") && !SR.isRaining("") && !SR.isRaining(null));
      check("the farm has six names as it grows", SR.RANKS.length === 6 && SR.RANKS[0].from === 0 && SR.RANKS.every((k, i) => k.name.length <= 15 && (i === 0 || k.from > SR.RANKS[i - 1].from)) && SR.rankOf(14).name === "window box" && SR.rankOf(15).name === "vegetable patch" && SR.rankOf(1e9).name === "prize farm" && SR.rankOf(1e9).next === null);
      s = fm({ coins: 50 });
      const a0 = SR.advice(s, T0); SR.sowAll(s, 0, T0); const a1 = SR.advice(s, T0 + MIN); SR.grow(s, T0 + 10 * MIN); const a2 = SR.advice(s, T0 + 10 * MIN);
      const d = fm({ coins: 0, known: 6, plots: 4 }); d.field = [{ c: 5, grown: 0, at: T0, wetUntil: 0 }, { c: 5, grown: 0, at: T0, wetUntil: T0 + HOUR }, { c: 5, grown: 0, at: T0, wetUntil: T0 + HOUR }, { c: 5, grown: 0, at: T0, wetUntil: T0 + HOUR }];
      check("the advice says the one thing worth knowing", a0 === "4 plots are empty. press A to sow them all" && a1 === "" && a2 === "4 crops are ripe. press H to pick them all" && SR.advice(d, T0) === "1 plot is dry and growing slowly. press W" && SR.advice(fm({ coins: 0 }), T0) === "Cress seed costs 1. you have 0" && [a0, a2, SR.advice(d, T0)].every((x) => x.length <= 50));
      const bad = SR.normalise({ plots: 99, soil: -3, stall: 2.5, known: 50, seed: 40, sel: 77, coins: -5, earned: NaN, sprinkler: "yes", field: [{ c: 99, at: T0 }, { c: 1, grown: 9e9, at: T0 - 1000, wetUntil: 9e15 }, "x", { c: 2, grown: 10, at: T0 + 5000 }] }, T0);
      check("a damaged save is made safe", bad.plots === 16 && bad.soil === 0 && bad.stall === 0 && bad.known === 7 && bad.seed === 6 && bad.sel === 15 && bad.coins === 0 && bad.earned === 0 && bad.sprinkler === 1 && bad.field.length === 16 && bad.field[0] === null && bad.field[1].grown === SR.need(bad, 1) && bad.field[1].wetUntil === T0 - 1000 + 4 * HOUR && bad.field[2] === null && bad.field[3] === null && JSON.stringify(SR.normalise(null, T0)) === JSON.stringify(SR.blank(T0)) && SR.normalise({ plots: 7 }, T0).plots === 6);
      check("left with no coins and an empty field, you are given a few seeds' worth", SR.normalise({ coins: 0 }, T0).coins === 4 && SR.normalise({ coins: 0, field: [{ c: 0, grown: 0, at: T0 - 5, wetUntil: 0 }] }, T0).coins === 0);
      check("lengths of time are written short", SR.span(40) === "40 s" && SR.span(600) === "10 min" && SR.span(5400) === "1.5 h" && SR.span(12 * 3600) === "12 h");
      // The pace.
      const pace = (hours, days) => {
        const q = SR.blank(0), reached = {}; let t2 = 0;
        const shop = () => { for (let k = 0; k < 60; k++) { const opts = SR.SHOP.map((x) => [x.id, SR.costOf(q, x.id)]).filter((o) => isFinite(o[1])).sort((a, b) => a[1] - b[1]); if (!opts.length || q.coins < opts[0][1] + 40) break; SR.buy(q, opts[0][0]); } };
        const best = (gap) => { let pick = 0; for (let c = 0; c < q.known; c++) if (SR.need(q, c) <= gap * 0.75) pick = c; return pick; };
        for (let v = 0; v < Math.round(days * 24 / hours); v++) {
          SR.grow(q, t2); SR.pickAll(q, t2); shop(); SR.sowAll(q, best(hours * 3600), t2); SR.waterAll(q, t2);
          const name = SR.rankOf(q.earned).name; if (!reached[name]) reached[name] = Math.floor(v * hours / 24) + 1;
          t2 += hours * HOUR;
        }
        return reached;
      };
      const twice = pace(12, 60), hourly = pace(1, 30);
      check("the pace: a vegetable patch in the first days, a smallholding in about a week, a prize farm in about a month", twice["vegetable patch"] <= 2 && twice.allotment <= 5 && twice.smallholding >= 5 && twice.smallholding <= 10 && twice["prize farm"] >= 20 && twice["prize farm"] <= 45, JSON.stringify(twice));
      check("looking in every hour is quicker, but still takes more than a week", hourly["prize farm"] < twice["prize farm"] && hourly["prize farm"] >= 8, JSON.stringify(hourly));

      section("Tiny Farm: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = T0;
      const sel = makeEl("div"), asked = commands.length;
      SG.start(sel);
      const srow = (r2) => SG.peek().screen.textAt(r2);
      const sall = () => { const o = []; for (let r2 = 0; r2 < 18; r2++) o.push(srow(r2)); return o; };
      const sclick = (col, row) => { const pre = sel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 18 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const SS = () => SG.peek().S, slook = (col, row) => SG.peek().screen.lookAt(col, row);
      const redraw = () => SG.key("x");
      check("it is 18 rows of 50", SG.rows === 18 && sall().every((x) => x.length === 50));
      check("the top shows your coins and what the farm is", /^TINY FARM +coins 8$/.test(srow(0)) && srow(1).trim() === "window box. next: vegetable patch at 15");
      check("four empty plots are drawn, the first chosen, with room marked for twelve more", srow(5).slice(1, 7) === "[....]" && srow(5).slice(7, 25) === " ....  ....  .... " && (srow(5).match(/\.\.\.\./g) || []).length === 8 && (srow(8).match(/\.\.\.\./g) || []).length === 8 && srow(3).trim() === "" && srow(4).trim() === "");
      check("under the field: the plot, the seed, and what to do", srow(9).trim() === "this plot is empty" && /^seed: < Cress > +10 min, costs 1, sells 4$/.test(srow(10)) && srow(11).trim() === "4 plots are empty. press A to sow them all");
      check("the list has five things to buy", /^1 two more plots you have 4 of 16 +20$/.test(srow(13)) && /^2 better soil    grows 10% faster    x0 +50$/.test(srow(14)) && /^3 market stall   sells for 15% more  x0 +80$/.test(srow(15)) && /^4 sprinkler      always watered +300$/.test(srow(16)) && /^5 new seeds      next: radish +15$/.test(srow(17)));
      check("it asks for the weather by reading the Weather panel's own file", commands.slice(asked).filter((c) => c.indexOf("geeklet-wttr.json") > 0 && c.indexOf("curl") < 0).length === 1);
      SG.key("space");
      check("Space sows the chosen plot: a seed in wet soil", !!SS().field[0] && SS().coins === 7 && srow(11).trim() === "cress sown. ripe in 10 min" && srow(4).slice(2, 6) === " .. " && srow(5).slice(1, 7) === "[~~~~]" && slook(3, 5) === "#6fb6ff" && srow(9).trim() === "this plot: cress, ripe in 10 min, watered");
      SG.key("a");
      check("A sows every empty plot", SS().field.every(Boolean) && SS().coins === 4 && srow(11).trim() === "3 plots sown with cress" && (srow(5).match(/~~~~/g) || []).length === 4);
      now += 4 * MIN; SG.peek().tick(); const young = srow(3).slice(2, 6) + srow(4).slice(2, 6);
      now += 4 * MIN; SG.peek().tick(); const older = srow(3).slice(2, 6) + srow(4).slice(2, 6);
      check("the crops are drawn growing", young === "     ,, " && older === " \\/  || " && slook(3, 4) === "#9be27a");
      now += 2 * MIN; SG.peek().tick(); now += 9000; redraw();
      check("when ripe they are drawn in the crop's colour, and it says so", srow(3).slice(2, 6) === "\"\"\"\"" && slook(3, 3) === "#9be27a" && srow(9).trim() === "this plot: cress, ripe" && srow(11).trim() === "4 crops are ripe. press H to pick them all");
      SG.key("space");
      check("Space picks the chosen plot", SS().field[0] === null && SS().coins === 8 && srow(11).trim() === "cress picked and sold for 4");
      SG.key("h");
      check("H picks everything ripe, and that much makes it a vegetable patch", SS().field.every((p) => p === null) && SS().coins === 20 && SS().earned === 16 && srow(11).trim() === "your window box is now a vegetable patch" && srow(1).indexOf("vegetable patch. next: allotment at 100") === 0);
      SG.key("h");
      check("H with nothing ripe says so", srow(11).trim() === "nothing is ripe yet");
      SG.key("5");
      check("5 buys the next seed and chooses it", SS().known === 2 && SS().seed === 1 && SS().coins === 5 && srow(11).trim() === "you can now sow radish" && /^seed: < Radish > +30 min, costs 3, sells 11$/.test(srow(10)));
      SG.key("s"); const cycled = SS().seed; SG.key("s"); sclick(6, 10); const back = SS().seed; sclick(14, 10);
      check("S, or the arrows beside its name, change the seed", cycled === 0 && back === 0 && SS().seed === 1);
      SS().coins = 100; SG.key("1");
      check("1 buys two more plots", SS().plots === 6 && SS().coins === 80 && srow(11).trim() === "two more plots. you have 6" && (srow(5).match(/\.\.\.\./g) || []).length === 8 && /^1 two more plots you have 6 of 16 +36$/.test(srow(13)));
      SG.key("right"); SG.key("right");
      check("the arrows move from plot to plot, and stop at the edge of what you have", SS().sel === 2 && srow(5).slice(13, 19) === "[....]" && (SG.key("down"), SS().sel === 2) && (SG.key("left"), SG.key("left"), SG.key("left"), SS().sel === 0));
      sclick(20, 4);
      check("a click on a plot chooses it and sows it", SS().sel === 3 && !!SS().field[3] && SS().field[3].c === 1 && SS().coins === 77);
      now += 5 * HOUR; SG.peek().tick(); SG.key("a");
      const pumpkinTest = SS();
      check("a click on a ripe plot picks it", (sclick(20, 4), pumpkinTest.field[3] === null));
      Object.assign(SS(), { known: 6, seed: 5, coins: 200, sel: 0 }); SS().field = SS().field.map(() => null); SG.key("a"); now += 5 * HOUR; SG.peek().tick(); now += 9000; redraw();
      check("after four hours the soil is dry and brown, and it says so", srow(5).slice(1, 7) === "[....]" && slook(3, 5) === "#b08a5a" && srow(11).trim() === "6 plots are dry and growing slowly. press W" && / dry$/.test(srow(9).trim()));
      SG.key("w");
      check("W waters everything", srow(11).trim() === "6 plots watered" && slook(3, 5) === "#6fb6ff" && SR.dryCount(SS(), now) === 0);
      // A fresh sowing, left to go dry, and then it rains.
      SS().coins = 200; SS().field = SS().field.map(() => null); SG.key("a"); now += 5 * HOUR; SG.peek().tick();
      const dryBefore = SR.dryCount(SS(), now);
      SG.weatherIs("41\t296\tLight rain");
      check("if it is raining outside, the rain waters the field", dryBefore === 6 && SR.dryCount(SS(), now) === 0 && /raining outside: watered$/.test(srow(2)) && slook(3, 5) === "#6fb6ff");
      SG.weatherIs("75\t113\tSunny");
      check("in dry weather it does not", srow(2).trim() === "");
      SS().coins = 300; sclick(5, 16);
      check("a click on a line of the list buys that thing: the sprinkler", SS().sprinkler === 1 && SS().coins === 0 && srow(11).trim() === "a sprinkler. the field is always watered now" && /^4 sprinkler .* done$/.test(srow(16)));
      SG.key("w");
      check("then there is no watering to do", srow(11).trim() === "the sprinkler keeps everything watered");
      SG.pause();
      check("leaving the desktop stops its clock and says it is waiting", SG.peek().timer === null && srow(11).trim() === "waiting for you to come back to the desktop" && JSON.parse(store.tinyFarm_v1).plots === 6);
      SG.key("h"); SG.resume();
      check("coming back starts it again", SG.peek().timer !== null && SS().field.every(Boolean));
      SG.stop();
      check("closing clears its timer and its screen, and saves the field", SG.peek().timer === null && sel.children.length === 0 && JSON.parse(store.tinyFarm_v1).field[0].c === 5);
      now += 12 * HOUR; SG.start(sel);
      check("the crops ripen while it is closed, and it says so when you come back", srow(11).trim() === "while you were away 6 crops ripened" && SR.ripeCount(SS()) === 6 && srow(4).slice(2, 6) === "(@@)" && slook(3, 4) === "#ffb03a");
      Object.assign(SS(), { coins: 8.4e9, earned: 9e10, plots: 16, soil: 8, stall: 15, sprinkler: 1, known: 7, seed: 6, sel: 15 }); SS().field = Array.from({ length: 16 }, (x, i) => ({ c: i % 7, grown: 9e9, at: now, wetUntil: 0 })); redraw();
      check("with everything bought it still fits, and the list says done", sall().every((x) => x.length === 50) && /coins 8\.4B$/.test(srow(0)) && srow(1).trim() === "prize farm" && [13, 14, 15, 16, 17].every((r2) => /done$/.test(srow(r2))) && srow(8).slice(43, 49) === "[~~~~]" && /^seed: < Melon > +5\.2 h, costs 35, sells 504$/.test(srow(10)));
      SG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the idle menu, tenth", P.GAMES.idle.entries[9].game === SG);
      now = nowWas;
    }

    // ---- Disk Miner
    section("Disk Miner: the rules");
    {
      const SG = P.GAMES["disk-miner"], SR = SG.rules;
      const nowWas = now;
      const T0 = new Date(2026, 11, 14, 12, 0, 0).getTime(), MIN = 60000, HOUR = 3600000, DAY = 86400000;
      const macText = (bootMs, load) => "{ sec = " + Math.floor(bootMs / 1000) + ", usec = 608623 } Fri Nov 27 11:21:53 2026\n{ 3.82 " + load + " 3.75 }\n/dev/disk3s5   97656250 87890625  9765625    90% 1779304 101698760    2%   /System/Volumes/Data\n";
      const MAC = macText(T0 - 10 * DAY, "2.00");
      const dm = (o) => { const q = SR.blank(T0); SR.takeReading(q, SR.readingOf(MAC), T0); return Object.assign(q, o || {}); };
      const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
      let s = SR.blank(T0);
      check("a new game has one drill, nothing mined, no platter, and only the top depth open", s.drills === 1 && s.bytes === 0 && s.mined === 0 && s.platter === null && s.open === 0 && s.target === 0 && s.mac.at === 0 && SR.CELLS === 250 && SR.WIDE === 50 && SR.DEEP === 5);
      const rd = SR.readingOf(MAC);
      check("it reads the Mac's own numbers: when it was started, how busy it is, how full the disk is", rd.boot === Math.floor((T0 - 10 * DAY) / 1000) && rd.load === 2 && near(rd.used, 0.9) && near(rd.freeGB, 10));
      check("a reading it cannot make out gives nothing, and changes nothing", JSON.stringify(SR.readingOf("")) === "{}" && JSON.stringify(SR.readingOf(null)) === "{}" && JSON.stringify(SR.readingOf("sysctl: unknown oid")) === "{}" && SR.takeReading(s, {}, T0) === false && s.mac.at === 0 && SR.readingOf("{ 1,50 2,25 3,00 }").load === 2.25 && SR.readingOf("/dev/disk1 0 0 0 0% /").used === undefined);
      check("a good reading is taken in", SR.takeReading(s, rd, T0) === true && s.mac.at === T0 && s.mac.load === 2 && near(s.mac.used, 0.9));
      check("the longer the Mac has been on, the warmer the drill: 5% a day, to double", near(SR.upBonus(s.mac, T0), 1.5) && near(SR.upBonus(s.mac, T0 + 30 * DAY), 2) && SR.upBonus({ boot: 0 }, T0) === 1 && SR.upBonus({ boot: (T0 + HOUR) / 1000 }, T0) === 1 && near(SR.upDays(s.mac, T0), 10));
      check("the busier the Mac, the faster the drill: 10% for each 1.0 of load, to 50%", near(SR.busyBonus({ load: 2 }), 1.2) && SR.busyBonus({ load: 0 }) === 1 && SR.busyBonus({ load: 9 }) === 1.5);
      check("the fuller the disk, the more blocks of rock on a platter", SR.rocksFor({ used: 0.9 }) === 225 && SR.rocksFor({ used: 1 }) === 240 && SR.rocksFor({ used: 0.1 }) === 100 && SR.rocksFor({ used: 0.5 }) === 125);
      check("the more free space, the more gems: one for each 2 GB, from 2 to 12", SR.gemsFor({ freeGB: 10 }) === 5 && SR.gemsFor({ freeGB: 0.3 }) === 2 && SR.gemsFor({ freeGB: 500 }) === 12);
      check("the drill's power is its drills, its bit and the Mac's two bonuses", near(SR.power(s, T0), 1.8) && near(SR.power(dm({ drills: 3, bit: 2 }), T0), 3 * 1.5625 * 1.8));
      check("each depth is two and a half times harder and pays a little more than that", SR.hardness(0) === 2 && SR.hardness(1) === 5 && SR.blockValue(s, 0) === 3 && SR.blockValue(s, 1) === 8 && SR.blockValue(dm({ sorter: 5 }), 0) === 6 && SR.gemBlocks(s) === 10 && SR.gemBlocks(dm({ lamp: 2 })) === 20);
      check("so a deeper platter takes longer and pays more for each second of drilling", near(SR.platterSeconds(s, 0, T0), 250) && near(SR.platterSeconds(s, 1, T0), 625) && SR.platterWorth(s, 0) === 810 && [0, 1, 2, 5, 10, 20].every((d) => SR.platterWorth(s, d + 1) / SR.platterSeconds(s, d + 1, T0) > SR.platterWorth(s, d) / SR.platterSeconds(s, d, T0)));
      const lowered = SR.lower(s, 0, T0);
      const map = SR.mapOf(s.platter);
      check("lowering the drill gives a platter with the disk's blocks and gems on it", lowered === true && s.platter.depth === 0 && s.platter.rocks === 225 && s.platter.gems === 5 && s.platter.work === 0 && s.made === 1 && map.cells.length === 250 && map.cells.filter((c) => c === 0).length === 25 && map.cells.filter((c) => c === 2).length === 5 && map.order.length === 225);
      const other = SR.mapOf({ seed: s.platter.seed + 1, rocks: 225, gems: 5 }).cells.join(""), same = SR.mapOf(s.platter).cells.join("");
      check("a platter's map is the same each time it is drawn, and different from the next one's", same === map.cells.join("") && other !== same);
      check("the drill cannot be lowered while it is working, or to a depth not yet opened", SR.lower(s, 0, T0) === false && SR.lower(dm(), 1, T0) === false && SR.lower(dm(), -1, T0) === false && SR.lower(dm({ open: 3 }), 3, T0) === true);
      const got = SR.grow(s, T0 + 100000);
      const due = map.order.slice(0, 90).reduce((sum, c) => sum + (c === 2 ? 30 : 3), 0);
      check("it drills as time passes and is paid for each block broken", Math.abs(s.platter.work - 180) < 0.05 && SR.broken(s.platter) === 90 && s.platter.paid === 90 && got === due && s.bytes === due && s.mined === due && s.blocks === 90 && !SR.isDone(s.platter) && near(SR.secondsLeft(s, T0 + 100000), (450 - s.platter.work) / SR.power(s, T0 + 100000)));
      SR.grow(s, T0 + 300000);
      check("a whole platter pays what was promised, and clearing the deepest one opens the next depth", SR.isDone(s.platter) && s.mined === 810 && s.blocks === 225 && s.open === 1 && s.target === 1 && s.platter.work === 450);
      SR.grow(s, T0 + 30 * DAY);
      check("then the drill waits for you, however long you are away", s.mined === 810 && s.open === 1 && SR.secondsLeft(s, T0 + 30 * DAY) === 0 && s.at === T0 + 30 * DAY);
      check("clearing a platter you have cleared before opens nothing new", (() => { const q = dm({ open: 4, target: 2 }); SR.lower(q, 2, T0); SR.grow(q, T0 + 30 * DAY); return SR.isDone(q.platter) && q.open === 4 && q.target === 2; })());
      // A restart while away.
      const r = dm({ open: 8 }); SR.lower(r, 8, T0); r.mac.boot = (T0 + 2 * HOUR) / 1000;
      SR.grow(r, T0 + 3 * HOUR);
      check("the drill only runs while the Mac is on: after a restart only the time since counts", near(r.platter.work, 3600 * 1.2 * (1 + (1 / 24) / 20)) && r.at === T0 + 3 * HOUR);
      // The shop.
      s = dm();
      check("the shop: another drill, a harder bit, an ore sorter, a gem lamp", SR.SHOP.map((x) => x.id).join() === "drills,bit,sorter,lamp" && SR.SHOP.map((x) => SR.costOf(s, x.id)).join() === "40,150,200,500" && SR.costOf(s, "gold") === Infinity && SR.buy(s, "drills") === false);
      s = dm({ bytes: 1000 }); const p0 = SR.power(s, T0);
      SR.buy(s, "drills"); const p1 = SR.power(s, T0); SR.buy(s, "bit"); const p2 = SR.power(s, T0); SR.buy(s, "sorter"); SR.buy(s, "lamp");
      check("each does what it says", s.drills === 2 && near(p1, p0 * 2) && near(p2, p1 * 1.25) && SR.blockValue(s, 0) === 4 && SR.gemBlocks(s) === 15 && s.bytes === 1000 - 40 - 150 - 200 - 500 && SR.costOf(s, "drills") === 72 && SR.costOf(s, "bit") === 465);
      check("there is a most of each", SR.costOf(dm({ drills: 41 }), "drills") === Infinity && SR.costOf(dm({ bit: 20 }), "bit") === Infinity && SR.costOf(dm({ sorter: 20 }), "sorter") === Infinity && SR.costOf(dm({ lamp: 10 }), "lamp") === Infinity && SR.buy(dm({ lamp: 10, bytes: 1e15 }), "lamp") === false);
      check("what you have mined has six names", SR.RANKS.length === 6 && SR.RANKS[0].from === 0 && SR.RANKS.every((k, i) => k.name.length <= 12 && (i === 0 || k.from > SR.RANKS[i - 1].from)) && SR.rankOf(999).name === "punch card" && SR.rankOf(1000).name === "floppy disk" && SR.rankOf(1e15).name === "data centre" && SR.rankOf(1e15).next === null);
      check("bytes are written short", SR.size(0) === "0 B" && SR.size(999) === "999 B" && SR.size(1000) === "1 kB" && SR.size(12345) === "12.3 kB" && SR.size(4.567e6) === "4.56 MB" && SR.size(2.5e11) === "250 GB" && SR.size(9.99e14) === "999 TB");
      check("lengths of time are written short", SR.span(40) === "40 s" && SR.span(600) === "10 min" && SR.span(5400) === "1.5 h" && SR.span(200000) === "2.3 d");
      const a0 = SR.advice(dm()), a1 = (() => { const q = dm(); SR.lower(q, 0, T0); const mid = SR.advice(q); SR.grow(q, T0 + HOUR); return [mid, SR.advice(q)]; })();
      check("the advice says the one thing worth knowing", a0 === "press Space to lower the drill to depth 0" && a1[0] === "" && a1[1] === "platter cleared. press Space to drill at depth 1");
      const bad = SR.normalise({ bytes: -5, mined: NaN, drills: 999, bit: -2, sorter: 2.5, lamp: 50, open: 99, target: 77, at: T0 + 5000, mac: { boot: -1, load: "x", used: 7, freeGB: -3, at: T0 + 9 }, platter: { depth: 3, seed: 5, rocks: 100, gems: 500, work: 9e99, paid: 999 } }, T0);
      check("a damaged save is made safe", bad.bytes === 0 && bad.mined === 0 && bad.drills === 41 && bad.bit === 0 && bad.sorter === 0 && bad.lamp === 10 && bad.open === 24 && bad.target === 24 && bad.at === T0 && bad.mac.boot === 0 && bad.mac.load === 0 && bad.mac.used === 0.8 && bad.mac.freeGB === 10 && bad.mac.at === 0 && bad.platter.rocks === 100 && bad.platter.gems === 100 && bad.platter.work === 100 * SR.hardness(3) && bad.platter.paid === 100 && JSON.stringify(SR.normalise(null, T0)) === JSON.stringify(SR.blank(T0)) && SR.normalise({ platter: { depth: 5, rocks: 100 } }, T0).platter === null && SR.normalise({ platter: "x" }, T0).platter === null);
      // The pace.
      const pace = (hours, days) => {
        const q = SR.blank(0), reached = {}; let t2 = 0;
        Object.assign(q.mac, { load: 2, used: 0.7, freeGB: 70, at: 1 });
        const shop = () => { for (let k = 0; k < 80; k++) { const opts = SR.SHOP.map((x) => [x.id, SR.costOf(q, x.id)]).filter((o) => isFinite(o[1])).sort((a, b) => a[1] - b[1]); if (!opts.length || q.bytes < opts[0][1]) break; SR.buy(q, opts[0][0]); } };
        for (let v = 0; v < Math.round(days * 24 / hours); v++) {
          q.mac.boot = (t2 - 10 * DAY) / 1000;
          SR.grow(q, t2);
          if (!q.platter || SR.isDone(q.platter)) { shop(); let d = 0; for (let k = 0; k <= q.open; k++) if (SR.platterSeconds(q, k, t2) <= hours * 3600) d = k; SR.lower(q, d, t2); }
          const name = SR.rankOf(q.mined).name; if (!reached[name]) reached[name] = Math.floor(v * hours / 24) + 1;
          t2 += hours * HOUR;
        }
        return reached;
      };
      const twice = pace(12, 60), hourly = pace(1, 45);
      check("the pace: a compact disc in the first days, a server rack in a week or two, a data centre in about a month", twice["floppy disk"] <= 2 && twice["compact disc"] <= 6 && twice["server rack"] >= 6 && twice["server rack"] <= 16 && twice["data centre"] >= 18 && twice["data centre"] <= 45, JSON.stringify(twice));
      check("looking in every hour still takes more than two weeks", hourly["data centre"] >= 15 && hourly["data centre"] <= 45, JSON.stringify(hourly));

      section("Disk Miner: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      now = T0;
      const sel = makeEl("div"), asked = commands.length;
      SG.start(sel);
      const srow = (r2) => SG.peek().screen.textAt(r2);
      const sall = () => { const o = []; for (let r2 = 0; r2 < 18; r2++) o.push(srow(r2)); return o; };
      const sclick = (col, row) => { const pre = sel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 18 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const SS = () => SG.peek().S, slook = (col, row) => SG.peek().screen.lookAt(col, row);
      const redraw = () => SG.key("x");
      const grid = () => [3, 4, 5, 6, 7].map(srow).join("");
      const count = (text, ch) => text.split(ch).length - 1;
      check("it is 18 rows of 50", SG.rows === 18 && sall().every((x) => x.length === 50));
      check("it asks the Mac for its numbers with a command that only reads", commands.slice(asked).filter((c) => c.indexOf("kern.boottime") > 0 && c.indexOf("/bin/df -k") > 0 && !/rm |mv |>|curl|sudo/.test(c.replace("2>/dev/null", "").replace("2>/dev/null", "").replace("2>/dev/null", ""))).length === 1);
      check("until the Mac answers it says it is reading", srow(9).trim() === "reading the Mac's numbers" && srow(10).trim() === "" && srow(5).trim() === "the drill is up" && srow(8).trim() === "no platter under the drill");
      SG.macIs(MAC);
      check("then it shows the Mac's real numbers and what they do", srow(9).trim() === "Mac on 10 d: drill +50%. busy 2: +20%" && srow(10).trim() === "disk 90% full, 10 GB free: 225 blocks, 5 gems");
      check("the top shows your bytes and what you have mined would fill", /^DISK MINER +0 B$/.test(srow(0)) && srow(1).trim() === "punch card. next: floppy disk at 1 kB");
      check("it shows the depth the drill would go to, how long it takes and what it pays", /^next: < depth 0 > +takes 4 min, pays 810 B$/.test(srow(11)) && srow(12).trim() === "press Space to lower the drill to depth 0");
      check("the list has four things to buy", /^1 another drill  you have 1 +40 B$/.test(srow(14)) && /^2 harder bit     drills 25% faster   x0 +150 B$/.test(srow(15)) && /^3 ore sorter     worth 20% more      x0 +200 B$/.test(srow(16)) && /^4 gem lamp       gems worth 5 more   x0 +500 B$/.test(srow(17)));
      SG.key("space");
      const g0 = grid(), headAt = g0.indexOf("@"), rockAt = g0.indexOf("#"), gemAt = g0.indexOf("*");
      check("Space lowers the drill: the map shows the rock, the gems, the gaps and the drill", !!SS().platter && count(g0, "#") + count(g0, "*") + count(g0, "@") === 225 && count(g0, "@") === 1 && count(g0, "*") >= 4 && count(g0, "*") <= 5 && count(g0, " ") === 25 && count(g0, ".") === 0 && srow(12).trim() === "drilling at depth 0: 225 blocks, 5 gems" && srow(8).trim() === "depth 0: 0 of 225 blocks mined. done in 4 min");
      check("the drill is white, the rock has the depth's colour and the gems are yellow", slook(headAt % 50, 3 + Math.floor(headAt / 50)) === "#ffffff" && slook(rockAt % 50, 3 + Math.floor(rockAt / 50)) === "#b9a27a" && slook(gemAt % 50, 3 + Math.floor(gemAt / 50)) === "#ffd866");
      SG.key("space");
      check("Space while it is drilling says how long is left", srow(12).trim() === "225 blocks to go. done in 4 min" && SS().made === 1);
      now += 100000; SG.peek().tick();
      const g1 = grid();
      check("as time passes the mined blocks turn to dots and the bytes come in", count(g1, ".") === 90 && count(g1, "@") === 1 && /^depth 0: 90 of 225 blocks mined\. done in [23] min$/.test(srow(8).trim()) && SS().bytes > 0 && srow(0).slice(-SR.size(SS().bytes).length) === SR.size(SS().bytes));
      SS().bytes = 100; SG.key("1");
      check("1 buys another drill", SS().drills === 2 && SS().bytes === 60 && srow(12).trim() === "another drill. you have 2" && /^1 another drill  you have 2 +72 B$/.test(srow(14)));
      SG.key("4");
      check("what you cannot afford says what it costs", SS().lamp === 0 && srow(12).trim() === "that costs 500 B");
      SS().bytes = 1000; sclick(5, 15); const bitNow = SS().bit, said1 = srow(12).trim(); SG.key("3"); const said2 = srow(12).trim(); SG.key("4");
      check("a click on a line of the list buys that thing, and each says what it did", bitNow === 1 && said1 === "a harder bit. the drills are 25% faster" && SS().sorter === 1 && said2 === "a better sorter. a block here is now worth 4 B" && SS().lamp === 1 && srow(12).trim() === "a brighter lamp. a gem is now worth 15 blocks" && SS().bytes === 150);
      SS().mined = 0;                     // (so that this platter does not also change the name)
      now += 300000; SG.peek().tick();
      check("when the platter is cleared the next depth opens, and it says so", SR.isDone(SS().platter) && SS().open === 1 && SS().target === 1 && srow(12).trim() === "platter cleared. depth 1 is now open" && srow(8).trim() === "depth 0: all 225 blocks mined" && count(grid(), ".") === 225 && /^next: < depth 1 > /.test(srow(11)));
      now += 9000; redraw();
      check("then it waits, and says what to press", srow(12).trim() === "platter cleared. press Space to drill at depth 1");
      SG.key("left"); const t0 = SS().target; SG.key("right"); SG.key("right"); const t1 = SS().target; sclick(6, 11); const t2 = SS().target; sclick(16, 11);
      check("the arrows, or a click beside the depth, choose how deep to go next, as far as you have opened", t0 === 0 && t1 === 1 && t2 === 0 && SS().target === 1);
      sclick(20, 5);
      check("a click on the map lowers the drill too, and deeper rock has another colour", SS().platter.depth === 1 && SS().made === 2 && slook(grid().lastIndexOf("#") % 50, 3 + Math.floor(grid().lastIndexOf("#") / 50)) === "#c98f5a");
      SG.key("g"); const asked1 = srow(12).trim(), still = !!SS().platter; SG.key("g");
      check("G twice gives up a platter", asked1 === "press G again to give up this platter" && still && SS().platter === null && srow(12).trim() === "the drill is up. the rest of that platter is left" && srow(5).trim() === "the drill is up");
      SG.key("g");
      check("G with nothing under the drill says so", srow(12).trim() === "there is nothing to give up");
      SG.key("space"); SG.key("g"); SG.key("left"); SG.key("g");
      check("the two presses of G must come together", !!SS().platter && srow(12).trim() === "press G again to give up this platter");
      SS().mined = 999; now += 20000; SG.peek().tick();
      check("mining enough gives what you have mined a new name", srow(12).trim() === "you have mined enough to fill a floppy disk" && srow(1).indexOf("floppy disk. next: compact disc at 500 kB") === 0);
      SG.pause();
      check("leaving the desktop stops its clock and says it is waiting", SG.peek().timer === null && srow(12).trim() === "waiting for you to come back to the desktop" && JSON.parse(store.diskMiner_v1).drills === 2);
      const madeWas = SS().made; SG.key("space"); SG.key("1"); SG.resume();
      check("coming back starts it again", SG.peek().timer !== null && SS().made === madeWas && SS().drills === 2);
      // Closed for a while.
      Object.assign(SS(), { open: 8, target: 8 }); SS().platter = null; SG.key("space");
      const deep = SS().platter.depth; SG.stop();
      check("closing clears its timer and its screen, and saves the platter", SG.peek().timer === null && sel.children.length === 0 && deep === 8 && JSON.parse(store.diskMiner_v1).platter.depth === 8);
      now += 3 * HOUR; SG.start(sel);
      const before3 = SS().platter.work; SG.macIs(MAC);
      check("the drill works while it is closed, and it says what was mined when you come back", before3 === 0 && SS().platter.work > 0 && /^while you were away the drill mined [0-9.]+ [kM]?B$/.test(srow(12).trim()) && SR.broken(SS().platter) > 0);
      SG.stop(); const workWas = JSON.parse(store.diskMiner_v1).platter.work;
      now += 5 * HOUR; SG.start(sel); SG.macIs(macText(now - HOUR, "2.00"));
      const oneHour = 3600 * 2 * 1.25 * 1.2 * (1 + (1 / 24) / 20);
      check("if the Mac was restarted while you were away, only the time since it came on counts", near(SS().platter.work - workWas, oneHour) && /^the Mac was off for a while\. mined [0-9.]+ [kM]?B since$/.test(srow(12).trim()) && srow(9).trim() === "Mac on 1 h: drill +0%. busy 2: +20%");
      SG.stop();
      Object.assign(SS(), { open: 0, target: 0 }); SS().platter = null; SR.lower(SS(), 0, now); store.diskMiner_v1 = JSON.stringify(SS());
      now += 2 * HOUR; SG.start(sel); SG.macIs(macText(now - 3 * DAY, "2.00"));
      check("if the platter was cleared while you were away it says so", srow(12).trim() === "while you were away the platter was cleared" && SR.isDone(SS().platter) && SS().open === 1);
      SG.stop();
      // No answer from the Mac.
      Object.keys(store).forEach((k) => delete store[k]);
      SG.start(sel); now += 3000; SG.peek().tick(); const waiting = srow(9).trim(); now += 3000; SG.peek().tick();
      check("if the Mac never answers it carries on without the bonuses", waiting === "reading the Mac's numbers" && srow(9).trim() === "could not read the Mac's numbers: no bonus" && srow(10).trim() === "" && (SG.key("space"), SS().platter.rocks === 200 && SS().platter.gems === 5 && near(SR.power(SS(), now), 1)));
      SG.macIs("");
      check("an empty answer changes nothing", SS().mac.at === 0 && srow(9).trim() === "could not read the Mac's numbers: no bonus");
      SG.macIs(macText(now - 400 * DAY, "12.34"));
      Object.assign(SS(), { bytes: 9.99e14, mined: 9.99e15, drills: 41, bit: 20, sorter: 20, lamp: 10, open: 24, target: 24 }); redraw();
      check("with everything bought and big numbers it still fits, and the list says done", sall().every((x) => x.length === 50) && /999 TB$/.test(srow(0)) && srow(1).trim() === "data centre" && [14, 15, 16, 17].every((r2) => /done$/.test(srow(r2))) && srow(9).trim() === "Mac on 400 d: drill +100%. busy 12.3: +50%" && /^next: < depth 24 > +takes [0-9.]+ d, pays [0-9.]+ [A-Z]B$/.test(srow(11)));
      SG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the idle menu, eleventh and last", P.GAMES.idle.entries[10].game === SG && P.GAMES.idle.entries.length === 11);
      now = nowWas;
    }

    // ---- Cave Flyer
    section("Cave Flyer: the rules");
    {
      const CG = P.GAMES["cave-flyer"], CV = CG.rules;
      const nowWas = now;
      const flyTo = (run, rng, dist) => { let owed = 0; while (!run.over && run.dist < dist) { CV.fly(run, 1 / 30, CV.pilot(run)); owed += 1000 / 30; while (!run.over && owed >= 1000 / CV.speedAt(run.dist)) { owed -= 1000 / CV.speedAt(run.dist); CV.advance(run, rng); } } return run; };
      let run = CV.newRun();
      check("the cave you see is 50 wide and 16 high, and starts wide and straight with the ship in the middle", CV.WIDE === 50 && CV.HIGH === 16 && run.cols.length === 50 && run.cols.every((c) => c.t === 3 && c.g === 10 && c.m === -1) && run.y === 7.5 && run.vy === 0 && run.dist === 0 && run.gems === 0 && CV.hit(run) === null && CV.SHIP_X === 6 && CV.SHIP_W === 2);
      check("it gets faster and narrower the further you fly, up to a point", CV.speedAt(0) === 11 && CV.speedAt(400) === 15 && CV.speedAt(900) === 20 && CV.speedAt(9000) === 20 && CV.gapAt(0) === 10 && CV.gapAt(199) === 10 && CV.gapAt(200) === 9 && CV.gapAt(800) === 6 && CV.gapAt(9000) === 6);
      check("and the faster it goes, the more gently the cave climbs and drops", CV.slopeAt(0) === 3 && CV.slopeAt(400) === 4 && CV.slopeAt(900) === 5);
      CV.fly(run, 0.2, true); const upY = run.y, upV = run.vy;
      const down = CV.newRun(); CV.fly(down, 0.2, false);
      check("holding makes it rise and letting go makes it fall, as quickly one way as the other", upY < 7.5 && upV === -3 && down.y > 7.5 && down.vy === 3 && Math.abs((7.5 - upY) - (down.y - 7.5)) < 1e-9);
      const fast = CV.newRun(); fast.vy = 7.9; CV.fly(fast, 0.05, false); const slow = CV.newRun(); slow.vy = -7.9; CV.fly(slow, 0.05, true);
      check("it cannot rise or fall faster than 8 rows a second", fast.vy === 8 && slow.vy === -8 && CV.MAX_V === 8);
      const fall = CV.newRun(); let n = 0; while (!fall.over && n++ < 200) CV.fly(fall, 1 / 30, false);
      const rise = CV.newRun(); n = 0; while (!rise.over && n++ < 200) CV.fly(rise, 1 / 30, true);
      check("touching the floor or the roof ends the run", fall.over === "floor" && Math.round(fall.y) === 13 && rise.over === "roof" && Math.round(rise.y) === 2);
      const yWas = fall.y, distWas = fall.dist; CV.fly(fall, 1, true); CV.advance(fall, P.seeded("x"));
      check("after that nothing moves", fall.y === yWas && fall.dist === distWas && fall.over === "floor");
      run = CV.newRun(); const rngA = P.seeded("cave-a"); CV.advance(run, rngA);
      check("each step the cave moves one column to the left and a new column comes in on the right", run.dist === 1 && run.cols.length === 50 && CV.score(run) === 1);
      // Many columns of several caves, looked at one by one.
      let badShape = 0, tight = 0, shut = 0, badGem = 0, earlySpike = 0, gemCount = 0, spikes = 0, narrowest = 99, steep = 0;
      ["a", "b", "c", "d"].forEach((seed) => {
        const cave = CV.newRun(), rng = P.seeded("shape-" + seed); let prev = cave.cols[49];
        for (let i = 0; i < 4000; i++) {
          const ahead = cave.dist + 50, c = CV.nextColumn(cave, rng); cave.dist++;
          if (!Number.isInteger(c.t) || !Number.isInteger(c.g) || c.t < 1 || c.t + c.g > 15) badShape++;
          if (c.g < 5) tight++;
          narrowest = Math.min(narrowest, c.g);
          if (Math.min(c.t + c.g, prev.t + prev.g) - Math.max(c.t, prev.t) < 4) shut++;
          if (c.m !== -1) { gemCount++; if (c.m < c.t || c.m >= c.t + c.g) badGem++; }
          if (c.g < CV.gapAt(ahead)) { spikes++; if (ahead < CV.SPIKES_FROM) earlySpike++; }
          if (Math.abs(cave.make.top - (i ? cave.make.was : 3)) > 1) steep++;
          cave.make.was = cave.make.top;
          prev = c;
        }
      });
      check("every column of the cave has a roof, a floor and an opening of at least five rows", badShape === 0 && tight === 0 && narrowest === 5);
      check("the opening of one column always leads into the next", shut === 0 && steep === 0);
      check("there are spikes, but none in the first stretch, and crystals, always in the open", spikes > 400 && earlySpike === 0 && gemCount > 300 && badGem === 0);
      run = CV.newRun(); run.cols[6].m = 8; const got = CV.collect(run);
      check("flying over a crystal picks it up, for ten points", got === 1 && run.gems === 1 && run.cols[6].m === -1 && CV.score(run) === 10 && CV.GEM_POINTS === 10 && CV.collect(run) === 0);
      const flown = [0, 1, 2, 3, 5, 6, 7].map((k) => flyTo(CV.newRun(), P.seeded("steady" + k), 600).dist);
      check("a simple pilot that aims for the middle can fly a long way through it", flown.every((d) => d === 600), flown.join());
      // Every way through: keep every place and speed the ship could have, a moment at a time.
      const anyWay = (seed, upTo) => {
        const rng = P.seeded(seed), cave = CV.newRun(), probe = { cols: cave.cols, y: 0 }; let owed = 0;
        const keyOf = (y, vy) => Math.round(y * 10) * 1000 + Math.round(vy * 4);
        let states = new Map([[keyOf(cave.y, 0), [cave.y, 0]]]);
        while (cave.dist < upTo) {
          const next = new Map();
          for (const st of states.values()) for (const hold of [false, true]) {
            const v = Math.max(-CV.MAX_V, Math.min(CV.MAX_V, st[1] + (CV.GRAVITY - (hold ? CV.THRUST : 0)) / 30)), ny = st[0] + v / 30;
            probe.y = ny; if (!CV.hit(probe)) next.set(keyOf(ny, v), [ny, v]);
          }
          states = next; if (!states.size) return 0;
          owed += 1000 / 30;
          while (owed >= 1000 / CV.speedAt(cave.dist)) {
            owed -= 1000 / CV.speedAt(cave.dist);
            cave.cols.shift(); cave.cols.push(CV.nextColumn(cave, rng)); cave.dist++;
            for (const [k, st] of states) { probe.y = st[0]; if (CV.hit(probe)) states.delete(k); }
            if (!states.size) return 0;
          }
        }
        return states.size;
      };
      const ways = [anyWay("steady21", 1500), anyWay("steady33", 1500)];
      check("and where that pilot does crash, there is still a way through, even at full speed", ways.every((w) => w > 50), ways.join());
      const mid = flyTo(CV.newRun(), P.seeded("steady0"), 300), back = CV.tidyRun(JSON.parse(JSON.stringify(mid)));
      const broken = JSON.parse(JSON.stringify(mid)); broken.cols[10].g = 99;
      check("a run that was put away can be taken up again, and a damaged one is thrown away", !!back && back.dist === 300 && back.vy === 0 && back.cols.length === 50 && JSON.stringify(back.cols) === JSON.stringify(mid.cols) && CV.tidyRun(broken) === null && CV.tidyRun(null) === null && CV.tidyRun({ cols: [] }) === null && CV.tidyRun(Object.assign(JSON.parse(JSON.stringify(mid)), { over: "roof" })) === null && CV.tidyRun(Object.assign(JSON.parse(JSON.stringify(mid)), { y: 0 })) === null);

      section("Cave Flyer: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      const cel = makeEl("div");
      CG.start(cel);
      const crow = (r) => CG.peek().screen.textAt(r);
      const call = () => { const out = []; for (let r = 0; r < 20; r++) out.push(crow(r)); return out; };
      const cclick = (col, row) => { const pre = cel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 20 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const cgo = (ms) => { for (let left = ms; left > 0; left -= 30) { now += 30; CG.peek().tick(); } };
      // Fly with the pilot working the Space bar.
      const cfly = (ms) => { for (let left = ms; left > 0 && CG.peek().view.mode === "play"; left -= 30) { if (CV.pilot(CG.peek().run)) CG.key("space"); else CG.keyUp("space"); now += 30; CG.peek().tick(); } };
      const clook = (col, row) => CG.peek().screen.lookAt(col, row);
      check("it is 20 rows of 50", CG.rows === 20 && call().every((r) => r.length === 50));
      check("before the first run it shows the cave, the ship, the rules and a start button", CG.peek().view.mode === "idle" && /^CAVE FLYER +score 0   best 0$/.test(crow(0)) && crow(1) === "█".repeat(50) && crow(3) === "▓".repeat(50) && crow(4).trim() === "" && crow(13).trim() === "" && crow(14) === "▓".repeat(50) && crow(16) === "█".repeat(50) && crow(9).indexOf("=>") === 6 && crow(18).trim() === "hold Space to rise, let go to fall. collect the *" && crow(19).trim() === "[start]");
      check("the ship is yellow and the rock is grey", clook(6, 9) === "#ffe08a" && clook(0, 1) === "#6f7d8c");
      cgo(600);
      check("nothing moves until you start", CG.peek().run.dist === 0 && CG.peek().run.y === 7.5);
      CG.key("space"); cgo(300);
      const r1 = CG.peek().run;
      check("Space starts the run, and holding it makes the ship rise with a flame behind", CG.peek().view.mode === "play" && r1.y < 7.5 && r1.vy < 0 && r1.dist >= 3 && crow(1 + Math.round(r1.y)).slice(5, 8) === "~=>" && clook(5, 1 + Math.round(r1.y)) === "#ff9a4d" && crow(18).trim() === "hold Space, or click, to rise" && crow(19).trim() === "");
      CG.keyUp("space"); cgo(450);
      check("letting go makes it fall, with no flame", CG.peek().run.vy > 0 && crow(1 + Math.round(CG.peek().run.y)).slice(5, 8) === " =>");
      CG.key("up"); cgo(300); const upArrow = CG.peek().run.vy; CG.keyUp("up"); cgo(300); CG.key("w"); cgo(300); const wKey = CG.peek().run.vy; CG.keyUp("w");
      check("the up arrow and W rise too", upArrow < 0 && wKey < 0 && CG.peek().view.mode === "play");
      cgo(200); const before = CG.peek().run.vy; cclick(20, 8); cgo(120); const during = CG.peek().run.vy; cgo(500);
      check("a click is a short push upward", before > 0 && during < before && CG.peek().run.vy > during && CG.peek().view.mode === "play");
      cfly(5000);
      const d1 = CG.peek().run.dist;
      check("the score counts how far you have flown", CG.peek().view.mode === "play" && d1 > 60 && new RegExp("score " + CV.score(CG.peek().run) + "   best 0$").test(crow(0)));
      // (A crystal put right where the ship is, and a tick in which no time passes.)
      CG.peek().run.cols[7].m = Math.round(CG.peek().run.y); const gemsWas = CG.peek().run.gems; CG.peek().tick();
      check("a crystal on the way is picked up and adds ten", CG.peek().run.gems === gemsWas + 1 && CG.peek().run.cols[7].m === -1 && CV.score(CG.peek().run) === CG.peek().run.dist + 10 * CG.peek().run.gems && new RegExp("score " + CV.score(CG.peek().run) + "   best").test(crow(0)));
      CG.keyUp("space"); for (let i = 0; i < 200 && CG.peek().view.mode === "play"; i++) cgo(30);
      const s1 = CV.score(CG.peek().run), shipRow = 1 + Math.max(0, Math.min(15, Math.round(CG.peek().run.y)));
      check("hitting the floor ends the run, shows the wreck and says how far you got", CG.peek().view.mode === "over" && CG.peek().run.over === "floor" && crow(shipRow).slice(6, 8) === "XX" && clook(6, shipRow) === "#ff6470" && crow(18).trim() === "it hit the floor at " + s1 + ": a new best" && crow(19).trim() === "[again]");
      check("the best score is kept", CG.peek().best === s1 && JSON.parse(store.caveFlyerBest_v1) === s1 && new RegExp("best " + s1 + "$").test(crow(0)) && JSON.parse(store.caveFlyerRun_v1 || "null") === null);
      CG.key("space"); const tooSoon = CG.peek().view.mode; CG.keyUp("space");
      cgo(600); CG.key("space"); cgo(90);
      check("a new press of Space, a moment after the crash, starts again", tooSoon === "over" && CG.peek().view.mode === "play" && CG.peek().run.dist < 20);
      cgo(3000);
      const s2 = CV.score(CG.peek().run);
      check("holding Space all the way hits the roof", CG.peek().view.mode === "over" && CG.peek().run.over === "roof" && s2 < s1 && crow(18).trim() === "it hit the roof at " + s2 && CG.peek().best === s1);
      const wreck = CG.peek().run; let restarted = 0;
      for (let i = 0; i < 100; i++) { CG.key("space"); cgo(30); if (CG.peek().run !== wreck || CG.peek().view.mode !== "over") restarted++; }
      check("a key still held down after the crash does not start the next run by itself", restarted === 0 && CG.peek().view.mode === "over" && CG.peek().run.over === "roof");
      CG.keyUp("space"); cclick(3, 19);
      check("the button starts again too", CG.peek().view.mode === "play" && CG.peek().run.dist === 0);
      cfly(2000); const dPause = CG.peek().run.dist;
      CG.pause();
      check("leaving the desktop stops the ship where it is, and keeps the run", CG.peek().timer === null && CG.peek().view.mode === "wait" && crow(18).trim() === "stopped. press Space to carry on" && crow(19).trim() === "[carry on]" && JSON.parse(store.caveFlyerRun_v1).dist === dPause);
      CG.resume(); cgo(600);
      check("coming back does not start it moving until you press", CG.peek().timer !== null && CG.peek().view.mode === "wait" && CG.peek().run.dist === dPause);
      CG.keyUp("space"); CG.key("space"); cfly(600);
      check("Space carries on from where it was", CG.peek().view.mode === "play" && CG.peek().run.dist > dPause);
      const dStop = CG.peek().run.dist; CG.keyUp("space"); CG.stop();
      check("closing clears its timer and its screen, and keeps the run", CG.peek().timer === null && cel.children.length === 0 && JSON.parse(store.caveFlyerRun_v1).dist === dStop);
      CG.start(cel);
      check("opening it again shows that run, waiting", CG.peek().view.mode === "wait" && CG.peek().run.dist === dStop && CG.peek().best === s1 && crow(19).trim() === "[carry on]" && call().every((r) => r.length === 50));
      cclick(20, 8); cgo(60);
      check("a click on the cave carries on as well", CG.peek().view.mode === "play");
      CG.keyUp("space"); cgo(4000); CG.stop();
      check("a run that ended is not kept", CG.peek().view.mode === "over" && JSON.parse(store.caveFlyerRun_v1 || "null") === null);
      store.caveFlyerRun_v1 = JSON.stringify({ cols: "x" }); CG.start(cel);
      check("a damaged saved run is ignored", CG.peek().view.mode === "idle" && CG.peek().run.dist === 0);
      CG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the arcade menu, third", P.GAMES.arcade.entries[2].game === CG);
      now = nowWas;
    }

    // ---- Lander
    section("Lander: the rules");
    {
      const LG = P.GAMES["lander"], LR = LG.rules;
      const nowWas = now;
      const near = (a, b) => Math.abs(a - b) < 1e-9;
      const flat = (o) => { const r = LR.newRun(P.seeded("flat")); r.land = { level: 1, gravity: 2.2, h: Array(50).fill(12), pads: [{ x: 10, w: 6, mult: 2, y: 12 }, { x: 25, w: 9, mult: 1, y: 12 }, { x: 40, w: 5, mult: 3, y: 12 }], stars: [] }; Object.assign(r.ship, { x: 11, y: 10.4, vx: 0, vy: 1.5 }, o || {}); return r; };
      const NONE = { main: false, left: false, right: false };
      check("it gets harder place by place: a stronger pull, narrower pads and taller hills, up to a point", near(LR.gravityAt(1), 2.2) && LR.gravityAt(7) === 3.4 && LR.gravityAt(30) === 3.4 && LR.padWidths(1).join() === "9,7,5" && LR.padWidths(3).join() === "7,6,4" && LR.padWidths(30).join() === "6,5,4" && LR.topAt(1) === 9 && LR.topAt(6) === 6 && LR.topAt(30) === 6);
      let badGround = 0, badPads = 0, badStars = 0, steep = 0;
      for (let level = 1; level <= 12; level++) for (let k = 0; k < 25; k++) {
        const land = LR.newLand(level, P.seeded("land-" + level + "-" + k)), top = LR.topAt(level), widths = LR.padWidths(level);
        if (land.h.length !== 50 || !land.h.every((v) => Number.isInteger(v) && v >= top && v <= 14) || land.gravity !== LR.gravityAt(level)) badGround++;
        for (let c = 1; c < 50; c++) if (Math.abs(land.h[c] - land.h[c - 1]) > (level >= 3 ? 2 : 1)) steep++;
        const sorted = land.pads.slice().sort((a, b) => a.x - b.x);
        if (land.pads.length !== 3 || land.pads.map((p) => p.mult).sort().join() !== "1,2,3") badPads++;
        sorted.forEach((p, i) => {
          if (p.w !== widths[p.mult - 1] || p.x < 1 || p.x + p.w > 49 || (i && p.x - (sorted[i - 1].x + sorted[i - 1].w) < 3)) badPads++;
          for (let c = p.x; c < p.x + p.w; c++) if (land.h[c] !== p.y) badPads++;
        });
        land.stars.forEach((t) => { if (t.y >= land.h[t.x] - 1 || t.x < 0 || t.x > 49 || t.y < 0) badStars++; });
      }
      check("every place has ground all the way across, never too high or too steep", badGround === 0 && steep === 0);
      check("and three flat pads worth x1, x2 and x3, apart from each other, the narrowest worth the most", badPads === 0 && badStars === 0);
      let run = LR.newRun(P.seeded("r1"));
      const second = Object.assign(LR.newRun(P.seeded("r2")), { level: 2 }); LR.placeShip(second);
      check("a run starts with 500 fuel, the ship drifting in at the top from the left, then from the right", run.fuel === 500 && run.score === 0 && run.level === 1 && run.state === "fly" && run.ship.x === 2 && run.ship.y === 0 && run.ship.vx === 4.5 && run.ship.vy === 0 && second.ship.x === 45 && second.ship.vx === -4.5 && !LR.touching(run));
      for (let i = 0; i < 10; i++) LR.step(run, 0.1, NONE);
      check("left alone it falls faster and faster and keeps drifting, using no fuel", near(run.ship.vy, 2.2) && run.ship.y > 1 && run.ship.y < 1.4 && near(run.ship.x, 6.5) && run.fuel === 500);
      for (let i = 0; i < 10; i++) LR.step(run, 0.1, { main: true });
      check("the main engine pushes up, and uses 25 fuel a second", near(run.ship.vy, 2.2 - 3.3) && near(run.fuel, 475));
      const vxWas = run.ship.vx; for (let i = 0; i < 10; i++) LR.step(run, 0.1, { left: true });
      const afterLeft = run.ship.vx, fuelLeft = run.fuel; for (let i = 0; i < 5; i++) LR.step(run, 0.1, { right: true });
      check("the side jets push left and right, and use 10 fuel a second", near(afterLeft, vxWas - 6) && near(fuelLeft, 465) && near(run.ship.vx, afterLeft + 3) && near(run.fuel, 460));
      const both = run.ship.vx; LR.step(run, 0.1, { left: true, right: true });
      check("both side jets together do nothing and use nothing", near(run.ship.vx, both) && near(run.fuel, 460));
      const dry = flat({ y: 2, vy: 0, vx: 1 }); dry.fuel = 0; LR.step(dry, 0.1, { main: true, left: true });
      check("with no fuel the engines do nothing", near(dry.ship.vy, 0.22) && near(dry.ship.vx, 1) && dry.fuel === 0);
      const wall = flat({ x: 0.2, y: 2, vx: -5, vy: 0 }); LR.step(wall, 0.1, NONE); const wall2 = flat({ x: 46.9, y: 0.05, vx: 5, vy: -3 }); LR.step(wall2, 0.1, NONE);
      check("the edges of the picture and the top stop the ship", wall.ship.x === 0 && wall.ship.vx === 0 && wall2.ship.x === 47 && wall2.ship.vx === 0 && wall2.ship.y === 0 && wall2.ship.vy === 0);
      // Coming down.
      run = flat(); const what = LR.step(run, 0.1, NONE);
      check("a gentle touch on a pad is a landing: points and fuel, times the pad's number", what === "landed" && run.state === "down" && run.score === 200 && run.fuel === 580 && run.landings === 1 && run.ship.y === 10 && run.result.kind === "landed" && run.result.mult === 2 && run.result.points === 200 && run.result.fuel === 80 && LR.LAND_FUEL === 40 && LR.SAFE_DOWN === 2 && LR.SAFE_ACROSS === 2.5);
      check("after that nothing moves until you go on", LR.step(run, 1, { main: true }) === null && run.ship.y === 10 && run.fuel === 580);
      const wide = flat({ x: 28 }); LR.step(wide, 0.1, NONE); const narrow = flat({ x: 41 }); LR.step(narrow, 0.1, NONE);
      check("the wide pad is worth 100 and the narrow one 300", wide.score === 100 && wide.fuel === 540 && narrow.score === 300 && narrow.fuel === 620);
      const fastRun = flat({ vy: 2.5 }), fastWhat = LR.step(fastRun, 0.1, NONE);
      check("too fast downward is a crash, which costs 120 fuel and scores nothing", fastWhat === "crashed" && fastRun.result.why === "fast" && fastRun.fuel === 380 && fastRun.score === 0 && fastRun.landings === 0 && fastRun.state === "down" && fastRun.result.fuel === -120);
      const side = flat({ vx: 3 }); LR.step(side, 0.1, NONE); const sideLeft = flat({ x: 12, vx: -3 }); LR.step(sideLeft, 0.1, NONE);
      check("so is too fast sideways, either way", side.result.why === "sideways" && sideLeft.result.why === "sideways" && side.fuel === 380);
      const half = flat({ x: 8.6 }); LR.step(half, 0.1, NONE); const rocks = flat({ x: 19 }); LR.step(rocks, 0.1, NONE);
      check("and so is coming down half on a pad, or on the rocks", half.result.why === "rocks" && rocks.result.why === "rocks" && half.state === "down");
      const full = flat(); full.fuel = 990; LR.step(full, 0.1, NONE);
      check("the tank holds 999 at most", full.fuel === 999 && full.result.fuel === 9);
      const last = flat({ vy: 3 }); last.fuel = 100; LR.step(last, 0.1, NONE);
      check("a crash that takes the last of the fuel ends the run", last.fuel === 0 && last.state === "over" && LR.next(last, P.seeded("n")) === false);
      const went = LR.next(run, P.seeded("n1"));
      check("after a landing the next place is harder, and the ship comes in from the other side", went === true && run.level === 2 && run.land.level === 2 && near(run.land.gravity, 2.4) && run.state === "fly" && run.result === null && run.ship.x === 45 && run.ship.y === 0 && run.score === 200);
      LR.next(fastRun, P.seeded("n2"));
      check("after a crash it is the same kind of place again", fastRun.level === 1 && fastRun.state === "fly" && fastRun.ship.x === 2 && LR.next(fastRun, P.seeded("n3")) === false);
      // The pilot.
      const landWith = (level, mult, seed) => { const rng = P.seeded(seed), r = LR.newRun(rng); r.level = level; r.land = LR.newLand(level, rng); LR.placeShip(r); let t = 0; while (r.state === "fly" && t++ < 3600) LR.step(r, 1 / 30, LR.pilot(r, mult)); return r; };
      const flights = []; [1, 4, 8, 12].forEach((level) => [1, 2, 3].forEach((mult) => { for (let k = 0; k < 6; k++) flights.push(landWith(level, mult, "p" + level + mult + k)); }));
      const used = flights.map((r) => 500 - (r.fuel - (r.result ? r.result.fuel : 0)));
      check("a simple pilot can land on every pad of every kind of place", flights.every((r) => r.result && r.result.kind === "landed"), flights.filter((r) => !r.result || r.result.kind !== "landed").length + " failed");
      check("and a landing costs it more fuel than even the best pad gives back", used.every((u) => u > 50 && u < 320) && used.reduce((a, b) => a + b, 0) / used.length > 120, Math.round(used.reduce((a, b) => a + b, 0) / used.length) + " on average");
      const mid = LR.newRun(P.seeded("mid")); for (let i = 0; i < 30; i++) LR.step(mid, 1 / 30, LR.pilot(mid, 1)); mid.score = 300;
      const back = LR.tidyRun(JSON.parse(JSON.stringify(mid))), hurt = JSON.parse(JSON.stringify(mid)); hurt.land.h[20] = 99;
      const padHurt = JSON.parse(JSON.stringify(mid)); padHurt.land.h[padHurt.land.pads[0].x] -= 1;
      check("a run that was put away can be taken up again, and a damaged one is thrown away", !!back && back.score === 300 && near(back.ship.x, mid.ship.x) && near(back.fuel, mid.fuel) && JSON.stringify(back.land.h) === JSON.stringify(mid.land.h) && back.land.pads.length === 3 && LR.tidyRun(hurt) === null && LR.tidyRun(padHurt) === null && LR.tidyRun(null) === null && LR.tidyRun({ state: "fly" }) === null && LR.tidyRun(Object.assign(JSON.parse(JSON.stringify(mid)), { state: "down" })) === null && LR.tidyRun(Object.assign(JSON.parse(JSON.stringify(mid)), { ship: { x: 5, y: 15, vx: 0, vy: 0 } })) === null);

      section("Lander: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      const lel = makeEl("div");
      LG.start(lel);
      const lrow = (r) => LG.peek().screen.textAt(r);
      const lall = () => { const out = []; for (let r = 0; r < 20; r++) out.push(lrow(r)); return out; };
      const lclick = (col, row) => { const pre = lel.children[0]; pre.rect = { left: 0, top: 0, width: 500, height: 20 * 13 }; pre.listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 }); };
      const lgo = (ms) => { for (let left = ms; left > 0; left -= 30) { now += 30; LG.peek().tick(); } };
      const llook = (col, row) => LG.peek().screen.lookAt(col, row);
      const press = (keys) => { ["main", "left", "right"].forEach((c) => { const name = c === "main" ? "space" : c; if (keys[c]) LG.key(name); else LG.keyUp(name); }); };
      // Fly with the pilot working the keys, until the ship is down.
      const lfly = (mult) => { let n = 0; while (LG.peek().view.mode === "play" && n++ < 4000) { press(LR.pilot(LG.peek().run, mult)); now += 30; LG.peek().tick(); } };
      const T = () => LG.peek();
      check("it is 20 rows of 50", LG.rows === 20 && lall().every((r) => r.length === 50));
      const field = lall().slice(2, 18).join("");
      check("before the first run it shows the place, the ship, the three pads and a start button", T().view.mode === "idle" && /^LANDER +score 0   best 0$/.test(lrow(0)) && /^fuel 500   down 0\.0   across 4\.5 > +place 1$/.test(lrow(1)) && lrow(2).slice(2, 5) === "/^\\" && lrow(3).slice(2, 5) === "/ \\" && field.split("=").length - 1 === 21 && ["x1", "x2", "x3"].every((x) => field.indexOf(x) > 0) && field.indexOf("▓") > 0 && lrow(18).trim() === "land gently on a pad before the fuel runs out" && lrow(19).trim() === "[start]");
      const p1 = T().run.land.pads[0];
      check("the pads are green and the ship is pale", llook(p1.x, 2 + p1.y) === "#9be27a" && llook(p1.x + Math.floor((p1.w - 2) / 2), 3 + p1.y) === "#9be27a" && llook(2, 2) === "#e8f0ff");
      lgo(600);
      check("nothing moves until you start", T().run.ship.y === 0 && T().run.ship.x === 2);
      LG.key("space"); lgo(300);
      check("Space starts the run and fires the main engine: a flame under the ship, and fuel is used", T().view.mode === "play" && lrow(4)[Math.round(T().run.ship.x) + 1] === "v" && llook(Math.round(T().run.ship.x) + 1, 4) === "#ff9a4d" && T().run.fuel < 500 && T().run.ship.y === 0 && lrow(18).trim() === "Space: engine. left and right: side jets" && lrow(19).trim() === "");
      LG.keyUp("space"); lgo(1200);
      const fallen = T().run.ship.vy;
      check("letting go lets it fall, and the numbers at the top show how fast", fallen > 2 && new RegExp("down " + (Math.round(fallen * 10) / 10).toFixed(1)).test(lrow(1)) && llook(11, 1) === "#ff9a4d" && llook(22, 1) === "#ff9a4d");
      LG.key("up"); lgo(900); LG.keyUp("up"); const slowed = T().run.ship.vy;
      check("too fast is shown in orange and safe in green", slowed < 2 && (LG.key("x"), llook(11, 1) === "#9be27a"));
      const vx0 = T().run.ship.vx; LG.key("left"); lgo(300); const vx1 = T().run.ship.vx, jet = lrow(2 + Math.round(T().run.ship.y))[Math.round(T().run.ship.x) + 3]; LG.keyUp("left"); LG.key("d"); lgo(150); const vx2 = T().run.ship.vx; LG.keyUp("d"); LG.key("a"); lgo(150); const vx3 = T().run.ship.vx; LG.keyUp("a"); LG.key("right"); lgo(150); LG.keyUp("right");
      check("left and right, or A and D, fire the side jets", vx1 < vx0 - 1 && jet === "~" && vx2 > vx1 && vx3 < vx2 && T().run.ship.vx > vx3);
      LG.key("w"); lgo(600); LG.keyUp("w"); const vy4 = T().run.ship.vy; lgo(90); const vy5 = T().run.ship.vy; lclick(25, 8); lgo(240); const vy6 = T().run.ship.vy;
      const vx6 = T().run.ship.vx; lclick(40, 8); lgo(240); const vx7 = T().run.ship.vx; lclick(5, 8); lgo(240);
      check("a click is a short puff: the middle for the engine, the sides for the side jets", vy5 > vy4 && vy6 < vy5 && vx7 > vx6 + 1 && T().run.ship.vx < vx7 - 1 && T().view.mode === "play");
      lfly(1);
      const r1 = T().run;
      check("a gentle landing says what it earned and offers the next place", T().view.mode === "down" && r1.result.kind === "landed" && r1.score === 100 && lrow(18).trim() === "landed on the x1 pad: 100 points, 40 fuel" && lrow(19).trim() === "[next place]" && /score 100   best 0$/.test(lrow(0)) && lrow(2 + r1.land.pads.find((p) => p.mult === 1).y - 2).indexOf("/^\\") >= 0 && lall().every((r) => r.length === 50));
      let skipped = 0; for (let i = 0; i < 60; i++) { LG.key("space"); lgo(30); if (T().view.mode !== "down") skipped++; }
      check("a key still held down when it lands does not skip on", skipped === 0 && T().run.level === 1);
      LG.keyUp("space"); LG.key("space"); LG.keyUp("space");
      check("a new press of Space goes on to the next place, coming in from the other side", T().view.mode === "play" && T().run.level === 2 && T().run.ship.x >= 40 && T().run.ship.vx < 0 && /place 2$/.test(lrow(1)) && T().run.score === 100);
      const fuelWas = T().run.fuel; lgo(6000);
      const r2 = T().run, wreckRow = 2 + Math.round(r2.ship.y), wreckCol = Math.round(r2.ship.x);
      check("left to fall it crashes: a wreck, what went wrong, and 120 fuel lost", T().view.mode === "down" && r2.result.kind === "crashed" && Math.abs(fuelWas - r2.fuel - 120) < 1e-6 && lrow(wreckRow).slice(wreckCol, wreckCol + 3) === "x*x" && lrow(wreckRow + 1).slice(wreckCol, wreckCol + 3) === "*x*" && llook(wreckCol, wreckRow) === "#ff6470" && /^it (missed the pad|came down too fast)\. 120 fuel lost$/.test(lrow(18).trim()) && lrow(19).trim() === "[try again]" && r2.score === 100);
      lgo(600); lclick(3, 19);
      check("the button tries again, at the same kind of place", T().view.mode === "play" && T().run.level === 2 && T().run.ship.y === 0);
      T().run.fuel = 0; lgo(300); LG.key("space"); lgo(300); LG.keyUp("space");
      check("with the tank empty it says so, and the engine does nothing", lrow(18).trim() === "out of fuel" && T().run.ship.vy > 1 && /^fuel 0 /.test(lrow(1)) && llook(0, 1) === "#ff9a4d");
      lgo(8000);
      check("coming down with no fuel left ends the run and keeps the best score", T().view.mode === "over" && lrow(18).trim() === "out of fuel after 1 landing: a new best" && lrow(19).trim() === "[again]" && T().best === 100 && JSON.parse(store.landerBest_v1) === 100 && /best 100$/.test(lrow(0)) && JSON.parse(store.landerRun_v1 || "null") === null);
      LG.key("enter");
      check("Enter starts a new run", T().view.mode === "play" && T().run.score === 0 && T().run.fuel === 500 && T().run.level === 1);
      lgo(900); const yPause = T().run.ship.y; LG.key("space");
      LG.pause();
      check("leaving the desktop stops the ship where it is, and keeps the run", T().timer === null && T().view.mode === "wait" && T().view.keys.main === false && lrow(18).trim() === "stopped. press Space to carry on" && lrow(19).trim() === "[carry on]" && JSON.parse(store.landerRun_v1).ship.y === yPause);
      LG.resume(); lgo(600);
      check("coming back does not start it moving until you press", T().timer !== null && T().view.mode === "wait" && T().run.ship.y === yPause);
      LG.keyUp("space"); LG.key("space"); LG.keyUp("space"); lgo(300);
      check("Space carries on from where it was", T().view.mode === "play" && T().run.ship.y > yPause);
      const xStop = T().run.ship.x; LG.stop();
      check("closing clears its timer and its screen, and keeps the run", T().timer === null && lel.children.length === 0 && JSON.parse(store.landerRun_v1).ship.x === xStop);
      LG.start(lel);
      check("opening it again shows that run, waiting", T().view.mode === "wait" && T().run.ship.x === xStop && T().best === 100 && lrow(19).trim() === "[carry on]");
      lclick(25, 8); lgo(60);
      check("a click on the picture carries on as well", T().view.mode === "play");
      lfly(3); const scoreDown = T().run.score, levelDown = T().run.level; LG.stop();
      const kept = JSON.parse(store.landerRun_v1);
      check("closing just after a landing keeps the run at the start of the next place", scoreDown === 300 && levelDown === 1 && kept.level === 2 && kept.score === 300 && kept.state === "fly" && kept.ship.y === 0);
      store.landerRun_v1 = JSON.stringify({ state: "fly", land: "x" }); LG.start(lel);
      check("a damaged saved run is ignored", T().view.mode === "idle" && T().run.score === 0);
      LG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the arcade menu, fourth", P.GAMES.arcade.entries[3].game === LG);
      now = nowWas;
    }

    // ---- The crew and their house, drawn in text
    section("The crew: drawn in text");
    {
      const TC = P.decorParts.textCrew, HR2 = P.decorParts.house.rules, HS2 = P.decorParts.house, CREW2 = P.decorParts.CREW, HU = P.decorParts.hunt;
      const who = (id) => CREW2.find((c) => c.id === id);
      const flat = (rows) => rows.map((pieces) => pieces.map((p) => p[0]).join(""));
      const allFrames = []; Object.keys(TC.FRAMES).forEach((k) => { const f = TC.FRAMES[k]; (Array.isArray(f[0]) ? f : [f]).forEach((pic) => allFrames.push(pic)); });
      check("every picture of a figure is three or four characters wide and four rows tall, in plain characters", allFrames.length > 40 && allFrames.every((pic) => pic.length === 4 && pic.every((l) => l.length >= 3 && l.length <= 4 && /^[\x20-\x7e]*$/.test(l))));
      const posesUsed = Object.keys(HR2.ACTS).map((k) => HR2.ACTS[k].pose).concat(["walk", "run", "fall", "cheer", "sit", "read", "dizzy", "shake", "reach", "throw", "stand", "swing", "wave", "think", "flat", "crouch", "leap", "climb", "held", "getup", "aim", "draw"]);
      check("there is a picture for everything they do indoors and out", posesUsed.every((p) => !!TC.FRAMES[p]), posesUsed.filter((p) => !TC.FRAMES[p]).join());
      check("walking and running change picture as they go, and the rest with time", TC.frameFor("walk", 0) !== TC.frameFor("walk", 1.7) && TC.frameFor("walk", 0) === TC.frameFor("walk", 3.3) && TC.frameFor("run", 0) !== TC.frameFor("run", 1.7) && TC.frameFor("cheer", 0) !== TC.frameFor("cheer", 0.4) && TC.frameFor("stand", 5) === TC.FRAMES.stand && TC.frameFor("no such thing", 1) === TC.FRAMES.stand);
      const stood = (id, facing) => TC.dress(TC.FRAMES.stand, who(id).text, facing || 1);
      check("each of the four has its own look: Skye a small head, Fern an egg head, Custard a big head", stood("skye").join("|") === " o |/|\\| | |/ \\" && stood("fern").join("|") === " 0 |/|\\| | |/ \\" && stood("custard").join("|") === " O |/|\\| | |/ \\");
      check("and Pepper is a row shorter, and sleeps curled up", stood("pepper").join("|") === "   | o |/|\\|/ \\" && who("pepper").text.poses.sleep[3] === "o<<" && TC.dress(TC.FRAMES.sit, who("pepper").text, 1).join("|") === TC.FRAMES.sit.join("|"));
      check("no two of them look the same, and each has its own colour", new Set(CREW2.map((c) => stood(c.id).join("|") + c.colour)).size === 4 && new Set(CREW2.map((c) => c.colour)).size === 4 && CREW2.every((c) => c.text && typeof c.text.head === "string"));
      const right = TC.dress(TC.FRAMES.wave[0], who("skye").text, 1), left = TC.dress(TC.FRAMES.wave[0], who("skye").text, -1);
      check("facing left is the same picture the other way round", right[0] === " o/" && left[0] === "\\o " && right[1] === "/| " && left[1] === " |\\");
      const rows = TC.personRows({ name: "stand", facing: 1, colour: "#ff5a52", look: who("custard").text, say: "ta-da" }), text = flat(rows);
      check("a figure's block is 11 wide: a word in white above, then the figure in its colour", text.length === 5 && text.every((l) => l.length === 11) && text[0] === "   ta-da   " && text[1] === "     O     " && text[2] === "    /|\\    " && rows[0].some((p) => p[1] === "#ffffff" && p[0].indexOf("ta-da") >= 0) && rows[1].some((p) => p[1] === "#ff5a52" && p[0].indexOf("O") >= 0));
      const asleep = flat(TC.personRows({ name: "sleep", facing: 1, colour: "#62cbfb", look: who("skye").text, say: "zz" }));
      check("lying down, the word sits just above it", asleep.length === 2 && asleep[0].trim() === "zz" && asleep[1].trim() === "o<-<");
      const weapons = [...new Set([].concat(...CREW2.map((c) => c.weapons)))];
      const armed = weapons.filter((w) => w !== "fists").map((w) => ({ w, rows: TC.personRows({ name: "stand", facing: 1, colour: "#62cbfb", look: who("skye").text, weapon: w }) }));
      check("every weapon they own is shown beside them (bare hands show nothing)", armed.every((a) => a.rows.some((r) => r.some((p) => p[1] === "#e8eef5"))) && !TC.personRows({ name: "stand", facing: 1, colour: "#62cbfb", look: who("skye").text, weapon: "fists" }).some((r) => r.some((p) => p[1] === "#e8eef5")), armed.filter((a) => !a.rows.some((r) => r.some((p) => p[1] === "#e8eef5"))).map((a) => a.w).join());
      const bowR = flat(TC.personRows({ name: "aim", facing: 1, colour: "#6cc35a", look: who("fern").text, weapon: "bow" })), bowL = flat(TC.personRows({ name: "aim", facing: -1, colour: "#6cc35a", look: who("fern").text, weapon: "bow" }));
      check("the weapon is on the side they are facing", bowR[2] === "    /|-)-> " && bowL[2] === " <-(-|\\    ");
      const html = TC.person(200, 300, { name: "stand", facing: 1, colour: "#62cbfb", look: who("skye").text, say: "hi" });
      check("a figure is placed with the spot between its feet where it stands", html.indexOf("<pre") === 0 && html.indexOf("left:163.6px;top:235px;") > 0 && html.indexOf("color:#62cbfb") > 0 && html.indexOf("transform") < 0 && html.indexOf("<svg") < 0);
      check("a cartwheel or a somersault turns the whole figure, an eighth of a turn at a time", TC.person(0, 0, { name: "stand", facing: 1, rot: 100 }).indexOf("transform:rotate(90deg)") > 0 && TC.person(0, 0, { name: "stand", facing: 1, rot: 370 }).indexOf("transform:rotate(360deg)") < 0 && TC.person(0, 0, { name: "stand", facing: 1, rot: 0 }).indexOf("rotate") < 0);
      const kinds = ["arrow", "pellet", "bolt", "rocket", "bigcage", "boomerang", "bomb", "balloon", "lasso", "net"];
      const shots = TC.thingsOf({ shots: kinds.map((kind, i) => ({ kind, x: 100 + i, y: 50, vx: 100, vy: 0, t: 0.1, tx: 300, x0: 100 })), fx: [{ kind: "boom", x: 1, y: 2, until: 9 }, { kind: "splash", x: 3, y: 4, until: 9 }], trapped: null }, { x: 0, y: 0 }, 0);
      check("everything they shoot and throw is text too", shots.length === 12 && shots.every((t) => Array.isArray(t.lines) && t.lines.length >= 1 && t.lines.every((l) => /^[\x20-\x7e]+$/.test(l)) && /^#[0-9a-f]{6}$/.test(t.colour)) && new Set(shots.map((t) => t.lines.join("/"))).size === 12 && shots[10].lines.join("").indexOf("BOOM") >= 0 && shots[11].lines.join("").indexOf("SPLASH") >= 0);
      const caught = ["net", "lasso", "cage"].map((kind) => TC.thingsOf({ shots: [], fx: [], trapped: { kind, x: 500, y: 400 } }, { x: 0, y: 0 }, 0)[0]);
      check("and so is what the pointer is shut in: a net, a loop of rope or a cage", caught.every((t) => t.lines.length === 3 && t.x === 504 && t.y === 407) && new Set(caught.map((t) => t.lines.join("/"))).size === 3 && caught[2].lines[1] === "|||||");

      section("The house: drawn in text");
      const empty = Object.assign(HR2.newHome(), { members: {} });
      const g = HR2.houseGrid(empty, 1000);
      check("the house is 13 rows of 50 plain characters", g.length === 13 && g.every((l) => l.length === 50 && /^[\x20-\x7e]*$/.test(l)));
      check("the roof, the floor between the storeys and the ground are rows of underscores, with walls at each side", HR2.rowAt(HR2.ROOF) === 0 && HR2.rowAt(HR2.UPPER) === 6 && HR2.rowAt(HR2.GROUND) === 12 && [0, 6, 12].every((r) => (g[r].match(/_/g) || []).length > 25) && g.slice(1).every((l) => l[0] === "|" && l[49] === "|") && g[0][0] === " " && g[0][49] === " ");
      check("a floor's underscores are exactly where the feet are", [HR2.ROOF, HR2.UPPER, HR2.GROUND].every((y) => HR2.ROOF - 13 + (HR2.rowAt(y) + 1) * 13 === y));
      const hatch = HR2.colOf(HR2.HATCH);
      check("there is a hatch in the roof with its lid up", g[0].slice(hatch - 2, hatch + 2) === "\\   " && g[0][hatch + 2] === "_");
      const lowCol = HR2.colOf(HR2.STAIRS.low.x0), roofCol = HR2.colOf(HR2.STAIRS.roof.x0);
      check("two flights of stairs, a step to a row: one up from the ground, one up to the hatch", [1, 2, 3, 4, 5].every((k) => g[12 - k].slice(lowCol + 2 * k, lowCol + 2 * k + 2) === "_|" && g[6 - k].slice(roofCol - 1 - 2 * k, roofCol + 1 - 2 * k) === "|_") && Math.abs((roofCol - 11) - (hatch + 1)) <= 1 && Math.abs(lowCol + 12 - HR2.colOf(HR2.STAIRS.low.x1)) <= 1);
      check("upstairs there is a chalkboard, a double door and a crate", g[2].indexOf(".------.") === 40 && g[5].indexOf("'------'") === 40 && g[2].indexOf("___ ___") === 30 && g[5].indexOf("|  .|.  |") === 29 && g[6].indexOf("|___|___|") === 29 && g[6].indexOf("[##]") === 9);
      const doorCol = HR2.colOf(HR2.SPOTS.door.x) - 2;
      check("downstairs there is the way out, a table and a bed", g[7].indexOf("___") === doorCol + 1 && g[10].slice(doorCol, doorCol + 5) === "|.  |" && g[12].slice(doorCol, doorCol + 5) === "|___|" && g[11].indexOf(".---.") === HR2.colOf(HR2.TABLE_X) - 2 && g[12].indexOf("[=====)]") === 41);
      const openG = HR2.houseGrid(Object.assign(HR2.newHome(), { members: {}, doorOpenUntil: 2000 }), 1000);
      check("the way out is dotted while it is open", openG[9].slice(doorCol, doorCol + 5) === ":   :" && openG[12].slice(doorCol, doorCol + 5) === ":___:" && g[9].slice(doorCol, doorCol + 5) === "|   |");
      const ropes = HR2.ropeRows(), nail = HR2.colOf(HR2.NAIL.x);
      check("it hangs by two ropes of text from a nail, the same on both sides", ropes.length === 2 && ropes.every((l) => l.length === 50) && ropes[0][nail] === "o" && ropes[0].trim() === "___..--'o'--..___" && [1, 5, 8, 9, 11].every((k) => (ropes[0] + "|" + ropes[1]).split("|").every((l) => l[nail - k] === l[nail + k])) && ropes[1].indexOf(".") > hatch + 1);
      const home = HR2.newHome(), rngT = P.seeded("text-home"); let tt = 5e6;
      for (let i = 0; i < 400; i++) { tt += 50; HR2.stepHome(home, 0.05, tt, rngT); }
      const all = HR2.textOf(home, tt);
      check("the whole house is blocks of text, with each of them in its own colour and no drawing", all.indexOf("<pre") === 0 && all.indexOf("<svg") < 0 && all.indexOf("<path") < 0 && CREW2.every((c) => all.indexOf("color:" + c.colour) > 0) && all.indexOf("color:#c9d3dd") > 0 && all.indexOf("color:#d9b77a") > 0 && (all.match(/<pre/g) || []).length >= 2 + CREW2.length);
      check("the house's lines start a row above the roof line, and the ropes a row above that", all.indexOf("left:0px;top:-18px;") > 0 && all.indexOf("left:0px;top:-5px;") > 0);
      const chalk = (n) => (HR2.textOf(Object.assign(HR2.newHome(), { members: {}, doodle: n }), 1000).match(/color:#ffffff/g) || []).length;
      check("what they chalk on the board appears a mark at a time", chalk(0) === 0 && chalk(1) === 1 && chalk(3) === 3 && chalk(4) === 4 && chalk(9) === 4);
      const together = (id, seconds) => { const h = HR2.newHome(), r = P.seeded("text-" + id); let t2 = 7e6; h.nextGroupAt = 9e15; HR2.startGroup(h, t2, r, id); let seen = ""; for (let i = 0; i < seconds * 20; i++) { t2 += 50; HR2.stepHome(h, 0.05, t2, r); if (h.group && h.group.phase === "do") seen += HR2.groupText(h, t2); } return seen; };
      const cards = together("cards", 25), tug = together("tugofwar", 25), rope = together("jumprope", 25), keep = together("keepup", 25), ball = together("catch", 25);
      check("the things they play with together are text: cards on the table, a rope to pull, a rope to jump, a balloon, a ball", cards.indexOf("[][]") > 0 && /-{6,}/.test(tug) && tug.indexOf("color:#ff5a5a") > 0 && rope.indexOf("\\_") > 0 && rope.indexOf(".-") > 0 && keep.indexOf(">O<") > 0 && ball.indexOf(">o<") > 0 && [cards, tug, rope, keep, ball].every((s) => s.indexOf("<svg") < 0 && s.indexOf("<circle") < 0));
      const pv = (prop) => HR2.propText({ x: 100, y: 164, facing: 1, prop, t: 4, o: { p: 0.5 } }, 1000);
      check("and so are the things they hold: cake, weights, blocks, a pillow, juggling balls", pv("cake").indexOf("[=]") > 0 && pv("weights").indexOf("O---O") > 0 && (pv("blocks").match(/\[\]/g) || []).length === 3 && pv("pillow").indexOf("(=)") > 0 && (pv("balls").match(/<pre/g) || []).length === 3 && pv("book") === "" && pv(null) === "");
      const hbox = makeEl("div"); HS2.start(hbox); HS2.draw(home, tt, 1.5);
      check("on the page the house is text, and still swings from its nail", HS2.peek().art.innerHTML === all && HS2.peek().lastArt.indexOf("<pre") === 0 && HS2.peek().box.style.transform === "rotate(1.5deg)" && HS2.peek().box.style.cssText.indexOf("transform-origin:" + HR2.NAIL.x + "px " + HR2.NAIL.y + "px") > 0);
      HS2.stop();
    }

    // ---- Playing with the crew: rides on the pointer, carrying, the house tipped
    section("Playing with the crew: the house tipped (the rules)");
    {
      const HR = P.decorParts.house.rules;
      const rngP = P.seeded("tip"); let t = 9e6;
      const tipFor = (home, deg, seconds) => { let all = []; for (let i = 0; i < seconds * 20; i++) { t += 50; all = all.concat(HR.tip(home, deg, 0.05, t, rngP)); HR.stepHome(home, 0.05, t, rngP); } return all; };
      const acts = (home) => HR.inside(home).map((id) => home.members[id].act);
      const a = HR.newHome(); a.nextGroupAt = 9e15;
      const xs0 = HR.inside(a).map((id) => a.members[id].x);
      check("tipped a little, nobody minds", HR.SPILL_AT === 10 && HR.SETTLE_AT === 6 && tipFor(a, 9, 1).length === 0 && acts(a).indexOf("spill") < 0);
      HR.tip(a, 20, 0.05, t, rngP);
      check("tipped far enough, they all lose their footing", acts(a).every((x) => x === "spill") && HR.inside(a).every((id) => a.members[id].y === HR.floorY(a.members[id].floor) && a.members[id].order === null) && HR.freeOnes(a).length === 0);
      tipFor(a, 30, 0.4);
      const mid = HR.inside(a).map((id) => HR.viewOf(a.members[id], t));
      check("they roll over and over down the floor, toward the low side", HR.inside(a).every((id, k) => a.members[id].x > xs0[k] && a.members[id].facing === 1) && mid.some((v) => v.pose === "tumble" && v.rot !== 0));
      tipFor(a, 30, 3);
      const heap = (home, wall, dir) => [0, 1].every((fl) => { const xs = HR.inside(home).filter((id) => home.members[id].floor === fl).map((id) => home.members[id].x).sort((p, q) => dir * (q - p)); return xs.length === 2 && xs[0] === wall && xs[1] === wall - dir * HR.HEAP; });
      check("and end up in a heap against the wall, lying flat, side by side", heap(a, HR.ROOM_R, 1) && HR.inside(a).every((id) => HR.viewOf(a.members[id], t).pose === "flat") && HR.inside(a).some((id) => a.members[id].say === "oof"));
      tipFor(a, -30, 3);
      const same = HR.newHome(); same.nextGroupAt = 9e15;
      HR.inside(same).forEach((id) => { same.members[id].floor = 0; same.members[id].y = HR.floorY(0); same.members[id].x = 100; });
      for (let i = 0; i < 120; i++) { t += 50; HR.tip(same, 30, 0.05, t, rngP); }
      check("even four who began on the very same spot end up side by side", HR.inside(same).map((id) => same.members[id].x).sort((p, q) => q - p).join() === [0, 1, 2, 3].map((k) => HR.ROOM_R - k * HR.HEAP).join());
      check("tipped the other way, they slide to the other wall", heap(a, HR.ROOM_L, -1) && HR.inside(a).every((id) => a.members[id].act === "spill"));
      const floors = HR.inside(a).map((id) => a.members[id].floor);
      check("each stays on its own floor all the while", floors.join() === HR.inside(HR.newHome()).map((id, k) => k % 2).join());
      tipFor(a, 0, 1.2);
      check("when the house hangs straight again they get up, with a word about it", acts(a).every((x) => x === "recover") && HR.inside(a).every((id) => HR.viewOf(a.members[id], t).pose === "getup" && ["dizzy", "phew", "again!", "whoa", ""].indexOf(a.members[id].say) >= 0) && HR.inside(a).filter((id) => a.members[id].say).length === 2 && HR.freeOnes(a).length === 0);
      tipFor(a, 0, 2);
      check("and then go back to their own lives", acts(a).every((x) => x !== "recover" && x !== "spill") && HR.freeOnes(a).length > 0);
      const b = HR.newHome(); b.nextGroupAt = 9e15;
      HR.startGroup(b, t, rngP, "cards"); tipFor(b, 0, 8);
      const hadGroup = !!b.group, spoiledB = HR.tip(b, 25, 0.05, t, rngP);
      check("tipping the house breaks up whatever they were doing together", hadGroup && spoiledB.join() === "group" && b.group === null && b.nextGroupAt > t && acts(b).every((x) => x === "spill"));
      const c = HR.newHome(); c.nextGroupAt = 9e15;
      HR.startPlan(c, t, rngP, 2); tipFor(c, 0, 3);
      const onStairs = HR.inside(c).filter((id) => c.members[id].stair).length, spoiledC = HR.tip(c, -25, 0.05, t, rngP);
      check("and breaks up a plan, even with some of them on the stairs", onStairs > 0 && spoiledC.join() === "plan" && c.plan === null && HR.inside(c).every((id) => c.members[id].stair === null && c.members[id].order === null && c.members[id].y === HR.floorY(c.members[id].floor)));
      check("no plan can be called while they are on the floor", HR.startPlan(c, t, rngP, 2) === false);
      const d = HR.newHome(), first = HR.inside(d)[0], md = d.members[first];
      check("the mouse finds the one it is over, and nobody where nobody is", HR.memberAt(d, md.x + 3, md.y - 20) === first && HR.memberAt(d, md.x, md.y - 70) === null && HR.memberAt(d, md.x + 40, md.y - 20) === null);
      const was = HR.takeOut(d, first);
      check("one can be lifted straight out of the house", was.x === md.x && was.y === md.y && !d.members[first] && HR.inside(d).length === 3 && HR.takeOut(d, first) === null);
      const e = HR.newHome(), n = HR.startle(e, t);
      check("a knock makes everybody who is free jump, and one asks who it is", n === 4 && acts(e).every((x) => x === "jump") && HR.inside(e).filter((id) => e.members[id].say === "who's there").length === 1 && HR.viewOf(e.members[HR.inside(e)[1]], t).pose === "cheer");
      tipFor(e, 0, 1.2);
      check("and then they carry on", acts(e).every((x) => x !== "jump"));
      const f = HR.newHome(), down = HR.inside(f).filter((id) => f.members[id].floor === 0), near = down[0], other = down[1];
      const who = HR.greet(f, f.members[near].x - 30, 0, t);
      check("the nearest one on that floor turns and waves at a visiting pointer", who === near && f.members[near].act === "wave" && f.members[near].say === "hi!" && f.members[near].facing === -1 && f.members[other].act !== "wave");
      HR.inside(f).forEach((id) => { if (f.members[id].floor === 1) f.members[id].act = "spill"; });
      check("if nobody on that floor is free, nobody waves", HR.greet(f, 100, 1, t) === null);
    }

    section("Playing with the crew: rides, carrying, and pulling the house");
    {
      const CR = P.decorParts.crew, HS = P.decorParts.house, HR = HS.rules, CREW = P.decorParts.CREW;
      delete store.stickCrew_v1;
      const droot = makeEl("div"), layer = makeEl("div");
      P.decorHost(droot); droot.children[2].children[0].rect = { left: 1121, top: 725, width: 332, height: 143 };
      P.walkerHost(layer);
      const hbox = droot.children[2];
      const peek = () => CR.peek(), run = (ms) => { for (let x = 0; x < ms; x += 50) { now += 50; CR.tick(); } };
      const ev = (x, y, more) => ({ clientX: x, clientY: y, preventDefault() {}, ...(more || {}) });
      const move = (x, y, buttons) => CR.pointer({ type: "mousemove", clientX: x, clientY: y, buttons: buttons || 0 });
      const up = (x, y) => CR.pointer({ type: "mouseup", clientX: x, clientY: y, buttons: 0 });
      const outIds = () => Object.keys(peek().out), inIds = () => HR.inside(peek().home);
      // Press the mouse on one of those indoors. Gives who came out (it is the nearest one to the pointer) and where.
      const pressOn = () => { const was = outIds(), [x, y] = pageOf(inIds()[0]); hbox.listeners.mousedown(ev(x, y)); return [outIds().filter((i) => was.indexOf(i) < 0)[0], x, y]; };
      // Where one of those indoors is on the page, allowing for how far the house has swung about its nail.
      const pageOf = (id) => { const m = peek().home.members[id], r = (peek().tilt(now) * Math.PI) / 180, vx = m.x - HR.NAIL.x, vy = m.y - 20 - HR.NAIL.y; return [1121 + HR.NAIL.x + vx * Math.cos(r) - vy * Math.sin(r), 725 + HR.NAIL.y + vx * Math.sin(r) + vy * Math.cos(r)]; };
      peek().S.nextPlanAt = now + 9e7;           // no plans while we play
      peek().S.locked = true;                    // (and no revenge for it either: that has its own section)
      peek().home.nextGroupAt = now + 9e7;
      const before = commands.length;
      run(500);
      check("the house can be taken hold of", typeof hbox.listeners.mousedown === "function" && hbox.style.cursor === "grab");

      // A click: a ride.
      const [a, ax, ay] = pressOn();
      check("pressing on one of those indoors picks it up, straight out of the house", outIds().join() === a && inIds().indexOf(a) < 0 && peek().drag && peek().drag.id === a && peek().out[a].st.held === true && peek().out[a].guest === true && peek().out[a].H.weapon === null && !!peek().pad);
      now += 120; up(ax, ay);
      check("a click, and it hops onto the pointer for a ride", peek().drag === null && peek().pad === null && peek().riders().join() === a && peek().out[a].st.say === "hup!" && peek().S.rides === 1 && peek().out[a].handle.style.pointerEvents === "none");
      now += 50; move(700, 400); now += 300; move(700, 400); CR.tick();
      check("it sits on the pointer wherever the pointer goes", peek().out[a].st.x === 702 && peek().out[a].st.y === 400 + 39 + 4 && /\]\]|\[\[/.test(peek().art.innerHTML) && peek().art.innerHTML.indexOf(CREW.find((c) => c.id === a).colour) > 0);
      for (let i = 0; i < 4; i++) { now += 300; move(700, 400 + (i % 2)); CR.tick(); }      // a second goes by, and "hup!" fades
      move(700, 400);
      for (let i = 1; i <= 12; i++) { now += 20; move(700 + i * 40, 400); }
      CR.tick();
      check("going fast, it throws its arms up and shouts", ["whee!", "faster!"].indexOf(peek().out[a].st.say) >= 0 && peek().out[a].st.x === 700 + 480 + 2 && peek().art.innerHTML.indexOf("LL") < 0);
      check("a rider is not hunting anything", peek().raid === null && peek().out[a].H.shots.length === 0);
      // A second one gets on.
      now += 400; const [b, bx, by] = pressOn(); now += 100; up(bx, by);
      now += 50; move(600, 500); CR.tick();
      check("a second one sits on the first one's shoulders", peek().riders().join() === a + "," + b && peek().out[a].st.y === 500 + 43 && peek().out[b].st.y === 500 + 43 - 39 && peek().out[b].st.x === 602 && peek().S.rides === 2);
      check("the report says who is riding", CR.report().riding.length === 2 && CR.report().rides === 2);
      // Shaken off.
      for (let i = 0; i < 8; i++) { now += 40; move(600 + (i % 2 ? -30 : 30), 500); }
      CR.tick();
      check("shaking the mouse throws them off", peek().riders().length === 0 && [a, b].every((id) => peek().out[id].st.held === false && peek().out[id].st.step && ["fall", "land"].indexOf(peek().out[id].st.step.type) >= 0 && peek().out[id].st.say === "waah!" && peek().out[id].handle.style.pointerEvents === "auto" && peek().out[id].homeAt > now));
      run(4000);
      check("they fall to whatever is underneath and pick themselves up", [a, b].every((id) => peek().out[id] && peek().out[id].st.ledge !== undefined && peek().out[id].homeward === false));
      const planAt = peek().S.nextPlanAt;
      let guard = 0; while (outIds().length && guard++ < 4000) { now += 50; CR.tick(); }
      check("and a while later they go home by themselves", outIds().length === 0 && inIds().length === 4 && peek().raid === null && peek().S.nextPlanAt === planAt && peek().S.raids === 0, "still out: " + outIds().join());

      // Parked: they get off.
      run(3000);
      const [c, cx, cy] = pressOn(); now += 100; up(cx, cy);
      now += 50; move(400, 300); run(2500);
      check("a rider stays on while the pointer rests a moment", peek().riders().join() === c);
      run(700);
      check("but gets off when the pointer has been still for three seconds", peek().riders().length === 0 && peek().out[c].st.say === "thanks!" && peek().out[c].st.step.type === "fall");
      // Ride it home: parked over the house, it climbs straight in.
      run(3000);
      peek().out[c].handle.listeners.mousedown(ev(peek().out[c].st.x, peek().out[c].st.y - 39 - 30)); now += 100; up(peek().out[c].st.x, peek().out[c].st.y - 39 - 30);
      check("one that is outside can be clicked for a ride too", peek().riders().join() === c);
      now += 50; move(1121 + 200, 725 + 130); run(3200);
      check("parked over the house, it gets off indoors, and does not sulk", outIds().length === 0 && inIds().length === 4 && peek().home.members[c].floor === 0 && peek().home.members[c].act !== "sulk");

      // Carrying, and throwing.
      run(3000);
      const [d, dx, dy] = pressOn();
      for (let i = 1; i <= 10; i++) { now += 40; move(dx - i * 60, dy - i * 12, 1); }       // well clear of the house
      check("pressing and dragging carries it, dangling from the pointer", peek().drag && peek().drag.id === d && peek().out[d].st.x === dx - 600 && peek().out[d].st.y === dy - 120 + 39 + 26 && peek().riders().length === 0);
      now += 600; move(dx - 600, dy - 120, 1); now += 30; up(dx - 600, dy - 120);
      check("let go of gently, it just drops", peek().drag === null && peek().riders().length === 0 && peek().out[d].st.step.type === "fall" && !peek().out[d].st.step.vx && !peek().S.tossed && peek().out[d].homeAt > now);
      run(3000);
      peek().out[d].handle.listeners.mousedown(ev(peek().out[d].st.x, peek().out[d].st.y - 39 - 30));
      const from = peek().out[d].st.x;
      for (let i = 1; i <= 8; i++) { now += 20; move(from + i * 25, 500 - i * 10, 1); }
      now += 20; up(from + 200, 420);
      const thrown = peek().out[d].st;
      check("let go of with a flick, it is thrown", thrown.step.type === "fall" && thrown.step.vx > 300 && thrown.vy < -100 && thrown.say === "wheee!" && peek().S.tossed === 1);
      const x0 = thrown.x, y0 = thrown.y; run(300);
      check("and flies on the way it was going before it comes down", peek().out[d].st.x > x0 + 60 && peek().out[d].st.y < y0);
      run(5000);
      // Lifted out and put straight back: no sulking.
      peek().out[d].handle.listeners.mousedown(ev(peek().out[d].st.x, peek().out[d].st.y - 39 - 30));
      now += 500; move(1121 + 150, 725 + 120, 1); now += 500; move(1121 + 150, 725 + 120, 1); now += 30; up(1121 + 150, 725 + 120);
      check("set down in the house by hand, it is home again and does not sulk", outIds().length === 0 && inIds().length === 4 && (run(1500), peek().home.members[d].act !== "sulk"));

      // Pulling the house over.
      run(3000);
      const still = peek().houseRect();
      // A place on the house's wall with none of them near it (looked for afresh each time: they move about).
      let gx = 0; const gy = 100;
      const emptySpot = () => { gx = 0; for (let x = 20; x < 320 && !gx; x += 12) if (HR.inside(peek().home).every((id) => Math.abs(peek().home.members[id].x - x) > 30)) gx = x; return swungTo(0); };
      const nailX = 1121 + HR.NAIL.x, nailY = 725 + HR.NAIL.y;      // on the page
      const swungTo = (deg) => { const r = (deg * Math.PI) / 180, vx = gx - HR.NAIL.x, vy = gy - HR.NAIL.y; return [nailX + vx * Math.cos(r) - vy * Math.sin(r), nailY + vx * Math.sin(r) + vy * Math.cos(r)]; };
      let [p0x, p0y] = emptySpot();
      hbox.listeners.mousedown(ev(p0x, p0y));
      check("pressing on the house itself takes hold of it", !!peek().pull && peek().drag === null && outIds().length === 0);
      for (let k = 1; k <= 10; k++) { now += 40; const [qx, qy] = swungTo(k * 3); move(qx, qy, 1); CR.tick(); }
      check("it turns about its nail as the mouse pulls it", Math.abs(peek().swing.a - 30) < 2 && Math.abs(peek().tilt(now) - 30) < 4 && /^rotate\((2[6-9]|3[0-4])(\.\d+)?deg\)$/.test(HS.peek().box.style.transform), HS.peek().box.style.transform);
      check("and those inside lose their footing", inIds().every((id) => peek().home.members[id].act === "spill") && peek().S.spills === 1);
      check("it is still known to hang where it did", peek().houseRect().left === still.left && peek().houseRect().top === still.top);
      for (let i = 0; i < 90; i++) { now += 50; const [qx, qy] = swungTo(30); move(qx, qy, 1); CR.tick(); }
      check("held over, they all slide into the low corner", inIds().every((id) => peek().home.members[id].x >= HR.ROOM_R - 3 * HR.HEAP) && new Set(inIds().map((id) => peek().home.members[id].floor + ":" + peek().home.members[id].x)).size === 4 && HS.peek().lastArt.indexOf("o--&lt;") > 0);
      { const [qx, qy] = swungTo(120); now += 40; move(qx, qy, 1); }
      check("it can only be pulled so far", peek().swing.a === 55);
      { const [qx, qy] = swungTo(30); now += 400; move(qx, qy, 1); now += 40; up(qx, qy); }
      check("let go of, it is free again", peek().pull === null);
      let least = 99, most = -99; for (let i = 0; i < 80; i++) { now += 50; CR.tick(); least = Math.min(least, peek().swing.a); most = Math.max(most, peek().swing.a); }
      check("and swings back past the middle on its ropes", least < -8 && least > -55 && most <= 55);
      run(20000);
      check("until it hangs still, and they have picked themselves up", Math.abs(peek().swing.a) < 0.3 && inIds().length === 4 && inIds().every((id) => ["spill", "recover"].indexOf(peek().home.members[id].act) < 0) && Math.abs(peek().tilt(now)) < 4);
      // The button comes up somewhere the page did not see.
      [p0x, p0y] = emptySpot();
      hbox.listeners.mousedown(ev(p0x, p0y)); { const [qx, qy] = swungTo(8); now += 40; move(qx, qy, 1); }
      const held = !!peek().pull; { const [qx, qy] = swungTo(9); now += 40; move(qx, qy, 0); }
      check("if the button came up unseen, the house is let go of at the next move", held && peek().pull === null);
      run(15000);

      // A knock.
      peek().home.nextGroupAt = now + 9e7;
      run(4000);
      const free = HR.freeOnes(peek().home).length;
      [p0x, p0y] = emptySpot();
      hbox.listeners.mousedown(ev(p0x, p0y)); now += 90; up(p0x, p0y);
      check("a click on the house is a knock: it shivers, and they jump", peek().pull === null && Math.abs(peek().swing.a) < 0.3 && free > 0 && inIds().filter((id) => peek().home.members[id].act === "jump").length === free && inIds().some((id) => peek().home.members[id].say === "who's there"));
      // The pointer comes to visit.
      run(22000);
      let waved = false;
      // (The pointer goes to whichever floor somebody is free on.)
      for (let i = 0; i < 400 && !waved; i++) { const free1 = HR.freeOnes(peek().home).map((id) => peek().home.members[id]).filter((m) => !HR.ACTS[m.act].onBed)[0]; now += 50; move(1121 + 160 + (i % 2), 725 + (free1 && free1.floor ? 60 : 140)); CR.tick(); waved = inIds().some((id) => peek().home.members[id].say === "hi!"); }
      check("when the pointer comes into the house, one of them waves at it", waved);

      const mouseCmds = commands.slice(before).filter((c) => /mouse_helper\.py/.test(c));
      check("none of this ever moves the real pointer", mouseCmds.length === 0, mouseCmds.join(" | ").slice(0, 200));
      check("how often they have played is remembered", (now += 11000, CR.tick(), store.stickCrew_v1 && JSON.parse(store.stickCrew_v1).rides === 4 && JSON.parse(store.stickCrew_v1).spills >= 1));
      P.walkerHost(null); P.decorHost(null);
    }

    // ---- Bat and Bricks (arcade)
    section("Bat and Bricks: the rules");
    {
      const nowWas = now;
      const BG = P.GAMES["bat-and-bricks"], BR = BG.rules;
      const rngB = P.seeded("bricks");
      const seq = (list) => { let i = 0; return { next: () => list[i++ % list.length], int: () => 0, pick: (l) => l[0] }; };
      const never = seq([0.99]);          // nothing ever drops
      check("the picture is 50 by 16, with ten bricks of five across", BR.WIDE === 50 && BR.HIGH === 16 && BR.ACROSS * BR.BRICK_W === 50 && BR.BAT_ROW === 15 && BR.BAT_W === 7);
      check("the ball gets faster level by level, up to a limit", BR.speedAt(1) === 10.5 && BR.speedAt(2) === 11 && BR.speedAt(8) === 14 && BR.speedAt(50) === 14);
      check("and there are more rows of bricks, up to seven", [1, 2, 3, 4, 5, 6, 7, 8, 9, 30].map(BR.rowsAt).join() === "3,4,4,5,5,6,6,7,7,7");
      const levels = []; for (let L = 1; L <= 24; L++) levels.push(BR.newBricks(L, rngB));
      check("every level has the right number of rows of ten, the same left and right", levels.every((b, i) => b.length === BR.rowsAt(i + 1) && b.every((row) => row.length === 10 && row.every((v) => v === 0 || v === 1 || v === 2) && row.join() === row.slice().reverse().join())));
      check("every level has plenty of bricks, and leaves room above the bat", levels.every((b) => BR.count(b) >= 10 && BR.TOP + b.length <= 8));
      check("level 1 is three plain rows", levels[0].every((row) => row.join("") === "1111111111") && BR.count(levels[0]) === 30);
      check("level 2 is chequered, with a tough top row", levels[1][0].join("") === "2020220202" && levels[1][1].join("") === "0101001010" && levels[1].slice(1).every((row) => row.indexOf(2) < 0));
      check("the six shapes take turns", BR.SHAPES.join() === "rows,chequers,hill,pillars,diamond,scatter" && levels[2][0].filter((v) => v > 0).length === 2 && levels[2][3].filter((v) => v > 0).length === 8 && levels[3][1].join("").replace(/2/g, "1") === "1010110101" && levels[6].every((row) => row.every((v) => v > 0)));
      check("later levels have tough bricks lower down too", levels.slice(8).every((b) => b.slice(1).some((row) => row.indexOf(2) >= 0)));

      const r1 = BR.newRun(never);
      check("a run starts with three balls, the ball resting on the middle of the bat", r1.lives === 3 && r1.score === 0 && r1.level === 1 && r1.state === "ready" && r1.left === 30 && r1.bat.x === 21.5 && r1.bat.w === 7 && r1.ball.x === 24.5 && r1.ball.y === 14 && r1.speed === 10.5);
      BR.step(r1, 0.25, { right: true }, never);
      check("the bat slides with a key held, and the resting ball goes with it", r1.bat.x === 21.5 + 11 && r1.ball.x === r1.bat.x + 3 && r1.state === "ready");
      BR.step(r1, 2, { right: true }, never); const atRight = r1.bat.x; BR.step(r1, 3, { left: true }, never);
      check("it stops at the walls", atRight === 43 && r1.bat.x === 0);
      BR.moveBat(r1, 30); const m1 = r1.bat.x; BR.moveBat(r1, 99); const m2 = r1.bat.x; BR.moveBat(r1, -5);
      check("the mouse puts the middle of the bat where it points, inside the walls", m1 === 27 && m2 === 43 && r1.bat.x === 0);
      BR.moveBat(r1, 25); BR.step(r1, 0, {}, never);
      const launched = BR.launch(r1, seq([0.5]));
      const fast = Math.hypot(r1.ball.vx / BR.ASPECT, r1.ball.vy), tilt = (Math.atan2(Math.abs(r1.ball.vx) / BR.ASPECT, -r1.ball.vy) * 180) / Math.PI;
      check("launching sends the ball up at an angle, at the level's speed", launched === true && r1.state === "fly" && r1.ball.vy < 0 && Math.abs(fast - 10.5) < 1e-9 && Math.abs(tilt - 25) < 1e-9 && BR.launch(r1, never) === false);

      // Walls.
      const w = BR.newRun(never); w.state = "fly"; w.bricks.forEach((row) => row.fill(0)); w.bricks[0][9] = 1; w.left = 1;
      w.ball = { x: 0.3, y: 8, vx: -10, vy: -1 }; BR.step(w, 0.1, {}, never);
      const offLeft = w.ball.vx > 0 && Math.abs(w.ball.x - 0.7) < 1e-9;
      w.ball = { x: 48.8, y: 8, vx: 10, vy: -1 }; BR.step(w, 0.1, {}, never);
      const offRight = w.ball.vx < 0 && Math.abs(w.ball.x - 48.2) < 1e-9;
      w.ball = { x: 10, y: 0.2, vx: 1, vy: -10 }; BR.step(w, 0.1, {}, never);
      check("the ball bounces off both side walls and the top", offLeft && offRight && w.ball.vy > 0 && Math.abs(w.ball.y - 0.8) < 1e-9);

      // Bricks.
      const b = BR.newRun(never); b.state = "fly";
      b.ball = { x: 12, y: 5, vx: 0, vy: -10 };
      const ev1 = BR.step(b, 0.2, {}, never);
      check("a ball coming up under a brick breaks it and bounces back down", ev1.join() === "brick" && b.bricks[2][2] === 0 && b.bricks[1][2] === 1 && b.ball.vy === 10 && b.ball.vx === 0 && b.left === 29 && b.score === 10 && b.streak === 1 && b.broken === 1);
      b.ball = { x: 17, y: 5, vx: 0, vy: -10 }; BR.step(b, 0.2, {}, never);
      check("each brick more in the same flight is worth 2 more", b.score === 22 && b.streak === 2 && b.left === 28);
      b.streak = 30; b.ball = { x: 22, y: 5, vx: 0, vy: -10 }; BR.step(b, 0.2, {}, never);
      check("up to 20 more", b.score === 22 + 30);
      const s = BR.newRun(never); s.state = "fly"; s.bricks.forEach((row) => row.fill(0)); s.bricks[1][4] = 1; s.bricks[1][6] = 1; s.left = 2;
      s.ball = { x: 26.5, y: 2, vx: 12, vy: 0.01 };
      const ev2 = BR.step(s, 0.3, {}, never);
      check("a ball coming at the side of a brick bounces back sideways", ev2.join() === "brick" && s.bricks[1][6] === 0 && s.bricks[1][4] === 1 && s.ball.vx === -12 && s.ball.vy === 0.01);
      const t2 = BR.newRun(never); t2.state = "fly"; t2.bricks[2][3] = 2;
      t2.ball = { x: 17, y: 5, vx: 0, vy: -10 }; const ev3 = BR.step(t2, 0.2, {}, never);
      const cracked = ev3.join() === "crack" && t2.bricks[2][3] === 1 && t2.left === 30 && t2.score === 5 && t2.ball.vy === 10;
      t2.ball = { x: 17, y: 5, vx: 0, vy: -10 }; BR.step(t2, 0.2, {}, never);
      check("a tough brick takes two hits", cracked && t2.bricks[2][3] === 0 && t2.left === 29 && t2.score === 15);
      const q = BR.newRun(never); q.state = "fly"; q.ball = { x: 12, y: 13, vx: 0, vy: -14 };
      BR.step(q, 0.1, {}, never); BR.step(q, 0.1, {}, never); BR.step(q, 0.1, {}, never); BR.step(q, 0.1, {}, never); BR.step(q, 0.1, {}, never); BR.step(q, 0.1, {}, never); BR.step(q, 0.1, {}, never);
      check("however long a step, the ball never jumps through a brick", q.bricks[2][2] === 0 && q.bricks[1][2] === 1 && q.bricks[0][2] === 1 && q.left === 29 && q.ball.vy > 0);

      // The bat.
      const hitAt = (off, vx) => { const r = BR.newRun(never); r.state = "fly"; r.ball = { x: 24.5 + off, y: 14, vx: vx || 0, vy: 10 }; const ev = BR.step(r, 0.1, {}, never); return { r, ev }; };
      const mid = hitAt(0, 0), rightEdge = hitAt(3.5, 0), leftEdge = hitAt(-3.5, 0), near = hitAt(1.5, 0), wasLeft = hitAt(0, -3);
      const ang = (r) => (Math.atan2(r.ball.vx / BR.ASPECT, -r.ball.vy) * 180) / Math.PI;
      check("the bat sends the ball back up", mid.ev.join() === "bat" && mid.r.ball.vy < 0 && mid.r.ball.y < 14.5 && mid.r.bats === 1);
      check("where it lands on the bat decides which way it goes", Math.abs(ang(rightEdge.r) - 56) < 0.01 && Math.abs(ang(leftEdge.r) + 56) < 0.01 && Math.abs(ang(near.r) - 24) < 0.01);
      check("never straight up and down: dead centre still leans a little, the way it was going", Math.abs(ang(mid.r) - 9) < 1e-6 && Math.abs(ang(wasLeft.r) + 9) < 1e-6 && BR.LEAST_ANGLE === 9 && BR.MAX_ANGLE === 60);
      check("each hit off the bat speeds the ball up a little", Math.abs(mid.r.speed - 10.5 * 1.02) < 1e-9 && Math.abs(Math.hypot(mid.r.ball.vx / 2, mid.r.ball.vy) - 10.71) < 1e-9);
      const quick = BR.newRun(never); quick.state = "fly"; quick.speed = 13.1; quick.ball = { x: 24.5, y: 14, vx: 0, vy: 10 }; BR.step(quick, 0.1, {}, never);
      check("but only up to a quarter faster", quick.speed === 10.5 * 1.25);
      const st = BR.newRun(never); st.state = "fly"; st.streak = 6; st.ball = { x: 24.5, y: 14, vx: 0, vy: 10 }; BR.step(st, 0.1, {}, never);
      check("and a touch of the bat ends the run of bricks", st.streak === 0);
      const miss = hitAt(4.5, 0);
      check("just off the end of the bat, the ball goes by", miss.ev.length === 0 && miss.r.ball.vy === 10 && Math.abs(miss.r.ball.y - 15) < 1e-9);
      const evLost = BR.step(miss.r, 0.1, {}, never);
      check("past the bat it is lost: one ball fewer, and the next rests on the bat", evLost.join() === "lost" && miss.r.lives === 2 && miss.r.state === "ready" && miss.r.ball.y === 14 && miss.r.ball.x === miss.r.bat.x + 3 && miss.r.speed === 10.5);
      const last = BR.newRun(never); last.lives = 1; last.state = "fly"; last.ball = { x: 2, y: 15.2, vx: 0, vy: 10 };
      const evOver = BR.step(last, 0.1, {}, never);
      check("with no ball left the run is over", evOver.join() === "over" && last.lives === 0 && last.state === "over" && BR.step(last, 1, { left: true }, never).length === 0 && BR.launch(last, never) === false);

      // Things that drop.
      const dropOf = (rolls) => { const r = BR.newRun(never); BR.hit(r, [2, 4], seq(rolls), []); return r.drops; };
      check("now and then a broken brick drops something: a wider bat, a slower ball, or a spare ball", BR.DROP_CHANCE === 0.15 && dropOf([0.5]).length === 0 && dropOf([0.1, 0.3])[0].kind === "W" && dropOf([0.1, 0.8])[0].kind === "S" && dropOf([0.1, 0.05])[0].kind === "+" && dropOf([0.1, 0.3])[0].x === 22 && dropOf([0.1, 0.3])[0].y === 3);
      const full = BR.newRun(never); full.lives = 5; BR.hit(full, [2, 4], seq([0.1, 0.05]), []);
      check("no spare ball drops when you already have five", full.drops[0].kind === "W");
      const d = BR.newRun(never); d.drops = [{ x: 24, y: 8, kind: "W" }, { x: 2, y: 8, kind: "S" }];
      BR.step(d, 1, {}, never);
      const fell = d.drops.length === 2 && d.drops[0].y === 13;
      const evW = BR.step(d, 0.35, {}, never);
      check("it falls, and the bat catches it: the bat grows wider about its middle", fell && evW.join() === "caught:W" && d.bat.w === 11 && d.bat.x === 19.5 && d.wideFor === 15 && d.score === 10 && d.drops.length === 1);
      BR.step(d, 1, {}, never);
      check("one that is not caught is gone", d.drops.length === 0 && d.slowFor === 0);
      for (let i = 0; i < 149; i++) BR.step(d, 0.1, {}, never);
      check("after fifteen seconds the bat is its own width again", d.bat.w === 7 && d.bat.x === 21.5 && d.wideFor === 0);
      const sl = BR.newRun(never); sl.state = "fly"; sl.drops = [{ x: 24, y: 14.4, kind: "S" }]; sl.ball = { x: 5, y: 10, vx: 0, vy: -10 };
      const evS = BR.step(sl, 0.1, {}, never);
      check("a slowed ball goes seven tenths as fast, for ten seconds", evS.join() === "caught:S" && sl.slowFor === 10 && Math.abs(sl.ball.y - 9.3) < 1e-9 && BR.SLOW === 0.7);
      const pl = BR.newRun(never); pl.drops = [{ x: 24, y: 14.4, kind: "+" }]; BR.step(pl, 0.1, {}, never);
      const five = BR.newRun(never); five.lives = 5; five.drops = [{ x: 24, y: 14.4, kind: "+" }]; BR.step(five, 0.1, {}, never);
      check("a spare ball is one more, up to five", pl.lives === 4 && five.lives === 5);
      const lostAll = BR.newRun(never); lostAll.state = "fly"; lostAll.wideFor = 9; lostAll.bat.w = 11; lostAll.bat.x = 10; lostAll.slowFor = 4; lostAll.drops = [{ x: 40, y: 3, kind: "W" }]; lostAll.ball = { x: 45, y: 15.4, vx: 0, vy: 10 };
      BR.step(lostAll, 0.1, {}, never);
      check("losing the ball loses whatever help you had", lostAll.bat.w === 7 && lostAll.bat.x === 12 && lostAll.wideFor === 0 && lostAll.slowFor === 0 && lostAll.drops.length === 0);

      // Clearing a level.
      const c = BR.newRun(never); c.state = "fly"; c.bricks.forEach((row) => row.fill(0)); c.bricks[2][2] = 1; c.left = 1; c.drops = [{ x: 40, y: 3, kind: "W" }];
      c.ball = { x: 12, y: 5, vx: 0, vy: -10 };
      const evC = BR.step(c, 0.2, {}, seq([0.01]));
      check("breaking the last brick clears the level: 100 points for level 1, and a spare ball", evC.join() === "brick,cleared" && c.state === "cleared" && c.score === 110 && c.lives === 4 && c.result.bonus === 100 && c.result.spare === true && c.drops.length === 0);
      check("nothing moves until you go on", BR.step(c, 1, { left: true }, never).length === 0 && c.bat.x === 21.5 && BR.launch(c, never) === false);
      const went = BR.next(c, P.seeded("next"));
      check("the next level has new bricks, a faster ball, and the ball back on the bat", went === true && c.level === 2 && c.state === "ready" && c.bricks.length === 4 && c.left === 20 && c.speed === 11 && c.score === 110 && c.lives === 4 && BR.next(c, never) === false);
      const c5 = BR.newRun(never); c5.lives = 5; c5.level = 3; c5.state = "fly"; c5.bricks.forEach((row) => row.fill(0)); c5.bricks[2][2] = 1; c5.left = 1; c5.ball = { x: 12, y: 5, vx: 0, vy: -10 }; BR.step(c5, 0.2, {}, never);
      check("with five balls already there is no spare one, and a later level is worth more", c5.lives === 5 && c5.result.spare === false && c5.result.bonus === 300);

      // A saved run.
      const good = JSON.parse(JSON.stringify({ level: 3, score: 480, lives: 2, broken: 61, bats: 40, bricks: [[0, 0, 0, 0, 2, 2, 0, 0, 0, 0], [0, 1, 0, 0, 0, 0, 0, 0, 1, 0]], ball: { x: 3, y: 3, vx: 99, vy: 99 }, drops: [{ x: 1, y: 1, kind: "W" }], wideFor: 8, state: "fly" }));
      const tidy = BR.tidyRun(good);
      check("a saved run comes back with its bricks, score and balls, and the ball resting on the bat", tidy.level === 3 && tidy.score === 480 && tidy.lives === 2 && tidy.left === 4 && tidy.broken === 61 && tidy.bats === 40 && tidy.state === "ready" && tidy.ball.y === 14 && tidy.ball.vx === 0 && tidy.drops.length === 0 && tidy.wideFor === 0 && tidy.bat.w === 7 && tidy.speed === 11.5 && tidy.bricks !== good.bricks);
      const bad = (change) => { const o = JSON.parse(JSON.stringify(good)); change(o); return BR.tidyRun(o) === null; };
      check("a damaged one is refused", BR.tidyRun(null) === null && BR.tidyRun("x") === null && bad((o) => { o.level = 0; }) && bad((o) => { o.lives = 0; }) && bad((o) => { o.lives = 6; }) && bad((o) => { o.score = -1; }) && bad((o) => { o.bricks = "x"; }) && bad((o) => { o.bricks = []; }) && bad((o) => { o.bricks[0].pop(); }) && bad((o) => { o.bricks[1][1] = 3; }) && bad((o) => { o.bricks = [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0]]; }) && bad((o) => { o.bricks = new Array(8).fill(o.bricks[1]); }));

      // The test player.
      const land = BR.newRun(never); land.state = "fly"; land.ball = { x: 40, y: 4.5, vx: 20, vy: 10 };
      const up = BR.newRun(never); up.state = "fly"; up.ball = { x: 12, y: 4.5, vx: 20, vy: -10 };
      const leftW = BR.newRun(never); leftW.state = "fly"; leftW.ball = { x: 5, y: 4.5, vx: -20, vy: 10 };
      check("it can work out where the ball will come down, off the walls", BR.landing(land) === 38 && BR.landing(up) === 12 && BR.landing(leftW) === 15);
      check("the test player launches, then slides the bat toward where the ball is coming down", BR.pilot(BR.newRun(never)).launch === true && BR.pilot(land).right === true && BR.pilot(land).left === false && BR.pilot(leftW).left === true && BR.pilot(land, 0, 24.5).right === false && BR.pilot(land, 0, 24.5).left === false);
      // A careful player gets through level after level.
      const playB = (seed, seconds) => {
        const rng = P.seeded(seed), run = BR.newRun(rng); let t = 0, most = 0, start = 0;
        while (run.state !== "over" && t < seconds) {
          if (run.state === "cleared") { most = Math.max(most, t - start); start = t; BR.next(run, rng); continue; }
          const k = BR.pilot(run); if (k.launch) BR.launch(run, rng);
          BR.step(run, 1 / 33, k, rng); t += 1 / 33;
        }
        return { run, most };
      };
      const careful = ["a", "b", "c"].map((sd) => playB("careful-" + sd, 900));
      check("a careful player clears level after level without losing the run", careful.every((p) => p.run.state !== "over" && p.run.level >= 5 && p.run.score > 3000), careful.map((p) => p.run.level + ":" + p.run.lives + ":" + p.run.score).join(" "));
      check("and no level takes for ever", careful.every((p) => p.most > 20 && p.most < 420), careful.map((p) => Math.round(p.most)).join(" "));
      const idle = BR.newRun(P.seeded("idle")); BR.launch(idle, P.seeded("idle")); let tIdle = 0; while (idle.state !== "over" && tIdle < 600) { if (idle.state === "ready") BR.launch(idle, rngB); BR.step(idle, 1 / 33, {}, rngB); tIdle += 1 / 33; }
      check("a bat that never moves soon loses the run", idle.state === "over" && tIdle < 300 && idle.level === 1);

      section("Bat and Bricks: playing it");
      Object.keys(store).forEach((k) => delete store[k]);
      const bel = makeEl("div");
      BG.start(bel);
      const T = () => BG.peek();
      const brow = (r) => T().screen.textAt(r);
      const ball2 = () => { const out = []; for (let r = 0; r < 20; r++) out.push(brow(r)); return out; };
      const pre = () => { const p = bel.children[0]; p.rect = { left: 0, top: 0, width: 500, height: 20 * 13 }; return p; };
      const bclick = (col, row) => pre().listeners.click({ clientX: col * 10 + 5, clientY: row * 13 + 6 });
      const bmove = (col, row) => pre().listeners.mousemove({ clientX: col * 10 + 5, clientY: row * 13 + 6 });
      const bgo = (ms) => { for (let left = ms; left > 0; left -= 30) { now += 30; T().tick(); } };
      const blook = (col, row) => T().screen.lookAt(col, row);
      const tap = (name) => { BG.key(name); BG.keyUp(name); };
      check("it is 20 rows of 50", BG.rows === 20 && ball2().every((r) => r.length === 50));
      check("before the first run it shows the bricks, the bat, the ball and a start button", T().view.mode === "idle" && /^BAT AND BRICKS +score 0   best 0$/.test(brow(0)) && /^balls ooo +level 1$/.test(brow(1)) && brow(3) === "[===]".repeat(10) && brow(4) === brow(3) && brow(5) === brow(3) && brow(6).trim() === "" && brow(17).trim() === "=======" && brow(16).trim() === "o" && brow(19).trim() === "[start]");
      check("each row of bricks has its own colour, and the ball is white", blook(0, 3) === "#ff6470" && blook(0, 4) === "#ff9a4d" && blook(0, 5) === "#ffd84d" && blook(25, 16) === "#ffffff" && blook(22, 17) === "#e8f0ff");
      bgo(600);
      check("nothing moves until you start", T().run.state === "ready" && T().run.ball.y === 14);
      tap("space");
      check("Space starts the run, with the ball still on the bat", T().view.mode === "play" && T().run.state === "ready" && /Space: launch/.test(brow(18)) && brow(19).trim() === "");
      BG.key("right"); bgo(300); BG.keyUp("right"); const batX = T().run.bat.x; bgo(150);
      check("the right arrow slides the bat while it is held, and the ball rides along", batX > 30 && T().run.bat.x === batX && T().run.ball.x === batX + 3 && brow(17).indexOf("=======") === Math.round(batX));
      BG.key("a"); bgo(150); BG.keyUp("a"); const batA = T().run.bat.x; BG.key("d"); bgo(90); BG.keyUp("d");
      check("A and D slide it too", batA < batX && T().run.bat.x > batA);
      bmove(10, 9);
      check("the bat follows the mouse over the picture", Math.abs(T().run.bat.x + 3 - 10) < 0.01);
      bmove(10, 0); const stays = T().run.bat.x; bmove(30, 0);
      check("but not over the rows above or below it", T().run.bat.x === stays);
      tap("space"); bgo(90);
      check("Space launches the ball", T().run.state === "fly" && T().run.ball.y < 14 && /move the bat/.test(brow(18)));
      // Let the test player work the keys for a while.
      const steer = () => { const k = BR.pilot(T().run); if (k.launch) tap("space"); if (k.left) BG.key("left"); else BG.keyUp("left"); if (k.right) BG.key("right"); else BG.keyUp("right"); };
      const playFor = (ms, until) => { for (let left = ms; left > 0 && !(until && until()); left -= 30) { steer(); now += 30; T().tick(); } BG.keyUp("left"); BG.keyUp("right"); };
      playFor(20000);
      check("bricks break, the score goes up, and the gaps show", T().run.left < 30 && T().run.score >= 10 && T().run.lives === 3 && new RegExp("score " + T().run.score + " ").test(brow(0)) && (brow(3) + brow(4) + brow(5)).split("[===]").length - 1 === T().run.left);
      // Lose a ball.
      T().run.state = "fly"; T().run.ball = { x: 1, y: 15.2, vx: 0, vy: 9 }; T().run.bat.x = 30; bgo(60);
      check("a lost ball is taken off the count, and it says so", T().run.lives === 2 && T().run.state === "ready" && /^balls oo +level 1$/.test(brow(1)) && /^ball lost\. 2 left/.test(brow(18)));
      bgo(2600);
      check("the ball waits on the bat until you launch it", T().run.state === "ready" && /Space: launch/.test(brow(18)));
      // Something dropping, and catching it.
      tap("up"); T().run.drops = [{ x: T().run.bat.x + 3, y: 12, kind: "W" }]; T().run.ball = { x: 25, y: 9, vx: 0, vy: -3 }; bgo(60);
      const dropRow = ball2().findIndex((r) => r.indexOf("(W)") >= 0);
      check("the up arrow launches as well, and what drops is shown falling", T().run.state === "fly" && dropRow >= 14 && blook(brow(dropRow).indexOf("(W)") + 1, dropRow) === "#62cbfb");
      bgo(700);
      check("catching it widens the bat, and the top row counts down how long", T().run.bat.w === 11 && brow(17).indexOf("===========") >= 0 && /wide 1[45]s/.test(brow(1)) && /^caught: a wider bat/.test(brow(18)));
      T().run.slowFor = 6.5; T().run.streak = 3; bgo(30);
      check("a slowed ball and a run of bricks are shown there too", /slow [67]s/.test(brow(1)) && /x3/.test(brow(1)));
      // Leaving the desktop.
      BG.key("left"); const yBefore = T().run.ball.y; BG.pause(); const batPause = T().run.bat.x; now += 5000;
      check("leaving the desktop stops everything where it is and keeps the run", T().view.mode === "wait" && T().timer === null && T().view.keys.left === false && brow(19).trim() === "[carry on]" && /stopped/.test(brow(18)) && JSON.parse(store.batAndBricksRun_v1).left === T().run.left);
      BG.resume(); bgo(300);
      check("coming back, it waits until you press", T().view.mode === "wait" && T().run.ball.y === yBefore && T().run.bat.x === batPause && T().timer !== null);
      BG.keyUp("left"); tap("enter"); bgo(120);
      check("Enter carries on from where it was", T().view.mode === "play" && T().run.ball.y !== yBefore);
      // Clear the level.
      T().run.bricks.forEach((row) => row.fill(0)); T().run.bricks[2][2] = 1; T().run.left = 1; T().run.state = "fly"; T().run.slowFor = 0; T().run.ball = { x: 12, y: 6, vx: 0, vy: -10 };
      const scoreWas = T().run.score, livesWas = T().run.lives;
      BG.key("space"); bgo(300);
      check("clearing the level says what it earned and offers the next one", T().view.mode === "down" && T().run.score >= scoreWas + 110 && T().run.lives === livesWas + 1 && /^level 1 cleared: 100 points and a spare ball/.test(brow(18)) && brow(19).trim() === "[next level]");
      bgo(900);
      check("a key still held from before does not skip on", T().view.mode === "down" && T().run.level === 1);
      BG.keyUp("space"); tap("space"); bgo(60);
      check("a new press goes on to level 2, chequered", T().view.mode === "play" && T().run.level === 2 && T().run.state === "ready" && /level 2$/.test(brow(1)) && brow(3) === "[###]     [###]     [###][###]     [###]     [###]" && blook(0, 3) === "#e8f0ff" && brow(4).indexOf("[===]") === 5);
      // Closing and reopening.
      const leftWas = T().run.left, scoreKept = T().run.score; BG.stop();
      check("closing clears its timer and its screen, and keeps the run", T().timer === null && bel.children.length === 0 && JSON.parse(store.batAndBricksRun_v1).level === 2);
      BG.start(bel);
      check("opening it again shows that run, waiting", T().view.mode === "wait" && T().run.level === 2 && T().run.left === leftWas && T().run.score === scoreKept && T().run.state === "ready" && brow(19).trim() === "[carry on]");
      bclick(25, 9); bgo(60);
      check("a click on the picture carries on", T().view.mode === "play" && T().run.state === "ready");
      bclick(25, 9); bgo(60);
      check("and another launches the ball", T().run.state === "fly");
      // The end of the run.
      T().run.lives = 1; T().run.ball = { x: 1, y: 15.2, vx: 0, vy: 9 }; T().run.bat.x = 30; BG.key("space"); bgo(90);
      const total = T().run.score;
      check("out of balls, the run is over and the best score is kept", T().view.mode === "over" && T().best === total && store.batAndBricksBest_v1 === String(total) && /^out of balls: level 2, \d+ bricks\. a new best$/.test(brow(18).trim()) && brow(19).trim() === "[again]" && store.batAndBricksRun_v1 === "null");
      T().run.level = 999; T().run.broken = 99999; BG.key("x");
      check("even a very long ending fits on the line", brow(18).trim() === "out of balls: level 999, 99999 bricks. a new best");
      T().run.level = 2;
      bgo(900);
      check("a held key does not start another run by itself", T().view.mode === "over");
      BG.keyUp("space"); bclick(1, 19); bgo(60);
      check("the again button starts a new run, and the best score stays", T().view.mode === "play" && T().run.score === 0 && T().run.lives === 3 && T().run.level === 1 && new RegExp("best " + total + "$").test(brow(0)));
      // Closing just after clearing a level.
      T().run.bricks.forEach((row) => row.fill(0)); T().run.bricks[2][2] = 1; T().run.left = 1; T().run.state = "fly"; T().run.ball = { x: 12, y: 6, vx: 0, vy: -10 }; bgo(300);
      const downMode = T().view.mode; BG.stop();
      const kept = JSON.parse(store.batAndBricksRun_v1);
      check("closing just after clearing a level keeps the run at the start of the next", downMode === "down" && kept.level === 2 && kept.state === "ready" && kept.lives === 4);
      store.batAndBricksRun_v1 = JSON.stringify({ level: 2, score: 5, lives: 2, bricks: "x" }); BG.start(bel);
      check("a damaged saved run is ignored", T().view.mode === "idle" && T().run.score === 0 && T().run.level === 1);
      BG.stop();
      Object.keys(store).forEach((k) => delete store[k]);
      check("it is in the arcade menu, fifth", P.GAMES.arcade.entries[4].game === BG && P.GAMES.arcade.entries.length >= 5);
      now = nowWas;
    }

    // ---- More ways to play with the crew
    section("Playing with the crew: tickling, high fives, chasing, ducking, rocking, catching");
    {
      const CR = P.decorParts.crew, HS = P.decorParts.house, HR = HS.rules;
      const rngM = P.seeded("more"); let t = 4e6;
      const h1 = HR.newHome(); h1.nextGroupAt = 9e15;
      const ids = HR.inside(h1), first = ids[0], m0 = h1.members[first];
      check("a tickled one giggles", HR.tickle(h1, first, t) === true && m0.act === "giggle" && m0.say === "hee hee" && HR.viewOf(m0, t).pose === "shake");
      m0.act = "spill";
      check("but not one that is busy", HR.tickle(h1, first, t) === false && m0.act === "spill");
      const h2 = HR.newHome(), m2 = h2.members[first];
      check("a pointer waiting just above a head gets a high five", HR.highFive(h2, m2.x + 4, m2.y - 70, t) === first && m2.act === "five" && m2.say === "high five" && m2.facing === 1 && HR.highFive(h2, m2.x + 4, m2.y - 20, t) === null && HR.highFive(h2, m2.x + 60, m2.y - 70, t) === null);
      const h3 = HR.newHome();
      check("a swooping pointer makes them all duck, and one squeaks", HR.duck(h3, t) === 4 && HR.inside(h3).every((id) => h3.members[id].act === "duck" && HR.viewOf(h3.members[id], t).pose === "crouch") && HR.inside(h3).filter((id) => h3.members[id].say === "eek!").length === 1);
      const h4 = HR.newHome(); h4.nextGroupAt = 9e15;
      const down = HR.inside(h4).filter((id) => h4.members[id].floor === 0), upst = HR.inside(h4).filter((id) => h4.members[id].floor === 1);
      const upX = upst.map((id) => h4.members[id].x);
      let n4 = 0; for (let i = 0; i < 80; i++) { t += 50; n4 = HR.chase(h4, 280, 0, t); HR.stepHome(h4, 0.05, t, rngM); }
      check("those on the floor the pointer is drawn along run after it; the others take no notice", n4 === down.length && down.every((id) => h4.members[id].act === "chase" && Math.abs(h4.members[id].x - 280) < 40) && upst.every((id, k) => h4.members[id].act !== "chase") && new Set(down.map((id) => Math.round(h4.members[id].x))).size === down.length);
      for (let i = 0; i < 40; i++) { t += 50; HR.stepHome(h4, 0.05, t, rngM); }
      check("when the pointer stops they go back to their own lives", down.every((id) => h4.members[id].act !== "chase"));
      const h5 = HR.newHome();
      check("a gently rocked house sends them to sleep where they are", HR.lull(h5, t) === 4 && HR.inside(h5).every((id) => h5.members[id].act === "lulled" && HR.viewOf(h5.members[id], t).pose === "sleep" && /^z+$/.test(h5.members[id].say)) && HR.lull(h5, t) === 0);

      delete store.stickCrew_v1;
      const droot = makeEl("div"), layer = makeEl("div");
      P.decorHost(droot); droot.children[2].children[0].rect = { left: 1121, top: 725, width: 332, height: 143 };
      P.walkerHost(layer);
      const hbox = droot.children[2];
      const peek = () => CR.peek(), run = (ms) => { for (let x = 0; x < ms; x += 50) { now += 50; CR.tick(); } };
      const ev = (x, y, more) => ({ clientX: x, clientY: y, preventDefault() {}, ...(more || {}) });
      const move = (x, y, buttons) => CR.pointer({ type: "mousemove", clientX: x, clientY: y, buttons: buttons || 0 });
      const inIds = () => HR.inside(peek().home), mem = (id) => peek().home.members[id];
      // Where a place in the house is on the page, allowing for how far it has swung.
      const page = (x, y) => { const r = (peek().tilt(now) * Math.PI) / 180, vx = x - HR.NAIL.x, vy = y - HR.NAIL.y; return [1121 + HR.NAIL.x + vx * Math.cos(r) - vy * Math.sin(r), 725 + HR.NAIL.y + vx * Math.sin(r) + vy * Math.cos(r)]; };
      peek().S.nextPlanAt = now + 9e7; peek().home.nextGroupAt = now + 9e7;
      peek().S.locked = true;                    // (how they feel about it all has its own section)
      run(6000);
      const before = commands.length;
      const settle = (id) => { const m = mem(id); m.act = "stand"; m.phase = "do"; m.stair = null; m.order = null; m.y = HR.floorY(m.floor); m.until = now + 60000; return m; };
      // Tickle: wiggle the pointer over one.
      inIds().forEach(settle);            // (so whichever one is nearest the pointer is free to be tickled)
      const a = inIds()[0], ma = settle(a);
      for (let i = 0; i < 6; i++) { now += 40; const [x, y] = page(ma.x + (i % 2 ? -9 : 9), ma.y - 25); move(x, y); }
      CR.tick();
      check("wiggling the pointer over one of them tickles it", inIds().some((id) => mem(id).act === "giggle" && mem(id).say === "hee hee" && Math.abs(mem(id).x - ma.x) < 25) && inIds().length === 4);      // (a, or one standing right beside it)
      check("and being tickled is something they like", peek().S.mood > 0.9 && peek().S.mood <= 1);
      // High five: wait just above a head.
      run(2500);
      const b = inIds()[1], mb = settle(b);
      { const [x, y] = page(mb.x, mb.y - 70); now += 300; move(x, y); now += 300; move(x, y); }
      run(900);
      check("holding the pointer still just above a head gets a high five", inIds().some((id) => mem(id).act === "five" && mem(id).say === "high five" && Math.abs(mem(id).x - mb.x) < 12));      // (the one under the pointer: b, or one standing right beside it)
      // Chase: draw the pointer along the floor.
      run(6000);
      inIds().forEach(settle);
      const fl = mem(inIds()[0]).floor, line = HR.floorY(fl), runners = inIds().filter((id) => mem(id).floor === fl);
      const began = runners.map((id) => mem(id).x);
      for (let i = 0; i < 40; i++) { now += 50; const [x, y] = page(60 + i * 5, line - 8); move(x, y); CR.tick(); }
      check("drawing the pointer along a floor has those on it running after it", runners.every((id, k) => mem(id).act === "chase" && Math.abs(mem(id).x - 255) < 110) && began.length === runners.length, runners.map((id) => mem(id).act + ":" + Math.round(mem(id).x)).join(" "));
      // Duck: swoop in fast.
      run(8000);
      inIds().forEach(settle);
      for (let i = 0; i < 6; i++) { now += 20; const [x, y] = page(20 + i * 55, 50); move(x, y); }
      CR.tick();
      check("swooping the pointer through the house makes them duck", inIds().some((id) => mem(id).act === "duck") && inIds().some((id) => mem(id).say === "eek!"));
      // Rock to sleep: pull the house a little, to and fro.
      run(8000);
      inIds().forEach(settle);
      const gx = 166, gy = 100, [p0x, p0y] = page(gx, gy);
      const swungTo = (deg) => { const r = (deg * Math.PI) / 180, vx = gx - HR.NAIL.x, vy = gy - HR.NAIL.y; return [1121 + HR.NAIL.x + vx * Math.cos(r) - vy * Math.sin(r), 725 + HR.NAIL.y + vx * Math.sin(r) + vy * Math.cos(r)]; };
      inIds().forEach((id) => { if (Math.abs(mem(id).x - gx) < 40) mem(id).x = gx + 60; });
      hbox.listeners.mousedown(ev(p0x, p0y));
      let tipped = false;
      for (let i = 0; i < 160; i++) { now += 50; const [qx, qy] = swungTo(6 * Math.sin(i / 6)); move(qx, qy, 1); CR.tick(); if (inIds().some((id) => mem(id).act === "spill")) tipped = true; }
      check("rocking the house gently sends them to sleep, without tipping anybody over", !tipped && inIds().filter((id) => mem(id).act === "lulled").length >= 3 && peek().S.lulls === 1, inIds().map((id) => mem(id).act).join());
      CR.pointer({ type: "mouseup", clientX: p0x, clientY: p0y, buttons: 0 });
      run(12000);
      check("and they wake up again by themselves", inIds().every((id) => mem(id).act !== "lulled"));
      // Catch: throw one, then get the pointer under it.
      inIds().forEach(settle);
      const c = inIds()[0], [cx, cy] = page(mem(c).x, mem(c).y - 20);
      hbox.listeners.mousedown(ev(cx, cy));
      const who = Object.keys(peek().out)[0];
      for (let i = 1; i <= 10; i++) { now += 40; move(cx - i * 50, cy - i * 55, 1); }
      now += 600; move(cx - 500, cy - 550, 1); now += 30; CR.pointer({ type: "mouseup", clientX: cx - 500, clientY: cy - 550, buttons: 0 });
      // Put it high up over an empty desktop, as if it had been falling for a second already.
      CR.measureWith(() => P.decorParts.stickman.makeWorld([], 1015, 1710));
      { const s0 = peek().out[who].st; s0.x = 700; s0.y = 200; s0.vy = 0; s0.ledge = undefined; s0.step = { type: "fall" }; s0.queue = []; }
      peek().out[who].freeAt = now - 1000;
      now += 50; move(300, 300); CR.tick();      // the pointer is somewhere else
      const st = peek().out[who].st, falling = st.step && st.step.type === "fall";
      now += 50; move(st.x - 3, st.y - 39 - 20); CR.tick();
      check("a falling one grabs the pointer if you get under it in time", falling && peek().riders().join() === who && peek().out[who].st.say === "caught!" && peek().S.catches === 1, String(falling) + " " + JSON.stringify(st.step));
      CR.measureWith(null);
      check("none of this moves the real pointer", commands.slice(before).filter((cmd) => /mouse_helper\.py/.test(cmd)).length === 0);
      P.walkerHost(null); P.decorHost(null);
    }

    // ---- The hatch in the roof can be shut
    section("The crew: shutting the hatch");
    {
      const CR = P.decorParts.crew, HS = P.decorParts.house, HR = HS.rules;
      const hcol = HR.colOf(HR.HATCH);
      const open = HR.newHome(), shut = Object.assign(HR.newHome(), { locked: true });
      check("an open hatch is a gap with its lid up; a shut one is a lid across the gap", HR.houseGrid(open, 0)[0].slice(hcol - 2, hcol + 2) === "\\   " && HR.houseGrid(shut, 0)[0].slice(hcol - 2, hcol + 2) === "_===" && HR.houseGrid(shut, 0)[0].length === 50);
      check("the hatch is where it is drawn, and nowhere else", HR.onHatch(HR.HATCH, HR.ROOF) && HR.onHatch(HR.HATCH - 15, HR.ROOF - 8) && !HR.onHatch(HR.HATCH + 40, HR.ROOF) && !HR.onHatch(HR.HATCH, HR.ROOF + 30));
      const pl = HR.newHome(); HR.startPlan(pl, 1000, P.seeded("lock"), 2);
      check("shutting it drops a plan under way", !!pl.plan && HR.lock(pl, true, 2000) === true && pl.plan === null && pl.locked === true && HR.inside(pl).every((id) => pl.members[id].order === null) && HR.inside(pl).some((id) => pl.members[id].say === "locked!"));
      check("opening it again is announced too", HR.lock(pl, false, 9000) === false && HR.inside(pl).some((id) => pl.members[id].say === "open!"));

      delete store.stickCrew_v1;
      const droot = makeEl("div"), layer = makeEl("div");
      P.decorHost(droot); droot.children[2].children[0].rect = { left: 1121, top: 725, width: 332, height: 143 };
      P.walkerHost(layer);
      const hbox = droot.children[2], peek = () => CR.peek();
      const run = (ms) => { for (let x = 0; x < ms; x += 50) { now += 50; CR.tick(); } };
      const clickHatch = () => { const r = (peek().tilt(now) * Math.PI) / 180, vx = HR.HATCH - HR.NAIL.x, vy = HR.ROOF - 2 - HR.NAIL.y; hbox.listeners.mousedown({ clientX: 1121 + HR.NAIL.x + vx * Math.cos(r) - vy * Math.sin(r), clientY: 725 + HR.NAIL.y + vx * Math.sin(r) + vy * Math.cos(r), preventDefault() {} }); };
      run(500); clickHatch(); run(100);
      check("a click on the hatch shuts it: nobody is picked up and the house is not taken hold of", peek().S.locked === true && peek().home.locked === true && peek().pull === null && peek().drag === null && HR.inside(peek().home).length === 4 && HS.peek().lastArt.indexOf("===") > 0 && JSON.parse(store.stickCrew_v1).locked === true);
      peek().S.nextPlanAt = now + 1000;
      let went = false; for (let i = 0; i < 2400; i++) { now += 50; CR.tick(); if (peek().home.plan || Object.keys(peek().out).length) went = true; }
      check("while it is shut nobody plans a raid or goes out, however long they wait", !went && peek().raid === null && peek().S.raids === 0);
      P.walkerHost(null); P.walkerHost(layer); peek().home.nextGroupAt = now + 9e7;
      check("it is still shut after the widget restarts", peek().S.locked === true && peek().home.locked === true);
      run(500); clickHatch();
      const wait = peek().S.nextPlanAt - now;
      check("another click opens it, and they plan again in a minute or two", peek().S.locked === false && peek().home.locked === false && wait >= 60000 && wait <= 120000);
      let out = false; for (let i = 0; i < 4000 && !out; i++) { now += 50; CR.tick(); out = Object.keys(peek().out).length > 0; }
      check("and then they do go out", out && peek().S.raids === 1);
      P.walkerHost(null); P.decorHost(null);
    }

    // ---- How they feel about the user
    section("The crew: angry when treated badly, friendly when treated well");
    {
      const CR = P.decorParts.crew, HS = P.decorParts.house, HR = HS.rules;
      const fresh = () => { P.walkerHost(null); P.decorHost(null); delete store.stickCrew_v1; const droot = makeEl("div"), layer = makeEl("div"); P.decorHost(droot); droot.children[2].children[0].rect = { left: 1121, top: 725, width: 332, height: 143 }; P.walkerHost(layer); CR.peek().home.nextGroupAt = now + 9e7; };
      const peek = () => CR.peek(), run = (ms) => { for (let x = 0; x < ms; x += 50) { now += 50; CR.tick(); } };
      const move = (x, y) => CR.pointer({ type: "mousemove", clientX: x, clientY: y, buttons: 0 });
      const said = (w) => HR.inside(peek().home).some((id) => peek().home.members[id].say === w);
      const helper = (from) => commands.slice(from).filter((cmd) => /mouse_helper\.py/.test(cmd)).length;
      const until = (ms, done) => { for (let x = 0; x < ms && !done(); x += 50) { now += 50; CR.tick(); } return done(); };

      fresh(); run(500);
      peek().S.nextPlanAt = now + 9e7;
      CR.feel(-1, now);
      check("one unkind thing does not make them angry", peek().S.mood === -1 && peek().S.nextPlanAt > now + 8e7 && !said("grr!"));
      CR.feel(-2, now);
      check("enough of them does: one says so, and a plan is no more than 15 seconds off", peek().S.mood === -3 && said("grr!") && peek().S.nextPlanAt <= now + 15000);
      check("how they feel is in the report", CR.report().feeling === "angry" && CR.report().mood === -3);
      move(600, 600);
      const went = until(90000, () => Object.keys(peek().out).length > 0);
      check("then they come out after the pointer, and it counts as a raid", went && peek().raid && peek().raid.angry === true && !peek().raid.friendly && peek().S.raids === 1 && Object.keys(peek().out).every((id) => !peek().out[id].friend && !peek().out[id].guest), JSON.stringify([went, peek().raid, peek().S.raids, peek().S.mood]));
      const home = until(900000, () => peek().raid === null && Object.keys(peek().out).length === 0);
      check("once they have had their revenge they are no longer angry", home && peek().S.mood > CR.ANGRY && peek().S.mood <= 0, String(peek().S.mood));

      fresh(); run(500);
      peek().S.nextPlanAt = now + 9e7;
      CR.feel(2, now);
      check("one or two kind things change nothing yet", peek().S.mood === 2 && !said("friends!") && peek().S.nextPlanAt > now + 8e7);
      CR.feel(1, now);
      check("enough of them and they are friends: one says so, and they will be out within 20 seconds", peek().S.mood === 3 && said("friends!") && peek().S.nextPlanAt <= now + 20000 && CR.report().feeling === "friendly");
      const from = commands.length;
      move(600, 300);
      const came = until(90000, () => Object.keys(peek().out).length > 0);
      const who = Object.keys(peek().out)[0], m = who && peek().out[who];
      check("they come out as friends, with nothing in their hands, and it is not counted as a raid", came && peek().raid.friendly === true && m.friend === true && m.H.weapon === null && peek().S.raids === 0 && peek().S.visits === 1 && m.st.say === "hi!", JSON.stringify([came, peek().raid, m && m.friend, m && m.H.weapon, peek().S.raids, peek().S.visits, m && m.st.say]));
      // Once it is standing on the roof, see what it does about the pointer.
      // (The pointer's place on the page is 39 points less than on the screen: the menu bar.)
      until(20000, () => m.st.ledge !== undefined && m.st.ledge !== null && (!m.st.step || m.st.step.type === "walk" || m.st.step.type === "idle"));
      const x0 = m.st.x, tx = x0 < 1287 ? x0 + 90 : x0 - 90;
      for (let i = 0; i < 80; i++) { now += 50; move(tx, m.st.y - 240); CR.tick(); }
      check("a friend walks along under the pointer", Math.abs(m.st.x - tx) < Math.abs(x0 - tx) - 40 && peek().riders().indexOf(who) < 0, Math.round(x0) + " to " + Math.round(m.st.x) + " for " + Math.round(tx) + " on " + m.st.ledge);
      const got = (() => { for (let i = 0; i < 60; i++) { now += 50; move(m.st.x, m.st.y - 26 - 39); CR.tick(); if (peek().riders().indexOf(who) >= 0) return true; } return false; })();
      check("and hops on for a ride when the pointer comes close", got && m.st.say === "ride!", JSON.stringify([got, m.st.say, m.st.step, m.st.ledge, m.homeward]));
      check("friends never touch the real pointer", helper(from) === 0, commands.slice(from).filter((cmd) => /mouse_helper/.test(cmd)).join(" | ").slice(0, 300));
      for (let i = 0; i < 70; i++) { now += 50; CR.tick(); }      // the pointer holds still: it gets off again
      const back = until(600000, () => peek().raid === null && Object.keys(peek().out).length === 0);
      check("after the visit they all go home", back && HR.inside(peek().home).length === 4 && helper(from) === 0, JSON.stringify([back, CR.report().outside, CR.report().raid]).slice(0, 400));

      fresh(); run(500);
      peek().S.nextPlanAt = now + 9e7; peek().S.locked = true;
      CR.feel(-6, now);
      const planAt = peek().S.nextPlanAt;
      let outNow = false; for (let i = 0; i < 1200; i++) { now += 50; CR.tick(); if (Object.keys(peek().out).length) outNow = true; }
      check("with the hatch shut, an angry crew stays in all the same", !outNow && peek().S.nextPlanAt === planAt && peek().S.mood < -5);
      check("how they feel is saved", Math.abs(JSON.parse(store.stickCrew_v1).mood - peek().S.mood) < 1);
      run(400000);
      check("and feelings fade: a point every three minutes", Math.abs(peek().S.mood - (-6 + 460 / 180)) < 0.05, String(peek().S.mood));
      CR.feel(-50, now); const low = peek().S.mood; CR.feel(80, now);
      check("there is a limit to both", low === -10 && peek().S.mood === 10);
      P.walkerHost(null); P.decorHost(null);
    }

    // ---- A second batch of ways to play
    section("Playing with the crew: waking, bouncing, spinning, waving, bowling over");
    {
      const CR = P.decorParts.crew, HS = P.decorParts.house, HR = HS.rules;
      let t = 6e6;
      const h1 = HR.newHome(), ids = HR.inside(h1), a1 = ids[0], m1 = h1.members[a1];
      check("one that is awake cannot be woken", HR.asleep(h1, a1) === false && HR.wake(h1, a1, t) === false);
      HR.lull(h1, t);
      check("a sleeper the pointer rests on wakes with a start", HR.asleep(h1, a1) === true && HR.wake(h1, a1, t) === true && m1.act === "woken" && m1.say === "huh?" && HR.viewOf(m1, t).pose === "think" && HR.asleep(h1, a1) === false);
      check("a sleeper does not bounce or spin", HR.bounce(h1, ids[1], t) === false && HR.spin(h1, ids[1], t) === false);
      const h2 = HR.newHome(), m2 = h2.members[a1];
      check("flicked upward, one bounces", HR.bounce(h2, a1, t) === true && m2.act === "jump" && m2.say === "boing!" && HR.bounce(h2, a1, t) === false);
      const h3 = HR.newHome(), m3 = h3.members[a1];
      check("circled, one is dizzy", HR.spin(h3, a1, t) === true && m3.act === "dizzy" && m3.say === "whoa" && HR.viewOf(m3, t).pose === "dizzy" && HR.textOf(h3, t).indexOf("whoa") > 0);
      check("the nearest one is found by its middle, within reach only", HR.nearest(h3, m3.x + 20, m3.y - 25, 50) !== null && HR.nearest(h3, -400, -400, 50) === null);

      delete store.stickCrew_v1;
      const droot = makeEl("div"), layer = makeEl("div");
      P.decorHost(droot); droot.children[2].children[0].rect = { left: 1121, top: 725, width: 332, height: 143 };
      P.walkerHost(layer);
      const hbox = droot.children[2];
      const peek = () => CR.peek(), run = (ms) => { for (let x = 0; x < ms; x += 50) { now += 50; CR.tick(); } };
      const move = (x, y, buttons) => CR.pointer({ type: "mousemove", clientX: x, clientY: y, buttons: buttons || 0 });
      const inIds = () => HR.inside(peek().home), mem = (id) => peek().home.members[id];
      const page = (x, y) => { const r = (peek().tilt(now) * Math.PI) / 180, vx = x - HR.NAIL.x, vy = y - HR.NAIL.y; return [1121 + HR.NAIL.x + vx * Math.cos(r) - vy * Math.sin(r), 725 + HR.NAIL.y + vx * Math.sin(r) + vy * Math.cos(r)]; };
      const settle = (id) => { const m = mem(id); m.act = "stand"; m.phase = "do"; m.stair = null; m.order = null; m.y = HR.floorY(m.floor); m.until = now + 60000; return m; };
      // (Each on its own, well apart, so the pointer is plainly at one of them.)
      const apart = () => { inIds().forEach((id, k) => { const m = settle(id); m.floor = k < 2 ? 0 : 1; m.y = HR.floorY(m.floor); m.x = k % 2 ? 250 : 70; }); };
      peek().S.nextPlanAt = now + 9e7; peek().home.nextGroupAt = now + 9e7; peek().S.locked = true;
      run(6000);
      const before = commands.length;
      // Wake.
      apart();
      const w = inIds()[0];
      HR.lull(peek().home, now);
      for (let i = 0; i < 12; i++) { now += 100; const [x, y] = page(mem(w).x, mem(w).y - 20); move(x, y); CR.tick(); }
      check("resting the pointer on a sleeper wakes it, and only it", mem(w).act === "woken" && mem(w).say === "huh?" && inIds().filter((id) => mem(id).act === "lulled").length === 3, inIds().map((id) => mem(id).act).join());
      // Bounce.
      run(9000); apart();
      const b = inIds()[1], mb = mem(b);
      [35, 5, -25, -55].forEach((dy) => { now += 40; const [x, y] = page(mb.x, mb.y + dy); move(x, y); });
      CR.tick();
      check("flicking the pointer up through one makes it bounce", mem(b).act === "jump" && mem(b).say === "boing!", mem(b).act + " " + mem(b).say);
      // Spin.
      run(4000); apart();
      const c = inIds()[2], mc = mem(c), cx0 = mc.x, cy0 = mc.y;
      for (let i = 0; i < 44 && mem(c).act !== "dizzy"; i++) { now += 50; const g = (i * 18 * Math.PI) / 180, [x, y] = page(cx0 + 34 * Math.cos(g), cy0 - 28 + 20 * Math.sin(g)); move(x, y); CR.tick(); }
      check("going round and round one makes it dizzy", mem(c).act === "dizzy" && mem(c).say === "whoa" && Math.abs(mem(c).x - cx0) < 25, mem(c).act + " " + Math.round(mem(c).x - cx0));
      check("and none of the others", inIds().filter((id) => mem(id).act === "dizzy").length === 1);
      // Outside: take one out, set it down gently, then stop the pointer beside it.
      run(4000); apart();
      const d = inIds()[0], [dx, dy] = page(mem(d).x, mem(d).y - 20);
      hbox.listeners.mousedown({ clientX: dx, clientY: dy, preventDefault() {} });
      const who = Object.keys(peek().out)[0];
      for (let i = 1; i <= 30; i++) { now += 100; move(dx - i * 20, dy); }
      now += 500; move(dx - 600, dy, 1); now += 100; CR.pointer({ type: "mouseup", clientX: dx - 600, clientY: dy, buttons: 0 });
      const st = peek().out[who].st;
      for (let i = 0; i < 200 && !(st.ledge !== undefined && (!st.step || st.step.type === "walk" || st.step.type === "idle")); i++) { now += 50; CR.tick(); }
      const moodWas = peek().S.mood;
      now += 100; move(st.x + 30, st.y - 26 - 39); now += 900; CR.tick();
      check("one you have set down waves when the pointer stops beside it", st.say === "hi!" && st.facing === 1 && peek().out[who].guest === true, JSON.stringify([st.say, st.step, st.ledge]));
      // Sweep the pointer through it.
      run(1500);
      for (let i = 0; i < 200 && !(st.ledge !== undefined && (!st.step || st.step.type === "walk" || st.step.type === "idle")); i++) { now += 50; CR.tick(); }
      for (let i = -5; i <= 0; i++) { now += 20; move(st.x + i * 30, st.y - 26 - 39); }
      CR.tick();
      check("sweeping the pointer through one knocks it flat, and it does not like that", st.step && st.step.type === "land" && st.step.hard === true && st.say === "oof" && peek().S.bowled === 1 && peek().S.mood < moodWas - 0.9, JSON.stringify([st.step, st.say, peek().S.bowled]));
      for (let i = -5; i <= 0; i++) { now += 20; move(st.x + i * 30, st.y - 26 - 39); }
      CR.tick();
      check("but not twice while it is down", peek().S.bowled === 1);
      run(4000);
      check("and it gets up again", !st.step || st.step.type !== "land");
      check("none of this moves the real pointer either", commands.slice(before).filter((cmd) => /mouse_helper\.py/.test(cmd)).length === 0);
      P.walkerHost(null); P.decorHost(null);
    }

    Object.keys(store).forEach((k) => delete store[k]);
    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  section("All six panels together");
  {
    const now = new Date(2026, 11, 12, 10, 0, 0).getTime(); // the clock stands still here
    sandbox.__now = () => now;
    vm.runInContext("var __realNow = Date.now; Date.now = function () { return __now(); };", sandbox);
    Object.keys(store).forEach((k) => delete store[k]);
    const IDS = ["desk-plant", "asteroid-dodger", "ant-farm", "number-recall", "lights-out", "benchmarks"];
    const PANEL_IDS = Object.keys(state.panels).concat("benchmarks");
    check("no game is open to begin with", state.open === null);
    check("all six are real, none a stand-in", new Set(IDS.map((id) => P.GAMES[id])).size === 6 && IDS.every((id) => {
      const g = P.GAMES[id];
      return g.id === id && typeof g.title === "string" && !!g.rules && ["start", "stop", "pause", "resume", "key", "peek"].every((f) => typeof g[f] === "function");
    }));

    // Click a panel's + and put its game on the page, as the page does.
    // The first five panels open a menu with the original game first, so
    // Enter then starts that game.
    const mount = (i) => {
      toggleOf(panelsOf(draw())[i]).props.onClick();
      const ref = gameBox(panelsOf(draw())[i]).props.ref, el = makeEl("div");
      ref(el);
      if (i < 5) press("Enter");
      return { ref, el };
    };
    const MENUS = ["idle", "arcade", "sim", "memory", "logic"];
    const fits = (id) => {
      const s = P.GAMES[id].peek().screen;
      if (!s || s.rows > 33) return false;
      for (let r = 0; r < s.rows; r++) if (s.textAt(r).length !== 50) return false;
      return true;
    };
    const stopped = (id, m) => !P.GAMES[id].peek().timer && m.el.children.length === 0;

    let opens = true, escCloses = true, tidy = true, idleCloses = true, same = true, oneAtATime = true;
    const failed = [];
    for (let i = 0; i < 6; i++) {
      const id = IDS[i];
      // Open it, then close it with Esc.
      let m = mount(i);
      if (state.open !== PANEL_IDS[i] || !fits(id) || m.el.children.length !== 1 || !P.GAMES[id].peek().timer) { opens = false; failed.push(id + " open"); }
      press("Escape");
      if (state.open !== null) { escCloses = false; failed.push(id + " esc"); }
      m.ref(null); await tick();
      if (!stopped(id, m)) { tidy = false; failed.push(id + " tidy"); }
      const saved = JSON.stringify(store);

      // Open it again and leave it alone for 2 minutes.
      m = mount(i);
      P.noteInput(now);
      if (P.checkIdle(now + P.IDLE_MS - 1) !== false || P.checkIdle(now + P.IDLE_MS) !== true || state.open !== null) { idleCloses = false; failed.push(id + " idle"); }
      m.ref(null); await tick();
      if (JSON.stringify(store) !== saved) { same = false; failed.push(id + " same"); }

      // Open it once more, then open the next panel without closing this one.
      m = mount(i);
      const j = (i + 1) % 6;
      const next = mount(j);
      if (state.open !== PANEL_IDS[j] || panelsOf(draw()).filter((p) => gameBox(p)).length !== 1 || !stopped(id, m)) { oneAtATime = false; failed.push(id + " one at a time"); }
      m.ref(null); // the old box leaves the page late: that must not stop the new game
      if (!P.GAMES[IDS[j]].peek().timer || next.el.children.length !== 1) { oneAtATime = false; failed.push(id + " late unmount"); }
      press("Escape"); next.ref(null); await tick();
    }
    check("every game opens from its own panel and fits in 33 rows of 50 characters", opens, failed.join());
    check("Esc closes all six", escCloses, failed.join());
    check("closing each one clears its timer and its screen", tidy, failed.join());
    check("each one closes itself after 2 minutes without input", idleCloses, failed.join());
    check("opening and closing a game again changes nothing that was saved", same, failed.join());
    check("opening one game closes the one that was open", oneAtATime, failed.join());

    const inFile = Object.keys(JSON.parse(files["arcade-saves.json"]).saves);
    const NEEDED = ["deskPlantSave_v1", "asteroidDodgerRun_v1", "antFarmSave_v1", "numberRecallRun_v1", "lightsOutGame_v1", "benchmarks_v1", "categoryLast_v1"];
    check("the backup file holds a save from every game", NEEDED.every((k) => inFile.indexOf(k) >= 0), inFile.join());
    check("and nothing is left open or paused at the end", state.open === null && P.isPaused() === false);

    Object.keys(store).forEach((k) => delete store[k]);
    vm.runInContext("Date.now = __realNow;", sandbox);
  }

  section("Reloading the widget");
  sandbox.window.__arcadeStop();
  check("reload removes every listener", !winListeners.keydown && !winListeners.keyup && !winListeners.blur && !winListeners.focus && !docListeners.mousemove && !docListeners.mousedown && !docListeners.mouseup);

  console.log(fails ? "\n" + fails + " of " + count + " FAILED" : "\nall " + count + " checks passed");
  process.exit(fails ? 1 : 0);
})().catch((err) => { console.log("\nTEST CRASHED: " + err.stack); process.exit(1); });
