// Prints what a game looks like, as text, without the app.
//
//   node --experimental-vm-modules --no-warnings tests/show.js <id> [keys] [ms]
//
// "keys" is a list such as space,right,right (pressed in turn, 90 ms apart);
// "ms" is how long to let the game run afterwards. Useful for a quick look
// while writing a game.
const { makeWorld } = require("./harness.js");
(async () => {
  const [id, keys = "", ms = "0"] = process.argv.slice(2);
  const world = makeWorld();
  const all = await world.load("arcade/games/" + id + ".js");
  const game = Object.values(all).find((v) => v && v.id === id);
  const g = world.open(game);
  keys.split(",").filter(Boolean).forEach((k) => { g.tap(k); g.go(90); });
  g.go(Number(ms));
  console.log("+" + "-".repeat(50) + "+");
  g.rows().forEach((r) => console.log("|" + r.padEnd(50) + "|"));
  console.log("+" + "-".repeat(50) + "+");
  game.stop();
})();
