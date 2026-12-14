// The stickman out on the desktop, drawn in text.
//
// He was text at first, then a blue line drawing (decor/figure.js, still
// there but no longer shown), and on 13 Dec 2026 the user asked for text
// again, keeping everything he does. So his weapons, and the things he
// shoots and throws, are text here too.
//
// Everything is made as small blocks of text placed anywhere on the page.
export const CELL_W = 6.6226, ROW_H = 13;      // one character of 11px Menlo on 13px lines
export const BLUE = "#62cbfb";
const WORD = "#ffffff", STEEL = "#e8eef5";
const STYLE = "position:absolute;margin:0;font:11px/13px Menlo,monospace;white-space:pre;pointer-events:none;text-shadow:0 0 2px #000,0 0 2px #000,0 0 3px #000,0 0 4px #000;";
const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const px = (v) => Math.round(v * 10) / 10 + "px";

// The same picture facing the other way.
const FLIP = { "/": "\\", "\\": "/", "(": ")", ")": "(", "<": ">", ">": "<", "[": "]", "]": "[" };
const flipChar = (c) => FLIP[c] || c;
const mirror = (frame) => frame.map((line) => line.split("").reverse().map(flipChar).join(""));

// What he holds, as marks beside him when he faces right: how many columns
// out from his body, which row of his picture (0 is his head), and the
// character. Facing left they go on his other side, flipped.
const MARKS = {
  carry: {
    sword: [[1, 1, "/"], [2, 0, "/"]],
    hammer: [[1, 1, "|"], [1, 0, "T"]],
    bow: [[1, 1, ")"]],
    bomb: [[1, 1, "@"], [2, 0, "'"]],
    net: [[1, 1, "/"], [2, 0, "%"]],
    trap: [[1, 1, "["], [2, 1, "]"]],
  },
  // At the end of a leap: the blow itself.
  strike: {
    sword: [[1, 1, "-"], [2, 1, "-"], [3, 1, "-"]],
    hammer: [[1, 1, "-"], [2, 1, "#"]],
    trap: [[1, 2, "["], [2, 2, "]"]],
  },
  // Drawing the bow.
  aim: { bow: [[1, 1, ")"], [2, 1, "-"], [3, 1, ">"]] },
};

const BOX_W = 11, BODY = 4;          // his block is 11 characters wide; he is the middle three

// A block of text with its top left corner at (left, top). rows: for each
// row, a list of [text, colour] pieces.
function block(left, top, rows) {
  const html = rows.map((pieces) => pieces.map(([text, colour]) => (text.trim() ? '<span style="color:' + colour + '">' + esc(text) + "</span>" : text)).join("")).join("\n");
  return '<pre style="' + STYLE + "left:" + px(left) + ";top:" + px(top) + ';">' + html + "</pre>";
}

// The rows of his block: a word above, then his picture with his weapon.
// o: { frame, facing, weapon, mode ("carry", "strike" or "aim"), say }.
function manRows(o) {
  const left = o.facing < 0, pic = left ? mirror(o.frame) : o.frame;
  const cells = [];
  for (let r = 0; r < pic.length + 1; r++) cells.push(Array.from({ length: BOX_W }, () => [" ", BLUE]));
  const say = (o.say || "").slice(0, BOX_W), start = Math.max(0, Math.floor((BOX_W - say.length) / 2));
  for (let k = 0; k < say.length; k++) cells[0][start + k] = [say[k], WORD];
  pic.forEach((line, r) => { for (let k = 0; k < 3; k++) cells[r + 1][BODY + k] = [line[k], BLUE]; });
  const marks = o.weapon ? (MARKS[o.mode] && MARKS[o.mode][o.weapon]) || MARKS.carry[o.weapon] || [] : [];
  marks.forEach(([out, row, ch]) => { cells[row + 1][left ? BODY - out : BODY + 2 + out] = [left ? flipChar(ch) : ch, STEEL]; });
  // Join neighbours of one colour into pieces.
  return cells.map((row) => {
    const pieces = [];
    row.forEach(([ch, colour]) => {
      const last = pieces[pieces.length - 1];
      if (last && (last[1] === colour || ch === " ")) last[0] += ch;
      else pieces.push([ch, colour]);
    });
    return pieces;
  });
}

// Him, with the spot between his feet at (x, y) on the page.
function man(x, y, o) {
  const rows = manRows(o);
  return block(x - (BOX_W * CELL_W) / 2, y - rows.length * ROW_H, rows);
}

// Some lines of text in one colour, with their middle at (x, y).
function thing(x, y, lines, colour) {
  const wide = Math.max.apply(null, lines.map((l) => l.length));
  return block(x - (wide * CELL_W) / 2, y - (lines.length * ROW_H) / 2, lines.map((l) => [[l, colour]]));
}

export const ascii = { CELL_W, ROW_H, BLUE, STEEL, MARKS, BOX_W, mirror, manRows, man, thing, block };
