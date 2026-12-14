// The checks for Doubling Tiles.
const vm = require("vm");

module.exports = async function (t) {
  // The game's own chance is pinned, so these checks go the same way every
  // time.
  vm.runInContext("Math.random = function () { return 0.42; };", t.sandbox);
  // Count every timer the game starts. It should never start one.
  let intervals = 0;
  t.sandbox.setInterval = () => { intervals++; return intervals; };

  const { doublingTiles: G } = await t.load("arcade/games/doubling-tiles.js");
  const storage = await t.load("arcade/storage.js");
  const R = G.rules;
  const KEY = "doublingTilesState_v1";
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  // A board written as four rows, such as "2 2 0 0 / 0 4 0 0 / ...".
  const B = (text) => text.split("/").join(" ").trim().split(/\s+/).map(Number);
  const same = (a, b) => a.join() === b.join();
  // One empty cell; sliding left fills the board with no two equal tiles
  // side by side, whether the new tile is a 2 or a 4.
  const FULL = "2 4 2 4 / 4 2 4 2 / 2 4 2 32 / 0 8 16 8";

  // ------------------------------------------------------------ one line
  t.section("Doubling Tiles: sliding one line");
  const cases = [
    ["2 2 2 2", "4 4 0 0", 8],
    ["2 2 4 0", "4 4 0 0", 4],
    ["4 2 2 0", "4 4 0 0", 4],
    ["2 2 4 4", "4 8 0 0", 12],
    ["4 4 8 8", "8 16 0 0", 24],
    ["2 2 2 0", "4 2 0 0", 4],
    ["0 2 2 2", "4 2 0 0", 4],
    ["2 0 0 2", "4 0 0 0", 4],
    ["0 0 0 2", "2 0 0 0", 0],
    ["8 0 8 8", "16 8 0 0", 16],
    ["2 4 8 16", "2 4 8 16", 0],
    ["4 4 4 0", "8 4 0 0", 8],
    ["2 4 2 4", "2 4 2 4", 0],
    ["0 0 0 0", "0 0 0 0", 0],
    ["65536 65536 0 0", "131072 0 0 0", 131072],
  ];
  const bad = cases.filter(([from, to, pts]) => { const r = R.slideLine(B(from)); return !same(r.line, B(to)) || r.gained !== pts; });
  t.check("15 lines slide as they should: 2 2 2 2 gives 4 4, 2 2 4 gives 4 4 (not 8), 4 2 2 gives 4 4, and so on",
    bad.length === 0, bad.map((c) => c[0] + " -> " + R.slideLine(B(c[0])).line.join(" ")).join(" | "));
  t.check("a joined tile is marked where it lands", R.slideLine(B("2 2 4 4")).joined.join() === "0,1" && R.slideLine(B("4 2 2 0")).joined.join() === "1" && R.slideLine(B("2 4 8 16")).joined.length === 0);

  // Every case, laid along every line of the board, in all four
  // directions. The line's start is the edge the tiles slide toward.
  let dirsRight = true, dirsWrong = "";
  for (const dir of R.DIRS) {
    for (const [from, to, pts] of cases) {
      if (from === "65536 65536 0 0") continue;
      const board = new Array(16).fill(0);
      R.LINES[dir].forEach((cells) => cells.forEach((c, j) => { board[c] = B(from)[j]; }));
      const r = R.slide(board, dir);
      const ok = R.LINES[dir].every((cells) => same(cells.map((c) => r.board[c]), B(to))) && r.gained === pts * 4 && r.moved === (from !== to);
      if (!ok) { dirsRight = false; dirsWrong += dir + ": " + from + "  "; }
    }
  }
  t.check("the same cases give the same answers sliding left, right, up and down", dirsRight, dirsWrong);
  const plain = B("2 0 0 2 / 0 4 4 0 / 8 0 0 0 / 2 2 2 2");
  t.check("left on a whole board", same(R.slide(plain, "left").board, B("4 0 0 0 / 8 0 0 0 / 8 0 0 0 / 4 4 0 0")) && R.slide(plain, "left").gained === 20);
  t.check("right on the same board", same(R.slide(plain, "right").board, B("0 0 0 4 / 0 0 0 8 / 0 0 0 8 / 0 0 4 4")) && R.slide(plain, "right").gained === 20);
  t.check("up on the same board", same(R.slide(plain, "up").board, B("2 4 4 4 / 8 2 2 0 / 2 0 0 0 / 0 0 0 0")) && R.slide(plain, "up").gained === 4);
  t.check("down on the same board", same(R.slide(plain, "down").board, B("0 0 0 0 / 2 0 0 0 / 8 4 4 0 / 2 2 2 4")) && R.slide(plain, "down").gained === 4);
  t.check("sliding does not change the board it was given", same(plain, B("2 0 0 2 / 0 4 4 0 / 8 0 0 0 / 2 2 2 2")));
  t.check("a direction that is not one does nothing", R.slide(plain, "sideways").moved === false && same(R.slide(plain, "sideways").board, plain));

  // ------------------------------------------------------------ moves
  t.section("Doubling Tiles: moves, new tiles and the end");
  const fresh = R.newGame(t.seeded("new"));
  t.check("a new game has two tiles, each a 2 or a 4, and no score", R.tileCount(fresh.board) === 2 && fresh.board.every((v) => v === 0 || v === 2 || v === 4) && fresh.score === 0 && fresh.moves === 0 && !fresh.over && fresh.prev === null);
  let game = { board: B("2 4 8 16 / 0 0 0 0 / 0 0 0 0 / 0 0 0 0"), score: 0, moves: 0, over: false, prev: null };
  t.check("a move that changes nothing is not a move: no new tile, nothing counted",
    R.play(game, "up", t.seeded("x")) === false && R.play(game, "left", t.seeded("x")) === false && R.tileCount(game.board) === 4 && game.moves === 0 && game.prev === null);
  t.check("a move that does change it counts, and adds exactly one tile", R.play(game, "down", t.seeded("x")) === true && game.moves === 1 && R.tileCount(game.board) === 5 && game.prev !== null);
  game = { board: B("2 2 4 4 / 8 8 0 0 / 0 0 0 0 / 0 0 0 0"), score: 100, moves: 3, over: false, prev: null };
  R.play(game, "left", t.seeded("y"));
  t.check("the score goes up by the value of every tile made by a join", game.score === 100 + 4 + 8 + 16 && game.gained === 28 && game.joined.slice().sort((a, b) => a - b).join() === "0,1,4");
  game = { board: B(FULL), score: 0, moves: 0, over: false, prev: null };
  let r = R.play(game, "left", { int: () => 0, next: () => 0.5 });
  t.check("filling the last cell with nothing left to join ends the game", r === true && game.board[15] === 2 && game.over === true && R.canMove(game.board) === false, game.board.join(" "));
  t.check("no move is possible after the end", R.DIRS.every((d) => R.play(game, d, t.seeded("z")) === false));
  t.check("a full board with two equal tiles side by side, or one above the other, is not over",
    R.canMove(B("2 4 2 4 / 4 2 4 2 / 2 4 2 4 / 4 2 4 4")) && R.canMove(B("2 4 2 4 / 4 2 4 2 / 2 4 2 4 / 2 2 4 2")) && R.canMove(B("2 4 2 4 / 4 2 4 2 / 2 4 2 8 / 4 2 4 8")) && R.canMove(B("2 4 2 4 / 4 2 4 2 / 2 4 2 4 / 4 2 4 0")) && !R.canMove(B("2 4 2 4 / 4 2 4 2 / 2 4 2 4 / 4 2 4 2")));
  t.check("a full board takes no new tile", R.addTile(B("2 4 2 4 / 4 2 4 2 / 2 4 2 4 / 4 2 4 2"), t.seeded("full")) === -1);

  // Thousands of new tiles: always in a cell that was empty, always a 2 or
  // a 4, and a 4 about one time in ten.
  let fours = 0, adds = 0, emptyOnly = true;
  const tileRng = t.seeded("tiles");
  for (let n = 0; n < 4000; n++) {
    const board = new Array(16).fill(0).map(() => (tileRng.next() < 0.6 ? 2 << tileRng.int(5) : 0));
    const was = board.slice(), at = R.addTile(board, tileRng);
    if (at < 0) { if (was.some((v) => !v)) emptyOnly = false; continue; }
    adds++;
    if (was[at] !== 0 || board.some((v, i) => i !== at && v !== was[i]) || (board[at] !== 2 && board[at] !== 4)) emptyOnly = false;
    if (board[at] === 4) fours++;
  }
  t.check("4000 new tiles: each goes into an empty cell, and is a 2 or a 4", emptyOnly && adds > 3900);
  t.check("about one new tile in ten is a 4", fours / adds > 0.07 && fours / adds < 0.13, (fours / adds).toFixed(3));

  // ------------------------------------------------------------ undo
  t.section("Doubling Tiles: taking a move back");
  game = R.newGame(t.seeded("undo"));
  t.check("there is nothing to take back in a new game", R.undo(game) === false);
  const start = game.board.slice();
  const firstDir = R.DIRS.find((d) => R.slide(game.board, d).moved);
  R.play(game, firstDir, t.seeded("u1"));
  const afterOne = { board: game.board.slice(), score: game.score };
  const secondDir = R.DIRS.find((d) => R.slide(game.board, d).moved);
  R.play(game, secondDir, t.seeded("u2"));
  t.check("undo takes back the last move, its score and its new tile", R.undo(game) === true && same(game.board, afterOne.board) && game.score === afterOne.score && game.moves === 1);
  t.check("only one move can be taken back", R.undo(game) === false && same(game.board, afterOne.board) && !same(game.board, start));
  game = { board: B(FULL), score: 0, moves: 0, over: false, prev: null };
  R.play(game, "left", { int: () => 0, next: () => 0.5 });
  t.check("a game that is over can take back its last move and carry on", game.over && R.undo(game) === true && game.over === false && R.canMove(game.board));

  // ------------------------------------------------------------ test players
  t.section("Doubling Tiles: test players");
  // A player plays a whole game, choosing a direction each turn. Every
  // move is checked against the rules: the tiles add up (sliding never
  // makes or loses value, the new tile adds 2 or 4), the score grows by
  // exactly the joins, the new tile lands in a cell left empty, and the
  // game is over exactly when no direction can move.
  let lawful = true, why = "";
  const playGame = (choose, seedText) => {
    const rng = t.seeded(seedText), g = R.newGame(rng);
    let guard = 0;
    while (!g.over && guard++ < 20000) {
      const dir = choose(g, rng);
      const before = g.board.slice(), slid = R.slide(before, dir), scoreWas = g.score;
      if (!R.play(g, dir, rng)) { lawful = false; why = "a chosen move did not move"; break; }
      const added = g.board[g.added];
      if (slid.board[g.added] !== 0 || (added !== 2 && added !== 4)) { lawful = false; why = "new tile not in an empty cell"; }
      if (sum(g.board) !== sum(before) + added) { lawful = false; why = "the tiles do not add up"; }
      if (g.score - scoreWas !== sum(g.joined.map((c) => slid.board[c]))) { lawful = false; why = "score is not the joins"; }
      if (R.tileCount(g.board) !== R.tileCount(before) - g.joined.length + 1) { lawful = false; why = "tile count wrong"; }
      if (!g.board.every((v) => v === 0 || R.isTile(v))) { lawful = false; why = "a tile that cannot be"; }
      if (g.over !== !R.DIRS.some((d) => R.slide(g.board, d).moved)) { lawful = false; why = "end not found"; }
    }
    return g;
  };
  const movers = (g) => R.DIRS.filter((d) => R.slide(g.board, d).moved);
  const randomly = (g, rng) => rng.pick(movers(g));
  // The corner plan: keep the big tiles in the bottom left corner by
  // trying down, then left, then right, and up only when nothing else moves.
  const cornerPlan = (g) => ["down", "left", "right", "up"].find((d) => R.slide(g.board, d).moved);
  const summary = (games) => {
    const tiles = {};
    games.forEach((g) => { const top = R.largestOf(g.board); tiles[top] = (tiles[top] || 0) + 1; });
    const scores = games.map((g) => g.score);
    return {
      tiles, mean: sum(scores) / games.length, most: Math.max(...scores), moves: sum(games.map((g) => g.moves)) / games.length,
      text: Object.keys(tiles).sort((a, b) => a - b).map((k) => k + ": " + tiles[k]).join(", "),
    };
  };
  const randomGames = [], cornerGames = [];
  for (let n = 0; n < 200; n++) randomGames.push(playGame(randomly, "random " + n));
  for (let n = 0; n < 200; n++) cornerGames.push(playGame(cornerPlan, "corner " + n));
  const rs = summary(randomGames), cs = summary(cornerGames);
  console.log("     random mover, 200 games: largest tile " + rs.text + "; score " + rs.mean.toFixed(0) + " on average, " + rs.most + " at most; " + rs.moves.toFixed(0) + " moves on average");
  console.log("     corner plan, 200 games: largest tile " + cs.text + "; score " + cs.mean.toFixed(0) + " on average, " + cs.most + " at most; " + cs.moves.toFixed(0) + " moves on average");
  t.check("400 whole games: every move kept every rule", lawful, why);
  t.check("every game came to an end, with no move left", randomGames.concat(cornerGames).every((g) => g.over && !R.canMove(g.board)));
  t.check("the random mover lasts a sensible time and makes tiles of 64 or more", rs.moves > 60 && rs.moves < 400 && randomGames.filter((g) => R.largestOf(g.board) >= 64).length > 100);
  t.check("the corner plan does clearly better than moving at random", cs.mean > rs.mean * 1.5 && cornerGames.some((g) => R.largestOf(g.board) >= 512), cs.mean + " vs " + rs.mean);
  t.check("the same seed plays the same game", playGame(cornerPlan, "corner 7").score === cornerGames[7].score && same(playGame(cornerPlan, "corner 7").board, cornerGames[7].board));

  // ------------------------------------------------------------ saving
  t.section("Doubling Tiles: reading a save");
  const goodGame = { board: B("2 4 0 0 / 0 128 0 0 / 0 0 2048 0 / 0 0 0 2"), score: 30000, moves: 900, over: false, prev: { board: B("2 4 0 0 / 0 128 0 0 / 0 0 2048 0 / 0 0 2 0"), score: 29990, moves: 899 } };
  const kept = R.toSave(goodGame, 50000, 4096);
  const back = R.tidyState(copy(kept));
  t.check("a game in progress comes back with its score, moves, undo, best and largest tile",
    back.game && same(back.game.board, goodGame.board) && back.game.score === 30000 && back.game.moves === 900 && same(back.game.prev.board, goodGame.prev.board) && back.game.prev.score === 29990 && back.best === 50000 && back.largest === 4096 && back.game.over === false);
  const mend = (change) => { const s = copy(kept); change(s); return R.tidyState(s); };
  const brokenBoards = [(s) => { s.board = s.board.slice(1); }, (s) => { s.board[0] = 3; }, (s) => { s.board[0] = -2; }, (s) => { s.board[0] = "2"; }, (s) => { s.board[0] = 1; },
    (s) => { s.board[0] = 262144; }, (s) => { s.board = new Array(16).fill(0); }, (s) => { s.board = "2 4 8"; }, (s) => { s.board[5] = 2.5; }, (s) => { s.board[5] = null; }];
  t.check("a damaged board is not used at all, but the best score and largest tile are kept",
    brokenBoards.every((f) => { const s = mend(f); return s.game === null && s.best === 50000 && s.largest === 4096; }));
  t.check("rubbish gives an empty record", [null, 7, "x", [], {}, { best: "lots", largest: 3 }, { best: -5, largest: 1e9 }].every((v) => JSON.stringify(R.tidyState(v)) === JSON.stringify({ game: null, best: 0, largest: 0 })));
  const odd = mend((s) => { s.score = -4; s.moves = "many"; s.best = 10; s.largest = 64; s.prev = { board: [1, 2], score: 5 }; });
  t.check("numbers that make no sense become 0; a bad undo is dropped; best and largest are never below the board's",
    odd.game.score === 0 && odd.game.moves === 0 && odd.game.prev === null && odd.best === 10 && odd.largest === 2048);
  t.check("a huge score is held to the most that fits", mend((s) => { s.score = 1e12; s.best = 1e15; }).game.score === R.MOST_SCORE && mend((s) => { s.best = 1e15; }).best === R.MOST_SCORE);
  t.check("a save of a finished game comes back finished", R.tidyState({ board: B("2 4 2 4 / 4 2 4 2 / 2 4 2 4 / 4 2 4 2"), score: 8 }).game.over === true);

  // ------------------------------------------------------------ the screen
  t.section("Doubling Tiles: the screen");
  const writes = (g) => sum(g.root.children[0].children.map((line) => line.writes));
  // The board as the screen shows it: the number inside each box.
  const readBoard = (g) => {
    const out = [];
    for (let i = 0; i < 16; i++) {
      const col = 9 + (i % 4) * 8, row = 4 + Math.floor(i / 4) * 3;
      const text = g.row(row).slice(col + 1, col + 6).trim();
      out.push(text ? Number(text) : 0);
    }
    return out;
  };
  // Put a board in by hand and draw it (an unused key does not draw, so
  // undo, which only says something, is used).
  const setBoard = (g, text, score) => {
    const gm = g.peek().game;
    gm.board = B(text); gm.score = score || 0; gm.over = !R.canMove(gm.board); gm.prev = null;
    G.key("u"); G.keyUp("u");
  };
  t.wipe();
  let g = t.open(G);
  t.check("it is 18 rows of 50", G.rows === 18 && g.rows().length === 18 && g.rows().every((r) => r.length === 50));
  t.check("the status line has the name, the score and the best", /^DOUBLING TILES +score 0 {3}best 0$/.test(g.row(0)), g.row(0));
  t.check("the second line has the largest tile now and ever, and the moves", /^largest [24], ever [24] +moves 0$/.test(g.row(1)), g.row(1));
  t.check("the screen shows exactly the board", same(readBoard(g), g.peek().game.board), readBoard(g).join(" "));
  t.check("it says what to do, and the buttons are there", g.find("arrows slide the tiles. u undoes, n new game") !== null && /^\[undo\] {2}\[new game\] +\[ ← \] \[ ↑ \] \[ ↓ \] \[ → \]$/.test(g.row(17)), g.row(17));
  setBoard(g, "2 4 8 16 / 32 64 128 256 / 512 1024 2048 4096 / 8192 16384 65536 0");
  const lookAt = (i) => g.look(9 + (i % 4) * 8 + 3, 4 + Math.floor(i / 4) * 3);
  const edgeAt = (i) => g.row(3 + Math.floor(i / 4) * 3)[9 + (i % 4) * 8];
  t.check("every size of tile reads in full, five-digit numbers too", same(readBoard(g), B("2 4 8 16 / 32 64 128 256 / 512 1024 2048 4096 / 8192 16384 65536 0")), readBoard(g).join(" "));
  t.check("bigger tiles get heavier boxes: thin, then heavy from 128, then double from 2048; an empty cell has a broken faint box",
    edgeAt(0) === "┌" && edgeAt(5) === "┌" && edgeAt(6) === "┏" && edgeAt(9) === "┏" && edgeAt(10) === "╔" && edgeAt(14) === "╔" && edgeAt(15) === "┌" && g.row(4 + 9)[9 + 3 * 8] === "┆" && g.look(9 + 3 * 8, 3 + 9) === true);
  t.check("2 and 4 are pale, 8 and 16 plain white, bigger tiles each have a colour, and no two of 32 to 4096 share one",
    /\.5\)$/.test(lookAt(0)) && /\.72\)$/.test(lookAt(1)) && lookAt(2) === false && lookAt(3) === false && new Set([4, 5, 6, 7, 8, 9, 10, 11].map(lookAt)).size === 8 && [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].every((i) => typeof lookAt(i) === "string" && lookAt(i).charAt(0) === "#"));
  G.stop();

  // ------------------------------------------------------------ keys
  t.section("Doubling Tiles: keys");
  t.wipe();
  g = t.open(G);
  setBoard(g, "2 0 0 2 / 0 0 0 0 / 0 0 0 0 / 0 0 0 0");
  g.tap("left");
  let gm = g.peek().game;
  t.check("left slides and joins, and a new tile appears", gm.board[0] === 4 && gm.score === 4 && gm.moves === 1 && R.tileCount(gm.board) === 2 && /score 4 {3}best 4$/.test(g.row(0)) && same(readBoard(g), gm.board));
  setBoard(g, "2 0 0 2 / 0 0 0 0 / 0 0 0 0 / 0 0 0 0");
  g.tap("right");
  t.check("right slides the other way", g.peek().game.board[3] === 4);
  setBoard(g, "2 0 0 0 / 0 0 0 0 / 0 0 0 0 / 2 0 0 0");
  g.tap("up");
  t.check("up slides up", g.peek().game.board[0] === 4);
  setBoard(g, "2 0 0 0 / 0 0 0 0 / 0 0 0 0 / 2 0 0 0");
  g.tap("down");
  t.check("down slides down", g.peek().game.board[12] === 4);
  setBoard(g, "2 4 8 16 / 0 0 0 0 / 0 0 0 0 / 0 0 0 0", 100);
  const movesWas = g.peek().game.moves;
  g.tap("up");
  t.check("an arrow that moves nothing says so and counts nothing", g.peek().game.moves === movesWas && R.tileCount(g.peek().game.board) === 4 && g.find("nothing can slide that way") !== null);
  G.key("down"); G.key("left"); G.keyUp("left");
  t.check("held arrows keep sliding", g.peek().game.moves === movesWas + 2);
  const boardBefore = g.peek().game.board.join();
  g.tap("u");
  t.check("u takes back the last move", g.peek().game.moves === movesWas + 1 && g.peek().game.board.join() !== boardBefore && g.find("took back the last move") !== null && g.look(0, 17) === true);
  g.tap("u");
  t.check("a second u says only one move can be taken back", g.peek().game.moves === movesWas + 1 && g.find("only the last move can be taken back") !== null);
  let drawn = writes(g);
  const still = g.peek().game.board.join();
  ["x", "q", "7", "0", "space", "enter", "a", "z"].forEach((k) => g.tap(k));
  g.peek().tick(); g.go(5000);
  t.check("keys that mean nothing do nothing and draw nothing; time passing draws nothing", g.peek().game.board.join() === still && writes(g) === drawn);
  g.tap("n");
  t.check("n with points on the board asks first", g.peek().game.board.join() === still && g.find("press n again to give up this game") !== null);
  g.tap("left");
  g.tap("n");
  t.check("anything in between and it asks again", g.peek().game.score > 0 && g.find("press n again") !== null);
  g.tap("left");
  G.key("n"); G.key("n"); G.key("n");
  t.check("a held N does not answer its own question", g.peek().game.score > 0 && g.find("press n again") !== null);
  G.keyUp("n");
  g.tap("n");
  t.check("n twice starts a new game, and the best score stays", g.peek().game.score === 0 && g.peek().game.moves === 0 && R.tileCount(g.peek().game.board) === 2 && g.peek().best > 0);
  const newBoard = g.peek().game.board.join();
  g.tap("n");
  t.check("n with no points starts again at once", g.peek().game.moves === 0 && g.find("press n again") === null);
  setBoard(g, FULL, 5000);
  g.tap("left");
  t.check("the end of the game says so, and the arrows are dimmed", g.peek().game.over && g.find("no moves left. a new best! space: new game") !== null && g.look(29, 17) === true, g.row(16));
  g.tap("right");
  t.check("an arrow after the end changes nothing", g.peek().game.over && g.find("no moves left. u undoes, n is a new game") !== null);
  g.tap("u");
  t.check("u after the end takes the last move back and play goes on", !g.peek().game.over && R.tileCount(g.peek().game.board) === 15);
  g.tap("left");
  g.tap("space");
  t.check("Space after the end starts a new game at once, without asking", g.peek().game.moves === 0 && g.peek().game.score === 0 && !g.peek().game.over);
  setBoard(g, FULL, 0);
  g.tap("left");
  g.tap("enter");
  t.check("Enter does the same", g.peek().game.moves === 0 && !g.peek().game.over);
  t.check("no timer was ever started", intervals === 0);
  G.stop();

  // ------------------------------------------------------------ the mouse
  t.section("Doubling Tiles: the mouse");
  t.wipe();
  g = t.open(G);
  const click = (word) => { const at = g.find(word); g.click(at.col + 2, at.row); };
  setBoard(g, "2 0 0 2 / 0 0 0 0 / 0 0 0 0 / 0 0 0 0");
  click("[ ← ]");
  t.check("the left button slides left", g.peek().game.board[0] === 4 && g.peek().game.moves === 1);
  setBoard(g, "0 0 0 0 / 0 0 0 0 / 0 0 0 0 / 2 0 0 2");
  click("[ → ]");
  t.check("the right button slides right", g.peek().game.board[15] === 4);
  setBoard(g, "0 0 0 0 / 0 0 0 0 / 0 0 0 0 / 2 0 0 0", 40);
  click("[ ↑ ]");
  t.check("the up button slides up", g.peek().game.board[0] === 2);
  click("[ ↓ ]");
  t.check("the down button slides down", g.peek().game.board[12] === 2);
  const beforeUndo = g.peek().game.moves;
  click("[undo]");
  t.check("the undo button takes back a move", g.peek().game.moves === beforeUndo - 1);
  click("[new game]");
  t.check("the new game button asks first when there are points", g.peek().game.moves > 0 && g.find("press n again") !== null);
  click("[new game]");
  t.check("and a second click starts again", g.peek().game.moves === 0 && g.peek().game.score === 0);
  drawn = writes(g);
  g.click(20, 6); g.click(49, 2); g.move(20, 6);
  t.check("a click on the board or on nothing does nothing", g.peek().game.moves === 0 && writes(g) === drawn);
  G.stop();

  // ------------------------------------------------------------ pausing and closing
  t.section("Doubling Tiles: pausing, closing and reopening");
  t.wipe();
  g = t.open(G);
  setBoard(g, "2 2 0 0 / 0 0 0 0 / 0 0 0 0 / 0 0 0 0");
  g.tap("left"); g.tap("down");
  gm = g.peek().game;
  const was = { board: gm.board.join(), score: gm.score, moves: gm.moves, prev: gm.prev.board.join() };
  G.pause();
  t.check("pausing says so and saves", g.find("waiting for you to come back to the desktop") !== null && JSON.parse(t.store[KEY]).board.join() === was.board);
  ["left", "up", "u", "n", "n", "space"].forEach((k) => g.tap(k));
  click("[ ← ]"); click("[new game]"); click("[new game]");
  t.check("keys and clicks do nothing while paused", gm.board.join() === was.board && g.peek().game === gm);
  t.clock.now += 3 * 60 * 60 * 1000;
  g.peek().tick();
  t.check("a long pause moves nothing on", gm.board.join() === was.board && gm.score === was.score);
  G.pause(); G.resume(); G.resume();
  t.check("coming back carries on", g.find("waiting") === null && gm.board.join() === was.board);
  G.pause();
  G.stop();
  t.check("pause then close leaves nothing running", g.peek().screen === null && intervals === 0 && (storage.stopStorage(), true));
  t.clock.now += 24 * 60 * 60 * 1000;
  g = t.open(G);
  gm = g.peek().game;
  t.check("reopening brings back the board, score, moves and the move that can be taken back",
    gm.board.join() === was.board && gm.score === was.score && gm.moves === was.moves && gm.prev && gm.prev.board.join() === was.prev && same(readBoard(g), gm.board));
  g.tap("u");
  t.check("and undo still works after reopening", g.peek().game.moves === was.moves - 1);
  G.stop();
  G.stop();
  t.check("stop can be called twice, and keys after stop do no harm", (G.key("left"), G.pause(), G.resume(), g.peek().screen === null));

  // ------------------------------------------------------------ damaged saves and the longest lines
  t.section("Doubling Tiles: damaged saves and the longest lines");
  const rubbish = ["{{{", '"text"', "12", "[]", "null", '{"board":[2,2,2]}', '{"board":"x","best":"lots","largest":"big"}',
    '{"board":[3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"score":-1,"prev":5}', '{"board":[2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"score":"9","prev":{"board":null}}'];
  let harmless = true;
  rubbish.forEach((text) => {
    t.store[KEY] = text;
    try {
      const h = t.open(G);
      if (h.rows().length !== 18 || !/^DOUBLING TILES/.test(h.row(0)) || R.tileCount(h.peek().game.board) < 1 || h.rows().some((row) => /NaN|undefined|null|object/.test(row))) harmless = false;
      R.DIRS.forEach((d) => h.tap(d));
      if (h.peek().game.moves < 1) harmless = false;
      G.stop();
    } catch (e) { harmless = false; }
  });
  t.check("a damaged save does no harm", harmless);
  t.store[KEY] = JSON.stringify({ board: B("131072 65536 32768 16384 / 8192 4096 2048 1024 / 512 256 128 64 / 32 16 8 0"), score: 9999999, best: 9999999, moves: 9999999, largest: 131072 });
  g = t.open(G);
  t.check("the longest status line fits, with room between", /^DOUBLING TILES {3,}score 9999999 {3}best 9999999$/.test(g.row(0)), g.row(0));
  t.check("the longest second line fits, with room between", /^largest 131072, ever 131072 {3,}moves 9999999$/.test(g.row(1)), g.row(1));
  t.check("a six-digit tile still shows (the box grows by nothing: its number fills it)", readBoard(g)[1] === 65536 && g.row(4).indexOf("131072") >= 0);
  g.tap("right");
  t.check("the longest end message fits", g.peek().game.over && g.rows().every((r) => r.length === 50) && g.find("no moves left.") !== null);
  G.stop();
  storage.stopStorage();
  t.check("nothing is left running at the end", intervals === 0 && g.peek().screen === null);
};
