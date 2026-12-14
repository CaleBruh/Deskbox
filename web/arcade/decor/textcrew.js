// The crew drawn in text (ASCII art).
//
// On 14 Dec 2026 the user asked for the stick figures and their house to be
// ASCII art, after they had been line drawings (decor/figure.js, still
// there but no longer shown). Everything they do is kept: only how they are
// put on the screen is different. This file draws one figure, what it
// carries, and the things it shoots and throws. The house itself is drawn
// in text by decor/house.js.
//
// Each figure is three characters wide and four rows tall, in its own
// colour. What sets each one apart (see "text" in crewlist.js):
//   head   the character for its head
//   body   the character for its body, if not a plain line
//   small  it is a row shorter than the others
//   feet   it has big feet
import { ascii } from "./asciiart.js";
import { SPRITES } from "./stickman.js";
import { hunt } from "./hunt.js";

const { CELL_W, ROW_H } = ascii;
const WORD = "#ffffff", STEEL = "#e8eef5";
const STYLE = "position:absolute;margin:0;font:11px/13px Menlo,monospace;white-space:pre;pointer-events:none;text-shadow:0 0 2px #000,0 0 2px #000,0 0 3px #000,0 0 4px #000;";
const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const px = (v) => Math.round(v * 10) / 10 + "px";
const flipChar = (c) => ({ "/": "\\", "\\": "/", "(": ")", ")": "(", "<": ">", ">": "<", "[": "]", "]": "[" }[c] || c);

// The pictures: those the lone stickman had, and a few more for the things
// the crew does. Each is drawn facing right.
const S = SPRITES;
const FRAMES = {
  ...S,
  run: [[" o ", "/|\\", " | ", "/ >"], [" o ", "\\|/", " | ", " //"]],
  pushup: [["   ", "   ", "o--", "^ ^"], ["   ", "   ", "   ", "o=="]],
  read: [" o ", "/|]", " | ", "/ \\"],
  dizzy: [[" o~", "/|\\", " | ", "/ \\"], ["~o ", "/|\\", " | ", "/ \\"]],
  swing: S.pick[0],
  aim: S.pick[0],
  throw: S.wave[0],
  draw: S.wave[1],
};
// Walking, running and climbing change picture with how far they have gone;
// the rest change with time, this many times a second.
const BY_DISTANCE = { walk: true, run: true, climb: true };
const RATE = { pushup: 1.3, dizzy: 4, held: 6 };

function frameFor(name, t) {
  const pic = FRAMES[name] || FRAMES.stand;
  if (!Array.isArray(pic[0])) return pic;
  const i = BY_DISTANCE[name] ? Math.floor(Math.abs(t || 0) / 1.6) : Math.floor(Math.abs(t || 0) * (RATE[name] || 3));
  return pic[i % pic.length];
}

// A pose of its own, if this one has one (see "poses" in crewlist.js), or
// everyone's.
function ownFrame(o) {
  const mine = o.look && o.look.poses && o.look.poses[o.name];
  if (!mine) return frameFor(o.name, o.t);
  return Array.isArray(mine[0]) ? mine[Math.floor(Math.abs(o.t || 0) * 3) % mine.length] : mine;
}

// The picture turned to face the right way, with this one's own head, body,
// height and feet.
function dress(frame, look, facing) {
  const L = look || {};
  let pic = facing < 0 ? ascii.mirror(frame) : frame.slice();
  // The small one has no waist row: head, arms, legs.
  if (L.small && pic[2] === " | " && pic[1][1] === "|") pic = ["   ", pic[0], pic[1], pic[3]];
  pic = pic.map((line, r) => line.split("").map((ch, c) => {
    if (ch === "o" && L.head) return L.head;
    if (ch === "|" && c === 1 && r < 3 && L.body) return L.body;
    return ch;
  }).join(""));
  if (L.feet && pic[3] === "/ \\") pic[3] = "J L";
  return pic;
}

// What they hold, as marks beside them when they face right: how many
// columns out from the body, which row (0 is the head), and the character.
const MARKS = {
  carry: {
    ...ascii.MARKS.carry,
    boomerang: [[1, 1, ">"]],
    slingshot: [[1, 1, "Y"]],
    balloon: [[1, 0, "O"]],
    lasso: [[1, 1, "Q"]],
    bigcage: [[1, 1, "#"]],
    blaster: [[1, 1, "="], [2, 1, "-"]],
    bazooka: [[1, 0, "="], [2, 0, "="]],
  },
  strike: { ...ascii.MARKS.strike },
  aim: {
    ...ascii.MARKS.aim,
    slingshot: [[1, 1, "Y"], [2, 1, "-"]],
    blaster: [[1, 1, "="], [2, 1, "-"], [3, 1, "-"]],
    bazooka: [[1, 0, "="], [2, 0, "="], [3, 0, ">"]],
  },
};

const BOX_W = 11, BODY = 4;          // a figure's block is 11 characters wide; it is the middle three

// A block of text with its top left corner at (left, top). rows: for each
// row, a list of [text, colour] pieces. extra: more style, if any.
function block(left, top, rows, extra) {
  const html = rows.map((pieces) => pieces.map(([text, colour]) => (text.trim() ? '<span style="color:' + colour + '">' + esc(text) + "</span>" : text)).join("")).join("\n");
  return '<pre style="' + STYLE + "left:" + px(left) + ";top:" + px(top) + ";" + (extra || "") + '">' + html + "</pre>";
}

