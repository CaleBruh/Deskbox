// A text screen for the games.
//
// A game does not draw pictures. It writes characters into a grid, the same
// way the info panels are made of characters, so an open game still looks
// like one of the info boxes. This file is that grid.
//
//   const screen = createScreen(root, 20);      // 20 rows, 50 columns
//   screen.clear();
//   screen.line(0, "SCORE", "120");             // label left, value right
//   screen.put(10, 5, "hello");                 // column 10, row 5
//   screen.put(10, 6, "faint", true);           // true = dim
//   screen.put(10, 7, "red", "#ff6470");        // or a colour of its own
//   screen.button("undo", 2, 19, "undo");       // a word that can be clicked
//   screen.flush();                             // show it
//
// Columns count from 0 at the left; rows count from 0 at the top.
import { COLS } from "./config.js";

const DIM = "rgba(255,255,255,.35)";

function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// One row of the grid as HTML. Each cell is plain (false), dim (true) or
// has a colour of its own (a colour written as text, such as "#ff6470").
// Characters next to each other that look the same share one span, so a
// row is never more than a handful of pieces.
export function rowHtml(chars, dims) {
  let html = "", i = 0;
  while (i < chars.length) {
    let j = i;
    while (j < chars.length && dims[j] === dims[i]) j++;
    const piece = escapeHtml(chars.slice(i, j).join(""));
    const colour = dims[i] === true ? DIM : dims[i];
    html += colour ? '<span style="color:' + colour + '">' + piece + "</span>" : piece;
    i = j;
  }
  return html;
}

// Which cell is under the mouse. "rect" is where the grid really is on
// screen right now, so this stays correct however the grid is sized.
export function cellAt(rect, cols, rows, x, y) {
  if (!rect.width || !rect.height) return null;
  const col = Math.floor((x - rect.left) / (rect.width / cols));
  const row = Math.floor((y - rect.top) / (rect.height / rows));
  if (col < 0 || col >= cols || row < 0 || row >= rows) return null;
  return { col, row };
}

// A meter like the ones in the info panels: heavy line for the filled part,
// light dashes for the rest.
export function meterText(percent, width = COLS) {
  const p = Math.max(0, Math.min(100, Math.floor(percent)));
  const filled = Math.floor((p * width) / 100);
  return "━".repeat(filled) + "┄".repeat(width - filled);
}

export function createScreen(root, rows, cols = COLS) {
  const pre = document.createElement("pre");
  // inline-block makes the element exactly as wide as its 50 characters,
  // which is what cellAt needs to find the right column.
  pre.style.cssText = "margin:0;display:inline-block;font:inherit;white-space:pre;";

  const chars = [], dims = [], lines = [], shown = [];
  for (let r = 0; r < rows; r++) {
    chars.push(new Array(cols).fill(" "));
    dims.push(new Array(cols).fill(false));
    const line = document.createElement("div");
    lines.push(line);
    shown.push(null);
    pre.appendChild(line);
  }
  root.appendChild(pre);

  let areas = [];
  let clickFn = null, moveFn = null;

  const find = (e) => cellAt(pre.getBoundingClientRect(), cols, rows, e.clientX, e.clientY);
  const onClick = (e) => {
    const cell = find(e);
    if (cell && clickFn) clickFn(cell.col, cell.row, screen.areaAt(cell.col, cell.row), e, pre.getBoundingClientRect());
  };
  const onMove = (e) => {
    const cell = find(e);
    if (moveFn) moveFn(cell ? cell.col : null, cell ? cell.row : null, e, pre.getBoundingClientRect());
  };
  const onLeave = () => { if (moveFn) moveFn(null, null, null, null); };
  pre.addEventListener("click", onClick);
  pre.addEventListener("mousemove", onMove);
  pre.addEventListener("mouseleave", onLeave);

  const screen = {
    rows,
    cols,

    // Blank the whole grid and forget the clickable areas.
    clear() {
      for (let r = 0; r < rows; r++) {
        chars[r].fill(" ");
        dims[r].fill(false);
      }
      areas = [];
    },

    // Write text starting at a column and row. Anything that would fall
    // outside the grid is simply not drawn. "dim" is true for faint text,
    // or a colour such as "#ff6470" for coloured text.
    put(col, row, text, dim) {
      if (row < 0 || row >= rows) return;
      const look = typeof dim === "string" && dim ? dim : !!dim;
      const letters = Array.from(String(text));
      for (let i = 0; i < letters.length; i++) {
        const c = col + i;
        if (c < 0 || c >= cols) continue;
        chars[row][c] = letters[i];
        dims[row][c] = look;
      }
    },

    // A full-width line in the info-panel style: label on the left, value
    // right-aligned on the same row.
    line(row, label, value, dim) {
      const right = String(value === undefined ? "" : value);
      screen.put(0, row, label, dim);
      screen.put(cols - Array.from(right).length, row, right, dim);
    },

    // A full-width meter, 0 to 100.
    meter(row, percent) {
      screen.put(0, row, meterText(percent, cols));
    },

    // Name a block of cells, so a click there can be recognised.
    area(name, col, row, width, height = 1) {
      areas.push({ name, col, row, width, height });
    },

    // Text that can be clicked: draws it and names the cells under it.
    button(name, col, row, text, dim) {
      screen.put(col, row, text, dim);
      screen.area(name, col, row, Array.from(String(text)).length);
    },

    // The name of the area at a cell (the newest one wins), or null.
    areaAt(col, row) {
      for (let i = areas.length - 1; i >= 0; i--) {
        const a = areas[i];
        if (col >= a.col && col < a.col + a.width && row >= a.row && row < a.row + a.height) return a.name;
      }
      return null;
    },

    // Read back what is in a cell. Handy for tests.
    charAt(col, row) { return chars[row][col]; },
    textAt(row) { return chars[row].join(""); },
    // false for plain, true for dim, or the cell's colour.
    lookAt(col, row) { return dims[row][col]; },

    // Put the grid on the page. Only rows that changed are touched.
    flush() {
      for (let r = 0; r < rows; r++) {
        const html = rowHtml(chars[r], dims[r]);
        if (html !== shown[r]) {
          lines[r].innerHTML = html;
          shown[r] = html;
        }
      }
    },

    // fn(col, row, areaName, event, rect) on every click inside the grid.
    // Most games only need the first three. The event and rect are there
    // for games that want the exact position, not just the cell.
    onClick(fn) { clickFn = fn; },

    // fn(col, row, event, rect) as the mouse moves; col and row are null
    // once it leaves. The event and rect are there for games that want the
    // exact position, not just the cell.
    onMove(fn) { moveFn = fn; },

    // Take the grid off the page and stop listening.
    destroy() {
      pre.removeEventListener("click", onClick);
      pre.removeEventListener("mousemove", onMove);
      pre.removeEventListener("mouseleave", onLeave);
      if (pre.parentNode) pre.parentNode.removeChild(pre);
      clickFn = moveFn = null;
    },
  };
  return screen;
}
