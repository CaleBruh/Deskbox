// The same plain checks for every game that has a file in tests/games/,
// whatever kind of game it is. They catch the slips that are easy to make:
// a row that is too long, a key that makes the game fall over, a timer
// left running after the game is closed, a character that is not one cell
// wide.
//
//   node --experimental-vm-modules --no-warnings tests/every-game.js [id ...]
const fs = require("fs"), path = require("path");
const { makeWorld } = require("./harness.js");

const DIR = path.join(__dirname, "games");
const WEB_GAMES = path.join(__dirname, "..", "web", "arcade", "games");
const wanted = process.argv.slice(2);
const names = (wanted.length ? wanted : fs.readdirSync(DIR).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3))).sort();
const KEYS = ["left", "right", "up", "down", "space", "enter"].concat("abcdefghijklmnopqrstuvwxyz0123456789".split(""));

// Characters known to be exactly one cell wide in Menlo: plain ASCII, the
// box-drawing and block characters, and a few others in use already.
const oneCell = (ch) => {
  const c = ch.codePointAt(0);
  return (c >= 0x20 && c < 0x7f) || (c >= 0x2500 && c <= 0x259f) || [0xb0, 0xb7, 0xd7, 0x2022, 0x25a0, 0x25a1, 0x25aa, 0x25ab, 0x25cb, 0x25cf, 0x25c6, 0x25c7, 0x2190, 0x2191, 0x2192, 0x2193].includes(c);
};

(async () => {
  let count = 0, fails = 0;
  const check = (what, ok, extra) => { count++; if (!ok) { fails++; console.log("FAIL " + what + (extra !== undefined ? "  " + extra : "")); } };
  for (const name of names) {
    const world = makeWorld();
    // Count the timers a game starts and stops.
    const live = new Set(); let nextId = 1;
    world.sandbox.setInterval = () => { live.add(nextId); return nextId++; };
    world.sandbox.clearInterval = (id) => { live.delete(id); };
    world.sandbox.setTimeout = () => { live.add(nextId); return nextId++; };
    world.sandbox.clearTimeout = (id) => { live.delete(id); };
    const before = fails;
    try {
      const source = fs.readFileSync(path.join(WEB_GAMES, name + ".js"), "utf8");
      const storage = await world.load("arcade/storage.js");
      // (Saving sets a timer of the app's own, to back the saves up a little
      // later. That one is not the game's, so it is put away before counting.)
      const timersLeft = () => { storage.stopStorage(); return live.size; };
      const all = await world.load("arcade/games/" + name + ".js");
      const game = Object.values(all).find((v) => v && v.id === name);
      check(name + ": the file hands out a game whose id is its file name", !!game);
      if (!game) continue;
      check(name + ": it has a title, rows, rules and every function a game needs",
        typeof game.title === "string" && game.title.length > 0 && game.rows >= 3 && game.rows <= 33 && game.rules && typeof game.rules === "object" &&
        ["start", "stop", "pause", "resume", "key", "peek"].every((f) => typeof game[f] === "function"), "rows " + game.rows);
      check(name + ": it saves under its own keys ending _v1", /_v1["']/.test(source) && !/localStorage/.test(source));
      check(name + ": it asks for nothing outside the app", !/fetch\(|XMLHttpRequest|WebSocket|require\(|from "uebersicht"|\beval\(|new Function/.test(source));
      const odd = Array.from(new Set(Array.from(source).filter((ch) => ch !== "\n" && ch !== "\t" && !oneCell(ch))));
      check(name + ": every character in the file is one cell wide", odd.length === 0, odd.map((ch) => ch + " U+" + ch.codePointAt(0).toString(16)).join(" "));

      const g = world.open(game);
      const fits = () => { const rows = g.rows(); return rows.length === game.rows && rows.every((r) => Array.from(r).length <= 50); };
      const widest = () => Math.max.apply(null, g.rows().map((r) => Array.from(r).length));
      check(name + ": at the start every row fits the 50 columns", fits(), "widest " + widest());
      check(name + ": the first row starts with a name in capitals", /^[A-Z][A-Z ,']+/.test(g.row(0)), g.row(0));
      check(name + ": peek gives the screen and a tick", !!g.peek().screen && typeof g.peek().tick === "function");
      // Press every key a game can be sent, with a little time between, three times over.
      let threw = null, tooWide = null;
      try {
        for (let round = 0; round < 3 && !tooWide; round++) {
          for (const k of KEYS) {
            game.key(k); if (game.keyUp) game.keyUp(k);
            g.go(60);
            if (!fits()) { tooWide = k + " -> widest " + widest(); break; }
          }
        }
        // Click and move over every part of the picture.
        for (let row = 0; row < game.rows; row += 2) for (let col = 1; col < 50; col += 6) { g.move(col, row); g.click(col, row); }
        g.go(300);
      } catch (e) { threw = e; }
      check(name + ": no key or click makes it fall over", !threw, threw && threw.stack ? threw.stack.split("\n").slice(0, 3).join(" | ") : "");
      check(name + ": the rows still fit after every key and click", !tooWide && fits(), tooWide || "widest " + widest());
      // Pause for a long time, come back, close, reopen.
      let threw2 = null;
      try {
        game.pause(); world.clock.now += 3 * 3600 * 1000; game.pause(); game.resume(); game.resume(); g.go(200);
        game.pause(); game.stop();
      } catch (e) { threw2 = e; }
      check(name + ": pausing twice, coming back twice and closing while paused are all safe", !threw2, threw2 && threw2.message);
      check(name + ": closing it leaves no timer running", timersLeft() === 0, live.size + " left");
      let threw3 = null;
      try {
        world.clock.now += 26 * 3600 * 1000;
        const again = world.open(game); again.go(200);
        check(name + ": reopened a day later, every row still fits", again.rows().every((r) => Array.from(r).length <= 50));
        game.stop(); game.stop();
        // A save full of rubbish must do no harm.
        Object.keys(world.store).forEach((k) => { world.store[k] = '{"run":{"x":"NaN","lives":-5,"list":null},"best":"lots","v":999}'; });
        const junk = world.open(game); junk.go(200); game.key("space"); junk.go(200);
        check(name + ": a save full of rubbish does no harm", junk.rows().every((r) => Array.from(r).length <= 50 && !/NaN|undefined|null|\[object/.test(r)), junk.rows().filter((r) => /NaN|undefined|null|\[object/.test(r)).join(" / "));
        game.stop();
        Object.keys(world.store).forEach((k) => { world.store[k] = "not even json {"; });
        const junk2 = world.open(game); junk2.go(100); game.stop();
      } catch (e) { threw3 = e; }
      check(name + ": reopening, closing twice and broken saves never make it fall over", !threw3, threw3 && threw3.stack ? threw3.stack.split("\n").slice(0, 3).join(" | ") : "");
      check(name + ": after all that, still no timer running", timersLeft() === 0, live.size + " left");
    } catch (e) {
      check(name + ": could be loaded and tried", false, e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : String(e));
    }
    if (fails === before && process.env.QUIET !== "1") console.log("ok   " + name);
  }
  console.log(fails ? "\n" + fails + " of " + count + " FAILED" : "\nall " + count + " plain checks passed (" + names.length + " games)");
  process.exit(fails ? 1 : 0);
})();
