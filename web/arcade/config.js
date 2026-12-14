// Settings shared by the fourth desktop column (arcade.jsx) and its games.
// Files inside a folder named "lib" are not shown as widgets by Übersicht.

// The project folder. Everything that needs the path reads it from here, so
// if the folder is ever moved, this is the one line to change.
export const PROJECT = ((typeof window !== "undefined" && window.__HOST) || {}).data || ".";     // the folder the app keeps its saves in

// Text layout, copied from the GeekTool geeklets: Menlo 11, 13 px lines,
// 50 characters per line.
export const COLS = 50;
export const RULE = "━".repeat(COLS);

// The largest space a game may use, in pixels.
export const GAME_W = 332;
export const GAME_H = 440;

// The panels, top to bottom, and what is hidden behind each one: a menu of
// games of one kind for the first five (see games/index.js), and the
// BENCHMARKS tests for the sixth.
// "label" is only shown for the first moment, before the real text arrives.
// The text of the first five comes from bin/panels.sh. A panel marked
// "local" makes its own text from what the widget has saved.
export const PANELS = [
  { id: "today",     label: "TODAY",     game: "idle" },
  { id: "downloads", label: "DOWNLOADS", game: "arcade" },
  { id: "processes", label: "PROCESSES", game: "sim" },
  { id: "calendar",  label: "CALENDAR",  game: "memory" },
  { id: "switches",  label: "SWITCHES",  game: "logic" },
  { id: "benchmarks", label: "BENCHMARKS", game: "benchmarks", local: true },
];
