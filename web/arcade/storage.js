// Saving and loading for the games.
//
// Saves are kept in two places:
//   1. The browser storage that Übersicht gives its widgets. This is what
//      the games read and write, because it is instant.
//   2. A copy in ~/Desktop/Geektool/saves/arcade-saves.json. If Übersicht is
//      ever reinstalled and its storage is wiped, the saves are brought
//      back from this file.
import { writeFile, readFile } from "./files.js";

const FILE = "arcade-saves.json";

// Keys the old games used. The remade games keep using them, so progress
// carries over.
const OLD_KEYS = [
  "deskPlantSave_v1",
  "asteroidDodgerBest_v1",
  "numberRecallBest_v1",
  "lightsOutLevel_v1",
];
// Any other key a game saves under is remembered in this list.
const INDEX = "arcadeKeys_v1";

const BACKUP_GAP = 60 * 1000; // write the file at most once a minute
let lastBackup = 0;
let waiting = null;

function readIndex() {
  try {
    const list = JSON.parse(localStorage.getItem(INDEX));
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function remember(key) {
  if (OLD_KEYS.includes(key)) return;
  const list = readIndex();
  if (list.includes(key)) return;
  list.push(key);
  try { localStorage.setItem(INDEX, JSON.stringify(list)); } catch (e) {}
}

// load("someKey", fallback) gives back what was saved, or the fallback if
// nothing was saved or it cannot be read.
export function load(key, fallback) {
  try {
    const text = localStorage.getItem(key);
    if (text === null) return fallback;
    const value = JSON.parse(text);
    return value === null ? fallback : value;
  } catch (e) {
    return fallback;
  }
}

// save("someKey", value) stores a number, text, list or object.
export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    remember(key);
  } catch (e) {
    // Storage full or switched off: the game still works, it just forgets.
    return;
  }
  scheduleBackup();
}

// Every save there is, exactly as stored.
function collect() {
  const all = {};
  OLD_KEYS.concat(readIndex()).forEach((key) => {
    const text = localStorage.getItem(key);
    if (text !== null) all[key] = text;
  });
  return all;
}

// Write the copy now. Does nothing if there are no saves, so an empty
// storage can never wipe a good file.
export function backupNow() {
  if (waiting) { clearTimeout(waiting); waiting = null; }
  const saves = collect();
  if (Object.keys(saves).length === 0) return Promise.resolve(false);
  lastBackup = Date.now();
  const text = JSON.stringify({ savedAt: new Date().toISOString(), saves }, null, 1);
  return writeFile(FILE, text).then(() => true, () => false);
}

// Write the copy soon, but not more than once a minute.
function scheduleBackup() {
  const since = Date.now() - lastBackup;
  if (since >= BACKUP_GAP) backupNow();
  else if (!waiting) waiting = setTimeout(backupNow, BACKUP_GAP - since);
}

// At start-up: if the browser storage has no saves but the file does, bring
// them back. Gives true if anything was restored.
export function restoreIfEmpty() {
  if (Object.keys(collect()).length > 0) return Promise.resolve(false);
  return readFile(FILE).then((text) => {
    const saves = (JSON.parse(text) || {}).saves || {};
    const keys = Object.keys(saves);
    keys.forEach((key) => {
      if (typeof saves[key] !== "string") return;
      localStorage.setItem(key, saves[key]);
      remember(key);
    });
    return keys.length > 0;
  }).catch(() => false);
}

// Called when the widget is reloaded, so no timer is left behind.
export function stopStorage() {
  if (waiting) { clearTimeout(waiting); waiting = null; }
}
