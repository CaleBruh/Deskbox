// A stand-in for the browser, for checking one game by itself.
//
// test_arcade.js checks everything that was built up to Bat and Bricks, in
// one long file. Each game after that has its own small file in
// tests/games/, run by tests/game.js. Both use the same pretend browser;
// this file makes one for the small files.
const vm = require("vm");
const { loadFile } = require("./load.js");

exports.makeWorld = function () {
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

  // A clock the checks can move. Date.now() inside the game reads it.
  let now = 1800000000000;
  sandbox.__now = () => now;
  vm.runInContext("Date.now = function () { return __now(); };", sandbox);
  const clock = { get now() { return now; }, set now(v) { now = v; } };

  // load("arcade/games/some-game.js") gives what that file hands out.
  const load = (file) => loadFile(sandbox, fakeRun, file);

  // open(game) starts a game in a box and gives handy ways to use it. The
  // game's peek() must give back at least { screen, tick }.
  const open = (game) => {
    const root = makeEl("div");
    game.start(root);
    const peek = () => game.peek();
    const pre = () => { const p = root.children[0]; p.rect = { left: 0, top: 0, width: 500, height: game.rows * 13 }; return p; };
    const at = (col, row) => ({ clientX: col * 10 + 5, clientY: row * 13 + 6 });
    return {
      root, peek,
      row: (r) => peek().screen.textAt(r),
      rows: () => { const all = []; for (let r = 0; r < game.rows; r++) all.push(peek().screen.textAt(r)); return all; },
      look: (col, row) => peek().screen.lookAt(col, row),
      click: (col, row) => pre().listeners.click(at(col, row)),
      move: (col, row) => { const f = pre().listeners.mousemove; if (f) f(at(col, row)); },
      // Let time pass, one tick of the game every 30 ms.
      go: (ms) => { for (let left = ms; left > 0; left -= 30) { now += 30; peek().tick(); } },
      tap: (name) => { if (game.key) game.key(name); if (game.keyUp) game.keyUp(name); },
      // Find a word on the screen: gives { col, row } or null.
      find: (word) => { for (let r = 0; r < game.rows; r++) { const c = peek().screen.textAt(r).indexOf(word); if (c >= 0) return { col: c, row: r }; } return null; },
    };
  };

  return { sandbox, makeEl, store, files, commands, winListeners, docListeners, clock, load, open, wipe: () => Object.keys(store).forEach((k) => delete store[k]) };
};
