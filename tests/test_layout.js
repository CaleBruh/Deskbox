// Checks for layout.js: the five ready-made setups, My own, and keeping
// widgets on the screen.
//   node --experimental-vm-modules --no-warnings tests/test_layout.js
const { makeWorld } = require("./harness.js");
(async () => {
  let count = 0, fails = 0;
  const check = (what, ok, extra) => { count++; if (!ok) { fails++; console.log("FAIL " + what + (extra !== undefined ? "  " + JSON.stringify(extra) : "")); } };
  const world = makeWorld();
  const L = await world.load("layout.js");
  const map = (await world.load("arcade/decor/desktop-map.js")).DESKTOP_MAP;
  const W = 1710, H = 1112, TOP = 39;
  const ids = L.widgetIds();
  const size = (id) => L.widgetSizes().find((w) => w.id === id);
  check("five ready-made setups and My own", L.PRESETS.length === 5 && L.CHOICES.length === 6 && L.CHOICES[L.OWN] === "My own");
  check("every text panel in the map, and the column, can be moved", ids.length === map.length + 1 && ids.includes("column") && map.every((m) => ids.includes(m.id)));
  const classic = L.presetSpots(0, W);
  check("Classic is where the desktop has always been", map.every((m) => classic[m.id].x === m.x && classic[m.id].y === m.y) && classic.column.x === 1116 && classic.column.y === 55);
  const mirror = L.presetSpots(1, W);
  check("Mirrored is Classic left for right", map.every((m) => mirror[m.id].x === W - m.x - m.w && mirror[m.id].y === m.y) && mirror.column.x === W - 1116 - 348);
  check("Column on the left has the column at the left edge", L.presetSpots(2, W).column.x === 24);
  check("Column between has a stack of panels each side of the column", (() => { const s = L.presetSpots(3, W); return s["g:CPU"].x < s.column.x && s["g:Weather"].x > s.column.x; })());
  check("Spread out has the column at the right edge", L.presetSpots(4, W).column.x === W - 24 - 348);
  const all = [0, 1, 2, 3, 4].map((n) => JSON.stringify(L.presetSpots(n, W)));
  check("the five setups are all different", new Set(all).size === 5);
  const overlap = (a, b, ha, hb) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + hb && b.y < a.y + ha;
  for (let n = 0; n < 5; n++) {
    const s = L.presetSpots(n, W);
    check(L.PRESETS[n] + ": every widget is on the screen", ids.every((id) => { const k = L.keepOnScreen(id, s[id].x, s[id].y, W, H, TOP); return k.x === s[id].x && k.y === s[id].y; }));
    // The column with its usual closed height (605) must not cover any panel.
    const col = { x: s.column.x, y: s.column.y, w: 348 };
    check(L.PRESETS[n] + ": the column covers no panel", map.every((m) => !overlap(col, { x: s[m.id].x, y: s[m.id].y, w: m.w }, 605, m.h)));
    check(L.PRESETS[n] + ": no two panels overlap", map.every((a, i) => map.every((b, j) => j <= i || !overlap({ x: s[a.id].x, y: s[a.id].y, w: a.w }, { x: s[b.id].x, y: s[b.id].y, w: b.w }, a.h, b.h))));
  }
  check("a smaller screen still keeps every setup on it", [0, 1, 2, 3, 4].every((n) => { const st = L.cleanSaved(null, 1440, 900, 25); const s = L.spotsFor(st, n, 1440, 900, 25); return ids.every((id) => s[id].x >= 0 && s[id].x + size(id).w <= 1440); }));
  check("a widget dragged off the left and top comes back on", JSON.stringify(L.keepOnScreen("g:CPU", -500, -500, W, H, TOP)) === JSON.stringify({ x: 0, y: TOP }));
  check("a widget dragged off the right stays fully on", L.keepOnScreen("g:CPU", 5000, 100, W, H, TOP).x === W - 348);
  check("a text panel cannot go below the crew's floor", L.keepOnScreen("g:Storage", 10, 5000, W, H, TOP).y === 1015 - 296);
  check("places are whole points", JSON.stringify(L.keepOnScreen("g:CPU", 10.6, 99.2, W, H, TOP)) === JSON.stringify({ x: 11, y: 99 }));
  check("an unknown widget is refused", L.keepOnScreen("g:Nope", 1, 1, W, H, TOP) === null);
  const fresh = L.cleanSaved(null, W, H, TOP);
  check("with nothing saved: Classic in use, My own like Classic, not arranged yet", fresh.current === 0 && !fresh.ownMade && JSON.stringify(L.spotsFor(fresh, L.OWN, W, H, TOP)) === JSON.stringify(classic));
  const junk = L.cleanSaved({ current: 9, own: { "g:CPU": { x: "NaN", y: null }, column: { x: -40, y: 99999 }, "g:Nope": { x: 1, y: 1 } }, ownMade: "yes" }, W, H, TOP);
  check("a damaged save does no harm", junk.current === 0 && junk.own["g:CPU"].x === 24 && junk.own.column.x === 0 && junk.own.column.y === H - 60 && !("g:Nope" in junk.own) && junk.ownMade === false);
  const kept = L.cleanSaved({ current: 5, own: { "g:CPU": { x: 600, y: 300 } }, ownMade: true }, W, H, TOP);
  check("My own and its places come back", kept.current === 5 && kept.ownMade && kept.own["g:CPU"].x === 600 && kept.own["g:CPU"].y === 300 && kept.own["g:Memory"].x === 24);
  check("a ready-made setup ignores My own", JSON.stringify(L.spotsFor(kept, 0, W, H, TOP)) === JSON.stringify(classic));
  console.log(fails ? fails + " of " + count + " layout checks FAILED" : "all " + count + " layout checks passed");
  process.exit(fails ? 1 : 0);
})();