// The rows of one figure's block: a word above, then its picture with what
// it carries. o: { name, t, facing, colour, look, weapon, say }.
function personRows(o) {
  const left = o.facing < 0, pic = dress(ownFrame(o), o.look, o.facing), colour = o.colour || ascii.BLUE;
  const cells = [];
  for (let r = 0; r < pic.length; r++) cells.push(Array.from({ length: BOX_W }, () => [" ", colour]));
  pic.forEach((line, r) => { for (let k = 0; k < line.length; k++) cells[r][BODY + k] = [line[k], colour]; });
  // The marks hang from the row its head is on. Lying down, it carries nothing.
  const headRow = pic.findIndex((line) => line.trim() !== "");
  const mode = o.name === "aim" ? "aim" : o.name === "swing" ? "strike" : "carry";
  const marks = o.weapon && headRow >= 0 && headRow <= 1 ? (MARKS[mode] && MARKS[mode][o.weapon]) || MARKS.carry[o.weapon] || [] : [];
  marks.forEach(([out, row, ch]) => { const r = Math.min(pic.length - 1, headRow + row); cells[r][left ? BODY - out : BODY + 2 + out] = [left ? flipChar(ch) : ch, STEEL]; });
  // Rows of nothing above its head are left out, so the word sits just over it.
  const rows = cells.slice(Math.max(0, headRow));
  const say = String(o.say || "").slice(0, BOX_W), start = Math.max(0, Math.floor((BOX_W - say.length) / 2));
  const top = Array.from({ length: BOX_W }, () => [" ", WORD]);
  for (let k = 0; k < say.length; k++) top[start + k] = [say[k], WORD];
  rows.unshift(top);
  // Join neighbours of one colour into pieces.
  return rows.map((row) => {
    const pieces = [];
    row.forEach(([ch, col]) => {
      const last = pieces[pieces.length - 1];
      if (last && (last[1] === col || ch === " ")) last[0] += ch;
      else pieces.push([ch, col]);
    });
    return pieces;
  });
}

// One of them, with the spot between its feet at (x, y). o.rot turns it (a
// cartwheel, a somersault), an eighth of a turn at a time.
function person(x, y, o) {
  const rows = personRows(o);
  const turn = o.rot ? Math.round(o.rot / 45) * 45 : 0;
  return block(x - (BOX_W * CELL_W) / 2, y - rows.length * ROW_H, rows, turn % 360 ? "transform:rotate(" + turn + "deg);transform-origin:50% calc(100% - " + ROW_H * 2 + "px);" : "");
}

// Some lines of text in one colour, with their middle at (x, y).
function thing(x, y, lines, colour) {
  const wide = Math.max.apply(null, lines.map((l) => l.length));
  return block(x - (wide * CELL_W) / 2, y - (lines.length * ROW_H) / 2, lines.map((l) => [[l, colour]]));
}

// Everything one of them has in the air, and what the pointer is shut in:
// [{ x, y, lines, colour }].
const SPIN = [")", "v", "(", "^"];
function thingsOf(H, M, now) {
  const out = [];
  H.shots.forEach((q) => {
    if (q.kind === "arrow") out.push({ x: q.x, y: q.y, lines: hunt.arrowLines(q.vx, q.vy), colour: "#e8d5a8" });
    else if (q.kind === "pellet") out.push({ x: q.x, y: q.y, lines: ["*"], colour: "#e8eef5" });
    else if (q.kind === "bolt") out.push({ x: q.x, y: q.y, lines: ["=="], colour: "#ff6b6b" });
    else if (q.kind === "rocket") out.push({ x: q.x, y: q.y, lines: [q.tx < q.x0 ? "<==" : "==>"], colour: "#e8eef5" });
    else if (q.kind === "bigcage") out.push({ x: q.x, y: q.y, lines: ["+-+", "|||", "+-+"], colour: "#c9d3dd" });
    else if (q.kind === "boomerang") out.push({ x: q.x, y: q.y, lines: [SPIN[Math.floor((q.t || 0) * 10) % 4]], colour: "#e8d5a8" });
    else if (q.kind === "bomb") out.push({ x: q.x, y: q.y, lines: ["@'"], colour: "#e8eef5" });
    else if (q.kind === "balloon") out.push({ x: q.x, y: q.y, lines: ["O"], colour: "#6fb6ff" });
    else if (q.kind === "lasso") out.push({ x: q.x, y: q.y, lines: ["Q"], colour: "#d9b77a" });
    else out.push({ x: q.x, y: q.y, lines: ["(%)"], colour: "#d8e0e8" });
  });
  H.fx.forEach((f) => {
    if (f.kind === "splash") out.push({ x: f.x, y: f.y, lines: ["'.'.'", "SPLASH"], colour: "#6fb6ff" });
    else out.push({ x: f.x, y: f.y, lines: ["\\ | /", "-BOOM-", "/ | \\"], colour: "#ff9d2e" });
  });
  if (H.trapped) {
    // Drawn where the pointer was caught: it cannot move from there.
    const kind = H.trapped.kind, x = H.trapped.x + 4, y = H.trapped.y + 7;
    if (kind === "net") out.push({ x, y, lines: [" .-. ", "(%%%)", " '-' "], colour: "#d8e0e8" });
    else if (kind === "lasso") out.push({ x, y, lines: [" .-. ", "(   )", " '-'~"], colour: "#d9b77a" });
    else out.push({ x, y, lines: ["+---+", "|||||", "+---+"], colour: "#c9d3dd" });
  }
  return out;
}

export const textCrew = { CELL_W, ROW_H, BOX_W, FRAMES, MARKS, frameFor, dress, personRows, person, thing, block, thingsOf };
