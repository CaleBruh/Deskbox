// The shared tools, handed out in one place so the tests can try each one.
// The app itself does not use this file.
import { GAMES, CATEGORIES, makeCategory, placeholder } from "./arcade/games/index.js";
import { panelText } from "./arcade/games/benchmarks.js";
import { decorHost, walkerHost, decorParts } from "./arcade/decor.js";
import { checkIdle, noteInput, keyName, IDLE_MS, checkFront, parseFront, onDesktop, isPaused } from "./arcade/shell.js";
import { parseFacts, setFacts, facts, sizeText } from "./arcade/desktop.js";
import { createScreen, cellAt, rowHtml, meterText } from "./arcade/screen.js";
import { seeded, daily, fresh, dayStamp } from "./arcade/random.js";
import { load, save, backupNow, restoreIfEmpty } from "./arcade/storage.js";
import { draw } from "./draw.js";

export const parts = {
  GAMES, CATEGORIES, makeCategory, placeholder, panelText, decorHost, walkerHost, decorParts, checkIdle, noteInput, keyName, IDLE_MS, checkFront, parseFront, onDesktop, isPaused,
  parseFacts, setFacts, facts, sizeText,
  createScreen, cellAt, rowHtml, meterText,
  seeded, daily, fresh, dayStamp,
  load, save, backupNow, restoreIfEmpty,
  draw,
};
