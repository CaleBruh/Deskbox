// Runs the checks for one game, or for every game that has a file in
// tests/games/.
//
//   node --experimental-vm-modules --no-warnings tests/game.js falling-sand
//   node --experimental-vm-modules --no-warnings tests/game.js          (all)
//
// A file in tests/games/ hands out one function. It is given "t":
//   t.check(name, ok, extra)   one check; extra is shown if it fails
//   t.section(name)            a heading
//   t.load(file)               a file from web/, e.g. "arcade/games/x.js"
//   t.open(game)               start a game; see harness.js for what it gives
//   t.clock.now                the pretend time in ms; set it to move time
//   t.store                    the pretend saved data; t.wipe() empties it
//   t.makeEl(tag)              a pretend box on the page
//   t.seeded(text)             a random-number maker that always gives the
//                              same numbers for the same text
// Every file gets a fresh pretend browser, so games cannot disturb each other.
const fs = require("fs"), path = require("path");
const { makeWorld } = require("./harness.js");

const DIR = path.join(__dirname, "games");
const wanted = process.argv.slice(2);
const names = (wanted.length ? wanted : fs.readdirSync(DIR).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3))).sort();
const quiet = process.env.QUIET === "1";      // only failures and totals

(async () => {
  let count = 0, fails = 0;
  for (const name of names) {
    const world = makeWorld();
    let mine = 0, bad = 0;
    const check = (what, ok, extra) => {
      count++; mine++;
      if (!ok) { fails++; bad++; }
      if (!ok || !quiet) console.log((ok ? "ok   " : "FAIL ") + what + (extra !== undefined && !ok ? "  " + extra : ""));
    };
    const section = (what) => { if (!quiet) console.log("\n" + what); };
    try {
      const random = await world.load("arcade/random.js");
      const t = Object.assign({}, world, { check, section, seeded: random.seeded });
      await require(path.join(DIR, name + ".js"))(t);
    } catch (e) {
      count++; fails++; bad++;
      console.log("FAIL " + name + " stopped with an error: " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join(" | ") : e));
    }
    console.log(name + ": " + (bad ? bad + " of " + mine + " FAILED" : "all " + mine + " checks passed"));
  }
  console.log(fails ? "\n" + fails + " of " + count + " FAILED" : "\nall " + count + " game checks passed (" + names.length + " games)");
  process.exit(fails ? 1 : 0);
})();
